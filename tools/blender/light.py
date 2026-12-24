"""Bakes how much sky, and what colour of bounced light, reaches every part of the valley (Cycles).

node tools/blender/export.mjs WORLD; python tools/blender/light.py WORLD 0|1|2|3   (one height each)
python tools/blender/light.py WORLD pack assets
Four layers of light probes follow the land. Each probe is four tiny tiles facing the corners of a
tetrahedron, enough to rebuild the light arriving from any side.
"""
import sys, os, json, time, numpy as np
D, what = sys.argv[1], sys.argv[2]; M = json.loads(open(f'{D}/meta', 'rb').read()); G = 320; H = (.55, 3.2, 10., 26.); HALF = M['world'] / 2; N = int(M['N']); S3 = 3 ** -.5; T4 = np.array([[1, 1, 1], [-1, 1, -1], [1, -1, -1], [-1, -1, 1]]) * S3 # y up, as in the game
load = lambda k, t=np.float32: np.fromfile(f'{D}/{k}', t)
def land(x, z):
    h = load('height').reshape(N, N); u = np.clip((x + HALF) / M['world'] * (N - 1), 0, N - 1.001); v = np.clip((z + HALF) / M['world'] * (N - 1), 0, N - 1.001); i, j = u.astype(int), v.astype(int); a, b = u - i, v - j
    return (h[j, i] * (1 - a) + h[j, i + 1] * a) * (1 - b) + (h[j + 1, i] * (1 - a) + h[j + 1, i + 1] * a) * b
B = lambda p: np.stack([p[..., 0], -p[..., 2], p[..., 1]], -1) # game axes to Blender axes
def bake(layer):
    import bpy
    t0 = time.time(); bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; sc.render.engine = 'CYCLES'; cy = sc.cycles; cy.device = 'CPU'; cy.max_bounces = 5; cy.diffuse_bounces = 5; cy.use_denoising = False; cy.use_adaptive_sampling = False; r = np.random.default_rng(3)
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; nt = w.node_tree; bg = nt.nodes['Background']; tc = nt.nodes.new('ShaderNodeTexCoord'); sp = nt.nodes.new('ShaderNodeSeparateXYZ'); mt = nt.nodes.new('ShaderNodeMath'); mt.operation = 'GREATER_THAN'; mt.inputs[1].default_value = 0; nt.links.new(tc.outputs['Generated'], sp.inputs[0]); nt.links.new(sp.outputs['Z'], mt.inputs[0]); nt.links.new(mt.outputs[0], bg.inputs['Strength']); bg.inputs['Color'].default_value = (1, 1, 1, 1)
    def mat(name, col=None):
        m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); o = nt.nodes.new('ShaderNodeOutputMaterial'); d = nt.nodes.new('ShaderNodeBsdfDiffuse'); nt.links.new(d.outputs[0], o.inputs[0])
        if col is None: a = nt.nodes.new('ShaderNodeAttribute'); a.attribute_name = 'c'; nt.links.new(a.outputs['Color'], d.inputs['Color'])
        else: d.inputs['Color'].default_value = (*col, 1)
        return m
    def mesh(name, v, f, m, col=None):
        me = bpy.data.meshes.new(name); k = f.shape[1]; me.vertices.add(len(v)); me.vertices.foreach_set('co', np.ascontiguousarray(v, np.float32).ravel()); me.loops.add(f.size); me.loops.foreach_set('vertex_index', np.ascontiguousarray(f, np.int32).ravel()); me.polygons.add(len(f)); me.polygons.foreach_set('loop_start', np.arange(len(f), dtype=np.int32) * k); me.update(calc_edges=True)
        if col is not None: a = me.attributes.new('c', 'FLOAT_COLOR', 'POINT'); a.data.foreach_set('color', np.c_[col, np.ones(len(v))].astype(np.float32).ravel())
        me.materials.append(m); return me
    def put(me, M4=None): o = bpy.data.objects.new(me.name, me); sc.collection.objects.link(o); (M4 is not None) and setattr(o, 'matrix_world', M4); return o
    n = N; x = np.linspace(-HALF, HALF, n); X, Z = np.meshgrid(x, x); hh = load('height').reshape(n, n); q = np.arange(n * n).reshape(n, n); f = np.stack([q[:-1, :-1], q[1:, :-1], q[1:, 1:], q[:-1, 1:]], -1).reshape(-1, 4); gr = load('ground', np.uint8).reshape(512, 512, 3) / 255.; gr = gr ** 2; ci = np.clip(((x + HALF) / M['world'] * 512).astype(int), 0, 511); put(mesh('land', B(np.stack([X, hh, Z], -1)).reshape(-1, 3), f, mat('land'), gr[np.ix_(ci, ci)].reshape(-1, 3)))
    MT = dict(wood=mat('wood', (.16, .10, .07)), autumn=mat('autumn', (.52, .22, .06)), leaf=mat('leaf', (.13, .24, .06)), rock=mat('rock', (.30, .27, .25)), prop=mat('prop')); from mathutils import Matrix; C = np.array([[1, 0, 0, 0], [0, 0, -1, 0], [0, 1, 0, 0], [0, 0, 0, 1.]])
    for e in M['list']:
        k = e['k']; p = load(k + '.pos').reshape(-1, 3); ix = load(k + '.idx', np.uint32).reshape(-1, 3); m4 = load(k + '.mat').reshape(-1, 3, 4)
        if e['keep'] < 1: ix = ix[:len(ix) // 2 * 2].reshape(-1, 2, 3); ix = ix[r.uniform(size=len(ix)) < e['keep']].reshape(-1, 3)
        if not len(ix): continue
        me = mesh(k, B(p), ix, MT[e['kind']], load(k + '.col').reshape(-1, 3) if e['col'] else (np.full((len(p), 3), .4) if e['kind'] == 'prop' else None))
        for a in m4: put(me, Matrix((C @ np.vstack([a, [0, 0, 0, 1]]) @ C.T).tolist()))
    # the probes: a small tile for each direction, lying on its own texel
    g = (np.arange(G) + .5) / G * M['world'] - HALF; X, Z = np.meshgrid(g, g); Y = land(X, Z) + H[layer]; P = np.stack([X, Y, Z], -1).reshape(-1, 3); V, U = [], []
    for d in range(4):
        nn = T4[d]; s = np.cross(nn, [0, 1, 0]); s /= np.linalg.norm(s); t = np.cross(nn, s); c = np.array([-s - t, s - t, s + t, -s + t]) * .02; v = (P[:, None] + c[None]); a = B(v[0]); nb = np.cross(a[1] - a[0], a[2] - a[0]); flip = nb @ B(nn) < 0; o = [3, 2, 1, 0] if flip else [0, 1, 2, 3]; i, j = np.meshgrid(np.arange(G), np.arange(G)); x0 = i.ravel() + (d % 2) * G; y0 = j.ravel() + (d // 2) * G; uv = np.stack([np.c_[x0, y0], np.c_[x0 + 1, y0], np.c_[x0 + 1, y0 + 1], np.c_[x0, y0 + 1]], 1) / (2 * G); V.append(v[:, o]); U.append(uv)
    V = np.concatenate(V).reshape(-1, 3); U = np.concatenate(U).reshape(-1, 2); pm = mat('probe', (.8, .8, .8)); me = mesh('probe', B(V), np.arange(len(V)).reshape(-1, 4), pm); uvl = me.uv_layers.new(name='uv'); uvl.data.foreach_set('uv', U.astype(np.float32).ravel()); ob = put(me)
    for a in ('visible_diffuse', 'visible_glossy', 'visible_transmission', 'visible_volume_scatter', 'visible_shadow'): setattr(ob, a, False)
    im = bpy.data.images.new('b', 2 * G, 2 * G, float_buffer=True); im.colorspace_settings.name = 'Non-Color'; nd = pm.node_tree.nodes.new('ShaderNodeTexImage'); nd.image = im; pm.node_tree.nodes.active = nd; bpy.context.view_layer.objects.active = ob; ob.select_set(True); print('built', layer, round(time.time() - t0, 1), flush=True)
    for name, spp in (('DIRECT', 40), ('INDIRECT', 40)):
        cy.samples = spp; bpy.ops.object.bake(type='DIFFUSE', pass_filter={name}, margin=0, use_clear=True); a = np.empty(4 * G * G * 4, np.float32); im.pixels.foreach_get(a); a = a.reshape(2 * G, 2 * G, 4)[..., :3]; np.save(f'{D}/{name}{layer}.npy', np.stack([a[(d // 2) * G:(d // 2 + 1) * G, (d % 2) * G:(d % 2 + 1) * G] for d in range(4)])); print(name, layer, 'mean', a.mean((0, 1)).round(3), round(time.time() - t0, 1), flush=True)
def smooth(a, ok, it):
    """Fill probes that sit inside something solid from their neighbours, then take out the grain."""
    w = ok.astype(float); a = a * w[..., None]; sh = ((1, 0), (-1, 0), (1, 1), (-1, 1))
    for _ in range(6): n = sum(np.roll(a, s, x) for s, x in sh); k = sum(np.roll(w, s, x) for s, x in sh); m = (w == 0) & (k > 0); a[m] = n[m] / k[m][:, None]; w[m] = 1
    for _ in range(it): a = a * .5 + sum(np.roll(a, s, x) for s, x in sh) * .125
    return a
def pack(out):
    from PIL import Image
    top, bot = [], []
    for l in range(4):
        d = np.load(f'{D}/DIRECT{l}.npy').mean(-1); i = np.load(f'{D}/INDIRECT{l}.npy'); V0 = d.mean(0); ok = V0 > .012; L1 = np.stack([(d * T4[:, k, None, None]).mean(0) * 3 for k in range(3)], -1) # E(n) = V0 + L1.n
        a = smooth(np.dstack([L1, V0]), ok, 1); inn = i.mean(0); alb = inn / np.maximum(1 - V0, .08)[..., None]; alb = smooth(np.clip(alb, 0, 1), ok, 3); top.append(np.dstack([a[..., :3] * .8 + .5, np.sqrt(np.clip(a[..., 3:], 0, 1))])); bot.append(np.sqrt(np.clip(alb * 1.6, 0, 1))); print(l, 'sky', V0.mean().round(3), 'solid', (~ok).mean().round(4), 'bounce', alb.mean((0, 1)).round(3), 'L1', a[..., :3].mean((0, 1)).round(3), np.abs(a[..., :3]).max())
    q = lambda l: np.concatenate([np.concatenate(l[:2], 1), np.concatenate(l[2:], 1)], 0); a, b = q(top), q(bot); sheet = np.concatenate([np.concatenate([a[..., :3], np.repeat(a[..., 3:], 3, 2)], 1), np.concatenate([b, np.zeros_like(b)], 1)], 0) # [direction | amount] over [bounce colour]
    Image.fromarray((np.clip(np.concatenate([np.concatenate([a[..., :3], b], 1)], 0), 0, 1) * 255 + .5).astype(np.uint8)).save(f'{out}/light-a.png', optimize=True); Image.fromarray((np.clip(a[..., 3], 0, 1) * 255 + .5).astype(np.uint8)).save(f'{out}/light-b.png', optimize=True); print([os.path.getsize(f'{out}/light-{k}.png') // 1024 for k in 'ab'], 'KB')
pack(sys.argv[3]) if what == 'pack' else bake(int(what))
