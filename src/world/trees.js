// Procedural trees: crooked trunks and limbs as tubes, foliage as cards of painted leaf dabs.
import * as THREE from 'three';
import { rng, TAU, lerp, clamp, V3 } from '../core/util.js';
import { TILE } from '../render/textures.js';

/** Accumulates vertices. aD = sway weight, phase, hue jitter, kind (0 wood, 1 leaf, 2 bough). */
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
        ring.push(this.v(q, n, s / sides * Math.max(1, Math.round(rad[0] * 6)), len, typeof d === 'function' ? d(p) : d));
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
  return { H, R, wood, tufts };
}

function leafyLod(sk, lod, seed, tiles, per) {
  const r = rng(seed + 5), m = new Mesher(), step = [1, 2, 4][lod], grow = [1, 1.32, 1.8][lod], c = V3(0, sk.H * 0.68, 0);
  for (let i = 0; i < sk.tufts.length; i += step) {
    const t = sk.tufts[i]; for (let k = 0; k < Math.max(1, per - lod); k++) {
      const o = rdir(r).multiplyScalar(t.s * 0.72), q = t.p.clone().add(o), n = q.clone().sub(c).multiplyScalar(V3(1, 0.8, 1).x).normalize().addScaledVector(rdir(r), 0.35).add(V3(0, 0.25, 0)).normalize();
      const x = rdir(r), y = V3().crossVectors(x, rdir(r)).normalize(), s = t.s * r.range(0.52, 0.8) * grow; m.card(q, x.multiplyScalar(s), y.multiplyScalar(s), r.pick(tiles), n, [q.y / sk.H, r() * 6.28, r(), 1], r() < 0.5);
    }
  }
  return m.geom();
}

export function buildTree(kind, seed) {
  if (kind === 'pine' || kind === 'sapling') return buildPine(kind, seed);
  if (kind === 'bush') return buildBush(seed);
  const sk = skeleton(kind, seed), r = rng(seed + 99), lobes = r.int(4, 6), ph = r() * TAU;
  const flare = kind === 'aspen' ? null : (y, a) => { const e = Math.exp(-Math.max(y, 0) / (sk.R * 1.7)); return 1 + e * (0.75 + 0.55 * Math.cos(a * lobes + ph)) + 0.05 * Math.sin(a * 3 + y * 2); };
  const wood = [0, 1, 2].map(l => { const m = new Mesher(); for (const w of sk.wood) { if (w.depth > [9, 2, 1][l] && kind !== 'elder') continue; if (kind === 'elder' && w.depth > [9, 4, 3][l]) continue; const sides = Math.max(3, [w.trunk ? 14 : 7, w.trunk ? 8 : 4, w.trunk ? 5 : 3][l] - (w.depth > 2 ? 2 : 0)); let pts = w.pts, rs = w.rs; if (l === 2 && pts.length > 5) { pts = pts.filter((_, i) => i % 2 === 0 || i === w.pts.length - 1); rs = rs.filter((_, i) => i % 2 === 0 || i === w.rs.length - 1); } m.tube(pts, rs, sides, p => [clamp(p.y / sk.H), w.depth, r(), 0], w.trunk ? flare : null); } return m.geom(); });
  const leaves = sk.tufts.length ? [0, 1, 2].map(l => leafyLod(sk, l, seed, kind === 'oak' ? [TILE.MAPLE, TILE.MAPLE2] : [TILE.ASPEN], kind === 'oak' ? 4 : 4)) : null;
  return { kind, H: sk.H, R: sk.R, wood, leaves, spread: kind === 'oak' ? 7 : kind === 'elder' ? 9 : 3 };
}

function buildPine(kind, seed) {
  const r = rng(seed), small = kind === 'sapling', H = small ? r.range(1.7, 2.6) : r.range(12, 20), R = small ? 0.05 : r.range(0.2, 0.32), L0 = small ? 0.85 : r.range(2.5, 3.5), start = small ? 0.12 : r.range(0.12, 0.26), wob = r.range(-0.3, 0.3), rows = small ? 7 : Math.round(H * 1.05);
  const B = []; for (let i = 0; i < rows; i++) { const t = i / rows, k = small ? 6 : Math.round(lerp(8, 4, t)); for (let j = 0; j < k; j++) B.push({ y: lerp(start, 0.985, t) * H + r.range(-0.2, 0.2) * H / rows, a: j / k * TAU + i * 1.1 + r.range(-0.2, 0.2), L: L0 * Math.pow(1 - t, 0.82) * r.range(0.74, 1.12) + H * 0.018, droop: lerp(0.42, -0.25, t) + r.range(-0.1, 0.1), h: r() }); }
  const trunk = l => { const m = new Mesher(), n = [6, 4, 2][l], pts = [V3(0, -0.4, 0)], rs = [R * 1.35]; for (let i = 0; i <= n; i++) { const t = i / n; pts.push(V3(Math.sin(t * 2.2) * wob, t * H, 0)); rs.push(Math.max(0.012, R * (1 - t * 0.94))); } m.tube(pts, rs, [9, 6, 4][l], p => [clamp(p.y / H), 0, 0.5, 0], y => 1 + 0.45 * Math.exp(-Math.max(y, 0) / (R * 2))); if (!small && l < 2) for (let i = 0; i < 7; i++) { const a = r() * TAU, y = r.range(0.06, start + 0.05) * H; m.tube([V3(0, y, 0), V3(Math.cos(a) * r.range(0.5, 1.1), y - 0.12, Math.sin(a) * r.range(0.5, 1.1))], [0.035, 0.01], 3, [y / H, 1, 0.5, 0]); } return m.geom(); };
  const leaf = l => {
    const m = new Mesher(), step = [1, 2, 3][l], g = [1, 1.3, 1.62][l];
    for (let i = 0; i < B.length; i += step) {
      const b = B[i], c = Math.cos(b.a), s = Math.sin(b.a), out = V3(c, -b.droop, s).normalize(), side = V3(-s, 0, c), w = Math.max(b.L * 0.46, H * 0.02) * g, bx = Math.sin(b.y / H * 2.2) * wob, o = V3(bx, b.y, 0), n = V3(c * 0.75, 0.62, s * 0.75).normalize(), d = [b.y / H, b.a, b.h, 2];
      // two hinged quads so each bough sags at the tip, tented so it reads from the side
      const u0 = (TILE.BOUGH % 4) / 4, v0 = (TILE.BOUGH >> 2) / 4, P = (t, k) => o.clone().addScaledVector(out, b.L * t).addScaledVector(side, w * k).add(V3(0, -b.L * 0.16 * t * t - Math.abs(k) * w * 0.42, 0)), V = (t, k, nn) => m.v(P(t, k), nn, u0 + 0.004 + t * 0.242, v0 + 0.125 + k * 0.121, d);
      const nl = n.clone().addScaledVector(side, -0.45).normalize(), nr = n.clone().addScaledVector(side, 0.45).normalize();
      if (l < 2) { const q = [0, 0.55, 1].map(t => [V(t, -1, nl), V(t, 0, n), V(t, 1, nr)]); for (let k = 0; k < 2; k++) for (let j = 0; j < 2; j++) m.i.push(q[k][j], q[k + 1][j], q[k][j + 1], q[k][j + 1], q[k + 1][j], q[k + 1][j + 1]); }
      else { const q = [0, 1].map(t => [V(t, -1, nl), V(t, 0, n), V(t, 1, nr)]); for (let j = 0; j < 2; j++) m.i.push(q[0][j], q[1][j], q[0][j + 1], q[0][j + 1], q[1][j], q[1][j + 1]); }
    }
    const th = small ? 0.35 : 1.1; for (const a of [0, 1.05, 2.1]) m.card(V3(Math.sin(2.2) * wob, H - th * 0.55, 0), V3(Math.cos(a) * th * 0.5, 0, Math.sin(a) * th * 0.5), V3(0, th, 0), TILE.TIP, V3(0, 1, 0), [1, 0, 0.5, 2]);
    return m.geom();
  };
  return { kind, H, R, wood: [0, 1, 2].map(trunk), leaves: [0, 1, 2].map(leaf), spread: L0 };
}

function buildBush(seed) {
  const r = rng(seed), H = 1.3, stem = l => { const m = new Mesher(); for (let i = 0; i < [6, 3, 1][l]; i++) { const a = r() * TAU; m.tube([V3(0, -0.1, 0), V3(Math.cos(a) * 0.35, 0.5, Math.sin(a) * 0.35), V3(Math.cos(a) * 0.6, 1, Math.sin(a) * 0.6)], [0.035, 0.025, 0.01], 4, p => [p.y / H, 1, 0.5, 0]); } return m.geom(); };
  const leaf = l => { const m = new Mesher(); for (let i = 0; i < [54, 26, 12][l]; i++) { const d = rdir(r); d.y = Math.abs(d.y) * 0.95 + 0.05; const c = V3(d.x * 1.0, d.y * 0.95 + 0.12, d.z * 1.0).multiplyScalar(r.range(0.62, 1)), s = r.range(0.24, 0.38) * [1, 1.4, 2][l], x = rdir(r), y = V3().crossVectors(x, rdir(r)).normalize(); m.card(c, x.multiplyScalar(s), y.multiplyScalar(s), TILE.BUSH, d.clone().add(V3(0, 0.3, 0)).normalize(), [clamp(c.y / H), r() * 6, r(), 1]); } return m.geom(); };
  return { kind: 'bush', H, R: 0.05, wood: [0, 1, 2].map(stem), leaves: [0, 1, 2].map(leaf), spread: 1.1 };
}

/** Boulders: a sphere cut by random planes with softened edges. Returns geometry plus hull points for physics. */
export function buildRock(seed, detail = 3, flat = 0.75) {
  const r = rng(seed), planes = []; for (let i = 0; i < 13; i++) { const n = rdir(r); planes.push([n, r.range(0.62, 0.96)]); } planes.push([V3(0, 1, 0).addScaledVector(rdir(r), 0.25).normalize(), r.range(0.5, 0.72)]);
  const rad = d => { let s = 0; const k = 13; for (const [n, h] of planes) { const c = d.dot(n); if (c > 0.05) s += Math.exp(-k * h / c); } const m = -Math.log(s + Math.exp(-k * 1.08)) / k; return m * (1 + 0.014 * Math.sin(d.x * 17 + seed) * Math.sin(d.y * 15) * Math.sin(d.z * 19)); };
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
