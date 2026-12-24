"""Photo-scanned surfaces from Poly Haven (CC0): fetched, evened out and written as tiles like the ones tile.py bakes.

    python tools/blender/scan.py fetch RAW_DIR             downloads the 1k maps
    python tools/blender/scan.py make RAW_DIR TILE_DIR     writes <layer>-a.png and <layer>-b.png; pack.py does the rest
"""
import sys, os, json, numpy as np
# layer: (scan, relief, how much of the broad light and dark patches to take out, saturation, turn a quarter, part of the picture used)
SCANS = dict(
    turf=('forrest_ground_01', 1.2, .85, .75), litter=('leaves_forest_ground', 1.1, .6, 1.), soil=('forest_ground_04', 1.7, .85, 1.), pebbles=('ganges_river_pebbles', 1., .6, 1.),
    granite=('marble_cliff_05', 2.2, .7, .8), sandstone=('cliff_side', 1.4, .35, .8), redwood=('metasequoia_bark', 2.4, .75, .55), oak=('bark_brown_01', 2., .92, .45),
    pinebark=('pine_bark', 1.8, .75, .9), shingles=('roof_slates_02', 1.5, .5, .6), masonry=('medieval_blocks_05', 1., .5, .6))
N = 512
def fetch(raw):
    import urllib.request
    get = lambda u: urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'texture-fetch/1.0'}), timeout=60).read()
    for name in sorted({s[0] for s in SCANS.values()}):
        f = json.loads(get('https://api.polyhaven.com/files/' + name)); os.makedirs(f'{raw}/{name}', exist_ok=True)
        for k, s in (('Diffuse', 'col'), ('nor_gl', 'nor'), ('Rough', 'rou'), ('Displacement', 'hgt'), ('AO', 'ao')):
            if not os.path.exists(f'{raw}/{name}/{s}.jpg'): open(f'{raw}/{name}/{s}.jpg', 'wb').write(get(f[k]['1k']['jpg']['url']))
        print('FETCHED', name, flush=True)
def blur(a, s):
    """A wide blur that wraps round the edges, so that the tile still joins up."""
    f = np.fft.fftfreq(a.shape[0]); g = np.exp(-2 * (np.pi * s) ** 2 * (f[:, None] ** 2 + f[None] ** 2)); return np.real(np.fft.ifft2(np.fft.fft2(a, axes=(0, 1)) * (g[..., None] if a.ndim == 3 else g), axes=(0, 1)))
def make(raw, out, only):
    from PIL import Image
    enc = lambda a: (np.clip(a, 0, 1) * 255 + .5).astype(np.uint8); os.makedirs(out, exist_ok=True)
    def load(n, s, mode):
        a = np.asarray(Image.open(f'{raw}/{n}/{s}.jpg').convert(mode), float) / 255; h, w = a.shape[:2]
        if h != w: a = a[:w]
        return a
    half = lambda a: a.reshape(N, a.shape[0] // N, N, a.shape[1] // N, -1).mean((1, 3))
    for layer in only:
        n, relief, even, sat = SCANS[layer]; col = load(n, 'col', 'RGB') ** 2.2; nor = load(n, 'nor', 'RGB') * 2 - 1; ro = load(n, 'rou', 'L'); h = load(n, 'hgt', 'L'); ao = load(n, 'ao', 'L')
        lum = col @ [.3, .59, .11]; wide = blur(lum, col.shape[0] / 14); col = col * (lum.mean() / np.maximum(wide, 1e-3))[..., None] ** even; l2 = (col @ [.3, .59, .11])[..., None]; col = np.maximum(l2 + (col - l2) * sat, 1e-4)
        col, nor, ro, h, ao = half(col), half(nor), half(ro)[..., 0], half(h)[..., 0], half(ao)[..., 0]
        h = h - blur(h, N / 6) * .6; mean = col.mean((0, 1)); rel = np.clip(col / mean * .5, 0, 1); lo, hi = np.percentile(h, [.5, 99.5]); hn = np.clip((h - lo) / (hi - lo + 1e-6), 0, 1); nn = nor / np.maximum(np.linalg.norm(nor, axis=-1, keepdims=True), 1e-6)
        Image.fromarray(enc(np.dstack([rel ** (1 / 2.2) * (.5 / .5 ** (1 / 2.2)), hn]))).save(f'{out}/{layer}-a.png'); Image.fromarray(enc(np.dstack([nn[..., 0] * relief * .5 + .5, nn[..., 1] * relief * .5 + .5, ro, ao / max(1e-3, np.percentile(ao, 98))]))).save(f'{out}/{layer}-b.png')
        print('SCAN', layer, n, 'mean #' + ''.join('%02x' % int(255 * x ** (1 / 2.2)) for x in mean), 'contrast %.2f' % (rel.std() / .5), 'slope %.2f' % np.abs(nn[..., :2]).mean(), flush=True)
if __name__ == '__main__':
    fetch(sys.argv[2]) if sys.argv[1] == 'fetch' else make(sys.argv[2], sys.argv[3], sys.argv[4].split(',') if len(sys.argv) > 4 else list(SCANS))
