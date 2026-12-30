// A piece of the valley, folded small enough to carry. Trees, boulders, houses, carts, people: everything
// inside the ring of light keeps its place and is drawn through one matrix, G, that maps the country it came
// from onto a globe above the hand. Unfolding runs the same matrix backwards somewhere else.
import * as THREE from 'three';
import { V3, clamp, damp, lerp, smooth, rand } from '../core/util.js';
import { PT } from '../render/particles.js';
import { SHELL } from '../render/magic.js';
import { EDGE } from '../world/shape.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), UP = V3(0, 1, 0);
export class Pocket {
  constructor(sim) { this.s = sim; this.G = new THREE.Matrix4(); this.full = false; this.busy = 0; this.items = null; }
  get count() { return this.items ? this.items.veg.length + this.items.bodies.length + this.items.who.length + this.items.wood.length : 0; }
  hand() { const w = this.s.player.w, p = this.s.player.p, c = this.s.player.cy; return V3(p.x + Math.sin(c) * 0.55 - Math.cos(c) * -0.62, p.y + 1.5 + Math.sin(this.s.time * 1.7) * 0.03, p.z + Math.cos(c) * 0.55 - Math.sin(c) * 0.62); void w; }
  /** Fold up everything within r of c. */
  take(c, r) {
    const S = this.s, I = { c: c.clone(), r, veg: [], bodies: [], who: [], wood: [] }, held = S.powers.held;
    S.veg.near(c.x, c.z, r, t => { if (t.alive && !t.felled && !t.elder && Math.abs(t.y - c.y) < r * 1.2 && I.veg.length < 420) I.veg.push({ t, m: t.m.clone() }); });
    for (const b of S.phys.list) if (b.enabled && !b.gone && b !== held?.body && b.p.distanceTo(c) < r && !(b.strength > 500)) I.bodies.push(b); for (const x of S.destroy.timber.list) if (!x.body && x.p.distanceTo(c) < r) I.wood.push(x);
    for (const L of [S.fauna.list, S.folk.list]) for (const a of L) if (!a.gone && !a.inside && a !== held?.who && a.p.distanceTo(c) < r) I.who.push(a); if (!I.veg.length && !I.bodies.length && !I.who.length && !I.wood.length) return 0;
    // a house comes whole or not at all, with the ground plan its people remember
    I.houses = S.village.houses.filter(h => h.pieces.some(b => I.bodies.includes(b))); for (const h of I.houses) for (const b of [...h.pieces, ...h.nails || []]) if (b.enabled && !I.bodies.includes(b) && b !== held?.body) I.bodies.push(b);
    for (const b of I.bodies) { b.weigh(); b.chill(); } for (const x of I.wood) x.cold ??= S.terrain.biome(x.p.x, x.p.z)[3];
    { let n = 0, k = 0; const g = S.ground; g.disc(c.x, c.z, r, i => { n++; k += g.snow[i]; }); I.snow = Math.max(n ? k / n : 0, S.terrain.biome(c.x, c.z)[3] * 0.95); I.seen = new Set(); } this.hold(I); S.phys.log(() => { this.settle(I, V3()); this.items = null; this.full = false; this.end(); }); this.dir = 1; this.busy = 0.001; this.at = c.clone(); return this.count;
  }
  hold(I) {
    const S = this.s; this.items = I; this.full = true; for (const e of I.veg) { S.destroy.unseat(e.t); S.veg.lift(e.t); S.veg.burning.delete(e.t); } for (const b of I.bodies) { if (b.gone) continue; b.unhinge?.(); b.enabled = false; b.rb.setEnabled(false); b.G = this.G; b.burning = false; } for (const x of I.wood) x.G = this.G; for (const a of I.who) { a.pocket = this.G; a.drop?.(); }
    if (!this.globe || this.globe.dead) this.globe = S.magic.shell(SHELL.GLOBE, I.c, I.r, { k: 1 }); this.at = I.c.clone();
  }
  /** Where the pocket would open: its new centre on the ground at p. */
  shift(p) { const I = this.items; return V3(clamp(p.x, 20 - EDGE, EDGE - 20) - I.c.x, 0, clamp(p.z, 20 - EDGE, EDGE - 20) - I.c.z); }
  drop(p) {
    if (!this.full || this.busy) return false; const S = this.s, I = this.items, d = this.shift(p), T = S.terrain; I.dy = new Map(); const rise = (x, z) => T.height(x + d.x, z + d.z) - T.height(x, z);
    for (const h of I.houses) { const y = rise(h.x, h.z); for (const b of h.pieces) I.dy.set(b, y); I.dy.set(h, y); } for (const e of I.veg) I.dy.set(e.t, rise(e.t.x, e.t.z)); for (const b of I.bodies) if (!I.dy.has(b)) I.dy.set(b, rise(b.p.x, b.p.z)); for (const x of I.wood) I.dy.set(x, rise(x.p.x, x.p.z)); for (const a of I.who) I.dy.set(a, rise(a.p.x, a.p.z));
    this.move(I, d, 1); I.c.add(d).setY(T.height(I.c.x, I.c.z)); this.at = I.c.clone(); this.dir = -1; this.busy = 0.001; this.moved = d; this.show = null;
    S.phys.log(() => { this.unsettle(I); this.move(I, d, -1); I.c.sub(d); I.c.y = T.height(I.c.x, I.c.z); this.hold(I); this.busy = 0; this.pose(1); }); return true;
  }
  /** Change the places everything belongs to, while it is still folded. */
  move(I, d, k) {
    const x = d.x * k, z = d.z * k, y = o => (I.dy.get(o) || 0) * k; for (const e of I.veg) { const t = e.t; _m.makeTranslation(x, y(t), z); e.m.premultiply(_m); t.home?.premultiply(_m); t.x += x; t.y += y(t); t.z += z; }
    for (const b of I.bodies) { if (b.gone) continue; b.p.add(V3(x, y(b), z)); b.anchor.p.add(V3(x, y(b), z)); b.rb.setTranslation(b.p, false); b.h.clear(); } for (const w of I.wood) { w.p.add(V3(x, y(w), z)); const l = w.loose; if (l) { l.p.copy(w.p); l.path = l.slide = l.bed = null; l.floor = undefined; l.h.clear(); } } for (const a of I.who) { a.p.add(V3(x, y(a), z)); a.h.clear(); a.home?.add?.(V3(x, y(a), z)); }
    for (const h of I.houses) { h.x += x; h.z += z; for (const n of ['door', 'inside', 'chimney', 'lamp']) h[n]?.add(V3(x, y(h), z)); }
  }
  /** Everything becomes solid again. */
  settle(I) { const S = this.s; for (const e of I.veg) { const t = e.t; t.m.copy(e.m); S.veg.put(t); if (t.type === 'rock') S.destroy.seat(t); else if (!t.soft) S.destroy.stand(t); } for (const b of I.bodies) { if (b.gone) continue; b.G = null; b.enabled = true; b.rb.setEnabled(true); if (!b.fixed) { b.rb.setTranslation(b.p, true); b.setVel(V3(0, -0.5, 0)); } b.draw(); } for (const x of I.wood) x.G = null; for (const a of I.who) { a.pocket = null; a.v.set(0, 0, 0); if (rand() < 0.5) a.say?.(['Did the hills just move?', 'I was small. I was SMALL.', 'Where is my street?', 'Warn a person.', 'We were in a jar!'][rand() * 5 | 0], 4); } }
  unsettle(I) { const S = this.s; for (const e of I.veg) { if (e.t.felled || !e.t.alive) continue; e.m.copy(e.t.m); } void S; }
  /** Aim with it and it opens half way over the place, so that he sees what will stand where. */
  hover(p) { this.show = p ? (this.show || V3()).copy(p) : null; }
  pose(u, dt = 0) {
    const I = this.items; if (!I) return; const S = this.s, o = this.open = damp(this.open || 0, this.show && u === 1 ? 1 : 0, 7, dt || 0.016), h = this.hand(); if (o > 0.002) { this.last = this.show ? V3(this.show.x, this.show.y, this.show.z) : this.last; if (this.last) h.lerp(V3(this.last.x, this.last.y + Math.min(13, I.r * 0.8) * 0.15, this.last.z), smooth(0, 1, o)); } const e = smooth(0, 1, u), r0 = 0.40 * Math.pow(Math.min(13, I.r * 0.8) / 0.40, smooth(0, 1, o)), k = Math.exp(lerp(0, Math.log(r0 / I.r), e)), c = this.at.clone().lerp(h, e * e * (3 - 2 * e)); c.y += Math.sin(e * Math.PI) * I.r * 0.10; this.k = k; if (!this.last && dt) this.open = 0;
    this.G.makeTranslation(-I.c.x, -I.c.y, -I.c.z).premultiply(_m.compose(c, _q.setFromAxisAngle(UP, S.time * 0.25 * e * (1 - o)), V3(k, k, k))); if (this.globe) { this.globe.p.copy(c); this.globe.r = I.r * k; this.globe.k = 1; }
    for (const x of I.veg) x.t.m.copy(x.m).premultiply(this.G); for (const b of I.bodies) if (!b.gone) b.draw(); if (e > 0.6) S.R.light(c, 3.2, 1.7, 1.5, 2.2);
  }
  end() { if (this.globe) { this.s.magic.drop(this.globe); this.globe = null; } }
  tick(dt) {
    if (!this.items) return; const S = this.s; if (this.busy) { this.busy = Math.min(1, this.busy + dt / 0.85); const u = this.dir > 0 ? this.busy : 1 - this.busy; if (this.busy >= 1) { this.busy = 0; if (this.dir < 0) { const I = this.items; this.settle(I); this.items = null; this.full = false; this.end(); const c = I.c; if (I.snow > 0.15) S.ground.disc(c.x, c.z, I.r * 1.05, (i, f) => { S.ground.snow[i] = Math.max(S.ground.snow[i], I.snow * Math.min(1, f * 3)); }); S.magic.shock(c, I.r * 1.25, V3(0.8, 0.5, 1.6), 0.9); S.magic.shake = 0.6; S.magic.ripple(c.clone().add(V3(0, 2, 0)), 0.05); S.audio?.at('burst', c, 0.7); S.fx.burst(PT.DUST, c, 40, { r: I.r * 0.8, speed: 3, life: 2, size: 1.2, flat: true }); return; } } this.pose(u); return; } this.pose(1, dt);
  }
}
