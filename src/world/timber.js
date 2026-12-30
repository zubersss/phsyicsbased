// Trees after something has happened to them. A cut tree stays a tree: each piece keeps the real trunk,
// limbs and leaves and is bounded by the planes that cut it, so it can be cut again and again.
// Only a few near you are the solver's business. The rest fall as light bodies (light.js), and have no body at all
// once they lie still, so a whole wood can come down and go on lying there for nothing.
import * as THREE from 'three';
import { V3, clamp, rand, TAU } from '../core/util.js';
import { RAPIER, PropBatch, hull, stood, TRUNK, CROWN } from '../physics/world.js';
import { Tape } from '../physics/tape.js';
import { chute, fall, horns, light as weightless, resume, rod } from '../physics/light.js';
import { PT } from '../render/particles.js';
import { EDGE } from './shape.js';
import { foliage } from './vegetation.js';

const edges = a => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(a, 3)); return g; };
/** Leaves with, at every corner, the middle of the card it belongs to and how far that card reaches. */
function cards(g) {
  if (g.userData.cards) return g.userData.cards; const P = g.attributes.position.array, I = g.index.array, C = new Float32Array(P.length / 3 * 4), q = new THREE.BufferGeometry(); let a = I[0], b = a; const done = () => { let x = 0, y = 0, z = 0, r = 0; const n = b - a + 1; for (let i = a; i <= b; i++) { x += P[i * 3] / n; y += P[i * 3 + 1] / n; z += P[i * 3 + 2] / n; } for (let i = a; i <= b; i++) r = Math.max(r, Math.hypot(P[i * 3] - x, P[i * 3 + 1] - y, P[i * 3 + 2] - z)); for (let i = a; i <= b; i++) { C[i * 4] = x; C[i * 4 + 1] = y; C[i * 4 + 2] = z; C[i * 4 + 3] = r; } };
  for (let i = 0; i < I.length; i += 3) { const l = Math.min(I[i], I[i + 1], I[i + 2]), h = Math.max(I[i], I[i + 1], I[i + 2]); if (l > b) { done(); a = l; b = h; } else { a = Math.min(a, l); b = Math.max(b, h); } } done(); q.index = g.index; for (const k in g.attributes) q.setAttribute(k, g.attributes[k]); q.setAttribute('aC', new THREE.BufferAttribute(C, 4)); q.boundingSphere = g.boundingSphere; return g.userData.cards = q;
}
/** Cut a solid that is given by its edges with the plane n·p = d: the part in front, the part behind, each round its own middle. */
function part(core, n, d) {
  const a = core.attributes.position.array, two = [[], []], rim = []; for (let i = 0; i < a.length; i += 6) {
    const x = a[i], y = a[i + 1], z = a[i + 2], u = a[i + 3], v = a[i + 4], w = a[i + 5], s = x * n.x + y * n.y + z * n.z - d, t = u * n.x + v * n.y + w * n.z - d; if (s >= 0 === t >= 0) { two[s >= 0 ? 0 : 1].push(x, y, z, u, v, w); continue; }
    const k = s / (s - t), X = x + (u - x) * k, Y = y + (v - y) * k, Z = z + (w - z) * k; rim.push([X, Y, Z]); two[s >= 0 ? 0 : 1].push(x, y, z, X, Y, Z); two[s >= 0 ? 1 : 0].push(X, Y, Z, u, v, w);
  }
  const m = rim.length; if (m < 3) return null; let x = 0, y = 0, z = 0; for (const p of rim) { x += p[0] / m; y += p[1] / m; z += p[2] / m; } const u = _a.set(rim[0][0] - x, rim[0][1] - y, rim[0][2] - z).normalize(), w = _b.crossVectors(n, u); for (const p of rim) p.push(Math.atan2((p[0] - x) * w.x + (p[1] - y) * w.y + (p[2] - z) * w.z, (p[0] - x) * u.x + (p[1] - y) * u.y + (p[2] - z) * u.z)); rim.sort((p, q) => p[3] - q[3]);
  return two.map(e => { let W = 1e-9, cx = x * 1e-9, cy = y * 1e-9, cz = z * 1e-9; for (let i = 0; i < e.length; i += 6) { const l = Math.hypot(e[i] - e[i + 3], e[i + 1] - e[i + 4], e[i + 2] - e[i + 5]); W += l; cx += (e[i] + e[i + 3]) / 2 * l; cy += (e[i + 1] + e[i + 4]) / 2 * l; cz += (e[i + 2] + e[i + 5]) / 2 * l; } cx /= W; cy /= W; cz /= W; for (let i = 0; i < m; i++) { const p = rim[i], q = rim[(i + 1) % m]; e.push(p[0], p[1], p[2], q[0], q[1], q[2]); } const f = new Float32Array(e.length); for (let i = 0; i < f.length; i += 3) { f[i] = e[i] - cx; f[i + 1] = e[i + 1] - cy; f[i + 2] = e[i + 2] - cz; } const g = edges(f); g.userData.centre = V3(cx, cy, cz); g.userData.rim = V3(x, y, z); return g; });
}

const C = RAPIER.ColliderDesc, UP = V3(0, 1, 0), MAX = 2048, W = 16, PLANES = 11, NEAR = 45 * 45, FAR = 70 * 70, ONE = V3(1, 1, 1), _m = new THREE.Matrix4(), _n = new THREE.Matrix4(), _a = V3(), _b = V3(), _w = V3(), _g = V3(), _q = new THREE.Quaternion(), _s = new THREE.Sphere();
export class Timber {
  constructor(sim) {
    this.sim = sim; this.list = []; this.loose = []; this.lent = []; this.ids = Array.from({ length: MAX }, (_, i) => MAX - 1 - i); this.data = new Float32Array(W * MAX * 4); this.rows = new Set(); this.batches = new Map(); this.at = 0;
    const t = this.tex = new THREE.DataTexture(this.data, W, MAX, THREE.RGBAFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; sim.veg.cutU.tCut.value = t; sim.phys.rods = x => this.shape(x);
  }
  /** How much is awake in the solver, and how much it can take. */
  get nb() { return this.sim.phys.awake; }
  set nb(v) { this.sim.phys.awake = v; }
  get cap() { return this.sim.phys.quota; }
  /** Where the trunk runs: eight rings, measured from the mesh itself. */
  axis(sp) {
    if (sp.axis) return sp.axis; const P = sp.wood[0].attributes.position, D = sp.wood[0].attributes.aD, v = []; for (let i = 0; i < P.count; i++) if (D.getY(i) === 0 && (D.getX(i) > 0 || P.getY(i) <= 0.02)) v.push([P.getX(i), P.getY(i), P.getZ(i)]);
    const top = Math.max(1, ...v.map(e => e[1])), out = []; for (let k = 0; k < 8; k++) { const y = k / 7 * top; let w = 0, x = 0, z = 0, r = 0; for (const e of v) { const g = Math.exp(-(((e[1] - y) / (top / 10)) ** 2)) + 1e-9; w += g; x += e[0] * g; z += e[2] * g; } x /= w; z /= w; for (const e of v) r += Math.hypot(e[0] - x, e[2] - z) * (Math.exp(-(((e[1] - y) / (top / 10)) ** 2)) + 1e-9); out.push({ x, y, z, r: clamp(r / w, sp.R * 0.12, sp.R * 1.5) }); }
    return (sp.axis = { top, rings: out });
  }
  /** The solid part of a trunk, in the tree's own metres: only its edges, eight rings and the lines between them. Everything that is asked of it, how thick, how long, where it touches, the edges know. */
  core(t) {
    const sp = this.sim.veg.species[t.sp], A = this.axis(sp); if (!sp.edges) { const E = [], S = 6, at = (k, j) => { const r = A.rings[k], a = j / S * TAU; return [r.x + Math.cos(a) * r.r, k ? r.y : -0.15, r.z + Math.sin(a) * r.r]; }; for (let k = 0; k < 8; k++) for (let j = 0; j < S; j++) { E.push(...at(k, j), ...at(k, j + 1)); if (k < 7) E.push(...at(k, j), ...at(k + 1, j)); } sp.edges = Float32Array.from(E); }
    return edges(sp.edges.map(v => v * t.s));
  }

  // --- pieces
  /** Describe anything wooden (standing tree, felled tree, piece) as a piece that can be split. */
  whole(t, p, q) { return { t, core: this.core(t), c: V3(), planes: [], p, q, v: V3(), burn: t.burn }; }
  make(t, core, c, planes, p, q, o = {}) {
    if (!this.ids.length) this.drop(this.least()); const sp = this.sim.veg.species[t.sp], A = this.axis(sp), id = this.ids.pop(), pos = core.attributes.position.array, box = new THREE.Box3().setFromBufferAttribute(core.attributes.position), size = box.getSize(V3());
    const x = { t, id, core, c, planes, p: p.clone(), q: q.clone(), burn: o.burn || 0, body: null, L: Math.max(size.x, size.y, size.z), S: size, born: this.sim.clock.t }; x.R = Math.max(0.08, Math.min(size.x, size.z, size.y) * 0.5); x.vol = Math.max(0.0008, size.x * size.y * size.z * 0.6);
    // too many planes: forget the one furthest from what is left
    while (planes.length > PLANES) { let far = 0, fd = -1; planes.forEach((e, i) => { let m = 1e9; for (let k = 0; k < pos.length; k += 9) m = Math.min(m, e[0] * (pos[k] + c.x) + e[1] * (pos[k + 1] + c.y) + e[2] * (pos[k + 2] + c.z) - e[3]); if (m > fd) { fd = m; far = i; } }); planes.splice(far, 1); }
    const inside = (X, Y, Z) => planes.every(e => e[0] * X + e[1] * Y + e[2] * Z >= e[3]); x.leafy = false; x.rad = x.L * 0.6 + 0.3; const chk = (geom, step) => { const P = geom.attributes.position; let n = 0; for (let i = 0; i < P.count; i += step) { const X = P.getX(i) * t.s, Y = P.getY(i) * t.s, Z = P.getZ(i) * t.s; if (inside(X, Y, Z)) { n++; x.rad = Math.max(x.rad, Math.hypot(X - c.x, Y - c.y, Z - c.z) + 0.4); } } return n; }; if (sp.leaves) x.leafy = chk(sp.leaves[0], 13) > 0; chk(sp.wood[0], 17);
    this.row(x); this.list.push(x); (t.pieces ||= []).push(x); if (o.stand) { x.stand = true; if (x.p.distanceToSquared(this.sim.focus) < NEAR) this.solid(x, { fixed: true }); } else if (o.light) this.cast(x, o.v, o.rest); else this.solid(x, o); return x;
  }
  /** Of all that lies about, what would be missed least: the smallest, seen from here. */
  least() { const f = this.sim.focus; let b = this.list[0], m = 1e9; for (const x of this.list) { if (x.body?.held || x.loose && x.loose.rest < 0.5) continue; const d = x.L / (20 + x.p.distanceTo(f)); if (d < m) { m = d; b = x; } } return b; }
  /** What the shaders need to know of a piece: its cuts, and where the trunk runs. */
  row(x) {
    const { t, id, planes } = x, sp = this.sim.veg.species[t.sp], A = this.axis(sp), d = this.data, k = id * W * 4; for (let i = 0; i < PLANES; i++) { const e = planes[i]; if (e) d.set(e.length > 4 ? e.slice(0, 4) : e, k + i * 4); else d.set([0, 0, 0, -1e6], k + i * 4); } const jag = [0, 0]; planes.forEach((e, i) => { if (e[4]) jag[e[4] > 0 ? 0 : 1] += 2 ** i; }); let far = 0; for (const e of planes) far = Math.max(far, Math.abs(e[4] || 0)); d.set([A.top * t.s, sp.R * t.s, jag[0] + Math.min(0.99, far / 2), jag[1]], k + PLANES * 4); for (let i = 0; i < 4; i++) { const a = A.rings[i * 2], b = A.rings[i * 2 + 1]; d.set([a.x * t.s, a.z * t.s, b.x * t.s, b.z * t.s], k + (12 + i) * 4); } this.rows.add(id);
  }
  /** Only the rows that changed go to the graphics chip. */
  upload() { if (!this.rows.size) return; const g = this.sim.R.gl, gl = g.getContext(), own = g.properties.get(this.tex).__webglTexture; if (!own) { this.tex.needsUpdate = true; this.rows.clear(); return; } g.state.activeTexture(gl.TEXTURE0); g.state.bindTexture(gl.TEXTURE_2D, own); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); for (const r of this.rows) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, r, W, 1, gl.RGBA, gl.FLOAT, this.data, r * W * 4); this.rows.clear(); }
  /** Its crown, where that is still on it: [x, y, z, radius] seen from the middle of the piece. */
  crown(x) { const t = x.t, cy = t.H * 0.72, A = this.axis(this.sim.veg.species[t.sp]).rings[5], r = Math.min(2.2, t.H * 0.15), X = A.x * t.s, Z = A.z * t.s; return x.leafy && x.planes.every(e => e[0] * X + e[1] * cy + e[2] * Z - e[3] > -r * 0.2) ? [X - x.c.x, cy - x.c.y, Z - x.c.z, r] : null; }
  /** The few balls it is to the ground when it falls without the solver. */
  shape(x) { return x.shape ||= x.S.y > x.R * 5 ? rod(x.S.y * 0.5, x.R, this.crown(x)) : horns(x.core); }
  /** Let a piece fall as a light body, or lie where it is. */
  cast(x, v, rest = false) { const l = x.loose = weightless({ t: x.t, x, q: x.q.clone(), p: x.p.clone(), v: v ? v.clone() : V3(), w: V3(), L: x.L, R: clamp(x.R, 0.12, 0.6), air: 0.012, float: 1.5, h: new Tape(), hT: 0 }, this.shape(x)); if (rest) { l.v.set(0, 0, 0); l.rest = 1; } this.loose.push(l); return l; }
  /** Down the cut it goes: n is its normal, `at` its middle, r how far it reaches. */
  slip(x, n, at, r, wait) { const l = x.loose; if (!l) return; x.seat = null; l.path = l.slide = chute(l.p, n, at, r * 1.25, r * 1.1 + 0.05, wait, () => this.sim.phys.stir(l)); l.bed = l.path.bed; l.rest = 0; }
  /** Some things have left their places (x, y, z, reach, when): what stood on them stands on nothing now. A top that was cut level remembers the face it stands on (seat). */
  stirred(T, n) { for (const l of this.loose) { const s = l.x?.seat; if (!s || l.rest < 0.5) continue; for (let i = 0; i < n; i += 5) if (stood(s, T, i)) { l.rest = l.lie = 0; l.bed = null; l.x.seat = null; break; } } }
  settle(x) { const i = this.loose.indexOf(x.loose); if (i >= 0) this.loose.splice(i, 1); x.loose = null; }
  /** Give a piece its rigid body. */
  solid(x, o = {}) {
    const { phys } = this.sim, t = x.t, cols = [(hull(x.core.attributes.position.array) || C.ball(x.R)).setDensity(o.fixed ? 900 : 430).setFriction(0.85).setCollisionGroups(TRUNK)]; const cr = this.crown(x); x.crown = !!cr; if (cr) cols.push(C.ball(cr[3]).setTranslation(cr[0], cr[1], cr[2]).setDensity(9).setFriction(1).setCollisionGroups(CROWN));
    const rb = (o.fixed ? RAPIER.RigidBodyDesc.fixed() : RAPIER.RigidBodyDesc.dynamic()).setTranslation(x.p.x, x.p.y, x.p.z).setRotation(x.q).setLinearDamping(0.08).setAngularDamping(0.5), b = x.body = phys.add(rb, cols, { name: 'tree', kind: 'timber', area: clamp(x.L * x.R * 1.4 + (x.crown ? 3 : 0), 0.02, 6), vol: x.vol, float: 1.15, flammable: true, sliceable: false, wood: x, L: x.L, fixed: !!o.fixed, strength: 260, sync: B => { x.p.copy(B.p); x.q.copy(B.q); x.burn = Math.max(x.burn, B.burn || 0); } }); b.burn = x.burn; b.onRemove = () => { if (x.body === b) x.body = null; }; if (o.fixed) b.onRelease = () => { x.stand = false; phys.log(() => { x.stand = true; }); this.sim.destroy.woods.stump(x); }; if (o.v) b.setVel(o.v); return b;
  }
  /** Out of the world for good, or until time is wound back. */
  drop(x) { const i = this.list.indexOf(x), b = x.body; this.settle(x); if (i >= 0) { this.list.splice(i, 1); this.ids.push(x.id); } if (b) { x.body = null; this.sim.phys.remove(b); } }
  hide(x) { const i = this.list.indexOf(x); if (i < 0) return; x.kept = x.loose; this.settle(x); this.list.splice(i, 1); this.ids.push(x.id); x.body?.setEnabled(false, true); }
  show(x) { if (this.list.includes(x)) return; if (!this.ids.length) this.drop(this.least()); x.id = this.ids.pop(); this.row(x); this.list.push(x); const b = x.body; if (b && !b.gone) b.setEnabled(true); else if (x.kept) { x.loose = x.kept; this.loose.push(x.loose); } else if (!x.stand) this.solid(x); x.kept = null; }

  /** Cut along the plane through `o` with normal `n`. `x` is a standing tree, a felled one or a piece. Returns the parts, the one on the side of `n` first. A `clean` cut moves nothing and throws nothing. */
  split(x, n, o, push = 1.2, clean = false, { jag = 0, light = false, still = false } = {}) {
    const S = this.sim, { phys, fx, destroy } = S; let src = x, restore, v = V3(), standing = false, t = x.t || x; // wood is always cut; past what the solver can carry its pieces fall as light bodies
    if (x.type === 'tree') {
      if (!t.alive || t.soft) return 0; const b = t.felled && t.body, l = t.loose; const q = new THREE.Quaternion(), p = V3(), s = V3(); t.m.decompose(p, q, s); src = this.whole(t, p, q); standing = !t.felled; if (b) v.copy(b.v); if (l) v.copy(l.v);
      restore = () => { t.alive = true; t.gone = false; t.pieces = null; if (standing) { t.felled = false; destroy.felled.delete(t); destroy.stand(t); } else if (b && !b.gone) b.setEnabled(true); else if (l) this.loose.push(l); };
    } else { if (x.body) v.copy(x.body.v); else if (x.loose) v.copy(x.loose.v); const was = this.list.includes(x); if (!was) return 0; restore = () => this.show(x); }
    const lay = standing || !!(src.body?.dozing || src.stand || (x.loose || t.loose)?.rest > 0.4); still &&= lay; light ||= still || !phys.spare(src.p, src.L || t.H, S.focus);
    const iq = src.q.clone().invert(), ln = n.clone().applyQuaternion(iq), lo = V3().subVectors(o, src.p).applyQuaternion(iq), ld = ln.dot(lo), parts = part(src.core, ln, ld); if (!parts) return 0;
    const dims = parts.map(g => new THREE.Box3().setFromBufferAttribute(g.attributes.position).getSize(V3())); if (dims.some(d => Math.max(d.x, d.y, d.z) < 0.07 || Math.min(d.x, d.y, d.z) < 0.012)) return 0;
    if (x.type === 'tree') { if (standing) destroy.unseat(t); else if (t.body) t.body.setEnabled(false); else if (t.loose) this.loose.splice(this.loose.indexOf(t.loose), 1); t.alive = false; t.gone = true; t.felled = true; } else this.hide(x);
    const made = parts.map((g, i) => {
      const k = i ? -1 : 1, off = g.userData.centre, c = off.clone().add(src.c), p = off.clone().applyQuaternion(src.q).add(src.p), pl = src.planes.map(e => e.slice()); pl.push([ln.x * k, ln.y * k, ln.z * k, (ld + ln.dot(src.c)) * k, jag * k]); let low = 1e9; const a = g.attributes.position; for (let j = 0; j < a.count; j++) low = Math.min(low, a.getY(j) + c.y); const rooted = (standing || src.stand) && low < 0.1 && (clean && Math.abs(ln.y) <= 0.3 || Math.abs(ln.y) > 0.3 && ln.y * k < 0);
      const y = this.make(t, g, c, pl, p, src.q, { burn: src.burn, stand: rooted, light, rest: clean && lay && (still || i > 0), v: rooted ? null : v.clone().addScaledVector(n, k * push * 0.7).add(V3(0, push * 0.35, 0)) }); if (!rooted && low < 0.1 && (src.roots || t.roots)) y.roots = src.roots || t.roots; if (i ? src.seat : still && !rooted) y.seat = i ? src.seat : g.userData.rim.clone().applyQuaternion(src.q).add(src.p); return y;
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
    const { phys, destroy, clock, fx } = this.sim; destroy.unseat(t); const save = t.m.clone(), q = new THREE.Quaternion(), p = V3(); t.m.decompose(p, q, _a); t.felled = true; const l = this.float(t, p.add(_b.set(0, t.H / 2, 0).applyQuaternion(q)), q, dir.clone().setY(0).normalize().multiplyScalar(push).add(V3(0, 1, 0))); l.w.crossVectors(UP, dir).normalize().multiplyScalar(push * 0.3); destroy.felled.add(t);
    if (rand() < 0.4) fx.burst(PT.DUST, V3(t.x, t.y, t.z), 4, { r: 1, speed: 2, up: 2, life: 1.6, size: 0.8 }); if (t.kind !== 'snag') fx.burst(PT.LEAF, V3(t.x, t.y + t.H * 0.7, t.z), 6, { r: t.H * 0.2, speed: 2, life: 6, size: 0.15, hue: t.hue });
    phys.log(() => { this.unloose(t); t.m.copy(save); t.felled = false; destroy.felled.delete(t); destroy.stand(t); }); destroy.regrow.push({ t, at: clock.t + 470, save: (t.stood || save).clone() }); return null;
  }
  /** A whole tree as a light body. */
  float(t, p, q, v) { const R = Math.max(0.15, t.R), l = t.loose = weightless({ t, q, p, v, w: V3(), L: t.H, R, air: 0.016, float: 1.5, h: new Tape(), hT: 0 }, rod(t.H * 0.48, R, t.kind === 'snag' ? null : [0, t.H * 0.26, 0, Math.min(2.2, t.H * 0.17)])); this.loose.push(l); return l; }
  unloose(t) { const i = this.loose.indexOf(t.loose); if (i >= 0) this.loose.splice(i, 1); t.loose = null; }
  /** Thrown off what it stood on, with speed v: into the solver while there is room, else light. */
  throw(t, p, q, v) { const S = this.sim; if (S.phys.spare(p, t.H, S.focus)) S.destroy.trunk(t, p, q, t.H).setVel(v); else this.float(t, p.clone(), q.clone(), v.clone()); }
  fly(l, dt) {
    const S = this.sim, p = l.p, d = p.distanceToSquared(S.focus), n = clamp(Math.ceil(dt * 30 - 0.01), 1, 12); l.near = d < 3600; for (let i = 0; i < n; i++) fall(l, dt / n, S.fields, S.terrain); p.x = clamp(p.x, 4 - EDGE, EDGE - 4); p.z = clamp(p.z, 4 - EDGE, EDGE - 4);
    if (l.thud > 1.6 && d < 14400 && (this.knock || 0) < S.time) { this.knock = S.time + 0.07; S.thud({ p, area: Math.min(3, l.L * 0.3), kind: 'timber' }, l.thud); } l.thud = 0; this.pose(l);
  }
  pose(l) { const t = l.t, x = l.x; if (x) { x.p.copy(l.p); x.q.copy(l.q); return; } t.m.compose(l.p, l.q, ONE).multiply(_m.makeTranslation(0, -l.L / 2, 0)).multiply(_n.makeScale(t.s, t.s, t.s)); }
  /** Turn a light tree into a real body once it matters. */
  firm(l) {
    const i = this.loose.indexOf(l); if (i < 0) return null; const { phys, destroy: D } = this.sim, { t, x } = l, lay = l.rest > 0.4; this.loose.splice(i, 1); let b; if (x) { x.loose = null; b = this.solid(x, { v: lay ? null : l.v }); } else { t.loose = null; b = D.trunk(t, l.p, l.q, l.L, 0); if (!lay) b.setVel(l.v); } if (!lay) b.rb.setAngvel(l.w, true);
    phys.log(() => { if (b.from !== l) return; phys.remove(b); this.back(b, l); }); b.from = l; if (lay) { b.doze(); this.lent.push(b); } return b;
  }
  /** And back again, when nobody is near it any more. */
  back(b, l) { const { t, x } = l; b.from = null; if (x) { x.body = null; if (!this.list.includes(x)) return; x.loose = l; } else { t.body = null; t.loose = l; } if (!this.loose.includes(l)) this.loose.push(l); }

  tick(dt) {
    const S = this.sim, rew = S.clock.rate < 0, F = S.fields, on = F.list.length > 0, f = S.focus, L = this.loose, q = this.q = (this.q || 0) + 1; let k = S.mobile ? 2 : 4;
    for (let i = L.length - 1; i >= 0; i--) { const l = L[i]; if (l.x?.G) continue; if (rew) { const s = l.h.back(S.clock.t); if (s) { l.p.set(s[0], s[1], s[2]); l.q.set(s[3], s[4], s[5], s[6]).normalize(); l.v.set(0, 0, 0); l.stale = true; this.pose(l); } continue; } if (l.stale) { l.stale = false; resume(l); }
      if (l.rest < 0.5) { this.fly(l, dt); if ((l.hT += dt) > 0.11 || l.rest >= 0.5) { l.hT = 0; l.h.push(S.clock.t, [l.p.x, l.p.y, l.p.z, l.q.x, l.q.y, l.q.z, l.q.w]); } if (l.rest >= 0.5) { l.floor = S.terrain.height(l.p.x, l.p.z); l.wl = S.terrain.waterLevel(l.p.x, l.p.z); } continue; }
      if ((q + i) % 9) continue; if (on && (F.windAt(l.p, _w).lengthSq() > 260 || F.accelAt(l.p, _g) < 0.7 || _g.lengthSq() > 20 && _g.y > -3)) { l.rest = 0; if (l.x) l.x.seat = null; S.phys.stir(l); continue; }
      const h = S.terrain.height(l.p.x, l.p.z); if (l.floor === undefined) l.floor = h; else if (h < l.floor - 0.12) { l.floor = h; l.rest = l.lie = 0; l.bed = null; continue; } if (l.wl !== undefined) { const y = S.terrain.waterLevel(l.p.x, l.p.z), a = Math.max(y, h), z = Math.max(l.wl, h); if (Math.abs(a - z) > 0.1 && Math.min(a, z) < l.p.y + 0.3 && Math.max(a, z) > l.p.y - 0.5) { l.wl = y; l.rest = l.lie = 0; continue; } } if (k > 0 && l.p.distanceToSquared(f) < NEAR) { k--; this.firm(l); } }
    if (rew) return; const { lent, list } = this; if (lent.length) { const j = q % lent.length, b = lent[j]; if (b.gone || !b.dozing || !b.from) { b.from = null; lent[j] = lent[lent.length - 1]; lent.pop(); } else if (b.p.distanceToSquared(f) > FAR) { const l = b.from; lent[j] = lent[lent.length - 1]; lent.pop(); b.enabled = false; b.onRemove = null; S.phys.remove(b); this.back(b, l); } }
    // stumps have a body only where somebody might walk into them, or something pulls at them
    for (let n = Math.min(list.length, 40); n > 0; n--) { const x = list[this.at = (this.at + 1) % list.length]; if (!x.stand || x.G) continue; const d = x.p.distanceToSquared(f), pull = on && F.list.some(e => e.p.distanceToSquared(x.p) < e.r * e.r); if (!x.body) { if (k > 0 && (d < NEAR || pull)) { k--; this.solid(x, { fixed: true }); } } else if (d > FAR && !pull && x.body.fixed) { const b = x.body; x.body = null; b.enabled = false; S.phys.remove(b); } }
  }
  /** What the pieces of one kind of tree are drawn with: three stages for the eye, and a fourth, plain, for the shadow maps alone. */
  batch(sp, t, l) {
    const key = t.sp * 4 + l; let B = this.batches.get(key); if (B) return B; const sf = this.sim.veg.cutFor(t.kind), at = G => G[Math.min(l, 2, G.length - 1)], o = l > 2 ? { main: false } : { shadow: false }, w = l > 2 ? sp.wood[Math.min(sp.wood.length - 1, 2)] : at(sp.wood); B = [new PropBatch(this.sim.R, w, sf.wood, l > 2 ? 240 : 120, o), sp.leaves ? new PropBatch(this.sim.R, cards(l > 2 ? sp.leaves[1] : at(sp.leaves)), sf.leaf, l > 2 ? 240 : 120, l > 2 && sp.leaves.length > 2 ? { ...o, shades: [null, null, cards(sp.leaves[2])], ...(sp.high ? { crown: true, cascades: [1, 2] } : {}) } : o) : null]; B.forEach(p => p?.begin()); this.batches.set(key, B); return B;
  }
  /** Draw every piece at a level of detail that suits its distance. */
  draw(cam, frustum) {
    this.upload(); const V = this.sim.veg; for (const B of this.batches.values()) for (const p of B) p?.begin();
    for (const x of this.list) { const d = x.p.distanceTo(cam); _s.center.copy(x.p); _s.radius = x.rad; if (d > 320 || !frustum.intersectsSphere(_s) && d > 45 || x.rad < d * 0.003) continue;
      // Every piece is drawn as its whole tree, cut off where it was cut, so a wood full of pieces is many times the wood: they thin out with distance as standing trees do, the small ones sooner, and their shadows come from a plain one.
      const sp = V.species[x.t.sp], lod = x.t.lod || [36, 100], near = clamp(x.L / (x.t.H * 0.7), 0.5, 1), l = d < lod[0] * near ? 0 : d < lod[1] * near ? 1 : 2, B = this.batch(sp, x.t, l), Z = this.batch(sp, x.t, 3);
      const s = x.t.s, M = x.G ? _n.copy(x.G).multiply(_m.compose(x.p, x.q, ONE)) : _n.compose(x.p, x.q, ONE); M.multiply(_m.makeTranslation(-x.c.x, -x.c.y, -x.c.z)).multiply(_m.makeScale(s, s, s)); const w = x.was, h = x.t.hue ?? 0, at = x.G ? null : x.p; for (const [L, o] of [[B, w], [Z, null]]) { const fo = foliage(x.burn, x.t.bare, x.t.cold ?? x.cold); L[0].push(M, h, fo, x.t.seed, x.id, o, at, x.rad); if (x.leafy) L[1]?.push(M, h, fo, x.t.seed, x.id, o, at, x.rad); } const e = M.elements, k = x.was ||= new Float32Array(12); for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) k[r * 4 + c] = e[c * 4 + r]; }
    for (const B of this.batches.values()) for (const p of B) p?.end(); this.sim.destroy.woods.draw(cam);
  }
}
