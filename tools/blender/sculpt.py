"""A small sculpting kit for Blender: shapes are melted together as distance fields, meshed densely, reduced
to a light mesh, and everything lost on the way is baked back into an atlas (colour, normal, wear).

Axes are the game's: x to the figure's left, y up, z forward. Units are metres.
"""
import os, json, math, struct, time, numpy as np
from scipy import ndimage as nd
F = np.float32
def hexc(h): h = h.lstrip('#'); return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]) ** 2.2
def col(c): return hexc(c) if isinstance(c, str) else np.asarray(c, float)
def euler(rx=0, ry=0, rz=0): c, s = math.cos, math.sin; X = np.array([[1, 0, 0], [0, c(rx), -s(rx)], [0, s(rx), c(rx)]]); Y = np.array([[c(ry), 0, s(ry)], [0, 1, 0], [-s(ry), 0, c(ry)]]); Z = np.array([[c(rz), -s(rz), 0], [s(rz), c(rz), 0], [0, 0, 1]]); return Y @ X @ Z
def ss(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def _table(n=40, k=4): c = np.fft.rfftn(np.random.default_rng(5).uniform(-1, 1, (n,) * 3)); m = n * k; q = np.repeat(np.repeat(np.repeat(np.fft.irfftn(c, (n,) * 3), k, 0), k, 1), k, 2); q = nd.uniform_filter(nd.uniform_filter(q, k, mode='wrap'), k, mode='wrap'); return (q / np.abs(q).max()).astype(F)
_N = _table()
def noise(x, y, z, seed=0):
    """Smooth noise in -1..1 with one bump to a unit."""
    q = np.broadcast_arrays(*[np.asarray(a, F) for a in (x, y, z)]); return nd.map_coordinates(_N, [q[i] * F(4) + F(seed * 29.3 + o) for i, o in enumerate((0., 45.3, 95.1))], order=1, mode='grid-wrap', prefilter=False)
def fbm(x, y, z, o=3, seed=0): return sum(noise(x * 2 ** i, y * 2 ** i, z * 2 ** i, seed + i) * .5 ** i for i in range(o)) / 1.75
def ridge(n): return 1 - np.abs(n) * 2
class Clay:
    def __init__(s, lo, hi, vox):
        s.lo, s.v = np.array(lo, float), vox; s.n = np.ceil((np.array(hi) - s.lo) / vox).astype(int) + 1; s.d = np.full(s.n, 1., F); s.c = np.zeros((*s.n, 3), F); s.m = np.zeros((*s.n, 2), F) # roughness, metal
        s.ax = [(s.lo[i] + np.arange(s.n[i]) * vox).astype(F) for i in range(3)]
    def box_(s, lo, hi):
        a = np.clip(np.floor((np.array(lo) - s.lo) / s.v).astype(int), 0, s.n - 1); b = np.clip(np.ceil((np.array(hi) - s.lo) / s.v).astype(int) + 1, 1, s.n); sl = tuple(slice(x, max(x + 1, y)) for x, y in zip(a, b)); return sl, np.meshgrid(*[s.ax[i][sl[i]] for i in range(3)], indexing='ij', sparse=True)
    def join(s, sl, d2, c, k, rough=.7, metal=0., cut=False, edge=3.):
        d = s.d[sl]; d2 = np.broadcast_to(d2, d.shape)
        if cut: h = np.clip(.5 - .5 * (d + d2) / k, 0, 1); s.d[sl] = d * (1 - h) - d2 * h + k * h * (1 - h)
        else: h = np.clip(.5 + .5 * (d - d2) / k, 0, 1); s.d[sl] = d * (1 - h) + d2 * h - k * h * (1 - h)
        if c is not None: w = np.clip((h - .5) * edge + .5, 0, 1)[..., None]; s.c[sl] += (col(c).astype(F) - s.c[sl]) * w; s.m[sl] += (np.array([rough, metal], F) - s.m[sl]) * w
        return s
    def local(s, p, R, r, pad): p = np.array(p, float); e = np.linalg.norm(r) + pad if R is not None else np.array(r) + pad; sl, (X, Y, Z) = s.box_(p - e, p + e); q = [X - F(p[0]), Y - F(p[1]), Z - F(p[2])]; return sl, (q if R is None else [sum(F(R[j][i]) * q[j] for j in range(3)) for i in range(3)])
    def ell(s, p, r, c, k=.008, R=None, **o): r = np.array(r, float) * np.ones(3); sl, q = s.local(p, R, r, k * 2 + .01); a = np.sqrt(sum((q[i] / F(r[i])) ** 2 for i in range(3))); b = np.sqrt(sum((q[i] / F(r[i] ** 2)) ** 2 for i in range(3))); return s.join(sl, a * (a - 1) / np.maximum(b, 1e-6), c, k, **o)
    def box(s, p, h, c, k=.002, r=.004, R=None, **o): h = np.array(h, float); sl, q = s.local(p, R, h, k * 2 + .01); a = [np.abs(q[i]) - F(h[i] - r) for i in range(3)]; return s.join(sl, np.sqrt(sum(np.maximum(x, 0) ** 2 for x in a)) + np.minimum(np.maximum(np.maximum(a[0], a[1]), a[2]), 0) - r, c, k, **o)
    def cyl(s, p, rad, h, c, k=.002, r=.002, R=None, **o): sl, q = s.local(p, R, (rad, h, rad), k * 2 + .01); a, b = np.hypot(q[0], q[2]) - (rad - r), np.abs(q[1]) - (h - r); return s.join(sl, np.sqrt(np.maximum(a, 0) ** 2 + np.maximum(b, 0) ** 2) + np.minimum(np.maximum(a, b), 0) - r, c, k, **o)
    def tor(s, p, RR, r, c, k=.002, R=None, flat=1., **o): sl, q = s.local(p, R, (RR + r, r * max(1, flat), RR + r), k * 2 + .01); return s.join(sl, np.hypot(np.hypot(q[0], q[2]) - RR, q[1] / flat) - r, c, k, **o)
    def cap(s, a, b, ra, rb, c, k=.006, **o):
        a, b = np.array(a, float), np.array(b, float); m = max(ra, rb) + k * 2 + .008; sl, (X, Y, Z) = s.box_(np.minimum(a, b) - m, np.maximum(a, b) + m); e = b - a; L = e @ e + 1e-12; t = np.clip(((X - a[0]) * e[0] + (Y - a[1]) * e[1] + (Z - a[2]) * e[2]) / L, 0, 1).astype(F); return s.join(sl, np.sqrt((X - F(a[0]) - F(e[0]) * t) ** 2 + (Y - F(a[1]) - F(e[1]) * t) ** 2 + (Z - F(a[2]) - F(e[2]) * t) ** 2) - (F(ra) + F(rb - ra) * t), c, k, **o)
    def tube(s, pts, rad, c, k=.004, sub=4, **o):
        """A smooth tube through points with a radius at each."""
        p = spline(pts, sub); r = np.interp(np.linspace(0, len(pts) - 1, len(p)), np.arange(len(pts)), np.ones(len(pts)) * rad)
        lo, hi = (p - r[:, None]).min(0) - k * 2 - .006, (p + r[:, None]).max(0) + k * 2 + .006; sl, (X, Y, Z) = s.box_(lo, hi); D = None
        for i in range(len(p) - 1): a, e = p[i], p[i + 1] - p[i]; t = np.clip(((X - a[0]) * e[0] + (Y - a[1]) * e[1] + (Z - a[2]) * e[2]) / (e @ e + 1e-12), 0, 1).astype(F); q = np.sqrt((X - F(a[0]) - F(e[0]) * t) ** 2 + (Y - F(a[1]) - F(e[1]) * t) ** 2 + (Z - F(a[2]) - F(e[2]) * t) ** 2) - (F(r[i]) + F(r[i + 1] - r[i]) * t); D = q if D is None else np.minimum(D, q)
        return s.join(sl, D, c, k, **o)
    def fn(s, lo, hi, f, c, k=.004, **o): sl, q = s.box_(lo, hi); return s.join(sl, f(*q).astype(F), c, k, **o)
    def disp(s, lo, hi, f): sl, q = s.box_(lo, hi); s.d[sl] += f(*q).astype(F); return s
    def paint(s, lo, hi, f, c, rough=None, metal=None):
        sl, q = s.box_(lo, hi); w = np.broadcast_to(f(*q).astype(F), s.d[sl].shape)[..., None]; s.c[sl] += ((c(*q) if callable(c) else col(c).astype(F)) - s.c[sl]) * w
        if rough is not None: s.m[sl][..., 0] += (rough - s.m[sl][..., 0]) * w[..., 0]
        if metal is not None: s.m[sl][..., 1] += (metal - s.m[sl][..., 1]) * w[..., 0]
        return s
    def tint(s, f, amt=.12): X, Y, Z = np.meshgrid(*s.ax, indexing='ij', sparse=True); near = np.abs(s.d) < s.v * 4; w = f(X, Y, Z); s.c *= (1 + amt * np.where(near, w, 0))[..., None].astype(F); return s
    def mesh(s):
        """Surface nets: one vertex to each cell the surface passes through."""
        d = np.pad(s.d, 1, constant_values=1.); n = d.shape; neg = d < 0; hole = nd.binary_fill_holes(neg) & ~neg; d[hole] = -s.v; neg |= hole; O = [(0, 0, 0), (1, 0, 0), (0, 1, 0), (1, 1, 0), (0, 0, 1), (1, 0, 1), (0, 1, 1), (1, 1, 1)]; cut = lambda a, o: a[o[0]:n[0] - 1 + o[0], o[1]:n[1] - 1 + o[1], o[2]:n[2] - 1 + o[2]]
        cnt = sum(cut(neg, o).astype(np.int8) for o in O); act = np.argwhere((cnt > 0) & (cnt < 8)); C = np.stack([d[act[:, 0] + o[0], act[:, 1] + o[1], act[:, 2] + o[2]] for o in O], 1); P = np.zeros((len(act), 3)); W = np.zeros(len(act))
        for i in range(8):
            for j in range(i + 1, 8):
                if sum(abs(a - b) for a, b in zip(O[i], O[j])) != 1: continue
                a, b = C[:, i], C[:, j]; m = (a < 0) != (b < 0); t = np.where(m, a / np.where(m, a - b, 1), 0); P += np.where(m[:, None], np.array(O[i]) + t[:, None] * (np.array(O[j]) - np.array(O[i])), 0); W += m
        P /= W[:, None]; idx = np.full([x - 1 for x in n], -1, np.int64); idx[tuple(act.T)] = np.arange(len(act)); Q = []
        for ax in range(3):
            u, v = (ax + 1) % 3, (ax + 2) % 3; a = np.moveaxis(neg, (ax, u, v), (0, 1, 2)); I = np.moveaxis(idx, (ax, u, v), (0, 1, 2)); A, B = a[:-1, 1:-1, 1:-1], a[1:, 1:-1, 1:-1]; e = np.argwhere(A != B); f = A[tuple(e.T)]; i, j, k = e.T; q = np.stack([I[i, j, k], I[i, j + 1, k], I[i, j + 1, k + 1], I[i, j, k + 1]], 1); q[~f] = q[~f][:, ::-1]; Q.append(q)
        Q = np.concatenate(Q); Q = Q[(Q >= 0).all(1)]; from scipy.sparse import coo_matrix; from scipy.sparse.csgraph import connected_components
        _, lb = connected_components(coo_matrix((np.ones(Q.size, bool), (Q.ravel(), np.roll(Q, 1, 1).ravel())), shape=(len(act),) * 2)); big = np.bincount(lb)[lb] > 120; mp = np.cumsum(big) - 1; Q = mp[Q[big[Q].all(1)]]; act, P = act[big], P[big]; g = act + P - 1; # crumbs swept up
        co = g.T; att = np.stack([nd.map_coordinates(s.c[..., i], co, order=1, mode='nearest') for i in range(3)] + [nd.map_coordinates(s.m[..., i], co, order=1, mode='nearest') for i in range(2)], 1); return (s.lo + g * s.v), Q, np.clip(att, 0, 1)
def spline(pts, sub=6):
    p = np.array(pts, float)
    if len(p) < 3: return p
    q = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]]); out = []
    for i in range(len(p) - 1):
        for t in np.arange(sub) / sub: a, b, c, d = q[i:i + 4]; out.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return np.array(out + [p[-1]])
def _run(k): return _job(k)
class Model:
    """Collects sculpted parts, then reduces, unwraps, bakes and writes them."""
    def __init__(s, bones): s.parts, s.bones = [], bones
    def add(s, clay, tris, weight, mt=0, scale=1., group=0, slot=0):
        """Mesh a sculpt, and reduce it by quadric error to about this many triangles."""
        import fast_simplification as fs
        v, f, a = clay.mesh() if isinstance(clay, Clay) else clay; t = np.concatenate([f[:, :3], f[:, [0, 2, 3]]]).astype(np.int32); c = v.mean(0); lv, lf = fs.simplify(((v - c) * 100).astype(F), t, target_reduction=max(0., 1 - tris / len(t))); lv = lv.astype(F)
        for g in range(8): # thin shells need several passes to come down
            if len(lf) < tris * 1.12: break
            lv, lf = fs.simplify(lv, lf.astype(np.int32), target_reduction=1 - tris / len(lf), agg=min(12, 8 + g))
        lv = lv / 100 + c; lf = lf[(lf[:, 0] != lf[:, 1]) & (lf[:, 1] != lf[:, 2]) & (lf[:, 0] != lf[:, 2])]
        q = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 3]] - v[f[:, 0]]); n = np.zeros_like(v); [np.add.at(n, f[:, i], q) for i in range(4)]; mv, mf = fs.simplify(((v - c) * 100).astype(F), t, target_reduction=.90); b0, b1, w = weight(lv) if callable(weight) else (weight, weight, 0.); o = np.ones(len(lv)); s.parts.append(dict(v=v, f=f, a=a, n=n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12), mv=mv / 100 + c, mf=mf, lv=lv, lf=lf.astype(np.uint32), w=np.stack([o * b0, o * b1, o * w], 1), mt=mt, scale=scale, group=group, slot=slot)); return s
    def sculpt(s, parts, names):
        """Shape the named parts side by side, one process to a core."""
        import multiprocessing as mp
        global _job
        def _job(k): m = Model(s.bones); parts[k](m); print(k, sum(len(p['lf']) for p in m.parts), flush=True); return m.parts
        with mp.get_context('fork').Pool(4) as pool: s.parts = [p for ps in pool.map(_run, names, chunksize=1) for p in ps]
        return s
    def bake(s, out, name, size=2048, ao=24, log=True, lods=()):
        import bpy
        from PIL import Image
        t0 = time.time(); say = lambda *a: log and print(f'{time.time() - t0:5.1f}s', *a, flush=True); bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; sc.render.engine = 'CYCLES'; cy = sc.cycles; cy.device = 'CPU'; cy.use_denoising = False; cy.use_adaptive_sampling = False; w = bpy.data.worlds.new('w'); sc.world = w
        G2B = lambda v: np.stack([v[:, 0], -v[:, 2], v[:, 1]], 1); B2G = lambda v: np.stack([v[:, 0], v[:, 2], -v[:, 1]], 1)
        def build(nm, v, f, a=None):
            me = bpy.data.meshes.new(nm); k = f.shape[1]; me.vertices.add(len(v)); me.vertices.foreach_set('co', G2B(v).astype(F).ravel()); me.loops.add(f.size); me.loops.foreach_set('vertex_index', f.astype(np.int32).ravel()); me.polygons.add(len(f)); me.polygons.foreach_set('loop_start', np.arange(len(f), dtype=np.int32) * k); me.update(calc_edges=True); me.polygons.foreach_set('use_smooth', np.ones(len(f), bool))
            if a is not None:
                for n, q in (('c', np.c_[a[:, :3], np.ones(len(v))]), ('r', np.c_[a[:, 3:5], np.ones(len(v)), np.ones(len(v))])): t = me.attributes.new(n, 'FLOAT_COLOR', 'POINT'); t.data.foreach_set('color', q.astype(F).ravel())
            ob = bpy.data.objects.new(nm, me); sc.collection.objects.link(ob); return ob
        def only(*o): bpy.ops.object.select_all(action='DESELECT'); [x.select_set(True) for x in o]; bpy.context.view_layer.objects.active = o[-1]
        def mat(attr=None, ch=None):
            m = bpy.data.materials.new('m'); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); o = nt.nodes.new('ShaderNodeOutputMaterial'); e = nt.nodes.new('ShaderNodeEmission' if attr else 'ShaderNodeBsdfDiffuse'); nt.links.new(e.outputs[0], o.inputs[0])
            if attr: a = nt.nodes.new('ShaderNodeAttribute'); a.attribute_name = attr; nt.links.new(a.outputs['Color'], e.inputs['Color'])
            return m
        # occlusion, gathered on a tenth of the sculpt while the parts sit together, plus the finest creases from the sculpt itself
        hi = [build('hi%d' % i, p['mv'], p['mf']) for i, p in enumerate(s.parts)]; say('sculpt', sum(len(p['f']) for p in s.parts), 'quads'); w.light_settings.distance = .12; grey = mat()
        for h in hi: h.data.materials.append(grey); t = h.data.attributes.new('ao', 'FLOAT_COLOR', 'POINT'); h.data.color_attributes.active_color = h.data.color_attributes['ao']
        cy.samples = ao; alt = sorted({p['group'] for p in s.parts}) if any(p['slot'] for p in s.parts) else [0] # alternatives never shade each other
        for g in alt:
            on = [h for h, p in zip(hi, s.parts) if len(alt) == 1 or p['group'] == g]; see = [h for h, p in zip(hi, s.parts) if len(alt) == 1 or p['group'] == g or (p['group'] == 0 and g < 48)]
            for h in hi: h.hide_render = h not in see
            only(*on); bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
        say('occlusion')
        from scipy.spatial import cKDTree
        for h, p in zip(hi, s.parts):
            q = np.empty(len(p['mv']) * 4, F); h.data.attributes['ao'].data.foreach_get('color', q); dd, ii = cKDTree(p['mv']).query(p['v'], k=4, workers=4); k = 1 / (dd + 1e-4); k /= k.sum(1, keepdims=True); o = (q.reshape(-1, 4)[ii, 0] * k).sum(1); m, c = np.zeros_like(p['v']), np.zeros(len(p['v'])); [(np.add.at(m, p['f'][:, i], p['v'][p['f'][:, j]]), np.add.at(c, p['f'][:, i], 1)) for i, j in ((0, 1), (1, 2), (2, 3), (3, 0))]
            u = np.einsum('ij,ij->i', m / np.maximum(c, 1)[:, None] - p['v'], p['n']) / np.maximum(np.linalg.norm(p['v'][p['f'][:, 0]] - p['v'][p['f'][:, 1]], axis=1).mean(), 1e-6); p['ao'] = o * (1 - np.clip(u * 2.2, 0, .5)); p['a'][:, :3] *= (1 + np.clip(-u * 1.1, 0, .35))[:, None] # worn, lighter edges
        # the light mesh: reduced by quadric error, cut into charts and packed
        import xatlas
        at = xatlas.Atlas(); L = []
        for p in s.parts: L.append((p['lv'], p['lf'])); at.add_mesh((p['lv'] * p['scale']).astype(F), p['lf'])
        say('reduced to', sum(len(f) for _, f in L)); co = xatlas.ChartOptions(); co.max_iterations = 2; co.normal_deviation_weight = 1.2; co.max_cost = 3.; po = xatlas.PackOptions(); po.padding = 3; po.resolution = size; po.bilinear = True; po.create_image = False; po.bruteForce = False
        area = sum(np.linalg.norm(np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]]), axis=1).sum() / 2 * p['scale'] ** 2 for (v, f), p in zip(L, s.parts)); po.texels_per_unit = math.sqrt(size * size * .74 / area)
        while True: # until everything fits one sheet
            at.generate(co, po)
            if at.atlas_count == 1 and max(at.width, at.height) <= size: break
            po.texels_per_unit *= .95
        say('charts', at.chart_count, 'sheet', at.width, at.height, 'use %.2f' % at.utilization)
        S = np.zeros((size, size, 8), F); hit = np.zeros((size, size), bool); P, U, I, BW, X, base = [], [], [], [], [], 0; sc_ = 1 / max(at.width, at.height)
        for k, p in enumerate(s.parts):
            vm, f, uv = at[k]; v = L[k][0][vm]; uv = uv * [at.width, at.height] * sc_; f = f.astype(np.int64); q = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]]); q /= np.maximum(np.linalg.norm(q, axis=1, keepdims=True), 1e-12); xy, pos, nor = [], [], []; px = uv * size
            for t, tr in enumerate(f):
                A, B, C = px[tr]; x0, y0 = np.floor(np.minimum(np.minimum(A, B), C) - 1).astype(int); x1, y1 = np.ceil(np.maximum(np.maximum(A, B), C) + 1).astype(int); D = (B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1])
                if abs(D) < 1e-9: continue
                X_, Y_ = np.meshgrid(np.arange(max(x0, 0), min(x1, size)), np.arange(max(y0, 0), min(y1, size))); qx, qy = X_ + .5, Y_ + .5; w1 = ((qx - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (qy - A[1])) / D; w2 = ((B[0] - A[0]) * (qy - A[1]) - (qx - A[0]) * (B[1] - A[1])) / D; w0 = 1 - w1 - w2; e = .8 / math.sqrt(abs(D)); m = (w0 > -e) & (w1 > -e) & (w2 > -e)
                if m.any(): xy.append(np.c_[X_[m], Y_[m]]); w0, w1, w2 = w0[m], w1[m], w2[m]; pos.append(w0[:, None] * v[tr[0]] + w1[:, None] * v[tr[1]] + w2[:, None] * v[tr[2]]); nor.append(np.tile(q[t], (m.sum(), 1)))
            xy, pos, nor = np.concatenate(xy), np.concatenate(pos), np.concatenate(nor); _, ii = cKDTree(np.c_[p['v'], p['n'] * .04].astype(F)).query(np.c_[pos, nor * .04].astype(F), k=5, workers=4); dd = np.linalg.norm(p['v'][ii] - pos[:, None], axis=2); al = np.einsum('ijk,ik->ij', p['n'][ii], nor); w_ = np.maximum(al, .0) ** 2 / (dd + 2e-4) ** 2 + 1e-9 / (dd + 1e-5); w_ /= w_.sum(1, keepdims=True); src = np.concatenate([p['a'][:, :5], p['ao'][:, None]], 1); g = np.einsum('ij,ijk->ik', w_, src[ii]); n = np.einsum('ij,ijk->ik', w_, p['n'][ii]); n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9); oc = np.stack([n[:, 0], n[:, 1], n[:, 2]], 1);
            if k == 0: N = np.zeros((size, size, 3), F)
            S[xy[:, 1], xy[:, 0], :6] = g; N[xy[:, 1], xy[:, 0]] = oc; hit[xy[:, 1], xy[:, 0]] = True; P.append(v); U.append(uv); I.append(f.ravel() + base); base += len(v); BW.append(p['w'][vm]); X.append(np.tile([p['mt'], p['group'], p['slot']], (len(v), 1)))
        say('baked'); idx = nd.distance_transform_edt(~hit, return_distances=False, return_indices=True); S, N = S[tuple(idx)], N[tuple(idx)]; img = lambda a, k, q: Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8)).save(f'{out}/{name}-{k}.jpg', quality=q, subsampling=0) # row 0 is v = 0
        img(S[..., :3] ** .5, 'c', 86); img(S[::2, ::2, 3:6] * .25 + S[1::2, ::2, 3:6] * .25 + S[::2, 1::2, 3:6] * .25 + S[1::2, 1::2, 3:6] * .25, 'm', 86); img(N * .5 + .5, 'n', 87)
        write(f'{out}/{name}.json', np.concatenate(P), np.concatenate(U), np.concatenate(I), np.concatenate(BW), np.concatenate(X), s.bones); say('wrote', base, 'vertices', len(np.concatenate(I)) // 3, 'triangles', [os.path.getsize(f'{out}/{name}{e}') // 1024 for e in ('.json', '-c.jpg', '-m.jpg', '-n.jpg')], 'KB'); return s
REC = np.dtype([('p', '<u2', 3), ('b', 'u1', 2), ('u', '<u2', 2), ('w', 'u1', 4)])
def write(path, P, U, I, BW, X, bones):
    """A JSON file: the header, then in base64 the vertices (position u16x3, bone0 u8, bone1 u8, uv u16x2, weight u8, material u8, group u8, slot u8) and the index."""
    import base64
    lo, hi = P.min(0), P.max(0); n = len(P); rec = np.zeros(n, dtype=REC); rec['p'] = np.round((P - lo) / (hi - lo) * 65535); rec['b'] = BW[:, :2]; rec['u'] = np.round(np.clip(U, 0, 1) * 65535); rec['w'][:, 0] = np.round(BW[:, 2] * 255); rec['w'][:, 1:4] = X; e = lambda a: base64.b64encode(a.tobytes()).decode()
    json.dump(dict(n=n, i=len(I), lo=[round(float(x), 6) for x in lo], hi=[round(float(x), 6) for x in hi], bones=bones, wide=n > 65535, v=e(rec), f=e(I.astype('<u4' if n > 65535 else '<u2'))), open(path, 'w'))
def preview(path, stem, shots, W=700, H=900, out='p.jpg', light=(1, 1), cols=None, pick=None, dyes=()):
    """Look at a baked model the way the game will: python-side Cycles render of the light mesh and its atlas."""
    import bpy
    from PIL import Image
    import base64; h = json.load(open(f'{path}/{stem}.json')); rec = np.frombuffer(base64.b64decode(h['v']), dtype=REC); ix = np.frombuffer(base64.b64decode(h['f']), '<u4' if h['wide'] else '<u2').reshape(-1, 3); g_ = rec['w'][ix[:, 0], 2]; ix = ix[(g_ == 0) | np.isin(g_, pick)] if pick is not None else ix; v = np.array(h['lo']) + rec['p'] / 65535 * (np.array(h['hi']) - np.array(h['lo'])); uv = rec['u'] / 65535
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = 20; sc.cycles.use_denoising = False; sc.render.resolution_x, sc.render.resolution_y = W, H; sc.view_settings.view_transform = 'AgX'; me = bpy.data.meshes.new('m'); me.from_pydata([(x, -z, y) for x, y, z in v], [], ix.tolist()); me.polygons.foreach_set('use_smooth', np.ones(len(ix), bool)); ul = me.uv_layers.new(name='uv'); uv = np.c_[uv[:, 0], 1 - uv[:, 1]]; ul.data.foreach_set('uv', uv[ix.ravel()].astype(F).ravel()); ob = bpy.data.objects.new('m', me); sc.collection.objects.link(ob)
    m = bpy.data.materials.new('m'); m.use_nodes = True; nt = m.node_tree; bs = nt.nodes['Principled BSDF']; tx = {}
    for k in 'cmn': t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(f'{path}/{stem}-{k}.jpg'); t.image.colorspace_settings.name = 'Non-Color'; tx[k] = t
    dy = np.ones((h['n'], 4), F); [dy.__setitem__((rec['w'][:, 3] == i + 1, slice(0, 3)), hexc(q)) for i, q in enumerate(dyes)]; me.attributes.new('dye', 'FLOAT_COLOR', 'POINT').data.foreach_set('color', dy.ravel()); g = nt.nodes.new('ShaderNodeGamma'); g.inputs[1].default_value = 2.; nt.links.new(tx['c'].outputs[0], g.inputs[0]); sp = nt.nodes.new('ShaderNodeSeparateColor'); nt.links.new(tx['m'].outputs[0], sp.inputs[0]); mx = nt.nodes.new('ShaderNodeVectorMath'); mx.operation = 'SCALE'; nt.links.new(g.outputs[0], mx.inputs[0]); nt.links.new(sp.outputs[2], mx.inputs['Scale']); da = nt.nodes.new('ShaderNodeAttribute'); da.attribute_name = 'dye'; dm = nt.nodes.new('ShaderNodeVectorMath'); dm.operation = 'MULTIPLY'; nt.links.new(mx.outputs[0], dm.inputs[0]); nt.links.new(da.outputs['Color'], dm.inputs[1]); nt.links.new(dm.outputs[0], bs.inputs['Base Color']); nt.links.new(sp.outputs[0], bs.inputs['Roughness']); nt.links.new(sp.outputs[1], bs.inputs['Metallic'])
    s3 = nt.nodes.new('ShaderNodeSeparateColor'); nt.links.new(tx['n'].outputs[0], s3.inputs[0]); cb = nt.nodes.new('ShaderNodeCombineXYZ'); mp = [nt.nodes.new('ShaderNodeMath') for _ in range(3)]
    for q, src, sg in ((0, 0, 2), (1, 2, -2), (2, 1, 2)): mp[q].operation = 'MULTIPLY_ADD'; mp[q].inputs[1].default_value = sg; mp[q].inputs[2].default_value = -1 if sg > 0 else 1; nt.links.new(s3.outputs[src], mp[q].inputs[0]); nt.links.new(mp[q].outputs[0], cb.inputs[q])
    nt.links.new(cb.outputs[0], bs.inputs['Normal']); me.materials.append(m); wd = bpy.data.worlds.new('w'); sc.world = wd; wd.use_nodes = True; wd.node_tree.nodes['Background'].inputs[0].default_value = (.42, .52, .68, 1); wd.node_tree.nodes['Background'].inputs[1].default_value = .8 * light[1]; L = bpy.data.lights.new('s', 'SUN'); L.energy = 3.6 * light[0]; L.angle = .05; L.color = (1, .9, .74); lo_ = bpy.data.objects.new('s', L); lo_.rotation_euler = (.85, .15, .75); sc.collection.objects.link(lo_)
    from mathutils import Vector
    cd = bpy.data.cameras.new('c'); cam = bpy.data.objects.new('c', cd); sc.collection.objects.link(cam); sc.camera = cam; ims = []
    for e, t, fov in shots: E, T = Vector((e[0], -e[2], e[1])), Vector((t[0], -t[2], t[1])); cam.location = E; cam.rotation_euler = (T - E).to_track_quat('-Z', 'Y').to_euler(); cd.angle = math.radians(fov); f = f'{path}/_p{os.getpid()}.png'; sc.render.filepath = f; bpy.ops.render.render(write_still=True); ims.append(Image.open(f).convert('RGB').copy()); os.remove(f)
    cols = cols or len(ims); sheet = Image.new('RGB', (W * cols, H * math.ceil(len(ims) / cols)))
    for i, a in enumerate(ims): sheet.paste(a, (i % cols * W, i // cols * H))
    sheet.save(out, quality=88)
