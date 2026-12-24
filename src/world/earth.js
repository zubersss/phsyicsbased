// Ground that can be cut. A second, finer height map (39 cm cells) rides on top of the land: blades leave
// trenches in it, lightning and falling stones leave craters, and whatever stands steeper than the soil can
// hold slides down and fills the hole. The solver, the picture and everything that walks read the same map.
import * as THREE from 'three';
import { V3, clamp, lerp, rand, smooth, noise2, TAU } from '../core/util.js';
import { RAPIER } from '../physics/world.js';
import { PT } from '../render/particles.js';
import { WORLD, HALF, N } from './terrain.js';

export const EN = 2048, EC = WORLD / EN;
const T = 64, TN = EN / T, SIZE = WORLD / TN, DEEP = -17, half = THREE.DataUtils.toHalfFloat, UP = V3(0, 1, 0);
const OFF = [1, -1, EN, -EN, EN + 1, EN - 1, 1 - EN, -1 - EN], DIST = [1, 1, 1, 1, 1.414, 1.414, 1.414, 1.414].map(d => d * EC);
export class Earth {
  constructor(sim) {
    this.sim = sim; this.d = new Float32Array(EN * EN); this.f = new Uint8Array(EN * EN); this.mark = new Uint8Array(EN * EN); this.used = new Uint8Array(TN * TN); this.live = new Int32Array(0); this.list = []; this.any = false; this.up = new Set(); this.col = new Map(); this.built = new Map(); this.jobs = []; this.scars = []; this.acc = 0;
    const R = this.R = sim.R, U = R.u; this.rt = R.target(EN, EN, { format: THREE.RGFormat }); R.gl.setRenderTarget(this.rt); R.gl.clear(true, false, false); R.gl.setRenderTarget(null); U.tDig.value = this.rt.texture;
    this.buf = new Uint16Array(T * T * 2); 
    sim.terrain.earth = this; sim.phys.earth = this;
  }
  /** Height before anything touched it, at the middle of a fine cell. */
  base(i) { const x = i & (EN - 1), z = i >> 11, ix = x >> 2, iz = z >> 2, fx = ((x & 3) + 0.5) * 0.25, fz = ((z & 3) + 0.5) * 0.25, h = this.sim.terrain.h, k = iz * N + ix, a = h[k], b = h[k + N]; return (a + (h[k + 1] - a) * fx) * (1 - fz) + (b + (h[k + N + 1] - b) * fx) * fz; }
  /** How far the ground has moved at a place, in metres. */
  at(x, z) { const gx = (x + HALF) / EC - 0.5, gz = (z + HALF) / EC - 0.5, ix = Math.floor(gx), iz = Math.floor(gz); if (ix < 0 || iz < 0 || ix > EN - 2 || iz > EN - 2 || !this.used[(iz >> 6) * TN + (ix >> 6)]) return 0; const fx = gx - ix, fz = gz - iz, i = iz * EN + ix, d = this.d; return (d[i] * (1 - fx) + d[i + 1] * fx) * (1 - fz) + (d[i + EN] * (1 - fx) + d[i + EN + 1] * fx) * fz; }
  /** How bare it is, 0 grown over to 1 freshly opened. */
  bare(x, z) { const ix = (x + HALF) / EC | 0, iz = (z + HALF) / EC | 0; return ix < 0 || iz < 0 || ix >= EN || iz >= EN ? 0 : this.f[iz * EN + ix] / 255; }

  // --- opening it ---------------------------------------------------------------------------------
  /** Visit the fine cells within R of the line a-b, between t0 and t1 of its length: fn(cell, t, s) with s the distance to the side. */
  strip(ax, az, bx, bz, R, t0, t1, fn) {
    const L = Math.hypot(bx - ax, bz - az) || 1e-3, dx = (bx - ax) / L, dz = (bz - az) / L, g = v => (v + HALF) / EC - 0.5, l0 = t0 * L, l1 = t1 * L, zs = [az + dz * l0, az + dz * l1], z0 = Math.max(1, Math.floor(g(Math.min(...zs) - R))), z1 = Math.min(EN - 2, Math.ceil(g(Math.max(...zs) + R)));
    for (let iz = z0; iz <= z1; iz++) {
      const z = (iz + 0.5) * EC - HALF, vz = z - az; let lo = -1e9, hi = 1e9; const cut = (k, m, a, b) => { if (Math.abs(k) < 1e-6) { if (m < a || m > b) { lo = 1; hi = 0; } return; } let p = (a - m) / k, q = (b - m) / k; if (p > q) { const s = p; p = q; q = s; } lo = Math.max(lo, p); hi = Math.min(hi, q); };
      cut(-dz, vz * dx, -R, R); cut(dx, vz * dz, l0, l1); if (lo > hi) continue; const x0 = Math.max(1, Math.ceil(g(ax + lo))), x1 = Math.min(EN - 2, Math.floor(g(ax + hi)));
      for (let ix = x0; ix <= x1; ix++) { const vx = (ix + 0.5) * EC - HALF - ax; fn(iz * EN + ix, (vx * dx + vz * dz) / L, vz * dx - vx * dz); }
    }
  }
  /** Change a set of cells at once: put(cell, metres, bareness). Everything is undone when time runs back past it. */
  open(run, wake = 14) {
    const rec = [], { d, f, mark, used, up, list } = this; run((i, dd, bare) => {
      if (!dd && !(bare > 0)) return; rec.push(i, d[i], f[i]); d[i] = clamp(d[i] + dd, DEEP, 9); if (bare > 0) f[i] = Math.max(f[i], Math.min(255, bare * 255)); const t = ((i >> 11) >> 6) * TN + ((i & (EN - 1)) >> 6); used[t] = 1; up.add(t); if (dd && wake) { if (!mark[i]) list.push(i); mark[i] = wake; }
    });
    if (!rec.length) return 0; this.any = true; this.R.u.uDug.value = 1; const r = Float32Array.from(rec); this.sim.phys.log(() => { for (let k = r.length - 3; k >= 0; k -= 3) this.back(r[k], r[k + 1], r[k + 2]); }); return rec.length / 3;
  }
  back(i, d, f) { this.d[i] = d; this.f[i] = f; this.touch(i); }
  touch(i) { const t = ((i >> 11) >> 6) * TN + ((i & (EN - 1)) >> 6); this.up.add(t); this.sim.flood?.dug(t); }

  /** The mark of a blade: deep in the middle, drawn out thin at both ends, with the earth thrown up on its lips. */
  groove(a, b, w, depth, t0 = 0, t1 = 1) {
    const L = Math.hypot(b.x - a.x, b.z - a.z), sd = a.x * 0.37 + a.z * 0.71, R = w * 2.1 + 0.8;
    return this.open(put => this.strip(a.x, a.z, b.x, b.z, R, t0, t1, (i, t, s) => {
      const tp = Math.pow(smooth(0, 0.14, t), 0.7) * Math.pow(smooth(1, 0.42, t), 0.8), n = noise2(t * L * 0.55 + sd, s > 0 ? 3 : 9), hw = w * 0.5 * tp * (1 + 0.22 * n), q = Math.abs(s); if (hw < 0.05) return;
      if (q < hw) { const u = q / hw; put(i, -depth * tp * (1 - Math.pow(u, 1.7)) * (1 + 0.1 * n), 1); } else { const e = (q - hw) / (w * 0.75 + 0.35), c = noise2(t * L * 1.4 + sd, s * 1.6) * 0.5 + 0.5; if (e < 2) put(i, depth * 0.15 * tp * Math.exp(-e * e * 2.2) * smooth(0, 0.16, e) * (0.35 + 1.3 * c), clamp(1.05 - e * 0.62 - c * 0.34)); }
    }), 16);
  }
  /** A bowl with a rim, and what it threw out lying in rays round it. */
  crater(x, z, r, depth, { lip = 0.2, rays = 1 } = {}) {
    const sd = x * 0.31 + z * 0.17; return this.open(put => this.strip(x - r * 2.4, z, x + r * 2.4, z, r * 2.4, 0, 1, i => {
      const dx = ((i & (EN - 1)) + 0.5) * EC - HALF - x, dz = ((i >> 11) + 0.5) * EC - HALF - z, l = Math.hypot(dx, dz), a = Math.atan2(dz, dx), R = r * (1 + 0.12 * noise2(Math.cos(a) * 1.7 + sd, Math.sin(a) * 1.7)), u = l / R; if (u > 2.4) return;
      if (u < 1) put(i, -depth * Math.pow(1 - u * u, 1.35) * (1 + 0.08 * noise2(dx * 0.7, dz * 0.7)), 1); else { const e = u - 1, ray = noise2(a * 5 + sd, 4) * 0.5 + 0.5, c = noise2(dx * 0.9, dz * 0.9) * 0.5 + 0.5; put(i, depth * lip * Math.exp(-e * e * 16) * smooth(0, 0.08, e) * (0.5 + c), clamp((1 - e / (0.35 + rays * ray)) * 1.1 - c * 0.35)); }
    }), 16);
  }
  /** A ragged mouthful torn out of the ground. */
  bite(x, z, r, depth) { return this.open(put => this.strip(x - r, z, x + r, z, r, 0, 1, i => { const dx = ((i & (EN - 1)) + 0.5) * EC - HALF - x, dz = ((i >> 11) + 0.5) * EC - HALF - z, u = Math.hypot(dx, dz) / r * (1 + 0.35 * noise2(dx * 1.1 + x, dz * 1.1 + z)); if (u < 1) put(i, -depth * Math.sqrt(1 - u * u), 1); }), 10); }
  /** Bare the ground, and take a little of it away. */
  scour(x, z, r, a, depth = 0) { return this.open(put => this.strip(x - r, z, x + r, z, r, 0, 1, i => { const dx = ((i & (EN - 1)) + 0.5) * EC - HALF - x, dz = ((i >> 11) + 0.5) * EC - HALF - z, u = Math.hypot(dx, dz) / r; if (u >= 1) return; const n = noise2(dx * 0.35 + x, dz * 0.35 + z) * 0.5 + 0.5; put(i, -depth * (1 - u * u) * (0.4 + n * 0.9), clamp(a * (1 - u * u) * 1.4 - n * 0.4)); }), depth > 0.05 ? 8 : 0); }

  /** What grew or stood on ground that is no longer there. */
  unseat(x, z, r) {
    const S = this.sim, D = S.destroy; S.veg.near(x, z, r, o => {
      if (!o.alive || o.felled) return; const dd = this.at(o.x, o.z); if (o.type === 'rock') { if (dd < -0.5) { const b = D.dislodge(o); b?.spin(1.5); } return; }
      if (o.soft) { if (this.bare(o.x, o.z) > 0.42) { o.alive = false; S.phys.log(() => { o.alive = true; }); D.regrow.push({ soft: o, at: S.clock.t + 300 }); S.fx.burst(PT.LEAF, V3(o.x, o.y + o.H * 0.5, o.z), 5, { r: 0.4, speed: 2.4, up: 2, life: 3, size: 0.12, hue: o.hue }); } return; }
      if (dd < -0.6 && !o.elder) D.fell(o, V3(rand() - 0.5, 0, rand() - 0.5), 1.2, 0);
    });
    S.phys.near(V3(x, S.terrain.height(x, z), z), r + 1, b => { if (b.fixed && b.wall && this.at(b.p.x, b.p.z) < -0.7) { b.release(); b.setVel(V3(0, -0.5, 0)); } });
  }

  // --- what gravity does with it --------------------------------------------------------------------
  /** Steepest slope this ground holds. */
  hold(x, z) { const T = this.sim.terrain, i = T.idx(x, z) * 4, b = T.bio; return b[i] * 0.95 + b[i + 1] * 1.05 + b[i + 2] * 0.8 + b[i + 3] * 1.25; }
  slide(rew) {
    const { d, f, mark, list } = this, S = this.sim, cap = S.mobile ? 7000 : 16000; if (!list.length || rew) return; const next = [], mv = []; let shown = 0, sum = 0, mx = 0, mz = 0, start = list.length > cap ? (this.off = ((this.off || 0) + cap) % list.length) : 0, n = Math.min(cap, list.length);
    for (let q = 0; q < list.length; q++) {
      const i = list[(q + start) % list.length]; if (q >= n) { next.push(i); continue; } const life = mark[i]; if (rand() < 0.45) { next.push(i); continue; }
      const x = ((i & (EN - 1)) + 0.5) * EC - HALF, z = ((i >> 11) + 0.5) * EC - HALF, B = this.base(i), h = B + d[i], hold = this.hold(x, z); let best = 0, to = -1; for (let k = 0; k < 8; k++) { const j = i + OFF[k]; if (j < 0 || j >= EN * EN) continue; const b = this.base(j), ex = h - b - d[j] - Math.max(hold * DIST[k], B - b + 0.03); if (ex > best * 1.0001) { best = ex; to = j; } }
      if (best > 0.05) {
        // walls stand for a moment, then a bite of them goes
        const m = Math.min(best * 0.5, 0.12 + best * 0.3); mv.push(i, to, m, f[i], f[to]); d[i] -= m; d[to] += m; f[i] = Math.max(f[i], Math.min(255, f[i] + m * 420)); f[to] = Math.max(f[to], Math.min(255, 90 + m * 500)); this.touch(i); this.touch(to); this.used[((to >> 11) >> 6) * TN + ((to & (EN - 1)) >> 6)] = 1; sum += m; mx += x * m; mz += z * m;
        if (mark[to] < 12) { if (!mark[to]) next.push(to); mark[to] = 12; } for (let k = 0; k < 4; k++) { const j = i + OFF[k]; if (!mark[j]) { mark[j] = 6; next.push(j); } } mark[i] = 14; next.push(i);
        if (shown < 5 && m > 0.1 && rand() < 0.03) { shown++; const p = V3(x, h, z); S.fx.emit(PT.DUST, p, V3((rand() - 0.5) * 1.4, 0.7 + rand() * 0.8, (rand() - 0.5) * 1.4), 1.6 + rand(), 0.5 + rand() * 0.6); if (rand() < 0.4) { const j = to, q = V3(((j & (EN - 1)) + 0.5) * EC - HALF - x, 0, ((j >> 11) + 0.5) * EC - HALF - z).normalize(); S.fx.emit(PT.CHIP, p, q.multiplyScalar(1.6 + rand() * 2).setY(0.6), 1.4, 0.05 + rand() * 0.08, 0.9); } }
      } else if (life > 5) { mark[i] = life - 5; next.push(i); } else mark[i] = 0; // it holds; if a neighbour goes it will be asked again
    }
    this.list = next; if (mv.length) { const r = Float32Array.from(mv); S.phys.log(() => { for (let k = r.length - 5; k >= 0; k -= 5) { const i = r[k], j = r[k + 1]; d[i] += r[k + 2]; d[j] -= r[k + 2]; f[i] = r[k + 3]; f[j] = r[k + 4]; this.touch(i); this.touch(j); } }); }
    if (sum > 1.2 && (this.sndT || 0) < S.time) { this.sndT = S.time + 0.35; const x = mx / sum, z = mz / sum; S.audio?.at('dig', V3(x, S.terrain.height(x, z), z), clamp(sum * 0.05, 0.1, 0.8)); }
  }
  /** Far behind you, or in a time-lapse, the land closes again. */
  heal(dt) {
    const S = this.sim, t = S.clock.t; for (let k = this.scars.length - 1; k >= 0; k--) { const s = this.scars[k]; if (S.clock.rate < 0) { if (t < s.t) this.scars.splice(k, 1); s.on = false; continue; } if (t < s.at || S.clock.rate < 3 && !s.on && Math.hypot(s.x - S.focus.x, s.z - S.focus.z) < s.r + 95) continue;
      if (!s.on) { s.on = true; s.cells = []; this.strip(s.x - s.r, s.z, s.x + s.r, s.z, s.r, 0, 1, i => { if (this.d[i] || this.f[i]) s.cells.push(i); }); this.open(put => { for (const i of s.cells) put(i, 0, 1e-6); }, 0); s.tt = 0; }
      if ((s.tt -= dt) > 0) continue; s.tt = 0.25; let left = 0; for (const i of s.cells) { const v = this.d[i] *= 0.9; if (Math.abs(v) < 0.02) this.d[i] = 0; else left++; this.f[i] = Math.max(0, this.f[i] - 12); if (this.f[i]) left++; this.touch(i); } if (!left) this.scars.splice(k, 1); }
  }
  /** Remember a place to be healed later. */
  scar(x, z, r) { this.scars.push({ x, z, r, t: this.sim.clock.t, at: this.sim.clock.t + 420 }); if (this.scars.length > 60) this.scars.shift(); }

  tick(dt) {
    const S = this.sim, rew = S.clock.rate < 0; if (S.clock.rate > 0) { this.acc += Math.min(dt * S.clock.rate, 0.1); if (this.acc > 0.05) { this.acc = 0; this.slide(rew); } } if (this.scars.length) this.heal(dt);
    this.jobs = this.jobs.filter(j => S.clock.rate > 0 ? j(dt * Math.min(S.clock.rate, 4)) !== false : true);
    if (this.up.size) this.upload(S.mobile ? 6 : 12);
  }
  upload(n) {
    // Straight to the texture: the renderer's own copy first asks the driver five questions, and on a phone every answer is a wait for the graphics chip.
    const g = this.R.gl, gl = g.getContext(), { d, f, buf } = this; g.state.activeTexture(gl.TEXTURE0); g.state.bindTexture(gl.TEXTURE_2D, g.properties.get(this.rt.texture).__webglTexture); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    for (const t of this.up) {
      if (!n--) break; this.up.delete(t); const x0 = (t % TN) * T, z0 = (t / TN | 0) * T; let lo = 0; for (let z = 0, o = 0; z < T; z++) { let i = (z0 + z) * EN + x0; for (let x = 0; x < T; x++, i++, o += 2) { buf[o] = d[i] ? half(d[i]) : 0; buf[o + 1] = f[i] ? half(f[i] / 255) : 0; if (d[i] < lo) lo = d[i]; } }
      gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, z0, T, T, gl.RG, gl.HALF_FLOAT, buf); this.S = this.sim; this.sim.tmesh?.dug(t % TN, t / TN | 0, lo); if (!this.col.has(t)) this.col.set(t, (this.built.get(t) ?? -9) + (this.sim.mobile ? 0.5 : 0.3));
    }
    // The solver gets the new shape a few times a second, at half the detail: things lie on it just as well, and four times fewer triangles have to be tried.
    let k = this.sim.mobile ? 2 : 4; for (const [t, at] of this.col) { if (!k) break; if (this.sim.time < at) continue; this.col.delete(t); this.built.set(t, this.sim.time); this.sim.phys.tile(t % TN, t / TN | 0, 32); k--; }
  }
}
export const TILES = TN, TILE_SIZE = SIZE;
void lerp; void TAU; void UP; void RAPIER;
