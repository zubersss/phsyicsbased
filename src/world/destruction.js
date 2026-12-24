// Breaking, felling, shattering and cutting. Trees and boulders are static until something is stronger
// than they are; then they become ordinary bodies with everything that implies.
import * as THREE from 'three';
import { V3, clamp, rand, TAU, lin } from '../core/util.js';
import { RAPIER, sliceGeometry, Body } from '../physics/world.js';
import { PT } from '../render/particles.js';
import { ROCK_FRAG, SOFT } from './vegetation.js';
import { M } from './props.js';

const C = RAPIER.ColliderDesc, UP = V3(0, 1, 0);
export class Destruction {
  constructor(sim) {
    this.sim = sim; this.felled = new Set(); this.regrow = []; const { phys, veg } = sim; this.byCol = new Map();
    for (const t of veg.items) { if (SOFT.has(t.kind)) { t.soft = true; continue; } this.stand(t); }
    for (const k of veg.rocks) this.seat(k); void phys;
    this.rockSurf = sim.R.surface({ name: 'chunk', attrs: 'in vec4 iA,iB,iC,iT;', uni: 'uniform float uNight,uStorm;', vary: 'V vec3 vL; V vec4 vT; V vec3 vN2;', vert: 'mat3 m=mat3(iA.x,iB.x,iC.x,iA.y,iB.y,iC.y,iA.z,iB.z,iC.z); wpos=m*position+vec3(iA.w,iB.w,iC.w); wnor=normalize(m*normal); vL=position*2.; vT=vec4(step(1.,iT.x),0.,fract(iT.x),0.); vN2=vec3(0,1,0);', frag: ROCK_FRAG.replace('floor(normalize(vLn)*2.2+.5)', 'vec3(1.)').replaceAll('vLn', 'N').replaceAll('vN.y', '1.') });
  }
  stand(t) { const k = this.sim.phys.world.createCollider(C.cylinder(t.H * 0.36, Math.max(0.12, t.R)).setTranslation(t.x, t.y + t.H * 0.34, t.z).setFriction(0.7)); t.col = k; this.byCol.set(k.handle, t); }
  seat(k) { const ty = this.sim.veg.rockTypes[k.ty], a = ty.hull, v = new Float32Array(a.length); for (let i = 0; i < a.length; i += 3) { v[i] = a[i] * k.S.x; v[i + 1] = a[i + 1] * k.S.y; v[i + 2] = a[i + 2] * k.S.z; } const d = C.convexHull(v) || C.ball(k.s * 0.8), c = this.sim.phys.world.createCollider(d.setTranslation(k.x, k.y, k.z).setRotation(k.q).setFriction(0.8)); k.col = c; this.byCol.set(c.handle, k); }
  unseat(t) { if (t.col) { this.byCol.delete(t.col.handle); this.sim.phys.world.removeCollider(t.col, false); t.col = null; } }
  /** Break a tree at height `cut` (m); it topples along `dir` with speed `push`. */
  fell(t, dir, push = 1, cut = 0.4) {
    if (!t.alive || t.felled || t.elder) return null; const { phys, props, clock, fx, audio } = this.sim; if (t.soft) { t.shakeUntil = clock.t + 1; return null; }
    this.unseat(t); const save = t.m.clone(), q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(t.m)), H = t.H, R = Math.max(0.14, t.R); t.felled = true; const L = H - cut, base = V3(t.x, t.y, t.z).addScaledVector(UP, cut), c = base.clone().add(V3(0, L / 2, 0).applyQuaternion(q));
    const cols = [C.cylinder(L * 0.48, R * 0.82).setDensity(430).setFriction(0.8)]; if (t.kind !== 'snag') cols.push(C.ball(Math.min(2.2, H * 0.17)).setTranslation(0, L * 0.26, 0).setDensity(9).setFriction(1)); const rb = RAPIER.RigidBodyDesc.dynamic().setTranslation(c.x, c.y, c.z).setRotation(q).setLinearDamping(0.12).setAngularDamping(0.55);
    const off = new THREE.Matrix4().makeTranslation(0, -L / 2 - cut, 0), sc = new THREE.Matrix4().makeScale(t.s, t.s, t.s), m = new THREE.Matrix4(); const b = phys.add(rb, cols, { name: 'tree', kind: 'tree', area: t.kind === 'snag' ? 1.4 : 5, drag: 1.0, vol: Math.PI * R * R * L * 0.8 + 0.1, float: 1.15, flammable: true, sliceable: false, tree: t, L, R, sync: (o) => { if (t.gone) return; m.compose(o.p, o.q, V3(1, 1, 1)).multiply(off).multiply(sc); t.m.copy(m); t.burn = Math.max(t.burn, o.burn); } });
    b.setVel(dir.clone().setY(0).normalize().multiplyScalar(push * 0.8)); const ax = V3().crossVectors(UP, dir).normalize(); b.rb.setAngvel({ x: ax.x * push * 0.22, y: 0, z: ax.z * push * 0.22 }, true); t.body = b; this.felled.add(t); audio?.at('crack', c, 0.9);
    fx.burst(PT.CHIP, base, 16, { r: R, speed: 3.4, up: 1.6, life: 1.6, size: 0.07 }); if (t.kind !== 'snag') fx.burst(PT.LEAF, V3(t.x, t.y + H * 0.7, t.z), 26, { r: H * 0.2, speed: 2, life: 6, size: 0.15, hue: t.hue });
    phys.log(() => { phys.remove(b); t.m.copy(save); t.felled = false; t.body = null; t.gone = false; t.alive = true; this.felled.delete(t); this.stand(t); }); this.regrow.push({ t, at: clock.t + 320, save }); void props; return b;
  }
  /** Turn a fallen trunk into logs and planks. */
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
  /** Cut everything a plane touches inside a radius. n is the plane normal. */
  slice(o, n, dir, reach, half) {
    const { phys, veg, fx, clock, audio, props } = this.sim, d = n.dot(o), side = V3().crossVectors(n, dir).normalize(), inside = (p, r) => { const v = V3().subVectors(p, o), a = v.dot(dir), s = Math.abs(v.dot(side)); return a > -r && a < reach + r && s < half * (0.4 + 0.6 * a / reach) + r; }; let hits = 0;
    for (const b of [...phys.list]) {
      if (!b.enabled || !b.geom || b.p.distanceTo(o) > reach + 2 || !inside(b.p, 0.5)) continue; if (b.sliceable === false) continue; const g = b.geom, iq = b.q.clone().invert(), ln = n.clone().applyQuaternion(iq), ld = d - n.dot(b.p), S = b.scale; const lg = S.x === 1 && S.y === 1 && S.z === 1 ? g : g.clone().scale(S.x, S.y, S.z); if (!lg.boundingSphere) lg.computeBoundingSphere(); if (Math.abs(ln.dot(lg.boundingSphere.center) - ld) > lg.boundingSphere.radius) continue;
      const parts = sliceGeometry(lg, ln, ld, { aCol: lin(b.metal ? '#ffb070' : '#d8a870').toArray(), aMt: [b.metal ? M.GLOW : 0] }); if (!parts || phys.world.bodies.len() > 420) continue; const v = b.v.clone(), old = b, wasFixed = b.fixed; const made = parts.map((pg, i) => { const p = pg.userData.centre.clone().applyQuaternion(b.q).add(b.p), s = props.shard(pg, p, b.q, { density: clamp(b.mass / Math.max(0.01, b.vol) || 300, 80, 2400), vol: b.vol / 2, area: b.area * 0.6, flammable: b.flammable, metal: b.metal, burn: b.burn, tint: b.tint, stone: b.stone }, b.stone ? this.rockSurf : props.surf); if (s) s.setVel(v.clone().addScaledVector(n, (i ? -1 : 1) * 1.7).add(V3(0, 0.7, 0))); return s; }).filter(Boolean);
      if (!made.length) continue; hits++; old.setEnabled(false); phys.log(() => { made.forEach(s => phys.remove(s)); old.setEnabled(true); if (wasFixed) old.refix(); }); setTimeoutSim(this, 17, () => { if (!old.enabled && !old.fixed) phys.remove(old); }); fx.burst(PT.VOID, b.p, 6, { r: 0.4, speed: 1.5, life: 0.7, size: 0.05 });
    }
    veg.near(o.x + dir.x * reach / 2, o.z + dir.z * reach / 2, reach / 2 + 5, t => {
      if (!t.alive) return; const c = V3(t.x, t.y, t.z); if (t.type === 'rock') { const v = Math.abs(n.dot(c) - d); if (v < k0(t) && inside(c, t.s * 0.7)) { this.cleave(t, n, d - n.dot(c)); hits++; } return; } if (t.felled || t.soft || Math.abs(n.y) < 0.05) return; const y = (d - n.x * t.x - n.z * t.z) / n.y - t.y, at = V3(t.x, t.y + y, t.z); if (y > 0.15 && y < t.H * 0.75 && inside(at, t.R)) { this.fell(t, V3().copy(n).setY(0).lengthSq() > 0.01 ? V3(n.x, 0, n.z).multiplyScalar(n.y < 0 ? -1 : 1) : dir, 1.3, y); hits++; }
    });
    for (const b of [...phys.list]) if (b.tree && b.p.distanceTo(o) < reach + 3 && inside(b.p, 1.5) && clock.t - b.born > 0.6) { this.buck(b); hits++; } audio?.at('slice', o, 1); return hits;
  }
  cleave(k, n, d) { const { phys } = this.sim; k.alive = false; this.unseat(k); const iq = k.q.clone().invert(), parts = sliceGeometry(this.rockGeom(k), n.clone().applyQuaternion(iq), d, {}); const made = (parts || [this.rockGeom(k)]).map((g, i) => { const b = this.chunk(g, V3().copy(g.userData.centre || V3()).applyQuaternion(k.q).add(V3(k.x, k.y, k.z)), k.q, k); b?.setVel(n.clone().multiplyScalar(i ? -1.4 : 1.4)); return b; }).filter(Boolean); phys.log(() => { made.forEach(b => phys.remove(b)); k.alive = true; this.seat(k); }); this.regrow.push({ rock: k, at: this.sim.clock.t + 400 }); }

  breakBody(b, where, burnt) {
    if (!b.enabled || b.gone) return; const { phys, props, fx, audio } = this.sim; if (b.tree) return this.buck(b); const kind = b.shards || 'plank', made = []; const n = burnt ? 2 : 5, sp = b.v.clone().multiplyScalar(0.5); for (let i = 0; i < n; i++) { const o = V3((rand() - 0.5) * 0.7, (rand() - 0.5) * 0.7, (rand() - 0.5) * 0.7), s = props.spawn(kind, V3().copy(b.p).add(o), { rx: rand() * TAU, ry: rand() * TAU, v: o.multiplyScalar(6).add(sp) }); if (s) { s.burn = burnt ? 0.8 : b.burn; made.push(s); } }
    fx.burst(kind === 'pulp' ? PT.SPLASH : PT.CHIP, b.p, 12, { r: 0.4, speed: 3.4, up: 1, life: 1.2, size: 0.06, hue: kind === 'pulp' ? 0.08 : undefined }); if (burnt) fx.burst(PT.EMBER, b.p, 14, { r: 0.5, speed: 1.6, up: 1.6, life: 2.4, size: 0.04 }); else audio?.at('crack', b.p, 0.6);
    b.setEnabled(false); phys.log(() => { made.forEach(s => phys.remove(s)); b.setEnabled(true); b.burn = Math.min(b.burn, 0.3); if (b.anchor && b.wall) b.refix(); }); if (b.wall || b.keep) b.broken = this.sim.clock.t; else setTimeoutSim(this, 17, () => { if (!b.enabled) phys.remove(b); }); void where;
  }
  tick() {
    const t = this.sim.clock.t; this.q = (this.q || []).filter(e => { if (e.set > t) return false; if (t > e.at) { e.fn(); return false; } return true; });
    // wind strong enough to beat roots
    this.wt = (this.wt || 0) - 1; const F = this.sim.fields.list.filter(f => f.type === 3 || f.type === 4); if (this.wt < 0 && F.length && this.sim.clock.rate > 0) { this.wt = 6; const w = V3(), p = V3(); for (const f of F) this.sim.veg.near(f.p.x, f.p.z, f.r * 1.2 + 2, o => { if (!o.alive || o.type !== 'tree' || o.felled || o.soft || o.elder) return; const s = f.type === 3 ? this.sim.fields.windAt(p.set(o.x, o.y + o.H * 0.5, o.z), w).length() : f.s * f.k * 0.75; if (s > 30 + o.R * 34 && rand() < 0.10) this.fell(o, f.type === 3 ? w.clone() : V3(f.p.x - o.x, 0, f.p.z - o.z), 2.5, 0.3); }); }
    // the forest heals behind you
    for (let i = this.regrow.length - 1; i >= 0; i--) { const e = this.regrow[i], o = e.t || e.rock; if (e.t && !e.t.felled || e.rock && e.rock.alive) { this.regrow.splice(i, 1); continue; } if (t < e.at || Math.hypot(o.x - this.sim.focus.x, o.z - this.sim.focus.z) < 90) continue; if (e.t) { if (e.t.body && !e.t.gone) this.sim.phys.remove(e.t.body); e.t.m.copy(e.save); Object.assign(e.t, { felled: false, gone: false, alive: true, body: null, burn: 0 }); this.felled.delete(e.t); this.stand(e.t); } else { e.rock.alive = true; e.rock.hp = undefined; this.seat(e.rock); } this.regrow.splice(i, 1); }
  }
}
const k0 = t => t.s * 0.7;
/** Run fn after `s` seconds of world time; forgotten if time is wound back past the moment it was set. */
function setTimeoutSim(D, s, fn) { (D.q ||= []).push({ set: D.sim.clock.t, at: D.sim.clock.t + s, fn }); }
void Body;
