// The whole land as a painted chart: the real heights, waters, woods and paths, seen from straight above.
import { LAND, EDGE, N, BIOMES, SPRINGS } from './world/terrain.js';

const INK = [58, 38, 26], WATER = [70, 124, 132], SEA = [46, 98, 122], PATH = [250, 232, 188], WOOD = [[176, 84, 44], [150, 116, 62], [70, 106, 66], [150, 168, 178]];
const GROUND = [[214, 160, 92], [208, 122, 82], [138, 154, 100], [226, 230, 230]], BASALT = [186, 180, 176];
const NAMES = [[0, 330, 930], [1, 900, 160], [2, -930, -330], [3, 90, -960]];
export const CHART = 1024;

/** Paints a few rows at a time, so nothing waits for it: every call to next() does one row. North is up, as on the compass. */
export function* paintMap(cv, T) {
  const S = cv.width = cv.height = CHART, g = cv.getContext('2d'), im = g.createImageData(S, 1), d = im.data, h = T.h, grove = T.grove, G = T.groveN; g.fillStyle = '#d9b777'; g.fillRect(0, 0, S, S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = (x + 0.5) / S * (N - 1), v = (y + 0.5) / S * (N - 1), i = Math.min(N - 3, u | 0), j = Math.min(N - 3, v | 0), k = j * N + i, wx = u * LAND / (N - 1) - EDGE, wz = v * LAND / (N - 1) - EDGE, H = (h[k] + h[k + 1] + h[k + N] + h[k + N + 1]) / 4;
      const gx = h[k + 2] - h[k > 1 && i > 1 ? k - 2 : k], gz = h[k + 2 * N] - h[j > 1 ? k - 2 * N : k], wl = Math.max(T.water[k], T.pool ? T.pool.level(wx, wz) : -99), wet = wl > H, sea = wet && wl < 0.4, b = T.biome(wx, wz);
      const hot = Math.min(1, Math.max(0, (SPRINGS.r + 22 - Math.hypot(wx - SPRINGS.x, wz - SPRINGS.z)) / 16)), q0 = (Math.min(G - 1, v / N * G | 0) * G + Math.min(G - 1, u / N * G | 0)) * 2, wood = grove ? Math.min(1, grove[q0] / 170) : 0, spot = (((x * 7919 + y * 104729) ^ x * y) % 23 + 23) % 23 / 23;
      // light from the north-west, a contour every twenty metres, a darker rim where land meets water
      let s = 1 + (gx + gz) * 0.03; s = s < 0.5 ? 0.5 : s > 1.2 ? 1.2 : s; const f = Math.abs(H / 20 - Math.round(H / 20)), line = f < Math.hypot(gx, gz) / 130 + 0.008, p = T.path[k], deep = Math.min(1, (wl - H) / (sea ? 26 : 6)), rim = wet && wl - H < (sea ? 1.6 : 0.6);
      for (let c = 0; c < 3; c++) {
        let q = 0, w = 0; for (let n = 0; n < 4; n++) { q += b[n] * GROUND[n][c]; w += b[n] * WOOD[n][c]; } if (hot > 0) q += (BASALT[c] - q) * hot;
        if (wet) { q = (sea ? SEA[c] : WATER[c]) * (1.25 - 0.42 * deep); if (rim) q = q * 0.6 + INK[c] * 0.4; } else { q += (w - q) * wood * (0.5 + 0.42 * spot); q *= s; if (line) q += (INK[c] - q) * 0.17; if (p < 1.9) q += (PATH[c] - q) * 0.85; }
        d[x * 4 + c] = q * (0.98 + spot * 0.04);
      }
      d[x * 4 + 3] = 255;
    }
    g.putImageData(im, 0, y); yield y / S;
  }
  g.textAlign = 'center'; g.font = '600 62px "Grenze Gotisch", Georgia, serif'; g.lineJoin = 'round';
  for (const [b, x, z] of NAMES) { const X = (x + EDGE) / LAND * S, Y = (z + EDGE) / LAND * S; g.lineWidth = 9; g.strokeStyle = '#f6e8c8b0'; g.strokeText(BIOMES[b], X, Y); g.fillStyle = '#3a261a'; g.fillText(BIOMES[b], X, Y); }
}
