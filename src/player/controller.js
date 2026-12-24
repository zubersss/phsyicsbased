// Input, the body that moves through the world, and the camera that follows it.
import * as THREE from 'three';
import { V3, clamp, lerp, damp, dampAngle, smooth, rand, TAU } from '../core/util.js';
import { RAPIER } from '../physics/world.js';
import { PT } from '../render/particles.js';
import { Wizard } from './wizard.js';

/** Keyboard, mouse and touch folded into one set of intentions. */
export class Input {
  constructor(sim, el) {
    this.sim = sim; this.keys = new Set(); this.hits = new Set(); this.move = { x: 0, y: 0 }; this.touchMove = { x: 0, y: 0 }; this.look = { x: 0, y: 0 }; this.hold = { a: false, b: false, c: false, jump: false, sprint: false }; this.zoom = 0; this.locked = false; this.edge = 0; this.sens = sim.store.get('sens', 1);
    const map = { Space: 'jump', KeyF: 'c', ShiftLeft: 'sprint', ShiftRight: 'sprint' }, live = () => !sim.paused;
    addEventListener('keydown', e => { if (e.target.closest?.('input,select,textarea')) return; if (e.code === 'Tab' && live()) e.preventDefault(); if (e.repeat) return; this.keys.add(e.code); this.hits.add(e.code); if (map[e.code]) { this.hold[map[e.code]] = true; if (live()) { e.preventDefault(); this.hits.add(map[e.code]); } } });
    addEventListener('keyup', e => { this.keys.delete(e.code); if (map[e.code]) this.hold[map[e.code]] = false; });
    addEventListener('blur', () => this.clear()); document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === el; if (!this.locked && this.wasLocked && !sim.paused && !sim.ui.modal) sim.ui.pause(true); this.wasLocked = this.locked; });
    el.addEventListener('contextmenu', e => e.preventDefault());
    el.addEventListener('pointerdown', e => { if (!live()) return; if (e.pointerType === 'touch') return this.touchDown(e, el); if (!this.locked && !this.noLock) this.lock(el); const k = e.button === 0 ? 'a' : e.button === 2 ? 'b' : null; if (k) { this.hold[k] = true; this.hits.add(k); } el.focus?.(); });
    addEventListener('pointerup', e => { if (e.pointerType === 'touch') return this.touchUp(e); if (e.button === 0) this.hold.a = false; if (e.button === 2) this.hold.b = false; }); addEventListener('pointercancel', e => this.touchUp(e));
    addEventListener('pointermove', e => { if (e.pointerType === 'touch') return this.touchMoveEv(e); if (!live()) return; if (this.locked || e.target === el) { const c = 140; this.look.x += clamp(e.movementX, -c, c) * 0.0023 * this.sens; this.look.y += clamp(e.movementY, -c, c) * 0.0023 * this.sens; } if (!this.locked) { const u = e.clientX / innerWidth; this.edge = u < 0.07 ? -(0.07 - u) / 0.07 : u > 0.93 ? (u - 0.93) / 0.07 : 0; } });
    addEventListener('wheel', e => { if (live() && !e.target.closest?.('.scroll')) this.zoom += Math.sign(e.deltaY); }, { passive: true });
    this.lt = null; this.rt = null;
  }
  lock(el) { try { const p = el.requestPointerLock?.(); p?.catch?.(() => { this.noLock = true; }); if (!el.requestPointerLock) this.noLock = true; } catch { this.noLock = true; } }
  touchDown(e, el) { const left = e.clientX < innerWidth * 0.42; if (left && !this.lt) { this.lt = { id: e.pointerId, x: e.clientX, y: e.clientY }; this.sim.ui.stick(this.lt.x, this.lt.y, 0, 0); } else if (!this.rt) this.rt = { id: e.pointerId, x: e.clientX, y: e.clientY }; el.setPointerCapture?.(e.pointerId); }
  touchMoveEv(e) { if (this.lt?.id === e.pointerId) { let x = (e.clientX - this.lt.x) / 56, y = (e.clientY - this.lt.y) / 56; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } this.touchMove.x = x; this.touchMove.y = -y; this.hold.sprint = l > 1.45; this.sim.ui.stick(this.lt.x, this.lt.y, x, y); } else if (this.rt?.id === e.pointerId) { this.look.x += (e.clientX - this.rt.x) * 0.0062 * this.sens; this.look.y += (e.clientY - this.rt.y) * 0.0062 * this.sens; this.rt.x = e.clientX; this.rt.y = e.clientY; } }
  touchUp(e) { if (this.lt?.id === e.pointerId) { this.lt = null; this.touchMove.x = this.touchMove.y = 0; this.hold.sprint = false; this.sim.ui.stick(null); } if (this.rt?.id === e.pointerId) this.rt = null; }
  clear() { this.keys.clear(); for (const k in this.hold) this.hold[k] = false; this.edge = 0; }
  poll(dt) { const k = this.keys, ax = (a, b, c, d) => (k.has(a) || k.has(b) ? 1 : 0) - (k.has(c) || k.has(d) ? 1 : 0); this.move.x = ax('KeyD', 'ArrowRight', 'KeyA', 'ArrowLeft') + this.touchMove.x; this.move.y = ax('KeyW', 'ArrowUp', 'KeyS', 'ArrowDown') + this.touchMove.y; const l = Math.hypot(this.move.x, this.move.y); if (l > 1) { this.move.x /= l; this.move.y /= l; } if (this.edge && !this.locked) this.look.x += this.edge * dt * 1.9; }
  hit(k) { return this.hits.has(k); }
}

export class Player {
  constructor(sim) {
    this.sim = sim; const T = sim.terrain, saved = sim.saved?.p; this.p = sim.focus; const s = saved || [31, 0, 214]; this.p.set(s[0], T.height(s[0], s[2]) + 0.1, s[2]); this.v = V3(); this.in = new Input(sim, document.getElementById('view')); this.w = new Wizard(sim.R, sim.shared);
    const W = sim.phys.world; this.rb = W.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(this.p.x, this.p.y + 0.9, this.p.z)); this.col = W.createCollider(RAPIER.ColliderDesc.capsule(0.56, 0.32).setFriction(0.2), this.rb); const c = this.cc = W.createCharacterController(0.025); c.enableAutostep(0.42, 0.18, true); c.enableSnapToGround(0.45); c.setMaxSlopeClimbAngle(0.96); c.setMinSlopeSlideAngle(1.05); c.setApplyImpulsesToDynamicBodies(true); c.setCharacterMass(75);
    this.yaw = this.cy = Math.atan2(12 - this.p.x, 168 - this.p.z); this.cp = -0.12; this.dist = 4.8; this.zoom = 4.8; this.ground = true; this.air = 0; this.gliding = false; this.swim = false; this.face = 0; this.land = 0; this.fov = 58; this.step = 0; this.root = 0; this.kick = V3(); this.side = 0.62; this.pivot = this.p.clone().add(V3(0, 1.6, 0)); this.aimD = V3(0, 0, 1); this.st = {};
  }
  get dir() { const c = Math.cos(this.cp); return this.aimD.set(Math.sin(this.cy) * c, Math.sin(this.cp), Math.cos(this.cy) * c); }
  input(dt, live) { const I = this.in; I.poll(dt); if (live) { this.cy -= I.look.x; this.cp = clamp(this.cp - I.look.y, -1.35, 1.38); this.zoom = clamp(this.zoom * Math.pow(1.13, I.zoom), 2.6, 11); } I.look.x = I.look.y = 0; I.zoom = 0; }
  teleport(p, yaw) { this.p.copy(p); this.rb.setTranslation({ x: p.x, y: p.y + 0.9, z: p.z }, true); if (yaw !== undefined) { this.cy += yaw; this.yaw += yaw; } this.sim.R.reset = 2; }

  update(dt) {
    const S = this.sim, I = this.in, T = S.terrain, F = S.fields, p = this.p, v = this.v, ctl = !S.paused && !this.root; const f = V3(Math.sin(this.cy), 0, Math.cos(this.cy)), r = V3(-f.z, 0, f.x), wish = V3().addScaledVector(f, ctl ? I.move.y : 0).addScaledVector(r, ctl ? I.move.x : 0), mag = Math.min(1, wish.length());
    const mid = V3(p.x, p.y + 1, p.z), wind = F.windAt(mid, V3()), acc = V3(), g = F.accelAt(mid, acc), wl = T.waterLevel(p.x, p.z), ice = T.isIce?.(p.x, p.z), depth = ice ? -1 : wl - p.y; const wasGround = this.ground, floaty = g < 0.4; this.swim = depth > 1.05 && !floaty; const sprint = I.hold.sprint && ctl;
    const top = this.swim ? 3.1 : S.powers.busy ? 2.5 : sprint ? 7.4 : 3.6; const tgt = wish.clone().multiplyScalar(top);
    if (this.gliding && !this.ground) { const d = this.dir, hs = Math.hypot(v.x, v.z), sp = clamp(11 - d.y * 13, 6, 24); tgt.set(Math.sin(this.cy), 0, Math.cos(this.cy)).multiplyScalar(sp).addScaledVector(r, ctl ? I.move.x * 3 : 0); v.x = damp(v.x, tgt.x + wind.x * 0.8, 1.5, dt); v.z = damp(v.z, tgt.z + wind.z * 0.8, 1.5, dt); const sink = -1.5 + Math.min(0, d.y * 9) + Math.max(0, d.y) * Math.max(0, hs - 7) * 0.9; v.y = damp(v.y, sink + wind.y * 1.05, 2.4, dt); }
    else if (floaty) { const d = this.dir.clone(); const w3 = d.multiplyScalar(ctl ? I.move.y * 5 : 0).addScaledVector(r, ctl ? I.move.x * 5 : 0); v.lerp(w3, 1 - Math.exp(-dt * 1.3)); }
    else { const a = this.ground ? (mag > 0.05 ? 11 : 13) : this.swim ? 3 : 2.3; v.x = damp(v.x, tgt.x, a, dt); v.z = damp(v.z, tgt.z, a, dt); }
    const wx = wind.x - F.wind.x, wz = wind.z - F.wind.z, ws = Math.hypot(wx, wz); if (ws > 9 && !this.gliding) { const k = dt * (this.ground ? 0.55 : 0.9); v.x += wx * k; v.z += wz * k; } if (wind.y > 7 && !this.gliding) v.y = Math.max(v.y, damp(v.y, wind.y * 0.8, 1.6, dt)); v.addScaledVector(acc, dt * 0.75);
    if (!this.gliding) { if (this.swim) { v.y = damp(v.y, clamp((depth - 1.18) * 3.4, -2.6, 2.6), 5, dt); if (I.hit('jump') && ctl) v.y = 3.6; } else v.y -= 15.5 * g * dt; }
    if (I.hit('jump') && ctl && !this.swim) { if (this.ground || this.air < 0.12) { v.y = 6.4 + (g < 0.6 ? 2 : 0); this.ground = false; this.air = 0.2; S.audio?.at('jump', p, 0.4); } else if (!this.gliding && !floaty) { this.gliding = true; S.audio?.at('unfurl', p, 0.6); } } if (this.gliding && !I.hold.jump) this.gliding = false;
    v.y = clamp(v.y, -46, 34); const q = this.kick; if (q.lengthSq() > 0.01) { v.add(q); q.set(0, 0, 0); }
    // move with collisions
    const D = v.clone().multiplyScalar(dt); if (this.ground && v.y <= 0) D.y = Math.min(D.y, -0.02); this.cc.enableSnapToGround(this.ground && v.y <= 0.1 ? 0.45 : 0.001); this.rb.setTranslation({ x: p.x, y: p.y + 0.9, z: p.z }, false); const held = S.powers.held?.body?.cols; this.cc.computeColliderMovement(this.col, D, undefined, undefined, c => c !== this.col && c.handle !== this.col.handle && !(held && held.some(h => h.handle === c.handle))); const m = this.cc.computedMovement(); const gr = this.cc.computedGrounded(); p.x = clamp(p.x + m.x, -394, 394); p.y += m.y; p.z = clamp(p.z + m.z, -394, 394);
    if (Math.abs(m.x) < Math.abs(D.x) * 0.5) v.x *= 0.6; if (Math.abs(m.z) < Math.abs(D.z) * 0.5) v.z *= 0.6; if (v.y > 0 && m.y < D.y * 0.4 && !gr) v.y *= 0.3; const h = T.height(p.x, p.z); if (p.y < h - 0.05) p.y = h; const fall = v.y; if (ice && p.y < wl) { p.y = wl; this.ground = true; if (v.y < 0) v.y = 0; } else this.ground = (gr || p.y < h + 0.04) && v.y <= 0.6; if (this.ground) { if (v.y < 0) v.y = 0; if (!wasGround) this.touchdown(fall); this.air = 0; this.gliding = false; } else this.air += dt;
    this.rb.setNextKinematicTranslation({ x: p.x, y: p.y + 0.9, z: p.z });
    // splashes, footsteps
    const hs = Math.hypot(v.x, v.z); if (depth > 0.05 && hs > 0.6 && (this.wadeT = (this.wadeT || 0) - dt * hs) < 0) { this.wadeT = 1.1; S.water.splash(p, 0.7, -0.35); S.fx.burst(PT.SPLASH, V3(p.x, wl, p.z), 4, { r: 0.3, speed: 1.4, up: 1.6, life: 0.6, size: 0.05 }); S.audio?.at('wade', p, 0.3); } this.step += dt * hs; if (this.ground && this.step > (hs > 5 ? 2.1 : 1.35)) { this.step = 0; S.audio?.at('step', p, 0.16 + hs * 0.02, depth > 0 ? 'water' : S.village.floor(p.x, p.z) > h + 0.2 ? 'wood' : T.biomeId(p.x, p.z)); }
    // facing
    const cast = S.powers.casting; if (cast || this.gliding) this.yaw = this.cy; else if (hs > 0.6 && !floaty) this.yaw = Math.atan2(v.x, v.z); this.land = Math.max(0, this.land - dt * 3.2); this.w.update(dt, { p, v, yaw: this.yaw, speed: this.ground || this.swim ? hs : 0, ground: this.ground || this.swim, glide: this.gliding, cast, pitch: this.cp, look: this.dir, land: this.land, ...this.st }, { fields: F, time: S.clock.t, floor: (x, z) => { const y = Math.max(T.height(x, z), S.village.floor(x, z)); return y > p.y + 0.5 ? p.y : Math.max(y, ice ? wl : -99, p.y - 0.4 > y ? p.y : y); } });
    this.camera(dt, hs); I.hits.clear(); void smooth; void rand; void TAU; void dampAngle; void THREE;
  }
  touchdown(v) { const S = this.sim; if (v < -5) { this.land = clamp(-v / 16); S.audio?.at('thud', this.p, clamp(-v / 22)); } if (v < -13) { S.fx.burst(PT.DUST, this.p, 16, { r: 0.6, speed: 5, life: 1.3, size: 0.6, flat: true }); S.magic.shock(this.p, 4.5, V3(0.5, 0.9, 0.7), 0.5); S.magic.shake = Math.max(S.magic.shake, 0.5); S.phys.blast(this.p, 5, Math.min(7, -v * 0.24), 0.6); S.shove(this.p, 5, 5); S.note('meteor'); } }
  camera(dt, hs) {
    const S = this.sim, c = S.R.cam, p = this.p; if (this.fly) { c.position.set(...this.fly.p); c.lookAt(...this.fly.t); return; } const d = this.dir, r = V3(-Math.cos(this.cy), 0, Math.sin(this.cy)); this.pivot.x = damp(this.pivot.x, p.x, 26, dt); this.pivot.z = damp(this.pivot.z, p.z, 26, dt); this.pivot.y = damp(this.pivot.y, p.y + 1.62, 13, dt); if (Math.abs(this.pivot.y - p.y) > 6) this.pivot.y = p.y + 1.62;
    const portrait = c.aspect < 0.8; const want = this.zoom * (this.gliding ? 1.25 : 1) * (S.powers.casting ? 0.86 : 1); const head = this.pivot.clone(), o = head.clone().addScaledVector(r, this.side * (portrait ? 0.45 : 1)); const probe = (from, dir, L) => { const h = S.phys.ray(from, dir, L, k => { const b = S.phys.byCol.get(k.handle); return k.handle !== this.col.handle && !(b && (!b.fixed || b.held)); }); return h ? Math.max(0.1, h.t - 0.22) : L; }; const s = probe(head, r, this.side) / this.side; o.copy(head).addScaledVector(r, this.side * (portrait ? 0.45 : 1) * clamp(s)); const L = probe(o, d.clone().negate(), want); this.dist = L < this.dist ? damp(this.dist, L, 26, dt) : damp(this.dist, L, 4, dt); const q = o.addScaledVector(d, -this.dist); const gh = Math.max(S.terrain.height(q.x, q.z) + 0.28, S.terrain.waterLevel(q.x, q.z) + 0.22); if (q.y < gh) q.y = gh; const k = S.magic.shake ** 2 * 0.24, t = S.time * 31; q.x += Math.sin(t) * k; q.y += Math.sin(t * 1.3 + 2) * k; q.z += Math.cos(t * 0.9) * k;
    c.position.copy(q); c.up.set(Math.sin(t * 0.7) * k * 0.12, 1, 0); c.lookAt(q.x + d.x, q.y + d.y, q.z + d.z); this.fov = damp(this.fov, (portrait ? 70 : 58) + smooth(4.5, 8, hs) * 6 + (this.gliding ? 8 : 0) + (S.clock.rate < 0 ? 7 : 0), 4, dt); if (Math.abs(c.fov - this.fov) > 0.02) { c.fov = this.fov; c.updateProjectionMatrix(); } this.w.visible(this.dist > 0.9); void lerp;
  }
}
