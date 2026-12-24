// Shapes the ground cell by cell: the valley in the middle by its own rules, the rain-worn land around it, then every
// green, trail, stream, lake and pool cut into both. Works on arrays that cover the whole land.
import './three.mjs';
const { clamp, lerp, smooth, fbm, noise2, ridge, spline } = await import('../../src/core/util.js');
const S = await import('../../src/world/shape.js'), { EDGE, N, CELL, VILLAGE, LAKE, TARN, ELDER, OVERLOOK, OBSERVATORY, SEA, COVE, CASCADE, SPRINGS, PATHS, RIVER, BROOK, RILL, coast, countries } = S;

export class Ground {
  constructor() { const n = N * N; this.h = new Float32Array(n); this.water = new Float32Array(n).fill(-99); this.path = new Float32Array(n).fill(40); this.riv = new Float32Array(n).fill(200); this.bio = new Float32Array(n * 4); this.flow = new Float32Array(n * 2); this.sea = new Float32Array(n); this.trails = {}; }
  sampleRaw(x, z) { const gx = clamp((x + EDGE) / CELL, 0, N - 1.001), gz = clamp((z + EDGE) / CELL, 0, N - 1.001), ix = gx | 0, iz = gz | 0, fx = gx - ix, fz = gz - iz, i = iz * N + ix, h = this.h; return lerp(lerp(h[i], h[i + 1], fx), lerp(h[i + N], h[i + N + 1], fx), fz); }
  /** 1. The lie of the ground. outer(x, z): the land beyond the valley. */
  raise(outer) {
    const { h, bio } = this, w = [0, 0, 0, 0], warm = SPRINGS, C = CASCADE;
    for (let iz = 0; iz < N; iz++) for (let ix = 0; ix < N; ix++) {
      const i = iz * N + ix, x = -EDGE + ix * CELL, z = -EDGE + iz * CELL, sea = this.sea[i] = coast(x, z), e = S.edgeOf(x, z), k0 = smooth(316, 402, e + 16 * noise2(x * 0.013, z * 0.013)); countries(x, z, w); let y = 0;
      if (k0 < 1) {
        if (w[0] > 0.01) y += w[0] * (12.5 + 11 * fbm(x * 0.0085, z * 0.0085, 4) + 1.6 * noise2(x * 0.05, z * 0.05));
        if (w[1] > 0.01) { // mesas and benches in the north, long golden swells in the south
          const m = fbm(x * 0.0092 + 7, z * 0.0092, 4) * 0.5 + 0.5, t = smooth(0.42, 0.78, m) * 4.2, st = Math.floor(t), f = smooth(0.18, 0.62, t - st), plain = smooth(62, 128, z + 14 * noise2(x * 0.02, 7));
          y += w[1] * lerp(14 + (st + f) * 11 + 2.4 * noise2(x * 0.045, z * 0.045), 19 + 7 * fbm(x * 0.008 + 4, z * 0.008, 3) + 0.7 * noise2(x * 0.05, z * 0.05), plain);
        }
        if (w[2] > 0.01) y += w[2] * (7.6 + 6.5 * fbm(x * 0.01 + 3, z * 0.01, 4) + 1.1 * noise2(x * 0.06, z * 0.06) + 9 * smooth(-40, -130, z));
        if (w[3] > 0.01) y += w[3] * (32 + 62 * Math.pow(ridge(x * 0.0068 + 2, z * 0.0068, 5), 2.2) + 46 * smooth(-215, -400, z) - 14);
        const e = Math.hypot(ELDER.x - x, ELDER.z - z); y += 15 * Math.exp(-(e * e) / 1500);
      }
      if (k0 > 0) y = lerp(y, outer(x, z), k0);
      // cliffs, coves with beaches, and stacks standing in the surf
      if (sea > -60) {
        const far = smooth(400, 520, e), cove = Math.max(Math.exp(-((x - COVE.x) ** 2 + (z - COVE.z) ** 2) / 700), far * smooth(0.02, 0.3, noise2(x * 0.0052 + 2, z * 0.0052 + 8))), n1 = noise2(x * 0.09, z * 0.09), stack = smooth(0.42, 0.56, noise2(x * 0.034 + 9, z * 0.034 + 4) + 0.12 * n1) * smooth(8, 20, sea) * smooth(120, 60, sea);
        const floor = SEA - 1.6 - 8 * smooth(4, 60, sea) - 22 * smooth(60, 420, sea) + stack * (13 + 6 * n1), land = lerp(y + 3.5 * smooth(-40, -8, sea) + 1.6 * n1, SEA + 1.4, cove * smooth(-40, -6, sea));
        y = lerp(land, floor, smooth(lerp(-3, -20, cove), lerp(5.5, 12, cove), sea));
      }
        // the hot springs sit in a hollow that steps down from a basalt wall
        { const dx = x - warm.x, dz = z - warm.z, d = Math.hypot(dx, dz) + 7 * noise2(x * 0.04, z * 0.04), k = smooth(warm.r + 22, warm.r - 6, d); if (k > 0) { const s1 = (dx * 0.55 + dz * 0.83) / warm.r, wall = smooth(0.62, 0.95, -s1) * 15; y = lerp(y, warm.y + 3.6 - 4.2 * clamp(s1 * 1.35, -1, 1) + wall + 0.8 * noise2(x * 0.09, z * 0.09), k); const q = smooth(warm.r + 12, warm.r - 12, d) * 0.94; for (let b = 0; b < 4; b++) w[b] = lerp(w[b], b === 1 ? 1 : 0, q); } }
        // two terraces of rock for the jungle falls to come down
        { const dx = x - C.x, dz = z - C.z, l = -dx * C.uz + dz * C.ux, s0 = dx * C.ux + dz * C.uz, s1 = s0 - l * l / 120 + 2.4 * noise2(x * 0.09, z * 0.09) * smooth(4, 12, Math.abs(l)), k = smooth(76, 40, Math.abs(l)) * smooth(52, 24, s0) * smooth(-60, -30, s0); if (k > 0) y = lerp(y, C.y[0] + 0.7 + Math.max(0, -s1 - 3) * 0.55 - smooth(-0.6, 1.4, s1) * 19.6 - smooth(15.6, 18, s1) * 17.2 + 1.2 * noise2(x * 0.12, z * 0.12), k); }
      bio.set(w, i * 4); h[i] = y;
    }
  }
  each(px, pz, r, fn) {
      const x0 = Math.max(0, Math.floor((px - r + EDGE) / CELL)), x1 = Math.min(N - 1, Math.ceil((px + r + EDGE) / CELL)), z0 = Math.max(0, Math.floor((pz - r + EDGE) / CELL)), z1 = Math.min(N - 1, Math.ceil((pz + r + EDGE) / CELL));
      for (let iz = z0; iz <= z1; iz++) for (let ix = x0; ix <= x1; ix++) { const dx = -EDGE + ix * CELL - px, dz = -EDGE + iz * CELL - pz; fn(iz * N + ix, Math.hypot(dx, dz), dx, dz); }
  }
  flatten(c, r, y, soft) { const h = this.h; this.each(c.x, c.z, r + soft, (i, d) => { h[i] = lerp(y + (h[i] - y) * 0.12, h[i], smooth(r, r + soft, d)); }); }
  /** 2. Greens and lookouts of the valley. */
  greens() { const flatten = this.flatten.bind(this);
    flatten(VILLAGE, VILLAGE.r, VILLAGE.y, 34); flatten(ELDER, 9, this.sampleRaw(ELDER.x, ELDER.z), 12); flatten(OVERLOOK, 9, this.sampleRaw(OVERLOOK.x, OVERLOOK.z), 14); flatten(OBSERVATORY, 14, 47, 24); flatten(COVE, 8, SEA + 1.1, 7);
  }
  /** Trails: pts are close-set points. Each lies on ground levelled along its length. */
  tread(name, pts) { const { h, path } = this, each = this.each.bind(this); this.trails[name] = pts;
    const ys = pts.map(p => this.sampleRaw(p[0], p[1]));
    for (let k = 0; k < 6; k++) for (let i = 1; i < ys.length - 1; i++) ys[i] = (ys[i - 1] + ys[i] + ys[i + 1]) / 3;
    for (let k = 0; k < 14; k++) for (let i = 1; i < ys.length - 1; i++) ys[i] = (ys[i - 1] + ys[i] * 2 + ys[i + 1]) / 4;
    const best = new Map();
    pts.forEach((p, k) => each(p[0], p[1], 9, (i, d) => { path[i] = Math.min(path[i], d); const b = best.get(i); if (!b || d < b[0]) best.set(i, [d, ys[k]]); }));
    for (const [i, [d, y]] of best) h[i] = lerp(y - 0.12 * smooth(2.2, 0.6, d), h[i], smooth(1.6, 9, d));
  }
  green() { const { path } = this, each = this.each.bind(this);
    each(VILLAGE.x, VILLAGE.z, 16, (i, d) => { path[i] = Math.min(path[i], Math.max(0, d - 9.5)); });
  }
  /** A stream: pts of [x, z, level, half width]. A forded one is thin and lies under the trails that cross it. */
  course(pts, bank, bedD, ford) { const { h, riv, water, bio, flow, path } = this, n = N * N, each = this.each.bind(this), rd = this.rd ||= new Float32Array(n), rl = this.rl ||= new Float32Array(n), rw = this.rw ||= new Float32Array(n), R = bank + 16, seen = []; rd.fill(1e9);
    pts.forEach((p, k) => {
      const q = pts[Math.min(k + 1, pts.length - 1)], o = pts[Math.max(k - 1, 0)], l = Math.hypot(q[0] - o[0], q[1] - o[1]) || 1, drop = clamp((o[2] - q[2]) / l, 0, 0.16);
      each(p[0], p[1], R, (i, d) => { if (d < rd[i]) { if (rd[i] > 1e8) seen.push(i); rd[i] = d; rl[i] = p[2]; rw[i] = p[3]; if (d < p[3] * 1.3 && d < riv[i]) { const s = (1.1 + drop * 16) * smooth(p[3] * 1.25, 0, d); flow[i * 2] = (q[0] - o[0]) / l * s; flow[i * 2 + 1] = (q[1] - o[1]) / l * s; } } });
    });
    for (const i of seen) {
      const x = -EDGE + (i % N) * CELL, z = -EDGE + ((i / N) | 0) * CELL, wob = 1 + 0.28 * noise2(x * 0.06, z * 0.06), d = rd[i] / wob, W = rw[i], B = bank > 20 ? lerp(bank, 17, bio[i * 4 + 1]) : bank;
      const t = d / W, bed = rl[i] - bedD + bedD * clamp(t) ** 2.4; if (ford && riv[i] < 14 && water[i] > -50) continue;
      if (d < W) h[i] = ford && path[i] < 2.4 ? rl[i] - 0.13 : Math.min(ford ? 1e9 : h[i], bed); else if (S.edgeOf(x, z) < 330) { const k = smooth(W, W + B, d); h[i] = lerp(rl[i] + 0.35 + (d - W) * 0.05, Math.max(h[i], rl[i] + 0.5), k * (ford ? 1 : k)); } else { const k = smooth(W, W + B, d), up = smooth(1, 0.55, k) * smooth(-6, -26, this.sea[i]); if (k >= 1) continue; h[i] = lerp(lerp(Math.min(h[i], rl[i] + 0.35 + (d - W) * 0.05), rl[i] + 0.35 + (d - W) * 0.05, up), Math.max(h[i], lerp(h[i], rl[i] + 0.5, up)), k * (ford ? 1 : k)); }
      riv[i] = Math.min(riv[i], rd[i]); if (d < W + (ford ? 2.4 : 5)) water[i] = rl[i];
    }
  }
  /** Levels for a stream that only ever runs down: raw is [x, z] points, end the level it ends at. */
  falling(p, w0, w1, end, soft = 10, last = 0.86) { let y = 1e9; const ys = p.map(q => (y = Math.min(y, this.sampleRaw(q[0], q[1]) - 0.45))); for (let k = 0; k < soft; k++) for (let i = 1; i < ys.length - 1; i++) ys[i] = (ys[i - 1] + ys[i] + ys[i + 1]) / 3; return p.map((q, i) => { const t = i / (p.length - 1); return [q[0], q[1], Math.max(end, lerp(ys[i], end, smooth(last, 1, t))), lerp(w0, w1, t)]; }); }
  /** 3. The waters of the valley. */
  valley() { const { h, water, riv, flow } = this, each = this.each.bind(this), course = this.course.bind(this), C = CASCADE;
    this.river = spline(RIVER, 1.6); course(this.river, 30, 1.9); this.brook = this.falling(spline(BROOK, 1.6), 2.1, 3.4, 6.1); course(this.brook, 9, 0.62, true);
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
  }
  /** A lake in a bowl: x, z, radius, level. */
  lake(L) { const { h, water, riv, flow } = this, s = L.x * 0.37 + L.z * 0.11, dp = L.deep || 7; this.each(L.x, L.z, L.r * 1.9, (i, d, dx, dz) => {
    const a = Math.atan2(dz, dx), x = L.x + dx, z = L.z + dz, R = L.r * (1 + 0.17 * Math.sin(a * 2 + s) + 0.12 * Math.sin(a * 3 + s * 2) + 0.06 * Math.sin(a * 7 + s)) + 7 * noise2(x * 0.03, z * 0.03), t = d / R; if (t > 1.75) return;
    if (t < 1) h[i] = Math.min(h[i], L.y - dp * (1 - t * t) ** 0.8 - 0.05 + 0.4 * noise2(x * 0.08, z * 0.08) * (1 - t)); else if (riv[i] > 20) h[i] = lerp(L.y + 0.25 + (d - R) * 0.05, Math.max(h[i], L.y + 0.6), smooth(1.02, 1.6, t) ** 1.3);
    if (t < 1.12) { water[i] = L.y; riv[i] = Math.min(riv[i], Math.max(0, (t - 0.8) * L.r)); flow[i * 2] *= 0.3; flow[i * 2 + 1] *= 0.3; }
  }); }
  /** 4. The sea and the standing water of the marshes; then every water reaches a little under its banks. */
  flood(marsh) { const { h, water, riv, sea, bio } = this, n = N * N, SEAS = SEA;
    for (let i = 0; i < n; i++) { if (sea[i] > -26 && h[i] < SEAS + 1.2 && water[i] < -50) { water[i] = SEAS; riv[i] = Math.min(riv[i], 30); } else if (water[i] < -50 && bio[i * 4 + 2] > 0.55) { const x = -EDGE + (i % N) * CELL, z = -EDGE + ((i / N) | 0) * CELL; const e = S.edgeOf(x, z) + 34 * noise2(x * 0.016, z * 0.016 + 4) + 12 * noise2(x * 0.06, z * 0.06); if (this.path[i] < 7 && e > 400) h[i] = Math.max(h[i], marsh + 0.45 - 0.9 * smooth(2.4, 7, this.path[i])); if (e < 480 && e > 398) h[i] = Math.max(h[i], marsh + 0.5 - 3 * smooth(440, 480, e)); if (e > 430 && sea[i] < -70 && h[i] < marsh && (riv[i] > 30 || h[i] < marsh - 0.5)) { water[i] = marsh; riv[i] = Math.min(riv[i], 12); } } }
    // spread the water level a little way under the banks so the surface always meets the shore
    for (let k = 0; k < 2; k++) { const c = water.slice(); for (let i = N; i < n - N; i++) if (c[i] < -50) { const m = Math.max(c[i - 1], c[i + 1], c[i - N], c[i + N]); if (m > -50 && h[i] < m + 2.5 && h[i] > m - 1.2) water[i] = m; } }
  }
}
/** The questions the planting asks, answered as the game will. */
Object.assign(Ground.prototype, {
  idx(x, z) { return clamp(Math.round((z + EDGE) / CELL), 0, N - 1) * N + clamp(Math.round((x + EDGE) / CELL), 0, N - 1); }, height(x, z) { return this.sampleRaw(x, z); }, waterLevel(x, z) { const w = this.water[this.idx(x, z)]; return w < -50 ? -99 : w; }, depth(x, z) { const w = this.waterLevel(x, z); return w < -50 ? -1 : w - this.sampleRaw(x, z); },
  slope(x, z) { const e = 1.2, a = this.sampleRaw(x - e, z) - this.sampleRaw(x + e, z), b = this.sampleRaw(x, z - e) - this.sampleRaw(x, z + e); return 2 * e / Math.hypot(a, 2 * e, b); }, pathDist(x, z) { return this.path[this.idx(x, z)]; }, biome(x, z) { const i = this.idx(x, z) * 4, b = this.bio; return [b[i], b[i + 1], b[i + 2], b[i + 3]]; }, biomeId(x, z) { if (Math.hypot(x - SPRINGS.x, z - SPRINGS.z) < SPRINGS.r + 14) return 3; const b = this.biome(x, z); return b.indexOf(Math.max(...b)); },
});
