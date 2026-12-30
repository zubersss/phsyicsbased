// The water dragon. It rises from the nearest water, or out of the gourd where there is none, and goes where it
// is led: round the wearer, in rings, up into the air. It drinks from every river, flood, snowfield and cloud it
// comes near, and that water is gone from there; what it drinks makes it longer and thicker, up to the size it is
// told to be. Let go, and it strikes, and then it is gone. All of its water comes from somewhere and goes somewhere.
import { V3, clamp, damp, smooth, rand, TAU } from '../core/util.js';
import { PT } from '../render/particles.js';
import { Coils, Head, NODES } from '../render/coils.js';

const RING = 1400, K = 0.027, vol = L => 0.00115 * L * L * L, len = v => Math.cbrt(Math.max(v, 0.01) / 0.00115), _t = V3(), _f = V3();
export class Serpent {
  constructor(tide) {
    this.W = tide; this.P = tide.P; this.s = tide.s; const S = this.s; this.coils = S.coils ||= new Coils(S); this.head = new Head(S); this.on = false; this.p = V3(); this.v = V3(); this.f = V3(0, 0, 1); this.up = V3(0, 1, 0); this.path = new Float32Array(RING * 3); this.i = 0; this.n = 0; this.ox = 0.18; this.oy = 0.24; this.spots = []; this.hit = new Map(); this.vol = 0; this.L = 0; this.w = 0; this.lead = null;
    this.beard = [0, 1].map(() => Array.from({ length: 14 }, () => ({ p: V3(), v: V3() })));
  }
  get R() { return clamp(this.L * K, 0.16, 6); }
  /** How long it is told to be, in metres. */
  get want() { return this.P.wyrm; }
  get full() { return clamp(this.L / this.want); }

  // --- where there is water ----------------------------------------------------------------------------------
  /** Water within reach of a place, best first: what lies open, then snow. */
  seek(x, z, r, n = 18) {
    const S = this.s, T = S.terrain; let best = null; for (let i = 0; i < n; i++) {
      const a = rand() * TAU, d = r * Math.sqrt(rand()), X = x + Math.cos(a) * d, Z = z + Math.sin(a) * d, h = T.height(X, Z), nl = T.natural(X, Z), fl = nl > h + 0.08 ? -99 : S.flood.level(X, Z); let k = 0, kind = '', y = h; if (nl > h + 0.08 && !T.isIce(X, Z)) { k = 2 + Math.min(3, nl - h); kind = 'river'; y = nl; } else if (fl > h + 0.05) { k = 1.5 + Math.min(1, fl - h); kind = 'flood'; y = fl; } else if (S.ground.snow[S.ground.i(X, Z)] > 0.2 || T.biome(X, Z)[3] > 0.6) { k = 0.3; kind = 'snow'; } if (!k) continue; k -= d / r; if (!best || k > best.k) best = { k, kind, p: V3(X, y, Z) };
    } return best;
  }
  /** It comes out of the water nearest to him, or out of the gourd. */
  call() {
    const S = this.s, P = this.P, h = S.player.p, d = S.player.dir, src = this.seek(h.x + d.x * 14, h.z + d.z * 14, 16, 26) || this.seek(h.x, h.z, 60, 60), wet = src && src.kind !== 'snow'; this.on = true; this.mode = 'led'; this.t = this.idle = 0; this.spots.length = 0; this.hit.clear(); this.jaw = 0; this.lit = 0;
    this.p.copy(wet ? src.p : P.tip); this.v.set((rand() - 0.5) * 3, wet ? 17 : 5, (rand() - 0.5) * 3); if (!wet) this.v.addScaledVector(d, 9); this.vol = vol(wet ? Math.min(this.want, 15) : Math.min(this.want, 9 + 8 * smooth(0, 40, this.W.v))); if (!wet) this.W.v = Math.max(0, this.W.v - this.vol); else if (src.kind === 'river') S.ebb.drink(src.p.x, src.p.z, this.vol); else S.flood.take(src.p.x, src.p.z, 6, this.vol);
    this.L = len(this.vol); this.out = 0.5; this.f.copy(this.v).normalize(); this.i = 0; this.n = 0; for (let k = 60; k >= 0; k--) this.push(this.p.x, this.p.y - k * 0.5, this.p.z); this.body ||= this.coils.open(1); this.wh ||= [this.coils.open(2), this.coils.open(2)]; for (const q of [this.body, ...this.wh]) if (q) q.on = true; for (const b of this.beard) for (const n of b) { n.p.copy(this.p); n.v.set(0, 0, 0); }
    if (wet) { S.water.splash(src.p, 5, 0.9); S.fx.burst(PT.SPLASH, src.p, 40, { r: 1.2, speed: 4, up: 9, life: 1.4, size: 0.12 }); S.magic.disc(0, src.p.clone().add(V3(0, 0.1, 0)), V3(0, 1, 0), 9, { life: 0.8, col: V3(0.5, 0.9, 1) }); } S.audio?.at('wyrm', this.p, 0.9); S.audio?.at('splash', this.p, 0.9); S.audio?.loop('pour', 1); S.note('dragon'); P.act('command', true);
  }
  push(x, y, z) { this.i = (this.i + 1) % RING; const o = this.i * 3; this.path[o] = x; this.path[o + 1] = y; this.path[o + 2] = z; if (this.n < RING) this.n++; }

  // --- the hand that leads it ------------------------------------------------------------------------------------
  /** A thumb pushed off the button leads it; past the edge of the view the view goes along, so round and round is one push. */
  hold(A, dt) {
    const S = this.s, I = S.player.in, q = this.lead; this.idle = 0; if (this.mode !== 'led') { this.mode = 'led'; this.P.act('command', true); S.audio?.at('wyrm', this.p, 0.4); } if (q) { this.ox += q.x * Math.abs(q.x) * 2.3 * dt; this.oy -= q.y * Math.abs(q.y) * 1.7 * dt; const e = 0.46; if (this.ox > e) { I.look.x += this.ox - e; this.ox = e; } if (this.ox < -e) { I.look.x += this.ox + e; this.ox = -e; } if (this.oy > 0.42) { I.look.y -= this.oy - 0.42; this.oy = 0.42; } if (this.oy < -0.3) { I.look.y -= this.oy + 0.3; this.oy = -0.3; } } else if (!S.ui.touch) { this.ox = damp(this.ox, 0, 2, dt); this.oy = damp(this.oy, 0.10, 2, dt); }
    this.P.castT = S.time + 0.2;
  }
  /** Where it is wanted: a direction from his eyes and a distance. */
  goal(out) {
    const S = this.s, pl = S.player, D = this.P.force + this.R * 3, az = pl.cy - this.ox, el = clamp(pl.cp + this.oy, -0.6, 1.5), c = Math.cos(el); out.set(pl.p.x + Math.sin(az) * c * D, pl.p.y + 1.6 + Math.sin(el) * D, pl.p.z + Math.cos(az) * c * D); const R = this.R; const r = 1.2 + this.L * 0.085; this.w += this.dtw * (7 + this.L * 0.10) / r; const a = Math.cos(this.w) * r * 1.5, b = Math.sin(this.w * 2) * r * 0.62, fx = Math.sin(pl.cy), fz = Math.cos(pl.cy); out.x += -fz * a + fx * b; out.z += fx * a + fz * b; out.y += Math.sin(this.w * 2 + 1.1) * r * 0.42; return out;
  }
  /** Let go without a strike, it waits a moment beside him. */
  rest(out) { const p = this.s.player.p, r = 5 + this.L * 0.13; this.w += this.dtw * (7 + this.L * 0.05) / r; return out.set(p.x + Math.cos(this.w) * r, p.y + 3.4 + this.R * 1.6 + Math.sin(this.w * 1.7) * (0.8 + this.R), p.z + Math.sin(this.w) * r); }
  /** Let go: at whatever is under the crosshair. */
  strike(A) {
    const S = this.s; if (!this.on) return; const far = A.kind ? A.p.clone() : A.o.clone().addScaledVector(A.d, 110); this.mode = 'strike'; this.t = 0; this.to = far; this.prey = A.who || (A.body && !A.body.fixed ? A.body : null); this.from = this.p.clone(); this.d0 = this.p.distanceTo(far); this.hit.clear(); this.P.act('surge'); S.audio?.at('wyrm', this.p, 1); S.audio?.at('whoosh', this.p, 1); S.magic.shake = Math.max(S.magic.shake, 0.2 + this.R * 0.1); S.note('strike');
  }
  /** It goes back to where water goes. */
  leave() { if (!this.on || this.mode === 'leave') return; const S = this.s, T = S.terrain, w = this.seek(this.p.x, this.p.z, 12, 20); this.mode = 'leave'; this.t = 0; this.to = w && w.kind !== 'snow' ? w.p.clone() : V3(this.p.x + this.f.x * 6, 0, this.p.z + this.f.z * 6); if (!w || w.kind === 'snow') this.to.y = T.height(this.to.x, this.to.z); this.sea = w?.kind === 'river'; }
  /** What is left of its water falls where it is, and it is gone. */
  spend() {
    if (!this.on) return; const S = this.s, p = this.p, n = this.vol; if (S.terrain.natural(p.x, p.z) > S.terrain.height(p.x, p.z) + 0.1) S.ebb.fill(p.x, p.z, n); else S.flood.pour(p.x, p.z, 2 + this.R * 2, n * 0.8);
    for (let i = 0; i <= 8; i++) S.fx.burst(PT.SPLASH, this.along(this.L * i / 8, _t).clone(), 7, { r: 0.4 + this.R, speed: 2.5, up: 1.5, life: 1.1, size: 0.09 }); S.audio?.at('splash', p, 0.7); this.W.v = Math.min(this.W.cap, this.W.v + 12); this.vol = 0; this.sunk = false; this.end();
  }
  end() { if (!this.on) return; this.on = false; for (const q of [this.body, ...(this.wh || [])]) if (q) q.on = false; for (const s of this.spots) if (s.rope) s.rope.on = false; this.spots.length = 0; this.head.show(false); this.s.audio?.loop('pour', 0); this.P.stop('command'); }

  // --- every frame ----------------------------------------------------------------------------------------------
  tick(dt) {
    if (!this.on) return; const S = this.s, T = S.terrain; if (S.clock.rate < 0) { this.end(); return; } const held = this.P.on.a && this.P.i === 5, ts = S.fields.list.length ? S.fields.timeAt(this.p) : 1; dt *= ts * clamp(S.clock.rate, 0, 2); if (dt <= 0) { this.draw(0); return; } this.dtw = dt; this.t += dt; const R = this.R, p = this.p, v = this.v; if (!held && this.mode === 'led') this.mode = 'free'; if (this.mode === 'free' && (this.idle += dt) > 1.2) this.leave(); if (this.mode === 'leave' && this.t > 1.9) { this.spend(); return; }
    // where to, and how fast it can turn
    let top = 17 + this.L * 0.26, turn = 3.4, g = _t; if (this.mode === 'led') this.goal(g); else if (this.mode === 'free') { this.rest(g); turn = 2.6; } else if (this.mode === 'strike') { if (this.prey && !this.prey.gone) this.to.copy(this.prey.p); g.copy(this.to); top = 40 + this.L * 0.34; turn = 4 + this.t * 9; } else if (this.mode === 'pass') { g.copy(p).addScaledVector(this.pd, 20); g.y = Math.max(T.height(g.x, g.z), T.waterLevel(g.x, g.z)) + R * (this.t < this.pt ? 0.5 : 9); top = 26 + this.L * 0.18; if (this.t > this.pt + 0.35) this.leave(); } else { g.copy(this.to); if (this.sunk || p.distanceTo(g) < R * 2 + 1) { this.sunk = true; g.set(p.x, p.y - 30, p.z); turn = 12; } top = 20 + this.L * 0.2; }
    const to = _f.subVectors(g, p), D = to.length(), sp = this.mode === 'strike' ? top : Math.min(top, 4 + D * 2.6); to.multiplyScalar(sp / (D || 1)); v.lerp(to, 1 - Math.exp(-dt * turn)); if (this.mode === 'led' || this.mode === 'free') { const gy = Math.max(T.height(p.x + v.x * 0.25, p.z + v.z * 0.25), T.height(p.x, p.z), T.waterLevel(p.x, p.z)) + R * 1.25; if (p.y < gy) v.y += (gy - p.y) * dt * 60; if (p.y < gy - R) v.y = Math.max(v.y, 6); }
    const l0 = p.x, l1 = p.y, l2 = p.z; p.addScaledVector(v, dt); const go = Math.hypot(p.x - l0, p.y - l1, p.z - l2), gap = clamp(this.L / 120, 0.1, 0.7); this.out = Math.min(this.L, this.out + go); { const o = this.i * 3; let d = Math.hypot(p.x - this.path[o], p.y - this.path[o + 1], p.z - this.path[o + 2]); if (d > gap) this.push(p.x, p.y, p.z);}
    this.f.lerp(_f.copy(v).normalize(), 1 - Math.exp(-dt * 9)).normalize(); this.speed = v.length();
    if (this.mode === 'strike') { const L = p.distanceTo(this.to), gy = Math.max(T.height(p.x, p.z), T.waterLevel(p.x, p.z)); if (L < R * 1.4 + 1 || p.y < gy + R * 0.3 || this.t > 4 || this.t > 0.2 && _f.subVectors(this.to, p).dot(v) < 0) this.crash(); }
    if (this.mode === 'leave' && this.sunk) { const back = Math.min(this.vol, this.vol * dt * 2.4 + dt * 5); this.vol -= back; if (this.sea) S.ebb.fill(this.to.x, this.to.z, back); else S.flood.pour(this.to.x, this.to.z, 1.5 + R * 2, back * 0.8, (rand() - 0.5) * 4, (rand() - 0.5) * 4); if ((this.sT || 0) < S.time) { this.sT = S.time + 0.12; S.water.splash(this.to, 1.5 + R, -0.5); S.fx.burst(PT.SPLASH, this.to, 6, { r: R, speed: 3, up: 4, life: 0.9, size: 0.09 }); } if (this.vol < 0.3 || p.y < this.to.y - this.L - 4) { this.W.v = Math.min(this.W.cap, this.W.v + 12); this.sunk = false; this.end(); return; } }
    this.drink(dt); this.touch(dt); this.draw(dt); this.jaw = damp(this.jaw, this.mode === 'strike' ? 0.62 : this.t < 1.1 && this.mode === 'led' ? 0.45 : 0.10 + 0.05 * Math.sin(S.time * 1.7), 7, dt); this.lit = damp(this.lit, this.mode === 'strike' ? 1 : held ? 0.5 : 0.15, 5, dt);
    if (this.R > 0.5) S.R.light(p, 7 + R * 7, 0.10, 0.42, 0.50, 0.3); if (this.mode !== 'leave') this.sunk = false;
  }
  /** A place on its body, s metres behind the head. */
  along(s, out) { const n = this.body.P, u = clamp(s / this.L) * (NODES - 1), i = u | 0, a = n[i], b = n[Math.min(NODES - 1, i + 1)], f = u - i; return out.set(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f, a.z + (b.z - a.z) * f); }

  // --- drinking ---------------------------------------------------------------------------------------------------
  drink(dt) {
    const S = this.s, L = this.want, top = vol(L); if (this.mode === 'leave') return; const thirsty = this.vol < top * 0.985;
    if (this.vol > top * 1.03) { const d = (this.vol - top) * (1 - Math.exp(-dt * 0.9)) + dt * 0.2; this.vol -= d; const q = this.along(rand() * this.L, _t), x = q.x, y = q.y, z = q.z; if (S.terrain.natural(x, z) > S.terrain.height(x, z)) S.ebb.fill(x, z, d); else S.flood.pour(x, z, 2 + this.R, d); for (let i = 0; i < 4; i++) { this.along(rand() * this.L, _t); S.fx.emit(PT.SPLASH, _t, V3((rand() - 0.5) * 2, -2, (rand() - 0.5) * 2), 1.5, 0.08 + this.R * 0.05); } }
    if (thirsty && this.spots.length < 3 && (this.sk = (this.sk || 0) - dt) < 0) {
      this.sk = 0.12; const s = rand() * Math.min(this.out, this.L), q = this.along(s, V3()), w = this.seek(q.x, q.z, 9 + this.L * 0.3, 12); if (w && Math.abs(w.p.y - q.y) < 45 + this.L * 0.4 && !this.spots.some(o => o.p.distanceTo(w.p) < 4 + this.R * 2)) { const o = { ...w, s, age: 0, dry: 0, ph: rand() * 9 }; const to = V3(); o.rope = S.rills.open({ kind: 'draw', every: 1 / 30, emit: () => this.on && !o.gone ? { p: o.p.clone(), v: V3((rand() - 0.5) * 3, 5, (rand() - 0.5) * 3), r: o.r, r0: o.r, ph: o.ph += 0.42 } : null, move: (k, h) => this.on ? this.W.home(k, h, this.along(o.s, to), 0.12 + o.r * 0.3) : true }); if (o.rope) this.spots.push(o); }
      if (!w && S.sky.storm + S.sky.rain > 0.25 && q.y > S.terrain.height(q.x, q.z) + 12) { this.vol += top * 0.02; S.sky.clear(q.x, q.z, 60, 0.05); S.note('cloudjuice'); }
    }
    const per = Math.max(5, top / 7) * dt / Math.max(1, this.spots.length); for (const o of this.spots) {
      o.age += dt; o.r = clamp(0.12 + Math.cbrt(per / dt) * 0.075, 0.14, 1.1); let got = 0; if (o.kind === 'river') got = S.ebb.drink(o.p.x, o.p.z, per); else if (o.kind === 'flood') got = S.flood.take(o.p.x, o.p.z, 3 + this.R * 2, per * 1.3); else { got = per * 0.12; let left = 0; S.ground.disc(o.p.x, o.p.z, 3 + this.R, (i, f) => { S.ground.snow[i] = Math.max(0, S.ground.snow[i] - dt * f * 0.9); left += S.ground.snow[i]; }); if (left < 0.4) got = 0; if (rand() < 0.4) S.fx.burst(PT.SNOW, o.p, 3, { r: 1.5, speed: 1.2, up: 2, life: 1.2, size: 0.05 }); }
      if (got > 0) { this.vol += got; o.dry = 0; if (this.L > 24) S.note('gulp'); } else o.dry += dt; if (o.kind !== 'snow' && (o.sT || 0) < S.time) { o.sT = S.time + 0.15; const T = S.terrain, y = T.waterLevel(o.p.x, o.p.z); if (y > -50) o.p.y = y; if (T.depth(o.p.x, o.p.z) < 0.05) o.dry += 0.2; S.water.splash(o.p, 1 + o.r * 2.2, -0.25 - o.r * 0.1); S.fx.burst(PT.SPLASH, o.p, 3, { r: 0.4 + o.r, speed: 1.8, up: 3, life: 0.7, size: 0.05 + o.r * 0.03 }); }
      if (!thirsty || o.dry > 0.5 || o.age > 7 || this.along(o.s, _t).distanceTo(o.p) > 60 + this.L * 0.6) { o.gone = true; if (o.rope) o.rope.on = false; }
    } if (this.spots.some(o => o.gone)) this.spots = this.spots.filter(o => !o.gone); this.L = damp(this.L, len(this.vol), 2.4, dt); if (this.L > 110) S.note('leviathan');
  }

  // --- what it touches ------------------------------------------------------------------------------------------------
  /** Anything in its way is inside running water: carried along, soaked, put out. */
  touch(dt) {
    const S = this.s, R = this.R, q = _t, n = Math.min(10, 2 + this.L / (R * 5) | 0), fast = this.speed || 0; this.sw = ((this.sw || 0) + 0.382) % 1; for (let i = 0; i < n; i++) {
      const s = (i + this.sw) / n * Math.min(this.out, this.L); this.along(s, q); const a = this.along(Math.max(0, s - 1.5), V3()), w = a.sub(q).normalize().multiplyScalar(Math.min(26, 5 + fast * 0.8)), g = S.terrain.height(q.x, q.z), low = q.y - g < R * 2.4; if (low && rand() < 0.5) { S.ground.soak(q.x, q.z, R + 1.5, 0.6); if (rand() < dt * 9) S.flood.pour(q.x, q.z, 1.5 + R, 0.05 + R * R * 0.1, w.x * 0.3, w.z * 0.3); }
      if (rand() < 0.35) S.weave.douse(q, R + 2, 0.7); S.phys.near(q, R * 1.15 + 0.7, b => { b.burning = false; if (b.fixed || b.held) { if (b.fixed && this.mode === 'strike' || fast > 20) b.impulse(w.clone().multiplyScalar(b.mass * 0.5 * dt * 60 * 0.1)); return; } b.setVel(b.v.lerp(w.clone().add(V3(0, 1.2, 0)), Math.min(1, dt * 7))); });
      this.P.every(c => { if (Math.abs(c.p.x - q.x) > R + 1.2 || Math.abs(c.p.z - q.z) > R + 1.2 || Math.abs(c.p.y + 0.8 - q.y) > R + 1 || (this.hit.get(c) || 0) > S.time) return; this.hit.set(c, S.time + 0.5); c.fling?.(w.clone().multiplyScalar(0.55).add(V3(0, 2.4, 0)), 'water'); S.note('swept'); }); if (fast > 24 && low) this.P.rip({ p: q.clone(), r: R * 1.4 + 1, s: 24 + this.L * 0.7, k: 1, d: w.clone().normalize() }, dt * 3);
    }
    for (let i = 0; i < 2 + R * 2; i++) { const s = rand() * Math.min(this.out, this.L); this.along(s, q); if (rand() < dt * 34) S.fx.emit(rand() < 0.8 ? PT.SPLASH : PT.SMOKE, V3(q.x + (rand() - 0.5) * R * 1.6, q.y + (rand() - 0.6) * R, q.z + (rand() - 0.5) * R * 1.6), V3((rand() - 0.5) * 2, 0.5 + rand() * 2, (rand() - 0.5) * 2), 1.3, 0.05 + R * 0.05, 2.7); }
  }
  /** The head lands with the whole river behind it. Then what is left of it runs on along the ground and sinks away. */
  crash() {
    const S = this.s, T = S.terrain, p = this.p.clone(), R = this.R, L = this.L, d = this.v.clone().normalize(), g = T.height(p.x, p.z), nat = T.natural(p.x, p.z) > g + 0.1, F = clamp(2 + L / 13, 2.5, 14), r = 3 + R * 4, spill = this.vol * 0.3; this.vol -= spill; this.L = len(this.vol);
    S.audio?.at('burst', p, 1); S.audio?.at('splash', p, 1); S.audio?.at('thud', p, 1); S.magic.shock(p, r * 2.4, V3(0.5, 0.92, 1), 0.7); S.magic.shake = Math.max(S.magic.shake, Math.min(1.6, 0.5 + R * 0.45)); if (nat) { S.ebb.fill(p.x, p.z, spill); S.water.splash(p, 6 + R * 3, 1.4); } else { S.flood.pour(p.x, p.z, r, spill, d.x * 9, d.z * 9); S.ground.soak(p.x, p.z, r * 1.6, 1); if (L > 30 && p.y < g + R * 2.5) S.earth.bite(p.x, p.z, 1.6 + R * 1.5, 0.25 + R * 0.45); }
    const n = S.mobile ? 60 : 130; S.fx.burst(PT.SPLASH, p, n, { r: R * 1.2, speed: 5 + F * 1.2, up: 5 + F, life: 1.8, size: 0.09 + R * 0.05 }); for (let i = 0; i < 9 + R * 5; i++) { const a = rand() * TAU, s = 2 + rand() * F; S.fx.emit(PT.SMOKE, p, V3(Math.cos(a) * s, 1 + rand() * 4, Math.sin(a) * s), 2.4, 1 + R * 1.2, 2.7); } S.globes.burst(p, Math.min(12, 3 + R * 4 | 0), 0.12 + R * 0.16, 6 + F * 0.7);
    S.destroy.fracture.batter(p, r * 1.4, 12 + F * 3, d); this.P.rip({ p, r: r * 1.15, s: 70 + L * 2.4, k: 1, d }, 1); const k = d.clone().multiplyScalar(6 + F * 1.6).add(V3(0, 3 + F * 0.5, 0)); S.phys.near(p, r, (b, q) => { b.burning = false; const u = 1 - q / r * 0.6; b.impulse(k.clone().multiplyScalar(b.mass * u * (b.fixed ? 1.6 : 1))); }); this.P.every(c => { if (c.p.distanceTo(p) < r) c.fling?.(k.clone().multiplyScalar(0.7), 'water'); }); S.weave.douse(p, r * 1.5, 1.5); S.veg.near(p.x, p.z, r, t => { if (t.soft && t.alive && rand() < 0.5) S.ruin_.mow(t); });
    if (this.vol < 1.2) { this.end(); S.flood.pour(p.x, p.z, 2, this.vol); return; } this.mode = 'pass'; this.t = 0; this.pt = clamp(0.25 + L * 0.007, 0.3, 1.1); this.pd = d.setY(0).lengthSq() > 0.02 ? d.normalize() : V3(this.f.x, 0, this.f.z).normalize(); this.prey = null;
  }

  // --- the picture --------------------------------------------------------------------------------------------------------
  draw(dt) {
    const S = this.s, P = this.body.P, R = this.R, L = this.L, step = L / (NODES - 1), A = this.path; this.body.R = R; let o = this.i, back = 0, x = this.p.x, y = this.p.y, z = this.p.z, s = 0; const t = this.time = (this.time || 0) + dt, sp = this.speed || 0;
    for (let i = 0; i < NODES; i++) {
      const goalS = i * step; while (s < goalS && back < this.n - 1) { const j = o * 3, dx = A[j] - x, dy = A[j + 1] - y, dz = A[j + 2] - z, d = Math.hypot(dx, dy, dz), need = goalS - s; if (d > need) { const f = need / d; x += dx * f; y += dy * f; z += dz * f; s = goalS; break; } x = A[j]; y = A[j + 1]; z = A[j + 2]; s += d; o = (o - 1 + RING) % RING; back++; } if (s < goalS) { y -= goalS - s; s = goalS; }
      const n = P[i], u = i / (NODES - 1); n.x = x; n.y = y; n.z = z; n.s = goalS; n.r = R * (0.72 + 0.28 * smooth(0, 0.10, u)) * (1 - smooth(0.30, 1, u) * 0.93) * (goalS > this.out + step ? 0 : 1) * (1 + 0.05 * Math.sin(goalS / R * 0.9 - t * 5)); n.fo = 0.16 + clamp(sp * 0.010, 0, 0.35) + smooth(0.75, 1, u) * 0.4; n.lit = this.lit * (0.5 + 0.5 * Math.sin(goalS / R * 0.45 - t * 7)); n.fin = (0.75 + 0.85 * smooth(0.16, 0.02, u) + 0.6 * smooth(0.86, 0.97, u)) * (1 - 0.5 * smooth(0.6, 0.86, u));
    }
    // it swims: a wave runs down the whole of it, and never where the head is
    this.coils.frame(this.body); for (let i = 0; i < NODES; i++) { const n = P[i], q = P[Math.min(NODES - 1, i + 1)], b = P[Math.max(0, i - 1)]; let tx = q.x - b.x, ty = q.y - b.y, tz = q.z - b.z; const l = Math.hypot(tx, ty, tz) || 1; tx /= l; ty /= l; tz /= l; const sx = n.uy * tz - n.uz * ty, sy = n.uz * tx - n.ux * tz, sz = n.ux * ty - n.uy * tx, e = smooth(R * 1.5, R * 10, n.s) * R, a = Math.sin(n.s / R * 0.62 - t * (2.4 + sp * 0.05)) * e * 0.95, c = Math.sin(n.s / R * 0.41 - t * 1.9 + 1) * e * 0.55; n.dx = sx * a + n.ux * c; n.dy = sy * a + n.uy * c; n.dz = sz * a + n.uz * c; } for (const n of P) { n.x += n.dx; n.y += n.dy; n.z += n.dz; }
    const h = this.head, f = _f.set(P[0].x - P[3].x, P[0].y - P[3].y, P[0].z - P[3].z).normalize().lerp(this.f, 0.6).normalize(); this.up.lerp(_t.set(P[2].ux, P[2].uy, P[2].uz), 1 - Math.exp(-dt * 8 - 0.02)); this.up.addScaledVector(f, -this.up.dot(f)).normalize(); h.show(true); h.u.uJaw.value = this.jaw; h.u.uLit.value = this.lit; const hs = R * 0.92; h.put(_t.copy(this.p).addScaledVector(f, -R * 0.15), f, this.up, hs);
    // the legs hang from the body a little way back, and paddle
    h.lu.uScale.value = R * 0.45; h.legs.forEach((l, k) => { const sd = k & 1 ? 1 : -1, hind = k > 1, s = L * (hind ? 0.46 : 0.17), j = clamp(s / step, 2, NODES - 3) | 0, n = P[j], a = P[j - 1], b = P[j + 1], F = V3(a.x - b.x, a.y - b.y, a.z - b.z).normalize(), U = V3(n.ux, n.uy, n.uz), X = V3().crossVectors(U, F).normalize(); U.crossVectors(F, X); const z = n.r * (hind ? 1.0 : 1.12), sw = Math.sin(t * (2.2 + sp * 0.06) + k * 1.9) * 0.45 - clamp(sp * 0.02, 0, 0.6), c = Math.cos(sw), q = Math.sin(sw), D = V3().copy(F).multiplyScalar(c).addScaledVector(U, q), V = V3().copy(U).multiplyScalar(c).addScaledVector(F, -q); if (n.r < 0.02 || s > this.out) { l.mesh.visible = false; return; }
      l.m.makeBasis(X.clone().multiplyScalar(z * sd), V.multiplyScalar(z), D.multiplyScalar(z)); l.m.setPosition(n.x + X.x * sd * n.r * 0.62 - U.x * n.r * 0.35, n.y + X.y * sd * n.r * 0.62 - U.y * n.r * 0.35, n.z + X.z * sd * n.r * 0.62 - U.z * n.r * 0.35); });
    // two long whiskers trail from the lip
    if (dt > 0) this.wh.forEach((q, k) => { if (!q) return; const B = this.beard[k], sd = k ? 1 : -1, rt = V3().crossVectors(this.up, f), base = V3().copy(this.p).addScaledVector(f, hs * 2.95).addScaledVector(rt, sd * hs * 0.5).addScaledVector(this.up, hs * 0.05), seg = hs * 0.62; B[0].p.copy(base); for (let i = 1; i < B.length; i++) { const n = B[i], b = B[i - 1].p, w = Math.sin(t * 3.4 - i * 0.7 + k * 2) * hs * 1.6; n.v.multiplyScalar(Math.exp(-dt * 3)).addScaledVector(rt, (sd * 5 * hs * smooth(6, 1, i) + w) * dt * 3).addScaledVector(this.up, (Math.cos(t * 2.6 - i * 0.6) * hs * 1.8 + hs) * dt * 3); const px = n.p.x, py = n.p.y, pz = n.p.z; n.p.addScaledVector(n.v, dt); const e = V3().subVectors(n.p, b), l = e.length() || 1; n.p.copy(b).addScaledVector(e, seg / l); n.v.set((n.p.x - px) / dt, (n.p.y - py) / dt, (n.p.z - pz) / dt).clampLength(0, 30); }
      q.R = hs * 0.1; const m = B.length - 1; for (let i = 0; i < NODES; i++) { const u = i / (NODES - 1) * m, a = Math.min(m - 1, u | 0), g = u - a, A0 = B[a].p, A1 = B[a + 1].p, n = q.P[i]; n.x = A0.x + (A1.x - A0.x) * g; n.y = A0.y + (A1.y - A0.y) * g; n.z = A0.z + (A1.z - A0.z) * g; n.r = hs * 0.075 * (1 - u / m) + 0.004; n.s = u * seg; n.fo = 0.3; n.lit = this.lit * 0.6; n.fin = 0; } });
  }
}
