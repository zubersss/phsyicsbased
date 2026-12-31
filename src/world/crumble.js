// How a struck house gives way. A blow takes out what it reaches, part by part; the rest of the panel stays nailed where
// it was, every post, lath and shingle a thing of its own that asks its neighbours for a way down to the ground. What
// finds one stands. What hangs too far out gives after a while: it swings from its last nail, slides down the roof, or
// drops, and takes with it whatever leaned on it.
import * as THREE from 'three';
import { V3, rand, clamp } from '../core/util.js';
import { RAPIER } from '../physics/world.js';
import { PT } from '../render/particles.js';
import { borne } from './house.js';

const C = RAPIER.ColliderDesc, ONE = V3(1, 1, 1), _a = V3(), _b = V3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
const FRAME = /^(post|plate|brace|half|rafter|barge|beam|ppost|pbeam|corbel|dwall)/, TILE = /^(tiles|cap|awn|dtile|hood)/, HANG = { shutter: 0.75, leaf: 0.7, sash: 0.35, hood: 0.5, rail: 0.7 };
/** Still nailed where it was built, and not merely lying still on the ground. */
const up = b => b.fixed && !b.dozing;
/** How far out from firm ground each kind of part will still hold, in metres of lever, more or less. */
const reach = n => (FRAME.test(n) ? 1.95 : TILE.test(n) ? 1.35 : /^(fill|low|top|gab|block|cblock|ccap|step|jamb)/.test(n) ? 1.15 : 1.5);

export class Crumble {
  constructor(V) { this.V = V; this.S = V.sim; this.nails = []; this.hot = new Set(); this.hung = 0; this.puffs = 0; }
  get room() { return (this.S.mobile ? 420 : 1000) - this.nails.length; }
  /** The box of a part, or of a whole panel, as it stands in its house: middle, half sizes, and the way in and out of it. */
  box(geom, M) {
    if (!geom.boundingBox) geom.computeBoundingBox(); const B = geom.boundingBox, c = B.getCenter(V3()), h = B.getSize(V3()).multiplyScalar(0.5), inv = M.clone().invert(), lo = V3(1e9, 1e9, 1e9), hi = V3(-1e9, -1e9, -1e9), sx = Math.hypot(M.elements[0], M.elements[1], M.elements[2]);
    for (let i = 0; i < 8; i++) { _a.set(c.x + (i & 1 ? h.x : -h.x), c.y + (i & 2 ? h.y : -h.y), c.z + (i & 4 ? h.z : -h.z)).applyMatrix4(M); lo.min(_a); hi.max(_a); } const L = [h.x, h.y, h.z], k = L.indexOf(Math.max(...L)), P = []; const n = [2, 2, 2]; n[k] = clamp(Math.ceil(L[k] * 2 / 0.32), 2, 12);
    for (let i = 0; i <= n[0]; i++) for (let j = 0; j <= n[1]; j++) for (let l = 0; l <= n[2]; l++) P.push(c.x + h.x * (i / n[0] * 2 - 1), c.y + h.y * (j / n[1] * 2 - 1), c.z + h.z * (l / n[2] * 2 - 1)); return { c, h, M, inv, lo, hi, P, sx, mid: c.clone().applyMatrix4(M) };
  }
  /** Where two of them touch, if they do. */
  touch(a, b) {
    const g = 0.1; if (a.lo.x > b.hi.x + g || a.lo.y > b.hi.y + g || a.lo.z > b.hi.z + g || b.lo.x > a.hi.x + g || b.lo.y > a.hi.y + g || b.lo.z > a.hi.z + g) return null; const at = V3(); let n = 0;
    for (const [p, q] of [[a, b], [b, a]]) { const P = p.P; for (let i = 0; i < P.length; i += 3) { _a.set(P[i], P[i + 1], P[i + 2]).applyMatrix4(p.M); if (_a.x < q.lo.x - g || _a.x > q.hi.x + g || _a.y < q.lo.y - g || _a.y > q.hi.y + g || _a.z < q.lo.z - g || _a.z > q.hi.z + g) continue; _b.copy(_a).applyMatrix4(q.inv).sub(q.c); if (Math.abs(_b.x) * q.sx > q.h.x * q.sx + g || Math.abs(_b.y) > q.h.y + g || Math.abs(_b.z) > q.h.z + g) continue; at.add(_a); n++; } }
    return n ? at.multiplyScalar(1 / n) : null;
  }

  /** One part of panel b as a thing of its own: nailed where it was, or loose with speed v. */
  bit(b, [n, x, y, z, rx = 0, ry = 0, rz = 0], { v = null, w = null, nail = false, burnt = false } = {}) {
    const V = this.V, S = this.S, ph = S.phys, P = V.parts[n], R = V.rubble ||= [], batch = V.B['bit:' + n]; if (!batch) return null; if (!batch.free.length) { const old = R.find(o => o.batch === batch && !o.held); if (!old) return null; ph.remove(old); }
    const p = V3(x, y, z).applyMatrix4(_m.compose(b.p, b.q, b.scale)), q = _q.setFromEuler(_e.set(rx, ry, rz)).premultiply(b.q), D = nail ? RAPIER.RigidBodyDesc.fixed() : RAPIER.RigidBodyDesc.dynamic(); D.setTranslation(p.x, p.y, p.z).setRotation(q).setLinearDamping(0.05).setAngularDamping(0.35); if (v) D.setLinvel(v.x, v.y, v.z); if (w) D.setAngvel({ x: w.x + (rand() - 0.5) * 3, y: w.y + (rand() - 0.5) * 3, z: w.z + (rand() - 0.5) * 3 });
    const long = (P.L || 0) > 1.9, o = ph.add(D, [P.col().setFriction(TILE.test(n) ? 0.45 : 0.8).setRestitution(0.06)], { name: P.stone ? 'stone' : 'beam', kind: 'rubble', part: n, batch, geom: batch.geom, area: P.area, vol: P.area * 0.09, L: P.L || 0.8, stone: !!P.stone, flammable: P.flammable ?? (!P.stone && !P.dusty), dusty: P.dusty, float: P.stone || P.dusty ? 0.3 : 1.25, tint: b.tint, rubble: true, hp: P.dusty ? 5 : long ? 10.5 : Infinity, burn: burnt ? 0.86 : b.burn, cold: b.cold });
    if (v) o.v.copy(v); if (nail) { o.fixed = true; o.strength = P.dusty ? 13 : TILE.test(n) ? 12 : P.stone ? 22 : 24; o.frame = FRAME.test(n); } else this.count(o); return o;
  }
  /** Loose now: one more in the heap. */
  count(o) { const R = this.V.rubble ||= []; if (o.gone || R.includes(o)) return; o.at = this.S.clock.t; R.push(o); const was = o.onRemove; o.onRemove = b => { const i = R.indexOf(o); if (i >= 0) R.splice(i, 1); was?.(b); }; const most = this.S.mobile ? 260 : 620; if (R.length > most) { let k = -1, m = -1; for (let i = 0; i < Math.min(40, R.length); i++) { const r = R[i]; if (r.held) continue; const s = (r.dozing ? 30 : 0) + r.p.distanceTo(this.S.focus) + (r.dusty ? 20 : 0); if (s > m) { m = s; k = i; } } if (k >= 0) this.S.phys.remove(R[k]); } }

  /** Panel b is struck, or nothing holds it any more. push: { p, v } where and how fast. Gives back whether it came apart. */
  crack(b, push = null, burnt = false) {
    const V = this.V, S = this.S, K = V.kit[b.kit], ph = S.phys; if (!K || !b.enabled || b.gone || S.clock.rate <= 0) return false; const H = b.house, stands = b.fixed && b.at && b.hm && H && this.room > K.length, near = b.p.distanceTo(S.focus) < (S.mobile ? 110 : 190), base = new THREE.Matrix4().compose(b.p, b.q, b.scale), w0 = b.rb.angvel(), W = V3(w0.x, w0.y, w0.z), made = [], kin = [];
    const F = push ? push.v.length() : 0, R = push ? clamp(0.3 + F * 0.045, 0.4, 2.2) : 0; if (b.fixed) { b.mute = true; b.release(); b.mute = false; }
    for (const part of K) {
      const [n, x, y, z] = part, P = V.parts[n]; if (burnt && (P.dusty ? rand() < 0.8 : rand() < 0.2)) continue; if (!near && !stands && rand() < 0.5) continue; const p = V3(x, y, z).applyMatrix4(base); let d = 1e9;
      if (push) { const G = V.B['bit:' + n]?.geom; if (G) { if (!G.boundingBox) G.computeBoundingBox(); _m.compose(V3(x, y, z), _q.setFromEuler(_e.set(part[4] || 0, part[5] || 0, part[6] || 0)), ONE).premultiply(base).invert(); _a.copy(push.p).applyMatrix4(_m); d = G.boundingBox.distanceToPoint(_a); } else d = p.distanceTo(push.p); }
      const free = !stands || d < R * (0.6 + rand() * 0.6); let v = null; if (free) { v = V3().crossVectors(W, V3().subVectors(p, b.p)).add(b.v); if (push) { const D = V3().subVectors(p, push.p), l = D.length(); v.addScaledVector(push.v, 1 / (1 + d * d * 0.9)).addScaledVector(D, Math.min(6, F * 0.35) / (1 + l * l)); } v.x += (rand() - 0.5) * 1.4; v.y += rand() * (push ? 1.2 : 0.2); v.z += (rand() - 0.5) * 1.4; const k = v.length(); if (k > 40) v.multiplyScalar(40 / k); }
      const o = this.bit(b, part, { v, w: free ? W : null, nail: !free, burnt }); if (!o) continue; made.push(o); if (!free) { o.H = H; o.of = b; o.roofed = !!b.roof && b.kit !== 'chimney'; o.nb = this.box(o.geom, _m.compose(V3(x, y, z), _q.setFromEuler(_e.set(part[4] || 0, part[5] || 0, part[6] || 0)), ONE).premultiply(b.hm).clone()); o.nails = []; kin.push(o); }
    }
    b.setEnabled(false); b.broken = S.clock.t; b.bits = made; b.nails = kin; b.whole = kin.length ? K.filter(k => FRAME.test(k[0])).length || 1 : 0; ph.log(() => { made.forEach(o => ph.remove(o)); b.bits = b.nails = null; this.nails = this.nails.filter(o => !o.gone); if (H) H.nails = H.nails?.filter(o => !o.gone); b.setEnabled(true); b.burn = Math.min(b.burn, 0.3); if (stands && !b.fixed) b.refix(); });
    if (kin.length) this.join(H, kin); if (H) { H.nails ||= []; this.hot.add(H); H.heat = 0; H.fresh = Math.max(H.fresh || 0, push ? 1 : 0.4); }
    this.dust(b, push, near, burnt); return true;
  }
  /** Splinters, plaster dust, glass and noise. */
  dust(b, push, near, burnt) {
    const S = this.S, roof = b.roof && b.kit !== 'chimney', plaster = /plaster/.test(b.kit), k = push ? 1 : 0.5; S.fx.burst(PT.CHIP, push ? push.p : b.p, (near ? 22 : 8) * k, { r: 0.7, speed: 4.5, up: 1.4, life: 1.5, size: 0.07, hue: roof ? 0.8 : 0.95 }); for (let i = 0; i < (near ? (plaster ? 9 : 5) : 3) * k; i++) S.fx.emit(PT.DUST, V3(b.p.x + (rand() - 0.5) * 2, b.p.y + rand() * 2, b.p.z + (rand() - 0.5) * 2), V3((rand() - 0.5) * 3 + (push ? push.v.x * 0.15 : 0), 0.6 + rand() * 1.6, (rand() - 0.5) * 3 + (push ? push.v.z * 0.15 : 0)), 3.2 + rand() * 2, 1.0 + rand(), plaster ? 1.35 : 1.1);
    if (burnt) S.fx.burst(PT.EMBER, b.p, 20, { r: 0.8, speed: 2, up: 1.8, life: 2.6, size: 0.05 }); if (push || rand() < 0.4) S.audio?.at(b.kit === 'chimney' ? 'stone' : 'crack', b.p, push ? 0.9 : 0.5); if (push && /^win/.test(b.kit)) { S.audio?.at('glass', b.p, 0.6); for (let i = 0; i < 12; i++) S.fx.emit(PT.SPLASH, V3(b.p.x + (rand() - 0.5), b.p.y + 1.5, b.p.z + (rand() - 0.5)), V3((rand() - 0.5) * 5, 1 + rand() * 2, (rand() - 0.5) * 5), 0.8, 0.035); }
  }
  /** Who touches whom. */
  join(H, kin) {
    H.nails ||= []; for (const o of kin) { for (const q of H.nails) this.tie(o, q); for (const q of H.pieces) if (q.enabled && q.fixed && q.nb) { const at = this.touch(o.nb, q.nb); if (at) o.nails.push([q, at]); } H.nails.push(o); this.nails.push(o); o.onRelease = () => { this.count(o); this.shake(H); }; o.onRemove = () => { for (const L of [this.nails, H.nails]) { const i = L.indexOf(o); if (i >= 0) L.splice(i, 1); } this.hot.add(H); }; }
  }
  tie(a, b) { const at = this.touch(a.nb, b.nb); if (at) { a.nails.push([b, at]); b.nails.push([a, at]); } }
  /** Something in this house has gone; ask again soon what stands. */
  /** Would it stand if it were put back now? A house is built again from the ground up. */
  stands(b) { return b.of === undefined || !b.nb || b.nb.lo.y < 0.24 || !!b.nails?.some(([q]) => up(q) && q.enabled && !q.gone && !q.going && (q.of === undefined || q.cost < 50)); }
  shake(H) { this.hot.add(H); H.heat = Math.min(H.heat ?? 1, 0.06); }

  /** How much of a broken panel still bears, 0 to 1: a house does not care whose posts hold it. */
  bears(b) { if (!b.nails) return 0; let k = 0; for (const o of b.nails) if (o.frame && o.fixed && !o.gone && o.enabled && !o.going) k++; return b.whole ? Math.min(1, k / b.whole) : 0; }

  /** The load of every nailed part finds its way down, and what finds none is told to go. */
  settle(H) {
    const S = this.S, L = H.nails; let any = false; for (const o of L) { o.cost = o.nb.lo.y < 0.24 ? 0 : 1e3; o.lean = null; }
    for (const o of L) if (!o.going && up(o)) for (const [q, at] of o.nails) if (q.of === undefined && q.at && q.enabled && up(q) && !q.failing && !(q.roof && !borne(this.V, H, q.at))) { const dy = o.nb.mid.y - at.y, c = 0.3 + (dy < -0.25 ? -dy * 0.45 : 0) + Math.hypot(o.nb.mid.x - at.x, o.nb.mid.z - at.z) * 0.35; if (c < o.cost) { o.cost = c; o.lean = q; } }
    for (let k = 0, more = true; more && k < 14; k++) { more = false; for (const o of L) { if (o.going || !up(o) || o.gone) continue; for (const [q, at] of o.nails) { if (q.of === undefined || q.going || !up(q) || q.gone || !q.enabled || q.cost > 50) continue; const dy = o.nb.mid.y - at.y, out = Math.hypot(o.nb.mid.x - at.x, o.nb.mid.z - at.z) + Math.hypot(q.nb.mid.x - at.x, q.nb.mid.z - at.z) * 0.5; let c = q.cost + 0.06 + out * 0.33 + (q.frame ? 0 : 0.55); if (dy < -0.2) c += (o.stone ? 9 : o.dusty ? 0.9 : 0.42) * -dy; else if (at.y < q.nb.mid.y - 0.2) c += 0.35 * (q.nb.mid.y - at.y); if (c < o.cost - 0.01) { o.cost = c; o.lean = q; more = true; } } } }
    for (const o of L) { if (o.going || !up(o) || o.gone || !o.enabled || o.held) continue; const far = reach(o.part); if (o.cost <= far) continue; any = true; o.dangle = o.cost < 50; this.give(o, o.cost > 50 ? 0.04 + rand() * 0.5 : 0.25 + rand() * 1.7); } void S; return any;
  }
  /** Part o has nothing left to stand on. It creaks for t seconds, and goes. */
  give(o, t) {
    const S = this.S, H = o.H; o.going = true; const t0 = t; S.tasks.push(h => { if (o.gone || !up(o) || !o.enabled || S.clock.rate < 0) { o.going = false; return false; } t -= h * S.fields.timeAt(o.p); if (t > 0) { if (t0 > 0.6 && rand() < h * 3) S.fx.emit(PT.DUST, o.p, V3(0, -0.5, 0), 1.4, 0.2, 0.3); return true; } this.go(o); void H; return false; });
  }
  go(o) {
    this.gone = (this.gone || 0) + 1;
    const S = this.S, H = o.H, W = S.destroy.woods; let to = null, at = null; const p = HANG[o.part] ?? (o.frame && (o.L || 0) > 0.9 ? 0.5 : /^(board|deck|rafter|barge)/.test(o.part) ? 0.45 : /^(fill|tiles)/.test(o.part) ? 0.1 : 0.05), most = S.mobile ? 9 : 22;
    if (this.hung < most && rand() < p * (o.dangle ? 1.5 : 1)) for (const [q, a] of o.nails) if (up(q) && q.enabled && !q.gone && !q.going && !q.failing && (q.of === undefined || q.frame) && (!at || a.y > at.y)) { to = q; at = a; }
    const M = _m.copy(o.m).multiply(o.nb.inv), P = at && at.clone().applyMatrix4(M), out = V3(o.p.x - H.x, 0, o.p.z - H.z); if (out.lengthSq() < 0.01) out.set(1, 0, 0); out.normalize(); o.going = false; o.release(); if (o.fixed) return; o.loosed = S.clock.t;
    if (to) { const d = V3(o.p.x - P.x, 0, o.p.z - P.z); if (d.length() < 0.15) d.copy(out); d.normalize(); o.rb.setAngularDamping(0.7); this.hung++; this.hangs = (this.hangs || 0) + 1; W.hinge(o, to, P, d, 0.25 + rand() * 0.5, 2.9, () => { this.hung--; if (!o.gone) o.rb.setAngularDamping(0.35); }, 9 + rand() * rand() * 70); if (rand() < 0.5) S.audio?.at('creak', o.p, 0.5, 0.25); return; }
    if (o.roofed && /^(tiles|cap|awn|dtile|rafter|barge)/.test(o.part)) { const n = V3(0, 1, 0).applyQuaternion(o.q), d = V3(n.x, 0, n.z); if (d.lengthSq() > 0.02) { d.normalize(); d.y = -Math.hypot(n.x, n.z) / Math.max(0.3, n.y); d.normalize(); } else d.set(0, -1, 0); for (const c of o.cols) c.setFriction(0.12); S.tasks.push(h => { if (o.gone || o.dozing) return false; if (S.clock.t - o.loosed < 2.5) return true; for (const c of o.cols) c.setFriction(0.6); return false; }); o.setVel(d.multiplyScalar(0.9 + rand()).addScaledVector(n, 0.45)); if (rand() < 0.4) S.audio?.at('twig', o.p, 0.5); return; }
    o.setVel(V3(out.x * (0.15 + rand() * 0.5), -0.3, out.z * (0.15 + rand() * 0.5))); o.rb.setAngvel({ x: (rand() - 0.5) * 1.6 + out.z * 0.5, y: (rand() - 0.5) * 0.8, z: (rand() - 0.5) * 1.6 - out.x * 0.5 }, true);
    if (o.dusty) for (let i = 0; i < 2; i++) S.fx.emit(PT.DUST, o.p, V3((rand() - 0.5) * 0.8, -0.4, (rand() - 0.5) * 0.8), 2, 0.4, 1.3); else if (rand() < 0.3) S.audio?.at('snap', o.p, 0.35, 0.2);
  }

  /** A long timber that lands hard breaks in two; plaster and stone leave crumbs. */
  snap(o) {
    const S = this.S, ph = S.phys, g = o.geom; if (!g.boundingBox) g.computeBoundingBox(); const h = g.boundingBox.getSize(V3()).multiplyScalar(0.5), L = [h.x * o.scale.x, h.y * o.scale.y, h.z * o.scale.z], k = L.indexOf(Math.max(...L)); if (!(L[k] > 0.5) || o.halved || o.batch.free.length < 2) { o.hp = Infinity; return; }
    const f = 0.32 + rand() * 0.36, made = [], c0 = g.boundingBox.getCenter(V3()), w = o.rb.angvel(); for (const s of [-1, 1]) { const part = s < 0 ? f : 1 - f, sc = o.scale.clone(), off = c0.clone().multiply(o.scale); sc.setComponent(k, sc.getComponent(k) * part); off.setComponent(k, off.getComponent(k) + s * L[k] * (1 - part) - c0.getComponent(k) * sc.getComponent(k)); for (let i = 0; i < 3; i++) if (i !== k) off.setComponent(i, 0); off.applyQuaternion(o.q); const p = V3().copy(o.p).add(off), hh = h.clone().multiply(sc), q = o.q.clone().multiply(_q.setFromAxisAngle(V3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize(), 0.08));
      const b = ph.add(RAPIER.RigidBodyDesc.dynamic().setTranslation(p.x, p.y, p.z).setRotation(q).setLinvel(o.v.x * 0.5 + (rand() - 0.5) * 2, Math.abs(o.v.y) * 0.25 + rand(), o.v.z * 0.5 + (rand() - 0.5) * 2).setAngvel({ x: w.x + (rand() - 0.5) * 4, y: w.y + (rand() - 0.5) * 4, z: w.z + (rand() - 0.5) * 4 }).setLinearDamping(0.05).setAngularDamping(0.35), [C.cuboid(Math.max(0.03, hh.x), Math.max(0.03, hh.y), Math.max(0.03, hh.z)).setTranslation(c0.x * sc.x, c0.y * sc.y, c0.z * sc.z).setDensity(480).setFriction(0.8).setRestitution(0.05)], { name: 'beam', kind: 'rubble', part: o.part, batch: o.batch, geom: g, scale: sc, area: o.area * part, vol: o.vol * part, L: o.L * part, flammable: o.flammable, float: o.float, tint: o.tint, rubble: true, hp: Infinity, halved: true, burn: o.burn, cold: o.cold }); made.push(b); this.count(b); }
    S.fx.burst(PT.CHIP, o.p, 9, { r: 0.2, speed: 3, up: 1, life: 1.2, size: 0.06, hue: 0.9 }); S.audio?.at('snap', o.p, 0.6, 0.3); o.setEnabled(false); ph.log(() => { made.forEach(b => ph.remove(b)); o.setEnabled(true); });
  }

  tick(dt) {
    const S = this.S; if (S.clock.rate <= 0 || !this.hot.size) return; let left = 2; for (const H of this.hot) { if (!left) break; if ((H.heat = (H.heat ?? 0) - dt) > 0) continue; left--; this.hot.delete(H); H.nails = (H.nails || []).filter(o => !o.gone); this.V.strain(H); if (H.nails.length && this.settle(H)) { this.hot.add(H); H.heat = 0.22; } }
  }
}
