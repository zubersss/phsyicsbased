// The life of a tornado: how it wanders, what it tears loose, what it picks up on its way and what
// becomes of all that when the wind drops. It strips a tree before it breaks it, drinks from a lake and
// rains it out over the land, wears sand off the canyon and snow off the mountains, and carries fire,
// or puts it out, depending on where it has been.
import { V3, clamp, damp, lerp, smooth, rand, TAU } from '../core/util.js';
import { PT } from '../render/particles.js';
import { EDGE } from '../world/shape.js';

const _v = V3(), _p = V3(), _u = V3(), _c = V3(), HUE = [0.5, 0.35, 0.12, 0.05];

/** Where it goes: after what is aimed at, with a will of its own and the weather behind it. */
function wander(S, q, fn, h) {
  const T = S.terrain, to = _u.subVectors(q.aim, q.p).setY(0), L = to.length(), t = S.clock.t; if (L > 1) to.multiplyScalar(Math.min(7 + q.r * 0.3, L * 0.8) / L);
  to.x += Math.sin(t * 0.7 + q.t0) * 1.1; to.z += Math.cos(t * 0.53 + q.t0) * 1.1; to.addScaledVector(S.fields.wind, 0.12); q.tv.lerp(to, 1 - Math.exp(-h * 1.6)); q.p.addScaledVector(q.tv, h); q.p.x = clamp(q.p.x, 20 - EDGE, EDGE - 20); q.p.z = clamp(q.p.z, 20 - EDGE, EDGE - 20); q.aim.addScaledVector(S.fields.wind, h * 0.3);
  q.wl = T.waterLevel(q.p.x, q.p.z); q.sea = q.wl > T.height(q.p.x, q.p.z) && !T.isIce(q.p.x, q.p.z); q.p.y = damp(q.p.y, Math.max(T.height(q.p.x, q.p.z), q.wl), 9, h); fn.lean.lerp(_v.copy(q.tv).multiplyScalar(-0.35), 1 - Math.exp(-h * 2));
}

/** What the ground under it gives: leaves off the forest floor, sand, snow, water, sparks. */
function gather(S, q, W, h) {
  const T = S.terrain, w = S.whirl, L = W.load, k = h * clamp(q.s / 45, 0.4, 2) * q.k; let sea = 0, fire = 0; const bio = [0, 0, 0, 0], n = 5;
  for (let i = 0; i < n; i++) { const a = rand() * TAU, r = Math.sqrt(rand()) * q.r * 1.3, x = q.p.x + Math.cos(a) * r, z = q.p.z + Math.sin(a) * r; fire = Math.max(fire, S.ground.get(S.ground.fire, x, z)); if (T.depth(x, z) > 0.12 && !T.isIce(x, z)) { sea += 1 / n; continue; } const b = T.biome(x, z); for (let j = 0; j < 4; j++) bio[j] += b[j] / n; }
  for (const j in L) L[j] *= Math.exp(-h * (j === 'stone' || j === 'plank' ? 0.16 : j === 'water' ? 0.10 : 0.07));
  w.take(W, 'water', sea * k * 0.42); w.take(W, 'sand', bio[1] * k * 0.34 + (bio[0] + bio[2]) * k * 0.012); w.take(W, 'snow', bio[3] * k * 0.36); w.take(W, 'leaf', (bio[0] * 0.075 + bio[2] * 0.05 + bio[1] * 0.004) * k, bio[2] > bio[0] ? HUE[2] : HUE[0]); w.take(W, 'twig', (bio[0] + bio[2]) * k * 0.012); w.take(W, 'stone', bio[1] * k * 0.012);
  if (fire > 0.15) { w.take(W, 'ember', k * 0.3); L.water *= Math.exp(-h * 0.8); } else L.ember *= Math.exp(-h * 0.35); q.sea2 = damp(q.sea2 || 0, sea, 2, h); return [sea, fire, bio];
}

/** Take leaves off tree t, let them be seen coming off, and give whatever carries them their share. `n`: how many leaves at most; says how many it used. */
export function defoliate(S, t, k, W = null, n = 12, force = 0.35, dense = 1) {
  const a = S.veg.shear(t, k, S); if (!a) return 0; if (W) { S.whirl.take(W, 'leaf', a * 0.05 * Math.min(1.5, t.H / 12), t.hue * 0.8 + (t.kind === 'pine' ? 0 : 0.1)); S.whirl.take(W, 'twig', a * 0.012); } t.shake = Math.max(t.shake || 0, Math.min(0.3, a * 4)); const cam = S.R.cam.position; if (Math.hypot(t.x - cam.x, t.z - cam.z) > 130) return 0;
  const far = 1 + Math.hypot(t.x - cam.x, t.z - cam.z) / 55; let c = a * t.H * 5 * dense; c = Math.min(n, (c | 0) + (rand() < c % 1 ? 1 : 0)); const m = t.m.elements; for (let i = c; i > 0; i--) { const an = rand() * TAU, r = t.H * 0.26 * Math.sqrt(rand()), u = t.H * (0.45 + rand() * 0.45) / t.s; _p.set(m[12] + m[4] * u + Math.cos(an) * r, m[13] + m[5] * u + (rand() - 0.5) * r * (1 - Math.abs(m[5]) / t.s), m[14] + m[6] * u + Math.sin(an) * r); S.fields.windAt(_p, _v).multiplyScalar(force); S.fx.emit(PT.LEAF, _p, _v, 6 + rand() * 4, (0.13 + rand() * 0.09) * far, clamp(t.hue + (rand() - 0.5) * 0.4)); } return c;
}
/** Leaves first, then twigs, then the tree. */
function strip(S, q, W, h) {
  let show = S.mobile ? 26 : 46; S.veg.near(q.p.x, q.p.z, q.r * 3, t => { if (!t.alive || t.type !== 'tree' || t.soft || t.elder) return; const k = smooth(3, 0.8, Math.hypot(t.x - q.p.x, t.z - q.p.z) / q.r); if (k > 0) show -= defoliate(S, t, h * k * k * q.k * clamp(q.s / 45, 0.3, 2.4) * 0.9, W, show); });
}

/** Trees that have lost their leaves lose their hold; bushes, stones and houses go as well. */
function wreck(P, S, q, W, h) {
  const z = Math.sqrt(q.r / 5); let n = 2; S.veg.near(q.p.x, q.p.z, q.r * 1.7, t => {
    if (!t.alive || t.felled || t.elder) return; const far = Math.hypot(t.x - q.p.x, t.z - q.p.z) / q.r;
    if (t.type === 'tree' && !t.soft) { const hold = 0.62 + 0.38 * clamp((t.bare || 0) * 1.6); if (S.destroy.strain(t, q.s * q.k * 2 * hold * smooth(1.75, 0.95, far), _v.set(q.p.z - t.z, 0, t.x - q.p.x).addScaledVector(_u.set(q.p.x - t.x, 0, q.p.z - t.z), 0.35), h, { push: 5, up: far < 1.1 ? 8 : 2, spin: 2, deep: far < 0.9 ? 0.72 : 1 })) { S.whirl.take(W, 'twig', 0.05); S.whirl.take(W, 'leaf', 0.03, t.hue); } return; }
    if (!n || far > 1.15 || rand() > h * 5) return; n--; if (t.soft && t.type !== 'rock') { P.ruin.mow(t); S.whirl.take(W, 'leaf', 0.012, t.hue); S.whirl.take(W, 'twig', 0.008); return; } if (t.type === 'rock' && t.s < 0.6 + z * 0.55) { S.destroy.dislodge(t)?.setVel(V3(0, 7, 0)); S.whirl.take(W, 'stone', 0.03); } });
  for (const H of S.village.houses) if (Math.hypot(H.x - q.p.x, H.z - q.p.z) < q.r * 1.5 + 3 && rand() < h * 14) { const e = H.pieces.filter(e => e.enabled && e.fixed && !e.gone), x = e.find(e => e.roof) || e[rand() * e.length | 0]; if (x) { x.release(); x.setVel(V3((rand() - 0.5) * 6, 9 + rand() * 6, (rand() - 0.5) * 6)); x.spin(3); S.whirl.take(W, 'plank', 0.05); } }
}

/** Over water it stands on a mound of spray; on land it gives back what it drank. */
function water(S, q, W, h, sea) {
  const z = Math.sqrt(q.r / 5), wet = W.load.water; if (sea > 0.3) {
    if ((q.rip = (q.rip || 0) - h) < 0) { q.rip = 0.09; const a = rand() * TAU, r = q.r * 0.55; S.water.splash(_p.set(q.p.x, 0, q.p.z), q.r * 0.55, 0.9 * q.k); S.water.splash(_p.set(q.p.x + Math.cos(a) * r, 0, q.p.z + Math.sin(a) * r), 1.4 + q.r * 0.16, -1.1 * q.k); }
    if (z > 1 && rand() < h * 5) S.globes.burst(_p.set(q.p.x, q.wl, q.p.z), 1, 0.4 + z * 0.3, 7 + z * 4); if (rand() < h * 0.8) { const s = S.props.spawn('fish', _p.set(q.p.x, q.p.y + 1, q.p.z), { v: V3(0, 8, 0) }); if (s) s.flop = 9; } S.note('waterspout'); S.weave.moist = Math.max(S.weave.moist, 12); return; }
  if (wet < 0.08) return; const a = rand() * TAU, r = Math.sqrt(rand()) * q.r * 2.4, x = q.p.x + Math.cos(a) * r, zz = q.p.z + Math.sin(a) * r; S.ground.soak(x, zz, q.r * 0.8 + 2, h * 5 * wet); S.weave.douse?.(_p.set(x, S.terrain.height(x, zz), zz), q.r * 0.7 + 1.5, wet); if (rand() < h * 6 * wet) S.flood.pour(x, zz, q.r * 0.5 + 1, wet * q.r * q.r * 0.05);
}

/** The core draws dust, spray and light around itself, and the loose air about it shows as strands. */
function dress(S, q, h, b, sea) {
  const z = Math.sqrt(q.r / 5), em = (ty, n, sz, life, hue) => { for (let i = 0; i < n; i++) { const a = rand() * TAU, r = q.r * (0.5 + rand() * 1.1), c = Math.cos(a), s = Math.sin(a); S.fx.emit(ty, _p.set(q.p.x + c * r, q.p.y + rand() * 1.5, q.p.z + s * r), _v.set(-s * 9 - c * 3, 2 + rand() * 4, c * 9 - s * 3), life, sz * (0.6 + rand() * 0.8), hue); } };
  em(PT.GALE, 2 + z | 0, 0.07 * z, 1.8); if (sea < 0.5) em(PT.DUST, 1 + z * 0.6 | 0, 0.9 * z, 2.4, b === 3 ? 0.95 : b === 1 ? 0.75 : 0.2); if (sea > 0.2) { em(PT.SPLASH, 6 + z * 3 | 0, 0.07 * z, 1.5); if (rand() < h * 20) em(PT.DUST, 1, 1.3 * z, 1.8, 0.95); }
  if (rand() < h * 2) S.magic.shake = Math.max(S.magic.shake, 0.22 * z * smooth(q.r * 9, q.r * 2, q.p.distanceTo(S.player.p)));
  if (rand() < h * (7 + z * 4)) { const a0 = rand() * TAU, y0 = rand() * 0.45 * q.param, r0 = q.r * (0.5 + 0.9 * y0 / q.param + rand() * 0.5), w0 = 5 / Math.sqrt(z), T0 = 1 + rand() * 0.6, up = 5 + z * 5; const at = t => V3(q.p.x + Math.cos(a0 + t * w0) * r0 * (1 + t * 0.2), q.p.y + y0 + t * up, q.p.z + Math.sin(a0 + t * w0) * r0 * (1 + t * 0.2)); S.magic.trail(at(0), { at, life: T0, k: 0.28, w: 0.03 + 0.02 * z, n: 24 }); }
}

/** One step of a tornado. P: the powers, q: its field, fn: the column that is drawn. */
export function twist(P, q, fn, h) {
  const S = P.s, g = S.ground; wander(S, q, fn, h); const W = q.whirl || S.whirl.open(q, 0, { lean: fn.lean }); if (q.cut) return; const st = S.sky.rainAt(q.p.x, q.p.z), volt = q.volt > 0 ? S.weave.surge(q, h) : 0; q.s = lerp(q.s, q.base + st * 18 + volt * 12, Math.min(1, h));
  if (S.clock.rate <= 0) return; const [sea, fire, bio] = gather(S, q, W, h), b = bio.indexOf(Math.max(...bio)); q.hot = damp(q.hot || 0, sea > 0.5 ? 0 : fire > 0.15 ? 1 : 0, fire > 0.15 ? 1.4 : 0.14, h); q.wet = damp(q.wet || 0, sea > 0.4 || q.soak > S.clock.t ? 1 : W.load.water, 1.5, h); fn.glow = q.hot > 0.05 ? q.hot : -(q.sea2 || 0); // below nought: it stands in water
  S.whirl.tint(W, _c); if (volt > 0.1) _c.set(0.34, 0.42, 0.62).multiplyScalar(1 + (rand() < 0.3 ? 1.5 * rand() : 0)); else if (q.hot > 0.25) _c.lerp(_v.set(1, 0.36, 0.06), q.hot); fn.col.lerp(_c, Math.min(1, h * 2)); fn.thick = damp(fn.thick ?? 0.55, clamp(0.5 + S.whirl.sum(W) * 0.6, 0.5, 1.15), 1.5, h);
  water(S, q, W, h, sea); dress(S, q, h, b, sea);
  if (W.load.snow > 0.15 && bio[3] < 0.5 && rand() < h * 8) { const a = rand() * TAU, r = rand() * q.r * 2; g.disc(q.p.x + Math.cos(a) * r, q.p.z + Math.sin(a) * r, q.r * 0.7 + 2, (i, f) => { g.snow[i] = Math.min(1, g.snow[i] + f * 0.25 * W.load.snow); }); }
  if (q.hot > 0.15) { for (let i = 0; i < 6; i++) { const a = rand() * TAU, r = q.r * (0.3 + rand() * 0.7); S.fx.emit(i < 4 ? PT.FLAME : PT.EMBER, _p.set(q.p.x + Math.cos(a) * r, q.p.y + rand() * 2, q.p.z + Math.sin(a) * r), _v.set(-Math.sin(a) * 9, 5 + rand() * 6, Math.cos(a) * 9), i < 4 ? 1.1 : 2.6, i < 4 ? 1.2 : 0.05); } S.R.light(_p.set(q.p.x, q.p.y + 4, q.p.z), 30, 16 * q.hot, 6 * q.hot, 1.2 * q.hot); if (rand() < h * 5) { const a = rand() * TAU; g.ignite(q.p.x + Math.cos(a) * q.r, q.p.z + Math.sin(a) * q.r, 0.4); } S.note('firenado'); }
  if (st > 0.3) S.note('supercell'); if (q.k > 0.4) { q.sc = (q.sc || 0) - h; if (q.sc < 0) { q.sc = 0.16; const z = Math.sqrt(q.r / 5); if (sea < 0.3 && b !== 3) S.earth.scour(q.p.x, q.p.z, q.r * 0.62, 0.55, (0.05 + 0.06 * z) * (b === 1 ? 1.6 : 1)); if (b === 3 && sea < 0.3) g.disc(q.p.x, q.p.z, q.r, (i, f) => { g.snow[i] *= 1 - 0.3 * f; }); } strip(S, q, W, h); wreck(P, S, q, W, h); if (q.r > 9 && rand() < 0.3) S.destroy.fracture.batter(q.p, q.r * 1.3, 8 + q.r * 0.8, V3(rand() - 0.5, 0.9, rand() - 0.5).normalize()); }
  if (q.life - q.age < q.fadeOut) S.whirl.drop(W, h * 1.4 / q.fadeOut * 2.2); S.audio?.tornado(q);
}
