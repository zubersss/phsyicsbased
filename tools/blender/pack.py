"""Pack the baked tiles into three sheets the game loads: python tools/blender/pack.py TILE_DIR assets"""
import sys, os, numpy as np
from PIL import Image
L = ['turf', 'litter', 'soil', 'pebbles', 'granite', 'sandstone', 'sand', 'snow', 'redwood', 'oak', 'aspen', 'pinebark', 'shingles', 'masonry', 'plaster', 'thatch', 'weave', 'leather', 'metal', 'timber']
src, out = sys.argv[1:3]; N = 512; W, H = 5, 4; A = np.zeros((H * N, W * N, 3), np.uint8); B = A.copy(); C = np.zeros((H * N, W * N * 2), np.uint8)
for i, n in enumerate(L):
    a = np.asarray(Image.open(f'{src}/{n}-a.png').convert('RGBA')); b = np.asarray(Image.open(f'{src}/{n}-b.png').convert('RGBA')); y, x = i // W * N, i % W * N
    A[y:y + N, x:x + N] = a[..., :3]; B[y:y + N, x:x + N] = b[..., [0, 1, 3]]; C[y:y + N, x:x + N] = a[..., 3]; C[y:y + N, W * N + x:W * N + x + N] = b[..., 2]
Image.fromarray(A).save(f'{out}/mat-colour.jpg', quality=84, subsampling=2, optimize=True); Image.fromarray(B).save(f'{out}/mat-normal.jpg', quality=84, subsampling=0, optimize=True); Image.fromarray(C).save(f'{out}/mat-height.jpg', quality=78, optimize=True)
for f in sorted(os.listdir(out)): print(f, os.path.getsize(f'{out}/{f}') // 1024, 'KB')
