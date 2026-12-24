// The land: one continuous 800 m valley holding four painted countries, a river that runs from the frozen
// tarn in the north to the drowned forest in the west, a sea in the south-east, and the trails between.
import * as THREE from 'three';
import { clamp, lerp, smooth, fbm, noise2, ridge, spline, V3, nextTask } from '../core/util.js';
import { SPRINGS } from './places.js';
export { SPRINGS };

export const WORLD = 800, N = 513, CELL = WORLD / (N - 1), HALF = WORLD / 2;
export const BIOMES = ['Amberwood', 'Emberstone', 'Mossmere', 'Moonveil'];
const CENTRES = [[10, 175], [275, 5], [-275, 0], [0, -285]];
export const VILLAGE = { x: 12, z: 168, r: 50, y: 11 };
export const LAKE = { x: -262, z: 56, r: 78, y: 4 };   // the mere: a cypress forest standing in water
export const TARN = { x: -24, z: -312, r: 34, y: 34 };
export const ELDER = { x: -158, z: -62 };        // hill with the ancient dead oak
export const OVERLOOK = { x: 262, z: -96 };      // canyon rim viewpoint
export const OBSERVATORY = { x: 74, z: -262 };
export const SEA = -4, COVE = { x: 304, z: 238 };
/** The jungle falls: P is the lip of the upper drop, u points downstream. */
export const CASCADE = { x: -352, z: -124, ux: 0.687, uz: 0.727, y: [46.4, 26.2, 8.6], s: [1.2, 17.5] };

// x, z, water level, half width
const RIVER = [[-20, -298, 34, 5], [22, -238, 31, 5], [62, -176, 26, 5], [112, -122, 20, 6], [172, -76, 15.5, 7], [206, -20, 13, 8], [186, 45, 11, 8], [132, 90, 9.2, 8], [75, 112, 8.2, 8], [20, 116, 7.4, 8], [-45, 100, 6.5, 8], [-110, 88, 5.4, 9], [-168, 72, 4.5, 11], [-225, 58, 4, 16]];
const BROOK = [[-30, 268], [-40, 244], [-30, 220], [-46, 198], [-64, 180], [-70, 158], [-60, 134], [-66, 112], [-72, 97]];
const RILL = [[-392, -168], [-372, -146], [-352, -124], [-338, -109], [-322, -92], [-307, -66], [-306, -44], [-291, -22], [-290, 2], [-276, 18]];
export const PATHS = {
  north: [[12, 160], [20, 134], [20, 98], [4, 60], [-14, 8], [6, -58], [-22, -128], [-52, -190], [-46, -240], [10, -262], [72, -258]],
  east: [[12, 166], [66, 156], [128, 134], [180, 104], [226, 62], [250, 10], [246, -48], [262, -92]],
  west: [[12, 170], [-44, 166], [-108, 146], [-168, 146], [-222, 146], [-250, 142]],
  elder: [[-14, 8], [-66, -10], [-112, -34], [-154, -54]],
  south: [[14, 172], [40, 212], [22, 262], [-34, 294], [-92, 262], [-88, 208], [-44, 166]],
  mere: [[-250, 142], [-318, 146], [-358, 92], [-352, 24], [-322, -20], [-296, -38], [-246, -42], [-154, -54]],
  falls: [[-296, -38], [-302, -64], [-298, -84], [-306, -98]],
  springs: [[-50, -214], [-72, -222], [-88, -238], [-84, -256], [-82, -274], [-92, -290]],
  coast: [[128, 134], [170, 158], [212, 180], [250, 206], [282, 222], [302, 235]],
};
/** Metres out to sea (positive) or inland (negative). */
export const coast = (x, z) => x * 0.783 + z * 0.622 - 392 + 24 * noise2(x * 0.012, z * 0.012) + 8 * noise2(x * 0.05, z * 0.05);

function biomeWeights(x, z, out) {
  const wx = x + 34 * noise2(x * 0.011, z * 0.011) + 12 * noise2(x * 0.04 + 5, z * 0.04), wz = z + 34 * noise2(x * 0.011 + 40, z * 0.011 - 12) + 12 * noise2(x * 0.04, z * 0.04 + 9);
  let s = 0, m = 1e9; const d = [], sh = 170 * smooth(-90, -10, coast(x, z));
  for (let i = 0; i < 4; i++) { const v = Math.hypot(wx - CENTRES[i][0], wz - CENTRES[i][1]) - (i === 1 ? sh : 0); d.push(v); m = Math.min(m, v); }
  for (let i = 0; i < 4; i++) { out[i] = Math.exp(-(d[i] - m) / 13); s += out[i]; }
  for (let i = 0; i < 4; i++) out[i] /= s;
  return out;
}

export class Terrain {
  async build(progress) {
    const n = N * N, h = this.h = new Float32Array(n), water = this.water = new Float32Array(n).fill(-99), path = this.path = new Float32Array(n).fill(40), riv = this.riv = new Float32Array(n).fill(200);
    const bio = this.bio = new Float32Array(n * 4), flow = this.flow = new Float32Array(n * 2);
    this.riverPts = spline(RIVER, 1.6); this.paths = Object.fromEntries(Object.entries(PATHS).map(([k, v]) => [k, spline(v, 1.6)]));
    const w = [0, 0, 0, 0];
    // 1. raw relief
    const warm = SPRINGS, C = CASCADE;
    for (let iz = 0; iz < N; iz++) {
      for (let ix = 0; ix < N; ix++) {
        const i = iz * N + ix, x = -HALF + ix * CELL, z = -HALF + iz * CELL, sea = coast(x, z);
        biomeWeights(x, z, w); let y = 0;
        if (w[0] > 0.01) y += w[0] * (12.5 + 11 * fbm(x * 0.0085, z * 0.0085, 4) + 1.6 * noise2(x * 0.05, z * 0.05));
        if (w[1] > 0.01) { // mesas and benches in the north, long golden swells in the south
          const m = fbm(x * 0.0092 + 7, z * 0.0092, 4) * 0.5 + 0.5, t = smooth(0.42, 0.78, m) * 4.2, st = Math.floor(t), f = smooth(0.18, 0.62, t - st), plain = smooth(62, 128, z + 14 * noise2(x * 0.02, 7));
          y += w[1] * lerp(14 + (st + f) * 11 + 2.4 * noise2(x * 0.045, z * 0.045), 19 + 7 * fbm(x * 0.008 + 4, z * 0.008, 3) + 0.7 * noise2(x * 0.05, z * 0.05), plain);
        }
        if (w[2] > 0.01) y += w[2] * (7.6 + 6.5 * fbm(x * 0.01 + 3, z * 0.01, 4) + 1.1 * noise2(x * 0.06, z * 0.06) + 9 * smooth(-40, -130, z));
        if (w[3] > 0.01) y += w[3] * (32 + 62 * Math.pow(ridge(x * 0.0068 + 2, z * 0.0068, 5), 2.2) + 46 * smooth(-215, -400, z) - 14);
        const e = Math.hypot(ELDER.x - x, ELDER.z - z); y += 15 * Math.exp(-(e * e) / 1500);
        // the valley is ringed by mountains, except where it meets the sea
        const edge = Math.max(Math.abs(x), Math.abs(z)) + 16 * noise2(x * 0.013, z * 0.013); y += smooth(322, 402, edge) * (52 + 26 * noise2(x * 0.02, z * 0.02) + 26 * ridge(x * 0.012, z * 0.012, 3)) * smooth(-34, -120, sea);
        // cliffs, a cove with a beach, and stacks standing in the surf
        if (sea > -60) {
          const cove = Math.exp(-((x - COVE.x) ** 2 + (z - COVE.z) ** 2) / 700), n1 = noise2(x * 0.09, z * 0.09), stack = smooth(0.42, 0.56, noise2(x * 0.034 + 9, z * 0.034 + 4) + 0.12 * n1) * smooth(8, 20, sea) * smooth(120, 60, sea);
          const floor = SEA - 1.6 - 8 * smooth(4, 60, sea) + stack * (13 + 6 * n1), land = lerp(y + 3.5 * smooth(-40, -8, sea) + 1.6 * n1, SEA + 1.4, cove * smooth(-40, -6, sea));
          y = lerp(land, floor, smooth(lerp(-3, -20, cove), lerp(5.5, 12, cove), sea));
        }
        // the hot springs sit in a hollow that steps down from a basalt wall
        { const dx = x - warm.x, dz = z - warm.z, d = Math.hypot(dx, dz) + 7 * noise2(x * 0.04, z * 0.04), k = smooth(warm.r + 22, warm.r - 6, d); if (k > 0) { const s1 = (dx * 0.55 + dz * 0.83) / warm.r, wall = smooth(0.62, 0.95, -s1) * 15; y = lerp(y, warm.y + 3.6 - 4.2 * clamp(s1 * 1.35, -1, 1) + wall + 0.8 * noise2(x * 0.09, z * 0.09), k); const q = smooth(warm.r + 12, warm.r - 12, d) * 0.94; for (let b = 0; b < 4; b++) w[b] = lerp(w[b], b === 1 ? 1 : 0, q); } }
        // two terraces of rock for the jungle falls to come down
        { const dx = x - C.x, dz = z - C.z, l = -dx * C.uz + dz * C.ux, s0 = dx * C.ux + dz * C.uz, s1 = s0 - l * l / 120 + 2.4 * noise2(x * 0.09, z * 0.09) * smooth(4, 12, Math.abs(l)), k = smooth(76, 40, Math.abs(l)) * smooth(52, 24, s0) * smooth(-60, -30, s0); if (k > 0) y = lerp(y, C.y[0] + 0.7 + Math.max(0, -s1 - 3) * 0.55 - smooth(-0.6, 1.4, s1) * 19.6 - smooth(15.6, 18, s1) * 17.2 + 1.2 * noise2(x * 0.12, z * 0.12), k); }
        bio.set(w, i * 4); h[i] = y;
      }
      if ((iz & 63) === 0) { progress?.(0.6 * iz / N); await nextTask(); }
    }
    // 2. trails, village green and lookouts
    const each = (px, pz, r, fn) => {
      const x0 = Math.max(0, Math.floor((px - r + HALF) / CELL)), x1 = Math.min(N - 1, Math.ceil((px + r + HALF) / CELL)), z0 = Math.max(0, Math.floor((pz - r + HALF) / CELL)), z1 = Math.min(N - 1, Math.ceil((pz + r + HALF) / CELL));
      for (let iz = z0; iz <= z1; iz++) for (let ix = x0; ix <= x1; ix++) { const dx = -HALF + ix * CELL - px, dz = -HALF + iz * CELL - pz; fn(iz * N + ix, Math.hypot(dx, dz), dx, dz); }
    };
    const flatten = (c, r, y, soft) => each(c.x, c.z, r + soft, (i, d) => { h[i] = lerp(y + (h[i] - y) * 0.12, h[i], smooth(r, r + soft, d)); });
    flatten(VILLAGE, VILLAGE.r, VILLAGE.y, 34); flatten(ELDER, 9, this.sampleRaw(ELDER.x, ELDER.z), 12); flatten(OVERLOOK, 9, this.sampleRaw(OVERLOOK.x, OVERLOOK.z), 14); flatten(OBSERVATORY, 14, 47, 24); flatten(COVE, 8, SEA + 1.1, 7);
    for (const pts of Object.values(this.paths)) {
      const ys = pts.map(p => this.sampleRaw(p[0], p[1]));
      for (let k = 0; k < 6; k++) for (let i = 1; i < ys.length - 1; i++) ys[i] = (ys[i - 1] + ys[i] + ys[i + 1]) / 3;
      for (let k = 0; k < 14; k++) for (let i = 1; i < ys.length - 1; i++) ys[i] = (ys[i - 1] + ys[i] * 2 + ys[i + 1]) / 4;
      const best = new Map();
      pts.forEach((p, k) => each(p[0], p[1], 9, (i, d) => { path[i] = Math.min(path[i], d); const b = best.get(i); if (!b || d < b[0]) best.set(i, [d, ys[k]]); }));
      for (const [i, [d, y]] of best) h[i] = lerp(y - 0.12 * smooth(2.2, 0.6, d), h[i], smooth(1.6, 9, d));
    }
    each(VILLAGE.x, VILLAGE.z, 16, (i, d) => { path[i] = Math.min(path[i], Math.max(0, d - 9.5)); });
    progress?.(0.7); await nextTask();
    // 3. water carves last, so every stream runs downhill
    const course = (pts, bank, bedD, ford) => {
      const rd = new Float32Array(n).fill(1e9), rl = new Float32Array(n), rw = new Float32Array(n), R = bank + 16;
      pts.forEach((p, k) => {
        const q = pts[Math.min(k + 1, pts.length - 1)], o = pts[Math.max(k - 1, 0)], l = Math.hypot(q[0] - o[0], q[1] - o[1]) || 1, drop = clamp((o[2] - q[2]) / l, 0, 0.16);
        each(p[0], p[1], R, (i, d) => { if (d < rd[i]) { rd[i] = d; rl[i] = p[2]; rw[i] = p[3]; if (d < p[3] * 1.3 && d < riv[i]) { const s = (1.1 + drop * 16) * smooth(p[3] * 1.25, 0, d); flow[i * 2] = (q[0] - o[0]) / l * s; flow[i * 2 + 1] = (q[1] - o[1]) / l * s; } } });
      });
      for (let i = 0; i < n; i++) if (rd[i] < R) {
        const x = -HALF + (i % N) * CELL, z = -HALF + ((i / N) | 0) * CELL, wob = 1 + 0.28 * noise2(x * 0.06, z * 0.06), d = rd[i] / wob, W = rw[i], B = bank > 20 ? lerp(bank, 17, bio[i * 4 + 1]) : bank;
        const t = d / W, bed = rl[i] - bedD + bedD * clamp(t) ** 2.4; if (ford && riv[i] < 14 && water[i] > -50) continue;
        if (d < W) h[i] = ford && path[i] < 2.4 ? rl[i] - 0.13 : Math.min(ford ? 1e9 : h[i], bed); else { const k = smooth(W, W + B, d); h[i] = lerp(rl[i] + 0.35 + (d - W) * 0.05, Math.max(h[i], rl[i] + 0.5), k * (ford ? 1 : k)); }
        riv[i] = Math.min(riv[i], rd[i]); if (d < W + (ford ? 2.4 : 5)) water[i] = rl[i];
      }
    };
    course(this.riverPts, 30, 1.9);
    const falling = (raw, w0, w1, end) => { const p = spline(raw, 1.6); let y = 1e9; const ys = p.map(q => (y = Math.min(y, this.sampleRaw(q[0], q[1]) - 0.45))); for (let k = 0; k < 10; k++) for (let i = 1; i < ys.length - 1; i++) ys[i] = (ys[i - 1] + ys[i] + ys[i + 1]) / 3; return p.map((q, i) => { const t = i / (p.length - 1); return [q[0], q[1], Math.max(end, lerp(ys[i], end, smooth(0.86, 1, t))), lerp(w0, w1, t)]; }); };
    this.brook = falling(BROOK, 2.1, 3.4, 6.1); course(this.brook, 9, 0.62, true);
    this.rill = spline(RILL, 1.2).map(q => { const s = (q[0] - C.x) * C.ux + (q[1] - C.z) * C.uz, below = Math.max(0, s - 40); return [q[0], q[1], s < C.s[0] ? C.y[0] : s < C.s[1] ? C.y[1] : lerp(C.y[2], LAKE.y, smooth(0, 72, below)), s < C.s[0] ? 3.4 : s < C.s[1] ? 5 : s < 44 ? lerp(5, 11, smooth(17, 26, s) * smooth(46, 34, s)) : 4]; });
    course(this.rill, 8, 1.5, true);
    { const L = TARN; each(L.x, L.z, L.r * 1.9, (i, d, dx, dz) => {
      const a = Math.atan2(dz, dx), R = L.r * (1 + 0.16 * Math.sin(a * 3 + 1) + 0.09 * Math.sin(a * 5 + 2.4)), t = d / R; if (t > 1.75) return;
      if (t < 1) h[i] = Math.min(h[i], L.y - 5.5 * (1 - t * t) ** 0.8 - 0.05); else if (riv[i] > 20) h[i] = lerp(L.y + 0.25 + (d - R) * 0.06, Math.max(h[i], L.y + 0.6), smooth(1.03, 1.62, t) ** 1.4);
      if (t < 1.12) { water[i] = L.y; riv[i] = Math.min(riv[i], Math.max(0, (t - 0.8) * L.r)); flow[i * 2] *= t; flow[i * 2 + 1] *= t; }
    }); }
    // the mere: knee-deep, broken by hummocks, with one deep channel where the river comes in
    { const L = LAKE; each(L.x, L.z, L.r * 1.9, (i, d, dx, dz) => {
      const x = L.x + dx, z = L.z + dz, a = Math.atan2(dz, dx), R = L.r * (1 + 0.14 * Math.sin(a * 3 + 1) + 0.1 * Math.sin(a * 5 + 2.4) + 0.06 * Math.sin(a * 9)), t = d / R; if (t > 1.8) return; const nz = noise2((x + z) * 0.034 + 3, (z - x) * 0.034) + 0.35 * noise2(x * 0.11, z * 0.11 + 5), ch = Math.exp(-(((x + 246) / 17) ** 2 + ((z - 92) / 34) ** 2)) + smooth(24, 8, riv[i]) * 0.7;
      const bed = L.y - 0.35 - 0.95 * smooth(0.4, -0.5, nz) - 1.7 * Math.min(1, ch) + smooth(0.26, 0.62, nz) * 1.5 * (1 - Math.min(1, ch));
      if (t < 1) h[i] = lerp(bed, Math.max(bed, L.y - 0.1), smooth(0.86, 1, t) * (1 - Math.min(1, ch))); else if (riv[i] > 16) h[i] = lerp(L.y + 0.12 + (d - R) * 0.035 + 0.3 * nz, Math.max(h[i], L.y + 0.5), smooth(1.05, 1.7, t) ** 1.5);
      if (t < 1.1) { water[i] = L.y; riv[i] = Math.min(riv[i], Math.max(0, (t - 0.8) * L.r)); flow[i * 2] *= 0.25; flow[i * 2 + 1] *= 0.25; }
    }); }
    // travertine: each pool a bowl behind its own rim, spilling into the next one down
    for (const [px, pz, r, up] of [...SPRINGS.pools].sort((a, b) => b[3] - a[3])) each(SPRINGS.x + px, SPRINGS.z + pz, r + 7, (i, d, dx, dz) => {
      const a = Math.atan2(dz, dx), R = r * (1 + 0.1 * Math.sin(a * 5 + px) + 0.06 * Math.sin(a * 9 + pz)), l = SPRINGS.y + up;
      if (d < R) { h[i] = l - 1.05 * (1 - (d / R) ** 3) - 0.02; water[i] = l; riv[i] = 0; } else if (water[i] < l - 0.01 || water[i] < -50) { const o = d - R; h[i] = lerp(l + 0.1 * smooth(0, 0.8, o), lerp(clamp(h[i], l - 1.5, l + 0.8), h[i], smooth(3, 7, o)), smooth(1.1, 4.2, o)); if (o < 1.7) water[i] = l; }
    });
    // the sea
    for (let i = 0; i < n; i++) { const x = -HALF + (i % N) * CELL, z = -HALF + ((i / N) | 0) * CELL; if (coast(x, z) > -26 && h[i] < SEA + 1.2 && water[i] < -50) { water[i] = SEA; riv[i] = Math.min(riv[i], 30); } }
    // spread the water level a little way under the banks so the surface always meets the shore
    for (let k = 0; k < 2; k++) { const c = water.slice(); for (let i = N; i < n - N; i++) if (c[i] < -50) { const m = Math.max(c[i - 1], c[i + 1], c[i - N], c[i + N]); if (m > -50 && h[i] < m + 2.5 && h[i] > m - 1.2) water[i] = m; } }
    progress?.(0.85); await nextTask();
    this.finish(); progress?.(1);
    return this;
  }
  sampleRaw(x, z) {
    const gx = clamp((x + HALF) / CELL, 0, N - 1.001), gz = clamp((z + HALF) / CELL, 0, N - 1.001), ix = gx | 0, iz = gz | 0, fx = gx - ix, fz = gz - iz, i = iz * N + ix, h = this.h;
    const y = lerp(lerp(h[i], h[i + 1], fx), lerp(h[i + N], h[i + N + 1], fx), fz); return this.earth?.any ? y + this.earth.at(x, z) : y;
  }
  height(x, z) { return this.sampleRaw(x, z); }
  idx(x, z) { return clamp(Math.round((z + HALF) / CELL), 0, N - 1) * N + clamp(Math.round((x + HALF) / CELL), 0, N - 1); }
  /** Water surface level, or -99 where there is none. `flood` lifts it when it has been raining. */
  natural(x, z) { const w = this.water[this.idx(x, z)]; return w < -50 ? -99 : w + (this.flood || 0); }
  /** The same, with whatever is running over the land counted in. */
  waterLevel(x, z) { const n = this.natural(x, z), p = this.pool ? this.pool.level(x, z) : -99; return p > n ? p : n; }
  depth(x, z) { const w = this.waterLevel(x, z); return w < -50 ? -1 : w - this.sampleRaw(x, z); }
  normal(x, z, out = V3()) { const e = 1.2; return out.set(this.sampleRaw(x - e, z) - this.sampleRaw(x + e, z), 2 * e, this.sampleRaw(x, z - e) - this.sampleRaw(x, z + e)).normalize(); }
  slope(x, z) { return this.normal(x, z, this._n ||= V3()).y; }
  pathDist(x, z) { return this.path[this.idx(x, z)]; }
  biome(x, z) { const i = this.idx(x, z) * 4, b = this.bio; return [b[i], b[i + 1], b[i + 2], b[i + 3]]; }
  biomeId(x, z) { if (Math.hypot(x - SPRINGS.x, z - SPRINGS.z) < SPRINGS.r + 14) return 3; const b = this.biome(x, z); return b.indexOf(Math.max(...b)); }
  /** How far a place belongs to one of the smaller landscapes inside each country, 0 to 1. */
  zone(x, z) {
    const s = coast(x, z), d = Math.hypot(x - SPRINGS.x, z - SPRINGS.z), f = Math.hypot(x - CASCADE.x - 24, z - CASCADE.z - 26), b = this.bio[this.idx(x, z) * 4 + 1];
    return { coast: smooth(-70, -20, s), sea: smooth(-14, 6, s), plain: b * smooth(70, 130, z) * smooth(SPRINGS.r, SPRINGS.r + 20, d), springs: smooth(SPRINGS.r + 16, SPRINGS.r - 14, d), falls: smooth(90, 34, f) };
  }
  flowAt(x, z, out) { if (this.pool && this.pool.level(x, z) > -50) return this.pool.velAt(x, z, out); const i = this.idx(x, z) * 2; return out.set(this.flow[i], 0, this.flow[i + 1]); }
  /** March a ray against the height field. Used for aiming and the camera. */
  raycast(o, d, max = 400) {
    let t = 0, py = 0;
    for (let i = 0; i < 260 && t < max; i++) {
      const y = o.y + d.y * t - this.sampleRaw(o.x + d.x * t, o.z + d.z * t);
      if (y < 0) { const pt = t - py; let a = Math.max(0, pt), b = t; for (let k = 0; k < 7; k++) { const m = (a + b) / 2; if (o.y + d.y * m < this.sampleRaw(o.x + d.x * m, o.z + d.z * m)) b = m; else a = m; } return b; }
      py = clamp(y * 0.45, 0.25, 9); t += py; if (d.y > 0 && y > 130) return -1;
    }
    return -1;
  }
  finish() {
    const n = N * N, d = new Float32Array(n * 4), nm = new Uint8Array(n * 4), b8 = new Uint8Array(n * 4), v = V3();
    for (let i = 0; i < n; i++) {
      d[i * 4] = this.h[i]; d[i * 4 + 1] = this.water[i]; d[i * 4 + 2] = this.path[i]; d[i * 4 + 3] = this.riv[i];
      const ix = i % N, iz = (i / N) | 0, l = this.h[iz * N + Math.max(0, ix - 1)], r = this.h[iz * N + Math.min(N - 1, ix + 1)], u = this.h[Math.max(0, iz - 1) * N + ix], w = this.h[Math.min(N - 1, iz + 1) * N + ix];
      v.set(l - r, 2 * CELL, u - w).normalize();
      nm[i * 4] = v.x * 127.5 + 127.5; nm[i * 4 + 1] = v.y * 127.5 + 127.5; nm[i * 4 + 2] = v.z * 127.5 + 127.5; nm[i * 4 + 3] = clamp((this.flow[i * 2] * 0.25 + 0.5)) * 255;
      for (let k = 0; k < 4; k++) b8[i * 4 + k] = this.bio[i * 4 + k] * 255;
    }
    const tex = (a, type, f) => { const t = new THREE.DataTexture(a, N, N, THREE.RGBAFormat, type); t.minFilter = t.magFilter = f; t.needsUpdate = true; return t; };
    this.uniforms = { tHeight: { value: tex(d, THREE.FloatType, THREE.NearestFilter) }, tNormal: { value: tex(nm, THREE.UnsignedByteType, THREE.LinearFilter) }, tBiome: { value: tex(b8, THREE.UnsignedByteType, THREE.LinearFilter) } };
  }
}

/** 16 x 16 tiles drawn as three instanced grids, one per level of detail. */
export class TerrainMesh {
  constructor(R, terrain) {
    this.R = R; this.tiles = []; const T = 16, size = WORLD / T, C = (N - 1) / T; this.size = size;
    for (let z = 0; z < T; z++) for (let x = 0; x < T; x++) {
      let lo = 1e9, hi = -1e9;
      for (let j = 0; j <= C; j += 2) for (let i = 0; i <= C; i += 2) { const y = terrain.h[(z * C + j) * N + x * C + i]; lo = Math.min(lo, y); hi = Math.max(hi, y); }
      this.tiles.push({ lo, hi, dug: 0, x: -HALF + x * size, z: -HALF + z * size, box: new THREE.Box3(V3(-HALF + x * size, lo - 3, -HALF + z * size), V3(-HALF + (x + 1) * size, hi + 2, -HALF + (z + 1) * size)) });
    }
    const surf = R.surface({
      name: 'terrain', attrs: 'in vec3 aTile;',
      vary: 'V vec3 vLocal; V float vDug;',
      vert: /* glsl */`
        vec2 xz=aTile.xy+position.xz*${size.toFixed(4)}; vec4 l=landAt(xz); vDug=aTile.z;
        wpos=vec3(xz.x,l.r-position.y*(1.5+distance(xz,uCam.xz)*.02),xz.y); wnor=vec3(0,1,0); vLocal=position;`,
      frag: /* glsl */`
        vec4 land=landAt(vW.xz); vec3 n=normalize(texture(tNormal,wuv(vW.xz)).xyz*2.-1.);
        if(vDug>.5){ vec2 u=vW.xz/WORLD+.5; const float e=1./2048.; vec2 dg=vec2(texture(tDig,u+vec2(e,0)).r-texture(tDig,u-vec2(e,0)).r,texture(tDig,u+vec2(0,e)).r-texture(tDig,u-vec2(0,e)).r)/.78125; n=normalize(vec3(n.x-dg.x*n.y,n.y,n.z-dg.y*n.y)); }
        float dist=distance(vW,uCam), det=smoothstep(180.,15.,dist);
        Ground g=groundAt(vW,n,land,texture(tBiome,wuv(vW.xz)),texture(tState,vW.xz/WORLD+.5),.35+.65*det);
        vec4 bi=texture(tBiome,wuv(vW.xz)); float cl=smoothstep(.80,.6,n.y); N=n;
        { vec3 px=dFdx(vW), py=dFdy(vW), r1=cross(py,N), r2=cross(N,px); float d=dot(px,r1); vec3 k=sign(d)*(dFdx(g.h)*r1+dFdy(g.h)*r2)*g.bump*cl*smoothstep(420.,60.,dist); float kl=length(k); k*=min(1.,1.5*abs(d)/max(kl,1e-6)); N=normalize(abs(d)*N-k); }
        // the materials that lie here, each let through where it stands higher than its neighbour
        vec2 uv=vW.xz*.5, dx=dFdx(uv), dy=dFdy(uv); float nr=1.; Mt m=Mt(vec3(1),.5,vec2(0),.9,1.);
        if(g.rock<.98){ vec2 u2=vec2(uv.x*.809+uv.y*.588,uv.y*.809-uv.x*.588)*.62; vec2 ex=vec2(dx.x*.809+dx.y*.588,dx.y*.809-dx.x*.588)*.62, ey=vec2(dy.x*.809+dy.y*.588,dy.y*.809-dy.x*.588)*.62;
          m=matG(L_TURF,uv,dx,dy); if(bi.y>.4) m.c=mix(vec3(dot(m.c,vec3(.33))),m.c,.4);
          if(g.m.x>.02) m=over(m,matG(L_LITTER,u2,ex,ey),g.m.x);
          if(g.m.y>.02) m=over(m,matG(L_SOIL,uv,dx,dy),g.m.y);
          if(g.m.w>.02) m=over(m,matG(L_SAND,u2*.7,ex*.7,ey*.7),g.m.w);
          if(g.m.z>.02) m=over(m,matG(L_PEBBLES,uv,dx,dy),g.m.z);
          if(g.snow>.02) m=over(m,matG(L_SNOW,u2*.8,ex*.8,ey*.8),g.snow);
          m.n*=1.25*g.bump; vec3 T=normalize(vec3(n.y,-n.x,0.)); N=normalize(N+(T*m.n.x+cross(T,n)*m.n.y)*(1.-g.rock)); }
        if(g.rock>.02){ float sd=bi.y; vec3 Nr=N; bool st=ign(gl_FragCoord.yx+3.7*mod(uFrame,16.))<smoothstep(.3,.7,sd); Mt k=side3(st?L_SANDSTONE:L_GRANITE,vW+vec3(0.,vnoise(vW.xz*.05)*3.,0.),n,.13,1.35,Nr);
          if(dist<60.){ Mt q=side3(L_GRANITE,vW,n,.55,.75*smoothstep(60.,25.,dist),Nr); k.c*=mix(vec3(1),q.c,.55*smoothstep(60.,25.,dist)); k.ao*=mix(1.,q.ao,.6*smoothstep(60.,25.,dist)); }
          if(g.snow>.02){ float ks=smoothstep(.25,.75,g.snow+(.5-k.h)*.5); k.c=mix(k.c,vec3(1),ks); k.r=mix(k.r,.6,ks); k.ao=mix(k.ao,1.,ks); Nr=normalize(mix(Nr,n,ks*.8)); }
          N=normalize(mix(N,Nr,g.rock)); float t=g.rock; m=Mt(mix(m.c,k.c,t),k.h,k.n,mix(m.r,k.r,t),mix(m.ao,k.ao,t)); }
        albedo=g.c*m.c; gloss=max((1.-m.r)*.75,g.gloss*(.75+.35*(1.-m.h))); emis=g.emis; ao=m.ao*m.ao*.65+.35;
        if(g.snow>.5){ float gl=h21(floor(vW.xz*90.)); gloss=max(gloss,step(.985,gl)*smoothstep(26.,4.,dist)*.85); } // frost that glints
        `,
    });
    this.lods = [32, 16, 8, 128, 64].map(seg => {
      const g = new THREE.InstancedBufferGeometry(), pos = [], idx = [];
      const v = (x, z, s) => { pos.push(x / seg, s, z / seg); return pos.length / 3 - 1; };
      for (let z = 0; z <= seg; z++) for (let x = 0; x <= seg; x++) v(x, z, 0);
      for (let z = 0; z < seg; z++) for (let x = 0; x < seg; x++) { const a = z * (seg + 1) + x, b = a + 1, c = a + seg + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
      const skirt = (f) => { for (let k = 0; k < seg; k++) { const [x0, z0] = f(k), [x1, z1] = f(k + 1), a = v(x0, z0, 0), b = v(x1, z1, 0), c = v(x0, z0, 1), d = v(x1, z1, 1); idx.push(a, b, c, b, d, c, a, c, b, b, c, d); } };
      skirt(k => [k, 0]); skirt(k => [k, seg]); skirt(k => [0, k]); skirt(k => [seg, k]);
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
      g.setAttribute('aTile', new THREE.InstancedBufferAttribute(new Float32Array(T * T * 3), 3).setUsage(THREE.DynamicDrawUsage));
      return g;
    });
    this.sh = [0, 0, 1, 3, 4].map(l => this.lods[l]).map(g => { // skylines must agree between shadow maps, so all are cast from fine tiles
      const c = new THREE.InstancedBufferGeometry(); c.index = g.index; c.setAttribute('position', g.attributes.position); c.setAttribute('aTile', new THREE.InstancedBufferAttribute(new Float32Array(T * T * 3), 3).setUsage(THREE.DynamicDrawUsage)); c.instanceCount = 0; return c; });
    this.lods.forEach(g => R.add(g, surf, { shadow: false, order: 9 })); // the dearest shader of all goes last, so whatever grass and trees hide is never worked out
    this.sh.forEach((g, c) => { if (c % 3 < 2) R.add(g, surf, { main: false, cascades: [c % 3] }); }); // the farthest map leaves the hills to R.lee
  }
  /** A 25 m square was opened down to `lo` metres: draw its tile finer from now on. */
  dug(x, z, lo) { const t = this.tiles[(z >> 1) * 16 + (x >> 1)]; t.dug = 1; t.box.min.y = Math.min(t.box.min.y, t.lo + lo); t.box.max.y = Math.max(t.box.max.y, t.hi + 6); }
  update(cam, frustum) {
    const n = [0, 0, 0, 0, 0], half = this.size / 2;
    for (const t of this.tiles) {
      if (!frustum.intersectsBox(t.box)) continue;
      const d = Math.max(Math.abs(cam.x - t.x - half), Math.abs(cam.z - t.z - half)) - half, l = t.dug ? d < 34 ? 3 : d < 130 ? 4 : d < 260 ? 0 : 1 : d < (t.hi - t.lo > 14 ? 210 : 70) ? 0 : d < 420 ? 1 : 2;
      this.lods[l].attributes.aTile.array.set([t.x, t.z, t.dug], n[l]++ * 3);
    }
    this.lods.forEach((g, l) => { g.instanceCount = n[l]; g.attributes.aTile.needsUpdate = true; });
  }
  updateShadow(c, R) {
    const fine = this.sh[c + 3]; let n = 0, m = 0; const a = this.sh[c].attributes.aTile, b = fine?.attributes.aTile;
    for (const t of this.tiles) if (R.castsBox(t.box)) { if (t.dug && fine) b.array.set([t.x, t.z, 1], m++ * 3); else a.array.set([t.x, t.z, t.dug], n++ * 3); }
    this.sh[c].instanceCount = n; a.needsUpdate = true; if (fine) { fine.instanceCount = m; b.needsUpdate = true; }
  }
}
