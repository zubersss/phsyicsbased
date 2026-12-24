// The valley as a painted chart: the real heights, waters and paths, seen from straight above.
import { WORLD, HALF, N, BIOMES, SPRINGS, coast } from './world/terrain.js';

const INK = [58, 38, 26], WATER = [70, 124, 132], PATH = [250, 232, 188];
const LAND = [[214, 152, 82], [208, 122, 82], [132, 150, 98], [226, 230, 230]];
const BASALT = [186, 180, 176];
const NAMES = [[0, -20, 90], [1, 235, 10], [2, -285, -10], [3, -5, -345]];

/** Paint it once at the size asked for. North is up, as on the compass. */
export function paintMap(cv, T) {
  const S = cv.width = cv.height = 640, g = cv.getContext('2d'), im = g.createImageData(S, S), d = im.data, h = T.h, B = T.bio, at = (x, y) => h[Math.min(N - 1, Math.max(0, y)) * N + Math.min(N - 1, Math.max(0, x))];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / (S - 1) * (N - 1), v = y / (S - 1) * (N - 1), i = u | 0, j = v | 0, fu = u - i, fv = v - j, k = Math.round(v) * N + Math.round(u), wx = u / (N - 1) * WORLD - HALF, wz = v / (N - 1) * WORLD - HALF;
    const H = (at(i, j) * (1 - fu) + at(i + 1, j) * fu) * (1 - fv) + (at(i, j + 1) * (1 - fu) + at(i + 1, j + 1) * fu) * fv;
    const gx = at(i + 2, j) - at(i - 2, j), gz = at(i, j + 2) - at(i, j - 2), wl = Math.max(T.water[k], T.pool ? T.pool.level(wx, wz) : -99), sea = coast(wx, wz) > 0 && H < -3, wet = wl > H || sea;
    const hot = Math.min(1, Math.max(0, (SPRINGS.r + 22 - Math.hypot(wx - SPRINGS.x, wz - SPRINGS.z)) / 16));
    // light from the north-west, a contour every ten metres, a darker rim where land meets water
    let s = 1 + (gx + gz) * 0.055; s = s < 0.52 ? 0.52 : s > 1.2 ? 1.2 : s; const grain = 1 + (((x * 7919 + y * 104729) % 17) / 17 - 0.5) * 0.045;
    for (let c = 0; c < 3; c++) {
      let q = 0; for (let b = 0; b < 4; b++) q += B[k * 4 + b] * LAND[b][c]; if (hot > 0) q += (BASALT[c] - q) * hot;
      if (wet) { const deep = Math.min(1, (sea ? 4 : wl - H) / 5); q = WATER[c] * (1.22 - 0.36 * deep); if (!sea && wl - H < 0.5) q = q * 0.6 + INK[c] * 0.4; }
      else { q *= s; const f = Math.abs(H / 10 - Math.round(H / 10)), st = Math.hypot(gx, gz) / 40 + 0.012; if (f < st * 0.8) q += (INK[c] - q) * 0.2; const p = T.path[k]; if (p < 1.9) q += (PATH[c] - q) * 0.75; }
      d[(y * S + x) * 4 + c] = q * grain;
    }
    d[(y * S + x) * 4 + 3] = 255;
  }
  g.putImageData(im, 0, 0); g.textAlign = 'center'; g.font = '600 46px "Grenze Gotisch", Georgia, serif'; g.lineJoin = 'round';
  for (const [b, x, z] of NAMES) { const X = (x + HALF) / WORLD * S, Y = (z + HALF) / WORLD * S; g.lineWidth = 7; g.strokeStyle = '#f6e8c8b0'; g.strokeText(BIOMES[b], X, Y); g.fillStyle = '#3a261a'; g.fillText(BIOMES[b], X, Y); }
}
