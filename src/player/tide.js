// The River Gourd. It holds far more than it should. Water goes in from rivers, floods, clouds, snow or a
// globe in the air, and comes out as a whip, a jet, a mass that follows the eye, or a wall that crosses the valley.
import { V3, clamp, smooth, rand, TAU } from '../core/util.js';
import { PT } from '../render/particles.js';
import { defoliate } from './twister.js';

const UP = V3(0, 1, 0), ball = r => 4.18879 * r * r * r;
export class Tide {
  constructor(P) { this.P = P; this.s = P.s; this.v = 3000; this.cap = 40000; this.show = 0; this.jet = null; this.pull = null; this.mass = null; this.aT = 0; }
  get busy() { return !!(this.jet?.on || this.pull?.on || this.mass); }
  spend(n) { const k = Math.min(this.v, n); this.v -= k; this.show = this.s.time + 1.6; return k; }
  use(k, ph, A, dt) {
    if (k === 'a') { if (ph === 'down') { this.aT = 0; return; } if (ph === 'hold') { this.aT += dt; if (this.aT > 0.2) this.pour(A); return; } if (this.jet) this.shut(); else if (!this.P.quiet && this.P.ready('lash', 0.42)) this.lash(A); return; }
    if (k === 'b') { if (ph === 'down') this.draw(A); else if (ph === 'up') this.cease(); return; }
    if (k === 'c') { if (ph === 'down') this.raise(A); else if (ph === 'hold') this.lead(A, dt); else this.loose(A); return; }
    if (k === 'd' && this.P.place(ph, A) && this.P.ready('surge', 1.6)) { if (A.sky) this.cloudburst(A); else this.surge(A); }
  }

  // --- where water can be had -------------------------------------------------------------------------
  /** What there is to drink at the crosshair: the river, a flood, a globe, a cloud, snow, or only the damp in the air. */
  source(A) {
    const S = this.s, T = S.terrain; if (A.sky) { const wet = S.sky.storm > 0.15 || S.sky.rain > 0.1; return { kind: wet ? 'cloud' : 'air', p: V3(S.player.p.x + A.d.x * 34, S.player.p.y + 30, S.player.p.z + A.d.z * 34) }; }
    let g = null; for (const x of S.globes.list) { if (x.held) continue; const v = V3().subVectors(x.p, A.o), t = v.dot(A.d); if (t > 1 && t < 120 && v.addScaledVector(A.d, -t).length() < x.r + 1 + t * 0.03 && (!g || t < g.t)) g = { x, t }; } if (g) return { kind: 'globe', p: g.x.p, x: g.x };
    if (A.dist > 170) return { kind: 'air', p: this.near(A, 12) }; let best = null; for (let r = 0; r <= 14; r += 2) for (let i = 0; i < (r ? 8 : 1); i++) { const x = A.p.x + Math.cos(i * 0.785 + r) * r, z = A.p.z + Math.sin(i * 0.785 + r) * r, d = T.depth(x, z); if (d < 0.06) continue; const nat = T.natural(x, z) > T.height(x, z) + 0.05; if (!best || r < best.r) best = { r, kind: nat && !T.isIce(x, z) ? 'river' : nat ? 'snow' : 'flood', p: V3(x, T.waterLevel(x, z), z) }; if (best) return best; }
    const i = S.ground.i(A.p.x, A.p.z); if (S.ground.snow[i] > 0.15 || T.biome(A.p.x, A.p.z)[3] > 0.6) return { kind: 'snow', p: A.p.clone() }; return { kind: 'air', p: this.near(A, 9) };
  }
  near(A, d) { return this.P.tip.clone().addScaledVector(A.d, d); }

  // --- pour: a jet of any strength ----------------------------------------------------------------------
  pour(A) {
    const S = this.s, P = this.P, D = P.size, F = P.force; if (!this.jet?.on) {
      if (this.v < 1) { if (P.ready('dry', 1)) { this.show = S.time + 1.6; S.audio?.at('fizzle', P.tip, 0.6); S.fx.burst(PT.SPLASH, P.tip, 5, { r: 0.05, speed: 1, up: 0.4, life: 0.5, size: 0.04 }); } return; } P.act('pour', true); S.audio?.loop('pour', 1); S.ui.buzz(20); this.aimD = V3().subVectors(A.p, P.tip).normalize();
      this.jet = S.rills.open({ kind: 'jet', mouth: () => ({ p: P.tip, r: this.R * 0.3 }), emit: gap => { const r = this.R, v = this.V, q = Math.min(this.v, Math.PI * r * r * v * gap); if (q <= 0) return null; this.v -= q; return { p: P.tip.clone(), v: this.aimD.clone().multiplyScalar(v).add(V3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(v * 0.012)).addScaledVector(S.player.v, 0.8), r, vol: q }; }, move: (q, h) => this.stream(q, h), lost: q => this.land(q, q.p, null) }); if (!this.jet) return;
    }
    this.R = clamp(0.045 + D * 0.0042, 0.05, 1.3); this.V = 13 + F * 5; const d = V3().subVectors(A.kind ? A.p : A.o.clone().addScaledVector(A.d, 200), P.tip), L = Math.min(d.length(), 160); d.normalize(); d.y += clamp(9.81 * L / (2 * this.V * this.V), 0, 0.7); this.aimD.lerp(d.normalize(), 0.35).normalize(); if (this.v < 1) this.shut(); S.player.v.addScaledVector(this.aimD, S.player.soaring ? -F * this.R * 0.25 : 0); S.magic.shake = Math.max(S.magic.shake, F * 0.010 * (0.4 + this.R)); this.P.castT = S.time + 0.2;
  }
  shut() { if (this.jet) { this.jet.on = false; this.jet = null; this.P.stop('pour'); this.s.audio?.loop('pour', 0); } }
  stream(q, h) {
    const S = this.s, T = S.terrain; if (S.weave.sip(q)) return true; q.r = Math.max(q.r, 0.02); if (S.rills.fly(q, h, 0.004) < 0.02) return false; const d = V3().subVectors(q.p, q.o), L = d.length(); if (L < 1e-4) return false; d.multiplyScalar(1 / L);
    const hit = S.phys.ray(q.o, d, L + q.r, k => k.handle !== S.player.col.handle && !S.phys.land.has(k.handle)); if (hit) { q.p.copy(q.o).addScaledVector(d, Math.min(hit.t, L)); this.land(q, q.p, hit); return true; } const y = Math.max(T.height(q.p.x, q.p.z), T.waterLevel(q.p.x, q.p.z)); if (q.p.y < y + 0.05) { q.p.y = y; this.land(q, q.p, null); return true; } return q.age > 7;
  }
  /** Where a parcel comes down it pushes, soaks, puts out, and stays. */
  land(q, p, hit) {
    const S = this.s, T = S.terrain, F = this.P.force, v = q.v.length(), d = q.v.clone().multiplyScalar(1 / (v || 1)), nat = T.natural(p.x, p.z) > T.height(p.x, p.z) + 0.05; if (nat) { if (rand() < 0.4) S.water.splash(p, 0.8 + q.r * 2, -0.4 - q.r); } else S.flood.pour(p.x, p.z, 0.9 + q.r * 2, q.vol, d.x * v * 0.32, d.z * v * 0.32); const b0 = hit && (hit.body || null);
    if (rand() < 0.55) S.fx.burst(PT.SPLASH, p, 3 + q.r * 9 | 0, { r: 0.2 + q.r, speed: 1.5 + v * 0.09, up: 1 + v * 0.07, life: 0.8, size: 0.04 + q.r * 0.07 }); if (rand() < 0.10 * (1 + q.r)) S.fx.emit(PT.SMOKE, p, V3(d.x * 2, 1, d.z * 2), 1.6, 0.5 + q.r * 1.6, 2.7); const R = 0.9 + q.r * 2.2, push = Math.min(3 + F * 1.1, q.vol * 1000 * v / 90);
    if (b0) b0.impulse(d.clone().multiplyScalar(b0.mass * Math.min(push, q.vol * 1000 * v / b0.mass)).add(V3(0, b0.mass * 0.4, 0))); if ((this.hitT || 0) < S.time) { this.hitT = S.time + 0.07; S.weave.douse(p, 1.6 + q.r * 3, 0.35 + F * 0.08); S.phys.near(p, R, b => { b.burning = false; if (b !== b0 && !b.held) b.impulse(d.clone().multiplyScalar(Math.min(b.mass * push * 0.6, q.vol * 1000 * v))); }); this.P.every(c => { if (c.p.distanceTo(p) < R + 0.8 && !c.tumbling) { c.fling?.(d.clone().multiplyScalar(2 + F * 0.9).add(V3(0, 1.5 + F * 0.25, 0)), 'water'); S.note('hose'); } }); if (F > 4.5) this.P.rip({ p, r: R + 1, s: 30 + F * 13 + q.r * 40, k: 1, d }, 0.07); S.veg.near(p.x, p.z, R + 1, t => { if (t.type === 'tree' && S.veg.burning.has(t)) { S.veg.burning.delete(t); S.veg.changed.add(t); S.note('rainfire'); } }); if (F > 6.2 && !nat && !hit && d.y < -0.12) S.earth.bite(p.x, p.z, 0.8 + q.r * 1.8, 0.07 * (F - 5.4)); S.audio?.at('splash', p, 0.2 + q.r * 0.4); }
  }

  // --- draw: everything goes back in ----------------------------------------------------------------------
  draw(A) {
    const S = this.s, P = this.P; P.act('draw', true); S.audio?.loop('draw', 1); const pull = this.pull = S.rills.open({ kind: 'draw', emit: gap => this.sip(gap), move: (q, h) => this.home(q, h, P.tip, 0.04) }); if (!pull) { this.pull = null; return; }
    // it comes as a rope: thinner strands rise round the first one and are twisted into it on the way
    this.twine = [1, 2].map(i => S.rills.free.length < 2 ? null : S.rills.open({ kind: 'twine', emit: () => this.strand(i), move: (q, h) => this.home(q, h, P.tip, 0.03) })).filter(Boolean);
  }
  sip(gap) {
    const S = this.s, P = this.P, D = P.size, F = P.force, A = P.aim, s = this.src = this.source(A), full = this.v >= this.cap, want = (24 + D * 1.3) * (0.4 + F * 0.13) * gap; P.castT = S.time + 0.2; let got = 0, r = clamp(0.19 + D * 0.0085, 0.2, 1.5);
    if (s.kind === 'river') { got = want; if ((this.sT || 0) < S.time) { this.sT = S.time + 0.16; S.water.splash(s.p, 1.1 + r * 1.6, -0.22 - r * 0.12); } if (rand() < 0.5) S.fx.burst(PT.SPLASH, s.p, 3, { r: 0.5 + r, speed: 1.6, up: 3, life: 0.7, size: 0.05 }); } if (s.kind === 'flood') { got = S.flood.take(s.p.x, s.p.z, 2 + D * 0.09, want * 1.6); if (got < want * 0.05) r *= 0.3; } if (s.kind === 'globe') { const x = s.x, V = ball(x.R), k = Math.min(V, want * 2); got = k; x.R = Math.cbrt((V - k) / 4.18879); if (x.R < 0.16) S.globes.list.splice(S.globes.list.indexOf(x), 1); } if (s.kind === 'cloud') { got = want * 0.8; S.sky.clear(s.p.x, s.p.z, 130, gap * 1.3); S.note('cloudjuice'); } if (s.kind === 'snow') { got = want * 0.4; r *= 0.7; S.ground.disc(s.p.x, s.p.z, 2 + D * 0.05, (i, f) => { S.ground.snow[i] = Math.max(0, S.ground.snow[i] - gap * f * 0.8); }); if (rand() < 0.4) S.fx.burst(PT.SNOW, s.p, 4, { r: 1.5, speed: 1.4, up: 2, life: 1.4, size: 0.05 }); } if (s.kind === 'air') { got = want * 0.06; r = 0.05; S.fx.emit(PT.SMOKE, s.p.clone().add(V3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(5)), V3().subVectors(P.tip, s.p).multiplyScalar(0.5), 1.4, 0.5, 2.7); }
    if (got <= 0) return null; this.v = Math.min(this.cap, this.v + got); if (!full) S.note('gulp'); const to = V3().subVectors(P.tip, s.p), a = rand() * TAU; return { p: s.p.clone(), v: V3(Math.cos(a) * 1.5, 3 + to.length() * 0.10, Math.sin(a) * 1.5).addScaledVector(to, 0.25), r: r * (0.75 + 0.5 * rand()), r0: r, ph: this.phase = (this.phase || 0) + 0.42 };
  }
  strand(i) {
    const S = this.s, P = this.P, s = this.src; if (!s || s.kind === 'air' || !this.pull) return null; const D = P.size, w = (this.phase || 0) * 0.35 + i * 2.6, R = s.kind === 'cloud' ? 9 : s.kind === 'globe' ? 0.3 : 1.2 + D * 0.055, p = s.p.clone().add(V3(Math.cos(w) * R, 0, Math.sin(w) * R)); if (s.kind === 'river' || s.kind === 'flood') { const T = S.terrain, y = T.waterLevel(p.x, p.z); if (T.depth(p.x, p.z) < 0.04) p.copy(s.p); else p.y = y; if (rand() < 0.35) S.water.splash(p, 0.8 + R * 0.3, -0.2); if (rand() < 0.5) S.fx.emit(PT.SPLASH, p, V3((rand() - 0.5) * 2, 2.5 + rand() * 3, (rand() - 0.5) * 2), 0.9, 0.06); }
    const to = V3().subVectors(P.tip, p), r = clamp(0.085 + D * 0.005, 0.1, 0.8) * (0.7 + 0.5 * rand()); return { p, v: V3(-Math.sin(w) * 4, 4 + to.length() * 0.12, Math.cos(w) * 4).addScaledVector(to, 0.2), r, r0: r, ph: (this.phase || 0) + i * 2.09 };
  }
  /** A parcel on its way to a point: quicker the nearer it gets, winding round the line as it comes. */
  home(q, h, to, mouth) {
    const S = this.s, ts = S.fields.list.length ? S.fields.timeAt(q.p) : 1; h *= ts; const d = V3().subVectors(to, q.p), L = d.length(); if (L < 0.35 || q.age > 4) return true; d.multiplyScalar(1 / L); const sp = 11 + L * 1.1 + q.age * 9, n = V3().crossVectors(d, UP).normalize(), b = V3().crossVectors(n, d), w = Math.min(2.4, L * 0.16); q.age += h; q.v.lerp(d.multiplyScalar(sp).addScaledVector(n, Math.cos(q.ph + q.age * 6) * w * 3).addScaledVector(b, Math.sin(q.ph + q.age * 6) * w * 3), 1 - Math.exp(-h * (3 + q.age * 9))); q.o.copy(q.p); q.p.addScaledVector(q.v, Math.min(h, L / sp)); q.r = Math.max(mouth, q.r0 * smooth(0.2, 3.4, L)); return false;
  }
  cease() { if (this.pull) { this.pull.on = false; this.pull = null; } for (const x of this.twine || []) x.on = false; this.twine = null; this.P.stop('draw'); this.s.audio?.loop('draw', 0); }

  // --- command: a mass of water that goes where he looks -----------------------------------------------
  raise(A) {
    const S = this.s, P = this.P, s = this.source(A), own = s.kind === 'air' || s.kind === 'snow' || s.kind === 'cloud'; if (own && this.v < 4) { S.audio?.at('fizzle', P.tip, 0.6); return; } if (s.kind === 'globe') { s.x.held = true; this.mass = { x: s.x, dist: clamp(V3().subVectors(s.p, A.o).length(), 7, 60), own: true, src: null }; } else { const p = own ? P.tip.clone().addScaledVector(A.d, 5) : s.p.clone().add(V3(0, 0.6, 0)), x = S.globes.add(p, 0.4, V3(0, 1, 0)); if (!x) return; x.held = true; this.mass = { x, dist: clamp(own ? 13 : A.dist, 9, 60), own, src: own ? null : s, t: 0 }; }
    P.act('command', true); S.audio?.at('grab', this.mass.x.p, 0.7); S.audio?.loop('hold', 1); S.note('command'); const m = this.mass; m.rope = S.rills.open({ kind: 'rope', emit: () => { const src = m.src ? m.src.p : P.tip; if (!this.mass || m.x.R >= this.big - 0.05) return null; return { p: src.clone(), v: V3((rand() - 0.5) * 2, m.src ? 4 : 0.5, (rand() - 0.5) * 2), r: m.src ? 0.5 : 0.14, r0: m.src ? 0.5 : 0.22, ph: this.phase = (this.phase || 0) + 0.42 }; }, move: (q, h) => this.home(q, h, m.x.p, 0.1) });
  }
  get big() { return clamp(0.9 + this.P.size * 0.021, 1.1, 7); }
  lead(A, dt) {
    const m = this.mass; if (!m) return; const S = this.s, x = m.x, T = S.terrain; if (!S.globes.list.includes(x)) { this.mass = null; this.free(m); return; } this.P.castT = S.time + 0.2; const R = this.big; if (x.R < R) { const want = Math.min(ball(R) - ball(x.R), dt * (6 + ball(R) * 0.8)), got = m.own ? this.spend(want) : want; x.R = Math.cbrt((ball(x.R) + got) / 4.18879); } else if (m.src && (m.src.t = (m.src.t || 0) + dt) > 0.4) { m.src = null; m.own = true; }
    if (m.src && (this.sT || 0) < S.time) { this.sT = S.time + 0.16; S.water.splash(m.src.p, 1.8, -0.35); } const goal = A.o.clone().addScaledVector(A.d, m.dist + S.player.dist * 0.5), y = Math.max(T.height(goal.x, goal.z), T.waterLevel(goal.x, goal.z)) + x.r * 1.05; if (goal.y < y) goal.y = y; const v = goal.sub(x.p).multiplyScalar(4.5).clampLength(0, 46); x.v.lerp(v, 1 - Math.exp(-dt * 7)); x.p.addScaledVector(x.v, dt); x.wob = Math.max(x.wob, 0.10 + x.v.length() * 0.006);
    // whatever it passes over is inside it now
    S.phys.near(x.p, x.r * 0.95, b => { b.burning = false; if (b.fixed) { if (x.v.length() > 12) b.impulse(x.v.clone().multiplyScalar(b.mass * 0.9)); } else if (!b.held) b.setVel(b.v.lerp(V3().subVectors(x.p, b.p).multiplyScalar(3).add(x.v), 0.3)); }); this.P.every(c => { if (c.p.distanceTo(x.p) > x.r * 1.05) return; c.fling?.(V3().subVectors(x.p, c.p).multiplyScalar(2.6).add(x.v).add(V3(0, 1.2, 0)), 'water'); S.note('goldfish'); }); if (rand() < dt * 8) S.fx.emit(PT.SPLASH, V3(x.p.x, x.p.y - x.r, x.p.z), x.v.clone().multiplyScalar(0.4), 0.9, 0.07);
  }
  free(m) { if (m.rope) m.rope.on = false; this.P.stop('command'); this.s.audio?.loop('hold', 0); }
  loose(A) { const m = this.mass; if (!m) return; this.mass = null; this.free(m); const S = this.s, x = m.x; x.held = false; x.age = 0.1; if (this.P.quiet) return; const d = V3().subVectors(A.kind ? A.p : A.o.clone().addScaledVector(A.d, 120), x.p), L = d.length(), v = 22 + this.P.force * 4; d.normalize(); if (L > x.r * 1.5) { d.y += clamp(9.81 * L / (2 * v * v), 0, 0.6); x.v.copy(d.normalize().multiplyScalar(v)); this.P.act('hurl'); S.audio?.at('hurl', x.p, 0.9); } }

  // --- lash: a tap ----------------------------------------------------------------------------------------
  lash(A) {
    const S = this.s, P = this.P, D = P.size, F = P.force, L = clamp(5.5 + D * 0.11, 6, 40), side = this.side = -(this.side || 1), near = V3().subVectors(A.p, P.tip).setY(0), yaw = Math.atan2(near.x, near.z), slope = clamp((A.p.y - P.tip.y) / Math.max(4, A.dist), -0.5, 1), T0 = 0.34; this.spend(6 + L); P.act('lash'); S.audio?.at('gust', P.tip, 0.5); S.audio?.at('splash', P.tip, 0.9); let t = 0, done = 0; const n = 30, pk = Array.from({ length: n }, () => ({ p: P.tip.clone(), o: P.tip.clone(), v: V3(), r: 0, age: 1 })), S0 = V3();
    S.rills.open({ pk, n: rand() * 99 | 0, shape: (x, dt) => {
      t += dt * Math.max(0, S.clock.rate); x.on = t < T0 + 0.22; const out = smooth(0, 0.12, t), fade = 1 - smooth(T0, T0 + 0.2, t); for (let i = 0; i < n; i++) { const u = i / (n - 1), lag = u * 0.11, a = yaw + side * (1.25 - 2.6 * smooth(0, T0 - 0.05, t - lag)), r = L * out * u, q = pk[i]; S0.copy(q.p); q.p.set(P.tip.x + Math.sin(a) * r, P.tip.y + r * slope + Math.sin(u * 3.1) * 0.6 - u * u * 0.9, P.tip.z + Math.cos(a) * r); const gy = S.terrain.height(q.p.x, q.p.z) + 0.25; if (q.p.y < gy) q.p.y = gy; q.v.subVectors(q.p, S0).multiplyScalar(1 / Math.max(dt, 0.008)); q.r = (0.06 + L * 0.021) * Math.sin(Math.PI * Math.min(1, u * 0.9 + 0.12)) * fade; if (i > 8 && rand() < 0.16 * fade) S.fx.emit(PT.SPLASH, q.p, q.v.clone().multiplyScalar(0.35), 0.8, 0.05 + L * 0.002); }
      if (!done && t > T0 * 0.5) { done = 1; const f = V3(Math.sin(yaw), slope, Math.cos(yaw)).normalize(), tg = V3(f.z, 0, -f.x).multiplyScalar(-side), c = P.tip.clone().addScaledVector(f, L * 0.55), k = f.clone().multiplyScalar(0.8).addScaledVector(tg, 0.55).normalize(); const front = p => V3().subVectors(p, P.tip).setY(0).normalize().dot(V3(f.x, 0, f.z).normalize()) > 0.2; S.phys.near(c, L * 0.62, b => { b.burning = false; if (front(b.p)) b.impulse(k.clone().multiplyScalar(b.mass * (5 + F * 2.1)).add(V3(0, b.mass * 2, 0))); }); P.every(q => { if (q.p.distanceTo(c) < L * 0.62 && front(q.p)) q.fling?.(k.clone().multiplyScalar(5 + F).add(V3(0, 3 + F * 0.3, 0)), 'water'); }); for (let i = 0; i < 5; i++) { const a = yaw + (i - 2) * 0.42, r = L * 0.72, p = V3(P.tip.x + Math.sin(a) * r, 0, P.tip.z + Math.cos(a) * r); p.y = S.terrain.height(p.x, p.z) + 1.4; P.rip({ p, r: L * 0.24, s: 40 + F * 17, k: 1, d: k }, 1); if (S.terrain.natural(p.x, p.z) < S.terrain.height(p.x, p.z)) S.flood.pour(p.x, p.z, L * 0.2, (6 + L) / 9, k.x * 4, k.z * 4); S.ground.soak(p.x, p.z, L * 0.3, 1); } S.magic.shake = Math.max(S.magic.shake, 0.16 + F * 0.02); }
      return x.on;
    } });
  }

  // --- the great wave ----------------------------------------------------------------------------------------
  surge(A) {
    const S = this.s, P = this.P, D = P.size, F = P.force, f = V3(A.p.x - S.player.p.x, 0, A.p.z - S.player.p.z); if (f.lengthSq() < 0.1) f.set(Math.sin(S.player.cy), 0, Math.cos(S.player.cy)); f.normalize(); const o = S.player.p.clone(), W = clamp(D * 0.7, 10, 190), reach = clamp(45 + D * 0.85, 55, 300), river = S.terrain.depth(o.x + f.x * 8, o.z + f.z * 8) > 0.3; let H = 1.5 + F * 0.72; const cost = W * H * 5, got = river ? cost : this.spend(cost); if (got < 30) { S.audio?.at('fizzle', P.tip, 0.7); return; } H *= Math.max(0.35, Math.sqrt(got / cost)); P.act('surge'); S.audio?.at('whoosh', o, 1); S.note(H > 7 && W > 100 ? 'deluge' : 'greatwave');
    let s = 1, t = -0.42, fx = 0; const sp = 12 + F * 0.75, tg = V3(f.z, 0, -f.x), c = V3(), hit = new Map(); S.tasks.push(h => {
      if (S.clock.rate < 0) return false; h *= Math.min(1, Math.max(0, S.clock.rate)); t += h; if (t < 0) return true; if (!fx) S.audio?.loop('pour', 1); const ts = S.fields.list.length ? S.fields.timeAt(c.copy(o).addScaledVector(f, s).setY(S.terrain.height(o.x + f.x * s, o.z + f.z * s) + 1)) : 1; h *= ts; s += sp * h; const k = smooth(0, 10, s) * (1 - smooth(reach * 0.68, reach, s)), y = H * k; c.copy(o).addScaledVector(f, s); if (Math.abs(c.x) > 372 || Math.abs(c.z) > 372) s = reach; if (h > 0) S.flood.wall(c.x, c.z, f, W, y, sp, h); fx -= h; S.magic.shake = Math.max(S.magic.shake, 0.55 * k * smooth(90, 0, c.distanceTo(S.player.p)));
      if (fx <= 0 && y > 0.4) {
        fx = 0.07; const n = clamp(W / 9, 3, S.mobile ? 10 : 18) | 0; for (let i = 0; i < n; i++) { const u = (rand() - 0.5) * W, x = c.x + tg.x * u, z = c.z + tg.z * u, g = S.terrain.height(x, z), e = y * smooth(1, 0.7, Math.abs(u) / (W / 2)); if (e < 0.4) continue; const p = V3(x, g + e, z); S.fx.burst(PT.SPLASH, p, 3, { r: 0.8, speed: 3, up: 1.5 + e * 0.6, life: 1.1, size: 0.08 + e * 0.012 }); if (rand() < 0.4) S.fx.emit(PT.SMOKE, p, V3(f.x * sp * 0.6, 2, f.z * sp * 0.6), 2.2, 0.8 + e * 0.35, 2.7); if (rand() < 0.7) this.flotsam(x, z, g, e, f, sp); S.ground.soak(x, z, 5, 1); if (e > 1.6) { let m = 6; S.veg.near(x, z, 6, q => { if (q.type === 'tree' && q.alive && !q.soft && !q.felled && m > 0) m -= 1 + defoliate(S, q, 0.05 * Math.min(1.6, e / Math.max(4, q.H * 0.5)), null, m, 0.5); }); } P.rip({ p: V3(x, g + e * 0.4, z), r: 6, s: 34 + e * 24, k: 1, d: f }, 0.22); if (e > 2.2) S.veg.near(x, z, 3.5, q => { if (q.soft && q.alive && rand() < 0.3) S.ruin_.mow(q); }); }
        { const u = (rand() - 0.5) * W; S.weave.douse(V3(c.x + tg.x * u, 0, c.z + tg.z * u), 9, 1.4); }
        for (const b of S.phys.list) { if (!b.enabled || b.held) continue; const dx = b.p.x - c.x, dz = b.p.z - c.z, a = dx * f.x + dz * f.z, u = dx * tg.x + dz * tg.z; if (a > 3.5 || a < -6 || Math.abs(u) > W / 2 || b.p.y > S.terrain.height(b.p.x, b.p.z) + y + 0.8) continue; b.burning = false; if (b.fixed) b.impulse(V3(f.x, 0.15, f.z).multiplyScalar(b.mass * y * sp * 0.32)); if (!b.fixed) b.setVel(b.v.lerp(V3(f.x * sp * 0.95, 1.2 + y * 0.25, f.z * sp * 0.95), 0.55)); }
        P.every(q => { const dx = q.p.x - c.x, dz = q.p.z - c.z, a = dx * f.x + dz * f.z; if (a > 2.5 || a < -5 || Math.abs(dx * tg.x + dz * tg.z) > W / 2 || (hit.get(q) || 0) > S.time || q.p.y > S.terrain.height(q.p.x, q.p.z) + y + 1) return; hit.set(q, S.time + 0.7); q.fling?.(V3(f.x * sp * 0.75, 2 + y * 0.6, f.z * sp * 0.75), 'water'); S.note('swept'); });
      }
      if (s < reach) return true; S.audio?.loop('pour', this.jet ? 1 : 0); return false;
    });
  }
  /** What a wave carries on its face: the forest floor, sand, ice, torn branches. */
  flotsam(x, z, g, e, f, sp) {
    const S = this.s, b = S.terrain.biome(x, z), m = 1 + (rand() * 3 | 0); for (let i = 0; i < m; i++) { const p = V3(x + (rand() - 0.5) * 5, g + e * (0.2 + rand() * 0.8), z + (rand() - 0.5) * 5), v = V3(f.x * sp * (0.7 + rand() * 0.4), 0.5 + rand() * 2.5, f.z * sp * (0.7 + rand() * 0.4)); if (b[3] > 0.5) S.fx.emit(PT.SNOW, p, v, 3, 0.08 + rand() * 0.1); else if (b[1] > 0.5) S.fx.emit(rand() < 0.5 ? PT.DUST : PT.CHIP, p, v, 1.8, rand() < 0.5 ? 0.7 : 0.09, 0.85); else S.fx.emit(rand() < 0.8 ? PT.LEAF : PT.CHIP, p, v, 6, 0.13 + rand() * 0.10, b[2] > 0.5 ? rand() * 0.2 : 0.2 + rand() * 0.7); }
  }
  /** Thrown at the sky it comes down again, all at once. */
  cloudburst(A) { const S = this.s, P = this.P, D = P.size, p = V3(S.player.p.x + A.d.x * 26, 0, S.player.p.z + A.d.z * 26), n = 14 + D * 0.08 | 0; if (this.spend(200) < 40) { S.audio?.at('fizzle', P.tip, 0.7); return; } P.act('surge'); S.sky.charge(p.x, p.z, 140 + D * 0.4, 0.5); S.note('cloudburst'); let k = 0; for (let i = 0; i < 16; i++) S.fx.emit(PT.SPLASH, P.tip.clone(), V3((rand() - 0.5) * 5, 26 + rand() * 9, (rand() - 0.5) * 5), 1.6, 0.09); S.tasks.push(h => { if (S.clock.rate < 0) return false; k += h * 14; while (k > 1) { k--; const a = rand() * TAU, r = Math.sqrt(rand()) * D * 0.4, x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r; S.globes.add(V3(x, S.terrain.height(x, z) + 34 + rand() * 12, z), 0.5 + rand() * (0.5 + P.force * 0.12), V3(0, -9, 0), { soft: true }); if (--this.left < 0) return false; } return true; }); this.left = n; }
}
