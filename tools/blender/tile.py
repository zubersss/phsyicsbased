"""Tiling PBR materials for Verdigris, modelled as real geometry and baked with Cycles.

    python tools/blender/tile.py OUT_DIR [name,name...]      (needs the bpy, pillow and OpenEXR wheels)

Each tile is a 2 m square seen from straight above. Everything that crosses an edge is repeated on the other
side, so the results tile. Two images per material:
    <name>-a.png  rgb colour relative to the tile's mean (0.5 = the mean), a height
    <name>-b.png  rg normal, b roughness, a ambient occlusion
"""
import bpy, sys, math, os, numpy as np
S = 2.0
def rng(s): return np.random.default_rng(s)

# ---- periodic fields ---------------------------------------------------------------------------------
def spec(n, seed, beta=2.0, lo=1, hi=1e9, ax=1.0, ay=1.0):
    """Periodic noise with a power-law spectrum; ax, ay stretch it. Zero mean, unit deviation."""
    r = rng(seed); f = np.fft.fft2(r.standard_normal((n, n))); k = np.fft.fftfreq(n) * n; X, Y = np.meshgrid(k * ax, k * ay); q = np.hypot(X, Y)
    w = np.where((q >= lo) & (q <= hi), np.maximum(q, .5) ** (-beta / 2), 0); w[0, 0] = 0; o = np.real(np.fft.ifft2(f * w)); return (o - o.mean()) / (o.std() + 1e-9)
def worley(n, pts, wx=1.0, wy=1.0):
    """Distance to nearest and second nearest point, and the nearest point's index; periodic."""
    g = (np.arange(n) + .5) / n; X, Y = np.meshgrid(g, g); d1 = np.full((n, n), 9.); d2 = d1.copy(); ix = np.zeros((n, n), int)
    for i, (px, py) in enumerate(pts):
        dx = np.abs(X - px); dy = np.abs(Y - py); dx = np.minimum(dx, 1 - dx) * wx; dy = np.minimum(dy, 1 - dy) * wy; d = np.hypot(dx, dy)
        c = d < d1; d2 = np.where(c, d1, np.minimum(d2, d)); ix = np.where(c, i, ix); d1 = np.where(c, d, d1)
    return d1, d2, ix
def st(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def mix(a, b, t): return a + (b - a) * t
def rgb(h): h = h.lstrip('#'); return np.array([(int(h[i:i + 2], 16) / 255) ** 2.2 for i in (0, 2, 4)])
def shade(cols, t):
    """Gradient through a list of hex colours."""
    c = np.array([rgb(h) for h in cols]); t = np.clip(t, 0, 1) * (len(c) - 1); i = np.minimum(t.astype(int), len(c) - 2); f = (t - i)[..., None]; return c[i] * (1 - f) + c[i + 1] * f
def warp(a, dx, dy):
    n = a.shape[0]; y, x = np.mgrid[0:n, 0:n]; return a[(y + dy).astype(int) % n, (x + dx).astype(int) % n]

# ---- geometry ----------------------------------------------------------------------------------------
class Pile:
    def __init__(s): s.v = []; s.f = []; s.c = []; s.n = 0
    def add(s, v, f, c):
        s.v.append(v); s.f.append(f + s.n); s.c.append(np.broadcast_to(c, (len(v), 4)) if np.ndim(c) == 1 else c); s.n += len(v)
    def wrap(s, v, f, c):
        lo = v[:, :2].min(0); hi = v[:, :2].max(0)
        for ox in (-S, 0, S):
            for oy in (-S, 0, S):
                if lo[0] + ox < 1.12 and hi[0] + ox > -1.12 and lo[1] + oy < 1.12 and hi[1] + oy > -1.12: s.add(v + np.array([ox, oy, 0]), f, c)
    def grid(s, h, col, rough):
        n = h.shape[0]; m = n // 16; i = np.arange(-m, n + m + 1); w = i % n; p = (i + .5) / n * S - S / 2; X, Y = np.meshgrid(p, p); k = len(i)
        v = np.stack([X, Y, h[np.ix_(w, w)]], -1).reshape(-1, 3); a = np.arange((k - 1) * k).reshape(k - 1, k)[:, :-1].ravel(); f = np.stack([a, a + 1, a + k + 1, a + k], -1)
        c = np.concatenate([np.broadcast_to(col, (n, n, 3)), np.broadcast_to(rough, (n, n))[..., None]], -1)[np.ix_(w, w)].reshape(-1, 4); s.add(v, f, c)
def rot(ax, ay, az):
    cx, sx, cy, sy, cz, sz = math.cos(ax), math.sin(ax), math.cos(ay), math.sin(ay), math.cos(az), math.sin(az)
    return np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]]) @ np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]]) @ np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]])
_ico = {}
def stone(r, sub, amp=.18, seed=0):
    if sub not in _ico:
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=sub); o = bpy.context.object; me = o.data; v = np.zeros(len(me.vertices) * 3); me.vertices.foreach_get('co', v); f = np.array([p.vertices[:] for p in me.polygons]); bpy.data.objects.remove(o); _ico[sub] = (v.reshape(-1, 3), f)
    v, f = _ico[sub]; o = r.uniform(-9, 9, (5, 3)); d = sum(np.sin(v @ (o[i] * (.25 + i * .18)) + o[i, 0]) / (1 + i * .7) for i in range(5)); return v * (1 + amp * d[:, None] * .4), f
def leaf(kind, r, seg=8):
    """A curled leaf as a fan of quads about its midrib, tip toward +x."""
    t = np.linspace(0, 1, seg + 1); rows = []
    if kind == 'maple': w = np.interp(t, [0, .06, .2, .3, .38, .55, .66, .72, .85, 1], [.02, .2, .52, .22, .28, .58, .2, .26, .14, 0])
    elif kind == 'oak': w = .30 * np.sin(np.pi * t ** .8) * (1 + .28 * np.cos(t * 30))
    else: w = .34 * np.sin(np.pi * t ** .75)
    c1, c2 = r.uniform(-.5, .9), r.uniform(-.2, .7)
    for a, b in zip(t, w): rows += [[a, -b, c1 * a * a * .5 + c2 * b * 1.0], [a, -b * .5, c1 * a * a * .5 + c2 * b * .28], [a, 0, c1 * a * a * .5 - .012], [a, b * .5, c1 * a * a * .5 + c2 * b * .28], [a, b, c1 * a * a * .5 + c2 * b * 1.0]]
    v = np.array(rows); v[:, 0] -= .5; f = np.array([[i * 5 + j, i * 5 + 5 + j, i * 5 + 6 + j, i * 5 + 1 + j] for i in range(seg) for j in range(4)]); vein = np.tile([1., .92, 1.25, .92, 1.], seg + 1); return v, f, vein

# ---- bake --------------------------------------------------------------------------------------------
def render(P, res, spp=28, out='.', film=False, reach=.22):
    """Look straight down on the pile; returns every pass as an array."""
    import OpenEXR
    bpy.ops.wm.read_factory_settings(use_empty=True); _ico.clear(); sc = bpy.context.scene
    v = np.concatenate(P.v).astype(np.float32); quads = [f for f in P.f if f.shape[1] == 4]; tris = [f for f in P.f if f.shape[1] == 3]; q = np.concatenate(quads) if quads else np.zeros((0, 4), int); t = np.concatenate(tris) if tris else np.zeros((0, 3), int)
    me = bpy.data.meshes.new('tile'); me.vertices.add(len(v)); me.vertices.foreach_set('co', v.ravel()); me.loops.add(q.size + t.size); me.loops.foreach_set('vertex_index', np.concatenate([q.ravel(), t.ravel()]).astype(np.int32)); me.polygons.add(len(q) + len(t))
    me.polygons.foreach_set('loop_start', np.concatenate([np.arange(len(q)) * 4, q.size + np.arange(len(t)) * 3]).astype(np.int32)); me.update(calc_edges=True); me.shade_smooth()
    a = me.color_attributes.new('C', 'FLOAT_COLOR', 'POINT'); a.data.foreach_set('color', np.concatenate(P.c).astype(np.float32).ravel()); ob = bpy.data.objects.new('tile', me); sc.collection.objects.link(ob)
    m = bpy.data.materials.new('m'); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); at = nt.nodes.new('ShaderNodeVertexColor'); at.layer_name = 'C'; d = nt.nodes.new('ShaderNodeBsdfDiffuse'); o = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(at.outputs[0], d.inputs[0]); nt.links.new(d.outputs[0], o.inputs[0]); me.materials.append(m)
    av = nt.nodes.new('ShaderNodeOutputAOV'); av.aov_name = 'R'; nt.links.new(at.outputs[1], av.inputs['Value'])
    cam = bpy.data.cameras.new('c'); cam.type = 'ORTHO'; cam.ortho_scale = S; cam.clip_end = 20; co = bpy.data.objects.new('c', cam); co.location = (0, 0, 8); sc.collection.objects.link(co); sc.camera = co
    w = bpy.data.worlds.new('w'); sc.world = w; w.light_settings.distance = reach; sc.render.engine = 'CYCLES'; c = sc.cycles; c.samples = spp; c.use_adaptive_sampling = False; c.use_denoising = False; c.max_bounces = 0; c.pixel_filter_type = 'BLACKMAN_HARRIS'; c.filter_width = 1.4
    vl = sc.view_layers[0]; vl.use_pass_combined = film; sc.render.film_transparent = film; vl.use_pass_z = True; vl.use_pass_position = True; vl.use_pass_normal = True; vl.use_pass_diffuse_color = True; vl.use_pass_ambient_occlusion = True; aov = vl.aovs.add(); aov.name = 'R'; aov.type = 'VALUE'
    r = sc.render; r.resolution_x = r.resolution_y = res; r.image_settings.media_type = 'MULTI_LAYER_IMAGE'; r.image_settings.file_format = 'OPEN_EXR_MULTILAYER'; r.image_settings.color_depth = '32'; fp = os.path.join(out, '_tile%d.exr' % os.getpid()); r.filepath = fp; bpy.ops.render.render(write_still=True)
    ch = {k.split('.', 1)[1]: np.asarray(c.pixels, np.float32) for q in OpenEXR.File(fp, separate_channels=True).parts for k, c in q.channels.items()}; os.remove(fp)
    return ch
def bake(P, out, name, res, spp=28, relief=1.0):
    from PIL import Image
    ch = render(P, res, spp, out)
    get = lambda n, o: np.stack([ch[n + '.' + x] for x in o], -1); col = get('Diffuse Color', 'RGB'); nor = get('Normal', 'XYZ'); ao = ch['Ambient Occlusion.R']; h = ch['Position.Z']; ro = next(v for k, v in ch.items() if k.split('.')[0] == 'R')
    mean = col.mean((0, 1)); rel = np.clip(col / mean * .5, 0, 1); lo, hi = np.percentile(h, [.5, 99.5]); hn = np.clip((h - lo) / (hi - lo + 1e-6), 0, 1); nn = nor / np.maximum(np.linalg.norm(nor, axis=-1, keepdims=True), 1e-6)
    enc = lambda x: (np.clip(x, 0, 1) * 255 + .5).astype(np.uint8)
    Image.fromarray(enc(np.dstack([rel ** (1 / 2.2) * (.5 / .5 ** (1 / 2.2)), hn]))).save(os.path.join(out, name + '-a.png')); Image.fromarray(enc(np.dstack([nn[..., 0] * relief * .5 + .5, nn[..., 1] * relief * .5 + .5, ro, ao / max(1e-3, np.percentile(ao, 97))]))).save(os.path.join(out, name + '-b.png'))
    print('TILE', name, 'mean #' + ''.join('%02x' % int(255 * x ** (1 / 2.2)) for x in mean), 'relief %.3f m' % (hi - lo), flush=True)

N = 512
# ---- the materials -----------------------------------------------------------------------------------
def fluff(P, r, n, L, W, cols, h, up=.9, ro=.8):
    """Short blades of moss or turf, three segments each, leaning every way."""
    x = r.uniform(-1, 1, n); y = r.uniform(-1, 1, n); a = r.uniform(0, 6.283, n); l = L * r.uniform(.5, 1.2, n); b = r.uniform(.2, 1.1, n) * up; w = W * r.uniform(.7, 1.3, n); z0 = h[((y + 1) / 2 * N).astype(int) % N, ((x + 1) / 2 * N).astype(int) % N]; tone = r.uniform(0, 1, n); V = []
    for t, k in ((0, 1), (.4, 1), (.75, .7), (1, .05)):
        d = l * b * t * t; z = z0 + l * t * (1 - .35 * b * t)
        for e in (-1, 1): V.append(np.stack([x + np.cos(a) * d - np.sin(a) * w * k * e, y + np.sin(a) * d + np.cos(a) * w * k * e, z], -1))
    V = np.stack(V, 1); base = shade(cols, tone); f0 = np.array([[0, 1, 3, 2], [2, 3, 5, 4], [4, 5, 7, 6]])
    for ox in (-S, 0, S):
        for oy in (-S, 0, S):
            k = (x + ox > -1.12) & (x + ox < 1.12) & (y + oy > -1.12) & (y + oy < 1.12); m = int(k.sum())
            if not m: continue
            v = (V[k] + np.array([ox, oy, 0])).reshape(-1, 3); f = (f0[None] + np.arange(m)[:, None, None] * 8).reshape(-1, 4); c = np.repeat(base[k], 8, 0) * np.tile(np.array([.45, .45, .75, .75, 1.05, 1.05, 1.3, 1.3]), m)[:, None]; P.add(v, f, np.c_[c, np.full(len(c), ro)])
def turf(P):
    r = rng(1); h = spec(N, 1, 2.6, 1, 30) * .012; P.grid(h, shade(['#2a2416', '#3f3a20'], .5 + .2 * spec(N, 2, 1.5)), .95); fluff(P, r, 34000, .085, .0042, ['#3a4a1c', '#56682a', '#77803a', '#8f8c48'], h); fluff(P, r, 5000, .12, .0035, ['#a09a58', '#6f7a30'], h)
    for _ in range(260): v, f = stone(r, 1); a = r.uniform(0, 6.28); q = [np.array([math.cos(a + i * 2.09), math.sin(a + i * 2.09), 0]) * .017 for i in range(3)]; p = np.array([*r.uniform(-1, 1, 2), r.uniform(.05, .085)]); c = rgb('#5d7a30') * r.uniform(.8, 1.3); [P.wrap(v * [.017, .017, .003] + p + k, f, np.r_[c, .7]) for k in q]
def litter(P):
    r = rng(2); h = spec(N, 3, 2.4, 1, 60) * .012; P.grid(h, shade(['#2b1f16', '#4a3524', '#5e4630'], .5 + .22 * spec(N, 4, 1.2)), .95); cols = ['#7a3a1c', '#9a5524', '#b8762c', '#8a6236', '#6a4a30', '#a8903e', '#5c3a26']
    for i in range(620): k = ['maple', 'oak', 'beech'][int(r.integers(3))]; v, f, ve = leaf(k, r); s = r.uniform(.09, .17); c = rgb(cols[int(r.integers(len(cols)))]) * r.uniform(.6, 1.25); p = np.array([*r.uniform(-1, 1, 2), .015 + i / 620 * .05]); P.wrap((v * s) @ rot(r.uniform(-.45, .45), r.uniform(-.45, .45), r.uniform(0, 6.28)).T + p, f, np.c_[c * ve[:, None], np.full(len(v), r.uniform(.45, .75))])
    for _ in range(70): t = np.linspace(0, 1, 7); L = r.uniform(.1, .34); a = r.uniform(0, 6.28); q = np.c_[t * L, np.sin(t * 5 + a) * .012, np.zeros(7)] @ rot(0, r.uniform(-.1, .1), a).T + np.array([*r.uniform(-1, 1, 2), .055]); rad = r.uniform(.003, .007) * (1 - .5 * t); an = np.arange(6) / 6 * 6.283; d = np.array([-math.sin(a), math.cos(a), 0]); v = (q[:, None] + rad[:, None, None] * (np.cos(an)[None, :, None] * d + np.sin(an)[None, :, None] * np.array([0, 0, 1]))).reshape(-1, 3); f = np.array([[i * 6 + j, i * 6 + (j + 1) % 6, i * 6 + 6 + (j + 1) % 6, i * 6 + 6 + j] for i in range(6) for j in range(6)]); P.wrap(v, f, np.r_[rgb('#4a382c') * r.uniform(.7, 1.5), .85])
def soil(P):
    r = rng(3); cr = worley(N, r.uniform(0, 1, (46, 2))); h = spec(N, 5, 2.2, 1, 200) * .010 + spec(N, 6, 1.2, 20, 200) * .003 - st(.02, .0, warp(cr[1] - cr[0], spec(N, 7, 2) * 6, spec(N, 8, 2) * 6)) * .012
    P.grid(h, shade(['#4a3526', '#6d4e38', '#8a6a4c'], .5 + .2 * spec(N, 9, 1.6) - 6 * np.minimum(h, 0)), .95)
    for i in range(520): v, f = stone(r, 2 if i > 60 else 3, .3); s = r.uniform(.006, .022) if i > 60 else r.uniform(.022, .06); x, y = r.uniform(-1, 1, 2); P.wrap(v @ rot(*r.uniform(0, 6, 3)).T * [s, s, s * .62] + np.array([x, y, h[int((y + 1) / 2 * N) % N, int((x + 1) / 2 * N) % N] + s * .1]), f, np.r_[shade(['#6a5a4e', '#97836e', '#b9a68c'], np.array(r.uniform())) * r.uniform(.7, 1.2), .8])
def pebbles(P):
    r = rng(4); P.grid(spec(N, 10, 2) * .006 - .05, shade(['#3e362e', '#5c5044'], .5 + .2 * spec(N, 11, 1)), .9); pts = []
    for s0, s1, n in ((.09, .15, 60), (.05, .085, 220), (.022, .045, 900), (.010, .02, 1400)):
        for _ in range(n):
            s = r.uniform(s0, s1); p = r.uniform(-1, 1, 2)
            if pts: q = np.array(pts); e = np.abs(q[:, :2] - p); e = np.minimum(e, 2 - e)
            if pts and (np.hypot(e[:, 0], e[:, 1]) - q[:, 2]).min() < s * .72: continue
            pts.append((*p, s)); v, f = stone(r, 4 if s > .05 else 3 if s > .02 else 2, .22); c = [rgb(k) for k in ('#8d8780', '#a89a88', '#6e6a6c', '#b98f70', '#7f8a8c', '#c9beac', '#5a5450')][int(r.integers(7))] * r.uniform(.75, 1.2); tone = 1 + .18 * np.sin(v @ r.uniform(-8, 8, 3) + 2 * np.sin(v @ r.uniform(-5, 5, 3))); P.wrap(v * [s, s * r.uniform(.7, 1), s * .55] @ rot(r.uniform(-.2, .2), r.uniform(-.2, .2), r.uniform(0, 6.28)).T + np.array([*p, -.05 + s * .16]), f, np.c_[c * tone[:, None], np.full(len(v), .55)])
def facets(seed, n, ax=1., ay=1., tilt=.5):
    """Broken rock: every cell its own tilted plane."""
    r = rng(seed); pts = r.uniform(0, 1, (n, 2)); d1, d2, ix = worley(N, pts, ax, ay); g = (np.arange(N) + .5) / N; X, Y = np.meshgrid(g, g); dx = (X - pts[ix, 0] + .5) % 1 - .5; dy = (Y - pts[ix, 1] + .5) % 1 - .5; return r.uniform(-1, 1, n)[ix] * .5 + (dx * r.uniform(-1, 1, n)[ix] + dy * r.uniform(-1, 1, n)[ix]) * tilt * math.sqrt(n), d2 - d1, ix
def granite(P):
    w = lambda k, a: warp(k, spec(N, 21, 2.4) * a, spec(N, 22, 2.4) * a); a, e1, _ = facets(20, 9, tilt=1.1); b, e2, i2 = facets(23, 46, 1, .8, .9); c, e3, _ = facets(24, 260, tilt=.8)
    h = w(a, 14) * .07 + w(b, 9) * .032 + w(c, 5) * .010 + spec(N, 25, 2.9) * .012 + spec(N, 26, 1.6, 30) * .0010; ck = st(.012, 0, w(e2, 9)) * (spec(N, 27, 2) > -.2) + st(.02, 0, w(e1, 14)); h -= ck * .03
    t = .5 + .16 * spec(N, 28, 1.6) + .10 * spec(N, 29, .4) + .3 * w(b, 9); col = shade(['#4e4a4c', '#7c7674', '#9f978f', '#bdb3a6'], t); lich = st(.9, 1.5, spec(N, 30, 1.8) + .35 * spec(N, 31, .6)); col = mix(col, shade(['#8f9a78', '#c2c69c'], .5 + .3 * spec(N, 32, 1))[...], lich[..., None] * .6); P.grid(h, col * (1 - .5 * np.clip(ck, 0, 1))[..., None], .82 - .1 * lich)
def sandstone(P):
    y = np.arange(N) / N; w = spec(N, 40, 3, 1, 12) * .012; Y = (y[:, None] + w) % 1; r = rng(41); cuts = np.sort(r.uniform(0, 1, 26)); k = np.searchsorted(cuts, Y) % 26; prot = r.uniform(-1, 1, 26)[k]; lo = np.r_[cuts[-1] - 1, cuts][:26][k]; edge = np.minimum(np.abs(((Y[..., None] - cuts + .5) % 1) - .5).min(-1), .02)
    v, e, _ = facets(42, 60, 1.6, .5, .4); fine = np.interp(Y, np.linspace(0, 1, 160), np.r_[r.standard_normal(159), 0]); h = prot * .045 + fine * .006 + warp(v, spec(N, 43, 2) * 10, spec(N, 44, 2) * 4) * .022 + spec(N, 45, 2.8) * .008 + spec(N, 46, 1.4, 40) * .0009 - st(.006, 0, edge) * .03 - st(.012, 0, e) * .012
    P.grid(h, shade(['#8a4a34', '#b06a48', '#c98a60', '#dcae84', '#a85c42'], .5 + .22 * prot + .12 * fine + .1 * spec(N, 47, 1.4)), .9)
def sand(P):
    g = np.arange(N) / N; X, Y = np.meshgrid(g, g); ph = (Y * 11 + .35 * spec(N, 50, 3.2, 1, 6) + .12 * spec(N, 51, 2.2, 4, 40)) % 1; rip = np.where(ph < .68, ph / .68, (1 - ph) / .32); h = st(0, 1, rip) * .020 + spec(N, 52, 2.4) * .006 + spec(N, 53, .1, 60) * .0012; P.grid(h, shade(['#b98a5c', '#d8ae78', '#ecca98'], .45 + .3 * (rip - .5) + .12 * spec(N, 54, .2)), .95)
def snow(P):
    h = spec(N, 60, 3.0, 1, 40) * .016 + np.maximum(spec(N, 61, 2.4, 2, 60, 1, 2.6), 0) * .010 + spec(N, 62, .3, 60) * .0014; P.grid(h, shade(['#d2dcec', '#eef3fa', '#ffffff'], .5 + .15 * spec(N, 63, 1.2)), .55 + .1 * spec(N, 64, 0))
def ridges(seed, n, squeeze, wob):
    r = rng(seed); d1, d2, i = worley(N, r.uniform(0, 1, (n, 2)), 1, squeeze); return warp(d2 - d1, spec(N, seed + 1, 2.4, 1, 60, 1, 4) * wob, spec(N, seed + 2, 2.4) * wob), warp(i, spec(N, seed + 1, 2.4, 1, 60, 1, 4) * wob, spec(N, seed + 2, 2.4) * wob), r
def redwood(P):
    e, i, r = ridges(70, 58, .10, 9); e2, i2, _ = ridges(73, 230, .07, 5); f = spec(N, 76, 1.4, 6, 250, 1, 15); h = st(0, .055, e) * .085 + st(0, .02, e2) * .018 + f * .0035 + r.uniform(-1, 1, 58)[i] * .012; P.grid(h, shade(['#2c1a16', '#5e3526', '#8a4e36', '#a86a4c'], .12 + .62 * st(0, .06, e) + .10 * f + .1 * r.uniform(-1, 1, 58)[i]), .92)
def oak(P):
    e, i, r = ridges(80, 90, .22, 9); e2, _, _ = ridges(83, 340, .3, 5); f = spec(N, 86, 1.5, 4, 250, 1, 4); h = st(0, .045, e) * .075 + st(0, .018, e2) * .016 + f * .004; t = .14 + .55 * st(0, .035, e) + .10 * f; c = shade(['#1f1a18', '#4a3c34', '#75655a', '#948677'], t); m = st(.5, 1.3, spec(N, 87, 2) + .4 * f) * st(.01, .03, e); P.grid(h, mix(c, shade(['#46542a', '#7c8a44'], .5 + .2 * f), m[..., None] * .7), .92)
def aspen(P):
    f = spec(N, 90, 1.8, 2, 250, 7, 1); h = f * .0035 + spec(N, 91, 2.4) * .004; c = shade(['#a8a490', '#cfccb8', '#e6e3d2'], .55 + .14 * f + .1 * spec(N, 92, 1.8)); r = rng(93); g = (np.arange(N) + .5) / N; X, Y = np.meshgrid(g, g); d = np.zeros((N, N))
    for _ in range(26): x, y = r.uniform(0, 1, 2); L = r.uniform(.02, .10); W = r.uniform(.004, .013); dx = np.abs(X - x); dx = np.minimum(dx, 1 - dx); dy = np.abs(Y - y); dy = np.minimum(dy, 1 - dy); d = np.maximum(d, st(1.15, .75, np.hypot(dx / L, dy / W) + .16 * spec(N, 94, 1)))
    for _ in range(130): x, y = r.uniform(0, 1, 2); dx = np.abs(X - x); dx = np.minimum(dx, 1 - dx); dy = np.abs(Y - y); dy = np.minimum(dy, 1 - dy); d = np.maximum(d, .7 * st(1.2, .7, np.hypot(dx / r.uniform(.006, .02), dy / .0022)))
    P.grid(h - d * .012 + st(.1, .5, d) * st(.95, .5, d) * .008, mix(c, rgb('#2e2824'), d[..., None] * .9), .7)
def planks(P):
    n = 8; g = (np.arange(N) + .5) / N; X, Y = np.meshgrid(g, g); k = (X * n).astype(int); u = X * n - k; r = rng(100); off = r.uniform(0, 1, n)[k]; Yo = (Y + off) % 1; end = np.minimum(Yo, 1 - Yo); gr = np.stack([spec(N, 101 + i, 1.5, 2, 250, 1, 22) for i in range(2)]); f = np.where(k % 2, gr[0], gr[1]); f = f[(np.arange(N)[:, None] + (off * N).astype(int)) % N, np.arange(N)[None]]
    bow = r.uniform(-1, 1, n)[k]; gap = np.minimum(np.minimum(u, 1 - u) / n, end); h = st(0, .007, gap) * .030 + f * .0014 + bow * .005 * (u - .5) + r.uniform(-1, 1, n)[k] * .004 + spec(N, 104, 2) * .0015; kn = np.zeros((N, N))
    for _ in range(11): x = (int(r.integers(n)) + r.uniform(.3, .7)) / n; y = r.uniform(); dy = np.abs(Y - y); dy = np.minimum(dy, 1 - dy); q = np.hypot((X - x) / .013, dy / .022); kn = np.maximum(kn, st(1.4, .5, q)); f = f + np.sin(q * 5) * np.exp(-q * .55) * 1.1
    t = .5 + .17 * f + .16 * r.uniform(-1, 1, n)[k]; c = shade(['#4e3322', '#7c5436', '#a2744c', '#bd9064'], t) * (1 - .55 * kn)[..., None] * (.35 + .65 * st(0, .010, gap))[..., None]; nail = np.zeros((N, N))
    for i in range(n):
        for s in (.022, 1 - .022):
            for q in (.25, .75): dy = np.abs(((Y + r.uniform(0, 1, n)[0] * 0 + off - s + .5) % 1) - .5); nail = np.maximum(nail, st(.0052, .0034, np.hypot(X - (i + q) / n, np.where(k == i, dy, 9))))
    P.grid(h + nail * .003, mix(c, rgb('#3a3634'), nail[..., None]), .74 - .3 * nail)
def shingles(P):
    r = rng(110); rows = 8; P.grid(np.full((N, N), -.05), rgb('#2a211c'), .9)
    for j in range(rows):
        xs = [-1.0 + r.uniform(0, .2)]
        while xs[-1] < xs[0] + 1.86: xs.append(xs[-1] + r.uniform(.15, .27))
        xs[-1] = xs[0] + 2.0
        for a, b in zip(xs[:-1], xs[1:]):
            if b - a < .05: continue
            y0 = 1 - (j + 1) / rows * 2 + r.uniform(-.014, .014); L = .52; w = (b - a) - .010; nx, ny = 7, 13; X, Y = np.meshgrid(np.linspace(0, 1, nx), np.linspace(0, 1, ny)); tilt = r.uniform(-.012, .012); th = .024 + r.uniform(-.004, .006); g = np.sin(X * 40 * (b - a) * 9 + r.uniform(0, 6) + np.sin(Y * 3) * .6) * .0016 + np.sin(X * 97 + 3 * np.sin(Y * 5)) * .0009
            ch = r.uniform(-.012, .012, nx)[None] * (Y < .01); z = .060 * (1 - Y) + tilt * (X - .5) + g - (np.abs(X - .5) > .49) * .006 - (Y < .01) * .004; top = np.stack([a + .005 + X * w, y0 + Y * L + ch, z], -1).reshape(-1, 3); bot = top.copy(); bot[:, 2] -= th; v = np.r_[top, bot]; q = lambda o: np.array([[o + i * nx + k, o + i * nx + k + 1, o + (i + 1) * nx + k + 1, o + (i + 1) * nx + k] for i in range(ny - 1) for k in range(nx - 1)]); M = nx * ny
            edge = [np.array([[k + 1, k, M + k, M + k + 1] for k in range(nx - 1)]), np.array([[i * nx, (i + 1) * nx, M + (i + 1) * nx, M + i * nx] for i in range(ny - 1)]), np.array([[(i + 1) * nx - 1 + nx, (i + 1) * nx - 1, M + (i + 1) * nx - 1, M + (i + 1) * nx - 1 + nx] for i in range(ny - 1)])]
            tone = r.uniform(.6, 1.3); hue = shade(['#7a6a5c', '#8f7a66', '#a88e74'], np.array(r.uniform())); streak = 1 + g.reshape(-1) * 70 + r.normal(0, .05, M); col = np.r_[hue * tone * np.clip(streak, .5, 1.5)[:, None] * (.72 + .4 * (1 - Y.reshape(-1)[:, None])), np.tile(hue * tone * .5, (M, 1))]; P.wrap(v, np.r_[q(0), *edge], np.c_[col, np.full(2 * M, .85)])
def masonry(P):
    r = rng(120); rows = 9; g = (np.arange(N) + .5) / N; X, Y = np.meshgrid(g, g); hs = r.uniform(.8, 1.25, rows); yb = np.r_[0, np.cumsum(hs / hs.sum())]; wx = spec(N, 121, 2.2, 2, 40) * 2.6; wy = spec(N, 122, 2.2, 2, 40) * 2.6; d = np.zeros((N, N)); tone = d.copy(); tl = d.copy()
    for j in range(rows):
        m = int(r.integers(4, 7)); ws = r.uniform(.65, 1.35, m); xb = np.r_[0, np.cumsum(ws / ws.sum())] + r.uniform(0, 1)
        for i in range(m): x0, x1 = xb[i], xb[i + 1]; u = (X - x0) % 1; ins = (u < x1 - x0) & (Y >= yb[j]) & (Y < yb[j + 1]); a = np.minimum(u, x1 - x0 - u); b = np.minimum(Y - yb[j], yb[j + 1] - Y); R = .018; q = np.where((a < R) & (b < R), R - np.hypot(R - a, R - b), np.minimum(a, b)); d = np.where(ins, q, d); tone = np.where(ins, r.uniform(-1, 1), tone); tl = np.where(ins, (u - (x1 - x0) / 2) * r.uniform(-1, 1) + r.uniform(-.1, .1), tl)
    d, tone, tl = (warp(k, wx, wy) for k in (d, tone, tl)); s = st(.003, .017, d); f, _, _ = facets(123, 300, tilt=.8); h = s * .055 + tl * .10 * s + s * (warp(f, wx * 2, wy * 2) * .006 + spec(N, 124, 2.7) * .006) + (1 - s) * spec(N, 125, 1.8) * .003; c = shade(['#6d6660', '#8f867b', '#aea291', '#c4b69e'], .5 + .28 * tone + .12 * spec(N, 126, 1.2)); P.grid(h, mix(shade(['#7c7266', '#a09484'], .5 + .2 * spec(N, 127, .8)) * .75, c, s[..., None]), .86)
def plaster(P):
    t = spec(N, 130, 2.6, 1, 30, 1, 1.8); h = t * .004 + np.maximum(spec(N, 131, 2, 4, 90, 1.7, .6), -.4) * .0022 + spec(N, 132, .6, 50) * .0006; e = st(.012, 0, warp(ridges(133, 9, 1, 12)[0], 0, 0)) * (spec(N, 135, 2.4) > .55); c = shade(['#c8bba0', '#e2d8c0', '#f0e9d6'], .55 + .15 * t + .08 * spec(N, 136, 1.4)); s = st(1.0, 1.9, spec(N, 137, 2.2)); P.grid(h - e * .006 - s * .008, mix(c * (1 - .45 * e)[..., None], shade(['#a08a6c', '#b89e7c'], .5 + .2 * spec(N, 138, 1)), s[..., None] * .8), .9)
def thatch(P):
    r = rng(140); P.grid(np.full((N, N), -.04), rgb('#4a3a20'), .95); n = 9000; x = r.uniform(-1, 1, n); y = r.uniform(-1, 1, n); a = r.normal(1.5708, .12, n); L = r.uniform(.25, .5, n); w = r.uniform(.0035, .007, n); z = r.uniform(0, .05, n); V = []
    for t in (0, .5, 1):
        for e in (-1, 0, 1): V.append(np.stack([x + np.cos(a) * L * (t - .5) - np.sin(a) * w * e, y + np.sin(a) * L * (t - .5) + np.cos(a) * w * e, z + (.5 - t) * .05 + (e == 0) * w * .9], -1))
    V = np.stack(V, 1); f0 = np.array([[0, 1, 4, 3], [1, 2, 5, 4], [3, 4, 7, 6], [4, 5, 8, 7]]); c = shade(['#7a6030', '#b8944c', '#dcc07a', '#8a7a50'], r.uniform(0, 1, n))
    for ox in (-S, 0, S):
        for oy in (-S, 0, S):
            k = (np.abs(x + ox) < 1.3) & (np.abs(y + oy) < 1.3); m = int(k.sum())
            if m: P.add((V[k] + np.array([ox, oy, 0])).reshape(-1, 3), (f0[None] + np.arange(m)[:, None, None] * 9).reshape(-1, 4), np.c_[np.repeat(c[k], 9, 0), np.full(m * 9, .7)])
def weave(P):
    n = 64; g = (np.arange(N) + .5) / N * n; X, Y = np.meshgrid(g, g); jx = spec(N, 150, 2, 2, 60, 1, 10) * .10; jy = spec(N, 151, 2, 2, 60, 10, 1) * .10; X = X + jx; Y = Y + jy; i, j = np.floor(X).astype(int) % n, np.floor(Y).astype(int) % n; over = (i + j) % 2; u = X - np.floor(X) - .5; v = Y - np.floor(Y) - .5; warpT = np.sqrt(np.maximum(0, .25 - u * u * .98)) * (.8 + .5 * np.cos(v * 3.14159)) * over; weft = np.sqrt(np.maximum(0, .25 - v * v * .98)) * (.8 + .5 * np.cos(u * 3.14159)) * (1 - over); h = np.maximum(warpT, weft); r = rng(152); t = np.where(over, r.uniform(-1, 1, n)[i], r.uniform(-1, 1, n)[j]); P.grid(h * .022 + spec(N, 153, .4, 60) * .0008, shade(['#8a8a8a', '#bcbcbc', '#e4e4e4'], .35 + .75 * (h - .3) + .13 * t + .05 * spec(N, 154, 1.6)), .9)
def leather(P):
    r = rng(160); d1, d2, i = worley(N, r.uniform(0, 1, (2600, 2))); e = d2 - d1; cr = st(.02, 0, warp(ridges(161, 26, 1, 14)[0], 0, 0)); h = st(0, .012, e) * .006 + spec(N, 163, 2.4) * .006 - cr * .006; P.grid(h, shade(['#5a4030', '#8a644a', '#a88062'], .35 + .3 * st(0, .012, e) + .14 * spec(N, 164, 1.8) + .1 * cr), .52 - .12 * st(0, .012, e) + .06 * spec(N, 165, 1.5))
def metal(P):
    r = rng(170); d1, d2, i = worley(N, r.uniform(0, 1, (210, 2))); h = np.minimum(d1, .05) ** 2 * 3.2 + spec(N, 171, 2) * .0010 + spec(N, 172, 1.2, 8, 250, 9, 1) * .0006; ru = st(.7, 1.8, spec(N, 173, 1.8)); P.grid(h, mix(shade(['#a0a0a0', '#c0c0c0', '#e0e0e0'], .5 + .12 * spec(N, 174, 1.2, 4, 250, 9, 1)), rgb('#6e5a4c'), ru[..., None] * .55), np.clip(.30 + .10 * spec(N, 175, 1.4) + ru * .35, .15, .95))
def timber(P):
    gr = spec(N, 181, 1.5, 2, 250, 1, 24); r = rng(180); g = (np.arange(N) + .5) / N; X, Y = np.meshgrid(g, g); f = warp(gr, spec(N, 182, 3, 1, 8) * 5, 0 * X); kn = np.zeros((N, N))
    for _ in range(34): x, y = r.uniform(0, 1, 2); s = r.uniform(.5, 1.1); dx = np.abs(X - x); dx = np.minimum(dx, 1 - dx); dy = np.abs(Y - y); dy = np.minimum(dy, 1 - dy); q = np.hypot(dx / (.009 * s), dy / (.017 * s)); kn = np.maximum(kn, st(1.4, .5, q)); f = f + np.sin(q * 5) * np.exp(-q * .5)
    ck = st(1.7, 2.6, spec(N, 183, 1.8, 3, 120, 1, 14)); P.grid(f * .0014 + spec(N, 184, 2.4) * .003 - ck * .007, shade(['#4a3222', '#7c5436', '#a2744c', '#bd9064'], .5 + .17 * f + .06 * spec(N, 185, 2)) * (1 - .5 * kn - .55 * ck * (1 - kn))[..., None], .72)
MATS = dict(timber=timber, turf=turf, litter=litter, soil=soil, pebbles=pebbles, granite=granite, sandstone=sandstone, sand=sand, snow=snow, redwood=redwood, oak=oak, aspen=aspen, planks=planks, shingles=shingles, masonry=masonry, plaster=plaster, thatch=thatch, weave=weave, leather=leather, metal=metal)
if __name__ == '__main__':
    out = sys.argv[1]; os.makedirs(out, exist_ok=True)
    for name in (sys.argv[2].split(',') if len(sys.argv) > 2 else MATS): P = Pile(); MATS[name](P); bake(P, out, name, 512)
