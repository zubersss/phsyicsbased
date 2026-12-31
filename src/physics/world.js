// Rigid bodies. Rapier solves contacts; this layer adds what the powers need: per-object time scale,
// wind drag and gravity fields, buoyancy, slicing, breaking and a rewindable history.
import * as THREE from 'three';
import RAPIER from '../../vendor/rapier.js';
import { V3, clamp, rand } from '../core/util.js';
import { N, EDGE, TILE, SPAN } from '../world/terrain.js';
import { ST, LINE } from '../world/stage.js';
import { Tape } from './tape.js';
import { fall, horns, light, resume, rod } from './light.js';

export { RAPIER };
const _a = V3(), _b = V3(), _w = V3(), _acc = V3(), _f = V3(), _q = new THREE.Quaternion(), ONE = V3(1, 1, 1);
export const HZ = 15;
/** Did what stands with its foot at s stand on the thing that left its place at T[i]? */
export const stood = (s, T, i) => { const r = T[i + 3] * 1.15 + 0.4, x = s.x - T[i], y = s.y - T[i + 1], z = s.z - T[i + 2]; return x * x + y * y + z * z < r * r; };
/** Longer than this, a piece never goes into the solver: it would have to be tried against every scrap of ground under it. */
const BULK = 10;

/** The hull of a thing with no more corners than a hand could feel: the furthest point each of 26 ways. */
const WAYS = []; for (let x = -1; x < 2; x++) for (let y = -1; y < 2; y++) for (let z = -1; z < 2; z++) if (x || y || z) WAYS.push([x, y, z]);
export function hull(a) {
  if (a.length > 90) { const pick = new Set(); for (const [x, y, z] of WAYS) { let best = -1e9, at = 0; for (let i = 0; i < a.length; i += 3) { const d = a[i] * x + a[i + 1] * y + a[i + 2] * z; if (d > best + 1e-5) { best = d; at = i; } } pick.add(at); } const v = []; for (const i of pick) v.push(a[i], a[i + 1], a[i + 2]); const h = v.length > 11 && RAPIER.ColliderDesc.convexHull(new Float32Array(v)); if (h) return h; }
  return RAPIER.ColliderDesc.convexHull(a);
}
/** A long round thing along y, as a string of capsules. One cylinder the length of a tree has to be tried against every scrap of ground under its whole shadow. */
/** Leaves give way to leaves and to wood: in a heap of fallen trees only the trunks hold each other up. */
export const CROWN = 0x0002fffd, TRUNK = 0x0004fffd, STILL = 0x0008fff7; // and what never moves need not be tried against its like

export function pole(half, r, density) {
  const n = clamp(Math.round(half * 2 / 3.2), 1, 4), seg = half * 2 / n, h = Math.max(0.01, seg / 2 - r * 0.5), k = seg / (2 * h + r * 4 / 3), out = []; for (let i = 0; i < n; i++) out.push(RAPIER.ColliderDesc.capsule(h, r).setTranslation(0, -half + seg * (i + 0.5), 0).setDensity(density * k)); return out;
}

/** How a thing moved between two pictures: `a` holds its placement now, `b` the one before, as three rows of four.
 *  Writes the step it took and the turn it made to `m`. Says whether there was any. */
export function drift(m, o, a, i, b, j) {
  const x = a[i + 3] - b[j + 3], y = a[i + 7] - b[j + 7], z = a[i + 11] - b[j + 11]; let u = 0, v = 0, w = 0, any = x !== 0 || y !== 0 || z !== 0; for (let k = 0; k < 3; k++) { const X = a[i + k], Y = a[i + 4 + k], Z = a[i + 8 + k], p = b[j + k], q = b[j + 4 + k], r = b[j + 8 + k]; if (X === p && Y === q && Z === r) continue; const l = 0.5 / (p * p + q * q + r * r + 1e-9); u += (q * Z - r * Y) * l; v += (r * X - p * Z) * l; w += (p * Y - q * X) * l; any = true; }
  if (!any || x * x + y * y + z * z > 9 || u * u + v * v + w * w > 4) { m[o] = m[o + 1] = m[o + 2] = m[o + 4] = m[o + 5] = m[o + 6] = 0; return false; } m[o] = x; m[o + 1] = y; m[o + 2] = z; m[o + 4] = u; m[o + 5] = v; m[o + 6] = w; return true;
}
export const drifting = (g, cap) => { const b = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * 8), 8).setUsage(THREE.DynamicDrawUsage); g.setAttribute('iM', new THREE.InterleavedBufferAttribute(b, 4, 0)); g.setAttribute('iW', new THREE.InterleavedBufferAttribute(b, 4, 4)); return b; };

/** Instanced drawing for one prop shape. What it holds is copied, piece by piece, into the picture and into each shadow
 *  map only if it would show there: a village has thousands of parts and most are behind you or too far off to matter. */
export class PropBatch {
  constructor(R, geom, surf, cap, { shadow = true, main = true, cascades = [0, 1, 2], shades = null, crown = false } = {}) { // shades: what throws the shadow in each map, where that is not the thing itself; crown: its shadow is left to the two wider maps, as it is for standing trees
    this.R = R; this.cap = cap; this.free = Array.from({ length: cap }, (_, i) => cap - 1 - i); this.data = new Float32Array(cap * 16); this.geom = geom; this.max = 0; this.n = 0; this.now = false;
    geom.boundingSphere || geom.computeBoundingSphere(); this.mid = geom.boundingSphere.center; this.rad = geom.boundingSphere.radius;
    const afar = geom.userData.far, rack = surf.rack && !surf.rack.sealed ? surf.rack : null; const lot = (opts, geom = this.geom) => { if (rack) { const id = rack.shape(geom, this); if (id >= 0) return { buf: { array: new Float32Array(cap * 16) }, rack, id, k: opts.cascades ? opts.cascades[0] + 1 : 0, g: null, m: null }; } const buf = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * 16), 16).setUsage(THREE.DynamicDrawUsage), g = new THREE.InstancedBufferGeometry(); g.index = geom.index; for (const k in geom.attributes) g.setAttribute(k, geom.attributes[k]);['iA', 'iB', 'iC', 'iT'].forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(buf, 4, i * 4))); g.instanceCount = 0; const m = R.add(g, surf, opts); m.visible(false); return { buf, g, m }; };
    this.was = new Float32Array(cap * 16); if (main) { this.view = lot({ shadow: false }); this.view.mv = this.view.rack ? { array: new Float32Array(cap * 8) } : drifting(this.view.g, cap); if (afar) { this.dim = lot({ shadow: false }, afar); this.dim.mv = this.dim.rack ? { array: new Float32Array(cap * 8) } : drifting(this.dim.g, cap); } } this.crown = crown; this.ball = null; this.sh = shadow ? [0, 1, 2].map(c => (cascades.includes(c) ? lot({ main: false, cascades: [c] }, shades?.[c] || afar || geom) : null)) : []; this.g = this.view?.g || null; R.casters.add(this);
    this.mesh = { remove: () => { for (const l of [this.view, this.dim, ...this.sh].filter(Boolean)) if (!l.rack) { l.m.remove(); if (l !== this.view) l.g.dispose(); } R.casters.delete(this); } };
  }
  drop() { this.mesh.remove(); this.g?.dispose(); this.dim?.g?.dispose(); }
  slot() { const s = this.free.pop(); if (s === undefined) return -1; this.max = Math.max(this.max, s + 1); return s; }
  release(s) { if (s < 0) return; this.data.fill(0, s * 16, s * 16 + 16); this.free.push(s); }
  set(s, m, t0 = 0, t1 = 0, t2 = 0, t3 = 0) { if (s < 0) return; const e = m.elements, a = this.data, o = s * 16; a[o] = e[0]; a[o + 1] = e[4]; a[o + 2] = e[8]; a[o + 3] = e[12]; a[o + 4] = e[1]; a[o + 5] = e[5]; a[o + 6] = e[9]; a[o + 7] = e[13]; a[o + 8] = e[2]; a[o + 9] = e[6]; a[o + 10] = e[10]; a[o + 11] = e[14]; a[o + 12] = t0; a[o + 13] = t1; a[o + 14] = t2; a[o + 15] = t3; }
  hide(s) { this.data.fill(0, s * 16, s * 16 + 12); }
  /** Immediate mode: begin(), then push() each instance every frame. */
  begin() { this.n = 0; this.now = true; }
  push(m, t0, t1, t2, t3, was = null, c = null, r = 0) { if (this.n >= this.cap) return; const s = this.n++, o = s * 16; this.set(s, m, t0, t1, t2, t3); if (c) { const B = this.ball ||= new Float32Array(this.cap * 4); B[s * 4] = c.x; B[s * 4 + 1] = c.y; B[s * 4 + 2] = c.z; B[s * 4 + 3] = r; } else if (this.ball) this.ball[s * 4 + 3] = 0; if (was) this.was.set(was, o); else for (let i = o; i < o + 12; i++) this.was[i] = this.data[i]; }
  end() { }
  see(R) { if (this.view) this.sort(this.view, R, false); }
  cast(c, R) { if (this.sh[c]) this.sort(this.sh[c], R, true, [0, 0.05, 0.16][c]); }
  sort(l, R, shade, least = 0) { // least: what is smaller than this throws no shadow that would fill a point of the map
    const a = this.data, e = (this.now ? this.n : this.max) * 16, M = this.mid, old = this.was, Q = this.now ? this.ball : null, far = shade ? null : this.dim, b0 = l.buf.array, D0 = shade ? null : l.mv.array, b1 = far?.buf.array, D1 = far?.mv.array, eye = R.cam?.position, reach = R.fineTo || 26; let n0 = 0, h0 = 0, n1 = 0, h1 = 0, f0 = false, f1 = false;
    for (let o = 0; o < e; o += 16) {
      const k = Math.max(a[o] * a[o] + a[o + 4] * a[o + 4] + a[o + 8] * a[o + 8], a[o + 1] * a[o + 1] + a[o + 5] * a[o + 5] + a[o + 9] * a[o + 9], a[o + 2] * a[o + 2] + a[o + 6] * a[o + 6] + a[o + 10] * a[o + 10]); if (k === 0) continue;
      let r = Math.sqrt(k) * this.rad, x = a[o] * M.x + a[o + 1] * M.y + a[o + 2] * M.z + a[o + 3], y = a[o + 4] * M.x + a[o + 5] * M.y + a[o + 6] * M.z + a[o + 7], z = a[o + 8] * M.x + a[o + 9] * M.y + a[o + 10] * M.z + a[o + 11]; if (Q) { const j = o / 4; if (Q[j + 3]) { x = Q[j]; y = Q[j + 1]; z = Q[j + 2]; r = Q[j + 3]; } } if (r < least || !(shade ? R.casts(x, y, z, r, this.crown) : R.sees(x, y, z, r))) continue; if (eye && !shade && r < 1) { const u = x - eye.x, v = y - eye.y, w = z - eye.z; if (r * r < (u * u + v * v + w * w) * 3e-6) continue; } // smaller than a point of the picture: // a part of a thing is where that part is, not where the whole would be
      if (far && eye) { const u = x - eye.x, v = y - eye.y, w = z - eye.z, d = reach + r; if (u * u + v * v + w * w > d * d) { for (let i = 0; i < 16; i++) { const v = a[o + i]; if (b1[n1 + i] !== v) { b1[n1 + i] = v; f1 = true; } } n1 += 16; if (drift(D1, n1 / 2 - 8, a, o, old, o)) h1 = n1 / 2; continue; } }
      for (let i = 0; i < 16; i++) { const v = a[o + i]; if (b0[n0 + i] !== v) { b0[n0 + i] = v; f0 = true; } } n0 += 16; if (D0 && drift(D0, n0 / 2 - 8, a, o, old, o)) h0 = n0 / 2;
    }
    this.fill(l, n0, h0, f0); if (far) this.fill(far, n1, h1, f1); // what is there already is not sent again if (!shade && !this.now) old.set(e < a.length ? a.subarray(0, e) : a);
  }
  fill(l, n, hot, fresh) { if (l.rack) { if (n) l.rack.put(l.k, l.id, l.buf.array, n / 16, l.mv?.array, hot, fresh || hot > 0 || l.hot > 0 || n !== l.n); l.n = n; l.hot = hot; return; } if (l.mv) { const k = Math.max(hot, l.hot || 0); if (k) { l.mv.clearUpdateRanges(); l.mv.addUpdateRange(0, k); l.mv.needsUpdate = true; } l.hot = hot; } l.g.instanceCount = n / 16; l.m.visible(n > 0); if (n && fresh) { l.buf.clearUpdateRanges(); l.buf.addUpdateRange(0, n); l.buf.needsUpdate = true; } }
}

/** Stands in for the solver's half of a thing that has been removed. The history, a pocket or a power may still hold on to such a thing, and to ask the solver about a body it no longer has stops the whole engine. */
const NIL = Object.freeze({ x: 0, y: 0, z: 0, w: 1 }), DEAD = new Proxy({}, { get: (_, k) => (k === 'mass' || k === 'numColliders' ? () => 0 : k === 'isEnabled' || k === 'isValid' ? () => false : () => NIL) });
export class Body {
  constructor(ph, o) {
    Object.assign(this, { ph, name: 'thing', area: 0.6, drag: 1.1, vol: 0.3, tint: rand(), burn: 0, burning: false, flammable: false, metal: false, strength: 0, fixed: false, hp: Infinity, batch: null, slot: -1, scale: ONE, sync: null, sliceable: true, float: 1, enabled: true }, o);
    this.p = V3(); this.q = new THREE.Quaternion(); this.v = V3(); this.m = new THREE.Matrix4(); this.ts = 1; this.h = new Tape(); this.born = ph.clock.t; this.held = false; this.inWater = false; this.cool = 0;
    if (this.batch) this.slot = this.batch.slot(); const t = this.rb.translation(), r = this.rb.rotation(); this.p.set(t.x, t.y, t.z); this.q.set(r.x, r.y, r.z, r.w); this.anchor = { p: this.p.clone(), q: this.q.clone() }; this.draw();
  }
  /** Kilograms. A body the solver has not stepped yet does not know its own weight, so its parts are asked. */
  get mass() { const m = this.rb.mass(); if (m > 0) return m; if (this.kg) return this.kg; let s = 0; for (const c of this.cols || []) s += c.mass(); return (this.kg = s || 1); }
  /** Is it anywhere at all? One body without a place, or out past the stars, stops the solver for good, so it goes back to where it last was. */
  lost(t) {
    if (Math.abs(t.x) + Math.abs(t.y) + Math.abs(t.z) < 2e4) return false; const p = this.p, q = this.q, k = this.ok; if (!(Math.abs(p.x) + Math.abs(p.y) + Math.abs(p.z) < 2e4)) p.set(...(k || [0, 60, 0])); if (!(q.lengthSq() > 0.5)) q.identity();
    this.rb.setTranslation(p, true); this.rb.setRotation(q, true); this.rb.setLinvel({ x: 0, y: 0, z: 0 }, true); this.rb.setAngvel({ x: 0, y: 0, z: 0 }, true); this.v.set(0, 0, 0); return true;
  }
  read() { const t = this.rb.translation(); if (this.lost(t)) return; const r = this.rb.rotation(), v = this.rb.linvel(), k = this.ok ||= [0, 0, 0]; k[0] = t.x; k[1] = t.y; k[2] = t.z; this.p.set(t.x, t.y, t.z); this.q.set(r.x, r.y, r.z, r.w); this.v.set(v.x, v.y, v.z); if (this.ts !== 1) this.v.multiplyScalar(1 / this.ts); }
  draw() { this.m.compose(this.p, this.q, this.scale); if (this.G) this.m.premultiply(this.G); if (this.sync) this.sync(this); if (this.batch) this.batch.set(this.slot, this.m, this.tint, this.burn, this.charge || 0, this.cold !== undefined ? -1 - Math.round(this.cold * 7) : this.ts < 0.5 ? 1 : 0); }
  /** Taken away from where it lay: the snow on it comes along. */
  chill() { this.cold ??= this.ph.T.biome(this.p.x, this.p.z)[3]; }
  setVel(v) { if (this.gone || !(v.lengthSq() < 1e9)) return; if (this.lite) { this.v.copy(v); this.lite.slide = null; this.lite.rest = 0; return; } this.rb.setLinvel({ x: v.x * this.ts, y: v.y * this.ts, z: v.z * this.ts }, true); }
  impulse(v) { if (this.gone || !(v.lengthSq() < 1e18)) return; if (this.fixed) { const k = v.length() / this.mass; if (k > this.strength * 0.55) { this.release(); if (this.kit && k > this.strength * 1.5) { this.ph.smash?.(this, v, k); return; } } else return; } if (this.lite) { this.v.addScaledVector(v, 1 / this.mass); if (v.length() > this.mass * 0.6) this.lite.slide = null; this.lite.rest = 0; return; } this.rb.applyImpulse({ x: v.x * this.ts, y: v.y * this.ts, z: v.z * this.ts }, true); }
  spin(k) { if (this.gone) return; if (this.lite) { this.lite.w.set((rand() - 0.5) * k, (rand() - 0.5) * k, (rand() - 0.5) * k); return; } this.rb.setAngvel({ x: (rand() - 0.5) * k, y: (rand() - 0.5) * k, z: (rand() - 0.5) * k }, true); }
  teleport(p, q, v) { if (this.gone) return; this.rb.setTranslation(p, true); if (q) this.rb.setRotation(q, true); if (v) this.setVel(v); this.p.copy(p); if (q) this.q.copy(q); }
  /** A nailed-down piece (a wall, a fence rail) comes loose. */
  release() { if (!this.fixed || this.gone) return; if (this.dozing) return this.rouse(); this.fixed = false; this.rb.setBodyType(RAPIER.RigidBodyType.Dynamic, true); this.ph.log(() => this.refix()); this.loose = this.ph.clock.t; this.onRelease?.(this); }
  refix() { if (this.gone) return; if (this.lite) this.weigh(); this.rb.setBodyType(RAPIER.RigidBodyType.Fixed, false); this.rb.setTranslation(this.anchor.p, false); this.rb.setRotation(this.anchor.q, false); this.fixed = true; this.loose = 0; this.read(); this.draw(); }
  /** The solver stops dead if something that was hinged this very moment is taken out of the world with the hinge still on it, so the hinge goes first. */
  setEnabled(v, quiet) { if (this.gone) return; if (!v) { this.unhinge?.(); if (this.enabled && !quiet) this.ph.stir(this); } this.enabled = v; this.rb.setEnabled(v && !this.lite); if (this.lite) v ? this.ph.lites.add(this) : this.ph.lites.delete(this); this.ph.shelve(this, !v); if (!v) this.batch ? this.batch.hide(this.slot) : this.sync?.(this, true); else this.draw(); }
  /** Fixed for good, as walls and stumps are, and not just lying where it came to rest. */
  get nailed() { return this.fixed && !this.dozing; }
  /** Pieces of what was cut or felled may do without the solver; everything else is its business. */
  get plain() { return !!(this.cutBy || this.rubble || this.wood || this.tree || this.stone || this.kind === 'block') && !this.giant && (this.kind !== 'hill' || this.freed) && !this.gone; }
  /** Out of the solver: from now on it falls as a light body (light.js). `path` is the cut it goes down first. */
  lighten(path = null) {
    if (this.lite || !this.plain || this.held || !this.enabled || this.nailed || !path && this.think && !this.freed) return null; if (this.dozing) this.rouse(); this.unhinge?.(); const t = this.tree, x = this.wood, g = this.geom || this.batch?.geom; if (!this.horn) { if (!t && !x && !g) return null; this.horn = x ? this.ph.rods(x) : t ? rod(this.L * 0.48, this.R, t.kind === 'snag' ? null : [0, this.L * 0.26, 0, Math.min(2.2, t.H * 0.17)]) : horns(g, this.scale); }
    const w = this.rb.angvel(), l = this.lite = light({ p: this.p, q: this.q, v: this.v, w: V3(w.x, w.y, w.z).multiplyScalar(1 / this.ts), air: Math.min(0.4, 0.6 * this.area * this.drag / this.mass), float: this.float * this.vol * 1000 / this.mass }, this.horn, path || this.path); if (!path) { l.bed = null; if (l.path) resume(l); } this.path = l.path; this.rb.setEnabled(false); this.ph.lites.add(this); return l;
  }
  /** Back into the solver, just as it is now. */
  weigh() { const l = this.lite; if (!l) return; this.lite = null; this.ph.lites.delete(this); this.rb.setTranslation(this.p, false); this.rb.setRotation(this.q, false); this.rb.setEnabled(this.enabled); if (!this.enabled) return; this.rb.setLinvel({ x: this.v.x * this.ts, y: this.v.y * this.ts, z: this.v.z * this.ts }, true); this.rb.setAngvel({ x: l.w.x * this.ts, y: l.w.y * this.ts, z: l.w.z * this.ts }, true); this.slow = this.lay = 0; }
  /** At rest for good: as firm as the ground it lies on, and as cheap, until something touches it. */
  doze() {
    if (this.fixed || this.gone || !this.enabled || this.held || !this.plain || this.burning) return; this.think = null; const l = this.lite; if (l) { this.lite = null; this.ph.lites.delete(this); this.rb.setTranslation(this.p, false); this.rb.setRotation(this.q, false); this.rb.setEnabled(true); } this.rb.setBodyType(RAPIER.RigidBodyType.Fixed, false); this.v.set(0, 0, 0); this.ts = 1; this.fixed = this.dozing = true; this.lies = undefined; this.stiff = this.strength; this.strength = 3; this.shake = 0; this.nap = ++this.ph.seq; this.anchor = { p: this.p.clone(), q: this.q.clone() };
    this.ph.log(() => this.up());
  }
  up() { if (!this.dozing || this.gone) return; this.fixed = this.dozing = false; this.strength = this.stiff; this.rb.setBodyType(RAPIER.RigidBodyType.Dynamic, true); this.slow = this.lay = 0; if (this.jam) this.jam.fill(0); }
  rouse() { const a = this.anchor; this.up(); this.ph.stir(this); this.ph.log(() => { if (this.gone) return; this.anchor = a; this.refix(); this.dozing = true; this.stiff = this.strength; this.strength = 3; }); }
  heat(a) { if (!this.flammable || this.burning || this.burn > 0.5) return; this.warm = (this.warm || 0) + a; if (this.warm > 0.6 && !this.inWater) this.burning = true; }
}

export class Physics {
  async init(terrain, clock, fields) {
    await RAPIER.init(); this.clock = clock; this.fields = fields; this.T = terrain; this.list = []; this.shelf = []; this.events = []; this.byCol = new Map(); this.lites = new Set(); this.stirs = []; this.seq = 0; this.awake = 0; this.quota = 14; this.rew = false; this.acc = 0; this.hAcc = 0;
    const w = this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 }); w.timestep = 1 / 60; this.eq = new RAPIER.EventQueue(true);
    this.grounds = new Map(); this.shapes = new Map(); this.land = new Set(); this.want = [];
    return this;
  }
  /** The stage has moved: ground it left goes, ground it reached is laid, nearest first. */
  moved() {
    const want = this.want = []; for (const [k, c] of this.grounds) { const x = k % LINE - ST.ox, z = (k / LINE | 0) - ST.oz; if (x < 0 || z < 0 || x >= SPAN || z >= SPAN) { this.land.delete(c.handle); this.world.removeCollider(c, false); this.grounds.delete(k); this.shapes.delete(k); } }
    for (let z = 0; z < SPAN; z++) for (let x = 0; x < SPAN; x++) if (!this.grounds.has((z + ST.oz) * LINE + x + ST.ox)) want.push([Math.hypot(x - SPAN / 2 + 0.5, z - SPAN / 2 + 0.5), x + ST.ox, z + ST.oz]); want.sort((a, b) => b[0] - a[0]); this.lay(!this.grounds.size ? 1e9 : want.length > 700 ? 90 : 0); this.rest();
  }
  /** Lay n squares of ground. */
  lay(n) { while (n-- > 0 && this.want.length) { const [, x, z] = this.want.pop(); if (this.grounds.has(z * LINE + x)) continue; this.tile(x, z, 16); this.fresh = true; } }
  under(x, z) { return this.grounds.has(((z + EDGE) / TILE | 0) * LINE + ((x + EDGE) / TILE | 0)); }
  /** Loose things where no ground is laid wait as they are until the wearer comes back. */
  rest() { this.fresh = false; for (const b of this.list) { if (b.fixed || b.held || b.lite) continue; const on = this.under(b.p.x, b.p.z); if (!on && b.enabled) { b.unhinge?.(); b.enabled = false; b.away = true; b.rb.setEnabled(false); } else if (on && b.away) { b.rb.setTranslation(b.p, false); b.rb.setRotation(b.q, false); b.enabled = true; b.away = false; b.rb.setEnabled(true); } } }
  /** One 25 m square of ground, as fine as it needs to be. A change too small to feel is not worth rebuilding it for, and
   *  only what the ground moved under is woken: rubble that is shaken awake all the time never settles. */
  tile(tx, tz, n) {
    const T = this.T, k = tz * LINE + tx, S = TILE, x0 = -EDGE + tx * S, z0 = -EDGE + tz * S, m = n + 1, h = new Float32Array(m * m), old = this.grounds.get(k); if (n === 16) for (let x = 0; x < m; x++) for (let z = 0; z < m; z++) h[x * m + z] = T.h[(tz * 16 + z) * N + tx * 16 + x]; else for (let x = 0; x < m; x++) for (let z = 0; z < m; z++) h[x * m + z] = T.sampleRaw(x0 + x * S / n, z0 + z * S / n);
    const was = this.shapes.get(k), dh = old && new Float32Array(m * m); if (old) { let most = 0; const s = was.n / n, w = was.n + 1; for (let x = 0; x < m; x++) for (let z = 0; z < m; z++) { const gx = x * s, gz = z * s, ix = Math.min(was.n - 1, gx | 0), iz = Math.min(was.n - 1, gz | 0), fx = gx - ix, fz = gz - iz, a = was.h, i = ix * w + iz, d = Math.abs(h[x * m + z] - ((a[i] * (1 - fz) + a[i + 1] * fz) * (1 - fx) + (a[i + w] * (1 - fz) + a[i + w + 1] * fz) * fx)); dh[x * m + z] = d; if (d > most) most = d; } if (most < 0.05) return; }
    this.shapes.set(k, { n, h }); const c = this.world.createCollider(RAPIER.ColliderDesc.heightfield(n, n, h, { x: S, y: 1, z: S }).setTranslation(x0 + S / 2, 0, z0 + S / 2).setFriction(0.95).setCollisionGroups(STILL)); this.grounds.set(k, c); this.land.add(c.handle);
    if (old) { this.land.delete(old.handle); this.world.removeCollider(old, false); const g = v => clamp(Math.round(v / S * n), 0, n); for (const o of this.list) { if (!o.enabled || o.lite || (o.fixed ? !o.dozing : !o.rb.isSleeping())) continue; const r = clamp((o.L || o.area) * 0.5, 0.6, 5), x = o.p.x - x0, z = o.p.z - z0; if (x < -r || z < -r || x > S + r || z > S + r) continue; let d = 0; for (let i = g(x - r); i <= g(x + r); i++) for (let j = g(z - r); j <= g(z + r); j++) d = Math.max(d, dh[i * m + j]); if (d > 0.07) { if (o.dozing) { o.rouse(); continue; } o.lay = 0; o.rb.wakeUp(); } } }
  }
  add(desc, cols, o = {}) {
    const rb = this.world.createRigidBody(desc); cols = Array.isArray(cols) ? cols : [cols]; const b = new Body(this, { ...o, rb }); b.cols = cols.map(c => { c.setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(30); const k = this.world.createCollider(c, rb); this.byCol.set(k.handle, b); return k; }); this.list.push(b); return b;
  }
  remove(b) { if (b.gone) return; if (b.enabled) this.stir(b); b.gone = true; this.lites.delete(b); for (const c of b.cols) this.byCol.delete(c.handle); b.kg = b.mass; this.world.removeRigidBody(b.rb); b.batch?.release(b.slot); b.onRemove?.(b); b.rb = DEAD; b.cols = []; for (const L of [this.list, this.shelf]) { const i = L.indexOf(b); if (i >= 0) L.splice(i, 1); } }
  /** Broken things leave the simulation but are kept, so any amount of rewinding can bring them back. */
  shelve(b, off) { const A = off ? this.list : this.shelf, B = off ? this.shelf : this.list, i = A.indexOf(b); if (i >= 0) A.splice(i, 1); if (!B.includes(b)) B.push(b); b.shelved = this.clock.t; if (this.shelf.length > 900) this.forget(x => !x.wall && !x.keep); }
  /** Let go of the oldest broken thing that fits, and of the history that needed it. */
  forget(ok) { const old = this.shelf.find(ok); if (!old) return false; this.events = this.events.filter(e => e.t > old.shelved); this.remove(old); return true; }
  /** Something irreversible happened: remember how to take it back. */
  log(undo) { if (this.clock.rate > 0) this.events.push({ t: this.clock.t, undo }); if (this.events.length > 8000) this.events.splice(0, 1000); }
  near(p, r, fn) { const L = this.list, x = p.x, y = p.y, z = p.z, q = r * r; let hit = null; for (let i = 0; i < L.length; i++) { const b = L[i], o = b.p, dx = o.x - x; if (dx > r || dx < -r || !b.enabled) continue; const dy = o.y - y, dz = o.z - z; if (dx * dx + dy * dy + dz * dz < q) (hit ||= []).push(b); } if (hit) for (const b of hit) if (b.enabled) fn(b, b.p.distanceTo(p)); }
  ray(o, d, max, filter) {
    const hit = this.world.castRayAndGetNormal(new RAPIER.Ray(o, d), max, true, undefined, undefined, undefined, undefined, filter); if (!hit) return null;
    return { t: hit.timeOfImpact, body: this.byCol.get(hit.collider.handle), col: hit.collider, n: V3(hit.normal.x, hit.normal.y, hit.normal.z), p: V3().copy(o).addScaledVector(d, hit.timeOfImpact) };
  }
  blast(p, r, k, up = 0.4) { this.batter?.(p, r, k); this.near(p, r, (b, d) => { _a.copy(b.p).sub(p); const l = Math.max(0.4, _a.length()), f = (1 - d / r); _a.multiplyScalar(1 / l); _a.y += up; b.impulse(_a.multiplyScalar(k * f * Math.min(b.mass, 260))); if (!b.fixed && b.mass < 200) b.rb.applyTorqueImpulse({ x: (rand() - 0.5) * k * f * b.mass * 0.2, y: (rand() - 0.5) * k * f * b.mass * 0.2, z: (rand() - 0.5) * k * f * b.mass * 0.2 }, true); }); }

  /** Something that others may lie on is no longer there. */
  stir(b) { if (this.clock.rate > 0 && this.stirs.length < 500) this.stirs.push(b.p.x, b.p.y, b.p.z, clamp((b.L || b.area) * 0.5, 0.4, 8), ++this.seq); }
  /** What lay on it may move again; what has only lain down since then knew. */
  rouse(sim) { const S = this.stirs, n = Math.min(S.length, 120), T = S.splice(0, n); sim.destroy?.timber?.stirred(T, n); for (const b of this.list) { if (!b.dozing || !b.enabled) continue; const r = clamp((b.L || b.area) * 0.5, 0.4, 8), { x, y, z } = b.p; for (let i = 0; i < n; i += 5) { if (b.nap > T[i + 4]) continue; const s = b.wood?.seat; if (s) { if (!stood(s, T, i)) continue; b.wood.seat = null; b.rouse(); break; } const R = (r + T[i + 3]) * 0.75, dx = x - T[i], dz = z - T[i + 2]; if (y > T[i + 1] + 0.05 && y < T[i + 1] + R + 1 && dx * dx + dz * dz < R * R) { b.rouse(); break; } } } }
  /** Is there room in the solver for one more, there? A big thing is let in before a small one. */
  spare(p, L = 1, F = null) { const d = F ? p.distanceTo(F) : 0; if (L > BULK || this.awake >= this.quota * (L > 3.5 && d < 45 ? 1.4 : 1) || d > 70 + L * 6) return false; this.awake++; return true; }
  /** The solver carries only so many at a time, the nearest and the largest; the rest fall by themselves. How many, it learns from what they cost here. */
  ration(sim) {
    const on = this.on ||= []; on.length = 0; for (const b of this.list) if (b.enabled && !b.fixed && !b.lite && !b.rb.isSleeping() && !(b.L > BULK && b.plain && b.lighten())) on.push(b); this.awake = on.length; const m = sim.mobile, most = m ? 20 : 60, load = this.load || 0; if ((this.qt = (this.qt || 0) + 1) % 12 === 0) this.quota = clamp(this.quota + (load > (m ? 2.4 : 7) ? -2 : load > (m ? 1.7 : 6) ? -1 : load < (m ? 1.2 : 4.5) ? 1 : 0), m ? 4 : 24, most);
    const F = sim.focus, far = b => b.L > BULK ? 1e6 : b.p.distanceTo(F) / (1 + Math.min(8, b.L || 1) * 0.25); let over = on.length - this.quota * 1.25; if (over > 0) { const L = on.filter(b => b.plain && !b.held && !b.think && !b.burning).map(b => [far(b), b]).sort((a, b) => b[0] - a[0]); for (const [, b] of L) { if (over-- <= 0) break; if (b.lighten()) { const i = on.indexOf(b); if (i >= 0) on.splice(i, 1); this.awake--; } } }
    else if (this.lites.size && this.awake < this.quota * 0.7) { let best = null, d = 12; for (const b of this.lites) if (!b.lite.slide) { const q = far(b); if (q < d) { d = q; best = b; } } if (best) { best.weigh(); this.awake++; } } // what comes down beside you may knock against things again
  }
  /** A light body feels the ground and the cut it came off. What else is right below it, half a house or a rock, one ray finds a few times a second, and that face holds it up. */
  beneath(b, l) {
    const p = b.p, R = this.drop ||= new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 }); R.origin.x = p.x; R.origin.y = p.y; R.origin.z = p.z; const h = this.world.castRayAndGetNormal(R, l.B + 1 + Math.max(0, -b.v.y) * 0.4, true, undefined, undefined, undefined, undefined, c => !this.land.has(c.handle)); if (h && h.timeOfImpact < 1e-3) return;
    const o = h && h.normal.y > 0.2 ? this.byCol.get(h.collider.handle) : null; if (!o || !o.fixed) { if (l.bed?.mu) l.bed = null; return; } const n = V3(h.normal.x, h.normal.y, h.normal.z); l.bed = { x: p.x, z: p.z, r: clamp((o.L || o.area * 2) * 0.5, 0.6, 9), n, d: n.x * p.x + n.y * (p.y - h.timeOfImpact) + n.z * p.z, mu: 0.6 };
  }
  /** What a resting thing lies on: a body, or null for the ground or nothing within reach. */
  seatOf(b) { const R = this.drop ||= new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 }), p = b.p; R.origin.x = p.x; R.origin.y = p.y; R.origin.z = p.z; const h = this.world.castRay(R, (b.L || b.area * 2) * 0.5 + 2, true, undefined, undefined, undefined, undefined, c => this.byCol.get(c.handle) !== b); return h && !this.land.has(h.collider.handle) && this.byCol.get(h.collider.handle) || null; }
  /** What sleeps knows what it sleeps on. When that has gone, and nothing else has taken its place, it falls. A few are asked each picture. */
  prop() {
    const L = this.list, n = Math.min(L.length, 1 + (L.length >> 3)); let k = 6; for (let i = 0; i < n && k; i++) { const b = L[this.ask = ((this.ask || 0) + 1) % L.length]; if (!b.dozing || !b.enabled || b.giant) continue; const o = b.lies, was = o?.fixed && o.enabled && !o.gone; if (was || o === null) continue; k--; const now = b.lies = this.seatOf(b); if (now || o === undefined && (b.hung || b.p.y - this.T.height(b.p.x, b.p.z) < (b.L || b.area * 2) * 0.5 + 0.8)) continue; b.hung = true; b.rouse(); }
  }
  /** Everything that falls without the solver, one picture on. */
  drift(dt, sim) {
    const T = this.T, F = this.fields, f = sim.focus, n = Math.min(12, Math.ceil(dt * 30 - 0.01)), h = dt / Math.max(1, n); for (const b of this.lites) {
      const l = b.lite; if (!l || b.gone || !b.enabled) { this.lites.delete(b); continue; } if (b.held) { b.weigh(); continue; } if (l.afloat !== undefined) { if (F.list.length || b.v.lengthSq() > 0.01) l.afloat = undefined; else if ((l.idle -= dt) > 0) continue; else { l.idle = 0.5; if (Math.abs(T.waterLevel(b.p.x, b.p.z) - l.afloat) < 0.05) continue; l.afloat = undefined; } l.rest = 0; } l.near = b.p.distanceToSquared(f) < 3600; const wet = b.inWater; if (!l.slide && (!l.bed || l.bed.mu) && (l.probe = (l.probe ?? 0.04) - dt) < 0) { l.probe = 0.15 + rand() * 0.1; this.beneath(b, l); } for (let i = 0; i < n; i++) fall(l, h, F, T); b.ts = l.ts; const p = b.p; p.x = clamp(p.x, 3 - EDGE, EDGE - 3); p.z = clamp(p.z, 3 - EDGE, EDGE - 3); if (p.y > 2500) p.y = 2500; const wl = T.waterLevel(p.x, p.z); b.inWater = wl > -50 && p.y < wl + 0.2; if (b.inWater && !wet && b.v.y < -1.5) sim.splash(p, Math.min(2, b.area + 0.4), Math.min(3, -b.v.y * 0.3)); if (b.burning) this.burn(b, dt, sim);
      if (l.thud > 1.3) { const s = l.thud; if (b.cool <= this.clock.t) { b.cool = this.clock.t + 0.12; sim.thud(b, s); if (b.hp < Infinity && s > b.hp) { sim.breakBody(b); if (b.gone || !b.enabled) continue; } } } l.thud = 0; b.think?.(b, dt); if (!b.lite) continue; b.draw(); if (l.rest > 0.4) { if (b.inWater && l.float > 1 && T.height(p.x, p.z) < wl - 0.6) { l.rest = 0.4; if (l.lie > 3 && !F.list.length) { l.afloat = wl; l.idle = 0.5; b.v.set(0, 0, 0); l.w.set(0, 0, 0); } } else b.doze(); } // what swims lies still while the water does
    }
  }

  step(dt, sim, max = 3) {
    if (this.stirs.length) this.rouse(sim); this.prop(); this.ration(sim); if (this.lites.size) this.drift(dt, sim);
    if (this.want.length) this.lay(sim.mobile ? 6 : 12); if (this.fresh || (this.look = (this.look || 0) + 1) % 40 === 0) this.rest();
    // With a whole village in the air two small steps a frame cost more than a phone has. One wider step does, and in that much dust nobody can tell.
    // The same goes for a valley where everything lies still.
    this.wide = dt > 1 / 45 && dt < 0.06 && (!this.lively || this.load > (this.wide ? 6 : 10)); const H = this.H = this.wide ? 1 / 30 : 1 / 60, t0 = performance.now(); if (this.wide) max = Math.ceil(max / 2); this.rush = clamp((this.load || 0) / 7, 1, 3); this.world.timestep = H; this.world.numSolverIterations = this.wide && this.load > 5 ? 2 : 4; this.acc = Math.min(this.acc + dt, H * max); let n = 0;
    while (this.acc >= H - 1e-6 && n++ < max) { this.acc -= H; for (const b of this.on) if (b.enabled && !b.fixed && !b.lite && !b.gone) b.lost(b.rb.translation()); this.forces(H, sim); this.giants?.(H); this.world.step(this.eq); this.eq.drainContactForceEvents(e => this.impact(e, sim)); }
    if (n) this.load = (this.load || 0) * 0.9 + (performance.now() - t0) * (this.wide ? 2 : 1) * 0.1;
    this.lively = 0; const tidy = (this.look % 10) === 0; for (const b of this.list) { if (!b.enabled || b.fixed || b.lite) continue; if (tidy && b.plain && !b.held && !b.think && !(b.inWater && b.float * b.vol * 1000 > b.mass) && !b.unhinge && b.rb.isSleeping()) { b.doze(); continue; } if (!b.rb.isSleeping() || b.dirty) { const was = b.inWater; b.read(); if (b.held || b.v.lengthSq() > 1) this.lively++; this.keepIn(b); if (b.gone) continue; b.draw(); b.dirty = false; if (b.inWater && !was && b.v.y < -1.5) sim.splash(b.p, Math.min(2, b.area + 0.4), Math.min(3, -b.v.y * 0.3)); } }
    this.hAcc += dt; if (this.hAcc > 1 / HZ) { this.hAcc = 0; const t = this.clock.t, v = this._v ||= new Array(8); for (const b of this.list) { if (b.fixed) { if (!b.giant && !b.dozing && b.kind !== 'hill') b.h.clear(); continue; } if (b.held === 2) continue; v[0] = b.p.x; v[1] = b.p.y; v[2] = b.p.z; v[3] = b.q.x; v[4] = b.q.y; v[5] = b.q.z; v[6] = b.q.w; v[7] = b.burn; b.h.push(t, v); } }
  }
  /** A thin thing jammed between two heavy ones can be spun up without limit, and one bad number stops the whole solver. */
  sane(b, v) {
    const w = b.rb.angvel(), W = Math.hypot(w.x, w.y, w.z), L = Math.hypot(v.x, v.y, v.z); if (W < 32 && L < 130) return; const ok = Number.isFinite(W + L), k = ok ? Math.min(1, 24 / W) : 0, m = ok ? Math.min(1, 95 / L) : 0; if (!ok) { const p = b.rb.translation(); if (!Number.isFinite(p.x + p.y + p.z)) b.rb.setTranslation(b.p, true); const q = b.rb.rotation(); if (!Number.isFinite(q.x + q.y + q.z + q.w)) b.rb.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true); }
    if (k < 1) b.rb.setAngvel(ok ? { x: w.x * k, y: w.y * k, z: w.z * k } : { x: 0, y: 0, z: 0 }, true); if (m < 1) { v.x = ok ? v.x * m : 0; v.y = ok ? v.y * m : 0; v.z = ok ? v.z * m : 0; b.rb.setLinvel(v, true); }
  }
  /** Has it stopped? Rubble in a heap shivers for ever and keeps its neighbours up, so whatever has gone nowhere for a while is put to sleep, and put back to sleep until something really moves it. */
  settle(b, H) {
    // What is jammed shakes on the spot: a long way travelled, and nowhere got to. It is held back until it lies.
    const J = b.jam ||= new Float32Array(5), dx = b.p.x - J[0], dy = b.p.y - J[1], dz = b.p.z - J[2], net = dx * dx + dy * dy + dz * dz, sp = b.v.length(); if (net > 0.12) { J[0] = b.p.x; J[1] = b.p.y; J[2] = b.p.z; J[3] = J[4] = 0; } else { J[3] += H; J[4] += sp * H; if (J[3] > 1.4 && J[4] > 0.12 + 2.5 * Math.sqrt(net)) { const k = J[3] > 2.4 ? 0.5 : 0.8, v = b.rb.linvel(), w = b.rb.angvel(); b.rb.setLinvel({ x: v.x * k, y: v.y * k, z: v.z * k }, false); b.rb.setAngvel({ x: w.x * k, y: w.y * k, z: w.z * k }, false); if (J[3] > 3) { J[3] = J[4] = 0; b.rb.sleep(); return true; } } }
    const m = b.spot ||= new Float32Array(7), p = b.p, q = b.q, near = (m[0] - p.x) ** 2 + (m[1] - p.y) ** 2 + (m[2] - p.z) ** 2 < 0.0016 && Math.abs(m[3] * q.x + m[4] * q.y + m[5] * q.z + m[6] * q.w) > 0.99985; // 4 cm, 2 degrees
    // One piece that shivers wakes all it touches, and they wake the rest, so what has been slow for a moment is held back a little more
    // each step until the whole heap is quiet at once. A log or a pumpkin on a slope would creep downhill for good; the valley's own things begin at rest.
    const t = this.clock.t, v = b.rb.linvel(); if ((v.x - b.v.x) ** 2 + (v.y - b.v.y) ** 2 + (v.z - b.v.z) ** 2 > 0.09) { b.slow = b.lay = 0; return false; } // something has just pushed it
    const rush = this.rush, slow = b.slow = b.v.lengthSq() < 0.25 * rush ? (b.slow || 0) + H * rush : 0; if (slow > 0.35) { const w = b.rb.angvel(), k = slow > 1 ? 0.6 : 0.85; b.rb.setLinvel({ x: v.x * k, y: v.y * k, z: v.z * k }, false); b.rb.setAngvel({ x: w.x * k, y: w.y * k, z: w.z * k }, false); }
    const roll = b.born < 0.1 && t > 0.3 && t < 1 ? 2 : slow - (b.wood || b.L ? 1.2 : 0);
    if (!near) { m[0] = p.x; m[1] = p.y; m[2] = p.z; m[3] = q.x; m[4] = q.y; m[5] = q.z; m[6] = q.w; b.lay = 0; if (roll < 1.2) return false; } b.lay = (b.lay || 0) + H; if (roll >= 1.2) b.lay = 1; if (b.lay < 0.8) return false; b.rb.sleep(); return true;
  }
  /** At a hundred metres a second things can slip through the ground between two steps. */
  keepIn(b) { const p = b.p, l = b.v.length(); if (l > 95) { b.v.multiplyScalar(95 / l); b.setVel(b.v); } const off = Math.max(Math.abs(p.x), Math.abs(p.z)); if (off > EDGE - 2 || p.y > 2500) { if (p.y < -40 || off > EDGE + 300 || p.y > 2500) { if (b.wall || b.keep) { b.setEnabled(false); b.broken = this.clock.t; this.log(() => b.setEnabled(true)); } else this.remove(b); } return; } const y = this.T.height(p.x, p.z); if (p.y < y - 0.8 - (b.deep || 0)) {
      // on a steep face the land and the solver's ground are not quite in the same place: what lies on that ground lies right, and is not lifted off it again and again
      if (!b.giant && p.y > y - 5 - (b.deep || 0) && this.under(p.x, p.z)) { const R = this.down ||= new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 }); R.origin.x = p.x; R.origin.y = y + 3; R.origin.z = p.z; const h = this.world.castRay(R, 60, true, undefined, undefined, undefined, undefined, c => this.land.has(c.handle)); if (h && y + 3 - h.timeOfImpact < p.y + 0.3) return; if (h) { p.y = y + 3 - h.timeOfImpact + 0.25; b.rb.setTranslation(p, true); b.setVel(_a.set(b.v.x * 0.4, 0, b.v.z * 0.4)); return; } }
      p.y = y + 0.4; b.rb.setTranslation(p, true); b.setVel(_a.set(b.v.x * 0.4, 0, b.v.z * 0.4)); } }
  forces(H, sim) {
    const F = this.fields, T = this.T, quiet = !F.list.length;
    for (const b of this.list) {
      if (!b.enabled || b.lite) continue; if (b.inWater && !b.fixed && b.afloat !== undefined && (b.calmT -= H) < 0) { b.calmT = 0.5; if (Math.abs(T.waterLevel(b.p.x, b.p.z) - b.afloat) > 0.05) { b.afloat = undefined; b.rb.wakeUp(); } }
      if ((quiet || b.ts === 1 && !F.near(b.p)) && (b.fixed || b.rb.isSleeping())) { if (b.burning) this.burn(b, H, sim); continue; }
      if (b.giant && !b.fixed) continue; const ts = Math.max(0.015, F.timeAt(b.p)); if (Math.abs(ts - b.ts) > 1e-3 && !b.fixed) { const k = ts / b.ts, v = b.rb.linvel(), w = b.rb.angvel(); b.rb.setLinvel({ x: v.x * k, y: v.y * k, z: v.z * k }, true); b.rb.setAngvel({ x: w.x * k, y: w.y * k, z: w.z * k }, true); b.ts = ts; b.dirty = true; }
      const g = F.accelAt(b.p, _acc); F.windAt(b.p, _w); const wind = _w.length(); if (b.dozing && g < 0.72) { b.rouse(); continue; } if (b.fixed) { const a = b.pull && !b.dozing ? b.pull(_acc, g, wind) : wind * wind * 0.6 * b.area * b.drag / b.mass + _acc.length() * 0.9; if (a > b.strength) { b.shake = (b.shake || 0) + H * a / b.strength; if (b.shake > 0.25 + (b.tint % 0.3) * 2) b.release(); } if (b.burning) this.burn(b, H, sim); continue; }
      const calm = g > 0.99 && _acc.lengthSq() < 0.04 && (wind < 7 || 0.6 * b.area * b.drag * wind * wind < b.mass * 2.2); if (calm && (b.rb.isSleeping() || !b.held && !b.think && !b.inWater && ts > 0.95 && this.settle(b, H))) { if (b.burning) this.burn(b, H, sim); continue; }
      const lv = b.rb.linvel(); this.sane(b, lv); b.v.set(lv.x, lv.y, lv.z).multiplyScalar(1 / ts); const mass = b.mass; b.rb.setGravityScale((b.held ? 0 : g) * ts * ts, false); _f.copy(_acc).multiplyScalar(mass * ts * ts);
      _a.copy(_w).sub(b.v); const rel = _a.length(); let k = 0.6 * b.area * b.drag * rel; k = Math.min(k, 150 * mass / Math.max(rel, 1)); _f.addScaledVector(_a, k * (ts < 0.1 ? ts : ts * ts));
      if (wind > 14 && !calm && !b.held) b.rb.applyTorqueImpulse({ x: (rand() - 0.5) * mass * wind * 0.0016, y: (rand() - 0.5) * mass * wind * 0.0016, z: (rand() - 0.5) * mass * wind * 0.0016 }, true);
      // Archimedes, plus the river's own current
      const wl = T.waterLevel(b.p.x, b.p.z); b.inWater = false; if (wl > -50 && !T.isIce?.(b.p.x, b.p.z)) { const s = Math.cbrt(b.vol) * 0.62, sub = clamp((wl - b.p.y + s) / (2 * s)); if (sub > 0) { b.inWater = true; b.burning = false; _f.y += 1000 * b.vol * b.float * sub * 9.81 * g * ts * ts; T.flowAt(b.p.x, b.p.z, _b); _b.sub(b.v).multiplyScalar(mass * 1.7 * sub * ts); _f.add(_b); const av = b.rb.angvel(), d = 1 - 1.6 * H * sub; b.rb.setAngvel({ x: av.x * d, y: av.y * d, z: av.z * d }, false); if (b.v.lengthSq() > 0.6 && rand() < 0.12) sim.water.splash(b.p, 0.5 + s * 0.6, -0.12 * Math.min(3, b.v.length()));
        // becalmed, it sleeps until the water moves; what a river carries goes on
        const J = b.jam ||= new Float32Array(5); if ((b.p.x - J[0]) ** 2 + (b.p.y - J[1]) ** 2 + (b.p.z - J[2]) ** 2 > 0.12) { J[0] = b.p.x; J[1] = b.p.y; J[2] = b.p.z; J[3] = J[4] = 0; } else if (calm && !b.held && !b.think && !b.burning && (J[3] += H) > 5) { J[3] = J[4] = 0; b.afloat = wl; b.calmT = 0.5; b.rb.sleep(); continue; } } }
      // a breeze must not keep a resting crate awake for ever
      if (!calm || b.inWater || b.v.lengthSq() > 0.03) b.rb.applyImpulse({ x: _f.x * H, y: _f.y * H, z: _f.z * H }, !calm || b.inWater); if (b.burning) this.burn(b, H, sim);
      b.think?.(b, H);
    }
  }
  burn(b, H, sim) { b.burn = Math.min(1, b.burn + H * 0.11); if (rand() < H * 16) { _a.copy(b.p); _a.x += (rand() - 0.5) * 0.8; _a.y += rand() * 0.5; _a.z += (rand() - 0.5) * 0.8; sim.fx.flame(_a, 0.5 + b.area * 0.3); } if (sim.ground.get(sim.ground.wet, b.p.x, b.p.z) > 0.5) { b.burning = false; b.warm = 0; } if (rand() < H * 0.8) { sim.ground.ignite(b.p.x, b.p.z, 0.3); this.near(b.p, 2.2, o => o !== b && o.heat(0.35)); } if (b.burn >= 1) { b.burning = false; if (b.fixed) b.release(); else if (!b.sync || b.wood) sim.breakBody(b, null, true); } b.dirty = true; if (b.fixed) b.draw(); }
  impact(e, sim) {
    const f = e.totalForceMagnitude(), a = this.byCol.get(e.collider1()), b = this.byCol.get(e.collider2()); if (!a !== !b && f > 900) { const t = sim.destroy.byCol.get(a ? e.collider2() : e.collider1()); if (t) sim.destroy.woods.hit(t, a || b, f * this.H); } for (const [x, y] of [[a, b], [b, a]]) {
      if (!x) continue; const j = f * this.H; if (x.fixed) { if (y && !y.fixed && (x.kind === 'fixture' || x.shard) && !x.dozing && y.mass > 60 && y.v.lengthSq() > 64) { this.batter?.(y.p, clamp(y.L || 1.5, 1.5, 8), clamp(y.v.length() * Math.min(2, y.mass / 500), 0, 60)); continue; } if (x.dozing) { if (y && y.v.lengthSq() > 2.5 && j / x.mass > 0.7) x.rouse(); } else if (y && y.v.length() > 5 && j / x.mass > x.strength * 0.02) { if (x.kit && j / x.mass > x.strength * 0.05) sim.breakBody(x, { p: y.p.clone(), v: y.v.clone().multiplyScalar(0.45) }); else x.release(); } continue; } if (x.cool > this.clock.t) continue;
      const sp = j / x.mass; if (sp > 1.3) { x.cool = this.clock.t + 0.12; sim.thud(x, sp); if (x.hp < Infinity && sp > x.hp) sim.breakBody(x); }
    }
  }

  // ---- time -------------------------------------------------------------------------------------
  startRewind() { if (this.rew) return; this.rew = true; this.stirs.length = 0; for (const b of this.list) if (!b.fixed && b.enabled && !b.lite) b.rb.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, false); this.hAcc = 0; }
  /** Play history backwards. The clock has already moved; everything goes to where it was then. */
  rewind(dt) {
    const t = this.clock.t; while (this.events.length && this.events[this.events.length - 1].t > t) this.events.pop().undo();
    for (const b of this.list) { if (b.fixed || !b.enabled) continue; if (b.lite) { const s = b.h.back(t); if (s) { b.p.set(s[0], s[1], s[2]); b.q.set(s[3], s[4], s[5], s[6]).normalize(); b.burn = s[7]; b.burning = false; b.v.set(0, 0, 0); b.draw(); } continue; } if (b.rb.bodyType() === RAPIER.RigidBodyType.Dynamic) b.rb.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, false); const s = b.h.back(t); if (!s) continue; if (b.p.x === s[0] && b.p.y === s[1] && b.p.z === s[2] && b.q.x === s[3] && b.burn === s[7]) continue; b.p.set(s[0], s[1], s[2]); b.q.set(s[3], s[4], s[5], s[6]).normalize(); b.burn = s[7]; b.burning = false; b.rb.setNextKinematicTranslation(b.p); b.rb.setNextKinematicRotation(b.q); b.draw(); }
    this.world.step(); void dt;
  }
  endRewind() { if (!this.rew) return; this.rew = false; this.hAcc = 0; const t = this.clock.t; for (const b of this.list) { if (b.fixed || !b.enabled) continue; if (!b.lite) b.rb.setBodyType(RAPIER.RigidBodyType.Dynamic, true); b.ts = 1; const a = b.h.s[b.h.s.length - 1], n = b.h.next, on = a && n && n[0] > a[0] && n[0] - t < 0.4 && n[0] - a[0] < 0.4; if (b.lite) { b.v.set(0, 0, 0); if (on) b.v.set(n[1] - a[1], n[2] - a[2], n[3] - a[3]).multiplyScalar(1 / (n[0] - a[0])); resume(b.lite); continue; } if (on) b.setVel(_a.set(n[1] - a[1], n[2] - a[2], n[3] - a[3]).multiplyScalar(1 / (n[0] - a[0]))); else { b.rb.setLinvel({ x: 0, y: 0, z: 0 }, true); b.rb.setAngvel({ x: 0, y: 0, z: 0 }, true); } } }
}

/** Cut a convex triangle mesh with a plane (local space). Returns two geometries with capped faces, or null. */
export function sliceGeometry(geom, n, d, cap) {
  const P = geom.attributes.position, I = geom.index, names = Object.keys(geom.attributes), size = names.map(k => geom.attributes[k].itemSize), rd = i => names.map((k, j) => { const a = geom.attributes[k], o = []; for (let c = 0; c < size[j]; c++) o.push(a.getComponent(i, c)); return o; });
  const pi = names.indexOf('position'), dist = v => v[pi][0] * n.x + v[pi][1] * n.y + v[pi][2] * n.z - d, sides = [[], []], rim = []; const cnt = I ? I.count : P.count;
  for (let t = 0; t < cnt; t += 3) {
    const tri = [0, 1, 2].map(k => rd(I ? I.getX(t + k) : t + k)), s = tri.map(dist);
    for (const side of [0, 1]) { const sg = side ? -1 : 1, poly = []; for (let k = 0; k < 3; k++) { const a = tri[k], b = tri[(k + 1) % 3], da = s[k] * sg, db = s[(k + 1) % 3] * sg; if (da >= 0) poly.push(a); if (da * db < 0) { const u = da / (da - db), v = a.map((x, j) => x.map((q, c) => q + (b[j][c] - q) * u)); poly.push(v); if (!side) rim.push(v[pi]); } } for (let k = 1; k + 1 < poly.length; k++) sides[side].push(poly[0], poly[k], poly[k + 1]); }
  }
  if (sides[0].length < 3 || sides[1].length < 3 || rim.length < 3) return null;
  const c = rim.reduce((a, v) => [a[0] + v[0], a[1] + v[1], a[2] + v[2]], [0, 0, 0]).map(x => x / rim.length), u = V3(rim[0][0] - c[0], rim[0][1] - c[1], rim[0][2] - c[2]).normalize(), w = V3().crossVectors(n, u);
  const ring = rim.map(v => { const x = V3(v[0] - c[0], v[1] - c[1], v[2] - c[2]); return { v, a: Math.atan2(x.dot(w), x.dot(u)) }; }).sort((a, b) => a.a - b.a).map(r => r.v);
  const vert = (p, sg) => names.map((k, j) => (k === 'position' ? p : k === 'normal' ? [-n.x * sg, -n.y * sg, -n.z * sg] : cap[k] || new Array(size[j]).fill(0)));
  for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; sides[0].push(vert(c, 1), vert(b, 1), vert(a, 1)); sides[1].push(vert(c, -1), vert(a, -1), vert(b, -1)); }
  return sides.map(vs => { const g = new THREE.BufferGeometry(), ctr = [0, 0, 0]; vs.forEach(v => v[pi].forEach((x, k) => (ctr[k] += x / vs.length))); names.forEach((k, j) => g.setAttribute(k, new THREE.Float32BufferAttribute(vs.flatMap(v => (k === 'position' ? v[j].map((x, q) => x - ctr[q]) : v[j])), size[j]))); g.userData.centre = V3(...ctr); return g; });
}

