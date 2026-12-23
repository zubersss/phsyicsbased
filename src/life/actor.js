// Everything alive shares this: walking on uneven ground, being thrown by the same fields as the props,
// stasis, portals, water, being carried, and remembering the last fourteen seconds for the rewind.
import { V3, clamp, damp, dampAngle, wrapAngle, rand, TAU } from '../core/util.js';
import { PT } from '../render/particles.js';

const w = V3(), a = V3(), c = V3(), HZ = 8, LEN = 14 * HZ; let uid = 1;
export class Actor {
  constructor(sim, p, o = {}) {
    Object.assign(this, { sim, id: uid++, p: p.clone(), v: V3(), want: V3(), yaw: rand() * TAU, size: 1, sturdy: 13, mass: 50, seed: rand(), phase: rand() * TAU, stun: 0, dazed: 0, held: false, tumbling: false, spin: 0, roll: 0, pitch: 0, lt: rand() * 100, ts: 1, h: [], hT: rand() / HZ, shock: 0, fear: 0, swim: false, floor: null, turn: 5 }, o); this.home = p.clone();
  }
  get busy() { return this.tumbling || this.held || this.stun > 0; }
  dist(q) { return Math.hypot(this.p.x - q.x, this.p.z - q.z); }
  fling(v) { this.v.add(v); this.tumbling = true; this.spin = (rand() - 0.5) * 9; this.stun = Math.max(this.stun, 0.6); this.onHurt?.(); }
  hold(on) { this.held = on; if (on) { this.tumbling = false; this.onGrab?.(); } else { this.tumbling = true; this.stun = 0.5; } }
  zap(power) { this.shock = 1.4; this.stun = Math.max(this.stun, 1.6 + power * 1.8); this.fling(V3((rand() - 0.5) * 3, 3.5, (rand() - 0.5) * 3)); this.onZap?.(); }
  scare(p, t) { this.scareP = p.clone(); this.scareT = Math.max(this.scareT || 0, t); }

  /** Move by one frame. Steering code sets `want` (horizontal velocity) first. */
  body(dt) {
    const S = this.sim, F = S.fields, T = S.terrain, p = this.p, v = this.v; const mid = c.set(p.x, p.y + this.size * 0.5, p.z); this.ts = F.list.length ? F.timeAt(mid) : 1; const h = dt * this.ts; this.lt += h; if (this.ts < 0.1) return; this.shock = Math.max(0, this.shock - h); this.stun = Math.max(0, this.stun - h);
    if (this.shock > 0 && rand() < h * 14) S.fx.burst(PT.SPARK, mid, 1, { r: this.size * 0.5, speed: 3, life: 0.4, size: 0.016 }); if (this.held) { this.roll = Math.sin(this.lt * 2.1) * 0.4; this.pitch = Math.sin(this.lt * 1.7) * 0.3; this.phase += h * 7; return; }
    let g = 1, ws = 0; if (F.list.length) { F.windAt(mid, w); g = F.accelAt(mid, a); ws = Math.hypot(w.x, w.z) + Math.max(0, w.y); if (!this.tumbling && (ws > this.sturdy || g < 0.55 || a.lengthSq() > 30)) { this.tumbling = true; this.spin = (rand() - 0.5) * 5; this.onLift?.(); } } else { w.copy(F.wind); a.set(0, 0, 0); }
    const wl = T.waterLevel(p.x, p.z), ice = T.isIce?.(p.x, p.z), gy = this.floor ? this.floor(p.x, p.z) : Math.max(T.height(p.x, p.z), ice ? wl : -99);
    if (this.tumbling) {
      const k = 1 - Math.exp(-h * (ws > 4 ? 26 / Math.sqrt(this.mass) * 0.18 * Math.min(2, ws / 14) : 0.12)); v.x += (w.x - v.x) * k; v.y += (w.y - v.y) * k * (ws > 4 ? 1 : 0.2); v.z += (w.z - v.z) * k; v.addScaledVector(a, h); v.y -= 9.81 * g * h; if (g < 0.3) v.multiplyScalar(Math.exp(-h * 0.7)); const l = v.length(); if (l > 45) v.multiplyScalar(45 / l); const P = S.magic.entering(mid, v, 0.3); if (P) this.hop(P); p.addScaledVector(v, h); this.roll += this.spin * h; this.pitch += this.spin * 0.6 * h; const f = this.floor ? this.floor(p.x, p.z) : Math.max(T.height(p.x, p.z), ice ? wl : -99);
      if (!ice && wl > f + 0.4 && p.y < wl - this.size * 0.3) { if (v.y < -4) S.splash(p, this.size, 1.4); v.multiplyScalar(Math.exp(-h * 3)); v.y += 14 * h; this.spin *= 0.9; if (this.stun <= 0 && ws < 6) this.recover(); }
      else if (p.y <= f) { p.y = f; if (v.y < -3) { S.audio?.at('thud', p, 0.2); if (v.y < -7) S.fx.burst(PT.DUST, p, 4, { r: 0.4, speed: 1.5, life: 1, size: 0.4 }); this.onLand?.(-v.y); } v.y = v.y < -3 ? -v.y * 0.28 : 0; v.x *= Math.exp(-h * 5); v.z *= Math.exp(-h * 5); this.spin *= Math.exp(-h * 6); if (Math.hypot(v.x, v.z) < 1.2 && Math.abs(v.y) < 0.6 && ws < this.sturdy * 0.7 && g > 0.7) { this.lay = (this.lay || 0) + h; if (this.lay > 0.35 && this.stun <= 0) this.recover(); } }
      S.obstacles.length && this.block(); return;
    }
    this.roll = damp(this.roll, 0, 8, h); this.pitch = damp(this.pitch, 0, 8, h); const depth = ice ? -1 : wl - gy; this.swim = depth > this.size * 0.55; const k = this.swim ? 0.5 : 1; v.x = damp(v.x, this.want.x * k, this.turn + 2, h); v.z = damp(v.z, this.want.z * k, this.turn + 2, h); if (ws > 5 && F.list.length) { v.x += w.x * h * 0.5; v.z += w.z * h * 0.5; } const sp = Math.hypot(v.x, v.z); const P = sp > 0.3 && S.magic.portals[0]?.out ? S.magic.entering(mid, v, 0.25) : null; if (P) this.hop(P);
    p.x = clamp(p.x + v.x * h, -392, 392); p.z = clamp(p.z + v.z * h, -392, 392); this.block(); const y = this.floor ? this.floor(p.x, p.z) : Math.max(T.height(p.x, p.z), ice ? T.waterLevel(p.x, p.z) : -99), ty = this.swim ? wl - this.size * 0.42 : y; if (p.y > ty + 0.9) { this.tumbling = true; this.spin = 0; this.stun = 0; this.lay = 0.3; } else p.y = damp(p.y, ty, 16, h); if (p.y < y) p.y = y; if (sp > 0.25) this.yaw = dampAngle(this.yaw, Math.atan2(v.x, v.z), this.turn, h); this.speed = sp; if (this.swim && sp > 0.4 && rand() < h * 2.5) S.water.splash(p, 0.5, -0.2);
  }
  recover() { this.tumbling = false; this.lay = 0; this.spin = 0; this.roll = wrapAngle(this.roll) * 0.6; this.pitch = wrapAngle(this.pitch) * 0.6; this.v.y = 0; this.onRecover?.(); }
  hop(P) { const t = this.sim.magic.through(P, V3(this.p.x, this.p.y + this.size * 0.5, this.p.z), this.v); this.p.copy(t.p); this.p.y -= this.size * 0.5; this.v.copy(t.v); this.yaw = Math.atan2(t.v.x, t.v.z); this.tumbling = true; this.stun = 0; this.spin = 0; this.path = null; this.sim.magic.zip(P); this.sim.note('passersby'); }
  /** Shoulder room: nobody stands inside anybody else. */
  room(list) { for (const o of list) { if (o === this || o.inside || o.gone || o.tumbling || o.fly) continue; const dx = this.p.x - o.p.x, dz = this.p.z - o.p.z, r = (this.size + o.size) * 0.21, d2 = dx * dx + dz * dz; if (d2 > r * r || Math.abs(this.p.y - o.p.y) > 1.2) continue; const d = Math.sqrt(d2) || 0.01, k = (r - d) * 0.35 / d; this.p.x += (dx || (this.seed - 0.5) * 0.02) * k; this.p.z += (dz || 0.01) * k; } }
  /** Slide around trunks, boulders and buildings. */
  block() { const p = this.p, R = this.size * 0.28 + 0.1, S = this.sim; S.veg.near(p.x, p.z, 4.5, t => { if (!t.alive || t.soft || t.felled || t.type === 'tree' && p.y > t.y + t.H * 0.7 || t.type === 'rock' && (t.s < 0.7 || p.y > t.y + t.H * 0.5)) return; const r = (t.type === 'rock' ? t.R * 0.85 : t.R) + R, dx = p.x - t.x, dz = p.z - t.z, d = Math.hypot(dx, dz); if (d < r && d > 1e-3) { p.x = t.x + dx / d * r; p.z = t.z + dz / d * r; } }); if (this.ghost) return; for (const o of S.obstacles) { if (o[3] && o[3].down > 3) continue; const dx = p.x - o[0], dz = p.z - o[1], r = o[2] + R, d = Math.hypot(dx, dz); if (d < r && d > 1e-3 && p.y < S.terrain.height(o[0], o[1]) + 4) { p.x = o[0] + dx / d * r; p.z = o[1] + dz / d * r; } } }
  /** Heading for a point, with a feeler that bends the way around water and cliffs. */
  steer(q, sp, avoid = true) {
    let dx = q.x - this.p.x, dz = q.z - this.p.z; const d = Math.hypot(dx, dz) || 1; dx /= d; dz /= d; const T = this.sim.terrain; if (avoid && d > 2) { const L = Math.min(d, 2.5 + sp * 0.8), bad = (x, z) => { const X = this.p.x + x * L, Z = this.p.z + z * L; return !this.wet && T.depth(X, Z) > this.size * 0.45 && !T.isIce(X, Z) || T.slope(X, Z) < 0.62; }; if (bad(dx, dz)) for (const t of [0.6, -0.6, 1.2, -1.2, 1.9, -1.9, 2.6]) { const s = this.seed > 0.5 ? t : -t, x = dx * Math.cos(s) - dz * Math.sin(s), z = dx * Math.sin(s) + dz * Math.cos(s); if (!bad(x, z)) { dx = x; dz = z; break; } } }
    this.want.set(dx * sp, 0, dz * sp); return d;
  }
  halt() { this.want.set(0, 0, 0); }
  // --- the tape
  record(dt) { this.hT += dt; if (this.hT < 1 / HZ) return; this.hT = 0; this.h.push([this.p.x, this.p.y, this.p.z, this.yaw, this.phase, this.roll, this.pitch, this.lt]); if (this.h.length > LEN) this.h.shift(); }
  replay(dt, k) { this.hT += dt * k; const s = this.h[this.h.length - 1]; if (!s) return; const f = Math.min(1, dt * k * HZ * 1.1); this.p.x += (s[0] - this.p.x) * f; this.p.y += (s[1] - this.p.y) * f; this.p.z += (s[2] - this.p.z) * f; this.yaw += wrapAngle(s[3] - this.yaw) * f; this.phase += (s[4] - this.phase) * f; this.roll += (s[5] - this.roll) * f; this.pitch += (s[6] - this.pitch) * f; this.lt += (s[7] - this.lt) * f; this.v.set(0, 0, 0); while (this.hT > 1 / HZ) { this.hT -= 1 / HZ; if (this.h.length > 1) this.h.pop(); } this.rewound = true; }
  /** Root transform for the skeleton: position, heading, slope, tumble. */
  root(m, scale, lift = 0) { const T = this.sim.terrain, p = this.p; let px = this.pitch, rz = this.roll; if (!this.tumbling && !this.held && !this.swim && this.slopes) { const n = T.normal(p.x, p.z, this._n ||= V3()), s = Math.sin(this.yaw), k = Math.cos(this.yaw), f = Math.atan2(-(n.x * s + n.z * k), n.y); this.sl = damp(this.sl || 0, clamp(-f, -0.6, 0.6), 0.2, 1); px += this.sl; } const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw), cx = Math.cos(px), sx = Math.sin(px), cz = Math.cos(rz), sz = Math.sin(rz); m[0] = (cy * cz + sy * sx * sz) * scale; m[1] = (sy * sx * cz - cy * sz) * scale; m[2] = sy * cx * scale; m[4] = cx * sz * scale; m[5] = cx * cz * scale; m[6] = -sx * scale; m[8] = (cy * sx * sz - sy * cz) * scale; m[9] = (sy * sz + cy * sx * cz) * scale; m[10] = cy * cx * scale; const o = (this.tumbling || this.held ? this.size * 0.5 : 0); m[3] = p.x - m[1] / scale * o; m[7] = p.y + o - m[5] / scale * o + lift; m[11] = p.z - m[9] / scale * o; return m; }
}
