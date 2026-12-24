// What grows and lies on the land: every tree, bush and boulder is given its place here, ahead of time.
import './three.mjs';
const { rng, TAU, clamp, lerp, smooth, noise2, fbm } = await import('../../src/core/util.js');
const { VALLEY, EDGE, N, CELL, VILLAGE, ELDER, OVERLOOK, OBSERVATORY, LAKE, CASCADE, SPRINGS, COVE, SITES, coast, edgeOf } = await import('../../src/world/shape.js'), { BOARDWALK, segDist } = await import('../../src/world/places.js'), { KINDS, ROCK, COLUMN, SINKS } = await import('../../src/world/kinds.js');
const ID = k => KINDS.map((s, i) => [s, i]).filter(([s]) => s[0] === k).map(([, i]) => i);

/** T: the finished ground. Returns [x, z, code, size, hue, turn] for each thing. */
export function plant(T) {
  const r = rng(4242), list = [], n = { rock: 0, tree: 0 }, ok = (x, z, pad = 2.6, slope = 0.82) => T.pathDist(x, z) > pad && T.waterLevel(x, z) < T.height(x, z) - 0.25 && T.slope(x, z) > slope && Math.hypot(x - VILLAGE.x, z - VILLAGE.z) > 47 && Math.hypot(x - ELDER.x, z - ELDER.z) > 17 && Math.hypot(x - OVERLOOK.x, z - OVERLOOK.z) > 8 && Math.hypot(x - OBSERVATORY.x, z - OBSERVATORY.z) > 15;
  const tree = (kind, x, z, s, hue) => { list.push([x, z, r.pick(ID(kind)), s, clamp(hue), r()]); n.tree++; };
  const rock = (x, z, s, sink = 0.28) => { let k = 0; SINKS.forEach((v, i) => { if (Math.abs(v - sink) < Math.abs(SINKS[k] - sink)) k = i; }); list.push([x, z, ROCK + k * 6 + r.int(0, 5), s, r(), r()]); n.rock++; };
  const col = (x, z, rad, h) => { list.push([x, z, COLUMN + r.int(0, 2), Math.max(0.26, h), r(), 0.5 + r.range(-0.12, 0.12) / TAU]); };
  valley(T, r, n, ok, tree, rock, col); beyond(T, r, n, ok, tree, rock); return list;
}

function valley(T, r, n, ok, tree, rock, col) {
  const step = 5.4, near = (x, z, p, d) => Math.hypot(x - p.x, z - p.z) < d;
  for (let gz = -VALLEY + 14; gz < VALLEY - 14; gz += step) for (let gx = -VALLEY + 14; gx < VALLEY - 14; gx += step) {
    const x = gx + r.range(-0.46, 0.46) * step, z = gz + r.range(-0.46, 0.46) * step, b = T.biome(x, z), q = r(), clump = noise2(x * 0.021, z * 0.021) * 0.5 + 0.5;
    if (!ok(x, z)) continue; const hue = noise2(x * 0.013 + 3, z * 0.013) * 0.55 + 0.52 + r.range(-0.16, 0.16), west = smooth(-20, -120, x + noise2(z * 0.03, 2) * 30), sea = coast(x, z), dell = T.riv[T.idx(x, z)];
    if (b[0] > r()) { const d = 0.16 + 0.34 * smooth(0.3, 0.75, clump); if (dell < 9 && z > 100) { if (q < 0.3) tree('bush', x, z, r.range(0.5, 1), 0.1 + r() * 0.3); } else if (q < d) { if (r() < 0.15 + west * 0.5) tree('aspen', x, z, r.range(0.8, 1.15), 0.12 + r() * 0.42); else if (r() < 0.1) tree('pine', x, z, r.range(0.6, 0.95), 0.4 + r() * 0.5); else tree('oak', x, z, r.range(0.72, 1.18), hue); } else if (q < d + 0.09) tree('bush', x, z, r.range(0.6, 1.25), hue * 0.8); }
    else if (b[1] > r()) {
      if (near(x, z, SPRINGS, SPRINGS.r + 24)) { if (q < 0.05) tree('pine', x, z, r.range(0.4, 0.8), 0.2 + r() * 0.4); else if (q > 0.8) tree('sage', x, z, r.range(0.6, 1.1), 0.6 + r() * 0.4); }
      else if (sea > -58) { if (q < 0.17 * smooth(-60, -30, sea) && !near(x, z, COVE, 26)) tree('wind', x, z, r.range(0.75, 1.2), 0.2 + r() * 0.6); else if (q > 0.76) tree('bush', x, z, r.range(0.5, 1.3), r() * 0.35); }
      else if (z > 66 + 20 * clump) { if (q < 0.03 + 0.09 * smooth(0.4, 0.75, clump)) tree('acacia', x, z, r.range(0.75, 1.25), 0.2 + r() * 0.6); else if (q > 0.93) tree('bush', x, z, r.range(0.6, 1.5), r() * 0.3); else if (q > 0.90) tree('sage', x, z, r.range(0.7, 1.2), 0.5 + r() * 0.5); }
      else if (q < 0.02 + 0.07 * smooth(0.5, 0.8, clump)) tree('pine', x, z, r.range(0.5, 1), 0.25 + r() * 0.6); else if (q > 0.92) tree('cactus', x, z, r.range(0.7, 1.5), r()); else if (q > 0.80) tree('sage', x, z, r.range(0.6, 1.4), r()); }
    else if (b[2] > r()) {
      const fall = Math.hypot(x - CASCADE.x - 20, z - CASCADE.z - 20), deep = smooth(10, -60, z + 30 * noise2(x * 0.02, 5)); if (z > -120 || fall < 90) { if (q < 0.17 + 0.2 * smooth(0.35, 0.7, clump)) tree(r() < 0.12 + deep * 0.8 ? 'jungle' : 'cypress', x, z, r.range(0.72, 1.12), r() * 0.75); else if (q < 0.52) tree('treefern', x, z, r.range(0.7, 1.25), r()); else if (q > 0.8) tree('brom', x, z, r.range(0.7, 1.2), r()); else if (q > 0.7) tree('bush', x, z, r.range(0.6, 1.4), r() * 0.3); }
      else if (q < 0.3) tree(r() < 0.4 ? 'pine' : 'jungle', x, z, r.range(0.6, 1), r() * 0.5); else if (q > 0.85) tree('treefern', x, z, r.range(0.6, 1), r()); }
    else if (b[3] > 0.4) { if (z > -330 && q < 0.05 + 0.24 * smooth(0.45, 0.75, clump)) tree('pine', x, z, r.range(0.55, 1.05), 0.1 + r() * 0.35); else if (q > 0.95) tree('sapling', x, z, r.range(0.5, 1), 0.2); else if (q > 0.91) tree('sage', x, z, r.range(0.6, 1.1), 0.7 + r() * 0.3); }
  }
  // the mere: cypresses standing in the water, cattails wherever it is shallow
  for (let gz = LAKE.z - 128; gz < LAKE.z + 100; gz += 3.4) for (let gx = LAKE.x - 100; gx < LAKE.x + 118; gx += 3.4) {
    const x = gx + r.range(-1.5, 1.5), z = gz + r.range(-1.5, 1.5), d = T.depth(x, z), bw = segDist(x, z, BOARDWALK), q = r(); if (T.waterLevel(x, z) < 3 || T.waterLevel(x, z) > 6 || T.pathDist(x, z) < 3 || bw < 2.2 || T.riv[T.idx(x, z)] < 9 && x > -215) continue; const dock = Math.abs(x + 250) < 22 && z > 74;
    if (d > 0.2 && d < 1.5 && !dock && bw > 3.6 && q < (bw < 9 ? 0.16 : 0.085)) tree('cypress', x, z, r.range(0.8, 1.2), r()); else if (d > -0.15 && d < 0.75 && q > (dock ? 0.93 : 0.66)) tree('reeds', x, z, r.range(0.65, 1.15), r() * 0.8);
  }
  for (let i = 0; i < 420; i++) { const x = r.range(-VALLEY + 20, VALLEY - 150), z = r.range(-40, 330), d = T.depth(x, z), b = T.biomeId(x, z); if ((b === 0 || b === 2) && d > -0.12 && d < 0.3 && T.pathDist(x, z) > 3) tree('reeds', x, z, r.range(0.5, 0.9), r() * 0.7); }
  // giants along the brook
  { let sd = 1; const P = T.brook; for (let i = 8; i < P.length - 6; i += 9) { const p = P[i], n = P[i + 1], l = Math.hypot(n[0] - p[0], n[1] - p[1]) || 1, o = p[3] + r.range(2.6, 4.4), x = p[0] - (n[1] - p[1]) / l * o * sd, z = p[1] + (n[0] - p[0]) / l * o * sd; sd = -sd; if (T.pathDist(x, z) > 4.2 && Math.hypot(x - VILLAGE.x, z - VILLAGE.z) > 47) tree('titan', x, z, r.range(0.8, 1.08), r()); } }
  // framing trees beside the forest trail, close enough to arch over it
  for (const k of ['north', 'south', 'west']) { const P = T.trails[k]; for (let i = 14; i < P.length - 10; i += 9) { const p = P[i], n = P[i + 1], l = Math.hypot(n[0] - p[0], n[1] - p[1]) || 1, sd = r.sign(), o = r.range(3.6, 5.2), x = p[0] - (n[1] - p[1]) / l * o * sd, z = p[1] + (n[0] - p[0]) / l * o * sd; if (T.biome(x, z)[0] > 0.75 && ok(x, z, 2.7)) tree('oak', x, z, r.range(1, 1.25), noise2(x * 0.013 + 3, z * 0.013) * 0.5 + 0.55); } }
  tree('elder', ELDER.x, ELDER.z, 1.15, 0);
  // boulders
  for (let i = 0; i < 2600 && n.rock < 620; i++) {
    const x = r.range(-VALLEY + 20, VALLEY - 20), z = r.range(-VALLEY + 20, VALLEY - 20), b = T.biomeId(x, z), pd = T.pathDist(x, z), n = T.slope(x, z); if (pd < 2.2 || Math.hypot(x - VILLAGE.x, z - VILLAGE.z) < 46 || Math.hypot(x - ELDER.x, z - ELDER.z) < 7 || Math.hypot(x - OBSERVATORY.x, z - OBSERVATORY.z) < 14) continue;
    const wet = T.depth(x, z), rv = T.riv[T.idx(x, z)], cl = noise2(x * 0.03 + 8, z * 0.03), sea = coast(x, z); if (Math.hypot(x - SPRINGS.x, z - SPRINGS.z) < SPRINGS.r - 6 || Math.hypot(x - COVE.x, z - COVE.z) < 14 && wet < -0.2 || segDist(x, z, BOARDWALK) < 3) continue; if (sea > 4) { if (wet < 7 && r() < 0.6) rock(x, z, r.range(1.6, 5), 0.42); continue; } if (sea > -16) { rock(x, z, r.range(1.2, 4), 0.5); continue; }
    if (wet > 1.6) continue; if (b === 0 && cl < 0.1 && rv > 14) continue; const big = r() * r();
    rock(x, z, wet > -0.4 || rv < 13 ? r.range(0.35, 1.1) : b === 1 ? lerp(0.7, z > 90 ? 3.8 : 6.5, big) : b === 3 ? lerp(0.6, 4.5, big) : lerp(0.5, 2.6, big));
  }
  for (const [x, z, s] of [[OVERLOOK.x + 9, OVERLOOK.z - 6, 4.4], [OVERLOOK.x - 10, OVERLOOK.z - 9, 5.4], [ELDER.x + 13, ELDER.z + 9, 2.1], [ELDER.x - 11, ELDER.z + 6, 1.6], [LAKE.x + 22, LAKE.z - 18, 3.4], [LAKE.x + 28, LAKE.z - 14, 2.1], [-27, 62, 2.1], [15, 66, 1.6], [48, 214, 2], [8, 262, 2.4], [-60, 288, 1.7]]) rock(x, z, s);
  // faceted boulders shouldering the brook, and mossy ones round the mere and the plunge pool
  for (let i = 5; i < T.brook.length - 3; i += 2) { const p = T.brook[i], n = T.brook[i + 1], l = Math.hypot(n[0] - p[0], n[1] - p[1]) || 1, sd = r.sign(), o = p[3] * r.range(0.75, 1.5), x = p[0] - (n[1] - p[1]) / l * o * sd, z = p[1] + (n[0] - p[0]) / l * o * sd, u = r(); if (T.pathDist(x, z) > 2.4) rock(x, z, u < 0.22 ? r.range(1.3, 2.3) : r.range(0.35, 0.95), 0.34); }
  for (let i = 0; i < 700 && n.rock < 860; i++) { const a = r() * TAU, R = LAKE.r * r.range(0.2, 1.3), x = LAKE.x + Math.cos(a) * R, z = LAKE.z + Math.sin(a) * R, d = T.depth(x, z), bw = segDist(x, z, BOARDWALK); if (d > -0.7 && d < 0.7 && T.pathDist(x, z) > 3 && bw > 3.2 && r() < (bw < 12 ? 0.7 : 0.25)) rock(x, z, r.range(0.7, 2.4), 0.36); }
  for (let i = 0, k = 0; i < 1500 && k < 130; i++) { const x = r.range(120, VALLEY - 20), z = r.range(-220, 120), n = T.slope(x, z); if (T.biomeId(x, z) !== 1 || n < 0.42 || n > 0.82 || T.pathDist(x, z) < 4 || T.depth(x, z) > -0.5) continue; k++; rock(x, z, r.range(1.4, 4.2), 0.5); }
  for (let i = 0; i < 90; i++) { const a = r() * TAU, R = r.range(9, 26), x = CASCADE.x + 22 + Math.cos(a) * R, z = CASCADE.z + 24 + Math.sin(a) * R, d = T.depth(x, z); if (d > -1.2 && d < 0.8 && T.pathDist(x, z) > 2.6) rock(x, z, r.range(0.8, 3), 0.36); }
  // basalt: an organ-pipe wall behind the springs, low steps in front
  const pool = (x, z) => SPRINGS.pools.some(p => Math.hypot(x - SPRINGS.x - p[0], z - SPRINGS.z - p[1]) < p[2] + 1.6), G = 1.82; for (let j = -36; j <= 36; j++) for (let i = -36; i <= 36; i++) {
    const x = SPRINGS.x + (i + (j & 1) * 0.5) * G, z = SPRINGS.z + j * G * 0.866, dx = x - SPRINGS.x, dz = z - SPRINGS.z, d = Math.hypot(dx, dz), s1 = (dx * 0.55 + dz * 0.83) / SPRINGS.r, nz = noise2(x * 0.11, z * 0.11), nq = noise2(x * 0.05 + 7, z * 0.05); if (d > SPRINGS.r + 9 || T.pathDist(x, z) < 2.4 || pool(x, z)) continue;
    if (s1 < -0.6 + 0.05 * nz && s1 > -0.98 + 0.1 * nq) col(x, z, 1.04, lerp(1.6, 6.5, smooth(-0.6, -0.82, s1)) * (0.75 + 0.5 * nq) + nz * 3 + Math.round(noise2(x * 0.2, z * 0.2 + 3) * 2) * 0.7 + r.range(-0.4, 0.4)); else if (d > SPRINGS.r - 14 && s1 > -0.3 && nq > 0.1 && Math.abs(d - SPRINGS.r + 6 + nz * 5) < 2.4) col(x, z, 1.04, 1.1 + nz * 0.9 + r.range(-0.3, 0.3)); }
}

function beyond(T, r, n, ok, tree, rock) {
  const { lakes } = T.info, free = (x, z, d) => { for (const s of SITES) if (Math.hypot(x - s.x, z - s.z) < (s.r || 0) + d) return false; return true; }, by = (L, x, z) => Math.hypot(x - L.x, z - L.z) - L.r;
  const step = 6; for (let gz = -EDGE + 12; gz < EDGE - 12; gz += step) for (let gx = -EDGE + 12; gx < EDGE - 12; gx += step) {
    const x = gx + r.range(-0.46, 0.46) * step, z = gz + r.range(-0.46, 0.46) * step; if (edgeOf(x, z) < VALLEY - 14) continue; const sea = coast(x, z); if (sea > 6) continue;
    const b = T.biome(x, z), q = r(), clump = noise2(x * 0.021, z * 0.021) * 0.5 + 0.5, wide = noise2(x * 0.0052 + 60, z * 0.0052) * 0.5 + 0.5, y = T.height(x, z), d = T.depth(x, z), sl = T.slope(x, z), pd = T.pathDist(x, z), hue = noise2(x * 0.013 + 3, z * 0.013) * 0.5 + 0.48 + r.range(-0.16, 0.16);
    if (d > -0.25) { // things that stand in water
      if (pd < 3 || sea > -40) continue; if (b[2] > 0.5) { if (d > 0.1 && d < 1.5 && q < 0.15 + 0.1 * clump) tree('cypress', x, z, r.range(0.75, 1.2), r()); else if (d < 0.8 && q > 0.72) tree('reeds', x, z, r.range(0.65, 1.15), r() * 0.8); } else if (b[3] < 0.5 && d < 0.6 && q > 0.45) tree('reeds', x, z, r.range(0.5, 1), r() * 0.7); continue;
    }
    if (pd < 2.6 || !free(x, z, 2)) continue; const steep = sl < 0.82;
    if (b[0] > r()) { // woods with open downs between, giants in a few old groves, pines on the heights
      if (steep) { if (q < 0.10 && sl > 0.66) tree('pine', x, z, r.range(0.5, 0.8), 0.4 + r() * 0.4); continue; }
      const wood = smooth(0.34, 0.6, wide * 0.72 + clump * 0.28), grove = smooth(0.62, 0.72, noise2(x * 0.0046 + 5, z * 0.0046 + 90) * 0.5 + 0.5), D = 0.03 + 0.42 * wood; if (q < D) { const v = r(); if (grove > 0.5 && v < 0.34) tree('titan', x, z, r.range(0.75, 1.1), r()); else if (noise2(x * 0.009 + 30, z * 0.009) > 0.22 && v < 0.75) tree('aspen', x, z, r.range(0.8, 1.2), 0.15 + r() * 0.5); else if (v < smooth(38, 80, y) * 0.8) tree('pine', x, z, r.range(0.7, 1.05), 0.3 + r() * 0.5); else tree('oak', x, z, r.range(0.72, 1.22), hue); } else if (q < D + 0.09) tree('bush', x, z, r.range(0.6, 1.3), hue * 0.8); else if (q > 0.985) tree('sapling', x, z, r.range(0.6, 1), 0.4 + r() * 0.4);
    } else if (b[1] > r()) { // tablelands: pines on the rims, cactus and sage below; thorn trees toward the sea; palms and ferns round the oasis
      const o = by(lakes.oasis, x, z); if (o < 46 && !steep) { if (q < 0.34) tree(r() < 0.45 ? 'treefern' : r() < 0.5 ? 'jungle' : 'acacia', x, z, r.range(0.6, 1), r()); else if (q > 0.75) tree('bush', x, z, r.range(0.6, 1.2), r() * 0.3); continue; }
      if (steep) { if (q > 0.955 && sl > 0.6) tree('sage', x, z, r.range(0.5, 1), r()); continue; }
      if (sea > -58) { if (q < 0.17 * smooth(-60, -30, sea) && sea < -7) tree('wind', x, z, r.range(0.75, 1.2), 0.2 + r() * 0.6); else if (q > 0.78 && sea < -5) tree('bush', x, z, r.range(0.5, 1.3), r() * 0.35); } else if (y < 34) { if (q < 0.025 + 0.10 * smooth(0.4, 0.75, clump)) tree('acacia', x, z, r.range(0.75, 1.3), 0.2 + r() * 0.6); else if (q > 0.94) tree('bush', x, z, r.range(0.6, 1.5), r() * 0.3); else if (q > 0.89) tree('sage', x, z, r.range(0.7, 1.2), 0.5 + r() * 0.5); }
      else if (q < 0.02 + 0.13 * smooth(0.5, 0.8, clump) * smooth(0.35, 0.6, wide)) tree('pine', x, z, r.range(0.5, 1.05), 0.25 + r() * 0.6); else if (q > 0.945) tree('cactus', x, z, r.range(0.7, 1.6), r()); else if (q > 0.85) tree('sage', x, z, r.range(0.6, 1.4), r()); else if (q > 0.846) tree('snag', x, z, r.range(0.4, 0.7), 0);
    } else if (b[2] > r()) { // jungle, thick round the feet of the towers and thin on their heads
      if (steep) { if (sl > 0.55 && q < 0.12) tree(r() < 0.5 ? 'treefern' : 'bush', x, z, r.range(0.6, 1.1), r()); continue; }
      const D = 0.12 + 0.24 * smooth(0.3, 0.65, wide * 0.6 + clump * 0.4), hi = smooth(24, 50, y); if (q < D) tree(r() < 0.18 + hi * 0.3 ? 'cypress' : 'jungle', x, z, r.range(0.66, 1.15) * (1 - hi * 0.2), r() * 0.75); else if (q < D + 0.17) tree('treefern', x, z, r.range(0.7, 1.25), r()); else if (q > 0.86) tree('brom', x, z, r.range(0.7, 1.2), r()); else if (q > 0.78) tree('bush', x, z, r.range(0.6, 1.4), r() * 0.3);
    } else if (b[3] > 0.4) { const line = 1 - smooth(96, 150, y + 26 * noise2(x * 0.01, z * 0.01)); if (sl < 0.72) continue; if (q < (0.03 + 0.34 * smooth(0.38, 0.68, clump * 0.5 + wide * 0.5)) * line) tree('pine', x, z, r.range(0.55, 1.12), 0.1 + r() * 0.35); else if (q > 0.972 && line > 0.1) tree('sapling', x, z, r.range(0.5, 1), 0.2); else if (q > 0.94 && line > 0.2) tree('sage', x, z, r.range(0.6, 1.1), 0.7 + r() * 0.3); else if (q > 0.937 && y < 170) tree('snag', x, z, r.range(0.4, 0.8), 0); }
  }
  // boulders: under cliffs, along water, in the surf, and strewn over the high ground
  const rs = 13; for (let gz = -EDGE + 12; gz < EDGE - 12; gz += rs) for (let gx = -EDGE + 12; gx < EDGE - 12; gx += rs) {
    const x = gx + r() * rs, z = gz + r() * rs, q = r(); if (edgeOf(x, z) < VALLEY - 14) continue; const sea = coast(x, z), pd = T.pathDist(x, z); if (pd < 2.6 || !free(x, z, 1)) continue; const d = T.depth(x, z), b = T.biomeId(x, z), rv = T.riv[T.idx(x, z)], cl = noise2(x * 0.03 + 8, z * 0.03) * 0.5 + 0.5, sl = T.slope(x, z), big = r() * r();
    if (sea > 4) { if (sea < 60 && d < 7 && q < 0.16) rock(x, z, r.range(1.6, 5), 0.42); continue; } if (sea > -16) { if (q < 0.32) rock(x, z, r.range(0.9, 4), 0.5); continue; } if (d > 1.6) continue;
    if (d > -0.5 || rv < 13) { if (q < 0.34) rock(x, z, r.range(0.35, d > 0 ? 1.7 : 1.2), 0.36); continue; }
    const p = [0.03 * smooth(0.5, 0.8, cl), 0.07 + 0.14 * cl, 0.05 + 0.10 * cl, 0.05 + 0.12 * cl][b] * (sl < 0.8 && sl > 0.45 ? 1.8 : sl <= 0.45 ? 0.3 : 1); if (q < p) rock(x, z, b === 1 ? lerp(0.7, 6.5, big) : b === 3 ? lerp(0.7, 5.5, big) : lerp(0.5, 3, big), sl < 0.8 ? 0.5 : 0.28);
  }
}
