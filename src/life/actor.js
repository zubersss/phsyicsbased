// Everything alive shares this: walking on uneven ground, being thrown by the same fields as the props,
// stasis, water, being carried, and remembering where they have been for the rewind.
import * as THREE from 'three';
import { V3, clamp, damp, dampAngle, wrapAngle, rand, TAU } from '../core/util.js';
import { PT } from '../render/particles.js';
import { Tape } from '../physics/tape.js';
import { EDGE } from '../world/shape.js';

const w = V3(), a = V3(), c = V3(), HZ = 8, _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _n = new THREE.Matrix4(); let uid = 1;
export class Actor {
  constructor(sim, p, o = {}) {
    Object.assign(this, { sim, id: uid++, p: p.clone(), v: V3(), want: V3(), yaw: rand() * TAU, size: 1, sturdy: 13, mass: 50, seed: rand(), phase: rand() * TAU, stun: 0, dazed: 0, held: false, tumbling: false, spin: 0, roll: 0, pitch: 0, lt: rand() * 100, ts: 1, h: new Tape(), hT: rand() / HZ, shock: 0, fear: 0, swim: false, floor: null, turn: 5 }, o); this.home = p.clone();
  }
  get busy() { return this.tumbling || this.held || this.stun > 0; }
  dist(q) { return Math.hypot(this.p.x - q.x, this.p.z - q.z); }
  fling(v) { this.v.add(v); this.tumbling = true; this.spin = (rand() - 0.5) * 9; this.stun = Math.max(this.stun, 0.6); this.onHurt?.(); }
  hold(on) { this.held = on; if (on) { this.tumbling = false; this.onGrab?.(); } else { this.tumbling = true; this.stun = 0.5; } }
  zap(power) { this.shock = 1.4; this.stun = Math.max(this.stun, 1.6 + power * 1.8); this.fling(V3((rand() - 0.5) * 3, 3.5, (rand() - 0.5) * 3)); this.onZap?.(); }
  /** Cut in two along a plane. The parts fall, come apart into light, and some time later the creature is itself again. */
  sever(n, o, push) {
    if (this.cut || this.pocket || this.inside || this.gone) return false; const S = this.sim, mid = V3(this.p.x, this.p.y + this.size * 0.5, this.p.z), off = clamp(n.dot(V3().subVectors(o, mid)), -this.size * 0.42, this.size * 0.42), N = n.y < 0 ? n.clone().negate() : n.clone(), lean = Math.hypot(N.x, N.z), level = lean < 0.15 && !push, O = mid.clone().addScaledVector(n, off), fall = V3(N.x, 0, N.z); if (fall.lengthSq() < 0.01) fall.copy(push || V3(rand() - 0.5, 0, rand() - 0.5)).setY(0); fall.normalize();
    this.drop?.(); this.held = false; this.tumbling = false; this.halt(); this.cut = { n: N, o: O, t: 0, di: 0, parts: [1, -1].map(k => { const at = O.clone().addScaledVector(N, k * this.size * 0.24), dir = fall.clone().multiplyScalar(k); return { k, c: at, x: V3(), v: V3().addScaledVector(push || dir, 0.05), go: k > 0 && N.y > 0.12 ? V3(N.x * N.y, N.y * N.y - 1, N.z * N.y).normalize() : null, s: 0.15, ax: V3().crossVectors(V3(0, 1, 0), dir).normalize(), an: 0, w: k > 0 ? 0.5 : 0.1, wait: (level ? 1.3 : 0.3) + (k > 0 ? 0 : 0.75), lean, G: new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]) }; }) };
    S.fx.burst(PT.VOID, O, 26, { r: this.size * 0.25, speed: 3, life: 0.9, size: 0.045 }); S.fx.burst(PT.CHRONO, O, 14, { r: this.size * 0.2, speed: 2, up: 1, life: 1.4, size: 0.04 }); S.phys.log(() => { this.cut = null; this.gone = false; if (this.away) { this.away = 0; this.inside = false; } }); return true;
  }
  /** Out of the world until a given time. */
  vanish(until) { this.drop?.(); this.gone = true; this.tumbling = false; this.v.set(0, 0, 0); if (this.d) { this.inside = true; this.away = until; } else this.back = until; this.sim.phys.log(() => { this.gone = false; if (this.d) this.inside = false; this.away = 0; }); }
  /** The two parts, until they are gone. Returns false when it is over. */
  parted(dt) {
    const S = this.sim, K = this.cut, T = S.terrain, F = S.fields; dt = Math.min(dt, 0.05); K.t += dt; K.di = clamp((K.t - 2.7) / 1.7); const m = _m, r = this.size * 0.15;
    for (const P of K.parts) { P.wait -= dt; if (P.wait > 0) continue; if (P.go) { P.s += dt * (9.81 * P.lean * 0.8 + 0.8); P.x.addScaledVector(P.go, P.s * dt); if (P.x.length() < this.size * 0.2) { m.makeTranslation(P.x.x, P.x.y, P.x.z); P.G.set(m.elements); continue; } P.v.copy(P.go).multiplyScalar(P.s); P.go = null; } const q = c.copy(P.c).add(P.x), g = F.list.length ? F.accelAt(q, a) : (a.set(0, 0, 0), 1); if (F.list.length) { F.windAt(q, w); if (w.length() > 9) P.v.addScaledVector(w.sub(P.v), dt * 0.9); } P.v.addScaledVector(a, dt); P.v.y -= 9.81 * g * dt; P.x.addScaledVector(P.v, dt); if (Math.abs(P.an) < 1.5) { P.w += dt * (P.k > 0 ? 5 : 4); P.an += P.w * dt; } const low = Math.max(T.height(P.c.x + P.x.x, P.c.z + P.x.z), T.waterLevel(P.c.x + P.x.x, P.c.z + P.x.z) - 0.1), up = P.c.y + P.x.y - r - (1 - Math.min(1, Math.abs(P.an) / 1.5)) * this.size * 0.1; if (up < low) { P.x.y += low - up; if (P.v.y < -4) S.audio?.at('thud', q, 0.15); P.v.y = 0; P.v.x *= Math.exp(-dt * 6); P.v.z *= Math.exp(-dt * 6); } _q.setFromAxisAngle(P.ax, P.an); m.makeRotationFromQuaternion(_q); m.setPosition(P.c.x + P.x.x, P.c.y + P.x.y, P.c.z + P.x.z).multiply(_n.makeTranslation(-P.c.x, -P.c.y, -P.c.z)); P.G.set(m.elements); if (K.di > 0 && rand() < dt * 40) S.fx.emit(rand() < 0.5 ? PT.CHRONO : PT.PETAL, V3(q.x + (rand() - 0.5) * this.size * 0.5, P.c.y + P.x.y, q.z + (rand() - 0.5) * this.size * 0.5), V3((rand() - 0.5) * 0.5, 1.2 + rand(), (rand() - 0.5) * 0.5), 1.8, 0.05); }
    return K.t < 4.6;
  }
  scare(p, t) { this.scareP = p.clone(); this.scareT = Math.max(this.scareT || 0, t); }

  /** Move by one frame. Steering code sets `want` (horizontal velocity) first. */
  body(dt) {
    const S = this.sim, F = S.fields, T = S.terrain, p = this.p, v = this.v; const mid = c.set(p.x, p.y + this.size * 0.5, p.z); this.ts = F.list.length ? F.timeAt(mid) : 1; const h = dt * this.ts; this.lt += h; if (this.ts < 0.1) return; this.shock = Math.max(0, this.shock - h); this.stun = Math.max(0, this.stun - h);
    if (this.shock > 0 && rand() < h * 14) S.fx.burst(PT.SPARK, mid, 1, { r: this.size * 0.5, speed: 3, life: 0.4, size: 0.016 }); if (this.held) { this.roll = Math.sin(this.lt * 2.1) * 0.4; this.pitch = Math.sin(this.lt * 1.7) * 0.3; this.phase += h * 7; return; }
    let g = 1, ws = 0; if (F.list.length) { F.windAt(mid, w); g = F.accelAt(mid, a); ws = Math.hypot(w.x, w.z) + Math.max(0, w.y); this.load = Math.max(0, -a.y / 9.81); if (!this.tumbling && (ws > this.sturdy || g < 0.55 || Math.hypot(a.x, Math.max(0, a.y), a.z) > 5.5)) { this.tumbling = true; this.spin = (rand() - 0.5) * 5; this.onLift?.(); } } else { w.copy(F.wind); a.set(0, 0, 0); this.load = 0; }
    const wl = T.waterLevel(p.x, p.z), ice = T.isIce?.(p.x, p.z);
    if (this.tumbling) {
      const k = 1 - Math.exp(-h * (ws > 4 ? 26 / Math.sqrt(this.mass) * 0.18 * Math.min(2, ws / 14) : 0.12)); v.x += (w.x - v.x) * k; v.y += (w.y - v.y) * k * (ws > 4 ? 1 : 0.2); v.z += (w.z - v.z) * k; v.addScaledVector(a, h); v.y -= 9.81 * g * h; if (g < 0.3) v.multiplyScalar(Math.exp(-h * 0.7)); const l = v.length(); if (l > 45) v.multiplyScalar(45 / l); p.addScaledVector(v, h); this.roll += this.spin * h; this.pitch += this.spin * 0.6 * h; const f = this.floor ? this.floor(p.x, p.z) : Math.max(T.height(p.x, p.z), ice ? wl : -99);
      if (!ice && wl > f + 0.4 && p.y < wl - this.size * 0.3) { if (v.y < -4) S.splash(p, this.size, 1.4); v.multiplyScalar(Math.exp(-h * 3)); v.y += 14 * h; this.spin *= 0.9; if (this.stun <= 0 && ws < 6) this.recover(); }
      else if (p.y <= f) { p.y = f; if (v.y < -3) { S.audio?.at('thud', p, 0.2); if (v.y < -7) S.fx.burst(PT.DUST, p, 4, { r: 0.4, speed: 1.5, life: 1, size: 0.4 }); this.onLand?.(-v.y); } v.y = v.y < -3 ? -v.y * 0.28 : 0; v.x *= Math.exp(-h * 5); v.z *= Math.exp(-h * 5); this.spin *= Math.exp(-h * 6); if (Math.hypot(v.x, v.z) < 1.2 && Math.abs(v.y) < 0.6 && ws < this.sturdy * 0.7 && g > 0.7) { this.lay = (this.lay || 0) + h; if (this.lay > 0.35 && this.stun <= 0) this.recover(); } }
      S.obstacles.length && this.block(); return;
    }
    const gy = this.floor ? this.floor(p.x, p.z) : Math.max(T.height(p.x, p.z), ice ? wl : -99);
    this.roll = damp(this.roll, 0, 8, h); this.pitch = damp(this.pitch, 0, 8, h); const depth = ice ? -1 : wl - gy; this.swim = depth > this.size * 0.55; const k = (this.swim ? 0.5 : 1) / (1 + (this.load || 0) * 0.9); if (this.load > 1.5) { this.pitch = damp(this.pitch, 0, 8, h); this.roll = damp(this.roll, 1.35 * (this.seed > 0.5 ? 1 : -1) * clamp(this.load - 1), 5, h); if (this.load > 2.2) this.stun = Math.max(this.stun, 0.3); } v.x = damp(v.x, this.want.x * k, this.turn + 2, h); v.z = damp(v.z, this.want.z * k, this.turn + 2, h); if (ws > 5 && F.list.length) { v.x += w.x * h * 0.5; v.z += w.z * h * 0.5; } const sp = Math.hypot(v.x, v.z);
    p.x = clamp(p.x + v.x * h, 12 - EDGE, EDGE - 12); p.z = clamp(p.z + v.z * h, 12 - EDGE, EDGE - 12); this.block(); const y = this.floor ? this.floor(p.x, p.z) : Math.max(T.height(p.x, p.z), ice ? T.waterLevel(p.x, p.z) : -99), ty = this.swim ? wl - this.size * 0.42 : y; if (p.y > ty + 0.9) { this.tumbling = true; this.spin = 0; this.stun = 0; this.lay = 0.3; } else p.y = damp(p.y, ty, 16, h); if (p.y < y) p.y = y; if (sp > 0.25) this.yaw = dampAngle(this.yaw, Math.atan2(v.x, v.z), this.turn, h); this.speed = sp; if (this.swim && sp > 0.4 && rand() < h * 2.5) S.water.splash(p, 0.5, -0.2);
  }
  recover() { this.tumbling = false; this.lay = 0; this.spin = 0; this.roll = wrapAngle(this.roll) * 0.6; this.pitch = wrapAngle(this.pitch) * 0.6; this.v.y = 0; this.onRecover?.(); }
  /** Shoulder room: nobody stands inside anybody else. */
  room(list) { for (const o of list) { if (o === this || o.inside || o.gone || o.tumbling || o.fly) continue; const dx = this.p.x - o.p.x, dz = this.p.z - o.p.z, r = (this.size + o.size) * 0.21, d2 = dx * dx + dz * dz; if (d2 > r * r || Math.abs(this.p.y - o.p.y) > 1.2) continue; const d = Math.sqrt(d2) || 0.01, k = (r - d) * 0.35 / d; this.p.x += (dx || (this.seed - 0.5) * 0.02) * k; this.p.z += (dz || 0.01) * k; } }
  /** Slide around trunks, boulders and buildings. */
  block() {
    const p = this.p, R = this.size * 0.28 + 0.1, S = this.sim;
    S.veg.near(p.x, p.z, 4.5, t => {
      if (!t.alive || t.soft || t.felled || t.type === 'tree' && p.y > t.y + t.H * 0.7 || t.type === 'rock' && (t.s < 0.7 || p.y > t.y + t.H * 0.5)) return;
      const r = (t.type === 'rock' ? t.R * 0.85 : t.R) + R, dx = p.x - t.x, dz = p.z - t.z;
      if (Math.abs(dx) >= r || Math.abs(dz) >= r) return;
      const d = Math.hypot(dx, dz);
      if (d < r && d > 1e-3) { p.x = t.x + dx / d * r; p.z = t.z + dz / d * r; }
    });
    if (this.ghost) return;
    for (const o of S.obstacles) {
      if (o[3] && o[3].down > 3) continue;
      const dx = p.x - o[0], dz = p.z - o[1], r = o[2] + R;
      if (Math.abs(dx) >= r || Math.abs(dz) >= r) continue;
      const d = Math.hypot(dx, dz);
      if (d < r && d > 1e-3 && p.y < S.terrain.height(o[0], o[1]) + 4) { p.x = o[0] + dx / d * r; p.z = o[1] + dz / d * r; }
    }
  }
  /** Heading for a point, with a feeler that bends the way around water and cliffs. */
  steer(q, sp, avoid = true) {
    let dx = q.x - this.p.x, dz = q.z - this.p.z; const d = Math.hypot(dx, dz) || 1; dx /= d; dz /= d; const T = this.sim.terrain; if (avoid && d > 2) { const L = Math.min(d, 2.5 + sp * 0.8), bad = (x, z) => { const X = this.p.x + x * L, Z = this.p.z + z * L; return !this.wet && T.depth(X, Z) > this.size * 0.45 && !T.isIce(X, Z) || T.slope(X, Z) < 0.62; }; if (bad(dx, dz)) for (const t of [0.6, -0.6, 1.2, -1.2, 1.9, -1.9, 2.6]) { const s = this.seed > 0.5 ? t : -t, x = dx * Math.cos(s) - dz * Math.sin(s), z = dx * Math.sin(s) + dz * Math.cos(s); if (!bad(x, z)) { dx = x; dz = z; break; } } }
    this.want.set(dx * sp, 0, dz * sp); return d;
  }
  halt() { this.want.set(0, 0, 0); }
  // --- the tape
  record(dt) { this.hT += dt; if (this.hT < 1 / HZ) return; this.hT = 0; const v = this._v ||= new Array(8); v[0] = this.p.x; v[1] = this.p.y; v[2] = this.p.z; v[3] = this.yaw; v[4] = this.phase; v[5] = this.roll; v[6] = this.pitch; v[7] = this.lt; const L = this.h.s[this.h.s.length - 1]; if (L) v[3] = this.yaw = L[4] + wrapAngle(this.yaw - L[4]); this.h.push(this.sim.clock.t, v); }
  replay() { const s = this.h.back(this.sim.clock.t); if (!s) return; this.p.set(s[0], s[1], s[2]); this.yaw = s[3]; this.phase = s[4]; this.roll = s[5]; this.pitch = s[6]; this.lt = s[7]; this.v.set(0, 0, 0); this.rewound = true; }
  /** Root transform for the skeleton: position, heading, slope, tumble. */
  root(m, scale, lift = 0) { const T = this.sim.terrain, p = this.p; let px = this.pitch, rz = this.roll; if (!this.tumbling && !this.held && !this.swim && this.slopes) { const n = T.normal(p.x, p.z, this._n ||= V3()), s = Math.sin(this.yaw), k = Math.cos(this.yaw), f = Math.atan2(-(n.x * s + n.z * k), n.y); this.sl = damp(this.sl || 0, clamp(-f, -0.6, 0.6), 0.2, 1); px += this.sl; } const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw), cx = Math.cos(px), sx = Math.sin(px), cz = Math.cos(rz), sz = Math.sin(rz); m[0] = (cy * cz + sy * sx * sz) * scale; m[1] = (sy * sx * cz - cy * sz) * scale; m[2] = sy * cx * scale; m[4] = cx * sz * scale; m[5] = cx * cz * scale; m[6] = -sx * scale; m[8] = (cy * sx * sz - sy * cz) * scale; m[9] = (sy * sz + cy * sx * cz) * scale; m[10] = cy * cx * scale; const o = (this.tumbling || this.held ? this.size * 0.5 : 0); m[3] = p.x - m[1] / scale * o; m[7] = p.y + o - m[5] / scale * o + lift; m[11] = p.z - m[9] / scale * o; if (this.pocket) { const g = this.pocket.elements, a = m.slice(); for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) m[r * 4 + c] = g[r] * a[c] + g[4 + r] * a[4 + c] + g[8 + r] * a[8 + c] + (c === 3 ? g[12 + r] : 0); } return m; }
}
