// Lakes, rivers, trails and building ground beyond the valley. Rough waypoints are given here; the way between them is found over the ground.
const { clamp, lerp, smooth, noise2, spline } = await import('../../src/core/util.js'); const S = await import('../../src/world/shape.js'), { EDGE, N, CELL, PATHS, SITES, SEA, TARN, CASCADE, edgeOf, coast } = S;

export const LAKES = {
  glass: { x: -40, z: 770, r: 118, deep: 9 }, mirror: { x: -330, z: -1010, r: 88, deep: 10 }, hollow: { x: 420, z: -830, r: 70, deep: 8 }, court: { x: -900, z: 330, r: 112, deep: 2.6 }, green: { x: -700, z: -60, r: 78, deep: 3 }, veil: { x: -1120, z: -260, r: 92, deep: 3.4 }, oasis: { x: 1095, z: -130, r: 58, deep: 4 }, amber: { x: -330, z: 1130, r: 62, deep: 5 },
};
// from, by way of, to: names are lakes, numbers a level to end at. Then half widths, how far the banks lean back, how deep.
const RIVERS = {
  longwater: { at: [[-440, -900], [-560, -560], [-640, -190]], from: 'mirror', to: 'green', w: [3, 7], bank: 26, bed: 1.6 },
  westering: { at: [[-650, 70], [-560, 420], [-310, 600], [0, 560], [150, 560], [300, 610]], from: 'green', to: SEA, w: [8, 13], bank: 30, bed: 2.2 },
  redwater: { at: [[1330, -1090], [1230, -640], [1240, -330], [960, 0], [930, 230]], to: SEA, w: [3, 7], bank: 14, bed: 1.4 },
  oakwater: { at: [[70, 830], [210, 860], [330, 850]], from: 'glass', to: SEA, w: [4, 6], bank: 22, bed: 1.4 },
  amberbeck: { at: [[-270, 1080], [-150, 960], [-90, 860]], from: 'amber', to: 'glass', w: [2.2, 3.4], bank: 10, bed: 0.62, ford: 1 },
  tarnbeck: { at: [[300, -860], [130, -640], [20, -450], [-24, -344]], from: 'hollow', to: TARN.y, w: [2.4, 3.6], bank: 12, bed: 0.7, ford: 1 },
  rillhead: { at: [[-560, -330], [-470, -230], [-392, -168]], to: CASCADE.y[0], w: [2, 3.4], bank: 9, bed: 0.8, ford: 1 },
  mossbeck: { at: [[-1090, -190], [-1010, 60], [-930, 240]], from: 'veil', to: 'court', w: [3.4, 5], bank: 14, bed: 1, ford: 1 },
  courtwater: { at: [[-810, 380], [-690, 440], [-560, 420]], from: 'court', to: 'westering', w: [5, 7], bank: 18, bed: 1.3 },
};
const TRAILS = {
  downs: [[22, 262], [0, 430], [-170, 600], [-190, 690], [-160, 900], [-40, 1010], [60, 1200], [190, 1350]],
  shore: [[38, 236], [190, 470], [250, 720], [400, 1040], [520, 1300]],
  mesa: [[262, -92], [430, -60], [700, 30], [900, -40], [1010, -120]],
  seaward: [[250, 206], [400, 60], [700, 30], [1020, 200], [1290, 330]],
  canyon: [[700, 30], [640, -230], [860, -470], [1010, -700]],
  pass: [[72, -258], [150, -420], [30, -640], [-60, -830], [-250, -930], [-150, -1130]],
  heights: [[30, -640], [330, -760], [640, -900]],
  frost: [[-250, -930], [-560, -1000], [-900, -1130]],
  west: [[-358, 92], [-520, 110], [-610, -40], [-780, 40], [-980, 210], [-1270, 420]],
  deep: [[-780, 40], [-800, -250], [-1010, -470], [-1210, -650]],
  drowned: [[-520, 110], [-640, 520], [-800, 820], [-1010, 1160]],
  link: [[-640, 520], [-400, 700], [-190, 690]],
};

/** Finds a way over the ground on a 6.25 m lattice. */
function router(G) {
  const K = 4, m = (N - 1) / K + 1, Q = CELL * K, h = new Float32Array(m * m); for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) h[j * m + i] = G.h[j * K * N + i * K];
  const wet = new Uint8Array(m * m); for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) wet[j * m + i] = G.water[j * K * N + i * K] > -50 || G.sea[j * K * N + i * K] > -14 ? 1 : 0;
  const cost = new Float64Array(m * m), from = new Int32Array(m * m), id = (x, z) => clamp(Math.round((z + EDGE) / Q), 1, m - 2) * m + clamp(Math.round((x + EDGE) / Q), 1, m - 2);
  const D = []; for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) if ((i || j) && (Math.abs(i) + Math.abs(j) < 2 || (i & 1) || (j & 1))) D.push([i, j, Math.hypot(i, j) * Q]);
  const leg = (a, b, fee) => {
    cost.fill(1e18); const s = id(...a), t = id(...b), H = [[0, s]]; cost[s] = 0; from[s] = -1;
    const push = e => { let i = H.push(e) - 1; while (i) { const p = (i - 1) >> 1; if (H[p][0] <= e[0]) break; H[i] = H[p]; i = p; } H[i] = e; }, pop = () => { const r = H[0], e = H.pop(); if (H.length) { let i = 0; for (;;) { let c = i * 2 + 1; if (c >= H.length) break; if (c + 1 < H.length && H[c + 1][0] < H[c][0]) c++; if (H[c][0] >= e[0]) break; H[i] = H[c]; i = c; } H[i] = e; } return r; };
    while (H.length) { const [c, k] = pop(); if (c > cost[k]) continue; if (k === t) break; const x = k % m, z = (k / m) | 0; for (const [i, j, l] of D) { const X = x + i, Z = z + j; if (X < 1 || Z < 1 || X > m - 2 || Z > m - 2) continue; const q = Z * m + X, n = c + l * fee(h[k], h[q], l, wet[q], X * Q - EDGE, Z * Q - EDGE); if (n < cost[q]) { cost[q] = n; from[q] = k; push([n, q]); } } }
    const out = []; for (let k = t; k >= 0; k = from[k]) out.push([(k % m) * Q - EDGE, ((k / m) | 0) * Q - EDGE]); return out.reverse();
  };
  /** Way through all the points, thinned and rounded. */
  return (pts, fee, gap = 34) => {
    let all = [pts[0]]; for (let i = 0; i < pts.length - 1; i++) all = all.concat(leg(pts[i], pts[i + 1], fee).slice(1)); all[all.length - 1] = pts.at(-1);
    for (let k = 0; k < 3; k++) for (let i = 1; i < all.length - 1; i++) all[i] = [(all[i - 1][0] + all[i][0] * 2 + all[i + 1][0]) / 4, (all[i - 1][1] + all[i][1] * 2 + all[i + 1][1]) / 4];
    const thin = [all[0]]; let d = 0; for (let i = 1; i < all.length - 1; i++) { d += Math.hypot(all[i][0] - all[i - 1][0], all[i][1] - all[i - 1][1]); if (d > gap) { thin.push(all[i]); d = 0; } } if (d < gap * 0.4 && thin.length > 2) thin.pop(); thin.push(all.at(-1)); return spline(thin, 1.6);
  };
}
const walk = (a, b, l, wet, x, z) => { const s = Math.abs(b - a) / l; return 1 + (s * 7) ** 2 + (s > 0.32 ? 14 : 0) + (wet ? 30 : 0); };
const run = (a, b, l, wet, x, z) => 1 + Math.max(0, b - a) / l * 60 + Math.max(0, b + 4) * 0.02 + (edgeOf(x, z) < 345 ? 60 : 0);

export function waters(G, say) {
  const { h } = G, info = { lakes: {}, rivers: {}, trails: {}, bridges: [] };
  for (const [k, v] of Object.entries(PATHS)) G.tread(k, spline(v, 1.6)); G.green();
  // where building ground is wanted, the ground is made level
  for (const s of SITES) { if (!s.r) continue; let y = 0, n = 0; G.each(s.x, s.z, s.r, i => { y += h[i]; n++; }); s.y = s.lift !== undefined ? s.lift : y / n; G.flatten(s, s.r, s.y, s.soft || s.r * 1.4 + 8); }
  for (const [k, L] of Object.entries(LAKES)) { const rim = []; for (let a = 0; a < 48; a++) for (const f of [0.95, 1.1]) rim.push(G.sampleRaw(L.x + Math.cos(a * 0.131) * L.r * f, L.z + Math.sin(a * 0.131) * L.r * f)); rim.sort((a, b) => a - b); L.y = +(L.y ?? rim[Math.floor(rim.length * 0.16)] - 0.5).toFixed(2); info.lakes[k] = L; }
  let way = router(G); const legs = {}; for (const [k, r] of Object.entries(RIVERS)) legs[k] = way(r.at, run, 26); say('river ways');
  // lakes count as wet for the trails, rivers may be crossed
  for (const L of Object.values(LAKES)) G.each(L.x, L.z, L.r * 1.25, i => { G.water[i] = L.y; }); for (const [k, r] of Object.entries(RIVERS)) if (!r.ford) for (const q of legs[k]) G.each(q[0], q[1], r.w[1] + 2, i => { G.water[i] = 0; }); way = router(G); G.water.fill(-99);
  for (const [k, v] of Object.entries(TRAILS)) { const p = way(v, walk); G.tread(k, p); info.trails[k] = p; } say('trails');
  G.valley(); for (const L of Object.values(LAKES)) G.lake(L);
  const lvl = t => typeof t === 'number' ? t : LAKES[t].y;
  for (const [k, r] of Object.entries(RIVERS)) {
    let pts = legs[k], end; if (typeof r.to === 'string' && !LAKES[r.to]) { const o = info.rivers[r.to]; let b = o[0], m = 1e9; for (const q of o) { const d = Math.hypot(q[0] - r.at.at(-1)[0], q[1] - r.at.at(-1)[1]); if (d < m) { m = d; b = q; } } end = b[2]; } else end = lvl(r.to);
    const top = r.from ? LAKES[r.from].y : 1e9; let p = G.falling(pts, r.w[0], r.w[1], end, 26, typeof r.to === 'number' && r.to !== SEA ? 0.94 : 0.9); p = p.map(q => [q[0], q[1], Math.min(top, q[2]), q[3]]); if (r.from) { const y0 = p[0][2]; p.forEach((q, i) => { const t = smooth(0, 60, i * 1.6); q[2] = Math.max(end, lerp(top, q[2], t)); }); for (let i = 1; i < p.length; i++) p[i][2] = Math.min(p[i][2], p[i - 1][2]); }
    info.rivers[k] = p; G.course(p, r.bank, r.bed, !!r.ford);
  } say('rivers');
  // where a trail meets water too deep to wade there is a bridge
  for (const [k, p] of Object.entries(info.trails)) { let a = -1; for (let i = 0; i < p.length; i++) { const q = p[i], j = Math.round((q[1] + EDGE) / CELL) * N + Math.round((q[0] + EDGE) / CELL), deep = G.water[j] > -50 && G.water[j] - h[j] > 0.42; if (deep && a < 0) a = i; if (!deep && a >= 0) { const u = p[Math.max(0, a - 3)], v = p[Math.min(p.length - 1, i + 2)], L = Math.hypot(u[0] - v[0], u[1] - v[1]); info.bridges.push([u[0], u[1], v[0], v[1], G.water[j] > -50 ? G.water[j] : G.water[Math.round((p[a][1] + EDGE) / CELL) * N + Math.round((p[a][0] + EDGE) / CELL)], k, L]); a = -1; } } }
  return info;
}
