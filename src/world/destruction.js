// Breaking, felling, shattering and cutting. Trees and boulders are static until something is stronger
// than they are; then they become ordinary bodies with everything that implies.
import * as THREE from 'three';
import { V3, clamp, rand, TAU } from '../core/util.js';
import { RAPIER, sliceGeometry, pole, TRUNK, CROWN, STILL } from '../physics/world.js';
import { Heap } from '../render/heap.js';
import { PT } from '../render/particles.js';
import { ROCK_FRAG, SOFT } from './vegetation.js';
import { Timber } from './timber.js';
import { Woods } from './woods.js';
import { press } from '../physics/fields.js';
import { defoliate } from '../player/twister.js';

const C = RAPIER.ColliderDesc, UP = V3(0, 1, 0);
import { bust } from './house.js';
import { Fracture } from './fracture.js';
export class Destruction {
  constructor(sim) {
    this.fracture = new Fracture(sim); sim.phys.batter = (p, r, k) => this.fracture.batter(p, r, k);
    sim.phys.smash = (b, v, k) => this.breakBody(b, { p: b.p.clone().addScaledVector(v, -1.2 / v.length()), v: v.clone().setLength(Math.min(26, k * 0.35)) });
    this.sim = sim; this.felled = sim.veg.fallen; this.regrow = []; const { phys, veg } = sim; this.byCol = new Map();
    veg.hold = t => t.type === 'rock' ? this.seat(t) : this.stand(t); veg.free = t => this.unhold(t); void phys; veg.gather(sim.focus, 1e9); this.timber = new Timber(sim); this.woods = new Woods(this);
    this.rockSurf = sim.R.surface({ name: 'chunk', attrs: 'in vec4 iA,iB,iC,iT;', uni: 'uniform float uNight,uStorm;', vary: 'V vec3 vL; V vec4 vT; V vec3 vN2;', vert: 'mat3 m=mat3(iA.x,iB.x,iC.x,iA.y,iB.y,iC.y,iA.z,iB.z,iC.z); wpos=m*position+vec3(iA.w,iB.w,iC.w); wnor=normalize(m*normal); vL=position*2.; vT=vec4(step(1.,iT.x),0.,fract(iT.x),0.); vN2=vec3(0,1,0);', was: 'drift', frag: ROCK_FRAG.replace('floor(normalize(vLn)*2.2+.5)', 'vec3(1.)').replaceAll('vLn', 'N').replaceAll('vN.y', '1.') }); this.rockSurf.heap = new Heap(sim.R, this.rockSurf, []);
  }
  stand(t) { const k = this.sim.phys.world.createCollider(C.cylinder(t.H * 0.36, Math.max(0.12, t.R)).setTranslation(t.x, t.y + t.H * 0.34, t.z).setFriction(0.7).setCollisionGroups(STILL)); t.col = k; this.byCol.set(k.handle, t); }
  seat(k) { const ty = this.sim.veg.rockTypes[k.ty], a = ty.hull, v = new Float32Array(a.length); for (let i = 0; i < a.length; i += 3) { v[i] = a[i] * k.S.x; v[i + 1] = a[i + 1] * k.S.y; v[i + 2] = a[i + 2] * k.S.z; } const d = C.convexHull(v) || C.ball(k.s * 0.8), c = this.sim.phys.world.createCollider(d.setTranslation(k.x, k.y, k.z).setRotation(k.q).setFriction(0.8).setCollisionGroups(STILL)); k.col = c; this.byCol.set(c.handle, k); }
  unseat(t) { t.touched = true; t.cold ??= this.sim.terrain.biome(t.x, t.z)[3]; this.sim.veg.far?.mark(t); this.unhold(t); }
  unhold(t) { if (t.col) { this.byCol.delete(t.col.handle); this.sim.phys.world.removeCollider(t.col, false); t.col = null; } }
  /** Let a tree feel a load (see woods.js): it holds, or snaps, or comes up by the roots. */
  strain(t, load, dir, h, o) { return this.woods.strain(t, load, dir, h, o); }
  /** Cut through near the ground, or at height `cut`; it topples along `dir` with speed `push`. */
  fell(t, dir, push = 1, cut = 0, must = false) {
    if (!t.alive || t.felled || t.elder) return null; const { clock, fx, audio } = this.sim; if (t.soft) { t.shakeUntil = clock.t + 1; return null; }
    if (cut > 0.6) { const d = dir.clone().setY(0).normalize(), m = this.timber.split(t, V3(d.x * -0.35, 1, d.z * -0.35).normalize(), V3(t.x, t.y + cut, t.z), push); if (m) { audio?.at('crack', V3(t.x, t.y + cut, t.z), 0.9); const top = m.find(x => x.body && !x.body.fixed); top?.body.rb.applyImpulse({ x: d.x * push * top.body.mass, y: 0, z: d.z * push * top.body.mass }, true); return top?.body || null; } }
    if (!must && this.timber.nb > this.timber.cap * 0.75) return this.timber.flee(t, dir, push);
    const c = V3(t.x, t.y, t.z), b = this.whole(t, dir, push); audio?.at('crack', c, 0.9);
    fx.burst(PT.CHIP, V3(t.x, t.y + 0.3, t.z), 16, { r: t.R, speed: 3.4, up: 1.6, life: 1.6, size: 0.07 }); if (t.kind !== 'snag') fx.burst(PT.LEAF, V3(t.x, t.y + t.H * 0.7, t.z), 26, { r: t.H * 0.2, speed: 2, life: 6, size: 0.15, hue: t.hue }); return b;
  }
  /** The standing tree becomes one loose body, moving along dir. */
  whole(t, dir, push) {
    const { phys, clock } = this.sim; this.unseat(t); const save = t.m.clone(), q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(t.m)), H = t.H, c = V3(t.x, t.y, t.z).add(V3(0, H / 2, 0).applyQuaternion(q)); t.felled = true; const b = this.trunk(t, c, q, H, 0); this.timber.nb++;
    b.setVel(dir.clone().setY(0).normalize().multiplyScalar(push * 0.8)); const ax = V3().crossVectors(UP, dir).normalize(); b.rb.setAngvel({ x: ax.x * push * 0.22, y: 0, z: ax.z * push * 0.22 }, true); this.felled.add(t);
    phys.log(() => { phys.remove(b); t.m.copy(save); t.felled = false; t.body = null; t.gone = false; t.alive = true; this.felled.delete(t); this.stand(t); }); this.regrow.push({ t, at: clock.t + (t.roots ? 470 : 320), save: (t.stood || save).clone() }); return b;
  }
  /** The rigid body of a whole fallen tree. */
  trunk(t, p, q, L) {
    const R = Math.max(0.14, t.R), cols = pole(L * 0.48, R * 0.82, 430).map(c => c.setFriction(0.8).setCollisionGroups(TRUNK)); if (t.kind !== 'snag') cols.push(C.ball(Math.min(2.2, t.H * 0.17)).setTranslation(0, L * 0.26, 0).setDensity(9).setFriction(1).setCollisionGroups(CROWN)); const off = new THREE.Matrix4().makeTranslation(0, -L / 2, 0), sc = new THREE.Matrix4().makeScale(t.s, t.s, t.s), one = V3(1, 1, 1);
    const b = this.sim.phys.add(RAPIER.RigidBodyDesc.dynamic().setTranslation(p.x, p.y, p.z).setRotation(q).setLinearDamping(0.12).setAngularDamping(0.55), cols, { name: 'tree', kind: 'tree', area: t.kind === 'snag' ? 1.4 : 5, drag: 1.0, vol: Math.PI * R * R * L * 0.8 + 0.1, float: 1.15, flammable: true, sliceable: false, tree: t, L, R, sync: o => { if (t.gone) return; t.m.compose(o.p, o.q, one); if (o.G) t.m.premultiply(o.G); t.m.multiply(off).multiply(sc); t.burn = Math.max(t.burn, o.burn); } }); t.body = b; return b;
  }
  /** The woodcutter's work: a fallen trunk into logs. */
  buck(b) { const t = b.tree; if (!t || t.gone) return; const n = Math.min(6, Math.max(2, b.L / 1.6 | 0)), burn = t.burn; t.gone = true; t.alive = false; for (let i = 0; i < n; i++) { const p = V3(0, (i / (n - 1) - 0.5) * b.L * 0.8, 0).applyQuaternion(b.q).add(b.p), q = b.q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(V3(0, 0, 1), Math.PI / 2)); const l = this.sim.props.spawn('log', p, { q, v: b.v }); if (l) l.burn = burn * 0.6; } this.sim.fx.burst(PT.CHIP, b.p, 22, { r: b.L * 0.3, speed: 3, life: 1.5, size: 0.07 }); this.sim.phys.remove(b); }

  shatter(k, p, dir, power = 1) {
    if (!k.alive) return; const { phys, veg, fx, clock, audio, props } = this.sim, big = k.s > 2.6 && power < 2.5; k.hp = (k.hp ?? k.s * 1.4) - power; fx.burst(PT.CHIP, p, 14, { r: 0.4, speed: 5, up: 1.4, life: 1.4, size: 0.1, hue: 0.9 }); fx.burst(PT.DUST, p, 8, { r: 0.8, speed: 2, life: 1.8, size: 0.9 }); audio?.at('stone', p, 1); for (let i = 0; i < 4; i++) props.spawn('pebble', V3().copy(p).add(V3(rand() - 0.5, rand() * 0.6, rand() - 0.5)), { v: V3((rand() - 0.5) * 6, 3 + rand() * 4, (rand() - 0.5) * 6) }); if (big && k.hp > 0) return;
    k.alive = false; this.unseat(k); const n1 = V3(rand() - 0.5, rand() * 0.4, rand() - 0.5).normalize(), n2 = V3().crossVectors(n1, V3(rand(), rand(), rand())).normalize(); let parts = [this.rockGeom(k)]; for (const [n, d] of [[n1, 0], [n2, (rand() - 0.5) * k.s * 0.2], ...(k.s > 1.6 ? [[V3(rand() - 0.5, 1, rand() - 0.5).normalize(), 0]] : [])]) parts = parts.flatMap(g => { const o = g.userData.centre || V3(), s = sliceGeometry(g, n, d - n.dot(o), {}); return s ? s.map(x => { x.userData.centre.add(o); return x; }) : [g]; });
    const made = parts.map(g => this.chunk(g, V3().copy(g.userData.centre || V3()).applyQuaternion(k.q).add(V3(k.x, k.y, k.z)), k.q, k)).filter(Boolean); for (const b of made) { const o = V3().subVectors(b.p, p).normalize().multiplyScalar(2 + power * 2).addScaledVector(dir, power * 1.6); o.y += 1.5; b.setVel(o); b.spin(3); }
    phys.log(() => { made.forEach(b => phys.remove(b)); k.alive = true; k.hp = undefined; this.seat(k); }); this.regrow.push({ rock: k, at: clock.t + 400 }); void veg; return made;
  }
  rockGeom(k) { const g = this.sim.veg.rockTypes[k.ty].geom.clone(); for (const n of Object.keys(g.attributes)) if (n !== 'position' && n !== 'normal') g.deleteAttribute(n); const P = g.attributes.position; for (let i = 0; i < P.count; i++) P.setXYZ(i, P.getX(i) * k.S.x, P.getY(i) * k.S.y, P.getZ(i) * k.S.z); g.computeVertexNormals(); return g; }
  chunk(g, p, q, k) { return this.sim.props.shard(g, p, q, { density: 2200, name: 'stone', stone: true, vol: 0.5 * k.s ** 3, area: k.s, tint: k.basalt ? 1.001 + k.seed * 0.99 : k.seed }, this.rockSurf); }

  /** Wrench a whole boulder out of the ground as a single loose body. */
  dislodge(k) {
    if (!k.alive) return null; const { phys, clock, fx, audio } = this.sim; k.alive = false; this.unseat(k); const g = this.rockGeom(k), b = this.chunk(g, V3(k.x, k.y + 0.05, k.z), k.q, k); if (!b) { k.alive = true; this.seat(k); return null; } b.boulder = k;
    fx.burst(PT.DUST, b.p, 14, { r: k.s * 0.8, speed: 2, up: 1.2, life: 1.8, size: 0.9 }); fx.burst(PT.CHIP, b.p, 10, { r: k.s * 0.6, speed: 3, up: 1.5, life: 1.2, size: 0.08 }); audio?.at('stone', b.p, 0.9); phys.log(() => { phys.remove(b); k.alive = true; this.seat(k); }); this.regrow.push({ rock: k, at: clock.t + 400 }); return b;
  }
  breakBody(b, where, burnt) {
    if (!b.enabled || b.gone) return; const { phys, props, fx, audio } = this.sim; if (b.kit) { bust(this.sim.village, b, where?.p ? where : null, burnt); return; } if (b.rubble && b.part && !b.dusty && !burnt) return this.sim.village.crumble.snap(b); if (b.dusty) { for (let i = 0; i < 4; i++) fx.emit(PT.DUST, b.p, V3((rand() - 0.5) * 2, rand() * 1.2, (rand() - 0.5) * 2), 2.2, 0.6, 1.35); fx.burst(PT.CHIP, b.p, 7, { r: 0.3, speed: 2.5, up: 1, life: 1, size: 0.05, hue: 1 }); b.setEnabled(false); phys.log(() => b.setEnabled(true)); return; } if (b.wood) return this.timber.shatter(b, burnt); if (b.tree) { const t = b.tree; this.timber.split(t, V3(rand() - 0.5, rand() + 0.4, rand() - 0.5).normalize().applyQuaternion(b.q), b.p, 2.5); return; } const kind = b.shards || 'plank', made = []; const n = burnt ? 2 : 5, sp = b.v.clone().multiplyScalar(0.5); for (let i = 0; i < n; i++) { const o = V3((rand() - 0.5) * 0.7, (rand() - 0.5) * 0.7, (rand() - 0.5) * 0.7), s = props.spawn(kind, V3().copy(b.p).add(o), { rx: rand() * TAU, ry: rand() * TAU, v: o.multiplyScalar(6).add(sp) }); if (s) { s.burn = burnt ? 0.8 : b.burn; made.push(s); } }
    fx.burst(kind === 'pulp' ? PT.SPLASH : PT.CHIP, b.p, 12, { r: 0.4, speed: 3.4, up: 1, life: 1.2, size: 0.06, hue: kind === 'pulp' ? 0.08 : undefined }); if (burnt) fx.burst(PT.EMBER, b.p, 14, { r: 0.5, speed: 1.6, up: 1.6, life: 2.4, size: 0.04 }); else audio?.at('crack', b.p, 0.6);
    b.setEnabled(false); phys.log(() => { made.forEach(s => phys.remove(s)); b.setEnabled(true); b.burn = Math.min(b.burn, 0.3); if (b.anchor && b.wall) b.refix(); }); if (b.wall || b.keep) b.broken = this.sim.clock.t; void where;
  }
  tick(dt) {
    const S = this.sim, t = S.clock.t, F = S.fields; this.timber.tick(dt); this.woods.tick(dt); this.q = (this.q || []).filter(e => { if (e.set > t) return false; if (t > e.at) { e.fn(); return false; } return true; });
    // wind strong enough to beat roots, weight enough to snap trunks
    this.wt = (this.wt || 0) - 1; if (this.wt < 0 && F.list.length && S.clock.rate > 0) { this.wt = 5; const w = V3(), p = V3(), h = Math.min(0.2, dt * 6); let leaves = S.mobile ? 60 : 110; for (const f of F.list) { const ty = f.type, heavy = ty === 5 && f.param > 3; if (ty === 6 || ty === 7 || ty === 8 || ty === 5 && !heavy) continue; const c = ty === 1 ? p.copy(f.p).addScaledVector(f.d, f.r * 0.5).clone() : f.p, R = ty === 3 ? f.r * 1.7 + 3 : ty === 1 ? f.r * 0.55 : ty === 4 ? Math.min(f.r, 90) : f.r + 2;
      S.veg.near(c.x, c.z, R, o => { if (!o.alive || o.type !== 'tree' || o.felled || o.soft || o.elder) return; p.set(o.x, o.y + o.H * 0.5, o.z); if (F.timeAt(p) < 0.5) return; let s, dir; if (heavy) { F.accelAt(p, w); s = -w.y / 9.81 * 5.5; dir = V3(rand() - 0.5, 0, rand() - 0.5); } else if (ty === 4) { s = F.accelAt(p, w) < 2 ? w.length() * 3.2 : 0; dir = w.clone(); } else { s = F.windAt(p, w).length(); dir = w.clone(); } if (s > 11 && leaves > 0 && ty !== 3) leaves -= defoliate(S, o, h * Math.min(3, (s - 11) / 34) * (heavy ? 0.5 : 0.8), f.whirl, leaves, heavy ? 0 : 0.45); if (s > 24) this.woods.strain(o, s, dir, h, heavy ? { push: 0.5 } : undefined); });
      if (heavy && rand() < 0.5) this.crush(f); } }
    // the forest heals behind you
    for (let i = this.regrow.length - 1; i >= 0; i--) { const e = this.regrow[i], o = e.t || e.rock || e.soft; if (e.soft && (o.alive || t >= e.at && S.earth.bare(o.x, o.z) < 0.2 && Math.hypot(o.x - S.focus.x, o.z - S.focus.z) > 60)) { o.alive = true; this.regrow.splice(i, 1); continue; } if (e.soft) continue; if (e.t && !e.t.felled || e.rock && e.rock.alive) { this.regrow.splice(i, 1); continue; } if (t < e.at || e.t?.roots && S.earth.at(o.x, o.z) < -0.12 || this.sim.clock.rate < 3 && Math.hypot(o.x - this.sim.focus.x, o.z - this.sim.focus.z) < 90) continue; if (e.t) { const T = e.t; if (T.body && !T.body.gone) this.sim.phys.remove(T.body); if (T.loose) { this.timber.loose.splice(this.timber.loose.indexOf(T.loose), 1); T.loose = null; } for (const x of [...T.pieces || []]) this.timber.drop(x); T.m.copy(e.save); Object.assign(T, { felled: false, gone: false, alive: true, body: null, burn: 0, pieces: null, roots: 0, wear: 0, lost: 0, leant: 0, stood: null }); this.felled.delete(T); this.stand(T); if (this.sim.clock.rate >= 3) this.sprout(T, e.save); } else if (e.cut) S.blade.heal(e.cut); else { e.rock.alive = true; e.rock.hp = undefined; this.seat(e.rock); } this.regrow.splice(i, 1); }
  }
  /** Seen from a time-lapse, a tree comes up out of the ground. */
  sprout(T, m) { const s = new THREE.Matrix4(), t0 = this.sim.clock.t; this.sim.tasks.push(() => { const k = clamp((this.sim.clock.t - t0) / 90); if (!T.alive || T.felled) return false; const e = 0.04 + 0.96 * k * (2 - k); T.m.copy(m).multiply(s.makeScale(e, e, e)); return k < 1; }); }
  /** What a hundred gravities do to stone and joinery. */
  crush(f) {
    const { phys, veg, fx } = this.sim, w = press(f.param); let n = 0; for (const b of phys.list) { if (n > 2) break; if (!b.enabled || b.held || b.fixed || rand() > 0.06 || b.p.distanceTo(f.p) > f.r || b.v.length() > 6) continue; if (b.hp < Infinity && w > b.hp * 0.7 || (b.wood || b.tree) && w > 12) { this.breakBody(b); n++; } }
    if (f.param > 120) { const a = rand() * TAU, r = Math.sqrt(rand()) * f.r; let hit = null; veg.near(f.p.x + Math.cos(a) * r, f.p.z + Math.sin(a) * r, 14, k => { if (k.type === 'rock' && k.alive && !hit) hit = k; }); if (hit) this.shatter(hit, V3(hit.x, hit.y + hit.s * 0.5, hit.z), V3(0, -1, 0), 3); }
    const a = rand() * TAU, r = Math.sqrt(rand()) * f.r, x = f.p.x + Math.cos(a) * r, z = f.p.z + Math.sin(a) * r; fx.burst(PT.DUST, V3(x, this.sim.terrain.height(x, z) + 0.2, z), 5, { r: 2, speed: 3, life: 1.2, size: 0.8, flat: true });
  }
}
