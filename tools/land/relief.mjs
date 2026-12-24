// The bare shape of the land outside the valley, before rain, rivers and roads.
import { clamp, lerp, smooth, fbm, noise2, ridge } from '../../src/core/util.js';
import { edgeOf } from '../../src/world/shape.js';
const h2 = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
/** Stone towers scattered on a jittered lattice: the height one adds at a place. */
export function towers(x, z, size, seed, odds, r0, r1, y0, y1, steep = 0.6) {
  const gx = Math.floor(x / size), gz = Math.floor(z / size); let y = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const a = gx + i, b = gz + j; if (h2(a + seed, b) > odds) continue; const px = (a + 0.2 + 0.6 * h2(a, b + seed)) * size, pz = (b + 0.2 + 0.6 * h2(a + 9, b + seed)) * size, r = lerp(r0, r1, h2(a + 3, b + 7 + seed)), H = lerp(y0, y1, h2(a + 5, b + 11 + seed) ** 1.3) * (0.5 + 0.5 * r / r1);
    const d = Math.hypot(x - px, z - pz) * (1 + 0.22 * noise2(x * 0.045 + a, z * 0.045 + b) + 0.10 * noise2(x * 0.13, z * 0.13)) / r; if (d > 2.4) continue;
    const top = smooth(1.0, steep, d) * (1 - 0.13 * d * d) + 0.10 * smooth(2.3, 0.9, d); y = Math.max(y, H * top);
  } return y;
}
/** w: how much of each country, sea: metres out from the shore. */
export function relief(x, z, w, sea) {
  const e = edgeOf(x, z), qx = x + 70 * fbm(x * 0.0024 + 11, z * 0.0024, 3), qz = z + 70 * fbm(x * 0.0024, z * 0.0024 + 23, 3); let y = 0;
  if (w[0] > 0.004) { // Amberwood: long wooded hills with open downs between them
    const a = fbm(qx * 0.0023 + 5, qz * 0.0023, 5), b = ridge(qx * 0.0017 + 4, qz * 0.0017, 4); y += w[0] * (15 + 26 * a + 36 * smooth(0.40, 0.95, b) + 22 * Math.pow(ridge(qx * 0.0048 + 1, qz * 0.0048 + 8, 4), 1.8) + 3 * noise2(x * 0.018, z * 0.018) + 34 * smooth(1100, 1450, z) * smooth(300, -500, x));
  }
  if (w[1] > 0.004) { // Emberstone: tablelands in steps, cut by dry canyons, and gold plains toward the sea
    const m = fbm(qx * 0.0021 + 7, qz * 0.0021, 5) * 0.5 + 0.5, t = smooth(0.30, 0.76, m + 0.10 * smooth(700, 1500, x)) * 5, st = Math.floor(t), f = smooth(0.14, 0.52, t - st), c = Math.abs(noise2(qx * 0.0019 + 31, qz * 0.0019 + 3)), gorge = smooth(0.10, 0.015, c), plain = smooth(-300, -110, sea + 60 * noise2(x * 0.006, z * 0.006));
    const high = 24 + (st + f) * 22 + 3 * noise2(x * 0.03, z * 0.03), cut = lerp(high, 20 + 0.10 * high, gorge), butte = towers(x, z, 190, 40, 0.5, 16, 42, 26, 74, 0.72) * smooth(75, 45, high) * (1 - gorge);
    y += w[1] * lerp(cut + butte, 15 + 9 * fbm(x * 0.004 + 4, z * 0.004, 4) + 1.2 * noise2(x * 0.03, z * 0.03), plain);
  }
  if (w[2] > 0.004) { // Mossmere: drowned lowland out of which stone towers stand, rising to cloud forest
    const low = 5.5 + 5.5 * fbm(x * 0.0052 + 3, z * 0.0052, 4) + 1.4 * noise2(x * 0.03, z * 0.03), up = smooth(-120, -620, z + 90 * noise2(x * 0.004, 3)) * 46 + smooth(-1250, -1480, x) * 60 + smooth(700, 1100, z) * 24;
    y += w[2] * (low + up * (0.75 + 0.5 * fbm(qx * 0.004, qz * 0.004 + 9, 4)) + towers(x, z, 128, 7, 0.62, 17, 40, 34, 112) * smooth(430, 640, e) * (1 - 0.5 * smooth(40, 90, up)) + towers(x + 400, z, 71, 90, 0.3, 8, 17, 14, 44, 0.66) * smooth(430, 640, e));
  }
  if (w[3] > 0.004) { // Moonveil: a range of sharp peaks over deep troughs
    const r1 = ridge(qx * 0.00175 + 2, qz * 0.00175, 6), big = smooth(-420, -820, z) * 0.55 + 0.45; y += w[3] * (38 + 34 * smooth(-420, -900, z) + big * (175 * Math.pow(r1, 2.0) + 46 * Math.pow(ridge(qx * 0.0052 + 9, qz * 0.0052, 5), 1.6)) + 16 * fbm(x * 0.006, z * 0.006, 4) - 14);
  }
  { const d = Math.hypot((x + 470) * 0.8, z + 215); y = lerp(y, Math.max(y, 50 + 9 * fbm(x * 0.007, z * 0.007 + 2, 3) + 6 * smooth(-380, -480, x)), smooth(150, 92, d + 26 * noise2(x * 0.012, z * 0.012))); } // the table the jungle falls come off
  // the land is ringed by hills, except where it meets the sea
  const rim = smooth(1370, 1545, e + 45 * noise2(x * 0.0045, z * 0.0045)) * smooth(-40, -260, sea); return y + rim * (64 + 40 * noise2(x * 0.007, z * 0.007) + 46 * ridge(x * 0.005, z * 0.005, 4));
}
