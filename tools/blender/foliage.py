"""Leaf cards modelled leaf by leaf: python tools/blender/foliage.py assets [tile,tile...]

A 4 x 4 sheet. leaf-a.jpg: r brightness, g hue shift, b 1 on twigs. leaf-b.jpg: rg normal, b coverage.
"""
import sys, os, math, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from tile import Pile, rot, render, rng
TILES = dict(MAPLE=0, ASPEN=1, BOUGH=2, TIP=3, FERN=4, BUSH=5, LEAF=8, MAPLE2=11, FROND=13); R = 512
MAPLE = [(0, 1.0), (.10, .74), (.18, .80), (.26, .52), (.36, .46), (.50, .70), (.60, .62), (.72, .98), (.82, .70), (.92, .74), (1.05, .44), (1.25, .40), (1.45, .58), (1.60, .72), (1.78, .50), (2.05, .40), (2.45, .34), (2.8, .22), (3.14, .05)]
OAKISH = [(0, 1.0), (.14, .86), (.24, .92), (.34, .62), (.46, .80), (.58, .82), (.72, .50), (.95, .62), (1.15, .60), (1.4, .38), (1.8, .40), (2.3, .30), (2.8, .22), (3.14, .3)]
def oval(w, tip=1.0): return [(a, 1 / math.sqrt((math.cos(a) / 1) ** 2 + (math.sin(a) / w) ** 2) * (1 + (.12 * tip if a < .12 else 0))) for a in np.linspace(0, math.pi, 13)]
def blade(r, outline, curl=.35, fold=.35, tone=(.45, .9), hue=(.2, .8)):
    """A leaf from its outline: tip toward +x, folded on the midrib, curled along it, with veins in the colour."""
    o = [(a, q) for a, q in outline] + [(-a, q) for a, q in outline[-2:0:-1]]; ang = np.array([x[0] for x in o]); rad = np.array([x[1] for x in o]); n = len(o); rows = [np.zeros((1, 2))]
    for k in (.34, .68, 1.0): rows.append(np.c_[np.cos(ang) * rad * k, np.sin(ang) * rad * k])
    v = np.concatenate(rows); c1 = r.uniform(-curl, curl * 1.4); c2 = r.uniform(.2, 1) * fold; z = c1 * v[:, 0] ** 2 * .5 + c2 * np.abs(v[:, 1]) * .55 + .05 * np.sin(np.arctan2(v[:, 1], v[:, 0]) * 7) * np.hypot(v[:, 0], v[:, 1]); f = [[0, 1 + i, 1 + (i + 1) % n] for i in range(n)]
    for k in range(2): b = 1 + k * n; f += [[b + i, b + n + i, b + n + (i + 1) % n] for i in range(n)] + [[b + i, b + n + (i + 1) % n, b + (i + 1) % n] for i in range(n)]
    t = r.uniform(*tone); a = np.arctan2(v[:, 1], v[:, 0]); d = np.hypot(v[:, 0], v[:, 1]); vein = np.exp(-(np.abs(v[:, 1]) / .05) ** 2) * .35 + .10 * np.cos(a * 9) * d; bright = t * (1 + vein) * (.86 + .22 * d); h = r.uniform(*hue) + .10 * (d - .5)
    return np.c_[v, z], np.array(f), np.c_[np.clip(bright, 0, 1), np.clip(np.full(len(v), 1.) * h, 0, 1), np.zeros(len(v)), np.ones(len(v))]
def twig(P, pts, w0, w1, tone=.42):
    p = np.array(pts, float); n = len(p); t = np.gradient(p, axis=0); t /= np.linalg.norm(t, axis=1, keepdims=True) + 1e-9; s = np.cross(t, [0, 0, 1.]); s /= np.linalg.norm(s, axis=1, keepdims=True) + 1e-9; u = np.cross(s, t); an = np.arange(6) / 6 * 6.283; w = np.linspace(w0, w1, n)[:, None, None]
    v = (p[:, None] + w * (np.cos(an)[None, :, None] * s[:, None] + np.sin(an)[None, :, None] * u[:, None])).reshape(-1, 3); f = np.array([[i * 6 + j, i * 6 + 6 + j, i * 6 + 6 + (j + 1) % 6, i * 6 + (j + 1) % 6] for i in range(n - 1) for j in range(6)]); P.add(v, f, np.array([tone, .5, 1, 1.]))
def place(P, leaf, at, size, yaw, tilt=(0, 0)): v, f, c = leaf; P.add((v * size) @ rot(tilt[0], tilt[1], yaw).T + np.array(at), f, c)
def spray(P, r, n, outline, size, layers=3, reach=.88, lift=.07, stalk=.10, kw={}):
    """Twigs branching from the middle, leaves on stalks along them, the nearest layer lightest."""
    tips = []
    for b in range(9):
        a = b / 9 * 6.283 + r.uniform(-.3, .3); L = reach * r.uniform(.62, .95); k = np.linspace(0, 1, 7); w = r.uniform(-.3, .3); q = np.c_[np.cos(a + w * k) * L * k, np.sin(a + w * k) * L * k, .02 + .05 * k]; twig(P, q, .007, .0025)
        for j in (1, 2, 3, 4, 5, 6): tips += [(q[j], a + w * k[j])]
        for sgn in (-1, 1, -1, 1): m = r.integers(1, 6); a2 = a + sgn * r.uniform(.5, 1.0); k2 = np.linspace(0, 1, 4); L2 = L * r.uniform(.3, .5); q2 = q[m] + np.c_[np.cos(a2) * L2 * k2, np.sin(a2) * L2 * k2, .03 * k2]; twig(P, q2, .005, .002); tips += [(q2[1], a2), (q2[2], a2), (q2[3], a2)]
    for i in range(n):
        lay = i / n; aim = r.uniform(0, 6.283); aim = np.array([math.cos(aim), math.sin(aim)]) * reach * math.sqrt(r.uniform()); p, a = min((tips[int(k)] for k in r.integers(0, len(tips), 16)), key=lambda q: math.hypot(q[0][0] - aim[0], q[0][1] - aim[1])); yaw = a + r.uniform(-1.3, 1.3); s = size * r.uniform(.75, 1.15) * (1.08 - .2 * lay); e = p + np.array([math.cos(yaw) * stalk * r.uniform(.4, 1.2), math.sin(yaw) * stalk, 0]); at = np.array([e[0] + math.cos(yaw) * s * .5, e[1] + math.sin(yaw) * s * .5, .04 + lay * lift * layers]); d = math.hypot(at[0], at[1]); lim = reach + .04 - s * .55
        if d > lim: at[:2] *= lim / d
        twig(P, [p, (p + e) / 2 + [0, 0, .01], [at[0] - math.cos(yaw) * s * .3, at[1] - math.sin(yaw) * s * .3, at[2]]], .004, .003, .5); g = dict(tone=(.34 + .3 * lay, .62 + .38 * lay)); g.update(kw); place(P, blade(r, outline, **g), at, s, yaw, (r.uniform(-.55, .55), r.uniform(-.5, .5)))
def needles(P, r, a, b, L, n, w=.0045, tone=(.35, .95), spread=.75):
    """Needles set all round a twig from a to b."""
    a, b = np.array(a, float), np.array(b, float); d = (b - a) / (np.linalg.norm(b - a) + 1e-9); s = np.array([-d[1], d[0], 0]); t = r.uniform(0, 1, n) ; phi = r.uniform(-1.9, 1.9, n) + np.where(r.uniform(size=n) < .5, 0, 3.14159); an = spread * r.uniform(.7, 1.15, n) * (1 - .35 * t); l = L * r.uniform(.7, 1.1, n) * (1 - .35 * t); side = np.cos(phi)[:, None] * s + np.sin(phi)[:, None] * np.array([0, 0, 1.]); dr = np.cos(an)[:, None] * d + np.sin(an)[:, None] * side; p = a + t[:, None] * (b - a); q = p + dr * l[:, None]; m = (p + q) / 2 + np.array([0, 0, .006]); wd = np.cross(dr, [0, 0, 1.]); wd /= np.linalg.norm(wd, axis=1, keepdims=True) + 1e-6
    v = np.stack([p - wd * w * .7, p + wd * w * .7, m - wd * w, m + wd * w, q - wd * w * .25, q + wd * w * .25], 1).reshape(-1, 3); f = (np.array([[0, 1, 3, 2], [2, 3, 5, 4]])[None] + np.arange(n)[:, None, None] * 6).reshape(-1, 4); tn = r.uniform(*tone, n) * (.75 + .35 * np.clip(np.sin(phi), -1, 1)); c = np.stack([np.repeat(tn, 6) * np.tile([.7, .7, 1, 1, 1.15, 1.15], n), np.repeat(r.uniform(.3, .7, n), 6), np.zeros(n * 6), np.ones(n * 6)], -1); P.add(v, f, np.clip(c, 0, 1))
def bough(P, r):
    k = np.linspace(0, 1, 12); stem = np.c_[-1 + 1.86 * k, .02 * np.sin(k * 6), .03 + 0 * k]; twig(P, stem, .022, .006)
    for i in range(30):
        t = i / 30; x = -.95 + 1.68 * t; sd = 1 if i % 2 else -1; L = (.12 + .84 * (1 - t) ** .8 * min(1, t * 6 + .35)) * r.uniform(.8, 1.02); a = sd * (.92 - t * .30 + r.uniform(-.1, .1)); e = np.array([x + math.cos(a) * L, math.sin(a) * L * .95, -.03 * L]); o = np.array([x, 0, .03]); twig(P, [o, (o + e) / 2 + [0, 0, .015], e], .008, .002); needles(P, r, o, e, .115, int(170 + 460 * L), .006)
        for j in range(int(L * 7)): q = .25 + .7 * j / max(1, L * 7); s2 = 1 if j % 2 else -1; p = o + (e - o) * q; a2 = a + s2 * r.uniform(.5, .8); l2 = L * .34 * (1.1 - q); e2 = p + np.array([math.cos(a2) * l2, math.sin(a2) * l2, .01]); needles(P, r, p, e2, .095, int(90 + 460 * l2), .0055)
    needles(P, r, stem[3], stem[-1], .11, 1100, .006)
def tip(P, r):
    twig(P, [[0, -1, 0], [0, 0, 0], [0, .93, 0]], .024, .006)
    for i in range(64): t = i / 64; y = -.96 + 1.80 * t; sd = 1 if i % 2 else -1; L = (.09 + .66 * (1 - t) ** .9) * r.uniform(.75, 1.05); a = r.uniform(-.25, .05) - .15 + .5 * t; e = np.array([sd * math.cos(a) * L, y + math.sin(a) * L, r.uniform(-.1, .12)]); o = np.array([0, y, 0]); twig(P, [o, (o + e) / 2 + [0, .02, 0], e], .007, .002); needles(P, r, o, e, .12, int(190 + 520 * L), .006)
    needles(P, r, [0, .55, 0], [0, .95, 0], .085, 330)
def frond(P, r, pts, W, n, lw=.022, tone=(.45, .85)):
    """A feathered frond along a curve: paired leaflets, longest a third of the way up."""
    pts = np.array(pts, float); twig(P, pts, .011, .003, .55); k = np.linspace(0, len(pts) - 1, n); ip = np.stack([np.interp(k, np.arange(len(pts)), pts[:, j]) for j in range(3)], -1); d = np.gradient(ip, axis=0); d /= np.linalg.norm(d, axis=1, keepdims=True)
    for i in range(1, n):
        t = i / n; L = W * math.sin(math.pi * (.10 + .88 * t)) ** .85; 
        for sd in (-1, 1): a = math.atan2(d[i][1], d[i][0]) + sd * (1.22 - .55 * t) + r.uniform(-.06, .06); v, f, c = blade(r, oval(.16 if lw < .03 else .2, 2), .5, .5, (tone[0], tone[1]), (.25, .75)); v = (v + [.98, 0, 0]) * [L * .5, L * .5 * (lw / .022), L * .5]; v[:, 2] -= (v[:, 0] / max(L, 1e-3)) ** 2 * L * .16; P.add(v @ rot(sd * -.28, 0, a).T + ip[i], f, c)
def build(name):
    P = Pile(); r = rng(TILES[name] + 40)
    if name == 'MAPLE': spray(P, r, 1150, MAPLE, .070, stalk=.035)
    elif name == 'MAPLE2': spray(P, r, 980, OAKISH, .076, stalk=.035)
    elif name == 'ASPEN': spray(P, r, 1050, oval(.84, 1.8), .046, stalk=.045)
    elif name == 'BUSH': spray(P, r, 1700, oval(.46, 1.2), .052, layers=4, stalk=.035)
    elif name == 'BOUGH': bough(P, r)
    elif name == 'TIP': tip(P, r)
    elif name == 'LEAF': P.add(*[(lambda v, f, c: (v * .82 - [.1, 0, 0], f, c))(*blade(r, MAPLE, .2, .2, (.75, .76), (.5, .51)))][0]); twig(P, [[-.08, 0, 0], [-.5, .06, .03], [-.92, .02, .02]], .018, .012, .6)
    elif name == 'FROND': frond(P, r, np.c_[np.linspace(-.99, .80, 12), .05 * np.sin(np.linspace(0, 3, 12)), .02 * np.ones(12)], .86, 44)
    elif name == 'FERN':
        for i, a in enumerate((-.78, .74, -.40, .42, .02)): k = np.linspace(0, 1, 9); L = 1.86 - abs(a) * .3; frond(P, r, np.c_[np.sin(a + a * .8 * k) * L * k * .74, -.98 + np.cos(a * (.6 + .9 * k)) * L * k * .98, .02 + i * .035 + 0 * k], .30, 30, .028)
    return P
def grow(rgb, a, n=9):
    """Bleed colour outward under the transparent part so that mips and filtering never pick up black."""
    c = rgb * a[..., None]; w = a.copy(); out = rgb.copy(); filled = a > .5
    for i in range(n): c = sum(np.roll(c, s, x) for s, x in ((1, 0), (-1, 0), (1, 1), (-1, 1), (0, 0))); w = sum(np.roll(w, s, x) for s, x in ((1, 0), (-1, 0), (1, 1), (-1, 1), (0, 0))); m = (~filled) & (w > 1e-3); out[m] = (c / np.maximum(w, 1e-6)[..., None])[m]; filled |= m; c = out * filled[..., None]; w = filled.astype(float)
    mean = rgb[a > .5].mean(0) if (a > .5).any() else np.zeros(rgb.shape[-1]); out[~filled] = mean; return out
if __name__ == '__main__':
    from PIL import Image
    out = sys.argv[1]; tmp = sys.argv[2]; os.makedirs(tmp, exist_ok=True); names = sys.argv[3].split(',') if len(sys.argv) > 3 else list(TILES)
    if names != ['pack']:
        for n in names:
            ch = render(build(n), R, 24, tmp, True, .16); a = np.clip(ch['Combined.A'], 0, 1); g = lambda k, o: np.stack([ch[k + '.' + x] for x in o], -1) / np.maximum(a, .02)[..., None]; col = np.clip(g('Diffuse Color', 'RGB'), 0, 1); nor = g('Normal', 'XYZ'); nor /= np.maximum(np.linalg.norm(nor, axis=-1, keepdims=True), 1e-5); ao = np.clip(ch['Ambient Occlusion.R'] / np.maximum(a, .02), 0, 1); col[..., 0] *= .45 + .55 * ao
            nor = np.where(nor[..., 2:] < 0, -nor, nor); x = grow(np.dstack([col, nor[..., :2] * .5 + .5]), a); np.save(f'{tmp}/{n}.npy', np.dstack([x, a]).astype(np.float32)); print('LEAF', n, 'cover %.2f' % (a > .4).mean(), 'tone %.2f' % col[a > .5][:, 0].mean(), flush=True)
    A = np.zeros((4 * R, 4 * R, 3), np.uint8); B = np.full((4 * R, 4 * R, 3), 128, np.uint8); B[..., 2] = 0
    for n, i in TILES.items():
        if os.path.exists(f'{tmp}/{n}.npy'): d = np.load(f'{tmp}/{n}.npy'); y, x = i // 4 * R, i % 4 * R; q = (np.clip(d, 0, 1) * 255 + .5).astype(np.uint8); A[y:y + R, x:x + R] = q[..., :3]; B[y:y + R, x:x + R] = q[..., 3:6]
    Image.fromarray(A).save(f'{out}/leaf-a.jpg', quality=86, subsampling=0); Image.fromarray(B).save(f'{out}/leaf-b.jpg', quality=88, subsampling=0); print(os.path.getsize(f'{out}/leaf-a.jpg') // 1024, os.path.getsize(f'{out}/leaf-b.jpg') // 1024, 'KB')
