// Shapes the land ahead of time and writes what the game loads: node tools/land/make.mjs [OUT]
//   1 bare relief   2 rain and slides   3 the valley, set in the middle   4 lakes, rivers, trails, sea   5 what grows   6 packing
// LAND_TMP=folder keeps the slow first steps between runs and writes views of the result there.
import './three.mjs';
import fs from 'node:fs';
const { clamp, lerp, smooth, fbm, noise2, rng } = await import('../../src/core/util.js');
const S = await import('../../src/world/shape.js'), { relief } = await import('./relief.mjs'), { erode, slump } = await import('./erode.mjs'), { Ground } = await import('./ground.mjs');
const { EDGE, N, CELL, coast, countries, edgeOf } = S, OUT = process.argv[2] || 'assets', TMP = process.env.LAND_TMP, t0 = Date.now(), say = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1) + ' s', ...a);
const keep = (name, f) => { const p = TMP && `${TMP}/${name}.f32`; if (p && fs.existsSync(p)) { const b = fs.readFileSync(p); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); } const a = f(); if (p) fs.writeFileSync(p, Buffer.from(a.buffer, a.byteOffset, a.byteLength)); return a; };

const M = (N + 1) / 2, C2 = CELL * 2;
const outer = keep('outer', () => {
  const h = new Float32Array(M * M), hard = new Float32Array(M * M), lim = new Float32Array(M * M), w = [0, 0, 0, 0];
  for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) { const x = i * C2 - EDGE, z = j * C2 - EDGE, s = coast(x, z), k = j * M + i; countries(x, z, w); h[k] = relief(x, z, w, s) / C2; hard[k] = (w[0] * 0.8 + w[1] * 0.28 + w[2] * 0.5 + w[3] * 1) * smooth(20, -60, s); lim[k] = w[0] * 0.75 + w[1] * 3 + w[2] * 3 + w[3] * 1.35; }
  const bare = h.slice(); say('relief'); erode(h, M, hard, { drops: 300000, seed: 5, r: 2, life: 64, cap: 5, dig: 0.35, drop: 0.05 }); slump(h, M, lim, 8); for (let k = 0; k < h.length; k++) h[k] = lerp(bare[k], h[k], 0.85) * C2; say('rain');
  // twice as fine: a smooth curve through the coarse heights, rough stone where it is steep, and a last shower
  const f = new Float32Array(N * N), H = new Float32Array(N * N), at = (i, j) => h[clamp(j, 0, M - 1) * M + clamp(i, 0, M - 1)], mid = (a, b, c, d) => (9 * (b + c) - a - d) / 16;
  for (let j = 0; j < M; j++) for (let i = 0; i < N; i++) f[j * 2 * N + i] = i & 1 ? mid(at((i >> 1) - 1, j), at(i >> 1, j), at((i >> 1) + 1, j), at((i >> 1) + 2, j)) : at(i >> 1, j);
  for (let j = 1; j < N; j += 2) for (let i = 0; i < N; i++) { const r = q => f[clamp(q, 0, N - 1) * N + i]; f[j * N + i] = mid(r(Math.max(0, j - 3)), r(j - 1), r(j + 1), r(Math.min(N - 1, j + 3))); }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const x = i * CELL - EDGE, z = j * CELL - EDGE, k = j * N + i, a = f[k], sl = clamp(Math.hypot((f[Math.min(k + 1, N * N - 1)] - a), f[Math.min(k + N, N * N - 1)] - a) / CELL); countries(x, z, w); const rough = (w[1] * 1.5 + w[3] * 1.3 + w[2] * 1.3 + w[0] * 0.5) * (0.12 + sl); H[k] = (a + rough * (0.9 * noise2(x * 0.11, z * 0.11) + 0.5 * noise2(x * 0.27, z * 0.27) + (w[1] > 0.3 ? 0.5 * sl * Math.sin(a * 1.9 + 2 * noise2(x * 0.03, z * 0.03)) : 0))) / CELL; }
  const hd = new Float32Array(N * N); for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) hd[j * N + i] = hard[(j >> 1) * M + (i >> 1)]; erode(H, N, hd, { drops: 420000, seed: 8, r: 2, life: 40, cap: 2.2, dig: 0.25, drop: 0.2, deep: 1.2 }); for (let k = 0; k < H.length; k++) H[k] *= CELL; say('fine'); return H;
});
const G = new Ground(), at = (x, z) => outer[clamp(Math.round((z + EDGE) / CELL), 0, N - 1) * N + clamp(Math.round((x + EDGE) / CELL), 0, N - 1)];
G.raise(at); say('raised'); G.greens(); const { waters } = await import('./waters.mjs'), info = waters(G, say); console.log(JSON.stringify(info.lakes), info.bridges.map(b => b[5] + ' ' + b.slice(0, 5).map(v => v.toFixed(0)) + ' L' + b[6].toFixed(0)).join('; '));
const low = []; for (let j = 0; j < N; j += 9) for (let i = 0; i < N; i += 9) { const k = j * N + i; if (G.bio[k * 4 + 2] > 0.6 && G.h[k] < 14 && edgeOf(i * CELL - EDGE, j * CELL - EDGE) > 430) low.push(G.h[k]); } low.sort((a, b) => a - b); const marsh = low[Math.floor(low.length * 0.2)]; G.flood(marsh); console.log('marsh', marsh); say('flooded');
if (TMP) for (const k of ['h', 'water', 'path', 'riv']) fs.writeFileSync(`${TMP}/v-${k}.f32`, Buffer.from(G[k].buffer)); if (TMP) fs.writeFileSync(`${TMP}/v-bio.f32`, Buffer.from(G.bio.buffer));
if (process.env.LAND_ONLY) process.exit(0);

// 5: what grows
const { plant } = await import('./plant.mjs'), { pack, weave } = await import('./pack.mjs'), { KINDS, ROCK, unsize } = await import('../../src/world/kinds.js'); G.info = info; const things = plant(G); const by = {}; for (const t of things) { const k = KINDS[t[2]]?.[0] || (t[2] < 130 ? 'rock' : 'column'); by[k] = (by[k] || 0) + 1; } say(things.length + ' things', JSON.stringify(by));
if (TMP) fs.writeFileSync(TMP + '/v-things.f32', Buffer.from(Float32Array.from(things.flat()).buffer));

// 6: packing. Heights and water levels to the centimetre; how far trail and stream are; how water runs; whose country it is, every 6.25 m; things by blocks of 25 m
const n = N * N, put = (name, buf) => { fs.writeFileSync(`${OUT}/${name}`, buf); console.log(name, (buf.length / 1024).toFixed(0) + ' KB'); }, u = new Uint16Array(n);
const cm = v => Math.round((v + 50) * 100); for (let i = 0; i < n; i++) u[i] = cm(G.h[i]); put('land-height.png', pack(weave(u, N), N));
{ let last = 0; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const k = j * N + i; u[k] = G.water[k] > -50 ? cm(G.water[k]) : 0; } } put('land-water.png', pack(weave(u, N), N));
{ const near = new Uint8Array(n * 2), flow = new Uint8Array(n * 2).fill(128); for (let i = 0; i < n; i++) { near[i] = Math.min(255, Math.round(Math.min(G.path[i], 39.9) * 6.375)); near[n + i] = Math.min(255, Math.round(G.riv[i] * 4)); if (G.water[i] > -50) for (let c = 0; c < 2; c++) flow[c * n + i] = clamp(Math.round(G.flow[i * 2 + c] * 32 + 128), 0, 255); } put('land-near.png', pack(near, N, 4)); put('land-flow.png', pack(flow, N, 4)); }
{ const m = (N - 1) / 4 + 1, bio = new Uint8Array(m * m * 4); for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) for (let c = 0; c < 3; c++) bio[c * m * m + j * m + i] = Math.round(G.bio[(j * 4 * N + i * 4) * 4 + c] * 255);
  for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) { const x = i * C2 * 2 - EDGE, z = j * C2 * 2 - EDGE, e = edgeOf(x, z), y = G.h[j * 4 * N + i * 4]; bio[3 * m * m + j * m + i] = Math.round(255 * lerp(smooth(66, 126, z), Math.max(smooth(-300, -110, coast(x, z) + 60 * noise2(x * 0.006, z * 0.006)), smooth(34, 26, y)), smooth(330, 450, e))); } put('land-lands.png', pack(bio, m, 4)); }
{ const B = 124, cell = Array.from({ length: B * B }, () => []); for (const t of things) { const X = t[0] + EDGE, Z = t[1] + EDGE, bx = Math.floor(X / 25), bz = Math.floor(Z / 25); cell[bz * B + bx]?.push([Math.floor((X / 25 - bx) * 256), Math.floor((Z / 25 - bz) * 256), t[2], unsize(t[3]), Math.round(t[4] * 255), Math.floor(t[5] * 256) & 255]); }
  const m = cell.reduce((s, c) => s + c.length, 0), o = new Uint8Array(B * B * 2 + m * 6); let k = 0; cell.forEach((c, i) => { o[i * 2] = c.length >> 8; o[i * 2 + 1] = c.length & 255; for (const t of c) { for (let q = 0; q < 6; q++) o[B * B * 2 + q * m + k] = t[q]; k++; } }); put('land-things.png', pack(o, 992)); }
const near2 = (p, s) => p.filter((_, i) => i % s === 0 || i === p.length - 1).map(q => q.map(v => +v.toFixed(2)));
put('land.json', Buffer.from(JSON.stringify({ marsh: +marsh.toFixed(2), lakes: info.lakes, sites: Object.fromEntries(S.SITES.map(s => [s.id, +s.y.toFixed(2)])), bridges: info.bridges.map(b => b.map(v => typeof v === 'number' ? +v.toFixed(2) : v)), trails: Object.fromEntries(Object.entries(info.trails).map(([k, v]) => [k, near2(v, 5)])), rivers: Object.fromEntries(Object.entries(info.rivers).map(([k, v]) => [k, near2(v, 3)])), brook: near2(G.brook, 1), rill: near2(G.rill, 1), river: near2(G.river, 1) }))); say('done');
