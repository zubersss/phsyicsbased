"""The magus, sculpted and baked: python tools/blender/magus.py assets [part,part] (names only: just those parts, for a look)."""
import sys, os, math, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from sculpt import *
# where each bone sits while he stands with his arms hanging; forearms carry a quarter turn
BONES = dict(pelvis=(0, .93, 0), chest=(0, 1.24, -.005), head=(0, 1.515, .007), uaL=(.185, 1.39, -.005), faL=(.185, 1.11, -.005), haL=(.185, .845, -.005), uaR=(-.185, 1.39, -.005), faR=(-.185, 1.11, -.005), haR=(-.185, .845, -.005), thL=(.088, .91, 0), shL=(.088, .47, 0), thR=(-.088, .91, 0), shR=(-.088, .47, 0), book=(.196, .925, .02), charm=(-.15, .91, .105), tail=(0, 1.675, -.148), ftL=(.088, -.045, 0), ftR=(-.088, -.045, 0), fgL=(.185, .755, -.005), fgR=(-.185, .755, -.005), dgL=(.185, .712, -.005), dgR=(-.185, .712, -.005))
ID = {k: i for i, k in enumerate(BONES)}
CLOTH, LEATHER, SKIN, METAL, HAIR, GEM, PLAIN = 4, 12, 13, 3, 8, 10, 0
G1, G2, G3, GD, BR, LE, LD, WH = '#1f5c3c', '#2c7a4e', '#123a28', '#d8a440', '#a8742c', '#6a4228', '#3a2418', '#cfc7b8'
def two(a, b, y0, y1, ax=1): return lambda v: (ID[a], ID[b], ss(y0, y1, v[:, ax]) if y1 > y0 else 1 - ss(y1, y0, v[:, ax]))
def one(a): return ID[a]
def folds(X, Y, Z, ang, f, amp, seed=0, stretch=.22, sharp=1.):
    """Creases running at an angle down the cloth: round tops, tight valleys."""
    A = np.arctan2(X, Z) * .16; ca, sa = math.cos(ang), math.sin(ang); u, v = A * ca - Y * sa, A * sa + Y * ca; n = noise(u * f + noise(X * 9, Y * 9, Z * 9, seed + 3) * .5, v * f * stretch, np.hypot(X, Z) * f * .15, seed); return -amp * (1 - np.abs(np.clip(n * 1.6, -1, 1)) ** (.8 * sharp))
def strands(u, v, f, seed, fine=1.):
    """Locks of hair, and the strands within them: 0 on the crest of a lock, 1 in the gap between two."""
    u = u + .16 * noise(u * 1.1, v * 7, 0 * u, seed) + .05 * np.sin(v * 46 + u * 5); a = u * f + 1.1 * noise(u * 2, v * 5, 0 * u, seed + 1); b = u * f * 3.3 + 1.3 * noise(u * 5, v * 6, 0 * u, seed + 2); return .62 * (1 - np.sqrt(np.abs(np.sin(a)))) + .38 * fine * (1 - np.sqrt(np.abs(np.sin(b))))
def leafplate(c, p, R, L, W, base, rim=GD, t=.0035, curl=.0, vein=True, rough=.62):
    """A cloth or metal leaf hanging from p: y runs down it, z faces out."""
    sl, (x, y, z) = c.local(p, R, (W * 1.2, L * 1.1, .03), .006); u = np.clip(-y / L, 0, 1); w = W * np.sin(np.pi * np.clip(u * .86 + .13, 0, 1)) ** .75 * (1 - .15 * u); bow = .010 * (x / W) ** 2 * -1 + curl * u * u; e = np.abs(x) - w; d = np.maximum(np.maximum(np.abs(z - bow + .003 * np.exp(-(x / .004) ** 2)) - t, e * .8), np.maximum(y - .004, -y - L) * .9)
    c.join(sl, d, base, .0012, rough=rough, edge=5); near = (np.broadcast_to(d, c.d[sl].shape) < c.v * 1.5) & (z > bow - .001); g = near * (ss(-.0068, -.0050, e) + (ss(.0021, .0011, np.abs(x)) if vein else 0) + (ss(.0016, .0008, np.abs(((u * 7 + np.abs(x) / W * 1.4) % 1) - .5) * L / 7) * (np.abs(x) < w - .006) * .55 if vein else 0)); g = np.clip(g, 0, 1); c.c[sl] += (col(rim).astype(F) - c.c[sl]) * g[..., None]; c.m[sl] += (np.array([.34, 1.], F) - c.m[sl]) * g[..., None]; c.d[sl] -= .0011 * g
def trim(c, d, f, w): return None
def face():
    c = Clay((-.10, 1.45, -.10), (.10, 1.76, .145), .0014); S = '#b98058'
    c.ell((0, 1.655, -.005), (.079, .094, .095), S, .03, rough=.52).ell((0, 1.600, .028), (.063, .086, .070), S, .03, rough=.52).ell((0, 1.545, .045), (.044, .034, .045), S, .025, rough=.52).cap((0, 1.46, -.012), (0, 1.56, .0), .052, .050, S, .02, rough=.55)
    for k in (1, -1):
        c.ell((k * .044, 1.606, .066), (.022, .014, .020), S, .018, rough=.5).ell((k * .027, 1.649, .083), (.028, .0095, .015), S, .014, rough=.5).ell((k * .031, 1.630, .101), (.021, .0125, .017), S, .013, cut=True)
        e = np.array([k * .0315, 1.6295, .0775]); c.ell(e, .0136, '#d9d0c4', .0006, rough=.10, edge=8)
        d = lambda X, Y, Z: np.sqrt((X - e[0] + k * .0012) ** 2 + (Y - e[1]) ** 2); c.paint(e - .016, e + .016, lambda X, Y, Z: ss(.0069, .0062, d(X, Y, Z)) * (Z > e[2] + .006), '#173a24', .06).paint(e - .016, e + .016, lambda X, Y, Z: ss(.0062, .0052, d(X, Y, Z)) * (Z > e[2] + .006), lambda X, Y, Z: (hexc('#4fae6a') * (1 + .5 * noise(np.arctan2(Y - e[1], X - e[0]) * 4, d(X, Y, Z) * 150, 0 * Z)[..., None])).astype(F), .06).paint(e - .016, e + .016, lambda X, Y, Z: ss(.0030, .0024, d(X, Y, Z)) * (Z > e[2] + .006), '#050607', .05)
        for up, y0, th in ((1, .0032, .0162), (-1, -.0062, .0158)): c.fn(e - .021, e + .021, lambda X, Y, Z: np.maximum(np.maximum(np.sqrt((X - e[0]) ** 2 + (Y - e[1]) ** 2 + (Z - e[2]) ** 2) - th, .0132 - np.sqrt((X - e[0]) ** 2 + (Y - e[1]) ** 2 + (Z - e[2]) ** 2)), -up * (Y - e[1] - y0 + (X - e[0]) ** 2 * 14 * up - k * (X - e[0]) * .10)), '#a86a4c' if up > 0 else '#b0745a', .0022, rough=.45)
        c.ell((k * .0125, 1.589, .107), (.0078, .0066, .0095), S, .006, rough=.45)
    c.cap((0, 1.643, .092), (0, 1.597, .1165), .0088, .0112, S, .012, rough=.46).ell((0, 1.593, .1185), (.0118, .0102, .0105), S, .007, rough=.42)
    for k in (1, -1): c.ell((k * .0068, 1.5825, .1135), (.0032, .0025, .0048), '#6a3426', .003, cut=True).tube([(k * .017, 1.594, .107), (k * .029, 1.576, .094), (k * .034, 1.557, .080)], (.0022, .0030, .002), None, .006, cut=True).tube([(k * .020, 1.617, .094), (k * .034, 1.613, .090), (k * .046, 1.619, .079)], (.0014, .0024, .0012), None, .005, cut=True)
    c.ell((0, 1.5545, .0925), (.019, .0055, .008), '#9a5444', .005, rough=.4)
    c.disp((-.08, 1.655, .03), (.08, 1.72, .12), lambda X, Y, Z: .0010 * ss(.050, .028, np.abs(X + .004)) * ss(1.662, 1.670, Y) * ss(1.700, 1.688, Y) * np.sin((Y + .8 * X * X + noise(X * 34, Y * 30, 0 * Z) * .0045) * 430) * (.6 + .7 * noise(X * 40, Y * 60, 0 * Z, 5))); c.disp((-.09, 1.60, .02), (.09, 1.66, .10), lambda X, Y, Z: .0010 * ss(.046, .056, np.abs(X)) * ss(.078, .066, np.abs(X)) * np.sin(np.arctan2(Y - 1.6295, np.abs(X) - .034) * 17))
    c.disp((-.09, 1.5, .0), (.09, 1.74, .14), lambda X, Y, Z: .0005 * fbm(X * 160, Y * 160, Z * 160, 2))
    for k in (1, -1): c.paint((-.09, 1.55, .03), (.09, 1.66, .13), lambda X, Y, Z: .55 * np.exp(-(((X - k * .043) / .020) ** 2 + ((Y - 1.602) / .016) ** 2)), '#b05a40')
    c.paint((-.02, 1.575, .09), (.02, 1.62, .14), lambda X, Y, Z: .5 * ss(.02, .006, np.hypot(X, Y - 1.592)), '#b45c44', .36); c.tint(lambda X, Y, Z: fbm(X * 40, Y * 40, Z * 40, 3, 2), .16)
    for k in (1, -1): # bushy brows
        c.tube([(k * .0085, 1.6475, .1015), (k * .021, 1.6565, .1035), (k * .038, 1.6585, .0975), (k * .055, 1.650, .081), (k * .066, 1.639, .068)], (.0040, .0066, .0068, .0050, .0018), WH, .0025, rough=.7, edge=6)
        c.disp((k * .036 - .035, 1.632, .06), (k * .036 + .035, 1.672, .115), lambda X, Y, Z: .0024 * strands((Y - 1.65) * 20 - np.abs(X) * 16, X, 6, 4) * ss(.005, 0, np.abs(c.d[c.box_((k * .036 - .035, 1.632, .06), (k * .036 + .035, 1.672, .115))[0]])) * ss(1.6465 - .0, 1.650, Y + ss(.05, .066, np.abs(X)) * .012))
    return c
def beard():
    c = Clay((-.095, 1.155, .0), (.095, 1.625, .185), .0017); mid = lambda Y: np.interp(Y, [1.17, 1.28, 1.40, 1.50, 1.575], [.137, .137, .122, .100, .078]).astype(F); wd = lambda Y: np.interp(Y, [1.165, 1.19, 1.27, 1.285, 1.30, 1.38, 1.46, 1.53, 1.60], [.004, .016, .020, .0165, .023, .044, .058, .063, .066]).astype(F); dp = lambda Y: np.interp(Y, [1.165, 1.19, 1.27, 1.285, 1.30, 1.40, 1.50, 1.57], [.004, .014, .018, .0155, .020, .032, .036, .030]).astype(F)
    def body(X, Y, Z): sway = .006 * np.sin(Y * 17); q = np.hypot((X - sway * ss(1.45, 1.25, Y)) / wd(Y), (Z - mid(Y)) / dp(Y)); return np.maximum((q - 1) * np.minimum(wd(Y), dp(Y)) * .8, Y - 1.572 + X * X * 6)
    c.fn((-.09, 1.158, .01), (.09, 1.60, .18), body, WH, .006, rough=.62)
    for k in (1, -1): c.tube([(k * .068, 1.615, .036), (k * .066, 1.58, .048), (k * .058, 1.54, .066), (k * .046, 1.50, .085)], (.009, .015, .021, .024), WH, .014, rough=.62).tube([(k * .002, 1.5745, .1125), (k * .018, 1.5735, .1150), (k * .037, 1.560, .108), (k * .050, 1.532, .106), (k * .053, 1.498, .115), (k * .044, 1.468, .127)], (.0080, .0105, .0115, .0100, .0072, .0022), '#ddd6c8', .004, rough=.58)
    def hair(X, Y, Z): u = np.arctan2(X, Z - mid(Y) + .02); mo = ss(.018, .008, np.abs(c.d[c.box_((-.095, 1.16, .0), (.095, 1.62, .185))[0]])); return .0066 * strands(u * 1.5 + X * 9, Y, 5.5, 7) * mo * (.35 + .65 * ss(1.165, 1.24, Y)) + .0045 * noise(u * 2.2, Y * 7, 0 * X, 9)
    c.disp((-.095, 1.16, .0), (.095, 1.62, .185), hair); c.tint(lambda X, Y, Z: strands(np.arctan2(X, Z - mid(Y) + .02) * 1.5 + X * 9, Y, 5.5, 7) * -1.5 + .4 + .6 * noise(X * 25, Y * 6, Z * 25), .24)
    c.cyl((0.001, 1.2855, .1375), .0205, .0095, GD, .0008, .003, rough=.28, metal=1., edge=8); [c.tor((.001, 1.2855 + s, .1375), .0205, .0022, GD, .001, rough=.25, metal=1., edge=8) for s in (-.0085, .0085)]; c.paint((-.03, 1.27, .11), (.03, 1.30, .17), lambda X, Y, Z: .75 * ss(.0056, .0046, np.abs(Y - 1.2855)) * ss(.25, .1, np.abs((np.arctan2(X, Z - .1375) * 3.2) % 1 - .5)), '#3a2410', .6)
    return c
def hood():
    c = Clay((-.165, 1.405, -.225), (.165, 1.825, .165), .0021); ctr = np.array([0, 1.640, -.018], F)
    def outer(X, Y, Z): b = ss(-.02, -.18, Z); r = (F(.119) - .02 * b, F(.140) + .012 * ss(1.65, 1.78, Y), F(.140)); x, y, z = X / r[0], (Y - ctr[1] - .022 * b) / r[1], (Z - ctr[2]) / r[2]; q = np.sqrt(x * x + y * y + z * z); return (q - 1) * F(.118)
    c.fn((-.165, 1.47, -.225), (.165, 1.82, .16), lambda X, Y, Z: np.abs(outer(X, Y, Z) + .010 * ss(.03, .12, Z)) - .0062, G2, .003, rough=.82)
    c.cap((0, 1.735, -.075), (0, 1.690, -.165), .062, .036, G2, .045, rough=.82)
    a = np.linspace(-2.55, 2.55, 25); lip = np.c_[np.sin(a) * (.093 - .006 * np.cos(a)), 1.628 + np.cos(a) * .124 - .012 * (np.abs(a) > 2), .082 + .040 * np.cos(a) - .014 * np.sin(a) ** 2 + .012 * ss(1.9, 2.55, np.abs(a))]
    def hole(X, Y, Z): q = np.hypot(X / .088, (Y - 1.628) / .119); return np.maximum((q - 1) * .085, .012 + .030 * np.clip((Y - 1.628) / .124, -1, 1) - .010 - Z + .035)
    c.fn((-.13, 1.47, -.01), (.13, 1.80, .165), hole, None, .004, cut=True); c.fn((-.10, 1.50, -.10), (.10, 1.76, .10), lambda X, Y, Z: np.sqrt((X / .086) ** 2 + ((Y - 1.634) / .110) ** 2 + ((Z + .004) / .106) ** 2) * .09 - .09, None, .004, cut=True)
    c.disp((-.165, 1.46, -.225), (.165, 1.82, .13), lambda X, Y, Z: folds(X, Y, Z + .02, .9, 13, .0085, 1) * ss(.10, .03, Z) + .006 * noise(X * 11, Y * 11, Z * 11, 3)); c.disp((-.165, 1.46, -.2), (.165, 1.7, .12), lambda X, Y, Z: -.007 * ss(.35, .0, np.abs(np.sin((np.hypot(Y - 1.44, Z - .09) * 26 + noise(X * 8, Y * 8, Z * 8) * .8)))) * ss(1.70, 1.60, Y))
    c.tube(lip, .0088, G3, .004, 2, rough=.8, edge=5).tube(lip * [1.045, 1, 1] + [0, .0012, -.0115], .0072, GD, .002, 2, rough=.36, metal=.9, edge=6)
    L = spline(lip * [1.045, 1, 1] + [0, .0012, -.0115], 4); from scipy.spatial import cKDTree
    sl, (X, Y, Z) = c.box_((-.12, 1.48, .0), (.12, 1.80, .165)); near = np.abs(c.d[sl]) < .006; ii = np.argwhere(near); P3 = np.stack([X.ravel()[ii[:, 0]], Y.ravel()[ii[:, 1]], Z.ravel()[ii[:, 2]]], 1); dd, jj = cKDTree(L).query(P3); s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(L, axis=0), axis=1))][jj]; band = ss(.034, .031, dd) * ss(.011, .013, dd); u = (s * 34) % 1 - .5; v = (dd - .022) / .010; pat = np.clip(ss(.10, .05, np.abs(np.hypot(u * 1.5, v) - .62)) + ss(.09, .04, np.abs(v - .7 * np.sin(u * 6.283))) + ss(.8, .92, np.abs(v)), 0, 1) * band; tmp = c.d[sl]; tmp[tuple(ii.T)] -= F(.0013) * pat.astype(F); C_ = c.c[sl]; M_ = c.m[sl]; w = pat[:, None].astype(F); C_[tuple(ii.T)] += (col(GD).astype(F) - C_[tuple(ii.T)]) * w; M_[tuple(ii.T)] += (np.array([.36, .9], F) - M_[tuple(ii.T)]) * w
    # the cowl: a few heavy rolls of cloth round the throat
    for i, (y, R_, r, t) in enumerate(((1.452, .112, .026, .10), (1.480, .098, .024, -.14), (1.507, .088, .019, .08))): c.tor((0, y, -.012), R_, r, G2 if i != 1 else G1, .006, euler(.16 + t * .4, 0, t * .5), 1.0, rough=.82)
    c.disp((-.16, 1.41, -.17), (.16, 1.535, .14), lambda X, Y, Z: folds(X, Y, Z, 1.25, 17, .007, 6, .16)); c.fn((-.10, 1.40, -.12), (.10, 1.60, .10), lambda X, Y, Z: np.hypot(X / .070, (Z + .008) / .068) * .06 - .06, None, .006, cut=True); c.fn((-.09, 1.50, .02), (.09, 1.62, .165), lambda X, Y, Z: np.maximum(np.hypot(X / .078, (Y - 1.60) / .115) * .07 - .07, .045 - Z), None, .006, cut=True)
    c.tint(lambda X, Y, Z: fbm(X * 9, Y * 9, Z * 9, 3, 4), .22); return c
def mantle():
    c = Clay((-.285, 1.165, -.215), (.285, 1.475, .225), .0027); prof = lambda Y, a, b: np.interp(Y, [1.20, 1.25, 1.33, 1.40, 1.45, 1.475], a if b else a).astype(F)
    rx = lambda Y: np.interp(Y, [1.20, 1.26, 1.33, 1.39, 1.435, 1.47], [.262, .256, .243, .205, .140, .100]).astype(F); rz = lambda Y: np.interp(Y, [1.20, 1.26, 1.33, 1.39, 1.435, 1.47], [.178, .172, .160, .140, .115, .092]).astype(F)
    hem = lambda X, Z: 1.236 - .030 * np.cos(np.arctan2(X, Z)) - .012 * np.cos(np.arctan2(X, Z) * 2)
    c.fn((-.285, 1.18, -.21), (.285, 1.474, .21), lambda X, Y, Z: np.maximum(np.abs((np.hypot(X / rx(Y), Z / rz(Y)) - 1) * np.minimum(rx(Y), rz(Y))) - .0045, np.maximum(hem(X, Z) - Y, Y - 1.472)), G1, .003, rough=.85)
    c.disp((-.285, 1.18, -.21), (.285, 1.47, .21), lambda X, Y, Z: folds(X, Y, Z, .12, 9, .010, 8, .14) * ss(1.47, 1.40, Y)); c.tint(lambda X, Y, Z: fbm(X * 9, Y * 9, Z * 9, 3, 4), .2)
    # three rows of leaves, the lowest longest
    for row, (y, n, L, W, off, tone) in enumerate(((1.330, 15, .118, .047, .5, G1), (1.392, 13, .100, .043, 0., G2), (1.442, 11, .078, .036, .5, '#3c9060'))):
        for i in range(n):
            a = (i + off) / n * 2 * math.pi; x, z = math.sin(a), math.cos(a); X_, Z_ = float(rx(y)) * x, float(rz(y)) * z; nx, nz = x / float(rx(y)), z / float(rz(y)); yaw = math.atan2(nx, nz); slope = math.atan2(math.hypot(float(rx(y - .03)) * x, float(rz(y - .03)) * z) - math.hypot(X_, Z_), .03); g = np.random.default_rng(row * 40 + i); leafplate(c, (X_ + math.sin(yaw) * (.007 + .003 * (i % 2)), y + .006, Z_ + math.cos(yaw) * (.007 + .003 * (i % 2))), euler(-slope * .92 + g.uniform(-.05, .02), yaw, g.uniform(-.07, .07)), L * g.uniform(.94, 1.06), W, hexc(tone) * g.uniform(.85, 1.2), curl=.014)
    return c
def clasp():
    c = Clay((-.075, 1.355, .10), (.075, 1.475, .205), .0011); p = np.array([0, 1.415, .165]); R = euler(-.42, 0, 0); c.tor(p, .0265, .0046, GD, .001, R @ euler(math.pi / 2), rough=.24, metal=1).tor(p + [0, .001, .002], .0195, .0024, '#e8c870', .001, R @ euler(math.pi / 2), rough=.2, metal=1).cyl(p - [0, 0, .003], .025, .003, BR, .001, .001, R @ euler(math.pi / 2), rough=.45, metal=1)
    for k in (1, -1):
        for j, (L, a) in enumerate(((.052, 1.25), (.044, .75), (.034, .30))): leafplate(c, p + R @ np.array([k * .020, -.004 + .010 * (1 - j), -.002 - j * .001]), R @ euler(0, k * .28, k * (math.pi - a) if False else k * a), L, .0105, GD, '#f0d080', .0022, .0, True, .28)
    c.m[..., 1] = np.where(c.m[..., 1] > 0, 1, c.m[..., 1])
    for i in range(12): a = i / 12 * 6.283; c.ell(p + R @ np.array([math.cos(a) * .0265, math.sin(a) * .0265, .0040]), .0021, '#f4dc98', .0006, rough=.2, metal=1)
    return c
def gem(p, r, R=None, n=8, h=.62):
    """A cut stone."""
    c = Clay(np.array(p) - r * 1.25, np.array(p) + r * 1.25, r / 22); sl, (x, y, z) = c.local(p, R, (r, r, r), .001); d = z * 0 - r
    for i in range(n): a = (i + .5) / n * 6.283; d = np.maximum(d, x * math.cos(a) + y * math.sin(a) - r * .96); d = np.maximum(d, (x * math.cos(a) + y * math.sin(a)) * .74 + z * .67 - r * .80)
    d = np.maximum(d, z - r * h); d = np.maximum(d, -z - r * .3); return c.join(sl, d, '#ffffff', .0004, rough=.06)
def torso():
    c = Clay((-.205, .775, -.175), (.205, 1.47, .185), .0031); ys = [.775, .85, .93, 1.0, 1.10, 1.24, 1.36, 1.42, 1.47]; rx = lambda Y: np.interp(Y, ys, [.140, .150, .156, .146, .146, .172, .180, .150, .09]).astype(F); rz = lambda Y: np.interp(Y, ys, [.112, .118, .122, .114, .114, .130, .126, .108, .08]).astype(F)
    c.fn((-.2, .78, -.17), (.2, 1.468, .17), lambda X, Y, Z: np.maximum((np.hypot(X / rx(Y), Z / rz(Y)) - 1) * np.minimum(rx(Y), rz(Y)), .79 - Y), G1, .004, rough=.85); c.disp((-.2, .78, -.17), (.2, 1.46, .17), lambda X, Y, Z: folds(X, Y, Z, .55 * 1, 10, .010, 12, .16) * ss(1.45, 1.35, Y))
    # crossed lapels with a bound edge
    for k, tone in ((-1, G3), (1, G2)):
        f = lambda X, Y, Z: (X * k + (Y - 1.40) * .42 + .045); on = lambda X, Y, Z: np.maximum((np.hypot(X / (rx(Y) + .008), Z / (rz(Y) + .008)) - 1) * rz(Y), np.maximum(np.maximum(-f(X, Y, Z) - .02, f(X, Y, Z) - .055 - .02), np.maximum(.02 - Z, 1.0 - Y)) * .8); c.fn((-.2, .99, .01), (.2, 1.46, .17), on, tone, .003, rough=.8, edge=5); c.fn((-.2, .99, .01), (.2, 1.46, .17), lambda X, Y, Z: np.maximum((np.hypot(X / (rx(Y) + .0115), Z / (rz(Y) + .0115)) - 1) * rz(Y), np.maximum(np.abs(f(X, Y, Z) + .013) - .0055, np.maximum(.02 - Z, 1.0 - Y)) * .85), GD, .002, rough=.4, metal=.85, edge=6)
        c.paint((-.2, 1.0, .02), (.2, 1.46, .18), lambda X, Y, Z: (np.abs(f(X, Y, Z) - .022) < .016) * ss(.11, .05, np.abs(np.abs(f(X, Y, Z) - .022) / .016 - .5 - .4 * np.sin(Y * 190))) * (Z > .03) * .9, GD, .4, .85)
    c.tint(lambda X, Y, Z: fbm(X * 8, Y * 8, Z * 8, 3, 1), .2); return c
def sash():
    c = Clay((-.215, .86, -.19), (.215, 1.095, .20), .0024); R1, R2, R3 = '#7a3a22', '#94482a', '#642c1c'
    for i, (y, ax, az, r, t, s) in enumerate(((.905, .167, .136, .020, .05, 0), (.935, .167, .136, .022, -.07, 1), (.968, .164, .133, .021, .09, 0), (1.0, .160, .130, .021, -.05, 1), (1.030, .158, .128, .019, .07, 2), (1.055, .157, .127, .015, -.03, 0))): c.fn((-.21, y - .06, -.185), (.21, y + .06, .19), lambda X, Y, Z: np.hypot((np.hypot(X / ax, Z / az) - 1) * az, (Y - y - X * t - .006 * np.sin(np.arctan2(X, Z) * 3 + i)) * .62) - r * .68, [R1, R2, R3][s], .005, rough=.78)
    c.disp((-.21, .86, -.185), (.21, 1.09, .185), lambda X, Y, Z: folds(X, Y, Z, 1.45, 22, .0055, 4, .10)); c.fn((-.15, .85, -.13), (.15, 1.1, .13), lambda X, Y, Z: (np.hypot(X / .128, Z / .100) - 1) * .1, None, .004, cut=True)
    # belt with stitching, tooled in a running leaf
    b = lambda X, Y, Z: (np.hypot(X / .184, Z / .154) - 1) * .154; c.fn((-.21, .90, -.185), (.21, .985, .185), lambda X, Y, Z: np.maximum(np.abs(b(X, Y, Z)) - .0052, np.abs(Y - .943 - X * .03) - .021), LE, .0016, rough=.5, edge=6)
    A = lambda X, Z: np.arctan2(X, Z); yy = lambda X, Y: (Y - .943 - X * .03) / .021; c.disp((-.21, .90, -.185), (.21, .985, .185), lambda X, Y, Z: (b(X, Y, Z) > 0) * (.0016 * ss(.10, .04, np.abs(np.abs(yy(X, Y)) - .80)) * (np.sin(A(X, Z) * 260) > -.2) * -1 + .0020 * ss(.16, .05, np.abs(yy(X, Y) - .40 * np.sin(A(X, Z) * 14))) + .0015 * ss(.22, .1, np.hypot((A(X, Z) * 14 / 3.1416 % 1 - .5) * 1.4, np.abs(yy(X, Y)) - .33)))); c.paint((-.21, .90, -.185), (.21, .985, .185), lambda X, Y, Z: (b(X, Y, Z) > -.002) * (np.abs(yy(X, Y)) < 1) * (.6 * ss(.16, .05, np.abs(yy(X, Y) - .40 * np.sin(A(X, Z) * 14))) + .5 * ss(.8, .98, np.abs(yy(X, Y)))), LD, .6); c.tint(lambda X, Y, Z: fbm(X * 14, Y * 14, Z * 14, 3, 1), .25); return c
def buckle():
    p = np.array([0, .943, .161]); c = Clay(p - [.062, .048, .022], p + [.062, .048, .022], .0011); R = euler(math.pi / 2); c.tor(p, .036, .0056, GD, .001, R, rough=.24, metal=1).tor(p, .0268, .0026, BR, .001, R, rough=.35, metal=1).cyl(p - [0, 0, .004], .036, .0025, '#4a3018', .001, .001, R, rough=.6, metal=.6)
    for i in range(8): a = i / 8 * 6.283; leafplate(c, p + np.array([math.cos(a) * .030, math.sin(a) * .030, .0005]), euler(0, 0, a + math.pi / 2 + math.pi), .024, .0075, GD, '#f4dc98', .0018, 0, True, .28)
    for k in (1, -1): c.box(p + [k * .046, 0, -.004], (.013, .017, .004), BR, .001, .002, rough=.35, metal=1); c.ell(p + [k * .050, 0, .001], .0045, GD, .001, rough=.25, metal=1)
    c.m[..., 1] = np.where(c.d < .01, 1, c.m[..., 1]); return c
def pouch(a, w, y=.898, seed=0):
    p = np.array([math.sin(a) * .212, y, math.cos(a) * .182]); R = euler(0, a, 0); c = Clay(p - [w + .055, .075, w + .055], p + [w + .055, .075, w + .055], .0015); q = lambda x, y_, z: p + R @ np.array([x, y_, z]); c.box(p, (w * .5, .046, .024), LE, .004, .016, R, rough=.58); sl, (x, yy, z) = c.local(p, R, (w, .08, .05), .01); c.d[sl] += (-.006 * np.exp(-((yy + .02) / .03) ** 2) + .0028 * noise(x * 40, yy * 40, z * 40, seed)).astype(F)
    c.box(q(0, .018, .012), (w * .5 + .004, .032, .0195), '#7c4e30', .002, .012, R, rough=.5, edge=6); c.fn(p - .09, p + .09, lambda X, Y, Z: np.maximum((R.T[2, 0] * (X - p[0]) + R.T[2, 2] * (Z - p[2])) - .0, 0 * Y - .001) * 0 + 1, None) if False else None
    c.cap(q(0, .046, .02), q(0, -.030, .036), .0062, .0062, LD, .002, rough=.5, edge=6).tor(q(0, -.014, .0375), .0088, .0020, GD, .0008, R @ euler(math.pi / 2), rough=.28, metal=1, edge=8).ell(q(0, -.028, .037), .0040, GD, .0008, rough=.28, metal=1, edge=8)
    for i in range(int(w / .006)): c.ell(q(-w / 2 + .003 + i * .006, -.0095 , .0322), (.0019, .0009, .0008), '#c8a878', .0004, R, rough=.8, edge=8)
    c.box(q(0, .050, -.012), (w * .28, .030, .006), LD, .003, .004, R, rough=.5); return c.tint(lambda X, Y, Z: fbm(X * 30, Y * 30, Z * 30, 3, seed), .3)
def vials():
    c = Clay((-.225, .845, -.055), (-.135, .965, .135), .0013)
    for a in (-1.05, -1.36, -1.68): x, z = math.sin(a) * .190, math.cos(a) * .158; c.tor((x, .942, z), .0118, .0022, GD, .0006, rough=.28, metal=1).tor((x, .905, z), .0195, .0020, GD, .0006, rough=.28, metal=1).cyl((x, .938, z), .0098, .0085, '#8a6844', .0006, .002, rough=.85); [c.cap((x + math.sin(q) * .0195, .905, z + math.cos(q) * .0195), (x + math.sin(q) * .012, .942, z + math.cos(q) * .012), .0014, .0014, BR, .0006, rough=.35, metal=1) for q in (0, 1.57, 3.14, 4.71)]; c.cap((x, .945, z), (x * .93, .966, z * .93), .0040, .0046, LD, .001, rough=.6)
    return c
def glassv():
    out = []
    for a in (-1.05, -1.36, -1.68): x, z = math.sin(a) * .190, math.cos(a) * .158; c = Clay((x - .022, .855, z - .022), (x + .022, .935, z + .022), .0014); c.ell((x, .888, z), (.0170, .024, .0170), '#ffffff', .001, rough=.05).cap((x, .905, z), (x, .930, z), .0085, .0075, '#ffffff', .006, rough=.05); out.append(c)
    return out
def scroll():
    p = np.array([0, .975, -.178]); R = euler(0, 0, 1.42); c = Clay(p - [.20, .075, .048], p + [.20, .075, .048], .0017); c.cyl(p, .0335, .150, '#5a3a26', .001, .004, R, rough=.55)
    for t in (-.150, -.05, .05, .150): e = abs(t) > .1; c.cyl(p + R @ np.array([0, t, 0]), .0385 if e else .036, .012 if e else .005, GD if e else BR, .001, .003, R, rough=.3, metal=1, edge=6); c.tor(p + R @ np.array([0, t, 0]), .0385 if e else .036, .003, '#f0d080', .001, R, rough=.25, metal=1, edge=6)
    for s in (-1, 1): c.ell(p + R @ np.array([0, s * .165, 0]), (.024, .014, .024), GD, .004, R, rough=.3, metal=1)
    sl, (x, y, z) = c.local(p, R, (.04, .15, .04), .002); an = np.arctan2(x, z); m = (np.hypot(x, z) > .031) & (np.abs(np.abs(y) - .10) < .036); g = m * ss(.18, .06, np.abs(np.sin(an * 3 + y * 60) * np.sin(an * 3 - y * 60))); c.d[sl] += (.0016 * g).astype(F); c.c[sl] += (hexc('#2a1810') - c.c[sl]).astype(F) * (.7 * g[..., None]).astype(F); return c.tint(lambda X, Y, Z: fbm(X * 25, Y * 25, Z * 25, 3), .25)
def straps():
    c = Clay((-.205, .965, -.20), (.205, 1.45, .175), .0024); rx = lambda Y: np.interp(Y, [.95, 1.0, 1.10, 1.24, 1.36, 1.42, 1.46], [.160, .158, .158, .185, .194, .172, .13]).astype(F); rz = lambda Y: np.interp(Y, [.95, 1.0, 1.10, 1.24, 1.36, 1.42, 1.46], [.134, .128, .126, .143, .141, .126, .10]).astype(F)
    for k in (1, -1): b = lambda X, Y, Z: X * k - .085 - .035 * np.sin((Y - 1.0) * 6.5); c.fn((-.2, .97, -.16), (.2, 1.44, .17), lambda X, Y, Z: np.maximum(np.abs((np.hypot(X / rx(Y), Z / rz(Y)) - 1) * rz(Y)) - .0045, np.abs(b(X, Y, Z)) - .0155), LE, .001, rough=.52, edge=6); c.paint((-.2, .97, -.16), (.2, 1.44, .17), lambda X, Y, Z: ss(.0115, .0125, np.abs(b(X, Y, Z))) * ss(.0145, .0135, np.abs(b(X, Y, Z))) * (np.sin(Y * 700) > -.1), '#c8a878', .8)
    c.box((0, 1.29, -.150), (.082, .098, .012), LE, .004, .010, rough=.5, edge=6).box((0, 1.29, -.160), (.066, .080, .006), LD, .001, .008, rough=.5, edge=6).cyl((0, 1.31, -.172), .046, .010, BR, .001, .003, euler(math.pi / 2), rough=.35, metal=1, edge=6).tor((0, 1.31, -.181), .040, .005, GD, .001, euler(math.pi / 2), rough=.26, metal=1, edge=6)
    for x in (-1, 1):
        for y in (-1, 1): c.ell((x * .068, 1.29 + y * .082, -.162), .0065, GD, .001, rough=.3, metal=1, edge=8)
    return c.tint(lambda X, Y, Z: fbm(X * 25, Y * 25, Z * 25, 3), .25)
def pauldron(k):
    p = np.array([k * .212, 1.418, -.004]); c = Clay(p - [.085, .100, .095], p + [.085, .070, .095], .0016)
    for j, (dy, dx, r, h) in enumerate(((-.052, .024, .074, .030), (-.026, .016, .070, .032), (.004, .004, .062, .040))):
        q = p + [k * dx, dy, 0]; R = euler(0, 0, -k * .50); sl, (x, y, z) = c.local(q, R, (r * 1.3, h * 1.9, r * 1.3), .006); s = np.sqrt((x / r) ** 2 + (y / h) ** 2 + (z / (r * 1.08)) ** 2); d = np.maximum((s - 1) * h * .9, -y + .001 - .008 * np.abs(np.sin(np.arctan2(x, z) * 4.5))); c.join(sl, d, BR if j < 2 else GD, .0008, rough=.34, metal=1, edge=6); an = np.arctan2(x, z); e = y - .001 + .008 * np.abs(np.sin(an * 4.5)); g = (np.broadcast_to(d, c.d[sl].shape) < .004) * (s > .98) * np.clip(ss(.007, .005, e) * ss(.001, .002, e) + ss(.05, .02, np.abs(np.abs(np.sin(an * 4.5)) - np.clip(1 - y / h * 1.4, 0, 1))), 0, 1); c.d[sl] -= (.0013 * g).astype(F); c.c[sl] += (hexc('#f0cf80') - c.c[sl]).astype(F) * g[..., None].astype(F); u = (np.broadcast_to(d, c.d[sl].shape) < .004) * (1 - g) * .55 * ss(.6, .2, y / h); c.c[sl] += (hexc('#1d5a3c') - c.c[sl]).astype(F) * u[..., None].astype(F)
    t = p + [k * -.004, .042, 0]; c.tor(t, .0175, .0034, GD, .001, euler(0, 0, -k * .5), rough=.25, metal=1, edge=6); return c.tint(lambda X, Y, Z: fbm(X * 40, Y * 40, Z * 40, 3), .2)
def arm(k):
    x = k * .185; c = Clay((x - .075, .83, -.075), (x + .075, 1.445, .065), .0025); z = -.005; c.tube([(x, 1.405, z), (x, 1.36, z), (x, 1.25, z), (x, 1.13, z), (x, 1.09, z), (x, 1.02, z), (x, .92, z), (x, .85, z)], (.045, .053, .048, .043, .043, .041, .034, .030), G3, .01, rough=.85); c.disp((x - .07, 1.0, -.07), (x + .07, 1.42, .06), lambda X, Y, Z: folds(X - x, Y, Z - z, .5 * k, 20, .007, 5, .25)); c.paint((x - .07, .8, -.07), (x + .07, 1.06, .07), lambda X, Y, Z: ss(1.055, 1.05, Y), '#4a3a2c', .7); c.disp((x - .07, .84, -.07), (x + .07, 1.05, .06), lambda X, Y, Z: .0032 * np.abs(np.sin((Y + .25 * (X - x) * np.sign(Z - z) + noise(X * 9, Y * 9, Z * 9) * .004) * 165))); return c.tint(lambda X, Y, Z: fbm(X * 20, Y * 20, Z * 20, 3), .22)
def bracer(k):
    x, z = k * .185, -.005; c = Clay((x - .062, .855, -.067), (x + .062, .985, .057), .0012); r = lambda Y: .0395 + (Y - .86) * .085; cu = lambda X, Y, Z: np.hypot(X - x, Z - z) - r(Y); c.fn((x - .06, .86, -.066), (x + .06, .982, .056), lambda X, Y, Z: np.maximum(cu(X, Y, Z) - .0024, np.abs(Y - .92) - .054 - .006 * np.cos(np.arctan2(X - x, Z - z) * 2)), BR, .0008, rough=.36, metal=1); A = lambda X, Z: np.arctan2(X - x, Z - z)
    def pat(X, Y, Z): v = (Y - .92) / .054; a = A(X, Z) * 3; return np.clip(ss(.78, .84, np.abs(v)) * ss(1.02, .98, np.abs(v)) + ss(.10, .05, np.abs(v - .55 * np.sin(a))) + ss(.10, .05, np.abs(v + .55 * np.sin(a))) + ss(.16, .11, np.hypot(np.sin(a) * .7, v) if False else np.hypot((A(X, Z) * 3 / 3.1416 + .5) % 1 - .5, v * .55)), 0, 1)
    c.disp((x - .06, .86, -.066), (x + .06, .985, .056), lambda X, Y, Z: -.0016 * pat(X, Y, Z) * (cu(X, Y, Z) > 0)); c.paint((x - .06, .855, -.066), (x + .06, .985, .056), lambda X, Y, Z: pat(X, Y, Z) * (cu(X, Y, Z) > 0), '#f0cc78', .25).paint((x - .06, .855, -.066), (x + .06, .985, .056), lambda X, Y, Z: (1 - pat(X, Y, Z)) * .6 * (np.abs((Y - .92) / .054) < .78) * (cu(X, Y, Z) > 0), '#1f5a3e', .5)
    c.tor((x + k * .045, .92, z), .0125, .0028, GD, .001, euler(0, 0, math.pi / 2), rough=.25, metal=1, edge=6); return c
def hand(k):
    x, z = k * .185, -.005; c = Clay((x - .055, .64, -.075), (x + .055, .875, .085), .0011); S = '#b57c56'; P = lambda a, b, d: (x + k * a, .845 + b, z + d) # a: away from the body
    c.cap(P(0, .02, 0), P(0, -.02, 0), .0265, .0245, S, .01, rough=.5); c.ell(P(.001, -.052, .001), (.0158, .046, .040), S, .012, rough=.5).ell(P(-.010, -.040, .024), (.013, .030, .017), S, .012, rough=.5).ell(P(-.009, -.045, -.022), (.011, .033, .015), S, .012, rough=.5)
    for i, (dz, L, r, sp) in enumerate(((.029, .072, .0093, .05), (.010, .082, .0096, .015), (-.009, .077, .0092, -.02), (-.026, .060, .0082, -.06))):
        kn = np.array([.002, -.088 + (.004 if i in (1, 2) else -.001) - (.004 if i == 3 else 0) + .004, dz]); a = kn; pts = [a]
        for s, bend in ((.46, .13), (.31, .32), (.23, .46)): a = a + np.array([-math.sin(bend), -math.cos(bend), sp * .7]) * L * s; pts.append(a)
        q = [P(*v) for v in pts]; c.tube([P(kn[0], kn[1] + .028, dz * .82), *q], (r * .95, r * 1.10, r * 1.02, r * .94, r * .80), S, .0035, 5, rough=.5); [c.ell(P(v[0] + .0035, v[1] + .001, v[2]), (r * .86, r * .82, r * .95), S, .004, rough=.52) for v in pts[:3]]; e = pts[3]; c.ell(P(e[0] + r * .62, e[1] + .0075, e[2]), (.0022, .0062, r * .62), '#d8a88c', .0012, euler(0, 0, k * .46), rough=.28, edge=5)
        for v in pts[1:3]: [c.cap(P(v[0] + r * .9, v[1] + o, v[2] - r * .5), P(v[0] + r * .9, v[1] + o, v[2] + r * .5), .0006, .0006, None, .0018, cut=True) for o in (-.0022, .0008, .0036)]
    t = [np.array(v) for v in ((-.008, -.018, .030), (-.016, -.045, .050), (-.024, -.072, .057), (-.030, -.094, .055))]; c.tube([P(*v) for v in t], (.0140, .0118, .0105, .0088), S, .008, 6, rough=.5).ell(P(*(t[2] + [.004, .002, .004])), .0098, S, .004, rough=.52).ell(P(-.0275, -.0865, .0635), (.0050, .0068, .0022), '#d8a88c', .0012, euler(.15, 0, 0), rough=.28, edge=5)
    for i, dz in enumerate((.026, .009, -.009, -.024)): c.cap(P(.0152, -.026, dz * .55), P(.0120, -.080, dz), .0016, .0014, None if False else S, .005, rough=.5)
    c.disp((x - .05, .66, -.07), (x + .05, .87, .08), lambda X, Y, Z: .0007 * fbm(X * 130, Y * 130, Z * 130, 2, 3)); c.paint((x - .05, .66, -.07), (x + .05, .79, .08), lambda X, Y, Z: .35 * ss(.79, .70, Y), '#b0644a'); c.tint(lambda X, Y, Z: fbm(X * 40, Y * 40, Z * 40, 3, 2), .16)
    c.tor(P(.0002, -.104, -.0095), .0108, .0021, GD, .0006, euler(0, 0, -k * .13), rough=.22, metal=1, edge=8); c.ell(P(.0118, -.104, -.0095), (.0032, .0042, .0042), '#2fae78', .0006, rough=.08, edge=8)
    # fingerless glove
    sl = c.box_((x - .055, .757, -.075), (x + .055, .875, .085)); X, Y, Z = sl[1]; edge_ = .7685 + .003 * np.sin(Z * 300); w = ss(edge_ - .001, edge_ + .001, Y) * (1 - ss(.034, .036, (Z - z) + .0 * Y) * ss(.822, .812, Y)); g = np.broadcast_to(w.astype(F), c.d[sl[0]].shape); c.d[sl[0]] -= F(.0017) * g; c.c[sl[0]] += (hexc('#4c3020').astype(F) - c.c[sl[0]]) * g[..., None]; c.m[sl[0]] += (np.array([.55, 0], F) - c.m[sl[0]]) * g[..., None]; return c
def hw(k):
    s = 'L' if k > 0 else 'R'
    def f(v): fing = (np.abs(v[:, 0]) * 0 + v[:, 1] < .778) & (v[:, 2] < .043); a = np.full(len(v), ID['ha' + s]); b = np.full(len(v), ID['fg' + s]); w = ss(.768, .742, v[:, 1]) * fing; d = v[:, 1] < .729; a = np.where(d & fing, ID['fg' + s], a); b = np.where(d & fing, ID['dg' + s], b); return a, b, np.where(d & fing, ss(.722, .702, v[:, 1]), w)
    return f
def leg(k):
    x = k * .088; c = Clay((x - .11, .24, -.11), (x + .11, .95, .11), .0034); c.tube([(x * .9, .93, 0), (x, .85, 0), (x, .70, .002), (x, .50, .004), (x, .40, -.004), (x, .27, -.006)], (.086, .088, .080, .064, .068, .058), '#3c3a30', .02, rough=.88); c.disp((x - .11, .24, -.11), (x + .11, .94, .11), lambda X, Y, Z: folds(X - x, Y, Z, .9 * k, 13, .010, 7, .3)); return c.tint(lambda X, Y, Z: fbm(X * 12, Y * 12, Z * 12, 3), .2)
def boot(k):
    x = k * .088; c = Clay((x - .085, -.048, -.115), (x + .085, .375, .225), .0021); c.tube([(x, .345, -.004), (x, .27, -.008), (x, .16, -.006), (x, .08, -.002), (x, .035, .004)], (.074, .071, .056, .048, .052), LE, .012, rough=.55); c.tube([(x, .012, -.040), (x + k * .002, .018, .02), (x + k * .006, .006, .085), (x + k * .008, -.004, .130), (x + k * .007, .001, .160)], (.041, .047, .045, .039, .029), LE, .02, rough=.52)
    c.disp((x - .08, .02, -.1), (x + .08, .34, .1), lambda X, Y, Z: -.0055 * np.exp(-((np.sin((Y + .10 * Z + noise(X * 14, Y * 8, Z * 14) * .012) * 62)) / .32) ** 2) * ss(.27, .18, Y) * ss(.0, .05, Y)); c.fn((x - .085, -.048, -.11), (x + .085, .0, .2), lambda X, Y, Z: np.maximum(np.abs(Y + .034) - .010, np.hypot((X - x - k * .005 * ss(0, .1, Z)) / (.041 + .009 * ss(-.05, .07, Z) - .024 * ss(.09, .18, Z)), np.maximum(np.abs(Z - .048) - .085, 0) / .040) * .042 - .042), '#241812', .003, rough=.7, edge=6)
    c.fn((x - .085, .26, -.095), (x + .085, .37, .09), lambda X, Y, Z: np.maximum(np.hypot(X - x, Z + .004) - .084 - (Y - .31) * .16, np.abs(Y - .315) - .032 - .007 * np.cos(np.arctan2(X - x, Z) * 2 + 3.14)), '#7c5034', .002, rough=.5, edge=6); c.fn((x - .085, .26, -.095), (x + .085, .37, .09), lambda X, Y, Z: np.maximum(np.abs(np.hypot(X - x, Z + .004) - .0855 - (Y - .31) * .16) - .002, np.abs(Y - .344 - .007 * np.cos(np.arctan2(X - x, Z) * 2 + 3.14)) - .0035), GD, .001, rough=.35, metal=1, edge=6)
    for y, r in ((.205, .0625), (.120, .0545)): c.tor((x, y, -.006), r, .0062, LD, .002, euler(.12, 0, 0), 1.9, rough=.5, edge=6); c.box((x + k * (r + .003), y, .002), (.0035, .012, .011), GD, .001, .002, rough=.28, metal=1, edge=8); c.box((x + k * (r + .0055), y, .002), (.004, .0065, .006), LD, .0006, .001, edge=8)
    c.box((x + k * .002, .030, .052), (.046, .0085, .017), LD, .004, .004, euler(-.35, 0, 0), rough=.5, edge=6); return c.tint(lambda X, Y, Z: fbm(X * 22, Y * 22, Z * 22, 3), .3)
def book():
    p = np.array([.196, .815, .02]); c = Clay(p - [.045, .118, .095], p + [.045, .130, .095], .0014); c.box(p + [.002, 0, .003], (.0195, .088, .070), '#d8c8a0', .0008, .003, rough=.9); sl, (x, y, z) = c.local(p, None, (.024, .092, .074), .002); c.d[sl] += (.0008 * (np.abs(np.sin(x * 1600)) - .5)).astype(F)
    for s in (-1, 1): c.box(p + [s * .0225, 0, 0], (.0042, .095, .074), '#7a2430', .001, .003, rough=.48, edge=6)
    c.cap(p + [0, -.090, -.072], p + [0, .090, -.072], .0245, .0245, '#7a2430', .002, rough=.48, edge=6); [c.tor(p + [0, y, -.071], .0245, .0034, '#5a1a24', .002, rough=.45, edge=6) for y in (-.06, -.02, .02, .06)]
    for s in (-1, 1):
        for y in (-1, 1): c.box(p + [s * .0265, y * .080, .058], (.0030, .0165, .0175), GD, .0008, .0018, rough=.3, metal=1, edge=8); c.ell(p + [s * .0295, y * .074, .052], .0036, '#f0d080', .001, rough=.25, metal=1, edge=8)
        R = euler(0, s * math.pi / 2, 0); c.tor(p + [s * .0272, 0, .0], .026, .0022, GD, .0008, euler(0, 0, math.pi / 2), rough=.28, metal=1, edge=8); [c.cap(p + [s * .0268, math.cos(a) * .026, math.sin(a) * .026], p + [s * .0268, math.cos(a) * .044, math.sin(a) * .044], .0018, .0006, GD, .0008, rough=.28, metal=1, edge=8) for a in np.arange(8) * math.pi / 4]
    for y in (-.045, .045): c.box(p + [0, y, .074], (.0285, .0085, .0030), GD, .001, .0015, rough=.3, metal=1, edge=8)
    c.box((.190, .925, .015), (.008, .030, .014), LD, .003, .003, rough=.5); return c.tint(lambda X, Y, Z: fbm(X * 30, Y * 30, Z * 30, 3), .22)
def charm():
    p = np.array([-.15, .75, .105]); c = Clay((-.205, .665, .075), (-.095, .92, .135), .0012); [c.tor((-.15, .906 - i * .0118, .105), .0052, .0013, GD, .0004, euler(math.pi / 2, (i % 2) * math.pi / 2, 0), 1.0, rough=.28, metal=1) for i in range(11)]; c.tor(p, .0250, .0036, GD, .001, euler(math.pi / 2), rough=.25, metal=1).tor(p, .0170, .0016, BR, .001, euler(math.pi / 2), rough=.3, metal=1); [c.cap(p + [math.cos(a) * .017, math.sin(a) * .017, 0], p + [math.cos(a) * .025, math.sin(a) * .025, 0], .0016, .0016, GD, .0006, rough=.28, metal=1) for a in np.arange(6) * math.pi / 3]
    for i, (dx, L, t) in enumerate(((-.014, .052, '#e8e2d0'), (.0, .064, '#7fc8a0'), (.014, .050, '#e8e2d0'))): leafplate(c, p + [dx, -.024, .001 * i], euler(0, 0, dx * 14), L, .0085, t, '#b8c8b0', .0011, .004, True, .7)
    return c
def tail():
    c = Clay((-.085, 1.33, -.235), (.085, 1.755, -.02), .0026); c.tube([(0, 1.715, -.095), (0, 1.665, -.150), (0, 1.58, -.170), (0, 1.48, -.165), (0, 1.40, -.148), (0, 1.372, -.142)], (.058, .062, .050, .034, .018, .009), G2, .012, rough=.82); c.disp((-.085, 1.34, -.235), (.085, 1.75, -.02), lambda X, Y, Z: folds(X, Y, Z + .15, .35, 14, .0085, 2, .16)); c.ell((0, 1.362, -.140), (.0125, .0135, .0125), GD, .002, rough=.3, metal=1, edge=6); c.tint(lambda X, Y, Z: fbm(X * 9, Y * 9, Z * 9, 3, 4), .22); return c
def lobes(k): return two('chest', 'uaL' if k > 0 else 'uaR', 0, 1) if False else (lambda v: (ID['chest'], ID['uaL' if k > 0 else 'uaR'], np.full(len(v), .55)))
def shoulder(v): L = v[:, 0] > 0; return np.full(len(v), ID['chest']), np.where(L, ID['uaL'], ID['uaR']), .42 * ss(.13, .24, np.abs(v[:, 0]))
def limb(a, b, y, w): return lambda v: (ID[a], ID[b], 1 - ss(y - w, y + w, v[:, 1]))
def arm_w(k): s = 'L' if k > 0 else 'R'; return limb('ua' + s, 'fa' + s, 1.11, .045)
def boot_w(k): s = 'L' if k > 0 else 'R'; return limb('sh' + s, 'ft' + s, .055, .035)
def leg_w(k): s = 'L' if k > 0 else 'R'; return limb('th' + s, 'sh' + s, .47, .06)
PARTS = dict(face=lambda m: m.add(face(), 2300, one('head'), SKIN, 1.7), beard=lambda m: m.add(beard(), 2400, lambda v: (ID['chest'], ID['head'], ss(1.26, 1.50, v[:, 1])), HAIR, 1.25), hood=lambda m: m.add(hood(), 3600, two('chest', 'head', 1.47, 1.56), CLOTH, 1.15), mantle=lambda m: m.add(mantle(), 3600, shoulder, CLOTH, 1.1), clasp=lambda m: m.add(clasp(), 900, one('chest'), METAL, 1.4).add(gem((0, 1.4165, .1685), .0165, euler(-.42, 0, 0)), 120, one('chest'), GEM, .6),
    torso=lambda m: m.add(torso(), 1100, two('pelvis', 'chest', 1.04, 1.20), CLOTH, .8), sash=lambda m: m.add(sash(), 1500, two('pelvis', 'chest', .98, 1.16), PLAIN, 1.), buckle=lambda m: m.add(buckle(), 800, one('pelvis'), METAL, 1.3).add(gem((0, .943, .1645), .0165), 100, one('pelvis'), GEM, .6), pouches=lambda m: m.add(pouch(2.38, .080, seed=1), 600, one('pelvis'), LEATHER).add(pouch(1.98, .062, seed=2), 500, one('pelvis'), LEATHER).add(pouch(-2.25, .072, seed=3), 550, one('pelvis'), LEATHER), vials=lambda m: [m.add(vials(), 700, one('pelvis'), METAL)] + [m.add(g, 110, one('pelvis'), 11, .5, group=i + 1) for i, g in enumerate(glassv())], scroll=lambda m: m.add(scroll(), 500, one('pelvis'), LEATHER), straps=lambda m: m.add(straps(), 1100, two('pelvis', 'chest', 1.04, 1.20), LEATHER),
    pauldrons=lambda m: [m.add(pauldron(k), 900, lobes(k), METAL, 1.2).add(gem((k * .2085, 1.4615, -.004), .0145, euler(-math.pi / 2, 0, 0) if False else euler(0, 0, -k * .5) @ euler(-math.pi / 2)), 90, lobes(k), GEM, .6) for k in (1, -1)], arms=lambda m: [m.add(arm(k), 560, arm_w(k), CLOTH, .7) for k in (1, -1)], bracers=lambda m: [m.add(bracer(k), 520, one('faL' if k > 0 else 'faR'), METAL, 1.2).add(gem((k * .2300, .92, -.005), .0108, euler(0, k * math.pi / 2, 0)), 80, one('faL' if k > 0 else 'faR'), GEM, .6) for k in (1, -1)], hands=lambda m: [m.add(hand(k), 1500, hw(k), SKIN, 1.35) for k in (1, -1)],
    legs=lambda m: [m.add(leg(k), 420, leg_w(k), CLOTH, .5) for k in (1, -1)], boots=lambda m: [m.add(boot(k), 1500, boot_w(k), LEATHER, .85) for k in (1, -1)], book=lambda m: m.add(book(), 700, one('book'), LEATHER, 1.1).add(gem((.2235, .815, .02), .0135, euler(0, math.pi / 2, 0)), 80, one('book'), GEM, .6), charm=lambda m: m.add(charm(), 700, one('charm'), METAL).add(gem((-.15, .75, .1065), .0115), 80, one('charm'), GEM, .6), tail=lambda m: m.add(tail(), 460, one('tail'), CLOTH, .9))
if __name__ == '__main__':
    names = sys.argv[2].split(',') if len(sys.argv) > 2 else list(PARTS); Model({k: list(v) for k, v in BONES.items()}).sculpt(PARTS, names).bake(sys.argv[1], 'magus', 2048, 16)
