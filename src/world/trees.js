// Procedural trees: crooked trunks and limbs as tubes, foliage as cards of painted leaf dabs.
import * as THREE from 'three';
import { rng, TAU, lerp, clamp, V3 } from '../core/util.js';
import { TILE } from '../render/textures.js';

/** Accumulates vertices. aD = sway weight, phase, hue jitter, kind (0 wood, 1 leaf, 2 bough). A leaf's normal is as long as the share of sky it sees. */
export class Mesher {
  constructor() { this.p = []; this.n = []; this.uv = []; this.d = []; this.i = []; }
  v(p, n, u, v, d) { this.p.push(p.x, p.y, p.z); this.n.push(n.x, n.y, n.z); this.uv.push(u, v); this.d.push(d[0], d[1], d[2], d[3]); return this.p.length / 3 - 1; }
  geom() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); g.setAttribute('aD', new THREE.Float32BufferAttribute(this.d, 4)); g.setIndex(this.i); return g;
  }
  tube(pts, rad, sides, d, flare) {
    let prev = null; const t = V3(), a = V3(1, 0, 0), b = V3(), n = V3(), q = V3(); let len = 0;
    pts.forEach((p, k) => {
      t.subVectors(pts[Math.min(k + 1, pts.length - 1)], pts[Math.max(k - 1, 0)]).normalize();
      a.addScaledVector(t, -a.dot(t)); if (a.lengthSq() < 1e-4) a.set(0, 0, 1).addScaledVector(t, -t.z); a.normalize(); b.crossVectors(t, a);
      if (k) len += p.distanceTo(pts[k - 1]); const ring = [];
      for (let s = 0; s <= sides; s++) {
        const an = s / sides * TAU; let r = rad[k]; if (flare) r *= flare(p.y, an);
        n.copy(a).multiplyScalar(Math.cos(an)).addScaledVector(b, Math.sin(an)); q.copy(p).addScaledVector(n, r);
        ring.push(this.v(q, n, s / sides * (rad[0] > 0.7 ? 2 * Math.round(rad[0] * 3) : Math.max(1, Math.round(rad[0] * 6))), len, typeof d === 'function' ? d(p) : d));
      }
      if (prev) for (let s = 0; s < sides; s++) this.i.push(prev[s], prev[s + 1], ring[s], ring[s], prev[s + 1], ring[s + 1]);
      prev = ring;
    });
  }
  card(c, x, y, tile, n, d, flipU = false) {
    const u0 = (tile % 4) / 4, v0 = (tile >> 2) / 4, e = 0.004, U = [u0 + e, u0 + 0.25 - e], W = [v0 + e, v0 + 0.25 - e]; if (flipU) U.reverse();
    const P = (sx, sy) => V3().copy(c).addScaledVector(x, sx).addScaledVector(y, sy);
    const a = this.v(P(-1, -1), n, U[0], W[1], d), b = this.v(P(1, -1), n, U[1], W[1], d), e2 = this.v(P(1, 1), n, U[1], W[0], d), f = this.v(P(-1, 1), n, U[0], W[0], d);
    this.i.push(a, b, e2, a, e2, f);
  }
}
const rdir = r => { const z = r.range(-1, 1), a = r() * TAU, s = Math.sqrt(1 - z * z); return V3(Math.cos(a) * s, z, Math.sin(a) * s); };

/** Skeleton first, so every level of detail comes from the same tree. */
function skeleton(kind, seed) {
  const r = rng(seed), wood = [], tufts = []; let H, R;
  const limb = (from, dir, len, rad, depth, o) => {
    const pts = [from.clone()], rs = [rad], n = o.segs || 5, d = dir.clone();
    for (let i = 1; i <= n; i++) { d.add(rdir(r).multiplyScalar(o.kink)); d.y += o.rise; d.normalize(); pts.push(pts[i - 1].clone().addScaledVector(d, len / n)); rs.push(rad * lerp(1, o.tip ?? 0.35, i / n)); }
    wood.push({ pts, rs, depth }); return { pts, rs, d };
  };
  if (kind === 'oak') {
    H = r.range(12, 16.5); R = r.range(0.42, 0.62); const lean = rdir(r).setY(0).multiplyScalar(0.10), pts = [V3(0, -0.5, 0)], rs = [R * 1.12]; let p = V3(), d = V3(lean.x, 1, lean.z).normalize();
    for (let i = 0; i <= 9; i++) { pts.push(p.clone()); rs.push(R * lerp(1, 0.36, i / 9)); d.add(rdir(r).multiplyScalar(0.11)).normalize(); d.y = Math.max(d.y, 0.8); p.addScaledVector(d, H * 0.72 / 9); }
    wood.push({ pts, rs, depth: 0, trunk: true }); const n = r.int(7, 9);
    for (let i = 0; i < n; i++) {
      const t = lerp(0.36, 1, i / (n - 1)), at = clamp(Math.round(t * 9) + 1, 1, pts.length - 1), a = i * 2.4 + r.range(-0.4, 0.4), up = lerp(0.35, 1.3, t), L = lerp(6.4, 3.4, t) * r.range(0.85, 1.2);
      const m = limb(pts[at], V3(Math.cos(a), up, Math.sin(a)).normalize(), L, R * lerp(0.46, 0.28, t), 1, { kink: 0.26, rise: lerp(0.10, 0.02, t), segs: 6, tip: 0.3 });
      for (let k = 0; k < 4; k++) { const j = 2 + k, s = limb(m.pts[Math.min(j, 6)], V3().copy(m.d).add(rdir(r).multiplyScalar(1.05)).normalize(), L * r.range(0.32, 0.55), m.rs[Math.min(j, 6)] * 0.6, 2, { kink: 0.3, rise: 0.05, segs: 3, tip: 0.25 }); tufts.push({ p: s.pts[3], s: r.range(1.25, 1.9) }, { p: s.pts[2], s: r.range(1.0, 1.5) }); }
      tufts.push({ p: m.pts[6], s: r.range(1.5, 2.2) });
    }
  } else if (kind === 'aspen') {
    H = r.range(13, 17); R = r.range(0.15, 0.21); const pts = [V3(0, -0.4, 0)], rs = [R * 1.2]; let p = V3(), d = V3(r.range(-0.04, 0.04), 1, r.range(-0.04, 0.04));
    for (let i = 0; i <= 8; i++) { pts.push(p.clone()); rs.push(R * lerp(1, 0.22, i / 8)); d.add(rdir(r).multiplyScalar(0.045)).normalize(); p.addScaledVector(d, H * 0.94 / 8); }
    wood.push({ pts, rs, depth: 0, trunk: true });
    for (let i = 0; i < 13; i++) { const t = lerp(0.42, 0.98, i / 12), at = clamp(Math.round(t * 8) + 1, 1, 9), a = i * 2.4, L = lerp(3.1, 1.2, t) * r.range(0.8, 1.2), m = limb(pts[at], V3(Math.cos(a), 0.85, Math.sin(a)).normalize(), L, R * 0.32, 1, { kink: 0.2, rise: 0.08, segs: 4, tip: 0.2 }); tufts.push({ p: m.pts[4], s: r.range(0.95, 1.45) }, { p: m.pts[3], s: r.range(0.9, 1.3) }, { p: m.pts[2], s: 0.9 }); }
  } else if (kind === 'snag') {
    H = r.range(6.5, 12.5); R = r.range(0.2, 0.34); const pts = [V3(0, -0.4, 0)], rs = [R * 1.3]; let p = V3(), d = V3(r.range(-0.13, 0.13), 1, r.range(-0.13, 0.13));
    for (let i = 0; i <= 7; i++) { pts.push(p.clone()); rs.push(i === 7 ? 0.02 : R * lerp(1, 0.5, i / 7)); d.add(rdir(r).multiplyScalar(0.04)).normalize(); p.addScaledVector(d, i === 6 ? 0.8 : H / 7); }
    wood.push({ pts, rs, depth: 0, trunk: true });
    for (let i = 0; i < 11; i++) { const at = r.int(2, 7), a = r() * TAU, long = r() < 0.3; limb(pts[at].clone().addScaledVector(V3(0, -1, 0), r() * 0.8), V3(Math.cos(a), r.range(-0.3, 0.45), Math.sin(a)).normalize(), long ? r.range(1.3, 2.6) : r.range(0.3, 0.8), R * 0.2, 1, { kink: 0.32, rise: long ? -0.08 : 0, segs: long ? 4 : 1, tip: 0.2 }); }
  } else if (kind === 'elder') {
    H = 13; R = 1.25; const pts = [V3(0, -0.8, 0)], rs = [R * 1.2]; let p = V3();
    for (let i = 0; i <= 5; i++) { pts.push(p.clone()); rs.push(R * lerp(1, 0.72, i / 5)); p = p.clone().add(V3(r.range(-0.14, 0.18), 0.92, r.range(-0.12, 0.12))); }
    wood.push({ pts, rs, depth: 0, trunk: true });
    const grow = (from, dir, len, rad, depth) => { const b = limb(from, dir, len, rad, depth, { kink: 0.62, rise: depth < 2 ? 0.0 : 0.12, segs: 5, tip: 0.5 }); if (depth >= 4) return; const n = depth < 2 ? 4 : 3; for (let k = 0; k < n; k++) { const j = 5 - (k % 4); grow(b.pts[j], V3().copy(b.d).multiplyScalar(0.55).add(rdir(r)).add(V3(0, 0.45, 0)).normalize(), len * r.range(0.5, 0.74), b.rs[j] * 0.72, depth + 1); } };
    for (let i = 0; i < 6; i++) { const a = i / 6 * TAU + r() * 0.5; grow(pts[i < 3 ? 5 : 6], V3(Math.cos(a), i % 2 ? 0.75 : 0.15, Math.sin(a)).normalize(), r.range(3.6, 5), R * 0.46, 1); }
  }
  const trunk = (n, bend, minY, tip) => { const pts = [V3(0, -0.6, 0)], rs = [R * 1.05]; let p = V3(), d = V3(r.range(-bend, bend), 1, r.range(-bend, bend)).normalize(); for (let i = 0; i <= n; i++) { pts.push(p.clone()); rs.push(R * lerp(1, tip, i / n)); d.add(rdir(r).multiplyScalar(bend)).normalize(); d.y = Math.max(d.y, minY); p.addScaledVector(d, H / n); } wood.push({ pts, rs, depth: 0, trunk: true }); return pts; };
  if (kind === 'titan') { // the giants of the brook: furrowed red bark, roots like knees
    H = r.range(26, 31); R = r.range(1.0, 1.25); const pts = trunk(10, 0.03, 0.96, 0.3);
    for (let i = 0; i < 17; i++) { const t = lerp(0.42, 0.99, i / 16), at = clamp(Math.round(t * 10) + 1, 1, 11), a = i * 2.4 + r() * 0.5, L = lerp(7.4, 2.6, t) * r.range(0.8, 1.15), m = limb(pts[at], V3(Math.cos(a), lerp(0.05, 0.5, t), Math.sin(a)).normalize(), L, R * lerp(0.24, 0.14, t), 1, { kink: 0.18, rise: 0.03, segs: 5, tip: 0.25 }); for (let k = 2; k < 6; k++) tufts.push({ p: m.pts[k].clone().add(V3(0, 0.3, 0)), s: r.range(1.3, 2.1), flat: 0.5 }); }
    for (let i = 0; i < 9; i++) { const a = i / 9 * TAU + r.range(-0.2, 0.2), L = r.range(2.2, 4.2), q = V3(Math.cos(a), 0, Math.sin(a)); const c = V3(-q.z, 0, q.x).multiplyScalar(r.range(-0.7, 0.7)); wood.push({ pts: [q.clone().multiplyScalar(R * 0.7).setY(1.1), q.clone().multiplyScalar(R * 1.45).setY(0.42), q.clone().multiplyScalar(R + L * 0.5).addScaledVector(c, 0.4).setY(0.14), q.clone().multiplyScalar(R + L).add(c).setY(-0.28)], rs: [R * 0.5, R * 0.34, R * 0.2, 0.05], depth: 1, root: true }); }
  } else if (kind === 'cypress') { // bald cypress: a skirt of buttresses, a high thin crown hung with moss
    H = r.range(17, 23); R = r.range(0.5, 0.72); const pts = trunk(9, 0.035, 0.95, 0.26), hang = [];
    for (let i = 0; i < 13; i++) { const t = lerp(0.46, 0.98, i / 12), at = clamp(Math.round(t * 9) + 1, 1, 10), a = i * 2.4 + r.range(-0.4, 0.4), L = lerp(5.4, 2.2, t) * r.range(0.75, 1.2), m = limb(pts[at], V3(Math.cos(a), lerp(0.12, 0.55, t), Math.sin(a)).normalize(), L, R * 0.26, 1, { kink: 0.24, rise: 0.0, segs: 5, tip: 0.25 }); for (let k = 2; k < 6; k++) { if (r() < 0.8) tufts.push({ p: m.pts[k].clone().add(V3(0, 0.25, 0)), s: r.range(0.9, 1.5), flat: 0.55 }); if (r() < 0.62) hang.push({ p: m.pts[k].clone(), L: r.range(1.3, 3.4), w: r.range(0.35, 0.75) }); } }
    for (let i = 0; i < 6; i++) { const a = i * 1.05 + r() * 0.6, q = V3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(r.range(1.5, 2.8)), h = r.range(0.35, 0.9); wood.push({ pts: [q.clone().setY(-0.6), q.clone().setY(h * 0.6), q.clone().setY(h)], rs: [0.17, 0.12, 0.05], depth: 1, root: true }); }
    return { H, R, wood, tufts, hang };
  } else if (kind === 'jungle') { // buttress roots, a wide crown, lianas to the ground
    H = r.range(17, 23); R = r.range(0.6, 0.85); const pts = trunk(8, 0.12, 0.84, 0.4), hang = [];
    for (let i = 0; i < 9; i++) { const t = lerp(0.5, 1, i / 8), at = clamp(Math.round(t * 8) + 1, 1, 9), a = i * 2.4 + r.range(-0.3, 0.3), L = lerp(8.2, 5, t) * r.range(0.85, 1.15), m = limb(pts[at], V3(Math.cos(a), lerp(0.4, 1.0, t), Math.sin(a)).normalize(), L, R * lerp(0.42, 0.3, t), 1, { kink: 0.28, rise: -0.02, segs: 6, tip: 0.3 }); for (let k = 0; k < 3; k++) { const s = limb(m.pts[3 + k], V3().copy(m.d).add(rdir(r).multiplyScalar(0.9)).normalize(), L * 0.42, m.rs[3 + k] * 0.6, 2, { kink: 0.3, rise: 0.04, segs: 3, tip: 0.25 }); tufts.push({ p: s.pts[3], s: r.range(1.7, 2.6), flat: 0.7 }); if (r() < 0.6) tufts.push({ p: s.pts[2], s: r.range(1.3, 1.9), flat: 0.7 }); } tufts.push({ p: m.pts[6], s: r.range(1.8, 2.6), flat: 0.7 });
      if (r() < 0.75) { const f = m.pts[r.int(3, 5)], g = f.clone().add(V3(r.range(-2, 2), 0, r.range(-2, 2))), sag = r.range(1, 3), low = r() < 0.5 ? r.range(0.5, 3) : f.y - r.range(1, 4), V = []; for (let k = 0; k <= 8; k++) { const q = k / 8; V.push(V3(lerp(f.x, g.x, q) + Math.sin(q * 9 + i) * 0.16, lerp(f.y, low, q) - Math.sin(q * Math.PI) * sag * 0.3, lerp(f.z, g.z, q) + Math.cos(q * 7 + i) * 0.16)); } wood.push({ pts: V, rs: V.map(() => 0.045), depth: 1, vine: true }); for (let k = 1; k < 8; k += 2) hang.push({ p: V[k], L: r.range(0.5, 1.1), w: 0.22, leaf: true }); } }
    return { H, R, wood, tufts, hang };
  } else if (kind === 'acacia') { // a flat green table on a forked stem
    H = r.range(6.4, 9); R = r.range(0.22, 0.33); const n = r.int(3, 4), base = [V3(0, -0.5, 0), V3(0, 0.1, 0), V3(r.range(-0.2, 0.2), H * 0.22, r.range(-0.2, 0.2))]; wood.push({ pts: base, rs: [R * 1.2, R, R * 0.85], depth: 0, trunk: true }); const W = H * r.range(0.55, 0.75);
    for (let i = 0; i < n; i++) { const a = i / n * TAU + r() * 0.7, m = limb(base[2], V3(Math.cos(a) * 0.75, 1, Math.sin(a) * 0.75).normalize(), H * 0.66, R * 0.62, 1, { kink: 0.12, rise: -0.05, segs: 5, tip: 0.45 }); for (let k = 0; k < 8; k++) { const b = a + r.range(-1.2, 1.2), s = limb(m.pts[4 + (k & 1)], V3(Math.cos(b), 0.26, Math.sin(b)).normalize(), W * r.range(0.45, 0.8), R * 0.26, 2, { kink: 0.16, rise: -0.03, segs: 4, tip: 0.2 }); for (const j of [1, 2, 3, 4]) tufts.push({ p: V3(s.pts[j].x, H * 0.93 + r.range(-0.24, 0.24) - Math.hypot(s.pts[j].x, s.pts[j].z) * 0.06, s.pts[j].z), s: r.range(1.15, 1.7), flat: 0.2 }); } }
  } else if (kind === 'wind') { // sea cypress: everything leans away from the sea
    H = r.range(7.5, 11); R = r.range(0.34, 0.5); const pts = [V3(0, -0.5, 0)], rs = [R * 1.15]; let p = V3(), d = V3(-0.3, 1, 0).normalize(); for (let i = 0; i <= 8; i++) { pts.push(p.clone()); rs.push(R * lerp(1, 0.4, i / 8)); d.add(V3(-0.075, 0, 0)).add(rdir(r).multiplyScalar(0.24)).normalize(); d.y = Math.max(d.y, 0.42); p.addScaledVector(d, H * 0.82 / 8); } wood.push({ pts, rs, depth: 0, trunk: true });
    for (let i = 0; i < 11; i++) { const t = lerp(0.38, 1, i / 10), at = clamp(Math.round(t * 8) + 1, 1, 9), a = Math.PI + r.range(-1.5, 1.5), L = lerp(4.6, 3, t) * r.range(0.8, 1.3), m = limb(pts[at], V3(Math.cos(a) * 1.0, 0.34, Math.sin(a)).normalize(), L, R * 0.42, 1, { kink: 0.3, rise: -0.02, segs: 5, tip: 0.3 }); for (let k = 2; k < 6; k++) { tufts.push({ p: m.pts[k].clone().add(V3(0, 0.35, 0)), s: r.range(1.0, 1.6), flat: 0.34 }); if (k > 3) tufts.push({ p: m.pts[k].clone().add(rdir(r).multiplyScalar(0.8)).add(V3(0, 0.3, 0)), s: r.range(0.8, 1.3), flat: 0.34 }); } }
  }
  return { H, R, wood, tufts };
}

function leafyLod(sk, lod, seed, tiles, per) {
  const r = rng(seed + 5), m = new Mesher(), step = [1, 2, 2][lod], grow = [1, 1.32, 1.26][lod], c = V3(0, sk.H * 0.68, 0);
  // how much of the crown lies between a leaf and the open sky: carried as the length of its normal
  const open = (q, n) => { const u = n.clone().add(V3(0, 0.7, 0)).normalize(); let w = 0; for (const t of sk.tufts) { const x = t.p.x - q.x, y = t.p.y - q.y, z = t.p.z - q.z, d = Math.hypot(x, y, z); if (d > 0.3 && d < 9) w += Math.max(0, (x * u.x + y * u.y + z * u.z) / d - 0.1) * Math.exp(-d / 2.4) * t.s; } return 0.22 + 0.78 * Math.exp(-w * 0.55); };
  for (let i = 0; i < sk.tufts.length; i += step) {
    const t = sk.tufts[i]; for (let k = 0; k < Math.max(1, per - lod); k++) {
      const o = rdir(r).multiplyScalar(t.s * 0.72); if (t.flat) o.y *= t.flat; const q = t.p.clone().add(o), n = q.clone().sub(c).multiplyScalar(V3(1, 0.8, 1).x).normalize().addScaledVector(rdir(r), 0.35).add(V3(0, 0.25, 0)).normalize();
      const x = rdir(r), y = V3().crossVectors(x, rdir(r)).normalize(), s = t.s * r.range(0.52, 0.8) * grow; m.card(q, x.multiplyScalar(s), y.multiplyScalar(s), lod > 1 ? TILE.BUSH : r.pick(tiles), n.multiplyScalar(open(q, n)), [q.y / sk.H, r() * 6.28, r(), 1], r() < 0.5);
    }
  }
  // moss and creepers: long cards that hang straight down and swing
  if (sk.hang) for (let i = 0; i < sk.hang.length; i += step) { const h = sk.hang[i], a = r() * TAU, n = V3(Math.cos(a), 0.2, Math.sin(a)).normalize(), wd = h.w * grow; for (let k = 0; k < (lod ? 1 : 2); k++) { const b = a + k * 1.5; m.card(V3(h.p.x, h.p.y - h.L * 0.48, h.p.z), V3(Math.cos(b) * wd, 0, Math.sin(b) * wd), V3(0, h.L * 0.5, 0), h.leaf ? TILE.BUSH : TILE.MOSS, n, [h.p.y / sk.H, r() * 6.28, r(), h.leaf ? 1 : 3], r() < 0.5); } }
  return m.geom();
}

export function buildTree(kind, seed) {
  if (kind === 'pine' || kind === 'sapling') return buildPine(kind, seed);
  if (kind === 'bush') return buildBush(seed);
  if (kind === 'sage') return buildBush(seed, 0.8); if (kind === 'cactus') return buildCactus(seed); if (kind === 'treefern') return buildFern(seed); if (kind === 'reeds') return buildReeds(seed); if (kind === 'brom') return buildReeds(seed, true);
  const sk = skeleton(kind, seed), r = rng(seed + 99), lobes = r.int(4, 6), ph = r() * TAU;
  const flare = kind === 'aspen' || kind === 'acacia' ? null : kind === 'cypress' || kind === 'jungle' ? (y, a) => { const e = Math.exp(-Math.max(y, 0) / (sk.R * (kind === 'jungle' ? 2.6 : 3.4))), f = Math.pow(0.5 + 0.5 * Math.cos(a * (lobes + 2) + ph + 0.4 * Math.sin(y)), 1.6); return 1 + e * (0.35 + (kind === 'jungle' ? 2.6 : 1.5) * f) + 0.09 * Math.sin(a * (lobes + 2) + ph) * (1 - e); } : kind === 'titan' ? (y, a) => { const e = Math.exp(-Math.max(y, 0) / (sk.R * 1.5)); return 1 + e * (0.5 + 0.5 * Math.pow(0.5 + 0.5 * Math.cos(a * 9 + ph), 1.4)) + 0.05 * Math.sin(a * 11 + y * 0.6) + 0.03 * Math.sin(a * 17 - y); } : (y, a) => { const e = Math.exp(-Math.max(y, 0) / (sk.R * 1.7)); return 1 + e * (0.75 + 0.55 * Math.cos(a * lobes + ph)) + 0.05 * Math.sin(a * 3 + y * 2); };
  const wood = [0, 1, 2, 3].map(l => { const m = new Mesher(); if (l === 3) { for (const w of sk.wood) if (w.trunk || !sk.tufts.length && w.depth < 2) { const e = w.pts.length - 1, P = [0, Math.round(e / 2), e]; m.tube(P.map(i => w.pts[i]), P.map(i => w.rs[i]), 4, [0, 0, 0, 0], null); } return m.geom(); } for (const w of sk.wood) { if (w.depth > [9, 2, 1][l] && kind !== 'elder' || l === 2 && (w.vine || w.root)) continue; if (kind === 'elder' && w.depth > [9, 4, 3][l]) continue; const sides = Math.max(3, [w.trunk ? (flare && kind !== 'oak' && kind !== 'snag' && kind !== 'elder' && kind !== 'wind' ? 26 : 14) : w.vine ? 3 : 7, w.trunk ? (kind === 'cypress' || kind === 'jungle' || kind === 'titan' ? 12 : 8) : w.vine ? 3 : 4, w.trunk ? 6 : 3][l] - (w.depth > 2 ? 2 : 0)); let pts = w.pts, rs = w.rs; if ((l === 0 && w.trunk && ['cypress', 'jungle', 'titan'].includes(kind))) { const P = [], Q = []; for (let i = 0; i < pts.length; i++) { P.push(pts[i]); Q.push(rs[i]); if (i > 0 && i < 4 && i < pts.length - 1) for (const t of [0.33, 0.66]) { P.push(pts[i].clone().lerp(pts[i + 1], t)); Q.push(lerp(rs[i], rs[i + 1], t)); } } pts = P; rs = Q; } if (l === 2 && pts.length > 5) { pts = pts.filter((_, i) => i % 2 === 0 || i === w.pts.length - 1); rs = rs.filter((_, i) => i % 2 === 0 || i === w.rs.length - 1); } m.tube(pts, rs, sides, p => [w.root ? 0 : clamp(p.y / sk.H), w.root ? 0 : w.depth, r(), 0], w.trunk ? flare : null); } return m.geom(); });
  const leaves = sk.tufts.length ? [0, 1, 2].map(l => leafyLod(sk, l, seed, kind === 'oak' ? [TILE.MAPLE, TILE.MAPLE2] : kind === 'aspen' || kind === 'jungle' ? [TILE.ASPEN] : [TILE.BUSH], kind === 'jungle' ? 5 : 4)) : null;
  return { kind, H: sk.H, R: sk.R, wood, leaves, spread: { oak: 7, elder: 9, titan: 8, cypress: 6, jungle: 10, acacia: 6.5, wind: 7 }[kind] || 3 };
}

function buildPine(kind, seed) {
  const r = rng(seed), small = kind === 'sapling', H = small ? r.range(1.7, 2.6) : r.range(12, 20), R = small ? 0.05 : r.range(0.2, 0.32), L0 = small ? 0.85 : r.range(2.5, 3.5), start = small ? 0.12 : r.range(0.12, 0.26), wob = r.range(-0.3, 0.3), rows = small ? 7 : Math.round(H * 1.05);
  const B = []; for (let i = 0; i < rows; i++) { const t = i / rows, k = small ? 6 : Math.round(lerp(8, 4, t)); for (let j = 0; j < k; j++) B.push({ y: lerp(start, 0.985, t) * H + r.range(-0.2, 0.2) * H / rows, a: j / k * TAU + i * 1.1 + r.range(-0.2, 0.2), L: L0 * Math.pow(1 - t, 0.82) * r.range(0.74, 1.12) + H * 0.018, droop: lerp(0.42, -0.25, t) + r.range(-0.1, 0.1), h: r() }); }
  const trunk = l => { const m = new Mesher(), n = [6, 4, 2][l], pts = [V3(0, -0.4, 0)], rs = [R * 1.35]; for (let i = 0; i <= n; i++) { const t = i / n; pts.push(V3(Math.sin(t * 2.2) * wob, t * H, 0)); rs.push(Math.max(0.012, R * (1 - t * 0.94))); } m.tube(pts, rs, [9, 6, 4][l], p => [clamp(p.y / H), 0, 0.5, 0], y => 1 + 0.45 * Math.exp(-Math.max(y, 0) / (R * 2))); if (!small && l < 2) for (let i = 0; i < 7; i++) { const a = r() * TAU, y = r.range(0.06, start + 0.05) * H; m.tube([V3(0, y, 0), V3(Math.cos(a) * r.range(0.5, 1.1), y - 0.12, Math.sin(a) * r.range(0.5, 1.1))], [0.035, 0.01], 3, [y / H, 1, 0.5, 0]); } return m.geom(); };
  // A bough is a spine with sprays: one at the tip and pairs down its sides, each sagging on its own.
  const u0 = (TILE.BOUGH % 4) / 4, v0 = (TILE.BOUGH >> 2) / 4, spray = (m, o, dir, side, len, w, sag, n, d, two) => {
    const V = (t, k, nn) => m.v(o.clone().addScaledVector(dir, len * t).addScaledVector(side, w * k).add(V3(0, -sag * t * t - Math.abs(k) * w * 0.45, 0)), nn, u0 + 0.004 + t * 0.242, v0 + 0.125 + k * 0.121, d), nl = n.clone().addScaledVector(side, -0.5).normalize(), nr = n.clone().addScaledVector(side, 0.5).normalize(), q = (two ? [0, 0.55, 1] : [0, 1]).map(t => [V(t, -1, nl), V(t, 0, n), V(t, 1, nr)]); for (let k = 0; k + 1 < q.length; k++) for (let j = 0; j < 2; j++) m.i.push(q[k][j], q[k + 1][j], q[k][j + 1], q[k][j + 1], q[k + 1][j], q[k + 1][j + 1]);
  };
  const leaf = l => {
    const m = new Mesher(), step = [1, 2, 3][l], g = [0.9, 1.25, 1.6][l], q = rng(seed + 5);
    for (let i = 0; i < B.length; i += step) {
      const b = B[i], c = Math.cos(b.a), s = Math.sin(b.a), out = V3(c, -b.droop, s).normalize(), side = V3(-s, 0, c), w = Math.max(b.L * 0.4, H * 0.02) * g, o = V3(Math.sin(b.y / H * 2.2) * wob, b.y, 0), n = V3(c * 0.75, 0.62, s * 0.75).normalize(), d = t => [b.y / H, b.a, clamp(b.h * 0.6 + t * 0.4), 2];
      if (l) { spray(m, o, out, side, b.L, w, b.L * 0.16, n, d(0.5), l < 2); continue; }
      const along = t => o.clone().addScaledVector(out, b.L * t).add(V3(0, -b.L * 0.2 * t * t, 0)), N = small ? 1 : b.L > 1.6 ? 3 : 2; spray(m, along(0.38), out.clone().add(V3(0, -0.12, 0)).normalize(), side, b.L * 0.66, w * 0.6, b.L * 0.12, n, d(1), true); spray(m, along(0), out, side, b.L * 0.6, w * 0.42, b.L * 0.03, n, d(0.1), false);
      for (let k = 0; k < N; k++) for (const e of [-1, 1]) { const t = lerp(0.14, 0.62, (k + 0.5) / N) + q.range(-0.05, 0.05), an = q.range(0.72, 1.05) * e, dir = out.clone().multiplyScalar(Math.cos(an)).addScaledVector(side, Math.sin(an)).add(V3(0, -0.22 - q() * 0.12, 0)).normalize(), sd = V3(-dir.z, 0, dir.x).normalize(), L = b.L * lerp(0.62, 0.40, t) * q.range(0.85, 1.15); spray(m, along(t), dir, sd, L, L * 0.42, L * 0.22, n.clone().addScaledVector(side, e * 0.4).normalize(), d(0.35 + q() * 0.4), false); }
    }
    const th = small ? 0.35 : 1.1; for (const a of [0, 1.05, 2.1]) m.card(V3(Math.sin(2.2) * wob, H - th * 0.55, 0), V3(Math.cos(a) * th * 0.5, 0, Math.sin(a) * th * 0.5), V3(0, th, 0), TILE.TIP, V3(0, 1, 0), [1, 0, 0.5, 2]);
    return m.geom();
  };
  return { kind, H, R, wood: [0, 1, 2].map(trunk), leaves: [0, 1, 2].map(leaf), spread: L0 };
}

/** Prickly pear: paddles growing out of the rims of older paddles. */
function buildCactus(seed) {
  const r = rng(seed), H = 1.25, pads = [], grow = (p, up, s, d) => { const a = r() * TAU, n = V3(Math.cos(a), r.range(-0.15, 0.15), Math.sin(a)).normalize(), c = p.clone().addScaledVector(up, s * 0.92); pads.push({ c, up, n, s }); if (d) for (let i = 0; i < r.int(1, 3); i++) { const side = V3().crossVectors(up, n).normalize(), an = r.range(-1.05, 1.05), u = up.clone().multiplyScalar(Math.cos(an)).addScaledVector(side, Math.sin(an)).normalize(); u.y = Math.max(u.y, 0.25); grow(c.clone().addScaledVector(up.clone().multiplyScalar(Math.cos(an)).addScaledVector(side, Math.sin(an) * 0.8), s * 0.85), u.normalize(), s * r.range(0.68, 0.9), d - 1); } };
  for (let i = 0; i < 4; i++) { const a = i / 4 * TAU + r(); grow(V3(Math.cos(a) * 0.2, -0.05, Math.sin(a) * 0.2), V3(Math.cos(a) * 0.35, 1, Math.sin(a) * 0.35).normalize(), r.range(0.2, 0.27), 2); }
  const mk = l => { const m = new Mesher(), S = [10, 7, 5][l]; for (const [i, q] of pads.entries()) { if (l === 2 && i % 2) continue; const x = V3().crossVectors(q.up, q.n).normalize(), at = (a, w) => q.c.clone().addScaledVector(x, Math.cos(a) * q.s * 0.72 * w).addScaledVector(q.up, Math.sin(a) * q.s * w), hu = r(); for (const s of [1, -1]) { const d = [0, 0, hu, 0], c0 = m.v(q.c.clone().addScaledVector(q.n, s * q.s * 0.2), q.n.clone().multiplyScalar(s), 0.5, 0.5, d), rg = []; for (let k = 0; k <= S; k++) { const a = k / S * TAU, n = q.n.clone().multiplyScalar(s * 0.55).addScaledVector(x, Math.cos(a)).addScaledVector(q.up, Math.sin(a)).normalize(); rg.push(m.v(at(a, 1), n, 0.5 + Math.cos(a) * 0.5, 0.5 + Math.sin(a) * 0.5, d)); } for (let k = 0; k < S; k++) s > 0 ? m.i.push(c0, rg[k], rg[k + 1]) : m.i.push(c0, rg[k + 1], rg[k]); } } return m.geom(); };
  return { kind: 'cactus', H, R: 0.2, wood: [0, 1, 2].map(mk), leaves: null, spread: 1.1 };
}
/** Tree fern: a fibrous post and a whorl of arching fronds. */
function buildFern(seed) {
  const r = rng(seed), H = r.range(3.2, 5), R = 0.13, F = []; const top = V3(r.range(-0.4, 0.4), H, r.range(-0.4, 0.4)); for (let i = 0; i < 24; i++) F.push({ a: i * 2.4 + r.range(-0.2, 0.2), up: lerp(1.25, -0.55, i / 23), L: r.range(2.3, 3.3) * (i < 4 ? 0.7 : 1), h: i > 19 ? 1 : r() * 0.8 });
  const stem = l => { const m = new Mesher(); m.tube([V3(0, -0.3, 0), V3(0, 0, 0), V3(top.x * 0.4, H * 0.5, top.z * 0.4), top], [R * 1.7, R * 1.4, R, R * 1.1], [8, 5, 4][l], p => [clamp(p.y / H), 0, 0.5, 0]); return m.geom(); };
  const leaf = l => { const m = new Mesher(), u0 = (TILE.FROND % 4) / 4, v0 = (TILE.FROND >> 2) / 4, S = [6, 4, 2][l]; for (let i = 0; i < F.length; i++) { if (l === 2 && i % 4 === 3) continue; const f = F[i], c = Math.cos(f.a), s = Math.sin(f.a), side = V3(-s, 0, c), W = f.L * 0.2 * [1, 1.1, 1.15][l], q = []; for (let k = 0; k <= S; k++) { const t = k / S, y = f.up * f.L * 0.62 * t - f.L * 0.72 * t * t, o = f.L * (t * 0.92 - 0.12 * t * t * f.up), P = V3(top.x + c * o, top.y + y, top.z + s * o), n = V3(-c * (f.up * 0.5 - t) * 0.8, 1, -s * (f.up * 0.5 - t) * 0.8).normalize(); q.push([-1, 0, 1].map(e => m.v(P.clone().addScaledVector(side, W * e).add(V3(0, -Math.abs(e) * W * 0.35, 0)), n.clone().addScaledVector(side, e * 0.4).normalize(), u0 + 0.004 + t * 0.242, v0 + 0.125 + e * 0.121, [clamp(0.6 + t * 0.4), f.a, f.h, 1]))); } for (let k = 0; k < S; k++) for (let j = 0; j < 2; j++) m.i.push(q[k][j], q[k + 1][j], q[k][j + 1], q[k][j + 1], q[k + 1][j], q[k + 1][j + 1]); } return m.geom(); };
  return { kind: 'treefern', H, R, wood: [0, 1, 2].map(stem), leaves: [0, 1, 2].map(leaf), spread: 2.7 };
}
/** Clumps drawn as crossed cards: cattails in the mere, bromeliads under the jungle. */
function buildReeds(seed, brom) {
  const r = rng(seed), H = brom ? 0.95 : 1.9, stem = () => { const m = new Mesher(); m.tube([V3(0, -0.2, 0), V3(0, 0.1, 0)], [0.02, 0.01], 3, [0, 0, 0.5, 0]); return m.geom(); };
  const leaf = l => { const m = new Mesher(), n = brom ? [3, 2, 1][l] : [6, 4, 2][l]; for (let i = 0; i < n; i++) { const a = i / n * Math.PI + r() * 0.3, o = brom ? 0 : 0.42, c = V3(r.range(-o, o), 0, r.range(-o, o)), h = H * r.range(0.8, 1.1), w = h * (brom ? 0.5 : 0.42), t = brom ? TILE.BROM : TILE.REED, u0 = (t % 4) / 4, v0 = (t >> 2) / 4, x = V3(Math.cos(a) * w, 0, Math.sin(a) * w), hu = r(), nn = V3(-Math.sin(a) * 0.4, 1, Math.cos(a) * 0.4).normalize(), P = (e, y) => m.v(c.clone().addScaledVector(x, e).setY(y * h - 0.12), nn, u0 + 0.125 + e * 0.12, v0 + 0.246 - y * 0.24, [y, a, hu, brom ? 4 : 1]); const q = [P(-1, 0), P(1, 0), P(1, 1), P(-1, 1)]; m.i.push(q[0], q[1], q[2], q[0], q[2], q[3]); } return m.geom(); };
  return { kind: brom ? 'brom' : 'reeds', H, R: 0.03, wood: [0, 1, 2].map(stem), leaves: [0, 1, 2].map(leaf), spread: 0.9 };
}

/** Six-sided basalt column with a broken top. */
export function buildColumn(seed) {
  const r = rng(seed), m = new Mesher(), n = 6, tilt = V3(r.range(-0.12, 0.12), 0, r.range(-0.12, 0.12)), A = []; for (let i = 0; i < n; i++) A.push(i / n * TAU + r.range(-0.12, 0.12)); const R = A.map(() => r.range(0.92, 1.05)), hull = [];
  const P = (i, y) => V3(Math.cos(A[i]) * R[i], y, Math.sin(A[i]) * R[i]), top = i => { const p = P(i, 1); p.y += p.x * tilt.x + p.z * tilt.z; return p; }, cT = V3(0, 1, 0), d = [0, 0, 0, 0];
  for (let i = 0; i < n; i++) { const j = (i + 1) % n, a = P(i, -1), b = P(j, -1), c = top(j), e = top(i), nn = V3((a.x + b.x) / 2, 0, (a.z + b.z) / 2).normalize(), bev = (p, q) => { const o = p.clone(); o.x *= 0.95; o.z *= 0.95; o.y += q; return o; }, k = [m.v(b, nn, 0, 0, d), m.v(a, nn, 0, 0, d), m.v(e, nn, 0, 0, d), m.v(c, nn, 0, 0, d)]; m.i.push(k[0], k[1], k[2], k[0], k[2], k[3]); const n2 = nn.clone().add(V3(0, 1, 0)).normalize(), u = [m.v(c, n2, 0, 0, d), m.v(e, n2, 0, 0, d), m.v(bev(e, 0.012), n2, 0, 0, d), m.v(bev(c, 0.012), n2, 0, 0, d)]; m.i.push(u[0], u[1], u[2], u[0], u[2], u[3]); const up = V3(-tilt.x, 1, -tilt.z).normalize(), t = [m.v(cT.clone().setY(1.012), up, 0, 0, d), m.v(bev(c, 0.012), up, 0, 0, d), m.v(bev(e, 0.012), up, 0, 0, d)]; m.i.push(t[0], t[1], t[2]); hull.push(a.x, a.y, a.z, e.x, e.y, e.z); }
  return { geom: m.geom(), hull: new Float32Array(hull) };
}

function buildBush(seed, flat = 1) {
  const r = rng(seed), H = 1.3, stem = l => { const m = new Mesher(); for (let i = 0; i < [6, 3, 1][l]; i++) { const a = r() * TAU; m.tube([V3(0, -0.1, 0), V3(Math.cos(a) * 0.35, 0.5, Math.sin(a) * 0.35), V3(Math.cos(a) * 0.6, 1, Math.sin(a) * 0.6)], [0.035, 0.025, 0.01], 4, p => [p.y / H, 1, 0.5, 0]); } return m.geom(); };
  const leaf = l => { const m = new Mesher(); for (let i = 0; i < [96, 34, 13][l]; i++) { const d = rdir(r); d.y = Math.abs(d.y) * 0.95 + 0.05; const e = r.range(0.62, 1), c = V3(d.x * 1.0, d.y * 0.95 + 0.12, d.z * 1.0).multiplyScalar(e), s = r.range(0.22, 0.34) * [1, 1.5, 2.1][l], x = rdir(r), y = V3().crossVectors(x, rdir(r)).normalize(); c.y *= flat; m.card(c, x.multiplyScalar(s), y.multiplyScalar(s), TILE.BUSH, d.clone().add(V3(0, 0.3, 0)).normalize().multiplyScalar(lerp(0.4, 1, (e - 0.62) / 0.38) * lerp(0.6, 1, d.y)), [clamp(c.y / H), r() * 6, r(), 1]); } return m.geom(); };
  return { kind: flat < 1 ? 'sage' : 'bush', H, R: 0.05, wood: [0, 1, 2].map(stem), leaves: [0, 1, 2].map(leaf), spread: 1.1 };
}

/** Boulders: a sphere cut by random planes with softened edges. Returns geometry plus hull points for physics. */
export function buildRock(seed, detail = 3, flat = 0.75) {
  const r = rng(seed), planes = []; for (let i = 0; i < 13; i++) { const n = rdir(r); planes.push([n, r.range(0.62, 0.96)]); } planes.push([V3(0, 1, 0).addScaledVector(rdir(r), 0.25).normalize(), r.range(0.5, 0.72)]);
  const rad = d => { let s = 0; const k = 30; for (const [n, h] of planes) { const c = d.dot(n); if (c > 0.05) s += Math.exp(-k * h / c); } const m = -Math.log(s + Math.exp(-k * 1.08)) / k; return m * (1 + 0.014 * Math.sin(d.x * 17 + seed) * Math.sin(d.y * 15) * Math.sin(d.z * 19)); };
  const sc = V3(r.range(0.85, 1.2), flat * r.range(0.8, 1.1), r.range(0.85, 1.2)), at = d => V3().copy(d).multiplyScalar(rad(d)).multiply(sc);
  const base = new THREE.IcosahedronGeometry(1, detail === 3 ? 7 : detail === 2 ? 4 : 2), P = base.attributes.position, m = new Mesher(), key = new Map(), idx = [], d = V3(), e = 0.012;
  for (let i = 0; i < P.count; i++) {
    d.fromBufferAttribute(P, i).normalize(); const k = d.toArray().map(x => Math.round(x * 5000)).join(); let j = key.get(k);
    if (j === undefined) { const p = at(d), t = V3(-d.z, 0, d.x); if (t.lengthSq() < 1e-5) t.set(1, 0, 0); t.normalize(); const b = V3().crossVectors(d, t), a1 = at(d.clone().addScaledVector(t, e).normalize()).sub(p), b1 = at(d.clone().addScaledVector(b, e).normalize()).sub(p), n = V3().crossVectors(a1, b1).normalize(); if (n.dot(d) < 0) n.negate(); j = m.v(p, n, 0, 0, [0, 0, 0, 0]); key.set(k, j); }
    idx.push(j);
  }
  m.i = idx; const hull = []; for (const v of new THREE.IcosahedronGeometry(1, 1).attributes.position.array.reduce((a, _, i, s) => (i % 3 ? a : (a.push([s[i], s[i + 1], s[i + 2]]), a)), [])) { const p = at(d.set(...v).normalize()); hull.push(p.x, p.y, p.z); }
  return { geom: m.geom(), hull: new Float32Array(hull) };
}
