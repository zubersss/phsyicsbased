"""Fir boughs and ferns laid together from photo-scanned twigs (Poly Haven, CC0): python tools/blender/twigs.py fetch|make TWIG_DIR [TILE_DIR]

Writes BOUGH.npy, TIP.npy and FERN.npy in the form foliage.py packs: brightness, hue shift, twig, normal x and y, coverage.
"""
import sys, os, math, json, numpy as np
R = 512; S = 2 # tiles are laid out at twice their size and then brought down
SHEETS = dict(fir=('fir_sapling_medium', 'twigs_'), fern=('fern_02', ''))
FIR = [(65, 8, 148, 110), (216, 8, 322, 127), (160, 82, 215, 137), (100, 132, 220, 266), (210, 148, 328, 284)] # where each twig stands, on a sheet 340 wide, base down
FERN = [(22, 30, 82, 322), (98, 4, 156, 262), (184, 4, 222, 166), (170, 172, 214, 328), (238, 32, 284, 300)]
def fetch(out):
    import urllib.request
    get = lambda u: urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'texture-fetch/1.0'}), timeout=60).read()
    for n, p in SHEETS.values():
        f = json.loads(get('https://api.polyhaven.com/files/' + n)); os.makedirs(f'{out}/{n}', exist_ok=True)
        for s, k in (('col', p + 'diff' if p else 'Diffuse'), ('alpha', p + 'alpha' if p else 'Alpha'), ('nor', p + 'nor_gl')): e = 'png' if s == 'alpha' else 'jpg'; open(f'{out}/{n}/{s}.{e}', 'wb').write(get(f[k]['2k'][e]['url']))
def whole(m, q=4):
    """The part of a mask that hangs together with its densest row."""
    h, w = (m.shape[0] + q - 1) // q, (m.shape[1] + q - 1) // q; b = np.zeros((h * q, w * q), bool); b[:m.shape[0], :m.shape[1]] = m; b = b.reshape(h, q, w, q).mean((1, 3)) > .3; g = np.zeros_like(b); i = int(b.sum(1).argmax()); g[i] = b[i]
    while True:
        n = g.copy(); n[1:] |= g[:-1]; n[:-1] |= g[1:]; n[:, 1:] |= g[:, :-1]; n[:, :-1] |= g[:, 1:]; n &= b
        if (n == g).all(): break
        g = n
    g2 = g.copy(); g2[1:] |= g[:-1]; g2[:-1] |= g[1:]; g2[:, 1:] |= g[:, :-1]; g2[:, :-1] |= g[:, 1:]; return np.repeat(np.repeat(g2, q, 0), q, 1)[:m.shape[0], :m.shape[1]]
def sprites(src, sheet, boxes):
    """Each twig by itself: brightness, hue, wood, normal and coverage, standing on the middle of its lower edge."""
    from PIL import Image
    n = SHEETS[sheet][0]; g = lambda s, m: np.asarray(Image.open(f'{src}/{n}/{s}').convert(m), np.float32) / 255; col, al, nor = g('col.jpg', 'RGB') ** 2.2, g('alpha.png', 'L'), g('nor.jpg', 'RGB') * 2 - 1; k = col.shape[0] / 340; out = []
    for x0, y0, x1, y1 in boxes:
        s = np.s_[int(y0 * k):int(y1 * k), int(x0 * k):int(x1 * k)]; c, a, m = col[s], al[s].copy(), nor[s]; a *= whole(a > .5); lum = c @ np.array([.3, .59, .11], np.float32); w = a > .5; hue = np.clip(.5 + (c[..., 1] / np.maximum(c[..., 0], 1e-3) - np.median(c[..., 1][w] / np.maximum(c[..., 0][w], 1e-3))) * -.35, 0, 1); wood = np.clip((c[..., 0] - c[..., 1] * 1.04) / np.maximum(lum, 1e-3) * 6, 0, 1)
        ys, xs = np.nonzero(w); y, x = ys.max() + 1, xs.min(); t = np.dstack([np.clip(lum / lum[w].mean() * .62, 0, 1.4), hue, wood, m[..., 0], m[..., 1], a])[ys.min():y, x:xs.max() + 1]; foot = np.nonzero(t[-max(4, len(t) // 40):, :, 5] > .5)[1].mean(); out.append((t, foot))
    return out
def shrunk(spr, k, memo={}):
    """The same twig made smaller, a whole number of times, so that laying it down needs one look per pixel."""
    k = max(1, int(k)); key = (id(spr[0]), k)
    if key not in memo: t, foot = spr; h, w = t.shape[0] // k * k, t.shape[1] // k * k; memo[key] = (t[t.shape[0] - h:, :w].reshape(h // k, k, w // k, k, 6).mean((1, 3)), foot / k)
    return memo[key]
class Sheet:
    def __init__(s): n = R * S; s.p = np.zeros((n, n, 6), np.float32); s.n = n
    def lay(s, spr, at, ang, size, tone=1., hue=0., flip=False):
        """Lay a twig down with its foot at `at` (x right, y up, both -1 to 1), growing towards `ang`, `size` long. Later ones lie on top and darken what is under them."""
        n = s.n; px = size * n / 2; t, foot = shrunk(spr, spr[0].shape[0] / px); h, w = t.shape[:2]; k = h / px; r = int(px * 1.25) + 2; cx, cy = (at[0] + 1) * n / 2, (1 - at[1]) * n / 2; x0, x1, y0, y1 = max(0, int(cx - r)), min(n, int(cx + r)), max(0, int(cy - r)), min(n, int(cy + r))
        if x1 <= x0 or y1 <= y0: return
        X, Y = np.meshgrid(np.arange(x0, x1) + .5 - cx, np.arange(y0, y1) + .5 - cy); c, q = math.cos(ang), math.sin(ang); along = X * c - Y * q; across = X * q + Y * c # growth runs up the twig, across to its right
        u = (-across if flip else across) * k + foot; v = h - along * k; ok = (u >= 0) & (u < w) & (v >= 0) & (v < h); d = t[np.clip(v, 0, h - 1).astype(int), np.clip(u, 0, w - 1).astype(int)].copy(); d[~ok] = 0; a = np.clip((d[..., 5:] - .25) * 2, 0, 1); nx, ny = d[..., 3] * (-1 if flip else 1), d[..., 4]; d[..., 3], d[..., 4] = nx * q + ny * c, -nx * c + ny * q; d[..., 0] *= tone; d[..., 1] = np.clip(d[..., 1] + hue, 0, 1); b = s.p[y0:y1, x0:x1]; b[..., 0] *= 1 - .10 * a[..., 0]; b[...] = b * (1 - a) + np.dstack([d[..., :5], np.ones(X.shape, np.float32)]) * a
    def done(s):
        a = s.p[..., 5]; q = s.p.copy(); q[..., :5] *= a[..., None]; q = q.reshape(R, S, R, S, 6).mean((1, 3)); a = q[..., 5]; q[..., :5] /= np.maximum(a, .02)[..., None]; return q, a
def stem(s, a, b, w, tone=.45):
    n = 60; pts = np.linspace(a, b, n); N = s.n
    for i, p in enumerate(pts): x, y = (p[0] + 1) * N / 2, (1 - p[1]) * N / 2; r = max(1, w * (1 - .7 * i / n) * N / 2); yy, xx = np.ogrid[max(0, int(y - r)):min(N, int(y + r) + 1), max(0, int(x - r)):min(N, int(x + r) + 1)]; m = (xx - x) ** 2 + (yy - y) ** 2 <= r * r; b_ = s.p[max(0, int(y - r)):min(N, int(y + r) + 1), max(0, int(x - r)):min(N, int(x + r) + 1)]; b_[m] = [tone, .5, 1, 0, .2, 1]
def branch(s, r, tw, o, ang, L, size, tone):
    """A side branch: twigs in pairs all along it, one at the end."""
    d = np.array([math.cos(ang), math.sin(ang)]); n = max(2, int(L / size * 1.9)); stem(s, o, o + d * L * .9, .006)
    for i in range(n):
        t = .06 + .8 * i / n; z = size * r.uniform(.8, 1.1) * (1.05 - .4 * t)
        for e in ((-1, 1) if i % 2 else (1, -1)): s.lay(tw[int(r.choice([0, 1, 3, 4]))], o + d * L * t, ang + e * r.uniform(.6, .95), z, tone * r.uniform(.72, 1.12), r.uniform(-.22, .22), r.uniform() < .5)
        if i % 2: s.lay(tw[int(r.choice([1, 4]))], o + d * L * t, ang + r.uniform(-.2, .2), z, tone * r.uniform(1., 1.3), r.uniform(-.18, .22), r.uniform() < .5)
    s.lay(tw[3], o + d * L * .72, ang, max(size * .9, L * .3), tone * 1.15, .1)
def bough(tw):
    r = np.random.default_rng(42); s = Sheet(); stem(s, np.array([-1., 0]), np.array([.7, 0]), .016); m = 11
    for i in range(m):
        t = i / m; x = -.93 + 1.52 * t; L = (.10 + .86 * (1 - t) ** .8 * min(1, t * 5 + .4)) * r.uniform(.74, 1.04)
        for e in ((-1, 1) if i % 2 else (1, -1)): a = e * (.98 - .34 * t + r.uniform(-.08, .08)); branch(s, r, tw, np.array([x + r.uniform(-.03, .03), 0]), a, min(L, .93 / abs(math.sin(a)) - .1), .20, .80 + .2 * t)
    for i in range(9): s.lay(tw[int(r.choice([1, 4]))], np.array([-.95 + 1.6 * i / 9, r.uniform(-.02, .02)]), r.uniform(-.3, .3), .22, r.uniform(1.05, 1.3), r.uniform(-.1, .22))
    s.lay(tw[3], np.array([.60, 0]), 0, .38, 1.2, .12); return s
def tip(tw):
    r = np.random.default_rng(43); s = Sheet(); stem(s, np.array([0, -1.]), np.array([0, .8]), .018); m = 13
    for i in range(m):
        t = i / m; y = -.98 + 1.66 * t; L = (.10 + .70 * (1 - t) ** .9) * r.uniform(.72, 1.06)
        for e in ((-1, 1) if i % 2 else (1, -1)): branch(s, r, tw, np.array([0, y]), math.pi / 2 - e * (1.45 - .65 * t + r.uniform(-.1, .1)), L, .19, .82 + .2 * t)
        s.lay(tw[int(r.choice([1, 3, 4]))], np.array([r.uniform(-.03, .03), y]), math.pi / 2 + r.uniform(-.4, .4), .22 * (1 - .3 * t), r.uniform(1., 1.3), r.uniform(-.1, .2))
    s.lay(tw[3], np.array([0, .62]), math.pi / 2, .36, 1.2, .1); return s
def fern(tw):
    r = np.random.default_rng(44); s = Sheet()
    for i, (a, L) in enumerate(((-1.02, 1.12), (1.0, 1.1), (-.74, 1.42), (.72, 1.46), (-.46, 1.66), (.44, 1.7), (-.2, 1.84), (.2, 1.8), (.02, 1.9))): s.lay(tw[[0, 1, 4, 0, 1][i % 5]], np.array([a * .05, -.99]), math.pi / 2 - a, L, .62 + .05 * i, r.uniform(-.2, .2), i % 2 == 0)
    return s
if __name__ == '__main__':
    if sys.argv[1] == 'fetch': fetch(sys.argv[2])
    else:
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        def grow(rgb, a, n=9):
            c = rgb * a[..., None]; w = a.copy(); out = rgb.copy(); filled = a > .5
            for i in range(n): c = sum(np.roll(c, k, x) for k, x in ((1, 0), (-1, 0), (1, 1), (-1, 1), (0, 0))); w = sum(np.roll(w, k, x) for k, x in ((1, 0), (-1, 0), (1, 1), (-1, 1), (0, 0))); m = (~filled) & (w > 1e-3); out[m] = (c / np.maximum(w, 1e-6)[..., None])[m]; filled |= m; c = out * filled[..., None]; w = filled.astype(float)
            out[~filled] = rgb[a > .5].mean(0); return out
        fir, fr = sprites(sys.argv[2], 'fir', FIR), sprites(sys.argv[2], 'fern', FERN)
        def depth(n, q, a):
            """What lies deep in the bough is dark and what is new is pale: the light alone cannot show this on something so thin."""
            m = a > .5; c = a.copy()
            for k in range(6): c = sum(np.roll(c, d * (k + 1), x) for d, x in ((1, 0), (-1, 0), (1, 1), (-1, 1), (0, 0))) / 5
            y, x = np.mgrid[1:-1:R * 1j, -1:1:R * 1j]; new = np.clip(np.abs(y) * 1.1 + np.clip(x, 0, 1) * .8 if n == 'BOUGH' else np.abs(x) * 1.1 + np.clip(y, 0, 1) * .5, 0, 1)
            t = q[..., 0]; t = .47 + (t - t[m].mean()) * (1.9 if n != 'FERN' else 1.4); t *= 1.24 - .5 * np.clip(c, 0, 1) if n != 'FERN' else 1
            if n != 'FERN': t *= .82 + .4 * new; q[..., 1] = np.clip(q[..., 1] + .16 * new - .06, 0, 1)
            q[..., 0] = np.where(q[..., 2] > .5, q[..., 0] * .8, t); return q
        for n, f, t in (('BOUGH', bough, fir), ('TIP', tip, fir), ('FERN', fern, fr)):
            q, a = f(t).done(); q = depth(n, q, a); q[..., 0] = np.clip(q[..., 0], 0, 1); q[..., 3:5] = q[..., 3:5] * .5 + .5; x = grow(np.clip(q[..., :5], 0, 1), a); np.save(f'{sys.argv[3]}/{n}.npy', np.dstack([x, a]).astype(np.float32)); print('TWIG', n, 'cover %.2f' % (a > .4).mean(), 'tone %.2f' % q[..., 0][a > .5].mean(), flush=True)
