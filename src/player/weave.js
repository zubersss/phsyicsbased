// Where the powers meet: each other, and the land. A tool never knows what the others have left in the world;
// it asks here. A bolt that finds a tornado charges it, one that finds a globe of water is bottled in it, one
// that finds sand leaves glass. A blade parts the lake, or takes the top off a tornado. A black hole bursts
// into whatever it was fed. And in stopped time everything waits, blows and bolts included, until time goes on.
import * as THREE from 'three';
import { V3, clamp, lerp, smooth, damp, rand, TAU } from '../core/util.js';
import { F } from '../physics/fields.js';
import { PT } from '../render/particles.js';
import { DISC } from '../render/magic.js';
import { Tape } from '../physics/tape.js';

const UP = V3(0, 1, 0), GOLD = V3(1.5, 0.98, 0.34), BLUE = V3(0.6, 0.76, 1.6), _a = V3(), _b = V3(), _c = V3(), _d = V3();
const SPIKES = 96;
export class Weave {
  constructor(sim) {
    this.s = sim; this.steamT = 0; this.green = new Map(); this.moist = 0; this.bow = 0; this.offerT = 0; this.offered = null; this.glassy(sim.R); this.arch(sim.R);
    const M = sim.magic; (M.ribbons ||= []).push(seg => this.threads(seg));
  }
  get P() { return this.s.powers; }
  wait(t, fn) { this.s.tasks.push(h => { t -= h; if (t > 0) return true; fn(); return false; }); }
  ground(x, z) { const T = this.s.terrain; return Math.max(T.height(x, z), T.waterLevel(x, z)); }

  // === WHAT IS IN THE WAY ===========================================================================
  /** The first thing of a power's making that a ray meets: a tornado, a black hole, or a globe of water. */
  meet(o, d, max = 600) {
    const S = this.s; let best = null; const put = (kind, f, t, p) => { if (t > 0.5 && t < max && (!best || t < best.t)) best = { kind, f, t, p }; }, l = Math.hypot(d.x, d.z) || 1e-4;
    for (const f of S.fields.list) { if (f.dead || f.k < 0.2) continue; if (f.type === F.VORTEX && !f.updraft) { const x = f.p.x - o.x, z = f.p.z - o.z, t = (x * d.x + z * d.z) / (l * l), y = o.y + d.y * t, m = Math.hypot(o.x + d.x * t - f.p.x, o.z + d.z * t - f.p.z), h = (y - f.p.y) / Math.max(1, f.param); if (h > -0.03 && h < 1 && m < f.r * (0.45 + 0.8 * h) + 1.5) put('twister', f, t, V3(f.p.x, y, f.p.z)); } if (f.type === F.WELL && !f.sky) { _a.subVectors(f.p, o); const t = _a.dot(d), m = _a.addScaledVector(d, -t).length(); if (m < f.core * 2.6 + 1) put('hole', f, t, f.p.clone()); } }
    for (const g of S.globes.list) { if (g.r < 0.4) continue; _a.subVectors(g.p, o); const t = _a.dot(d), m = _a.addScaledVector(d, -t).length(); if (m < g.r + 0.35) put('globe', g, t - g.r * 0.6, g.p.clone()); } return best;
  }
  still(p) { return this.s.fields.list.some(f => f.type === F.TIME) && this.s.fields.timeAt(p) < 0.3; }
  /** What the tool in hand would do to what is there: a word, the button that does it, and the power it meets. */
  offer(A) {
    const S = this.s, i = this.P.i, m = this.meet(A.o, A.d, A.kind === 'ground' || A.kind === 'water' || A.kind === 'solid' ? A.dist + 4 : 600), T = S.terrain, wet = A.water;
    if (m) { const q = { twister: [0, ['Charge the tornado', 'a'], ['Stop it where it stands', 'a'], ['Cut it in two', 'a'], ['Feed it to a hole', 'b'], ['Drown it', 'a']], hole: [['Feed it a tornado', 'b'], ['Feed it lightning', 'a'], ['Stop it', 'a'], 0, 0, ['Feed it water', 'a']], globe: [['Blow it to spray', 'a'], ['Bottle a bolt', 'a'], ['Hold it still', 'a'], 0, ['Take hold of it', 'a'], ['Drink it', 'b']] }[m.kind][i]; if (q) return { t: q[0], k: q[1], w: { twister: 0, hole: 4, globe: 5 }[m.kind] }; }
    if (S.clock.rate > 0 && i !== 2 && this.still(A.p)) { const q = ['A wind that waits', 'A bolt that waits', 0, 0, 'A blow that waits', 0][i]; if (q) return { t: q, k: i === 4 ? 'd' : 'a', w: 2 }; }
    if (i === 1 && A.kind === 'ground' && !wet && T.biomeId(A.p.x, A.p.z) === 1) return { t: 'Sand turns to glass', k: 'a', w: 3 }; if (i === 3 && wet && A.dist < 160 && T.depth(A.p.x, A.p.z) > 0.6 && Math.abs(Math.sin(this.P.roll)) > 0.45) return { t: 'Part the water', k: 'a', w: 5 }; if (A.kind === 'ground' && !wet && (i === 5 || i === 0)) { const G = S.ground; if (G.get(G.fire, A.p.x, A.p.z) > 0.25) return i ? { t: 'Steam, and it carries', k: 'a', w: 0 } : { t: 'Fan the flames', k: 'a', w: 1 }; if (i === 5 && G.get(G.burn, A.p.x, A.p.z) > 0.4) return { t: 'Let it grow again', k: 'a', w: 2 }; } return null;
  }
  /** Two powers have met: say so on the belt. */
  met(a, b) { this.s.ui.met?.(a, b); }

  // === STORM AND THE REST ===========================================================================
  /** A bolt out of the hand or the clouds. True if something was there to take it. */
  take(from, m, power) {
    const S = this.s, M = S.magic; if (m.kind === 'twister') { const T = m.f; M.lightning(from, m.p, { w: 0.06 + 0.03 * power, forks: 6, pulses: 4, light: 0.5 }); T.volt = Math.max(T.volt || 0, 9 + power * 4); T.vk = Math.max(T.vk || 0, Math.min(3, power)); T.life = Math.max(T.life, T.age + T.volt); S.audio?.at('zap', m.p, 1); S.audio?.thunder(m.p.distanceTo(S.player.p), 1); S.sky.strikeFlash(V3().subVectors(m.p, S.player.p), 0.5); S.note('thunderhead'); this.met(1, 0); return true; }
    if (m.kind === 'hole') { const q = m.f; M.lightning(from, q.p.clone(), { w: 0.07 + 0.03 * power, forks: 3, pulses: 5, hold: 0.5, light: 0.6 }); q.volt = Math.min(12, (q.volt || 0) + power * 2); S.audio?.at('zap', q.p, 1); this.met(1, 4); return true; }
    if (m.kind === 'globe') { const g = m.f; M.lightning(from, g.p.clone(), { w: 0.05, forks: 3, pulses: 3, light: 0.4 }); g.volt = Math.min(3, (g.volt || 0) + 0.7 + power * 0.5); g.wob = 0.5; S.audio?.at('zap', g.p, 1); this.P.glow(g.p.clone(), 14 + g.r * 4, V3(0.4, 0.66, 1.7), 16, 0.4); S.note('bottled'); this.met(1, 5); return true; } return false;
  }
  /** A globe with a bolt in it: it crackles, and the walls light up. */
  crackle(g, h) {
    const S = this.s, M = S.magic; g.volt = Math.max(0, g.volt - h * 0.035); if (rand() < h * (9 + g.volt * 8)) { const e = () => _d.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize().multiplyScalar(g.r * (0.7 + rand() * 0.35)).add(g.p).clone(); M.bolt(e(), e(), { w: 0.012 + g.r * 0.008, col: BLUE, life: 0.16, branches: 2, jag: 0.24 }); } S.R.light(g.p, 6 + g.r * 5, 1.8 * g.volt, 2.6 * g.volt, 5.5 * g.volt); if (rand() < h * 1.4) S.audio?.at('zap', g.p, 0.14);
  }
  /** It breaks, and everything in it goes to ground at once. */
  unbottle(g, p) {
    const S = this.s, P = this.P, v = g.volt, R = 4 + g.r * 4 + v * 3, q = p.clone().add(V3(0, 0.4, 0)); g.volt = 0; let n = 0; this.P.every(c => { if (c.p.distanceTo(p) < R) { if (n++ < 5) S.magic.lightning(q, c.p.clone().add(V3(0, 0.6, 0)), { w: 0.04, forks: 2, pulses: 2, lead: 0.02, light: 0 }); c.zap?.(0.7 + v * 0.3, UP); } }); S.phys.near(p, R, b => { b.charge = 1; if (b.metal) b.heat(1); }); S.ruin_.creep(p, R, S.mobile ? 6 : 9); S.phys.blast(p, R, 4 + v * 4, 0.6); P.strike(q, { p: p.clone(), d: V3(0, -1, 0) }, 0.8 + v * 0.5, 0); P.shockWater(p); S.magic.shake = Math.max(S.magic.shake, 0.4 + v * 0.2); S.sky.strikeFlash(V3().subVectors(p, S.player.p).setY(12), 0.3 + v * 0.15); S.audio?.thunder(p.distanceTo(S.player.p), 0.8);
  }
  /** A charged tornado: light crawls round the wall, and every so often it lets go of a bolt. */
  surge(T, h) {
    const S = this.s, M = S.magic, P = this.P; T.volt -= h; const k = clamp(T.volt / 2), v = T.vk || 1, H = T.param, wall = (y, a) => { const u = y / H, r = T.r * (0.16 + 0.55 * u + 0.8 * u ** 4); return V3(T.p.x + Math.cos(a) * r, T.p.y + y, T.p.z + Math.sin(a) * r); };
    if (rand() < h * (6 + 5 * v) * k) { const y0 = rand() * H * 0.55, a0 = rand() * TAU, n = 7, up = H * (0.06 + rand() * 0.10); let p = wall(y0, a0); for (let i = 1; i <= n; i++) { const q = wall(y0 + up * i / n, a0 - i * 0.42); M.bolt(p, q, { w: 0.05 + T.r * 0.006, col: BLUE, life: 0.22, branches: i % 3 ? 0 : 1, jag: 0.2 }); p = q; } }
    if ((T.vt = (T.vt ?? 0.4) - h) < 0 && k > 0.3) { T.vt = (0.35 + rand() * 0.7) / v; const a = rand() * TAU, r = T.r * (1.2 + rand() * 3.4), x = T.p.x + Math.cos(a) * r, z = T.p.z + Math.sin(a) * r, to = V3(x, this.ground(x, z), z); M.lightning(wall(H * (0.3 + rand() * 0.4), a), to, { w: 0.08 + T.r * 0.006, forks: 5, pulses: 3, lead: 0.05, light: 0.6, onHit: () => { P.strike(to.clone().add(V3(0, 0.2, 0)), { p: to, water: S.terrain.depth(x, z) > 0.1 }, 0.7 + v * 0.3, 1); S.audio?.thunder(to.distanceTo(S.player.p), 0.7); } }); }
    S.R.light(V3(T.p.x, T.p.y + H * 0.2, T.p.z), 26 + T.r * 4, 5 * k, 8 * k, 18 * k * (0.6 + 0.4 * rand())); return k;
  }

  // === GLASS ========================================================================================
  glassy(R) {
    const pos = [], idx = [], nrm = [], n = 6; for (let j = 0; j <= 4; j++) for (let i = 0; i <= n; i++) { const a = i / n * TAU, r = [1, 0.86, 0.62, 0.34, 0][j], y = j / 4; pos.push(Math.cos(a) * r, y, Math.sin(a) * r); nrm.push(Math.cos(a), 0.18, Math.sin(a)); } for (let j = 0; j < 4; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i; idx.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2); }
    const g = this.gG = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); g.setIndex(idx); g.instanceCount = 0; for (const k of ['iA', 'iB']) { const a = new THREE.InstancedBufferAttribute(new Float32Array(SPIKES * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a); this[k] = a; }
    const m = R.fx({
      name: 'glass', side: THREE.FrontSide, attrs: 'in vec4 iA,iB;', vary: 'V vec3 vN; V vec4 vG;', vert: `float w=iA.w*.095, L=iA.w; vec3 d=normalize(vec3(iB.x,1.,iB.y)), a=normalize(cross(d,vec3(.3,.1,.9))), b=cross(d,a); float y=position.y, tw=y*2.1+iB.z*20.; vec2 q=mat2(cos(tw),sin(tw),-sin(tw),cos(tw))*position.xz; vec2 k=vec2(sin(y*5.+iB.z*40.),cos(y*4.3+iB.z*23.))*.16*L*y*.35;
        wpos=iA.xyz+d*(y*L-.12*L)+(a*(q.x+0.)+b*q.y)*w+a*k.x+b*k.y; vec2 nq=mat2(cos(tw),sin(tw),-sin(tw),cos(tw))*normal.xz; vN=normalize(a*nq.x+b*nq.y+d*.2); vG=vec4(w,iB.w,y,iB.z);`,
      frag: /* glsl */`vec3 v=normalize(vW-uCam), n=normalize(vN+(vnoise3(vW*9.+vG.w*30.)-.5)*.35); float f=clamp(-dot(v,n),0.,1.); vec3 rf=refract(v,n,.68); vec4 q=uVP*vec4(vW+rf*(.25+vG.x*3.),1.); vec2 u=clamp(q.xy/q.w*.5+.5,vec2(.002),vec2(.998)); if(texture(tLin,u).r<vZ-.2) u=suv; vec3 bg=texture(tScene,u).rgb, tint=mix(vec3(.62,.86,.62),vec3(.96,.74,.42),smoothstep(.2,.9,fract(vG.w*7.)));
        vec3 R=reflect(v,n); vec3 rc=skyGrad(normalize(vec3(R.x,abs(R.y)+.02,R.z))); float sh=sunShadow(vW,n)*cloudShade(vW); vec3 c=bg*mix(tint*tint,tint,f)*.86+tint*uAmbSky*.10; c+=tint*uKeyCol*sh*pow(max(dot(rf,uKeyDir),0.),6.)*.5; c=mix(c,rc,.05+.9*pow(1.-f,4.)); c+=uKeyCol*sh*pow(max(dot(R,uKeyDir),0.),260.)*12.;
        float ht=vG.y*(1.15-.5*vG.z); c=mix(c,mix(vec3(1.,.12,.02),vec3(3.4,1.9,.7),smoothstep(.35,.95,ht)),smoothstep(0.,.5,ht)); vec4 fg=fogAt(vW); o=vec4(mix(c,fg.rgb,fg.a),1.);`,
    }); this.meshG = R.addFx(g, m, { order: -7 }); this.meshG.visible = false; this.spikes = [];
  }
  /** Sand that a bolt has run through: branching rods of glass, white hot at first. */
  glass(p, power) {
    const S = this.s, T = S.terrain, big = power > 2.2, n = big ? 16 : 3 + power * 2 | 0, R = big ? 3.5 + power * 1.6 : 0.8 + power * 0.3; for (let i = 0; i < n; i++) { const a = big ? i / n * TAU + rand() * 0.3 : rand() * TAU, r = big ? R * (0.75 + rand() * 0.4) : R * rand(), x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r, L = (big ? 2.4 + rand() * 1.6 * power : (1.2 + rand() * 1.5) * (0.8 + power * 0.35)), out = big ? 0.5 : 0.55; if (T.depth(x, z) > 0) continue; if (this.spikes.length >= SPIKES) this.spikes.shift(); this.spikes.push({ x, z, L, dx: Math.cos(a) * out * (0.4 + rand()), dz: Math.sin(a) * out * (0.4 + rand()), seed: rand(), born: S.clock.t + (big ? 0.35 : 0.1) + rand() * 0.4, y: null }); }
    this.dirty = true; S.note('glassmaker'); S.audio?.at('glass', p, 0.8);
  }
  drawGlass() {
    const S = this.s, t = S.clock.t; if (!this.spikes.length) { if (this.gG.instanceCount) { this.gG.instanceCount = 0; this.meshG.visible = false; } return; } if (S.clock.rate < 0) this.spikes = this.spikes.filter(q => t > q.born - 1.2); const hot = this.spikes.some(q => t - q.born < 14); if (!hot && !this.dirty) return; this.dirty = hot; let n = 0; const A = this.iA.array, B = this.iB.array; for (const q of this.spikes) { const age = t - q.born; if (age < 0) continue; q.y ??= S.terrain.height(q.x, q.z); const o = n++ * 4; A[o] = q.x; A[o + 1] = Math.min(q.y, S.terrain.height(q.x, q.z)); A[o + 2] = q.z; A[o + 3] = q.L * smooth(0, 0.22, age); B[o] = q.dx; B[o + 1] = q.dz; B[o + 2] = q.seed; B[o + 3] = Math.pow(clamp(1 - age / 12), 1.5); if (age < 5) S.R.light(_a.set(q.x, q.y + q.L * 0.5, q.z), 4 + q.L, 1.4 * (1 - age / 5), 0.6 * (1 - age / 5), 0.12 * (1 - age / 5)); }
    this.gG.instanceCount = n; this.iA.needsUpdate = this.iB.needsUpdate = true; this.meshG.visible = n > 0;
  }

  // === WATER AND FIRE ===============================================================================
  /** Water on something that burns or glows: it goes up as steam, and the steam carries. */
  steam(p, k = 1) {
    const S = this.s; if (this.steamT > S.time || S.clock.rate <= 0) return; this.steamT = S.time + 0.12; const g = this.ground(p.x, p.z), q = V3(p.x, g, p.z), n = 5 + k * 5 | 0; for (let i = 0; i < n; i++) { const a = rand() * TAU, r = Math.sqrt(rand()) * (0.6 + k * 1.4); S.fx.emit(PT.SMOKE, V3(q.x + Math.cos(a) * r, g + 0.3, q.z + Math.sin(a) * r), V3(Math.cos(a) * 1.4, 5 + rand() * (4 + k * 5), Math.sin(a) * 1.4), 2.4 + rand() * 2, 0.7 + k * 0.55, 2.7); } if ((this.hissT || 0) < S.time) { this.hissT = S.time + 0.5; S.audio?.at('hiss', q, 0.6 + k * 0.2); }
    const L = this.plume; if (L && !L.dead && Math.hypot(L.p.x - q.x, L.p.z - q.z) < 9) { L.life = Math.min(L.age + 2.4, 14); L.fadeOut = 1.2; L.s = Math.min(30, Math.max(L.s, 12 + k * 6)); return; } if (k > 0.45 && S.fields.list.length < 8) { this.plume = S.fields.add(F.JET, q.add(V3(0, -0.5, 0)), 16 + k * 12, 12 + k * 6, { d: UP, param: 0.16, life: 2.4, fadeIn: 0.25, fadeOut: 1.2, extra: { updraft: true } }); S.note('steamlift'); this.met(5, 1); }
  }
  /** Water has come down here with a radius r: whatever still glows is quenched, and burnt ground may grow again. */
  douse(p, r, k = 1) {
    const S = this.s, G = S.ground; let hot = 0; for (const m of S.magic.marks) { if (m.type !== 1 && m.type !== 0 || m.dead || m.life - m.age < 0.4) continue; const d = Math.hypot(m.a.x - p.x, m.a.z - p.z); if (m.type === 1 && d < r + m.w) { const q = m.k * (1 - m.age / m.life); if (q > 0.15) { hot = Math.max(hot, q * Math.min(2.2, 0.6 + m.w * 0.3)); m.age += (m.life - m.age) * Math.min(0.5, 0.10 * k); } } }
    G.disc(p.x, p.z, r, i => { if (G.fire[i] > 0.05) hot = Math.max(hot, 0.7 + G.fire[i]); else if (G.burn[i] > 0.3 && this.green.size < 90 && !this.green.has(i)) this.green.set(i, 0); }); for (const q of this.spikes) if (S.clock.t - q.born < 9 && Math.hypot(q.x - p.x, q.z - p.z) < r + 1) { hot = Math.max(hot, 0.8); q.born -= 1.5; this.dirty = true; } if (hot) this.steam(p, Math.min(2.4, hot * (0.6 + k * 0.4)));
  }
  /** Soaked ashes: green comes back from the wet side, with flowers in it. */
  regrow(h) {
    if (!this.green.size || h <= 0) return; const S = this.s, G = S.ground, C = 3.125, n = Math.round(Math.sqrt(G.burn.length)); for (const [i, t] of this.green) { const u = t + h; if (u > 1.6) G.burn[i] = Math.max(0, G.burn[i] - h * 0.42); if (u > 1.4 && rand() < h * 9) { const x = -n * C / 2 + (i % n + rand()) * C, z = -n * C / 2 + ((i / n | 0) + rand()) * C, y = S.terrain.height(x, z); S.fx.emit(rand() < 0.45 ? PT.PETAL : PT.LEAF, V3(x, y + 0.2, z), V3((rand() - 0.5) * 0.8, 1.6 + rand() * 1.4, (rand() - 0.5) * 0.8), 3 + rand() * 2, 0.09 + rand() * 0.07, rand() < 0.5 ? rand() : rand() * 0.2); if (rand() < 0.5) S.fx.emit(PT.MOTE, V3(x, y + 0.3, z), V3(0, 0.7, 0), 3, 0.03); } if (u > 5 || G.fire[i] > 0) { this.green.delete(i); if (u > 5) S.note('afterfire'); } else this.green.set(i, u); }
  }

  // === THE MOUTH ====================================================================================
  /** What a black hole drinks besides stone: fire, water, lightning, wind. */
  feed(q, h) {
    const S = this.s, G = S.ground, p = q.p; q.fire ||= 0; q.wet ||= 0; q.volt ||= 0; q.air ||= 0; for (let i = 0; i < 4; i++) { const a = rand() * TAU, r = Math.sqrt(rand()) * (q.front || 5), x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r, j = G.i(x, z); if (G.fire[j] > 0.1) { G.fire[j] *= 0.5; q.fire += 0.12; for (let k = 0; k < 4; k++) S.fx.emit(k < 3 ? PT.FLAME : PT.EMBER, V3(x, S.terrain.height(x, z) + 0.5, z), V3(p.x - x, p.y - S.terrain.height(x, z), p.z - z).multiplyScalar(1.1), 1.0, k < 3 ? 1.1 : 0.06); } if (S.terrain.depth(x, z) > 0.3 && !S.terrain.isIce?.(x, z)) q.wet += h * 1.2; }
    for (const f of S.fields.list) if (f.type === F.VORTEX && !f.updraft && !f.dead) { const d = Math.hypot(f.p.x - p.x, f.p.z - p.z); if (d < q.R * 1.3) { f.aim?.copy(p); f.tv?.add(_a.set(p.x - f.p.x, 0, p.z - f.p.z).normalize().multiplyScalar(h * 40)); if (d < q.core * 3 + f.r * 0.5) { f.life = Math.min(f.life, f.age + 0.7); f.fadeOut = 0.7; if (!f.eaten) { f.eaten = true; q.air += 1 + f.r / 12; if (f.volt > 0) q.volt += 3; if (f.hot > 0.3) q.fire += 2; } } } }
    const D = q.disk; if (D) { const s = q.fire + q.wet + q.volt + q.air, k = clamp(s / 2.5); _c.set(0.24, 0.10, 0.16).multiplyScalar(1 - 0.8 * S.sky.night); if (s > 0) { _d.set(0, 0, 0).addScaledVector(_a.set(2.6, 0.85, 0.12), q.fire).addScaledVector(_a.set(0.25, 1.2, 1.7), q.wet).addScaledVector(_a.set(0.9, 1.3, 3.0), q.volt).addScaledVector(_a.set(0.8, 1.3, 1.0), q.air).multiplyScalar(1 / s); _c.lerp(_d, k); } D.col.lerp(_c, 1 - Math.exp(-h * 3)); if (q.volt > 0.5 && rand() < h * 14) { const e = () => V3(rand() - 0.5, (rand() - 0.5) * 0.4, rand() - 0.5).normalize().multiplyScalar(q.core * (1.5 + rand() * 2.6)).add(p); S.magic.bolt(e(), e(), { w: 0.04 * q.z, col: BLUE, life: 0.18, branches: 2, jag: 0.2 }); } }
  }
  /** It bursts into what it was fed. */
  burst(q, g, B) {
    const S = this.s, M = S.magic, p = q.p, z = q.z, P = this.P; const top = Math.max(q.fire || 0, q.wet || 0, q.volt || 0, q.air || 0); if (top < 0.8) return;
    if (q.fire >= 0.8) { const k = Math.min(1, q.fire / 4); S.fx.burst(PT.FLAME, p, 90, { r: 1.5 * z, speed: 24 * z, up: 6, life: 1.3, size: 2.2 * z }); S.fx.burst(PT.EMBER, p, 160, { r: z, speed: 26 * z, up: 14, life: 5, size: 0.08 * z }); P.glow(p, 46 * z, V3(1.2, 0.5, 0.14), 60, 1.2); M.shock(g, B * 1.3, V3(2.4, 0.9, 0.2), 1.1); for (let i = 0; i < 20 + 30 * k; i++) { const a = rand() * TAU, r = B * Math.sqrt(rand()); this.wait(0.05 + r / 60, () => S.ground.ignite(p.x + Math.cos(a) * r, p.z + Math.sin(a) * r, 0.8)); } S.note('nova'); this.met(4, 1); }
    if (q.volt >= 0.8) { const n = Math.min(16, 6 + q.volt | 0); for (let i = 0; i < n; i++) { const a = i / n * TAU + rand() * 0.3, r = B * (0.4 + rand() * 0.6), x = p.x + Math.cos(a) * r, zz = p.z + Math.sin(a) * r, to = V3(x, this.ground(x, zz), zz); M.lightning(p.clone(), to, { w: 0.12 * z, forks: S.mobile ? 4 : 7, pulses: 4, lead: 0.05, hold: 0.5, light: i < 4 ? 0.8 : 0, onHit: () => P.strike(to.clone().add(V3(0, 0.3, 0)), { p: to, water: S.terrain.depth(x, zz) > 0.1 }, 1.4, 1) }); } S.note('thunderhole'); this.met(4, 1); }
    if (q.wet >= 0.8) { const n = Math.min(34, 12 + q.wet * 5 | 0); for (let i = 0; i < n; i++) { const a = rand() * TAU, e = 0.35 + rand() * 0.9, sp = (10 + rand() * 13) * Math.sqrt(z); S.globes.add(p.clone().add(V3(Math.cos(a) * 2, 1 + rand() * 2, Math.sin(a) * 2)), 0.5 + rand() * 0.7 * z, V3(Math.cos(a) * Math.cos(e) * sp, Math.sin(e) * sp + 5, Math.sin(a) * Math.cos(e) * sp), { soft: true }); } S.fx.burst(PT.SPLASH, p, 160, { r: z, speed: 18 * z, up: 12, life: 2, size: 0.13 * z }); this.moist = Math.max(this.moist, 40); S.note('fountain'); this.met(4, 5); }
    if (q.air >= 0.8) { S.fields.add(F.BLAST, p, B * 1.6, 70 * z, { param: 46, life: 1.2 + B / 60, fadeIn: 0.02, fadeOut: 0.5 }); for (let i = 0; i < 10; i++) { const a0 = i / 10 * TAU; M.trail(p, { at: t => { const r = 2 + t * 46, a = a0 + t * 2.4; const x = p.x + Math.cos(a) * r, zz = p.z + Math.sin(a) * r; return V3(x, Math.max(this.ground(x, zz) + 0.6, p.y + Math.sin(a0 * 3 + t * 5) * 3), zz); }, life: 1.4, k: 0.9, w: 0.10, n: 34 }); } }
  }

  /** A parcel of the jet that comes near a tornado or a hole goes in with everything else. */
  sip(q) { const S = this.s; for (const f of S.fields.list) { if (f.type === F.VORTEX && !f.updraft && !f.dead) { if (Math.hypot(q.p.x - f.p.x, q.p.z - f.p.z) < f.r * 1.1 && q.p.y - f.p.y < f.param) { f.soak = S.clock.t + 5; S.note('waterspout'); return true; } } else if (f.type === F.WELL && !f.sky && q.p.distanceTo(f.p) < f.core * 3) { f.wet = (f.wet || 0) + 0.1 + q.vol * 2; return true; } } return false; }

  // === THE BLADE, WHERE THERE IS NOTHING SOLID ======================================================
  /** The cut goes through a tornado: what is above loses its foot and blows away, what is below falls apart. */
  halve(T, y) {
    if (T.cut) return; T.cut = true; const S = this.s, M = S.magic, H = T.param, h = clamp((y - T.p.y) / H, 0.12, 0.8), F0 = M.funnels.find(q => q.f === T), top = { p: V3(T.p.x, T.p.y + H * h, T.p.z), r: T.r * (0.45 + 0.75 * h), param: H * (1 - h) * 0.9, k: T.k, dead: false }, v = V3(T.tv?.x || 0, 5, T.tv?.z || 0).addScaledVector(S.fields.wind, 0.6); let t = 0; if (F0 && M.funnels.length < 3) M.funnels.push({ f: top, lean: F0.lean.clone(), col: F0.col.clone(), glow: F0.glow });
    S.tasks.push(e => { e *= Math.max(0, S.clock.rate); t += e; top.p.addScaledVector(v, e); top.r += e * T.r * 0.5; top.k = T.k0 * clamp(1 - t / 1.8); if (t < 1.8) return true; top.dead = true; return false; }); T.k0 = T.k; T.param = H * h; T.life = Math.min(T.life, T.age + 1.1); T.fadeOut = 1.1; for (let i = 0; i < 14; i++) { const a = i / 14 * TAU, r = top.r; M.trail(top.p, { v: V3(Math.cos(a) * 16, (rand() - 0.5) * 6, Math.sin(a) * 16), k: 0.8, w: 0.07, life: 1.2, carry: 0.2 }); S.fx.emit(PT.DUST, V3(top.p.x + Math.cos(a) * r, top.p.y, top.p.z + Math.sin(a) * r), V3(Math.cos(a) * 11, 1, Math.sin(a) * 11), 2.4, 1.5); } S.audio?.at('whoosh', top.p, 1); S.audio?.at('calm', top.p, 0.7); S.note('windcut'); this.met(3, 0);
  }
  /** The stroke has come down on open water. It stands apart on both sides of the line for a while, and the bed lies dry. */
  part(rays, n, d, k) {
    const S = this.s, T = S.terrain; if (n.y > 0.86) return false; const L = V3(n.z, 0, -n.x).normalize(); let at = null, deep = 0.55; for (const r of rays) { if (r.r.y > -0.004) continue; const g = r.t || 340, lv = T.waterLevel(S.R.cam.position.x + r.r.x * g, S.R.cam.position.z + r.r.z * g); if (lv < -50) continue; const t = (lv - S.R.cam.position.y) / r.r.y; if (t <= 0 || t > 260 || t > g + 0.5) continue; const x = S.R.cam.position.x + r.r.x * t, z = S.R.cam.position.z + r.r.z * t, D = T.depth(x, z); if (D > deep && !T.isIce(x, z)) { deep = D; at = V3(x, lv, z); } } if (!at) return false;
    const run = s => { let l = 0, dry = 0; for (; l < 130 && dry < 3; l += 2.5) { const x = at.x + L.x * s * l, z = at.z + L.z * s * l; if (T.natural(x, z) - T.height(x, z) < 0.05 || Math.abs(T.natural(x, z) - at.y) > 2.5) dry++; else dry = 0; if (Math.max(Math.abs(x), Math.abs(z)) > 1540) break; } return Math.max(0, l - dry * 2.5) + 3; }, a = at.clone().addScaledVector(L, run(1)), b = at.clone().addScaledVector(L, -run(-1)), len = a.distanceTo(b); if (len < 7) return false; const w = clamp(1.7 + deep * 0.55 + k * 2.2, 1.9, 11), life = 7.5 + k * 3; S.water.part(a, b, w, life, at.y); S.audio?.at('whoosh', at, 1); S.audio?.at('splash', at, 1); S.magic.shake = Math.max(S.magic.shake, 0.35); S.note('drypath'); this.met(3, 5);
    const m = Math.min(46, len / 3 | 0), side = V3(-L.z, 0, L.x); for (let i = 0; i < m; i++) { const u = rand(), e = rand() < 0.5 ? 1 : -1, x = lerp(a.x, b.x, u) + side.x * e * w, z = lerp(a.z, b.z, u) + side.z * e * w; if (T.natural(x, z) < T.height(x, z)) continue; S.fx.burst(PT.SPLASH, V3(x, at.y + 0.3, z), 4, { r: 0.6, speed: 3, up: 5, life: 1.2, size: 0.09, vel: side.clone().multiplyScalar(e * 4) }); } this.moist = Math.max(this.moist, 24); return true;
  }
  /** The two walls fall back into the gap. */
  close(q) { const S = this.s, T = S.terrain, n = Math.min(26, q.a.distanceTo(q.b) / 4 | 0); S.audio?.at('burst', q.a.clone().lerp(q.b, 0.5), 0.7); S.audio?.at('splash', q.a.clone().lerp(q.b, 0.5), 1); S.magic.shake = Math.max(S.magic.shake, 0.4 * smooth(120, 10, S.player.p.distanceTo(q.a.clone().lerp(q.b, 0.5)))); for (let i = 0; i < n; i++) { const p = q.a.clone().lerp(q.b, (i + rand()) / n); if (T.natural(p.x, p.z) - T.height(p.x, p.z) < 0.4) continue; p.y = q.y; S.water.splash(p, 2.4, 1.6); S.fx.burst(PT.SPLASH, p, 9, { r: 1, speed: 3, up: 9, life: 1.5, size: 0.11 }); if (i % 3 === 0) S.globes.add(p.clone().add(V3(0, 0.6, 0)), 0.4 + rand() * 0.6, V3((rand() - 0.5) * 3, 6 + rand() * 5, (rand() - 0.5) * 3), { soft: true }); } this.P.every(c => { const u = _a.subVectors(c.p, q.a), l = _b.subVectors(q.b, q.a), t = clamp(u.dot(l) / l.lengthSq()); if (_c.copy(q.a).addScaledVector(l, t).setY(c.p.y).distanceTo(c.p) < q.w && c.p.y < q.y) { c.fling?.(V3((rand() - 0.5) * 6, 7, (rand() - 0.5) * 6), 'water'); S.note('swept'); } }); }

  // === TIME =========================================================================================
  /** Time stops from the middle outward. Leaves, seeds and light hang where the edge passed them. */
  stop(q, p, r) {
    const S = this.s, T = S.terrain; let shown = 0; q.R = r; q.r = 1.5; const n = S.mobile ? 230 : 380, step = q.onStep; q.onStep = (e, h) => {
      step?.(e, h); const u = clamp(e.age / 0.75), want = Math.max(1.5, r * smooth(0, 1, Math.sqrt(u))); if (u < 1 || e.r < e.R - 0.5 && !e.set) { e.r = want; if (u >= 1) e.set = true; } while (shown < n * u) { shown++; const a = rand() * TAU, near = Math.min(r, 46), l = Math.min(e.r * 0.98, near) * Math.sqrt(rand()), x = p.x + Math.cos(a) * l, z = p.z + Math.sin(a) * l, y = this.ground(x, z); S.fx.emit(shown % 5 < 3 ? PT.CHRONO : T.biomeId(x, z) === 3 ? PT.SNOW : shown % 5 === 3 ? PT.LEAF : PT.PETAL, V3(x, y + 0.3 + rand() * rand() * 9, z), V3((rand() - 0.5) * 2, rand() - 0.3, (rand() - 0.5) * 2), 7 + rand() * 5, shown % 5 < 3 ? 0.05 + rand() * 0.07 : 0.16 + rand() * 0.1, rand()); }
      if (u < 1) for (let i = 0; i < (S.mobile ? 10 : 18); i++) { const a = rand() * TAU, x = p.x + Math.cos(a) * e.r, z = p.z + Math.sin(a) * e.r; if (Math.hypot(x - S.focus.x, z - S.focus.z) < 90) S.fx.emit(PT.CHRONO, V3(x, this.ground(x, z) + 0.1 + rand() * 1.6, z), V3(0, 0.6, 0), 1.6, 0.11); }
    };
  }
  /** Light drawn in the air by time itself: where things came from while it runs back, and where they will go once it runs on. */
  threads(seg) {
    const S = this.s, rate = S.clock.rate, cam = S.R.cam.position; if (rate < 0) { let n = S.mobile ? 26 : 44; const now = S.clock.t, span = Math.min(14, 2.2 + Math.abs(rate) * 1.1), draw = (h, p) => { const s = h?.s; if (!s || s.length < 2 || n <= 0) return; let i = s.length - 1, x = p.x, y = p.y, z = p.z, m = 0, moved = 0; const w = clamp(cam.distanceTo(p) * 0.0016, 0.012, 0.3); for (; i > 0 && m < 22; i--) { const a = s[i], u = (now - a[0]) / span; if (u > 1) break; if (u < 0) continue; const l = Math.hypot(a[1] - x, a[2] - y, a[3] - z); if (l < 0.12 && m) continue; if (l > 40) break; moved += l; _a.set(x, y, z); _b.set(a[1], a[2], a[3]); const k = (1 - u) * (0.55 + 0.45 * Math.sin((now - a[0]) * 7 - S.time * 9)); seg(_a, _b, w * (1 - u * 0.7), w * (1 - u * 0.7), GOLD, k * 0.9); x = a[1]; y = a[2]; z = a[3]; m++; } if (moved > 0.3) n--; };
      for (const b of S.phys.list) if (b.enabled && !b.fixed && b.p.distanceToSquared(cam) < 32400) draw(b.h, b.p); for (const l of S.destroy.timber.loose) if (l.p.distanceToSquared(cam) < 32400) draw(l.h, l.p); for (const L of [S.fauna.list, S.folk.list]) for (const c of L) if (!c.gone && !c.inside && c.p.distanceToSquared(cam) < 10000) draw(c.h, _c.set(c.p.x, c.p.y + (c.size || 1) * 0.5, c.p.z)); for (const g of S.globes.list) draw(g.h, g.p); return; }
    let n = 22; for (const b of S.phys.list) { if (b.ts > 0.3 || b.fixed || !b.enabled || n <= 0) continue; const v = b.v.length(); if (v < 1.2 || b.p.distanceToSquared(cam) > 32400) continue; n--; const L = Math.min(9, 0.8 + v * 0.22), w = clamp(cam.distanceTo(b.p) * 0.002, 0.014, 0.2) * (0.8 + Math.min(1.5, v * 0.03)), k = 0.75 + 0.25 * Math.sin(S.time * 6 + b.p.x); _d.copy(b.v).multiplyScalar(1 / v); for (let i = 0; i < 5; i++) { _a.copy(b.p).addScaledVector(_d, L * i / 5); _b.copy(b.p).addScaledVector(_d, L * (i + 1) / 5); seg(_a, _b, w * (1 - i / 5), w * (1 - (i + 1) / 5), GOLD, k * (1 - i * 0.12)); } S.note(v > 9 ? 'interest' : 'amber'); }
  }

  // === AFTER RAIN ===================================================================================
  /** Sun on wet air: a bow opposite the sun, a whole ring of it for those who are high enough. */
  arch(R) {
    const n = 96, pos = [], idx = []; for (let i = 0; i <= n; i++) pos.push(i / n, 0, 0, i / n, 1, 0); for (let i = 0; i < n; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); this.uB = { uBow: { value: 0 } };
    this.meshB = R.addFx(g, R.fx({ name: 'bow', blend: 'add', soft: false, uniforms: this.uB, uni: 'uniform float uBow;', vuni: 'uniform vec3 uSunDir;', vary: 'V vec2 vQ;', vert: 'vec3 A=-uSunDir, x=normalize(cross(A,vec3(0.,1.,.01))), y=cross(x,A); float an=position.x*6.28318, r=radians(mix(38.6,54.5,position.y)); wpos=uCam+(A*cos(r)+(x*cos(an)+y*sin(an))*sin(r))*700.; vQ=vec2(position.x,mix(38.6,54.5,position.y));', frag: /* glsl */`
      float dist=min(sz,900.), e=vQ.y; vec3 a=vec3(42.4,41.4,40.4), b=vec3(50.4,51.5,52.8); vec3 c=exp(-pow((vec3(e)-a)/.62,vec3(2.)))+exp(-pow((vec3(e)-b)/.95,vec3(2.)))*.32; c+=vec3(.05)*smoothstep(41.,38.8,e); vec3 rd=normalize(vW-uCam); float nr=smoothstep(30.,260.,dist*(vW.y>-1e5?1.:1.)); o=vec4(c*uKeyCol*uBow*nr*.105*smoothstep(-.9,-.55,rd.y+.0*nr),0.);` }), { order: 40 }); this.meshB.visible = false;
  }

  tick(dt) {
    const S = this.s, sky = S.sky, h = dt * clamp(S.clock.rate, 0, 6), c = S.R.cam.position, rain = sky.rainAt(c.x, c.z); if (rain > 0.25) this.moist = Math.max(this.moist, 60 * Math.min(1, rain * 1.5)); else this.moist = Math.max(0, this.moist - h); const el = sky.sun?.y ?? S.R.u.uSunDir.value.y, want = clamp(this.moist / 14) * smooth(0.02, 0.12, el) * smooth(0.99, 0.80, el) * (1 - smooth(0.25, 0.75, sky.storm)) * (1 - 0.5 * clamp(rain * 2)); this.bow = damp(this.bow, want, 0.7, dt); this.uB.uBow.value = this.bow; this.meshB.visible = this.bow > 0.02; if (this.bow > 0.5) S.note('rainbow');
    this.regrow(h); this.drawGlass(); if (h > 0) for (const g of S.globes.list) if (g.volt > 0.02) this.crackle(g, dt * g.ts);
    if ((this.offerT -= dt) < 0) { this.offerT = 0.12; const P = this.P; this.offered = P.held || P.busy || S.paused ? null : this.offer(P.aim); }
  }
}
void DISC; void Tape;
