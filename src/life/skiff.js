// The fisher's boat. He rows it out on the lake in the morning and again before evening, facing where he came from, as rowers do;
// it goes in surges, one to a stroke, floats on the same water as everything else, and ends up wherever a wave, a wind or a magus puts it.
import * as THREE from 'three';
import { V3, clamp, rand, smooth, wrapAngle, TAU } from '../core/util.js';
import { LAKE } from '../world/shape.js';
import { PT } from '../render/particles.js';

const fw = V3(), up = V3(), _o = V3(), q = new THREE.Quaternion(), e = new THREE.Euler(), m = new THREE.Matrix4(), one = V3(1, 1, 1);
export class Skiff {
  constructor(F) {
    const S = F.sim, d = F.sites.dock; this.F = F; this.S = S; this.task = 'fish'; this.pose = 'sit'; this.moor = V3(d.p.x + 2.5, LAKE.y + 0.2, d.p.z - 0.4); this.b = S.props.spawn('boat', this.moor, { ry: Math.PI / 2, props: { keep: true } });
    this.ob = S.props.b.oar; this.oars = [0, 1].map(() => this.ob.slot()); this.spots = []; for (let i = 0; i < 40 && this.spots.length < 7; i++) { const a = Math.PI + rand() * Math.PI, r = 14 + rand() * 42, x = d.cast.x + Math.cos(a) * r, z = d.cast.z + Math.sin(a) * r; if (this.clear(d.cast.x, d.cast.z, x, z)) this.spots.push(V3(x, 0, z)); }
    this.ph = 0; this.wait = 0; this.tired = 0; this.to = null; this.draw(0);
  }
  clear(x0, z0, x1, z1) { for (let i = 0; i <= 8; i++) if (this.S.terrain.depth(x0 + (x1 - x0) * i / 8, z0 + (z1 - z0) * i / 8) < 0.9) return false; return true; }
  get fit() { const b = this.b, T = this.S.terrain; return b.enabled && !b.gone && !b.held && up.set(0, 1, 0).applyQuaternion(b.q).y > 0.7 && T.depth(b.p.x, b.p.z) > 0.3 && !T.isIce(b.p.x, b.p.z); }
  yaw() { fw.set(1, 0, 0).applyQuaternion(this.b.q); return Math.atan2(fw.x, fw.z); }
  at(x, y, z, o = V3()) { return o.set(x, y, z).applyQuaternion(this.b.q).add(this.b.p); }
  /** True while there is a boat to be in or to get into. */
  work(a) {
    const S = this.S, d = this.F.sites.dock, h = S.sky.hour; if (!this.fit || !this.spots.length || a.mount) return !!a.mount; if (!(h > 5.6 && h < 11 || h > 14.5 && h < 17.5) || S.sky.storm > 0.3 || this.rested > S.clock.t) return false;
    if (this.b.p.distanceTo(d.p) > 7) return false; a.tool = 0; if (a.go(V3(d.p.x + 0.4, 0, d.p.z + 0.2), 1.6, 0.6)) { a.halt(); a.mount = this; this.who = a; this.left = 4 + rand() * 3 | 0; this.back = false; this.to = this.spots[rand() * this.spots.length | 0]; this.wait = 1.2; S.splash(this.b.p, 0.6, 0.4); } else a.pose = 'walk'; return true;
  }
  /** Asked to be elsewhere: he rows in first. */
  leave() { this.back = true; if (this.wait > 1) this.wait = 1; return this.fit; }
  down(a) { a.mount = null; this.who = null; const d = this.F.sites.dock; if (!a.tumbling && !a.held && this.b.p.distanceTo(d.p) < 7) a.p.set(d.p.x + 0.4, d.p.y, d.p.z + 0.2); this.rested = this.S.clock.t + 240; }
  tick(dt) {
    const S = this.S, b = this.b, a = this.who, T = S.terrain, live = S.clock.rate > 0 && dt > 0; if (b.gone) return; if (!b.enabled) { if (!this.sunk) { this.sunk = S.clock.t; for (const s of this.oars) this.ob.hide(s); if (a && live) this.down(a); } if (S.clock.t - this.sunk > 160 && live && b.p.distanceToSquared(S.focus) > 3600) { b.setEnabled(true); b.hp = Infinity; b.burn = 0; b.burning = false; this.home(); } return; } this.sunk = 0;
    if (!live) { this.draw(0); return; }
    if (!a) { const s = this.moor; if (Math.hypot(b.p.x - s.x, b.p.z - s.z) > 8 && b.p.distanceToSquared(S.focus) > 8100 && b.v.lengthSq() < 1 && !b.held) this.home(); this.draw(dt); return; }
    if (!this.fit || a.tumbling || a.held || a.cut || a.gone) { this.down(a); this.draw(dt); return; } const end = this.F.sites.dock, mo = this.moor;
    { up.set(0, 1, 0).applyQuaternion(b.q); const w = b.rb.angvel(), t = this.S.clock.t, tx = Math.sin(t * 0.9) * 0.05, tz = Math.cos(t * 0.7) * 0.05; b.rb.setAngvel({ x: w.x * 0.86 - (up.z - tz) * 0.55, y: w.y, z: w.z * 0.86 + (up.x - tx) * 0.55 }, true); } // his weight low in the middle keeps it level
    if (this.wait > 0) { this.wait -= dt; if (this.wait <= 0) { this.left--; if (this.left <= 0) this.back = true; const at = b.p, ok = this.spots.filter(s => Math.hypot(s.x - at.x, s.z - at.z) > 9 && this.clear(at.x, at.z, s.x, s.z)); this.to = this.back || !ok.length ? mo : this.to && this.fresh ? ok[rand() * ok.length | 0] : this.to; this.fresh = true; if (this.to === mo) this.back = true; } this.go = 0; }
    else if (this.to) {
      const dx = this.to.x - b.p.x, dz = this.to.z - b.p.z, l = Math.hypot(dx, dz), want = Math.atan2(dx, dz), g = wrapAngle(want - this.yaw()), hurry = a.panic > 0 || a.scareT > 0 ? 1.7 : 1; this.go = 1; const was = this.ph; this.ph = (this.ph + dt / 2.5 * hurry) % 1; const pull = smooth(0.05, 0.16, this.ph) * smooth(0.46, 0.36, this.ph);
      const v = b.rb.linvel(), w = b.rb.angvel(), f = fw.set(1, 0, 0).applyQuaternion(b.q), sp = v.x * f.x + v.z * f.z, al = Math.max(0, Math.cos(g)), nv = Math.max(0, sp + pull * 1.9 * hurry * dt * al * clamp(l / 5, 0.25, 1) - sp * 0.42 * dt), sl = 0.92 ** (dt * 60); // it runs on between the strokes, and the keel keeps it from going sideways
      b.rb.setLinvel({ x: f.x * nv + (v.x - f.x * sp) * sl, y: v.y, z: f.z * nv + (v.z - f.z * sp) * sl }, true); b.rb.setAngvel({ x: w.x, y: clamp(g * 1.1, -0.6, 0.6), z: w.z }, true);
      if (was < 0.1 && this.ph >= 0.1 && b.p.distanceToSquared(S.focus) < 6400) { for (const k of [-1, 1]) { this.at(0.55, 0, k * 2.2, _o); _o.y = T.waterLevel(b.p.x, b.p.z); S.water.splash(_o, 0.7, 0.5); S.fx.burst(PT.SPLASH, _o, 7, { r: 0.15, speed: 1.1, up: 1.4, life: 0.5, size: 0.03 }); } S.audio?.at('plop', b.p, 0.22); }
      if (l < (this.to === mo ? 1.6 : 2.5)) { if (this.to === mo) { this.down(a); this.to = null; } else { this.wait = 26 + rand() * 20; if (this.F.close(a, 60)) this.F.later(2, () => { if (a.mount) a.say(a.own('TASK') || a.talk[0], 4); }); } }
    }
    this.draw(dt);
  }
  home() { this.b.teleport(this.moor, q.setFromAxisAngle(up.set(0, 1, 0), Math.PI / 2), V3()); }
  draw(dt) {
    const b = this.b, u = this.ph, a = this.who, rowing = a && this.go && !(this.wait > 0); this.lay = clamp((this.lay ?? 1) + (rowing ? -dt : dt) * 1.4); const s = u < 0.42 ? Math.cos(clamp((u - 0.06) / 0.34) * Math.PI) : -Math.cos(clamp((u - 0.44) / 0.5) * Math.PI), dip = u > 0.05 && u < 0.42 ? 0.2 : -0.1, y = this.dip = (this.dip ?? 0) + (dip - (this.dip ?? 0)) * Math.min(1, dt * 14), k = 1 - smooth(0, 1, this.lay);
    [1, -1].forEach((c, i) => { q.setFromEuler(e.set(c * (y * k - 0.02), -c * 0 + s * 0.52 * k * -c + (1 - k) * c * 1.35, 0, 'YXZ')); m.compose(_o.set(0.12, 0.3, c * 0.66), q, one).premultiply(b.m); this.ob.set(this.oars[i], m, 0.5, b.burn); if (c < 0) void 0; });
    if (a?.mount && !a.tumbling) { this.at(0.42, -0.36, 0, a.p); a.yaw = this.yaw() + Math.PI; a.v.set(b.v.x, 0, b.v.z); a.row = s * k; this.pose = k > 0.3 ? 'row' : 'angle'; a.beat = u; }
  }
}
