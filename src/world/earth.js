// Ground that can be cut. A second, finer height map (39 cm cells) rides on top of the land: blades leave
// trenches in it, lightning and falling stones leave craters, and whatever stands steeper than the soil can
// hold slides down and fills the hole. The solver, the picture and everything that walks read the same map.
import * as THREE from 'three';
import { V3, clamp, lerp, rand, smooth, noise2, TAU } from '../core/util.js';
import { RAPIER } from '../physics/world.js';
import { PT } from '../render/particles.js';
import { WORLD, N } from './terrain.js';
import { ST } from './stage.js';

/** How bare the ground is goes from 0 to 250 in the map; this stands for the bare stone in the face of a cut. */
export const EN = 2048, EC = WORLD / EN, STONE = 255;
const T = 64, TN = EN / T, SIZE = WORLD / TN, DEEP = -17, half = THREE.DataUtils.toHalfFloat, UP = V3(0, 1, 0);
const OFF = [1, -1, EN, -EN, EN + 1, EN - 1, 1 - EN, -1 - EN], DIST = [1, 1, 1, 1, 1.414, 1.414, 1.414, 1.414].map(d => d * EC);
const POOL = [];
let REC = new Float32Array(3 * 16384); // what was there before, while it is being changed
export class Earth {
  constructor(sim) {
    this.sim = sim; this.d = new Float32Array(EN * EN); this.f = new Uint8Array(EN * EN); this.mark = new Uint8Array(EN * EN); this.used = new Uint8Array(TN * TN); this.live = new Int32Array(0); this.list = []; this.any = false; this.up = new Set(); this.col = new Map(); this.built = new Map(); this.jobs = []; this.kept = new Map(); this.scars = []; this.firm = []; this.acc = 0;
    const R = this.R = sim.R, U = R.u; this.rt = R.target(EN, EN, { format: THREE.RGFormat }); this.rt.texture.wrapS = this.rt.texture.wrapT = THREE.RepeatWrapping; R.gl.setRenderTarget(this.rt); R.gl.clear(true, false, false); R.gl.setRenderTarget(null); U.tDig.value = this.rt.texture;
    this.buf = new Uint16Array(T * T * 2); this.d.fill(0); this.f.fill(0); this.mark.fill(0); // memory nobody has touched yet is only a promise: asked for in the middle of the first cut, it holds up the picture
    sim.terrain.earth = this; sim.phys.earth = this;
  }
  /** Height before anything touched it, at the middle of a fine cell. */
  base(i) { const x = i & (EN - 1), z = i >> 11, ix = x >> 2, iz = z >> 2, fx = ((x & 3) + 0.5) * 0.25, fz = ((z & 3) + 0.5) * 0.25, h = this.sim.terrain.h, k = (iz + ST.oz * 16) * N + ix + ST.ox * 16, a = h[k], b = h[k + N]; return (a + (h[k + 1] - a) * fx) * (1 - fz) + (b + (h[k + N + 1] - b) * fx) * fz; }
  /** How far the ground has moved at a place, in metres. */
  at(x, z) { const gx = (x - ST.x0) / EC - 0.5, gz = (z - ST.z0) / EC - 0.5, ix = Math.floor(gx), iz = Math.floor(gz); if (ix < 0 || iz < 0 || ix > EN - 2 || iz > EN - 2 || !this.used[(iz >> 6) * TN + (ix >> 6)]) return 0; const fx = gx - ix, fz = gz - iz, i = iz * EN + ix, d = this.d; return (d[i] * (1 - fx) + d[i + 1] * fx) * (1 - fz) + (d[i + EN] * (1 - fx) + d[i + EN + 1] * fx) * fz; }
  /** How bare it is, 0 grown over to 1 freshly opened. */
  bare(x, z) { const ix = (x - ST.x0) / EC | 0, iz = (z - ST.z0) / EC | 0; return ix < 0 || iz < 0 || ix >= EN || iz >= EN ? 0 : Math.min(1, this.f[iz * EN + ix] / 250); }

  // --- opening it ---------------------------------------------------------------------------------
  /** Visit the fine cells within R of the line a-b, between t0 and t1 of its length: fn(cell, t, s) with s the distance to the side. */
  strip(ax, az, bx, bz, R, t0, t1, fn) {
    const L = Math.hypot(bx - ax, bz - az) || 1e-3, dx = (bx - ax) / L, dz = (bz - az) / L, gx = v => (v - ST.x0) / EC - 0.5, gz = v => (v - ST.z0) / EC - 0.5, l0 = t0 * L, l1 = t1 * L, zs = [az + dz * l0, az + dz * l1], z0 = Math.max(1, Math.floor(gz(Math.min(...zs) - R))), z1 = Math.min(EN - 2, Math.ceil(gz(Math.max(...zs) + R)));
    for (let iz = z0; iz <= z1; iz++) {
      const z = (iz + 0.5) * EC + ST.z0, vz = z - az; let lo = -1e9, hi = 1e9; const cut = (k, m, a, b) => { if (Math.abs(k) < 1e-6) { if (m < a || m > b) { lo = 1; hi = 0; } return; } let p = (a - m) / k, q = (b - m) / k; if (p > q) { const s = p; p = q; q = s; } lo = Math.max(lo, p); hi = Math.min(hi, q); };
      cut(-dz, vz * dx, -R, R); cut(dx, vz * dz, l0, l1); if (lo > hi) continue; const x0 = Math.max(1, Math.ceil(gx(ax + lo))), x1 = Math.min(EN - 2, Math.floor(gx(ax + hi)));
      for (let ix = x0; ix <= x1; ix++) { const vx = (ix + 0.5) * EC + ST.x0 - ax; fn(iz * EN + ix, (vx * dx + vz * dz) / L, vz * dx - vx * dz); }
    }
  }
  /** Change a set of cells at once: put(cell, metres, bareness). Everything is undone when time runs back past it. */
  open(run, wake = 14) {
    const { d, f, mark, used, up, list } = this; let n = 0, last = -1; run((i, dd, bare) => {
      if (!dd && !(bare > 0)) return; if (n + 3 > REC.length) { const b = new Float32Array(REC.length * 2); b.set(REC); REC = b; } REC[n++] = i; REC[n++] = d[i]; REC[n++] = f[i]; d[i] = clamp(d[i] + dd, DEEP, 9); if (bare > 0) f[i] = Math.max(f[i], Math.min(250, bare * 250)); const t = ((i >> 11) >> 6) * TN + ((i & (EN - 1)) >> 6); if (t !== last) { last = t; used[t] = 1; up.add(t); } if (dd && wake) { if (!mark[i]) list.push(i); mark[i] = wake; }
    });
    if (!n) return 0; this.any = true; this.R.u.uDug.value = 1; const r = REC.slice(0, n), ox = ST.ox, oz = ST.oz; this.sim.phys.log(() => { for (let k = r.length - 3; k >= 0; k -= 3) this.past(r[k], ox, oz, (d, f, i) => { d[i] = r[k + 1]; f[i] = r[k + 2]; }); }); return n / 3;
  }
/** Cells are numbered from the corner of the stage. Reach a cell by the number it had when that corner was at ox, oz, on the stage or among what is kept. */
  past(i, ox, oz, fn) {
    const x = (i & (EN - 1)) + (ox - ST.ox) * T, z = (i >> 11) + (oz - ST.oz) * T; if (x >= 0 && z >= 0 && x < EN && z < EN) { const j = z * EN + x; fn(this.d, this.f, j); this.touch(j); return; }
    const k = this.kept.get((z >> 6) + ST.oz + 1000 * ((x >> 6) + ST.ox)); if (k) fn(k.d, k.f, (z & 63) * T + (x & 63));
  }
  /** The stage moves on: take every opened square up, and lay it down again where it now belongs, or keep it. */
  leaving() { if (this.up.size) this.upload(1e9); for (const g of this.firm) if (g.kept) { for (const c of g.kept) this.list.push(c); g.kept = null; }
    const { d, f, used } = this; for (const s of this.scars) s.on = false; for (const i of this.list) this.mark[i] = 0; this.from = [ST.ox, ST.oz]; this.col.clear(); this.built.clear();
    for (let t = 0; t < TN * TN; t++) if (used[t]) { used[t] = 0; const k = POOL.pop() || { d: new Float32Array(T * T), f: new Uint8Array(T * T) }, x0 = (t % TN) * T, z0 = (t / TN | 0) * T; for (let z = 0; z < T; z++) { const i = (z0 + z) * EN + x0; k.d.set(d.subarray(i, i + T), z * T); k.f.set(f.subarray(i, i + T), z * T); d.fill(0, i, i + T); f.fill(0, i, i + T); } k.here = true; this.kept.set((t / TN | 0) + ST.oz + 1000 * (t % TN + ST.ox), k); }
  }
  moved() {
    const { d, f, used } = this; this.up.clear(); for (const [key, k] of this.kept) { const x = Math.floor(key / 1000) - ST.ox, z = key % 1000 - ST.oz; if (x < 0 || z < 0 || x >= TN || z >= TN) { if (k.here) this.up.add((z & 31) * TN + (x & 31)); k.here = false; continue; } this.kept.delete(key); const t = z * TN + x; for (let r = 0; r < T; r++) { const i = (z * T + r) * EN + x * T; d.set(k.d.subarray(r * T, r * T + T), i); f.set(k.f.subarray(r * T, r * T + T), i); } used[t] = 1; if (!k.here) this.up.add(t); if (POOL.length < 200) POOL.push(k); }
    const [ox, oz] = this.from, dx = (ox - ST.ox) * T, dz = (oz - ST.oz) * T, L = this.list; let n = 0; for (let q = 0; q < L.length; q++) { const i = L[q], x = (i & (EN - 1)) + dx, z = (i >> 11) + dz; if (x < 1 || z < 1 || x > EN - 2 || z > EN - 2) continue; const j = z * EN + x; this.mark[j] = 14; L[n++] = j; } L.length = n; this.flush = this.sim.mobile ? 4 : 2;
  }
  touch(i) { const t = ((i >> 11) >> 6) * TN + ((i & (EN - 1)) >> 6); this.up.add(t); this.sim.flood?.dug(t); }

  /** The mark of a blade: deep in the middle, drawn out thin at both ends, with the earth thrown up on its lips. */
  groove(a, b, w, depth, t0 = 0, t1 = 1) {
    const L = Math.hypot(b.x - a.x, b.z - a.z), sd = a.x * 0.37 + a.z * 0.71, R = w * 2.1 + 0.8;
    return this.open(put => this.strip(a.x, a.z, b.x, b.z, R, t0, t1, (i, t, s) => {
      const tp = Math.pow(smooth(0, 0.14, t), 0.7) * Math.pow(smooth(1, 0.42, t), 0.8), n = noise2(t * L * 0.55 + sd, s > 0 ? 3 : 9), hw = w * 0.5 * tp * (1 + 0.22 * n), q = Math.abs(s); if (hw < 0.05) return;
      if (q < hw) { const u = q / hw; put(i, -depth * tp * (1 - Math.pow(u, 1.7)) * (1 + 0.1 * n), 1); } else { const e = (q - hw) / (w * 0.75 + 0.35), c = noise2(t * L * 1.4 + sd, s * 1.6) * 0.5 + 0.5; if (e < 2) put(i, depth * 0.15 * tp * Math.exp(-e * e * 2.2) * smooth(0, 0.16, e) * (0.35 + 1.3 * c), clamp(1.05 - e * 0.62 - c * 0.34)); }
    }), 16);
  }
  /** The line a keen blade leaves along a row of points: straight, narrow and deep, with hardly a lip. Nothing is thrown about, so nothing slides. */
  carve(...a) { for (const s of this.carving(...a)) void s; }
  /** The same in steps: only the last of them touches the ground. */
  *carving(pts, w, depth) {
    const near = new Map(), hw = w / 2, R = hw + 0.7; let Q = new Float32Array(4096), k = 0; const put = (c, q, at) => { let o = near.get(c); if (o === undefined) { near.set(c, o = k); k += 2; if (k > Q.length) { const b = new Float32Array(Q.length * 2); b.set(Q); Q = b; } } else if (q >= Q[o]) return; Q[o] = q; Q[o + 1] = at; }; let L = 0; for (let i = 0; i + 1 < pts.length; i++) { const a = pts[i], b = pts[i + 1], l = Math.hypot(b.x - a.x, b.z - a.z), e = 0.25 / Math.max(l, 0.25), from = L; if (l < 0.01) continue; this.strip(a.x, a.z, b.x, b.z, R, -e, 1 + e, (c, t, s) => put(c, Math.abs(s), from + t * l)); L += l; if (i % 5 === 4) yield; }
    yield; const tp = Math.min(3.5, L * 0.3); this.open(put => { for (const [i, o] of near) { const q = Q[o], at = Q[o + 1], k = smooth(-0.3, tp, at) * smooth(L + 0.3, L - tp, at); if (q < hw) put(i, -depth * k * (1 - Math.pow(q / hw, 3) * 0.7), k); else { const e = (q - hw) / 0.7; put(i, 0.05 * k * (1 - e), clamp(0.9 - e) * k); } } }, 0);
  }
  /** Take the ground down to a surface: fn(x, z) is its height, or null where nothing is to change. */
  *plane(fn, x0, z0, x1, z1) {
    const at = (v, o) => clamp(Math.floor((v - o) / EC), 1, EN - 2), a = at(x0, ST.x0), b = at(x1, ST.x0), c = at(z0, ST.z0), e = at(z1, ST.z0), I = new Int32Array((b - a + 1) * (e - c + 1)), Y = new Float32Array(I.length), ox = ST.ox, oz = ST.oz; let n = 0, k = 0; for (let iz = c; iz <= e; iz++) { for (let ix = a; ix <= b; ix++) { const y = fn((ix + 0.5) * EC + ST.x0, (iz + 0.5) * EC + ST.z0); if (y !== null) { I[n] = iz * EN + ix; Y[n++] = y; } } if ((k += b - a) > 700) { k = 0; yield; } }
    if (ox !== ST.ox || oz !== ST.oz) return; this.open(put => { for (let q = 0; q < n; q++) { const i = I[q], h = this.base(i) + this.d[i]; if (Y[q] < h) put(i, Y[q] - h, 1); } }, 0); // all of it in one picture
  }
  /** A bowl with a rim, and what it threw out lying in rays round it. */
  crater(x, z, r, depth, { lip = 0.2, rays = 1 } = {}) {
    const sd = x * 0.31 + z * 0.17; return this.open(put => this.strip(x - r * 2.4, z, x + r * 2.4, z, r * 2.4, 0, 1, i => {
      const dx = ((i & (EN - 1)) + 0.5) * EC + ST.x0 - x, dz = ((i >> 11) + 0.5) * EC + ST.z0 - z, l = Math.hypot(dx, dz), a = Math.atan2(dz, dx), R = r * (1 + 0.12 * noise2(Math.cos(a) * 1.7 + sd, Math.sin(a) * 1.7)), u = l / R; if (u > 2.4) return;
      if (u < 1) put(i, -depth * Math.pow(1 - u * u, 1.35) * (1 + 0.08 * noise2(dx * 0.7, dz * 0.7)), 1); else { const e = u - 1, ray = noise2(a * 5 + sd, 4) * 0.5 + 0.5, c = noise2(dx * 0.9, dz * 0.9) * 0.5 + 0.5; put(i, depth * lip * Math.exp(-e * e * 16) * smooth(0, 0.08, e) * (0.5 + c), clamp((1 - e / (0.35 + rays * ray)) * 1.1 - c * 0.35)); }
    }), 16);
  }
  /** A ragged mouthful torn out of the ground. */
  bite(x, z, r, depth) { return this.open(put => this.strip(x - r, z, x + r, z, r, 0, 1, i => { const dx = ((i & (EN - 1)) + 0.5) * EC + ST.x0 - x, dz = ((i >> 11) + 0.5) * EC + ST.z0 - z, u = Math.hypot(dx, dz) / r * (1 + 0.35 * noise2(dx * 1.1 + x, dz * 1.1 + z)); if (u < 1) put(i, -depth * Math.sqrt(1 - u * u), 1); }), 10); }
  /** Bare the ground, and take a little of it away. */
  scour(x, z, r, a, depth = 0) { return this.open(put => this.strip(x - r, z, x + r, z, r, 0, 1, i => { const dx = ((i & (EN - 1)) + 0.5) * EC + ST.x0 - x, dz = ((i >> 11) + 0.5) * EC + ST.z0 - z, u = Math.hypot(dx, dz) / r; if (u >= 1) return; const n = noise2(dx * 0.35 + x, dz * 0.35 + z) * 0.5 + 0.5; put(i, -depth * (1 - u * u) * (0.4 + n * 0.9), clamp(a * (1 - u * u) * 1.4 - n * 0.4)); }), depth > 0.05 ? 8 : 0); }

  /** What grew or stood on ground that is no longer there. */
  unseat(x, z, r) {
    const S = this.sim, D = S.destroy; S.veg.near(x, z, r, o => {
      if (!o.alive || o.felled) return; const dd = this.at(o.x, o.z); if (o.type === 'rock') { if (dd < -0.5) { const b = D.dislodge(o); b?.spin(1.5); } return; }
      if (o.soft) { if (this.bare(o.x, o.z) > 0.42) { o.alive = false; o.touched = true; S.phys.log(() => { o.alive = true; }); D.regrow.push({ soft: o, at: S.clock.t + 300 }); S.fx.burst(PT.LEAF, V3(o.x, o.y + o.H * 0.5, o.z), 5, { r: 0.4, speed: 2.4, up: 2, life: 3, size: 0.12, hue: o.hue }); } return; }
      if (dd < -0.6 - o.R && !o.elder && D.woods.left > 0) { D.woods.left--; D.woods.uproot(o, V3(rand() - 0.5, 0, rand() - 0.5), { push: 1.2 }); }
    });
    S.phys.near(V3(x, S.terrain.height(x, z), z), r + 1, b => { if (b.fixed && b.wall && this.at(b.p.x, b.p.z) < -0.7) { b.release(); b.setVel(V3(0, -0.5, 0)); } else if (b.fixed && b.nailed && !b.wall && !b.dozing && this.undercut(b)) { b.release(); b.setVel(V3(0, -0.4, 0)); } }); S.village?.undermine(x, z, r);
  }

  /** A stall, a sign or a smithy standing on air: has the ground under more than half of its feet gone? */
  undercut(b) {
    const g = b.geom; if (!g || b.giant) return false; if (!g.boundingBox) g.computeBoundingBox(); const B = g.boundingBox, T = this.sim.terrain, p = V3(); let gap = 0, low = 1e9; const C = []; for (let i = 0; i < 8; i++) { p.set(i & 1 ? B.max.x : B.min.x, i & 2 ? B.max.y : B.min.y, i & 4 ? B.max.z : B.min.z).applyQuaternion(b.q).add(b.p); C.push(p.x, p.y, p.z); low = Math.min(low, p.y); }
    for (let i = 0; i < 24; i += 3) if (C[i + 1] < low + 0.3) { const x = lerp(b.p.x, C[i], 0.8), z = lerp(b.p.z, C[i + 2], 0.8); const d = this.at(x, z), y = T.height(x, z); if (d < -0.4 && y < low - 0.4 && y - d > low - 0.7) gap++; } return gap > 1;
  }

  // --- what gravity does with it --------------------------------------------------------------------
  /** Steepest slope this ground holds. */
  hold(x, z) { const T = this.sim.terrain, a = T.land(x, z, 0), b = T.land(x, z, 1), c = T.land(x, z, 2); return 1.25 - a * 0.30 - b * 0.20 - c * 0.45; }
  /** What lay on this ground is gone: the earth it held may move. */
  loosen(g) { const i = this.firm.indexOf(g); if (i >= 0) this.firm.splice(i, 1); if (g.kept) { for (const c of g.kept) this.list.push(c); g.kept = null; } }
  slide(rew) {
    const { d, f, mark, list } = this, S = this.sim, cap = S.mobile ? S.R.strained ? 4000 : 7000 : 16000; if (!list.length || rew) return; const next = [], mv = [], { firm } = this, slack = 0.05 + Math.min(0.13, list.length / (S.mobile ? 30000 : 80000)); let shown = 0, sum = 0, mx = 0, mz = 0, start = list.length > cap ? (this.off = ((this.off || 0) + cap) % list.length) : 0, n = Math.min(cap, list.length);
    for (let q = 0; q < list.length; q++) {
      const i = list[(q + start) % list.length]; if (q >= n) { next.push(i); continue; } const life = mark[i]; if (f[i] === STONE) { mark[i] = 0; continue; } if (rand() < 0.45) { next.push(i); continue; }
      const x = ((i & (EN - 1)) + 0.5) * EC + ST.x0, z = ((i >> 11) + 0.5) * EC + ST.z0; if (firm.length) { const g = firm.find(g => x > g.x0 && x < g.x1 && z > g.z0 && z < g.z1 && g.in(x, z, -1.3)); if (g) { (g.kept ||= []).push(i); continue; } } const B = this.base(i), h = B + d[i], hold = this.hold(x, z); let best = 0, to = -1; for (let k = 0; k < 8; k++) { const j = i + OFF[k]; if (j < 0 || j >= EN * EN) continue; const b = this.base(j), ex = h - b - d[j] - Math.max(hold * DIST[k], B - b + 0.03); if (ex > best * 1.0001) { best = ex; to = j; } }
      if (best > slack) { // when half a hillside is on the move, the little that is left over is let lie
        // walls stand for a moment, then a bite of them goes
        const m = Math.min(best * 0.5, 0.12 + best * 0.3); mv.push(i, to, m, f[i], f[to]); d[i] -= m; d[to] += m; f[i] = Math.max(f[i], Math.min(250, f[i] + m * 420)); f[to] = Math.max(f[to], Math.min(250, 90 + m * 500)); this.touch(i); this.touch(to); this.used[((to >> 11) >> 6) * TN + ((to & (EN - 1)) >> 6)] = 1; sum += m; mx += x * m; mz += z * m;
        if (mark[to] < 12) { if (!mark[to]) next.push(to); mark[to] = 12; } for (let k = 0; k < 4; k++) { const j = i + OFF[k]; if (!mark[j]) { mark[j] = 6; next.push(j); } } mark[i] = 14; next.push(i);
        if (shown < 5 && m > 0.1 && rand() < 0.03) { shown++; const p = V3(x, h, z); S.fx.emit(PT.DUST, p, V3((rand() - 0.5) * 1.4, 0.7 + rand() * 0.8, (rand() - 0.5) * 1.4), 1.6 + rand(), 0.5 + rand() * 0.6); if (rand() < 0.4) { const j = to, q = V3(((j & (EN - 1)) + 0.5) * EC + ST.x0 - x, 0, ((j >> 11) + 0.5) * EC + ST.z0 - z).normalize(); S.fx.emit(PT.CHIP, p, q.multiplyScalar(1.6 + rand() * 2).setY(0.6), 1.4, 0.05 + rand() * 0.08, 0.9); } }
      } else if (life > 5) { mark[i] = life - 5; next.push(i); } else mark[i] = 0; // it holds; if a neighbour goes it will be asked again
    }
    this.list = next; if (mv.length) { const r = Float32Array.from(mv), ox = ST.ox, oz = ST.oz; S.phys.log(() => { for (let k = r.length - 5; k >= 0; k -= 5) { this.past(r[k], ox, oz, (d, f, i) => { d[i] += r[k + 2]; f[i] = r[k + 3]; }); this.past(r[k + 1], ox, oz, (d, f, i) => { d[i] -= r[k + 2]; f[i] = r[k + 4]; }); } }); }
    if (sum > 1.2 && (this.sndT || 0) < S.time) { this.sndT = S.time + 0.35; const x = mx / sum, z = mz / sum; S.audio?.at('dig', V3(x, S.terrain.height(x, z), z), clamp(sum * 0.05, 0.1, 0.8)); }
  }
  /** Far behind you, or in a time-lapse, the land closes again. */
  heal(dt) {
    const S = this.sim, t = S.clock.t; for (let k = this.scars.length - 1; k >= 0; k--) { const s = this.scars[k]; if (S.clock.rate < 0) { if (t < s.t) this.scars.splice(k, 1); s.on = false; continue; } if (t < s.at || S.clock.rate < 3 && !s.on && Math.hypot(s.x - S.focus.x, s.z - S.focus.z) < s.r + 95 || !S.stage.has(s.x, s.z, s.r + 2)) continue;
      if (!s.on) { s.on = true; s.cells = []; this.strip(s.x - s.r, s.z, s.x + s.r, s.z, s.r, 0, 1, i => { if ((this.d[i] || this.f[i]) && this.f[i] !== STONE) s.cells.push(i); }); this.open(put => { for (const i of s.cells) put(i, 0, 1e-6); }, 0); s.tt = 0; }
      if ((s.tt -= dt) > 0) continue; s.tt = 0.25; let left = 0; for (const i of s.cells) { const v = this.d[i] *= 0.9; if (Math.abs(v) < 0.02) this.d[i] = 0; else left++; this.f[i] = Math.max(0, this.f[i] - 12); if (this.f[i]) left++; this.touch(i); } if (!left) this.scars.splice(k, 1); }
  }
  /** Remember a place to be healed later. */
  scar(x, z, r) { this.scars.push({ x, z, r, t: this.sim.clock.t, at: this.sim.clock.t + 420 }); if (this.scars.length > 60) this.scars.shift(); }

  tick(dt) {
    const S = this.sim, rew = S.clock.rate < 0; if (S.clock.rate > 0) { this.acc += Math.min(dt * S.clock.rate, 0.1); if (this.acc > 0.05) { this.acc = 0; this.slide(rew); } } if (this.scars.length) this.heal(dt);
    this.jobs = this.jobs.filter(j => S.clock.rate > 0 ? j(dt * Math.min(S.clock.rate, 4)) !== false : true);
    if (this.up.size || this.col.size) this.upload(this.flush ? 24 : S.mobile ? 4 : 12); if (this.flush) this.flush--;
  }
  upload(n) {
    // Straight to the texture: the renderer's own copy first asks the driver five questions, and on a phone every answer is a wait for the graphics chip.
    const g = this.R.gl, gl = g.getContext(), { d, f, buf } = this; g.state.activeTexture(gl.TEXTURE0); g.state.bindTexture(gl.TEXTURE_2D, g.properties.get(this.rt.texture).__webglTexture); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    for (const t of this.up) {
      if (!n--) break; this.up.delete(t); const x0 = (t % TN) * T, z0 = (t / TN | 0) * T; let lo = 0; for (let z = 0, o = 0; z < T; z++) { let i = (z0 + z) * EN + x0; for (let x = 0; x < T; x++, i++, o += 2) { buf[o] = d[i] ? half(d[i]) : 0; buf[o + 1] = f[i] ? half(f[i] === STONE ? 2 : f[i] / 250) : 0; if (d[i] < lo) lo = d[i]; } }
      const wx = t % TN + ST.ox, wz = (t / TN | 0) + ST.oz; gl.texSubImage2D(gl.TEXTURE_2D, 0, ((wx + 18) & 31) * T, ((wz + 18) & 31) * T, T, T, gl.RG, gl.HALF_FLOAT, buf); if (!this.used[t]) continue; this.sim.tmesh?.dug(wx, wz, lo); if (!this.col.has(t)) this.col.set(t, (this.built.get(t) ?? -9) + (this.sim.mobile ? 0.5 : 0.3));
    }
    // The solver gets the new shape a few times a second, at half the detail: things lie on it just as well, and four times fewer triangles have to be tried.
    let k = this.sim.mobile ? 2 : 4; for (const [t, at] of this.col) { if (!k) break; if (this.sim.time < at) continue; this.col.delete(t); this.built.set(t, this.sim.time); { const f = this.sim.focus, x = ST.x0 + (t % TN + 0.5) * SIZE, z = ST.z0 + ((t / TN | 0) + 0.5) * SIZE; this.sim.phys.tile(t % TN + ST.ox, (t / TN | 0) + ST.oz, Math.hypot(x - f.x, z - f.z) < 70 ? 32 : 24); } k--; }
  }
}
export const TILES = TN, TILE_SIZE = SIZE;
void lerp; void TAU; void UP; void RAPIER;
