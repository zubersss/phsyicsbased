// The courier's cart and the horse in front of it. The cart is a body like any other: it rolls because it is pulled,
// and it can be lifted, burnt, crushed or cut in two. When the shafts break free the horse is loose, and bolts.
import * as THREE from 'three';
import { V3, clamp, damp, rand, wrapAngle, TAU } from '../core/util.js';
import { PT } from '../render/particles.js';

const nn = V3(), up = V3(), fw = V3(), q = new THREE.Quaternion(), m = new THREE.Matrix4(), k = new THREE.Matrix4(), W = [[0.72, 0.78], [-0.72, 0.78], [0.72, -0.72], [-0.72, -0.72]], R = 0.38, LOW = -0.3;
export class Cart {
  constructor(F) {
    const S = F.sim, s = F.sites, T = S.terrain; this.F = F; this.S = S; this.task = 'round'; this.pose = 'sit'; this.shy = true; this.yard = V3(s.well.x - 9, 0, s.well.z + 11); this.yard.y = T.height(this.yard.x, this.yard.z) + 0.72; this.roll = 0; this.k = 0; this.wait = 0; this.path = null; this.loose = [];
    this.stops = [V3(s.well.x + 1, 0, s.well.z + 10), V3(s.well.x + 9, 0, s.well.z - 3), s.saw, s.homes[3].door, s.dock.p, s.homes[5].door, s.field, s.homes[1].door, s.forge.p].map(p => V3(p.x, 0, p.z));
    this.b = S.props.spawn('cart', this.yard, { ry: 1.2, props: { keep: true } }); this.wb = S.props.b.wheel; this.ws = W.map(() => this.wb.slot()); this.horse = S.fauna.list.find(a => a.kind === 'horse' && !a.young); this.on = false; this.draw(0);
  }
  /** Could it be driven just now? */
  get fit() { const b = this.b, h = this.horse; return b.enabled && !b.gone && !b.held && h && !h.dead && !h.gone && !h.cut && !h.pocket && !h.held && up.set(0, 1, 0).applyQuaternion(b.q).y > 0.75; }
  yaw() { fw.set(0, 0, 1).applyQuaternion(this.b.q); return Math.atan2(fw.x, fw.z); }
  at(x, y, z, o = V3()) { return o.set(x, y, z).applyQuaternion(this.b.q).add(this.b.p); }
  // --- the driver
  work(a, dt) {
    const F = this.F, c = this.b; if (!this.fit) {
      if (a.mount) this.down(a, 'unfit'); if (!c.enabled || c.gone || c.held || c.v.lengthSq() > 0.5 || up.set(0, 1, 0).applyQuaternion(c.q).y > 0.75 || this.horse?.dead) return false; // on its side: he puts his shoulder to it
      const e = V3(c.p.x + 1.3, 0, c.p.z + 0.6); if (!a.go(e, 2.3, 0.6)) { a.pose = 'walk'; return true; } a.halt(); a.toward(c.p, dt); a.pose = 'draw'; a.heave = (a.heave || 0) + dt * a.ts; if (a.heave > 3.5) { a.heave = 0; const y = this.yaw(); c.teleport(V3(c.p.x, this.S.terrain.height(c.p.x, c.p.z) + 0.74, c.p.z), q.setFromAxisAngle(up.set(0, 1, 0), y), V3()); c.rb.setAngvel({ x: 0, y: 0, z: 0 }, true); this.S.audio?.at('thud', c.p, 0.4); this.S.fx.burst(PT.DUST, c.p, 8, { r: 0.8, speed: 1.2, life: 1.2, size: 0.4 }); } return true;
    } if (a.mount) return true;
    const p = this.at(1.25, 0, 0.9); a.tool = 0; if (a.go(p, 2.3, 0.5)) { const h = this.horse, near = Math.hypot(h.p.x - this.b.p.x, h.p.z - this.b.p.z); h.led = this; a.halt(); a.toward(this.b.p, dt); a.pose = 'idle'; if (near < 3.6 || S_away(h, this.S) && this.fetch()) { a.mount = this; this.on = true; this.who = a; this.path = null; this.wait = 1.5; if (F.close(a, 30)) this.S.audio?.at('creak', this.b.p, 0.5); } } else a.pose = 'walk'; return true;
  }
  /** Out of everyone's sight the horse is simply there. */
  fetch() { const h = this.horse, p = this.at(0, 0, 2.6); h.p.set(p.x, this.S.terrain.height(p.x, p.z), p.z); h.yaw = this.yaw(); h.v.set(0, 0, 0); h.h.clear(); return true; }
  down(a, why) { this.why = why; a.mount = null; this.on = false; this.who = null; const p = this.at(1.3, 0, 0.8); if (!a.tumbling && !a.held) { a.p.x = p.x; a.p.z = p.z; } if (this.horse) this.horse.led = null; }
  // --- the horse
  lead(h, dt) {
    const S = this.S, F = this.F; if (!this.on) { const p = this.at(0, 0, 2.5); if (h.steer(p, 2.2) < 0.5) { h.halt(); h.yaw += clamp(wrapAngle(this.yaw() - h.yaw), -2 * dt, 2 * dt); } return; }
    h.scareT = Math.max(0, (h.scareT || 0) - dt); const bolt = h.scareT > 0 || S.fields.list.length && S.fields.dangerAt(h.p) > 0.12; if (bolt && !this.bolt) { this.bolt = 4; this.path = null; S.fauna.voice(h, 1); this.who?.say(this.who.own('FEAR'), 5); } this.bolt = Math.max(0, (this.bolt || 0) - dt);
    if (this.bolt > 0) { const f = h.scareP || S.focus, x = h.p.x - f.x, z = h.p.z - f.z, l = Math.hypot(x, z) || 1; h.steer(V3(h.p.x + x / l * 12, 0, h.p.z + z / l * 12), 5.2); return; }
    if (this.wait > 0) { this.wait -= dt; h.halt(); return; } if (this.who?.stop > 0) { h.halt(); return; }
    if (!this.path) { const g = this.stops[this.k % this.stops.length]; this.path = F.nav.find(h.p, g); if (!this.path) { this.k++; this.wait = 1; h.halt(); return; } }
    const P = this.path; while (P.length && Math.hypot(P[0].x - h.p.x, P[0].z - h.p.z) < (P.length > 1 ? 1.6 : 2.6)) P.shift(); if (!P.length) { this.path = null; this.k++; this.wait = 9 + rand() * 6; h.halt(); const a = this.who; if (a && F.close(a, 40)) F.later(1.5, () => { if (a.mount) a.say(F.own(a, null, 'round'), 4); }); return; }
    h.steer(P[0], this.lag > 0.9 ? 0.6 : 1.9); const block = this.stuck > 4; if (block) { this.stuck = 0; this.path = null; this.k++; }
  }
  tick(dt) {
    const S = this.S, b = this.b, h = this.horse, live = S.clock.rate > 0; if (b.gone) return;
    if (!b.enabled) { if (!this.broken) this.wreck(); if (S.clock.t - this.broken > 100 && b.p.distanceToSquared(S.focus) > 3000 && live) { b.setEnabled(true); b.hp = 16; b.burn = 0; b.burning = false; b.teleport(this.yard, q.setFromAxisAngle(up.set(0, 1, 0), 1.2), V3()); } return; }
    if (this.broken) { this.broken = 0; for (const w of this.loose) S.phys.remove(w); this.loose.length = 0; }
    if (this.on && live) {
      const a = this.who; if (!this.fit || !a || a.tumbling || a.held || a.cut || a.gone) { if (a) this.down(a, [this.fit, a.tumbling, a.held].join()); this.on = false; h.led = null; if (!h.dead && this.b.enabled) { h.scareT = 4; h.scareP = b.p.clone(); } }
      else {
        // the shafts: the cart follows the point behind the horse the way anything on wheels does
        const sy = Math.sin(h.yaw), cy = Math.cos(h.yaw), tx = h.p.x - sy * 0.55, tz = h.p.z - cy * 0.55, dx = tx - b.p.x, dz = tz - b.p.z, l = Math.hypot(dx, dz) || 1, want = l - 1.85, sp = clamp(want * 7, -1.2, 7); this.lag = want; this.stuck = want > 0.7 ? (this.stuck || 0) + dt : 0;
        if (l > 5.5) { this.down(a, "far"); return; } if (b.lite) b.weigh(); const hv = Math.hypot(h.v.x, h.v.z); if (hv > 0.05 || Math.abs(want) > 0.08) { const v = b.rb.linvel(), w = b.rb.angvel(), t = b.ts || 1, y = this.yaw(), g = wrapAngle(Math.atan2(dx, dz) - y); b.rb.setLinvel({ x: dx / l * sp * t, y: v.y, z: dz / l * sp * t }, true); const n = S.terrain.normal(b.p.x, b.p.z, nn); up.set(0, 1, 0).applyQuaternion(b.q); b.rb.setAngvel({ x: (up.y * n.z - up.z * n.y) * 7 * t, y: clamp(g * 6, -2.5, 2.5) * t, z: (up.x * n.y - up.y * n.x) * 7 * t }, true); }
        if (hv > 0.5) { if ((this.clop = (this.clop || 0) - dt * hv) < 0) { this.clop = 0.95; if (b.p.distanceToSquared(S.focus) < 1600) { S.audio?.at('hoof', h.p, 0.28); if (rand() < 0.3) S.audio?.at('creak', b.p, 0.14); } } if (rand() < dt * 6 * hv && b.p.distanceToSquared(S.focus) < 3600) { const p = this.at(rand() < 0.5 ? 0.72 : -0.72, -0.6, -0.8); S.fx.emit(PT.DUST, p, V3(0, 0.35, 0), 1.3, 0.16, 0.4); } }
      }
    }
    this.draw(dt);
  }
  /** Come apart: the wheels go their own ways. */
  wreck() { const S = this.S, b = this.b; this.broken = Math.max(0.01, S.clock.t); for (const s of this.ws) this.wb.hide(s); if (S.clock.rate <= 0) return; if (this.who) this.down(this.who); W.forEach(([x, z]) => { const w = S.props.spawn('wheel', this.at(x * 1.15, LOW, z), { q: b.q.clone().multiply(q.setFromAxisAngle(up.set(0, 1, 0), Math.PI / 2)), v: V3().copy(b.v).multiplyScalar(0.7).add(V3((rand() - 0.5) * 3, 1.5 + rand() * 2, (rand() - 0.5) * 3)) }); if (w) { w.spin(5); this.loose.push(w); } }); for (const [n, x, z] of [['barrel', 0.34, -0.22], ['crate', -0.3, 0]]) { const c = S.props.spawn(n, this.at(x, 0.7, z), { v: V3((rand() - 0.5) * 4, 3, (rand() - 0.5) * 4) }); if (c) this.loose.push(c); } const h = this.horse; if (h && !h.dead) { h.scareT = 5; h.scareP = b.p.clone(); h.set('flee', 5); } }
  draw(dt) {
    const b = this.b, y = this.yaw(), v = b.v.x * Math.sin(y) + b.v.z * Math.cos(y); this.roll += v * dt / R; W.forEach(([x, z], i) => { m.copy(b.m).multiply(k.makeRotationX(this.roll + i).setPosition(x, LOW, z)).multiply(k.makeRotationY(Math.PI / 2)); this.wb.set(this.ws[i], m, 0.4, b.burn); });
    const a = this.who; if (a?.mount && !a.tumbling) { this.at(0, 0.2, 0.62, a.p); a.yaw = y; a.v.set(b.v.x, 0, b.v.z); }
  }
}
const S_away = (h, S) => h.p.distanceToSquared(S.focus) > 70 * 70; void damp; void TAU;
