// Trees after something has happened to them. A cut tree stays a tree: each piece keeps the real trunk,
// limbs and leaves and is bounded by the planes that cut it, so it can be cut again and again.
// Uprooted trees beyond what the solver can carry fly as light bodies, so a storm can take a whole wood.
import * as THREE from 'three';
import { V3, clamp, rand, TAU } from '../core/util.js';
import { RAPIER, PropBatch, sliceGeometry, hull, TRUNK, CROWN } from '../physics/world.js';
import { Tape } from '../physics/tape.js';
import { PT } from '../render/particles.js';
import { EDGE } from './shape.js';

const C = RAPIER.ColliderDesc, UP = V3(0, 1, 0), MAX = 512, W = 16, PLANES = 11, ONE = V3(1, 1, 1), _m = new THREE.Matrix4(), _n = new THREE.Matrix4(), _a = V3(), _b = V3(), _w = V3(), _g = V3(), _q = new THREE.Quaternion(), _s = new THREE.Sphere();
export class Timber {
  constructor(sim) {
    this.sim = sim; this.list = []; this.loose = []; this.ids = Array.from({ length: MAX }, (_, i) => MAX - 1 - i); this.data = new Float32Array(W * MAX * 4); this.nb = 0; this.cap = sim.mobile ? 60 : 130; this.batches = new Map();
    const t = this.tex = new THREE.DataTexture(this.data, W, MAX, THREE.RGBAFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; sim.veg.cutU.tCut.value = t;
  }
  /** Where the trunk runs: eight rings, measured from the mesh itself. */
  axis(sp) {
    if (sp.axis) return sp.axis; const P = sp.wood[0].attributes.position, D = sp.wood[0].attributes.aD, v = []; for (let i = 0; i < P.count; i++) if (D.getY(i) === 0 && (D.getX(i) > 0 || P.getY(i) <= 0.02)) v.push([P.getX(i), P.getY(i), P.getZ(i)]);
    const top = Math.max(1, ...v.map(e => e[1])), out = []; for (let k = 0; k < 8; k++) { const y = k / 7 * top; let w = 0, x = 0, z = 0, r = 0; for (const e of v) { const g = Math.exp(-(((e[1] - y) / (top / 10)) ** 2)) + 1e-9; w += g; x += e[0] * g; z += e[2] * g; } x /= w; z /= w; for (const e of v) r += Math.hypot(e[0] - x, e[2] - z) * (Math.exp(-(((e[1] - y) / (top / 10)) ** 2)) + 1e-9); out.push({ x, y, z, r: clamp(r / w, sp.R * 0.12, sp.R * 1.5) }); }
    return (sp.axis = { top, rings: out });
  }
  /** The solid part of a trunk, in the tree's own metres. */
  core(t) {
    const A = this.axis(this.sim.veg.species[t.sp]);
    // Trees of this species share the same rings. Store an unscaled
    // triangle list in doubles and round only after applying this tree's
    // scale. Each cut still owns its own mutable position buffer.
    if (!A.trunk) {
      const pos = [], S = 8;
      const ring = (k, j) => {
        const r = A.rings[k], a = j / S * TAU;
        return [r.x + Math.cos(a) * r.r, k ? r.y : -0.15, r.z + Math.sin(a) * r.r];
      };
      for (let k = 0; k < 7; k++) for (let j = 0; j < S; j++) {
        const a = ring(k, j), b = ring(k, j + 1), c = ring(k + 1, j), d = ring(k + 1, j + 1);
        pos.push(...a, ...c, ...b, ...b, ...c, ...d);
      }
      A.trunk = Float64Array.from(pos);
    }
    const src = A.trunk, attr = new THREE.Float32BufferAttribute(src.length, 3);
    for (let i = 0; i < src.length; i++) attr.array[i] = src[i] * t.s;
    return new THREE.BufferGeometry().setAttribute('position', attr);
  }

  // --- pieces
  /** Describe anything wooden (standing tree, felled tree, piece) as a piece that can be split. */
  whole(t, p, q) { return { t, core: this.core(t), c: V3(), planes: [], p, q, v: V3(), burn: t.burn }; }
  make(t, core, c, planes, p, q, o = {}) {
    if (!this.ids.length) { const old = this.list.find(x => !x.body && !x.loose) || this.list.find(x => !x.body?.fixed) || this.list[0]; this.drop(old); } const sp = this.sim.veg.species[t.sp], A = this.axis(sp), id = this.ids.pop(), pos = core.attributes.position.array, box = new THREE.Box3().setFromBufferAttribute(core.attributes.position), size = box.getSize(V3());
    const x = { t, id, core, c, planes, p: p.clone(), q: q.clone(), burn: o.burn || 0, body: null, L: Math.max(size.x, size.y, size.z), S: size, born: this.sim.clock.t }; x.R = Math.max(0.08, Math.min(size.x, size.z, size.y) * 0.5); x.vol = Math.max(0.0008, size.x * size.y * size.z * 0.6);
    // too many planes: forget the one furthest from what is left
    while (planes.length > PLANES) { let far = 0, fd = -1; planes.forEach((e, i) => { let m = 1e9; for (let k = 0; k < pos.length; k += 9) m = Math.min(m, e[0] * (pos[k] + c.x) + e[1] * (pos[k + 1] + c.y) + e[2] * (pos[k + 2] + c.z) - e[3]); if (m > fd) { fd = m; far = i; } }); planes.splice(far, 1); }
    const inside = (X, Y, Z) => planes.every(e => e[0] * X + e[1] * Y + e[2] * Z >= e[3]); x.leafy = false; x.rad = x.L * 0.6 + 0.3; const chk = (geom, step) => { const P = geom.attributes.position; let n = 0; for (let i = 0; i < P.count; i += step) { const X = P.getX(i) * t.s, Y = P.getY(i) * t.s, Z = P.getZ(i) * t.s; if (inside(X, Y, Z)) { n++; x.rad = Math.max(x.rad, Math.hypot(X - c.x, Y - c.y, Z - c.z) + 0.4); } } return n; }; if (sp.leaves) x.leafy = chk(sp.leaves[0], 13) > 0; chk(sp.wood[0], 17);
    const d = this.data, k = id * W * 4; for (let i = 0; i < PLANES; i++) { const e = planes[i]; if (e) d.set(e.length > 4 ? e.slice(0, 4) : e, k + i * 4); else d.set([0, 0, 0, -1e6], k + i * 4); } const jag = [0, 0]; planes.forEach((e, i) => { if (e[4]) jag[e[4] > 0 ? 0 : 1] += 2 ** i; }); let far = 0; for (const e of planes) far = Math.max(far, Math.abs(e[4] || 0)); d.set([A.top * t.s, sp.R * t.s, jag[0] + Math.min(0.99, far / 2), jag[1]], k + PLANES * 4); for (let i = 0; i < 4; i++) { const a = A.rings[i * 2], b = A.rings[i * 2 + 1]; d.set([a.x * t.s, a.z * t.s, b.x * t.s, b.z * t.s], k + (12 + i) * 4); } this.tex.needsUpdate = true;
    this.list.push(x); (t.pieces ||= []).push(x); if (o.light && !o.fixed) this.cast(x, o.v); else this.solid(x, o); return x;
  }
  /** Let a piece fly as a light body. */
  cast(x, v) { const l = x.loose = { t: x.t, x, q: x.q.clone(), p: x.p.clone(), v: v ? v.clone() : V3(), w: V3(), L: x.L, R: clamp(x.R, 0.12, 0.6), rest: 0, h: new Tape(), hT: 0 }; this.loose.push(l); return l; }
  settle(x) { const i = this.loose.indexOf(x.loose); if (i >= 0) this.loose.splice(i, 1); x.loose = null; }
  /** Give a piece its rigid body. */
  solid(x, o = {}) {
    const { phys } = this.sim, t = x.t, cols = [(hull(x.core.attributes.position.array) || C.ball(x.R)).setDensity(o.fixed ? 900 : 430).setFriction(0.85).setCollisionGroups(TRUNK)]; const cy = t.H * 0.72, A = this.axis(this.sim.veg.species[t.sp]).rings[5], cr = Math.min(2.2, t.H * 0.15), X = A.x * t.s, Z = A.z * t.s; x.crown = x.leafy && x.planes.every(e => e[0] * X + e[1] * cy + e[2] * Z - e[3] > -cr * 0.2); if (x.crown) cols.push(C.ball(cr).setTranslation(X - x.c.x, cy - x.c.y, Z - x.c.z).setDensity(9).setFriction(1).setCollisionGroups(CROWN));
    const rb = (o.fixed ? RAPIER.RigidBodyDesc.fixed() : RAPIER.RigidBodyDesc.dynamic()).setTranslation(x.p.x, x.p.y, x.p.z).setRotation(x.q).setLinearDamping(0.08).setAngularDamping(0.5), b = x.body = phys.add(rb, cols, { name: 'tree', kind: 'timber', area: clamp(x.L * x.R * 1.4 + (x.crown ? 3 : 0), 0.02, 6), vol: x.vol, float: 1.15, flammable: true, sliceable: false, wood: x, L: x.L, fixed: !!o.fixed, strength: 260, sync: B => { x.p.copy(B.p); x.q.copy(B.q); x.burn = Math.max(x.burn, B.burn || 0); } }); b.burn = x.burn; b.onRemove = () => { if (x.body === b) x.body = null; }; if (o.fixed) b.onRelease = () => this.sim.destroy.woods.stump(x); if (o.v) b.setVel(o.v); if (!o.fixed) this.nb++; return b;
  }
  /** Out of the world for good, or until time is wound back. */
  drop(x) { const i = this.list.indexOf(x); if (i < 0) return; this.settle(x); this.list.splice(i, 1); this.ids.push(x.id); if (x.body) { const b = x.body; x.body = null; this.sim.phys.remove(b); } }
  hide(x) { const i = this.list.indexOf(x); if (i < 0) return; this.settle(x); this.list.splice(i, 1); this.ids.push(x.id); x.body?.setEnabled(false); }
  show(x) { const y = this.make(x.t, x.core, x.c, x.planes, x.p, x.q, { burn: x.burn, fixed: x.body?.fixed }), roots = x.roots; if (x.body) this.sim.phys.remove(x.body); x.body = null; Object.assign(x, y); x.roots = roots; this.list[this.list.length - 1] = x; const b = x.body; if (b) { b.wood = x; b.sync = () => { x.p.copy(b.p); x.q.copy(b.q); x.burn = Math.max(x.burn, b.burn); }; b.onRemove = () => { if (x.body === b) x.body = null; }; } }

  /** Cut along the plane through `o` with normal `n`. `x` is a standing tree, a felled one or a piece. Returns the parts, the one on the side of `n` first. A `clean` cut moves nothing and throws nothing. */
  split(x, n, o, push = 1.2, clean = false, { jag = 0, light = false } = {}) {
    const S = this.sim, { phys, fx, destroy } = S; let src = x, restore, v = V3(), standing = false, t = x.t || x; light ||= this.nb > this.cap * 3; // wood is always cut; past what the solver can carry its pieces fall as light bodies
    if (x.type === 'tree') {
      if (!t.alive || t.soft) return 0; const b = t.felled && t.body, l = t.loose; const q = new THREE.Quaternion(), p = V3(), s = V3(); t.m.decompose(p, q, s); src = this.whole(t, p, q); standing = !t.felled; if (b) v.copy(b.v); if (l) v.copy(l.v);
      restore = () => { t.alive = true; t.gone = false; t.pieces = null; if (standing) { t.felled = false; destroy.felled.delete(t); destroy.stand(t); } else if (b && !b.gone) b.setEnabled(true); else if (l) this.loose.push(l); };
    } else { if (x.body) v.copy(x.body.v); else if (x.loose) v.copy(x.loose.v); const was = this.list.includes(x); if (!was) return 0; restore = () => this.show(x); }
    const iq = src.q.clone().invert(), ln = n.clone().applyQuaternion(iq), lo = V3().subVectors(o, src.p).applyQuaternion(iq), ld = ln.dot(lo), parts = sliceGeometry(src.core, ln, ld, {}); if (!parts) return 0;
    const dims = parts.map(g => new THREE.Box3().setFromBufferAttribute(g.attributes.position).getSize(V3())); if (dims.some(d => Math.max(d.x, d.y, d.z) < 0.07 || Math.min(d.x, d.y, d.z) < 0.012)) return 0;
    if (x.type === 'tree') { if (standing) destroy.unseat(t); else if (t.body) t.body.setEnabled(false); else if (t.loose) this.loose.splice(this.loose.indexOf(t.loose), 1); t.alive = false; t.gone = true; t.felled = true; } else this.hide(x);
    const made = parts.map((g, i) => {
      const k = i ? -1 : 1, off = g.userData.centre, c = off.clone().add(src.c), p = off.clone().applyQuaternion(src.q).add(src.p), pl = src.planes.map(e => e.slice()); pl.push([ln.x * k, ln.y * k, ln.z * k, (ld + ln.dot(src.c)) * k, jag * k]); let low = 1e9; const a = g.attributes.position; for (let j = 0; j < a.count; j++) low = Math.min(low, a.getY(j) + c.y); const rooted = (standing || src.body?.fixed) && low < 0.1 && (clean && Math.abs(ln.y) <= 0.3 || Math.abs(ln.y) > 0.3 && ln.y * k < 0);
      const y = this.make(t, g, c, pl, p, src.q, { burn: src.burn, fixed: rooted, light, v: rooted ? null : v.clone().addScaledVector(n, k * push * 0.7).add(V3(0, push * 0.35, 0)) }); if (!rooted && low < 0.1 && (src.roots || t.roots)) y.roots = src.roots || t.roots; return y;
    });
    if (standing) destroy.regrow.push({ t, at: S.clock.t + 320, save: (t.stood || t.home).clone() }); phys.log(() => { made.forEach(m => this.drop(m)); restore(); });
    const r = Math.max(0.12, src.R || t.R); if (clean) return made; fx.burst(PT.CHIP, o, 12, { r, speed: 3.2, up: 1.4, life: 1.5, size: 0.06 }); if (made.some(m => m.leafy)) fx.burst(PT.LEAF, src.p.clone().add(V3(0, t.felled && !standing ? 0 : t.H * 0.6, 0)), 14, { r: 1.6, speed: 2, life: 6, size: 0.14, hue: t.hue }); return made;
  }
  /** Something crushed or burned it. */
  shatter(b, burnt) {
    const x = b.wood; if (burnt) { this.sim.fx.burst(PT.EMBER, b.p, 14, { r: x.L * 0.3, speed: 1.6, up: 1.6, life: 2.4, size: 0.04 }); this.hide(x); this.sim.phys.log(() => { x.burn = 0.3; this.show(x); }); return; }
    const n = V3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize(); if (x.L > 0.5) this.split(x, n, b.p, 2.5);
  }

  // --- light bodies
  /** Send a whole tree off without troubling the solver. */
  flee(t, dir, push) {
    const { phys, destroy, clock, fx } = this.sim; destroy.unseat(t); const save = t.m.clone(), q = new THREE.Quaternion(), p = V3(); t.m.decompose(p, q, _a); t.felled = true; const l = t.loose = { t, q, p: p.add(_b.set(0, t.H / 2, 0).applyQuaternion(q)), v: dir.clone().setY(0).normalize().multiplyScalar(push).add(V3(0, 1, 0)), w: V3().crossVectors(UP, dir).normalize().multiplyScalar(push * 0.3), L: t.H, R: Math.max(0.15, t.R), rest: 0, h: new Tape(), hT: 0 }; this.loose.push(l); destroy.felled.add(t);
    if (rand() < 0.4) fx.burst(PT.DUST, V3(t.x, t.y, t.z), 4, { r: 1, speed: 2, up: 2, life: 1.6, size: 0.8 }); if (t.kind !== 'snag') fx.burst(PT.LEAF, V3(t.x, t.y + t.H * 0.7, t.z), 6, { r: t.H * 0.2, speed: 2, life: 6, size: 0.15, hue: t.hue });
    phys.log(() => { const i = this.loose.indexOf(l); if (i >= 0) this.loose.splice(i, 1); t.loose = null; t.m.copy(save); t.felled = false; destroy.felled.delete(t); destroy.stand(t); }); destroy.regrow.push({ t, at: clock.t + 470, save: (t.stood || save).clone() }); return null;
  }
  fly(l, dt) {
    const S = this.sim, F = S.fields, T = S.terrain, ts = F.list.length ? F.timeAt(l.p) : 1, h = Math.min(0.05, dt * ts); if (h < 1e-4) return; const g = F.accelAt(l.p, _g); F.windAt(l.p, _w); const rel = _a.copy(_w).sub(l.v), sp = rel.length(), k = Math.min(1, h * sp * 0.05 / (0.6 + l.R)); l.v.addScaledVector(rel, k).addScaledVector(_g, h); l.v.y -= 9.81 * g * h; if (g < 0.3) l.v.multiplyScalar(Math.exp(-h * 0.6)); const v = l.v.length(); if (v > 80) l.v.multiplyScalar(80 / v);
    if (sp > 14) l.w.add(_a.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(h * sp * 0.25)); l.w.clampLength(0, 7).multiplyScalar(Math.exp(-h * 0.35)); l.p.addScaledVector(l.v, h); l.p.x = clamp(l.p.x, 4 - EDGE, EDGE - 4); l.p.z = clamp(l.p.z, 4 - EDGE, EDGE - 4); const wl = l.w.length(); if (wl > 1e-4) { _q.setFromAxisAngle(_a.copy(l.w).multiplyScalar(1 / wl), wl * h); l.q.premultiply(_q).normalize(); }
    const ax = _b.set(0, 1, 0).applyQuaternion(l.q); let hit = 0; for (const e of [-0.48, 0.48, 0]) { const x = l.p.x + ax.x * l.L * e, z = l.p.z + ax.z * l.L * e, y = l.p.y + ax.y * l.L * e - l.R * 0.6, wy = T.waterLevel(x, z), gy = Math.max(T.height(x, z), wy > -50 ? wy - l.R : -99), d = gy - y; if (d > 0) { hit++; l.p.y += d * 0.5; if (l.v.y < 0) l.v.y *= -0.12; const f = Math.exp(-h * 3.2); l.v.x *= f; l.v.z *= f; if (e) { _a.copy(ax).multiplyScalar(Math.sign(e)).cross(UP); l.w.addScaledVector(_a, Math.min(1.6, d * 5 + 9.81 * g * h * 1.6 / l.L * 3)); } l.w.multiplyScalar(Math.exp(-h * 2.4)); } }
    // an upright tree with nothing holding it goes over
    if (hit && Math.abs(ax.y) > 0.15) l.w.add(_a.set(ax.z, 0, -ax.x).multiplyScalar(h * 14 / l.L * g)); if (hit && l.v.lengthSq() < 0.7 && l.w.lengthSq() < 0.05 && sp < 12 && g > 0.6) l.rest += h; else l.rest = 0; this.pose(l);
  }
  pose(l) { const t = l.t, x = l.x; if (x) { x.p.copy(l.p); x.q.copy(l.q); return; } t.m.compose(l.p, l.q, ONE).multiply(_m.makeTranslation(0, -l.L / 2, 0)).multiply(_n.makeScale(t.s, t.s, t.s)); }
  /** Turn a light tree into a real body once it matters. */
  firm(l) { const i = this.loose.indexOf(l); if (i < 0) return null; const t = l.t, D = this.sim.destroy, x = l.x; this.loose.splice(i, 1); if (x) { x.loose = null; const b = this.solid(x, { v: l.v }); this.sim.phys.log(() => { if (!this.list.includes(x)) return; this.sim.phys.remove(b); x.loose = l; this.loose.push(l); }); return b; } t.loose = null; const b = D.trunk(t, l.p, l.q, l.L, 0); b.setVel(l.v); this.sim.phys.log(() => { this.sim.phys.remove(b); t.body = null; t.loose = l; this.loose.push(l); }); return b; }

  tick(dt) {
    const S = this.sim, rew = S.clock.rate < 0, F = S.fields.list, f = S.focus; this.q = (this.q || 0) + 1; let near = 0;
    for (let i = this.loose.length - 1; i >= 0; i--) { const l = this.loose[i]; if (rew) { const s = l.h.back(S.clock.t); if (s) { l.p.set(s[0], s[1], s[2]); l.q.set(s[3], s[4], s[5], s[6]).normalize(); l.v.set(0, 0, 0); l.w.set(0, 0, 0); l.rest = 0; this.pose(l); } continue; }
      if (l.rest < 0.5) { this.fly(l, dt); if ((l.hT += dt) > 0.11) { l.hT = 0; l.h.push(S.clock.t, [l.p.x, l.p.y, l.p.z, l.q.x, l.q.y, l.q.z, l.q.w]); } } else if (F.length && (this.q + i) % 9 === 0 && (S.fields.windAt(l.p, _w).lengthSq() > 260 || S.fields.accelAt(l.p, _g) < 0.7 || _g.lengthSq() > 20 && _g.y > -3)) l.rest = 0; else if (this.nb < this.cap && !near && (this.q + i) % 11 === 0 && l.p.distanceToSquared(f) < 900) { near = 1; this.firm(l); } }
    // keep the solver's share of wood within what the device can carry
    if (this.q % 20 === 0) { const on = this.list.filter(x => x.body && !x.body.fixed); this.nb = on.length + [...S.destroy.felled].filter(t => t.body && t.body.enabled && !t.body.gone).length; if (on.length > this.cap) { let k = on.length - this.cap; for (const x of on) { if (k <= 0) break; if (x.body.rb.isSleeping() && !x.body.held && x.p.distanceToSquared(f) > 60) { const b = x.body; x.body = null; S.phys.remove(b); k--; } } } if (F.length && !rew && this.nb < this.cap) for (const x of this.list) if (!x.body && !x.loose && F.some(q => q.p.distanceTo(x.p) < q.r)) { this.solid(x); if (this.nb > this.cap) break; } }
  }
  /** What the pieces of one kind of tree are drawn with: three stages for the eye, and a fourth, plain, for the shadow maps alone. */
  batch(sp, t, l) {
    const key = t.sp * 4 + l; let B = this.batches.get(key); if (B) return B; const sf = this.sim.veg.cutFor(t.kind), at = G => G[Math.min(l, 2, G.length - 1)], o = l > 2 ? { main: false } : { shadow: false }, w = l > 2 ? sp.wood[Math.min(sp.wood.length - 1, 2)] : at(sp.wood); B = [new PropBatch(this.sim.R, w, sf.wood, l > 2 ? 240 : 120, o), sp.leaves ? new PropBatch(this.sim.R, l > 2 ? sp.leaves[1] : at(sp.leaves), sf.leaf, l > 2 ? 240 : 120, o) : null]; B.forEach(p => p?.begin()); this.batches.set(key, B); return B;
  }
  /** Draw every piece at a level of detail that suits its distance. */
  draw(cam, frustum) {
    const V = this.sim.veg; for (const B of this.batches.values()) for (const p of B) p?.begin();
    for (const x of this.list) { const d = x.p.distanceTo(cam); _s.center.copy(x.p); _s.radius = x.rad; if (d > 320 || !frustum.intersectsSphere(_s) && d > 45 || x.rad < d * 0.003) continue;
      // Every piece is drawn as its whole tree, cut off where it was cut, so a wood full of pieces is many times the wood: they thin out with distance as standing trees do, the small ones sooner, and their shadows come from a plain one.
      const sp = V.species[x.t.sp], lod = x.t.lod || [36, 100], near = clamp(x.L / (x.t.H * 0.7), 0.5, 1), l = d < lod[0] * near ? 0 : d < lod[1] * near ? 1 : 2, B = this.batch(sp, x.t, l), Z = this.batch(sp, x.t, 3);
      const s = x.t.s, M = x.G ? _n.copy(x.G).multiply(_m.compose(x.p, x.q, ONE)) : _n.compose(x.p, x.q, ONE); M.multiply(_m.makeTranslation(-x.c.x, -x.c.y, -x.c.z)).multiply(_m.makeScale(s, s, s)); const w = x.was; B[0].push(M, x.t.hue ?? 0, x.burn, x.t.seed, x.id, w); if (x.leafy) B[1]?.push(M, x.t.hue ?? 0, x.burn, x.t.seed, x.id, w); Z[0].push(M, x.t.hue ?? 0, x.burn, x.t.seed, x.id); if (x.leafy) Z[1]?.push(M, x.t.hue ?? 0, x.burn, x.t.seed, x.id); const e = M.elements, k = x.was ||= new Float32Array(12); for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) k[r * 4 + c] = e[c * 4 + r]; }
    for (const B of this.batches.values()) for (const p of B) p?.end(); this.sim.destroy.woods.draw(cam);
  }
}
