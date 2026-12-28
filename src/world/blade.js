// The cut. A line is drawn across the view; the plane through the eye and that line goes through everything it
// meets, and each thing comes apart exactly there: a house, a boulder, a tree, a traveller, the side of a hill.
// Nothing is broken by it. What was above the cut is one solid piece, and either lies where it is, because the cut
// is level, or slides off along it.
import * as THREE from 'three';
import { V3, clamp, lerp, rand, lin } from '../core/util.js';
import { RAPIER } from '../physics/world.js';
import { Heap, single } from '../render/heap.js';
import { F } from '../physics/fields.js';
import { PT } from '../render/particles.js';
import { M } from './props.js';
import { ST } from './stage.js';
import { CELL, EDGE, N } from './terrain.js';
import { TILES, TILE_SIZE } from './earth.js';
import { Peaks, GIANT, hull } from './peaks.js';
import { chute, horns } from '../physics/light.js';
import { Keen } from './keen.js';

const C = RAPIER.ColliderDesc, S3 = RAPIER.ShapeType, UP = V3(0, 1, 0), ONE = V3(1, 1, 1), ID = new THREE.Quaternion(), _v = V3(), _w = V3(), _q = new THREE.Quaternion();
/** Sine of the lean below which a cut counts as level, and height of the normal below which it counts as upright. */
const LEVEL = 0.17, STEEP = 0.2;
/** What each kind of surface carries besides its place and its normal. */
const KIND = { prop: [['aCol', 3], ['aMt', 1], ['aUv', 2]], rock: [], clod: [['aO', 4]] };

// === CUTTING TRIANGLES ==============================================================================
/** A heap of triangles that can grow: place, normal, and whatever else the surface needs. The arrays are used again and
 *  again: a fresh set for every cut would be megabytes a second for the browser to clear away. */
const SPARE = {};
class Soup {
  constructor(kind) { this.kind = kind; this.w = 6 + KIND[kind].reduce((n, e) => n + e[1], 0); this.n = this.k = 0; const old = SPARE[kind]?.pop(); this.a = old ? old[0] : new Float32Array(this.w * 2048); this.x = old ? old[1] : new Uint32Array(6144); this.lo = V3(1e9, 1e9, 1e9); this.hi = V3(-1e9, -1e9, -1e9); }
  /** One more corner of its own; returns where it goes. */
  add(x, y, z) { const o = this.n * this.w; if (o + this.w > this.a.length) { const b = new Float32Array(this.a.length * 2); b.set(this.a); this.a = b; } this.again(this.n++); this.a[o] = x; this.a[o + 1] = y; this.a[o + 2] = z; const l = this.lo, h = this.hi; if (x < l.x) l.x = x; if (y < l.y) l.y = y; if (z < l.z) l.z = z; if (x > h.x) h.x = x; if (y > h.y) h.y = y; if (z > h.z) h.z = z; return o; }
  /** One more corner, the same as the i-th. */
  again(i) { if (this.k === this.x.length) { const b = new Uint32Array(this.k * 2); b.set(this.x); this.x = b; } this.x[this.k++] = i; }
  /** As a geometry round c. After this the heap itself is empty and spent. */
  geom(c) {
    const g = new THREE.BufferGeometry(), n = this.n, w = this.w, a = this.a, P = new Float32Array(n * 3), N = new Float32Array(n * 3), cx = c.x, cy = c.y, cz = c.z; for (let i = 0, o = 0, k = 0; i < n; i++, o += w, k += 3) { P[k] = a[o] - cx; P[k + 1] = a[o + 1] - cy; P[k + 2] = a[o + 2] - cz; N[k] = a[o + 3]; N[k + 1] = a[o + 4]; N[k + 2] = a[o + 5]; }
    g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); let k = 6; for (const [name, s] of KIND[this.kind]) { const b = new Float32Array(n * s); for (let i = 0, o = k, z = 0; i < n; i++, o += w) for (let j = 0; j < s; j++) b[z++] = a[o + j]; g.setAttribute(name, new THREE.BufferAttribute(b, s)); k += s; }
    g.setIndex(new THREE.BufferAttribute(n < 65536 ? new Uint16Array(this.x.subarray(0, this.k)) : this.x.slice(0, this.k), 1)); g.boundingBox = new THREE.Box3(this.lo.clone().sub(c), this.hi.clone().sub(c)); g.boundingSphere = new THREE.Sphere(V3(), g.boundingBox.max.distanceTo(g.boundingBox.min) / 2); if (this.solid) g.userData.solid = this.solid; this.done(); return g;
  }
  /** It was shaped for nothing. */
  waste() { this.kneaded?.g.dispose(); this.kneaded = null; this.done(); }
  done() { if (!this.a) return; const L = SPARE[this.kind] ||= []; if (L.length < 6 && this.a.length < 6e5) L.push([this.a, this.x]); this.a = this.x = null; }
}
/** The fresh face of a cut through each material: colour (null: as it was), how much of it, and the material it is drawn as. */
const FACE = { 0: ['#d6c29a', 0.6, 0], 1: ['#dcae74', 0.75, 1], 2: ['#c29262', 0.8, 1], 3: ['#ffe6c0', 0.5, 3], 4: [null, 0, 4], 5: ['#cfeaf2', 0.9, 0], 6: ['#c9c2b8', 0.55, 0], 7: [null, 0, 7], 8: ['#e2c878', 0.7, 8], 9: [null, 0, 9] };
for (const k in FACE) FACE[k][0] &&= lin(FACE[k][0]).toArray();

/** Sort the triangles of one thing into what is above the plane n·p = d and what is below it, and close both with
 *  a clean face. `src` is { geom, m, off, hollow, back }: its shape, where it stands, whether its lights are out. The
 *  outline of the cut is added to `rim` as pairs of points. */
let _W = new Float32Array(0), _Q = _W, _D = _W, _U = new Int32Array(0), _L = _U; // where every corner is, which way it faces, how far from the plane; and where it went
const plainArray = A => (A.isInterleavedBufferAttribute || A.normalized ? Float32Array.from({ length: A.count * A.itemSize }, (_, i) => A.getComponent(i / A.itemSize | 0, i % A.itemSize)) : A.array);
function part(src, n, d, up, low, rim) {
  const { geom, m } = src, G = geom.attributes, P = plainArray(G.position), N = plainArray(G.normal), I = geom.index?.array, e = m.elements, V = G.position.count, cnt = I ? I.length : V, kind = up.kind, X = KIND[kind].map(([name, s]) => [plainArray(G[name]), s]), nm = new THREE.Matrix3().getNormalMatrix(m).elements, dark = src.off && kind === 'prop', nx = n.x, ny = n.y, nz = n.z;
  if (_D.length < V) { const k = Math.max(V, 4096); _W = new Float32Array(k * 3); _Q = new Float32Array(k * 3); _D = new Float32Array(k); _U = new Int32Array(k); _L = new Int32Array(k); } const W = _W, Q = _Q, D = _D, B = geom.boundingBox; _U.fill(-1, 0, V); _L.fill(-1, 0, V); void B;
  for (let i = 0, j = 0; i < V; i++, j += 3) {
    const x = P[j], y = P[j + 1], z = P[j + 2], a = N[j], b = N[j + 1], c = N[j + 2]; W[j] = e[0] * x + e[4] * y + e[8] * z + e[12]; W[j + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; W[j + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
    const p = nm[0] * a + nm[3] * b + nm[6] * c, q = nm[1] * a + nm[4] * b + nm[7] * c, r = nm[2] * a + nm[5] * b + nm[8] * c, l = 1 / (Math.sqrt(p * p + q * q + r * r) || 1); Q[j] = p * l; Q[j + 1] = q * l; Q[j + 2] = r * l; const s = W[j] * nx + W[j + 1] * ny + W[j + 2] * nz - d; D[i] = Math.abs(s) < 2e-5 ? 2e-5 : s; // no corner lies on the plane itself
  }
  const val = (A, s, i, c) => { const v = A[i * s + c]; return dark && s === 1 && v === M.GLOW ? 0 : v; };
  const put = (S, i) => { const T = S === up ? _U : _L; if (T[i] >= 0) { S.again(T[i]); return; } T[i] = S.n; const j = i * 3, o = S.add(W[j], W[j + 1], W[j + 2]), a = S.a; a[o + 3] = Q[j]; a[o + 4] = Q[j + 1]; a[o + 5] = Q[j + 2]; let k = o + 6; for (const [A, s] of X) for (let c = 0; c < s; c++) a[k++] = val(A, s, i, c); };
  // Where an edge meets the plane. It is always worked out from the same end, so that both triangles beside it find the very same point.
  const cut = (i, j) => { let a = i * 3, b = j * 3; if (W[a] > W[b] || W[a] === W[b] && (W[a + 1] > W[b + 1] || W[a + 1] === W[b + 1] && W[a + 2] > W[b + 2])) { const t = i; i = j; j = t; a = i * 3; b = j * 3; } const u = D[i] / (D[i] - D[j]); return [W[a] + (W[b] - W[a]) * u, W[a + 1] + (W[b + 1] - W[a + 1]) * u, W[a + 2] + (W[b + 2] - W[a + 2]) * u, i, j, u]; };
  const put2 = (S, c) => { const o = S.add(c[0], c[1], c[2]), a = S.a, i = c[3], j = c[4], u = c[5]; for (let k = 0; k < 3; k++) a[o + 3 + k] = Q[i * 3 + k] + (Q[j * 3 + k] - Q[i * 3 + k]) * u; let k = o + 6; for (const [A, s] of X) for (let q = 0; q < s; q++) { const v = val(A, s, i, q); a[k++] = s === 1 ? v : v + (val(A, s, j, q) - v) * u; } };
  const segs = []; for (let t = 0; t < cnt; t += 3) {
    let a = I ? I[t] : t, b = I ? I[t + 1] : t + 1, c = I ? I[t + 2] : t + 2; const A = D[a] > 0, B = D[b] > 0, E = D[c] > 0; if (A === B && B === E) { const S = A ? up : low; put(S, a); put(S, b); put(S, c); continue; }
    if (A !== B && B === E) { /* a is alone */ } else if (B !== A && A === E) { const q = a; a = b; b = c; c = q; } else { const q = c; c = b; b = a; a = q; }
    const on = D[a] > 0, S = on ? up : low, T = on ? low : up, x = cut(a, b), y = cut(a, c); put(S, a); put2(S, x); put2(S, y); const k = T.n; put2(T, x); put(T, b); put(T, c); T.again(k); put(T, c); put2(T, y); segs.push(on ? [x, y, a] : [y, x, a]);
  }
  if (!segs.length) return 0; const at = new Map(), key = p => p[0] * 7919.1357 + p[1] * 104729.2468 + p[2] * 1299709.8642; for (const s of segs) { const k = key(s[0]), l = at.get(k); l ? l.push(s) : at.set(k, [s]); if (rim) rim.push(s[0], s[1]); }
  // the outline, followed round until it closes; flags and awnings have no inside and stay open
  const ux = V3(n.z, 0, -n.x); if (ux.lengthSq() < 1e-5) ux.set(1, 0, 0); ux.normalize(); const uy = V3().crossVectors(n, ux), loops = [];
  for (const s of segs) { if (s.done) continue; const ring = []; let q = s, shut = false; while (q && !q.done) { q.done = true; ring.push(q[0]); const l = at.get(key(q[1])); q = l && (l.length > 1 ? l.find(o => !o.done) || l[0] : l[0]); if (q === s || !q && Math.hypot(ring[0][0] - s[1][0], ring[0][1] - s[1][1], ring[0][2] - s[1][2]) < 0.02) shut = true; } if (!shut || ring.length < 3) continue;
    const pt = ring.map(p => new THREE.Vector2(p[0] * ux.x + p[1] * ux.y + p[2] * ux.z, p[0] * uy.x + p[1] * uy.y + p[2] * uy.z)), keep = []; for (let i = 0; i < pt.length; i++) { const a = pt[(i + pt.length - 1) % pt.length], b = pt[i], c = pt[(i + 1) % pt.length]; if (Math.abs((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)) > 1e-7) keep.push(i); } if (keep.length < 3) continue; const p2 = keep.map(i => pt[i]), area = THREE.ShapeUtils.area(p2); if (Math.abs(area) < 1e-5) continue; loops.push({ p2, p3: keep.map(i => ring[i]), area, i: s[2], holes: [] }); }
  const within = (p, l) => { let c = false; for (let i = 0, j = l.length - 1; i < l.length; j = i++) if (l[i].y > p.y !== l[j].y > p.y && p.x < (l[j].x - l[i].x) * (p.y - l[i].y) / (l[j].y - l[i].y) + l[i].x) c = !c; return c; }, outer = loops.filter(l => l.area > 0).sort((a, b) => a.area - b.area); for (const h of loops) if (h.area < 0) outer.find(l => l.area > -h.area && within(h.p2[0], l.p2))?.holes.push(h);
  for (const l of outer) {
    // faces that overlap, a beam in a wall, are laid a hair apart, the smaller one on top
    const lift = 0.0004 + 0.0022 / (1 + l.area * 4), v = X.flatMap(([A, s]) => Array.from({ length: s }, (_, c) => val(A, s, l.i, c))), all = [...l.p3, ...l.holes.flatMap(h => h.p3)], flat = [...l.p2, ...l.holes.flatMap(h => h.p2)]; let col, mt = 0; if (kind === 'prop') { const f = FACE[Math.round(v[3])] || FACE[0]; mt = f[2]; col = [0, 1, 2].map(k => (f[0] ? lerp(v[k], f[0][k], f[1]) : v[k])); }
    const corner = (S, x, y, z, s, p, k = 1) => { const o = S.add(x, y, z), a = S.a; a[o + 3] = n.x * s; a[o + 4] = n.y * s; a[o + 5] = n.z * s; if (kind === 'prop') { a[o + 6] = col[0] * k; a[o + 7] = col[1] * k; a[o + 8] = col[2] * k; a[o + 9] = mt; a[o + 10] = p.x; a[o + 11] = p.y; } else if (kind === 'clod') { _v.set(x, y, z); if (src.back) _v.applyMatrix4(src.back); a[o + 6] = _v.x; a[o + 7] = _v.y; a[o + 8] = _v.z; a[o + 9] = src.b?.giant ? 9 : 1.4; } return o; };
    const mid = l.p2.reduce((q, p) => q.add(p), new THREE.Vector2()).multiplyScalar(1 / l.p2.length), wide = src.hollow && l.area > 5 && !l.holes.length ? Math.sqrt(l.area / Math.PI) : 0;
    if (wide) { // a tower has rooms in it, not solid stone: a ring of wall, and inside it a floor below or a ceiling above
      const k = 1 - 0.34 / wide, inn = l.p3.map((p, i) => { const q = l.p2[i], x = mid.x + (q.x - mid.x) * k - q.x, y = mid.y + (q.y - mid.y) * k - q.y; return [p[0] + ux.x * x + uy.x * y, p[1] + ux.y * x + uy.y * y, p[2] + ux.z * x + uy.z * y]; }), n3 = l.p3.length, c3 = inn.reduce((q, p) => q.add(_w.set(...p)), V3()).multiplyScalar(1 / n3);
      for (const [S, s, H] of [[low, 1, -clamp(c3.y - src.foot - 0.25, 0.1, 2.3)], [up, -1, clamp(src.head - c3.y - 0.6, 0.1, 1.9)]]) for (let i = 0; i < n3; i++) {
        const j = (i + 1) % n3, a = l.p3[i], b = l.p3[j], c = inn[j], e2 = inn[i], q = l.p2, z0 = new THREE.Vector2(), tri = (p, r, t, sh = 1, nn = null, mm = null) => { for (const g of s > 0 ? [p, r, t] : [p, t, r]) { const o = corner(S, g[0], g[1], g[2], s, z0, sh), A = S.a; if (nn) { A[o + 3] = nn.x; A[o + 4] = nn.y; A[o + 5] = nn.z; } if (mm !== null) A[o + 9] = mm; A[o + 10] = g[0] + g[2]; A[o + 11] = g[1] + (g[0] - g[2]) * 0.5; } }; void q;
        tri(a, b, c); tri(a, c, e2); const f = [c[0], c[1] + H, c[2]], g = [e2[0], e2[1] + H, e2[2]], inw = V3(c3.x - (c[0] + e2[0]) / 2, 0, c3.z - (c[2] + e2[2]) / 2).normalize(); tri(e2, c, f, 0.62, inw); tri(e2, f, g, 0.62, inw); tri(g, f, [c3.x, c3.y + H, c3.z], 0.5, V3(0, s, 0), M.WOOD);
      } continue;
    }
    let faces; try { faces = THREE.ShapeUtils.triangulateShape(l.p2, l.holes.map(h => h.p2)); } catch { continue; } for (const f of faces) { const [a, b, c] = THREE.ShapeUtils.area(f.map(i => flat[i])) > 0 ? f : [f[0], f[2], f[1]]; for (const [S, s, L] of [[low, 1, [a, b, c]], [up, -1, [a, c, b]]]) for (const i of L) { const p = all[i], o = lift * s; corner(S, p[0] + n.x * o, p[1] + n.y * o, p[2] + n.z * o, s, flat[i]); } }
  }
  return 1;
}

// === CUTTING SOLIDS =================================================================================
const RING = Array.from({ length: 12 }, (_, i) => [Math.cos(i / 6 * Math.PI), Math.sin(i / 6 * Math.PI)]);
/** The corners of a collider in the world, given where its body is. */
function corners(c, p, q) {
  if (c.shape.vertices?.length > 200) c.clearShapeCache(); // what it was made from may be far more than its hull
  const s = c.shape, o = [], t = c.translationWrtParent?.() || { x: 0, y: 0, z: 0 }, r = c.rotationWrtParent?.() || ID, T = V3(t.x, t.y, t.z), R = new THREE.Quaternion(r.x, r.y, r.z, r.w), add = (x, y, z) => { const v = V3(x, y, z).applyQuaternion(R).add(T).applyQuaternion(q).add(p); o.push(v); };
  if (s.type === S3.Cuboid) { const h = s.halfExtents; for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) add(x * h.x, y * h.y, z * h.z); } else if (s.type === S3.Cylinder) for (const [a, b] of RING) { add(a * s.radius, -s.halfHeight, b * s.radius); add(a * s.radius, s.halfHeight, b * s.radius); } else if (s.type === S3.Cone) { add(0, s.halfHeight, 0); for (const [a, b] of RING) add(a * s.radius, -s.halfHeight, b * s.radius); }
  else if (s.type === S3.Ball || s.type === S3.Capsule) { const h = s.halfHeight || 0, k = s.radius; add(0, h + k, 0); add(0, -h - k, 0); for (const [a, b] of RING) for (const y of [-1, 1]) add(a * k * 0.8, y * (h + k * 0.5), b * k * 0.8); } else if (s.vertices) for (let i = 0; i < s.vertices.length; i += 3) add(s.vertices[i], s.vertices[i + 1], s.vertices[i + 2]); return o;
}
/** Of many points in one plane, only the outline: a cut joins every corner above with every one below, and kept whole they would multiply with every further cut. */
function rimOf(c, n) {
  if (c.length < 4) return c; const ux = (Math.abs(n.y) > 0.9 ? V3(1, 0, 0) : V3(0, 1, 0)).cross(n).normalize(), uy = V3().crossVectors(n, ux), q = c.map(p => ({ p, x: p.dot(ux), y: p.dot(uy) })).sort((a, b) => a.x - b.x || a.y - b.y);
  const half = L => { const h = []; for (const p of L) { while (h.length > 1) { const a = h[h.length - 2], b = h[h.length - 1]; if ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) > 1e-7) break; h.pop(); } h.push(p); } h.pop(); return h; };
  const o = [...half(q), ...half(q.reverse())].filter((p, i, L) => { const k = L[(i + 1) % L.length]; return Math.abs(p.x - k.x) + Math.abs(p.y - k.y) > 0.004; }), step = Math.max(1, o.length / 24), r = []; if (o.length < 3) return [q[0].p, q[q.length - 1].p]; for (let i = 0; i < o.length - 1e-6; i += step) r.push(o[Math.floor(i)].p); return r;
}
/** Split the corners of a solid by the plane: [above, below], either of them empty. */
function split(pts, n, d) {
  const u = [], l = [], s = pts.map(p => p.dot(n) - d); pts.forEach((p, i) => (s[i] >= 0 ? u : l).push(p)); if (!u.length || !l.length) return [u, l]; const c = []; for (let i = 0; i < pts.length; i++) for (let j = 0; j < pts.length; j++) if (s[i] >= 0 && s[j] < 0 && s[i] - s[j] > 1e-6) c.push(pts[i].clone().lerp(pts[j], s[i] / (s[i] - s[j]))); const r = rimOf(c, n); return [u.concat(r), l.concat(r)];
}
/** A solid needs few corners: those that stick out furthest, all round. Every one of them is looked at for every touch in every step. */
const FEW = 26, WAYS = [...Array(72)].map((_, i) => { const y = 1 - (i + 0.5) / 36, r = Math.sqrt(1 - y * y), t = i * 2.39996; return [r * Math.cos(t), y, r * Math.sin(t)]; });
function thin(pts) {
  if (pts.length <= FEW + 6) return pts; const on = new Set(); for (const [x, y, z] of WAYS) { let m = -1e9, k = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], d = p.x * x + p.y * y + p.z * z; if (d > m) { m = d; k = i; } } on.add(k); } const L = [...on].map(i => pts[i]); if (L.length <= FEW) return L;
  const D = L.map(() => 1e9), o = []; let at = 0, far = 1; while (o.length < FEW && far > 0) { const p = L[at]; o.push(p); far = 0; for (let i = 0; i < L.length; i++) { D[i] = Math.min(D[i], L[i].distanceToSquared(p)); if (D[i] > far) { far = D[i]; at = i; } } } return o;
}
const room = pts => { const v = pts.flatMap(p => [p.x, p.y, p.z]), t = hull(v); let V = 0; for (let i = 0; i < t.length; i += 3) V += pts[t[i]].clone().sub(pts[0]).dot(_v.subVectors(pts[t[i + 1]], pts[0]).cross(_w.subVectors(pts[t[i + 2]], pts[0]))) / 6; return Math.abs(V); };
/** Stone and earth in several solids is one solid if that is hardly bigger, and so is anything small: each pair of solids that meet costs as much as two whole bodies. */
function* plain(L, massive, size) {
  if (L.length < 2 || !massive && size > 1.6) return L; let sum = 0; for (let i = 0; i < L.length; i++) { const s = L[i]; s.pts = thin(s.pts); if (s.pts.length > 3) sum += room(s.pts); if (i % 4 === 3) yield; } const all = thin(L.flatMap(s => s.pts)); if (all.length < 4) return L; const V = room(all); if (size > 1.6 && V > sum * 1.35) return L; const m = L.reduce((q, s) => q + s.density, 0) / L.length; return [{ pts: all, density: V > 1e-6 ? m * Math.min(1, sum / V) : m }];
}
const shell = (pts, c) => { pts = thin(pts); const a = new Float32Array(pts.length * 3); pts.forEach((p, i) => { a[i * 3] = p.x - c.x; a[i * 3 + 1] = p.y - c.y; a[i * 3 + 2] = p.z - c.z; }); if (a.length < 12) return null; const d = C.convexHull(a), r = d?.shape.intoRaw(); /* a sliver thinner than the solver can hold has no hull */ if (!r) return null; r.free(); return d; };

// === THE LIGHT IN THE CUT ===========================================================================
/** Along the outline of every cut runs a thread of light, white, then violet, then gone. */
const SEAM = 5000;
class Seam {
  constructor(R) {
    this.R = R; this.i = 0; this.t = 0; this.end = -1; const g = this.g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); this.buf = new THREE.InstancedInterleavedBuffer(new Float32Array(SEAM * 8), 8).setUsage(THREE.DynamicDrawUsage); g.setAttribute('aA', new THREE.InterleavedBufferAttribute(this.buf, 4, 0)); g.setAttribute('aB', new THREE.InterleavedBufferAttribute(this.buf, 4, 4)); g.instanceCount = 0;
    this.u = { uNow: { value: 0 } }; this.mesh = R.addFx(g, R.fx({ name: 'seam', attrs: 'in vec4 aA,aB;', vuni: 'uniform float uNow;', vary: 'V vec2 vS; V float vHot;', blend: 'add', uniforms: this.u, soft: false,
      vert: 'float age=uNow-aA.w; vec3 p=mix(aA.xyz,aB.xyz,position.x), e=p-uCam; float z=length(e); vec3 s=normalize(cross(aB.xyz-aA.xyz,e)+vec3(0,1e-5,0)); float hot=step(50.,aB.w); float k=step(0.,age)*max(0.,1.-age/(aB.w-hot*100.)); vHot=hot; wpos=p+(s*position.y+normalize(aB.xyz-aA.xyz+1e-6)*(position.x-.5)*.6)*(.010+.0022*z+.000012*z*z)*k*(1.+2.5*exp(-age*14.)); vS=vec2(position.y,k*(.35+2.4*exp(-age*7.)));',
      frag: 'if(vZ>sz+.12+.004*vZ) discard; float a=exp(-vS.x*vS.x*5.)*(1.-abs(vS.x)); vec3 ember=mix(vec3(1.5,.16,.01),mix(vec3(2.6,1.1,.2),vec3(3.,2.6,2.),sat(vS.y-1.)),sat(vS.y*2.4)); o=vec4(mix(mix(vec3(.55,.22,1.5),vec3(1.7,1.4,2.3),sat(vS.y-.5)),ember,vHot)*a*vS.y*1.5,0.);' }), { order: 30 }); this.mesh.visible = false;
  }
  /** A thread from a to b, lit after `wait` seconds. */
  add(a, b, wait = 0, life = 1.5, hot = false) { const o = this.i * 8, A = this.buf.array; A[o] = a[0]; A[o + 1] = a[1]; A[o + 2] = a[2]; A[o + 3] = this.t + wait; A[o + 4] = b[0]; A[o + 5] = b[1]; A[o + 6] = b[2]; A[o + 7] = life + (hot ? 100 : 0); this.lo = Math.min(this.lo ?? this.i, this.i); this.hi = Math.max(this.hi ?? 0, this.i); this.i = (this.i + 1) % SEAM; this.end = Math.max(this.end, this.t + wait + life); }
  /** An outline, thinned if it has more pieces than anyone could see. */
  rim(r, wait, life, hot) { const step = Math.max(1, Math.ceil(r.length / 2 / 900)); for (let i = 0; i + 1 < r.length; i += 2 * step) this.add(r[i], r[i + 1], wait, life, hot); }
  tick(dt) { this.t += dt; this.u.uNow.value = this.t; if (this.hi !== undefined) { this.buf.clearUpdateRanges(); this.buf.addUpdateRange(this.lo * 8, (this.hi - this.lo + 1) * 8); this.buf.needsUpdate = true; this.lo = this.hi = undefined; this.g.instanceCount = SEAM; } this.mesh.visible = this.t < this.end; }
}

/** Do all the steps of a job in one go. */
const all = job => { let s; while (!(s = job.next()).done); return s.value; };

// === THE BLADE ======================================================================================
export class Blade {
  constructor(sim) {
    this.sim = sim; this.R = sim.R; this.cuts = []; this.blocks = []; this.slides = []; this.line = []; this.seam = new Seam(sim.R); this.keen = new Keen(sim); this.max = sim.mobile ? 70 : 170; this.most = sim.mobile ? 420 : 900; this.peaks = new Peaks(this, Soup);
    // Ground cut out in one piece looks as it did where it grew: every point remembers where it came from and how deep it lay.
    this.clod = sim.R.surface({ name: 'clod', attrs: 'in vec4 aO; in vec4 iA,iB,iC,iT;', vary: 'V vec4 vO; V vec3 vNo;', uni: '#define digAt(q) vec2(-vO.w,smoothstep(.02,.14,vO.w))\n', was: 'drift',
      vert: 'mat3 rs=mat3(iA.xyz,iB.xyz,iC.xyz); wpos=position*rs+vec3(iA.w,iB.w,iC.w); wnor=normalize(normal*rs+1e-6); vNo=normal; vO=aO;',
      frag: /* glsl */`
        vec4 land=vec4(landLow(vO.xz),nearAt(vO.xz)); float top=smoothstep(.1,.02,vO.w); vec3 n=normalize(vNo); vec4 bi=bioAt(vO.xz); float dist=distance(vW,uCam);
        Ground g=groundAt(vO.xyz,n,land,bi,vec4(0),.35+.65*smoothstep(200.,15.,dist)); N=normalize(N);
        // the same materials that lie on the ground, in the same places; below, the plain earth of the cut
        vec2 uv=vO.xz*.5, dx=dFdx(uv), dy=dFdy(uv); Mt m;
        if(top<.5){ vec2 q=vec2(dot(vO.xz,vec2(.7,.71)),vO.y)*.5; m=matG(L_SOIL,q,dFdx(q),dFdy(q)); N=bump(N,vW,dFdx(q),dFdy(q),m.n); }
        else { vec2 u2=vec2(uv.x*.809+uv.y*.588,uv.y*.809-uv.x*.588)*.62, ex=dFdx(u2), ey=dFdy(u2); m=matG(L_TURF,uv,dx,dy); if(bi.y>.4) m.c=mix(vec3(dot(m.c,vec3(.33))),m.c,.4); if(g.m.x>.02) m=over(m,matG(L_LITTER,u2*1.5,ex*1.5,ey*1.5),g.m.x); if(g.m.y>.02) m=over(m,matG(L_SOIL,uv,dx,dy),g.m.y); if(g.m.w>.02) m=over(m,matG(L_SAND,u2*.7,ex*.7,ey*.7),g.m.w); if(g.m.z>.02) m=over(m,matG(L_PEBBLES,uv,dx,dy),g.m.z); if(g.snow>.02) m=over(m,matG(L_SNOW,u2*.8,ex*.8,ey*.8),g.snow); N=bump(N,vW,dx,dy,m.n*1.25*g.bump*(1.-g.rock)); }
        if(g.rock>.02){ vec3 Nr=N; Mt k=side3(bi.y>.5?L_SANDSTONE:L_GRANITE,vO.xyz,n,.13,1.35,Nr); if(g.snow>.02){ float ks=smoothstep(.25,.75,g.snow+(.5-k.h)*.5)*top; k.c=mix(k.c,vec3(1),ks); k.r=mix(k.r,.6,ks); k.ao=mix(k.ao,1.,ks); } N=normalize(mix(N,Nr,g.rock)); float t=g.rock; m=Mt(mix(m.c,k.c,t),k.h,k.n,mix(m.r,k.r,t),mix(m.ao,k.ao,t)); }
        albedo=g.c*m.c; gloss=max((1.-m.r)*.75,g.gloss*(.75+.35*(1.-m.h))); ao=m.ao*m.ao*.65+.35;` }); this.clod.heap = new Heap(sim.R, this.clod, [['aO', 4]]);
  }

  // --- pieces ---------------------------------------------------------------------------------------
  /** The slow half of raising a thing, in steps: its shape for the eye and its shape for the solver. */
  *kneading(S, solids) {
    const c = S.lo.clone().add(S.hi).multiplyScalar(0.5), cols = [], big = V3().subVectors(S.hi, S.lo); solids = yield* plain(solids, S.kind !== 'prop', Math.max(big.x, big.y, big.z)); let n = 0; yield; for (const s of solids) { const k = shell(s.pts, c); if (++n % 5 === 0) yield; if (!k) continue; cols.push(k.setDensity(s.density).setFriction(0.8).setRestitution(0.02)); } yield; S.kneaded = { c, g: S.geom(c), cols }; yield;
  }
  /** Turn a heap of triangles and a list of solids into one rigid thing. */
  raise(S, solids, o = {}) {
    if (!S.kneaded) for (const s of this.kneading(S, solids)) void s; const { phys } = this.sim, { c, g, cols } = S.kneaded; let vol = 0; if (!cols.length) { const h = V3().subVectors(S.hi, S.lo).multiplyScalar(0.5); cols.push(C.cuboid(Math.max(0.03, h.x * 0.8), Math.max(0.03, h.y * 0.8), Math.max(0.03, h.z * 0.8)).setDensity(200)); }
    const surf = S.kind === 'rock' ? this.sim.destroy.rockSurf : S.kind === 'clod' ? this.clod : this.sim.props.surf, batch = single(this.R, g, surf), rb = (o.fixed ? RAPIER.RigidBodyDesc.fixed() : RAPIER.RigidBodyDesc.dynamic()).setTranslation(c.x, c.y, c.z).setLinearDamping(0.03).setAngularDamping(0.35), size = V3().subVectors(S.hi, S.lo);
    const b = phys.add(rb, cols, { name: 'block', kind: 'block', geom: g, surf: S.kind, batch, strength: 60, area: clamp(size.x * size.y + size.z * size.y, 0.05, 60) * 0.35, L: Math.max(size.x, size.y, size.z), clean: this.sim.clock.t + 9, ...o, onRemove: () => { batch.drop(); const i = this.blocks.indexOf(b); if (i >= 0) this.blocks.splice(i, 1); } }); for (const k of b.cols) vol += k.volume?.() || 0; b.vol = o.vol || clamp(vol, 0.002, 4000); b.deep = size.y * 0.45; this.blocks.push(b);
    if (this.blocks.length > this.most && this.live > this.most) { let old = null, m = 1e9; for (const q of this.blocks) if (q !== b && q.enabled && q.dozing && (!q.house || q.vol < 0.4)) { const k = q.L / (20 + q.p.distanceTo(this.sim.focus)); if (k < m) { m = k; old = q; } } if (old) phys.remove(old); } return b; // the one that would be missed least goes
  }
  /** How many pieces lie about right now; what they were cut from still exists, for winding back. */
  get live() { let n = 0; for (const b of this.blocks) if (b.enabled) n++; return n; }
  /** One thing as the cutter wants it. */
  source(b) { return { b, geom: b.geom, m: b.m, kind: b.geom.attributes.aCol ? 'prop' : b.geom.attributes.aO ? 'clod' : 'rock', off: b.head && b.ts < 0.5, hollow: b.hollow, back: b.home ? b.home.clone().multiply(b.m.clone().invert()) : null }; }
  /** On which side of the plane the box round a thing lies: 1 above, -1 below, 0 across. */
  side(b, n, d) { const g = b.geom, e = b.m.elements; if (!g.boundingBox) g.computeBoundingBox(); const B = g.boundingBox, c = B.getCenter(_v), x = (B.max.x - B.min.x) / 2, y = (B.max.y - B.min.y) / 2, z = (B.max.z - B.min.z) / 2, r = Math.abs(e[0] * n.x + e[1] * n.y + e[2] * n.z) * x + Math.abs(e[4] * n.x + e[5] * n.y + e[6] * n.z) * y + Math.abs(e[8] * n.x + e[9] * n.y + e[10] * n.z) * z, s = c.applyMatrix4(b.m).dot(n) - d; return s > r - 1e-3 ? 1 : s < -r + 1e-3 ? -1 : 0; }
  /** Everything joined to a fixed piece: the rest of its house, what it stands on and what stands on it. */
  joined(b) { if (b.house) return b.house.pieces.filter(q => q.enabled && q.nailed && !q.gone && q.geom); const all = new Set([b]), next = [b]; while (next.length && all.size < 60) { const q = next.pop(); for (const k of [...q.rests || [], ...q.on || []]) if (k.enabled && k.nailed && !k.gone && k.geom && !all.has(k)) { all.add(k); next.push(k); } } return [...all]; }

  /** Cut a set of joined things. What is below stays as it was; what is above becomes one block that may slide. */
  divide(...a) { return all(this.dividing(...a)); }
  /** The same, a piece at a time, for a whole house: nothing of it shows before all of it is done. */
  *dividing(list, n, d, wait) {
    const S = this.sim, { phys, terrain: T } = S; if (phys.list.length > (S.mobile ? 2200 : 3500)) return 0; if (n.y < 0) { n = n.clone().negate(); d = -d; } const above = [], across = []; for (const b of list) { const s = this.side(b, n, d); if (!s) across.push(b); else if (s > 0) above.push(b); } if (!across.length) return 0;
    const fixed = list[0].nailed, calm = fixed || list[0].dozing, kind = this.source(across[0]).kind, up = new Soup(kind), low = new Soup(kind), rim = [], sU = [], sL = [], extra = []; let hit = 0; const f0 = Math.min(...list.map(b => b.p.y));
    const solids = (b, both) => { for (const c of b.cols) { const den = c.density(), pts = corners(c, b.p, b.q), [a, z] = both ? split(pts, n, d) : [pts, []]; if (a.length > 3) sU.push({ pts: a, density: den }); if (z.length > 3) sL.push({ pts: z, density: den }); } };
    const lost = b => b.gone || !b.enabled; // between two pictures anything may have become of a piece; one that is gone must not be asked for its shape
    for (const b of across) { if (lost(b)) { up.waste(); low.waste(); return -1; } const q = this.source(b); if (!b.geom.boundingBox) b.geom.computeBoundingBox(); q.foot = b.p.y + b.geom.boundingBox.min.y; q.head = b.p.y + b.geom.boundingBox.max.y; hit += part(q, n, d, up, low, rim); if (calm) { yield; if (lost(b)) { up.waste(); low.waste(); return -1; } } solids(b, true); if (calm) yield; } if (!hit || !up.n || !low.n) return 0;
    // does the upper part stand on ground of its own? Then it stays where it is, cut or not.
    let rooted = false; const giant = list.length === 1 && list[0].giant, lean = Math.hypot(n.x, n.z); if (fixed && !giant) { if (n.y < STEEP) rooted = true; else { const h = V3(n.x, 0, n.z).normalize(); let f = 1e9, g = -1e9, c = 0, k = 0; const see = (x, y, z) => { const s = x * h.x + z * h.z; c += s; k++; if (y < Math.max(f0, T.height(x, z)) + 0.35) { f = Math.min(f, s); g = Math.max(g, s); } }; for (let i = 0; i < up.n; i += 7) see(up.a[i * up.w], up.a[i * up.w + 1], up.a[i * up.w + 2]); for (const b of above) see(b.p.x, b.p.y, b.p.z); rooted = g > f && c / k > f + (g - f) * 0.05 && c / k < g; } }
    const took = rooted ? across : across.concat(above); for (const x of list[0].house?.parts || list[0].parts || []) { const s = x.cut ? -1 : this.side(x, n, d); if (!s || s > 0 && !rooted) extra.push(x); } if (!rooted) { const none = new Soup(kind); for (const b of above) { if (lost(b)) { up.waste(); low.waste(); return -1; } part(this.source(b), n, -1e6, up, none, null); solids(b, false); if (calm) yield; } none.done(); } for (const x of extra) { part(x, n, d, up, low, rim); if (calm) yield; }
    if (calm) { yield; yield* this.kneading(low, sL); yield* this.kneading(up, sU); if (list.some(b => lost(b) || b.held || !(fixed ? b.nailed : b.dozing))) { up.waste(); low.waste(); return -1; } }
    const src = list[0], hs = src.house, o = { house: hs, of: src.of, hollow: src.hollow, flammable: src.flammable, metal: src.metal, stone: src.stone, burn: Math.max(...took.map(b => b.burn)), tint: src.tint, home: kind === 'clod' ? src.home : undefined }, v = src.v.clone(), made = [this.raise(low, sL, { ...o, fixed, strength: Math.min(...took.map(b => (b.dozing ? b.stiff : b.strength) || 60), 400) }), this.raise(up, sU, { ...o, fixed: rooted, strength: Math.min(...took.map(b => (b.dozing ? b.stiff : b.strength) || 60), 400) })];
    if (kind === 'clod') for (const m of made) m.home = m.m.clone().premultiply(src.home.clone().multiply(src.m.clone().invert())); const heavy = giant && this.peaks.halve(src, made, n, d); const cut = this.keep({ made, took, back: heavy || undefined, p: made[1].p.clone(), root: took.map(b => b.cutBy).find(Boolean)?.root, extra, stays: took.some(b => b.keep || b.wall || b.cutBy?.root.stays), house: hs, of: hs || src.of, split: rooted });
    for (const m of made) { m.cutBy = cut; if (hs) hs.pieces.push(m); if (!fixed && !m.giant) m.setVel(v); } { const hard = src.metal ? 'metal' : src.stone ? 'stone' : ''; this.seam.rim(rim, 0, hard ? 3.6 : 1.7, !!hard); if (kind !== 'clod') this.keen.rim(rim, n, hard); if (hard && wait !== undefined) S.audio?.at(src.metal ? 'clang' : 'stone', made[0].p, 0.5); } if (made[1].giant) this.peaks.go(made[1], n, d, wait); else if (!rooted) this.slip(made[1], n, wait); if (!fixed && v.lengthSq() < 0.04 && !made[0].giant && !made[0].fixed) made[0].doze(); if (hs) S.note('halfhouse'); return 1 + (took.length > 4 ? 3 : 0);
  }
  /** Put a cut on record, take what was cut out of the world, and know how to put it back. */
  keep(c) {
    const S = this.sim; c.t = S.clock.t; c.root ||= c; c.was = c.took.map(b => (b.dozing ? 2 : b.fixed ? 1 : 0)); for (const b of c.took) { b.setEnabled(false, true); b.fixed = b.dozing = false; b.split = c.split; if (c.was[c.took.indexOf(b)] > 1) b.strength = b.stiff; } for (const x of c.extra || []) { x.cut = true; x.hide(); } if (c.of) c.of.cut = (c.of.cut || 0) + 1; this.cuts.push(c); S.phys.log(() => this.undo(c)); return c;
  }
  undo(c) { if (c.undone) return; c.undone = true; const S = this.sim, P = c.house?.pieces; for (const m of c.made) { const i = P ? P.indexOf(m) : -1; if (i >= 0) P.splice(i, 1); if (!m.gone) S.phys.remove(m); } c.took.forEach((b, i) => { b.split = false; if (b.gone) return; b.setEnabled(true); if (c.was[i]) { b.refix(); if (c.was[i] > 1) { b.dozing = true; b.strength = 3; } } }); for (const x of c.extra || []) { x.cut = false; x.show(); } if (c.of) c.of.cut--; c.back?.(); const i = this.cuts.indexOf(c); if (i >= 0) this.cuts.splice(i, 1); }
  /** Put back a thing and everything that has been cut from it since, the last cut first. */
  heal(root) { for (const c of [...this.cuts].reverse()) if (c.root === root) this.undo(c); }
  /** What people had built is whole again when nobody has been near it for some minutes. */
  mend() {
    const S = this.sim, t = S.clock.t, roots = []; for (const c of this.cuts) if (c.root === c && c.stays && t > c.t + (c.hill ? 450 : 260) && (S.clock.rate > 3 || Math.hypot(c.p.x - S.focus.x, c.p.z - S.focus.z) > (c.peak ? 420 : 90))) roots.push(c); for (const c of roots) { this.heal(c); S.fx.burst(PT.CHRONO, c.p, 14, { r: 2, speed: 1, up: 1, life: 1.4, size: 0.05 }); }
  }

  // --- sliding --------------------------------------------------------------------------------------
  /** A block on its cut. Level, it lies there at rest until something moves it; leaning, it waits a moment, as if it had not noticed, and then goes, down the cut and nowhere else. */
  slip(b, n, wait = 0.35, rests = false) {
    if (!b || b.gone || b.fixed) return; const lean = Math.hypot(n.x, n.z); b.p.addScaledVector(n, 0.007); b.rb.setTranslation(b.p, false); b.draw(); if (lean < LEVEL || rests) { b.doze(); return; } if (!this.sim.phys.spare(b.p, b.L, this.sim.focus) && this.shoot(b, n, wait)) return;
    b.rb.sleep(); b.lay = 1; b.think = () => { }; this.slides.push({ b, t: -wait, lean, h: V3(n.x * n.y, n.y * n.y - 1, n.z * n.y).normalize(), p: b.p.clone(), q: b.q.clone(), n: n.clone(), on: false, was: b.cols.map(c => c.friction()) });
  }
  /** The same without the solver: along the cut, over its edge, and down. */
  shoot(b, n, wait) {
    if (!b.plain || !b.geom) return false; const P = (b.horn ||= horns(b.geom)).pts, d = _v.set(n.x * n.y, n.y * n.y - 1, n.z * n.y).normalize(), v = V3(); let low = 1e9, ahead = 0, r = 0.1; for (let i = 0; i < P.length; i += 4) { v.set(P[i], P[i + 1], P[i + 2]).applyQuaternion(b.q); low = Math.min(low, v.dot(n)); ahead = Math.max(ahead, v.dot(d)); r = Math.max(r, Math.hypot(v.x, v.z)); }
    const S = this.sim, at = b.p.clone().addScaledVector(n, low), path = chute(b.p, n, at, Math.min(r, ahead * 1.15), ahead * 0.8, wait, () => { S.phys.stir(b); if (b.L > 1) S.audio?.at('slip', b.p, clamp(b.L * 0.09, 0.15, 1), clamp(1.6 / Math.sqrt(path.a / 9), 1, 3)); if (b.L > 2) for (let i = 0; i < 4; i++) S.fx.emit(PT.DUST, V3(at.x + (rand() - 0.5) * r, at.y, at.z + (rand() - 0.5) * r), V3(path.d.x, 0.2, path.d.z), 1.4, 0.35); }); return !!b.lighten(path);
  }
  slick(s, on) { for (const [i, c] of s.b.cols.entries()) { c.setFriction(on ? 0.015 : s.was[i]); c.setFrictionCombineRule(on ? RAPIER.CoefficientCombineRule.Min : RAPIER.CoefficientCombineRule.Average); } }
  glide(dt) {
    const S = this.sim, h = dt * clamp(S.clock.rate, 0, 3); this.slides = this.slides.filter(s => {
      const b = s.b; if (b.gone || !b.enabled || S.clock.rate < 0) { if (!b.gone) { b.think = null; if (s.on) this.slick(s, false); } return false; } s.t += h * b.ts; if (s.t < 0) return true;
      if (!s.on) { if (b.held) return true; s.on = true; S.phys.stir(b); this.slick(s, true); b.rb.wakeUp(); b.setVel(s.h.clone().multiplyScalar(0.25)); if (b.L > 1) S.audio?.at('slip', b.p, clamp(b.L * 0.09, 0.15, 1), clamp(1.6 / Math.sqrt(s.lean), 1, 3)); return true; }
      const far = b.p.distanceTo(s.p), turn = 1 - Math.abs(b.q.dot(s.q)), v = b.rb.linvel(), go = v.x * s.h.x + v.y * s.h.y + v.z * s.h.z; if (far < b.L * 0.5 && turn < 0.02) {
        // So heavy a thing sinks a finger's breadth into what it lies on, and then the walls above catch on the walls below, sideways. It is carried a hair clear of its own cut until it is well under way, and again if it catches.
        if (turn < 0.002 && s.t < 4 && (far < b.L * 0.12 || go < 0.4)) { const over = (b.p.x - s.p.x) * s.n.x + (b.p.y - s.p.y) * s.n.y + (b.p.z - s.p.z) * s.n.z; if (over < 0.004) { b.p.addScaledVector(s.n, 0.008 - over); b.rb.setTranslation(b.p, true); const into = v.x * s.n.x + v.y * s.n.y + v.z * s.n.z; if (into < 0) b.rb.setLinvel({ x: v.x - into * s.n.x, y: v.y - into * s.n.y, z: v.z - into * s.n.z }, true); } }
        if (go < 0.6 && s.t < 2.5) b.rb.applyImpulse(_v.copy(s.h).multiplyScalar(b.mass * h * 3.5), true); if (!b.wood && b.L > 2 && rand() < h * 5) S.fx.emit(PT.DUST, _v.set(s.p.x + (rand() - 0.5) * b.L * 0.7, s.p.y - (b.L * 0.2), s.p.z + (rand() - 0.5) * b.L * 0.7), V3(s.h.x, 0.2, s.h.z), 1.4, 0.35); }
      if (far < b.L * 0.7 && turn < 0.06 && s.t < 7) return true; this.slick(s, false); b.think = b.after || null; return false;
    });
  }

  // --- each kind of thing ---------------------------------------------------------------------------
  tree(x, n, d, wait) {
    const S = this.sim, D = S.destroy, T = D.timber, N = n.y < 0 ? n.clone().negate() : n, e = n.y < 0 ? -d : d, whole = x.type === 'tree', c = whole ? x.felled ? (x.body || x.loose)?.p : V3(x.x, x.y + x.H * 0.4, x.z) : x.p; if (!c) return 0; let o; if (whole && !x.felled && N.y > 0.12) o = V3(x.x, (e - N.x * x.x - N.z * x.z) / N.y, x.z); else o = c.clone().addScaledVector(N, e - N.dot(c)); const still = Math.hypot(N.x, N.z) < LEVEL, made = T.split(x, N, o, 0, true, { still }); if (!made) return 0;
    this.keen.wood(o, N, x.R || 0.2, x); S.audio?.at('chop', o, 0.5); const [up, low] = made, r = Math.max(0.1, (x.R || 0.2)) * 1.05, near = o.distanceToSquared(S.focus) < 4900; if (N.y > 0.12 && near) { const u = V3().crossVectors(N, Math.abs(N.y) > 0.9 ? V3(1, 0, 0) : UP).normalize(), w = V3().crossVectors(N, u), at = i => { const a = i / 9 * Math.PI * 2; return o.clone().addScaledVector(u, Math.cos(a) * r).addScaledVector(w, Math.sin(a) * r).toArray(); }; for (let i = 0; i < 9; i++) this.seam.add(at(i), at(i + 1), 0, 1.5); }
    if (up.body && !up.body.fixed) { up.body.clean = S.clock.t + 6; this.slip(up.body, N, wait); } else if (up.loose && !still && !up.stand) T.slip(up, N, o, Math.max(r, up.R), wait); if (low.body && !low.body.fixed && low.body.v.lengthSq() < 0.05) low.body.doze(); if (up.leafy && near) S.fx.burst(PT.LEAF, up.p, 4, { r: 1.4, speed: 0.5, life: 7, size: 0.14, hue: (x.t || x).hue }); return 1;
  }
  *rock(k, n, d, wait) {
    const S = this.sim, D = S.destroy; if (!k.alive) return 0; if (n.y < 0) { n = n.clone().negate(); d = -d; } const g = D.rockGeom(k), m = new THREE.Matrix4().compose(V3(k.x, k.y, k.z), k.q, ONE); yield; const up = new Soup('rock'), low = new Soup('rock'), rim = []; part({ geom: g, m }, n, d, up, low, rim); if (up.k < 9 || low.k < 9) { up.done(); low.done(); g.dispose(); return 0; } yield;
    const a = S.veg.rockTypes[k.ty].hull, pts = []; for (let i = 0; i < a.length; i += 3) pts.push(V3(a[i] * k.S.x, a[i + 1] * k.S.y, a[i + 2] * k.S.z).applyQuaternion(k.q).add(_w.set(k.x, k.y, k.z))); const [U, L] = split(thin(pts), n, d), o = { stone: true, tint: k.basalt ? 1.001 + k.seed * 0.99 : k.seed, surf: 'rock', strength: 260 }, gy = S.terrain.height(k.x, k.z); let foot = 0, sx = 0, fx = 1e9, c = 0; const h = V3(n.x, 0, n.z).normalize(); for (const p of U) { const s = p.x * h.x + p.z * h.z; sx += s; c++; if (p.y < S.terrain.height(p.x, p.z) + 0.05) { foot++; fx = Math.min(fx, s); } } void gy; const stand = n.y < STEEP || foot > 1 && sx / c > fx;
    yield; yield* this.kneading(low, [{ pts: L, density: 2200 }]); yield* this.kneading(up, [{ pts: U, density: 2200 }]); g.dispose(); if (!k.alive) { up.waste(); low.waste(); return 0; }
    k.alive = false; D.unseat(k); const made = [this.raise(low, [{ pts: L, density: 2200 }], { ...o, fixed: true }), this.raise(up, [{ pts: U, density: 2200 }], { ...o, fixed: stand })]; const cut = this.keep({ made, took: [], p: made[0].p.clone(), back: () => { k.alive = true; D.seat(k); } }); for (const b of made) b.cutBy = cut; this.seam.rim(rim, 0, 3.8, true); this.keen.rim(rim, n, 'stone'); S.audio?.at('stone', made[0].p, 0.6); if (!stand) this.slip(made[1], n, wait); D.regrow.push({ rock: k, at: S.clock.t + 400, cut }); return 1;
  }
  /** The first stroke is the slowest: the browser has met none of this before. So, before the game begins, a wall, a rock and the land are cut a few times for nobody, and nothing comes of it. */
  limber(ms = 140) {
    const S = this.sim, D = S.destroy, t0 = performance.now(), late = () => performance.now() - t0 > ms, eye = S.focus.clone().add(V3(0, 1.7, 0)), wall = S.phys.list.find(b => b.house && b.geom && b.nailed), a = V3(), b = V3(), mid = V3(); let rock = null; S.veg.near(eye.x, eye.z, 200, t => { if (t.type === 'rock' && t.alive) rock ||= t; });
    for (let r = 0; r < 6 && !late(); r++) {
      for (const x of [wall, rock]) { if (!x || late()) continue; const q = x === rock ? { geom: D.rockGeom(x), m: new THREE.Matrix4().compose(V3(x.x, x.y, x.z), x.q, ONE) } : this.source(x), kind = q.kind || 'rock', n = V3(0.2 * r - 0.5, 1, 0.3).normalize(), up = new Soup(kind), low = new Soup(kind), at = q.geom.boundingBox || (q.geom.computeBoundingBox(), q.geom.boundingBox), d = at.getCenter(_v).applyMatrix4(q.m).dot(n); q.foot = q.head = 0;
        if (part(q, n, d, up, low, []) && up.n && low.n) { const pts = q.b ? q.b.cols.map(c => corners(c, q.b.p, q.b.q)) : [Array.from({ length: 40 }, (_, i) => V3(...WAYS[i]).applyMatrix4(q.m))]; for (const [k, s] of [[0, up], [1, low]]) { for (const z of this.kneading(s, pts.map(p => ({ pts: split(p, n, d)[k], density: 900 })).filter(p => p.pts.length > 3))) void z; horns(s.kneaded.g); } } up.waste(); low.waste(); if (x === rock) q.geom.dispose(); }
      const t = r * 1.05; mid.set(Math.sin(t), 0, Math.cos(t)); a.copy(mid).applyAxisAngle(UP, 0.5); b.copy(mid).applyAxisAngle(UP, -0.5); const n = V3().crossVectors(a, b).normalize(); if (n.y < 0) n.negate(); for (let i = 0; i <= 12; i++) S.terrain.raycast(eye, a.clone().lerp(b, i / 12).setY(-0.03).normalize(), 340); const job = this.peaks.find(eye, n, n.dot(eye), mid, V3().crossVectors(n, a).normalize(), V3().crossVectors(b, n).normalize(), 220, 1); while (!late() && !job.next().done);
    }
  }
  /** Any single thing, by whatever it is, at once. */
  one(e, n, d, wait) { const x = e.x; return e.k === 'rock' ? all(this.rock(x, n, d, wait)) : e.k === 'wood' ? this.tree(x, n, d, wait) : e.k === 'house' ? this.divide(this.joined(x), n, d, wait) : !x.enabled || x.gone ? 0 : this.divide([x], n, d, wait); }
  /** The same a little at a time, for as many pictures as it takes: ask what comes back once a picture until it is not null. */
  slow(e, n, d, wait, share = 1) {
    const x = e.x, spend = f => { const t0 = performance.now(); try { return f(); } catch (err) { console.warn('cut', err); return { done: true, value: 0 }; } finally { this.used += performance.now() - t0; } }; this.room(); if (e.k === 'wood') { const r = spend(() => ({ value: this.one(e, n, d, wait) })).value || 0; return () => r; }
    if (e.k === 'body' && (!x.enabled || x.gone)) return () => 0; const job = e.k === 'rock' ? this.rock(x, n, d, wait) : this.dividing(e.k === 'house' ? this.joined(x) : [x], n, d, wait); return () => { while (this.room(share)) { const s = spend(() => job.next()); if (s.done) return Math.max(0, s.value || 0); } return null; };
  }

  // --- the stroke -----------------------------------------------------------------------------------
  /** One stroke: o is the eye, a and b the directions to the two ends of the line. */
  strike(o, a, b, k = 1, near = 0) {
    const S = this.sim, T = S.terrain, E = S.earth, n = V3().crossVectors(a, b).normalize(); if (!(n.lengthSq() > 0.5)) return null; if (n.y < 0) { n.negate(); const t = a; a = b; b = t; } const d = n.dot(o), ea = V3().crossVectors(n, a).normalize(), eb = V3().crossVectors(b, n).normalize(), mid = V3().addVectors(a, b).normalize(), high = clamp((o.y - T.height(o.x, o.z) - 40) / 260, 0, 1.6), K = 40 + Math.round(high * 40), range = 340 + high * 420, rays = []; // from high up everything is further away, and the stroke is as much longer
    for (let i = 0; i <= K; i++) { const r = a.clone().lerp(b, i / K).normalize(), g = T.raycast(o, r, range), hit = g > 0 && g < range; rays.push({ i, K, r, t: hit ? g : 0, p: hit && g > near + 0.8 ? o.clone().addScaledVector(r, g) : null }); }
    const land = rays.filter(r => r.p), sky = rays.filter(r => !r.t && r.r.y > 0.03), reach = clamp(Math.max(0, ...land.map(r => r.t)) * 1.15 + 6, sky.length ? 260 : 40, 300 + high * 420), inside = (p, r) => { _v.subVectors(p, o); const t = _v.dot(mid); return t + r * 0.6 > near && t < reach + r && _v.dot(ea) > -r && _v.dot(eb) > -r ? Math.max(0.1, t) : 0; };
    // --- what it meets, nearest first
    const L = [], seen = new Set(), put = (k, x, t) => { if (t && !seen.has(x)) { seen.add(x); L.push({ k, x, t }); } }, c = V3();
    for (const q of S.phys.list) { if (!q.enabled || q.gone || !q.geom || q.held || q.nailed && q.sliceable === false) continue; const g = q.geom; if (!g.boundingSphere) g.computeBoundingSphere(); const r = g.boundingSphere.radius * Math.max(q.scale.x, q.scale.y, q.scale.z); c.copy(g.boundingSphere.center).applyMatrix4(q.m); if (r < 0.1 || Math.abs(c.dot(n) - d) > r) continue; const t = inside(c, r * 0.8); if (!t || this.side(q, n, d)) continue; if (q.nailed && (q.house || q.rests || q.on)) { const all = this.joined(q), root = q.house || all.find(z => seen.has(z)) || q; if (seen.has(root)) continue; for (const z of all) seen.add(z); put('house', q, 0); seen.add(root); L.push({ k: 'house', x: q, t }); } else put('body', q, t); }
    for (const x of S.destroy.timber.list) if (Math.abs(x.p.dot(n) - d) < x.L * 0.6 + x.R) put('wood', x, inside(x.p, x.L * 0.35)); for (const t of S.destroy.felled) if (t.alive && !t.gone) { const p = t.body?.p || t.loose?.p; if (p && Math.abs(p.dot(n) - d) < t.H * 0.5) put('wood', t, inside(p, t.H * 0.35)); }
    const far = Math.min(reach, (S.mobile ? 190 : 260) + high * 420); S.veg.near(o.x + mid.x * far / 2, o.z + mid.z * far / 2, far / 2 + 25, t => {
      if (!t.alive || t.felled) return; if (t.type === 'rock') { c.set(t.x, t.y, t.z); if (Math.abs(c.dot(n) - d) < t.s * 0.75) put('rock', t, inside(c, t.s * 0.6)); return; }
      const w = n.x * t.x + n.z * t.z - d; if (t.soft) { if (n.y > 0.1) { const y = -w / n.y - t.y; if (y > -0.2 && y < t.H) put('soft', t, inside(c.set(t.x, t.y + y, t.z), 0.3)); } else if (Math.abs(w + n.y * t.y) < 0.35) put('soft', t, inside(c.set(t.x, t.y + 0.3, t.z), 0.3)); return; }
      if (n.y > 0.12) { const y = -w / n.y - t.y; if (y > 0.12 && y < t.H * 0.95) put('wood', t, inside(c.set(t.x, t.y + y, t.z), t.R + 0.2)); } else if (Math.abs(w + n.y * (t.y + t.H * 0.4)) < t.R * 0.8) for (const f of [0.1, 0.35, 0.6, 0.85]) put('wood', t, inside(c.set(t.x, t.y + t.H * f, t.z), 0.4));
    });
    L.sort((p, q) => p.t - q.t); let trees = (S.mobile ? 30 : 60) * (1 + Math.min(1, high)) | 0, rocks = S.mobile ? 14 : 30, others = S.mobile ? 26 : 60, soft = 90; const todo = L.filter(e => (e.k === 'house' ? true : e.k === 'wood' ? trees-- > 0 : e.k === 'rock' ? rocks-- > 0 : e.k === 'soft' ? soft-- > 0 : others-- > 0)), T0 = 0.34; let t = 0, hits = 0, i = 0, felt = false, work = null, whole = null; const many = todo.length;
    const tops = [], far2 = [1, -1, N, -N, 2 * N, -2 * N, 2, -2]; let hill = null, e = 0;
    // The land, a step at a time. The piece waits a third of a second before it goes, as if it had not noticed; that is when it is made.
    const ground = function* () {
      // pillars, knolls and mesas: whatever stands above the plane comes off whole
      tops.push(...yield* this.peaks.find(o, n, d, mid, ea, eb, reach, near)); if (tops.length) for (const r of rays) if (r.p) { const k = Math.round((r.p.z + EDGE) / CELL) * N + Math.round((r.p.x + EDGE) / CELL); if (tops.some(q => q.on.has(k) || far2.some(i => q.on.has(k + i)))) r.p = null; } yield;
      // the ground: a line where the plane goes into it, and where a hillside stands above the plane, the whole of what stands there
      const runs = []; let run = null; for (const r of rays) { if (!r.p) { run = null; continue; } const l = run?.[run.length - 1]; if (l && Math.abs(r.t - l.t) < Math.max(4, Math.min(r.t, l.t) * 0.75)) run.push(r); else runs.push(run = [r]); } const longest = runs.reduce((q, r) => (!q || r.length > q.length ? r : q), null), soil = runs.filter(r => r.length > 1);
      if (longest?.length > 5) { hill = yield* this.hill(longest, n, d, o, Math.max(0.1, T0 - e), high); yield; } if (hill && high > 0.1) { const [i, j] = this.took, L = longest; soil.push(L.filter(r => r.i <= i), L.filter(r => r.i >= j)); } for (const r of soil) if (r.length > 1 && !(r === longest && hill)) { yield* this.carve(r, n, k); yield; } this.wake(rays, n, d, o); yield;
      for (const q of tops) { const job = this.peaks.cut(q, T0, o); let s; while (!(s = job.next()).done) yield; const b = s.value; if (b) { if (q.steep) this.divide([b], n, d, 0.3); else this.peaks.go(b, n, d, Math.max(0.12, T0 - e), q); } yield; }
    }.call(this);
    this.flash(o, a, b, reach); this.keen.air(o, mid, reach); S.magic.shake = Math.max(S.magic.shake, 0.12);
    const over = () => { this.line = this.line.filter(q => q !== ground); return false; }; this.line.push(ground); // one stroke's land at a time: the next begins on what this one has left
    S.tasks.push(h => { if (S.clock.rate < 0) return over(); e += h; if (this.line[0] !== ground) return true; while (this.room(this.busy ? 0.55 : 1)) { const t0 = performance.now(); let s = null; try { s = ground.next(); } finally { this.used += performance.now() - t0; if (!s || s.done) over(); } if (s.done) return false; } return true; });
    // Whole houses go a piece at a time; where something of one broke away meanwhile, all of it at once.
    S.tasks.push(h => {
      if (S.clock.rate < 0) return false; t += h; let left = S.mobile ? 6 : 12; while ((work || i < todo.length && left > 0 && todo[i].t < 30 + t * 900) && this.room()) { const t0 = performance.now(); if (work) { const s = work.next(); this.used += performance.now() - t0; if (s.done) { work = null; if (s.value > 0 || s.value < 0 && this.one(whole, n, d, 0.12)) hits++; } continue; } const e = todo[i++], wait = Math.max(0.12, T0 - t + e.t * 0.0012); if (e.k === 'soft') { S.ruin_.mow(e.x, 3); continue; } if (e.k === 'house' || e.k === 'body' && e.x.enabled && !e.x.gone && e.x.fixed) { whole = e; work = this.dividing(e.k === 'house' ? this.joined(e.x) : [e.x], n, d, wait); continue; } if (e.k === 'rock') { whole = e; work = this.rock(e.x, n, d, wait); left--; continue; } const q = this.one(e, n, d, wait); this.used += performance.now() - t0; if (q) hits++; left -= e.k === 'wood' ? 2 : 1; }
      if (!felt) { felt = true; S.ruin_.every(w => { const y = w.size * 0.5; c.set(w.p.x, w.p.y + y, w.p.z); if (Math.abs(c.dot(n) - d) > w.size * (0.46 * n.y + 0.14) || !inside(c, w.size * 0.3)) { if (inside(c, 5)) w.scare?.(o, 2); return; } if (w.kid) { w.fling?.(V3(n.x * 3, 2.5, n.z * 3), 'space'); return; } if (w.sever(n, o)) { hits++; S.note('undivided'); } }); }
      if (work || i < todo.length && t < 8) { this.busy2 = true; return true; } if (hits) S.note('unzipped'); if (hits > 12) S.note('lumber'); return false;
    }); for (const f of S.fields.list) if (f.type === F.VORTEX && !f.dead && Math.abs(n.x * f.p.x + n.z * f.p.z + n.y * (f.p.y + 8) - d) < f.r * 0.7 + 4 && inside(c.set(f.p.x, f.p.y + 6, f.p.z), f.r)) S.weave.halve(f, Math.abs(n.y) > 0.15 ? (d - n.x * f.p.x - n.z * f.p.z) / n.y : f.p.y + f.param * 0.4); S.weave.part(rays, n, d, k); return { n, d, many, land, sky, tops, hill: () => hill };
  }
  /** All the cuts there are share so much of each picture's time, however fast they come. */
  room(share = 1) { if (this.at !== this.sim.time) { this.at = this.sim.time; this.used = 0; this.busy = this.busy2; this.busy2 = false; } return this.used < (this.sim.mobile ? 2.6 : 6) * share; }
  /** The stroke itself: seen across the whole view for a moment, heard once. */
  flash(o, a, b, reach) { const S = this.sim, r = Math.min(9, reach * 0.4), p = o.clone().addScaledVector(a, r), q = o.clone().addScaledVector(b, r); void p; void q; S.audio?.at('blade', S.powers?.tip || o, 1); const m = V3().addVectors(a, b).normalize(); for (let i = 0; i < 22; i++) { const u = rand(), e = a.clone().lerp(b, u).normalize(); S.fx.emit(PT.VOID, o.clone().addScaledVector(e, 5 + rand() * 16), m.clone().multiplyScalar(5), 0.5 + rand() * 0.4, 0.03); } S.R.light(o.clone().addScaledVector(m, 7), 16, 2.6, 1.5, 5); }
  /** A line in the earth, straight and narrow, along the way the plane goes into it. */
  *carve(run, n, k) {
    const S = this.sim, T = S.terrain, pts = run.map(r => r.p), t = run[run.length >> 1].t, w = 0.85 + Math.min(1.6, t * 0.008) + Math.max(0, t - 110) * 0.026, wet = p => T.depth(p.x, p.z) > 0.12, dry = pts.filter(p => !wet(p)); for (let i = 0; i < pts.length; i += 3) if (wet(pts[i])) { const q = pts[i].clone().setY(T.waterLevel(pts[i].x, pts[i].z)); S.splash(q, 1.6, 1.6); S.flood?.part?.(q, 3); S.globes && S.water.splash(q, 3, -1.2); } if (dry.length < 2) return; const depth = lerp(3.4, 1.5, clamp(1.2 - n.y)) * 0 + clamp(1.7 + k * 1.3, 1.5, 5) + Math.max(0, w - 2.4) * 0.85; yield* S.earth.carving(pts, w, depth); this.keen.ground(pts, n, w, wet); yield;
    for (let i = 0; i + 1 < pts.length; i++) { const p = pts[i], q = pts[i + 1], m = Math.max(1, Math.min(14, Math.ceil(p.distanceTo(q) / 1.5))); let l = null; for (let j = 0; j <= m; j++) { const x = lerp(p.x, q.x, j / m), z = lerp(p.z, q.z, j / m), e = [x, T.height(x, z) + 0.06, z]; if (l) this.seam.add(l, e, i * 0.002, 2.4 + Math.max(0, w - 2.4) * 0.35); l = e; } }
    const e = pts[0], f = pts[pts.length - 1], L = Math.hypot(f.x - e.x, f.z - e.z); if (L > 2) {  S.earth.scar((e.x + f.x) / 2, (e.z + f.z) / 2, Math.min(150, L / 2 + 5)); } for (let i = 0; i < Math.min(24, L); i++) { const p = pts[Math.floor(rand() * pts.length)]; S.fx.emit(PT.DUST, V3(p.x + rand() - 0.5, p.y + 0.2, p.z + rand() - 0.5), V3((rand() - 0.5) * 0.6, 0.9 + rand(), (rand() - 0.5) * 0.6), 1.6, 0.4 + w * 0.2); } S.audio?.at('dig', pts[pts.length >> 1], 0.6); S.note('dao');
  }
  /** Where the line runs through sky, the clouds part along it. */
  wake(rays, n, d, o) { const S = this.sim, up = rays.filter(r => !r.t && r.r.y > 0.05); if (up.length < 6) return; const a = S.sky.aim(o, up[0].r), b = S.sky.aim(o, up[up.length - 1].r); if (!a || !b) return; const L = Math.hypot(b.x - a.x, b.z - a.z); if (L < 20) return; const dx = (b.x - a.x) / L, dz = (b.z - a.z) / L; let t = 0; S.tasks.push(h => { t += h * 3; const u = Math.min(1, t); S.sky.slice(lerp(a.x, b.x, u * 0.5), lerp(a.z, b.z, u * 0.5), dx, dz, Math.min(700, L * 0.5 * u + 40), 24 + 0.045 * Math.hypot((a.x + b.x) / 2 - o.x, (a.z + b.z) / 2 - o.z)); return t < 1; }); S.note('parting'); void n; void d; }

  // --- the hillside ---------------------------------------------------------------------------------
  /** What of a slope stands above the plane, behind the line, taken out in one piece, a step at a time. Returns it, or null when there is nothing there that could come away. */
  *hill(run, n, d, eye, wait, high = 0) {
    const S = this.sim, T = S.terrain, E = S.earth; let a = run[0].p, b = run[run.length - 1].p, W = Math.hypot(b.x - a.x, b.z - a.z); const wide = 56 + high * 50; if (W < 4 || n.y < 0.42) return null; if (W > wide) { // the part of a long line where the hill stands highest over it
      const ux = (b.z - a.z) / W, uz = -(b.x - a.x) / W, g = ux * (a.x - eye.x) + uz * (a.z - eye.z) < 0 ? -1 : 1, over = run.map(r => T.height(r.p.x + ux * g * 5, r.p.z + uz * g * 5) - (d - n.x * (r.p.x + ux * g * 5) - n.z * (r.p.z + uz * g * 5)) / n.y); let m = 0, hi = -1e9; for (let i = 0; i < run.length; i++) { const v = (over[i] + (over[i - 1] ?? 0) + (over[i + 1] ?? 0)); if (v > hi) { hi = v; m = i; } }
      const E0 = run.length - 1; let l = m, r = m; while (r - l < run.length - 1) { const L = l > 0 ? run[l - 1].p : null, R = r < run.length - 1 ? run[r + 1].p : null, left = L && (!R || over[l - 1] > over[r + 1]), q = left ? L : R, e = left ? run[r].p : run[l].p; if (Math.hypot(q.x - e.x, q.z - e.z) > wide) break; left ? l-- : r++; } run = run.slice(l, r + 1).map((q, i, A) => (i && i < A.length - 1 ? q : { ...q, cut: i ? r < E0 : l > 0 })); if (run.length < 3) return null; a = run[0].p; b = run[run.length - 1].p; W = Math.hypot(b.x - a.x, b.z - a.z); if (W < 4) return null;
    }
    const all = run; this.took = [run[0].i, run[run.length - 1].i]; let cx = (b.x - a.x) / W, cz = (b.z - a.z) / W; let kx = cz, kz = -cx; if (kx * (a.x - eye.x) + kz * (a.z - eye.z) < 0) { kx = -kx; kz = -kz; } const lean = Math.hypot(n.x, n.z), out = lean > 1e-4 ? -(n.x * kx + n.z * kz) / lean : 1; const rests = lean < LEVEL || out < 0.12; if (rests && high > 0.1) return null; // leaning into the hill, it has nowhere to go: cut all the same, and it stays
    const B = clamp(W * 0.5, 5, 38 + high * 24), py = (x, z) => (d - n.x * x - n.z * z) / n.y, nv = clamp(Math.round(B / 1.5), 5, 26), at = (u, s) => [a.x + cx * u + kx * s, a.z + cz * u + kz * s]; let vol = 0, most = 0, nu = 6, s0 = null, s1 = null; const P = run.map(r => ({ u: (r.p.x - a.x) * cx + (r.p.z - a.z) * cz, s: (r.p.x - a.x) * kx + (r.p.z - a.z) * kz })).sort((p, q) => p.u - q.u);
    // where the hill's own edge hid the rest of it, the plane goes on round the corner
    if (n.y > 0.42) for (const end of [0, 1]) { const last = end ? all[all.length - 1] : all[0]; if (last.i < 1 || last.i > last.K - 1 || last.cut) continue; let p = end ? P[P.length - 1] : P[0]; for (let g = 0; g < 9; g++) { const u = p.u + (end ? 1.6 : -1.6); let s = null; for (let q = p.s - 2; q < p.s + 7; q += 0.4) { const [x, z] = at(u, q); if (T.height(x, z) - py(x, z) > 0.05) { s = q; break; } } if (s === null || s === p.s - 2 || !S.stage.has(...at(u, s), 6)) break; p = { u, s }; end ? P.push(p) : P.unshift(p); } }
    if (P[0].u < 0) { const m = P[0].u; for (const p of P) p.u -= m; a = V3(a.x + cx * m, a.y, a.z + cz * m); W -= m; } W = Math.max(W, P[P.length - 1].u); nu = clamp(Math.round(W / 1.5), 6, 72); s0 = new Float32Array(nu + 1); s1 = new Float32Array(nu + 1);
    const RR = Math.ceil(B / 0.75) + 1, TH = new Float32Array((nu + 1) * RR); for (let i = 0; i <= nu; i++) { const u = W * i / nu; let j = 0; while (j < P.length - 2 && P[j + 1].u < u) j++; const p = P[j], q = P[j + 1], f = clamp((u - p.u) / Math.max(1e-3, q.u - p.u)); let s = s0[i] = lerp(p.s, q.s, f), e = s, gone = 0; for (let r = 0; r < B; r += 0.75) { const [x, z] = at(u, s + r), th = T.height(x, z) - py(x, z); if (th > 15.5 + high * 14 || !S.stage.has(x, z, 6) || T.water[T.idx(x, z)] > T.height(x, z) + 0.3) break; TH[i * RR + Math.round(r / 0.75)] = th; if (th < 0.03) { if (r > 1.5) { gone = 1; e = s + r; break; } } else { vol += th * 0.75 * W / nu; most = Math.max(most, th); } e = s + r; } s1[i] = e; if (i % 14 === 13) yield; }
    // what is built on the hill keeps the ground it stands on
    const keep = [...S.obstacles.map(q => [q[0], q[1], q[2] || 1])]; for (const q of S.phys.list) if (q.nailed && !q.cutBy && q.enabled && q.geom) { const g = q.geom; if (!g.boundingBox) g.computeBoundingBox(); const B = g.boundingBox; keep.push([q.p.x, q.p.z, Math.hypot(Math.max(-B.min.x, B.max.x), Math.max(-B.min.z, B.max.z)) * 0.8]); }
    for (const [x, z, r] of keep) { const dx = x - a.x, dz = z - a.z, u = dx * cx + dz * cz, s = dx * kx + dz * kz, R = r + 0.9; if (u < -R || u > W + R || s < -R - 60 || s > 60) continue; for (let i = 0; i <= nu; i++) { const w = Math.abs(W * i / nu - u); if (w < R + W / nu) { const e = s - Math.sqrt(Math.max(0, R * R - w * w)); if (e < s1[i] && s + R > s0[i]) s1[i] = Math.max(s0[i], e); } } }
    vol = most = 0; for (let i = 0; i <= nu; i++) for (let j = 0; j < RR && s0[i] + j * 0.75 < s1[i]; j++) { const th = TH[i * RR + j]; vol += Math.max(0, th) * 0.75 * W / nu; most = Math.max(most, th); }
    if (most < 1.2 || vol < 10 || vol / (W * B) < 0.45) return null; // meadows that only happen to rise a little are left with the line
    const inn = (x, z, m = 0) => { const dx = x - a.x, dz = z - a.z, u = dx * cx + dz * cz; if (u < m || u > W - m) return false; const g = Math.min(nu - 1, u / W * nu | 0), f = u / W * nu - g, s = dx * kx + dz * kz; return s > lerp(s0[g], s0[g + 1], f) + m * 0.2 && s < lerp(s1[g], s1[g + 1], f) - m; };
    // the piece: the turf on top as it lies, the cut below, and clean walls where the line ended
    const G = new Soup('clod'), nor = V3(), grid = []; let bed = 0; for (let i = 0; i <= nu; i++) { const row = []; for (let j = 0; j <= nv; j++) { const [x, z] = at(W * i / nu, lerp(s0[i], s1[i], j / nv)), y = T.height(x, z), p = py(x, z), base = E.at(x, z); row.push({ x, z, y: Math.max(y, p + 0.004), p, dug: Math.max(0, -base), t: -1, b: -1 }); bed = Math.max(bed, y - p); } grid.push(row); if (i % 12 === 11) yield; }
    const v = (g, y, nx, ny, nz, dep) => { const o = G.add(g.x, y, g.z), A = G.a; A[o + 3] = nx; A[o + 4] = ny; A[o + 5] = nz; A[o + 6] = g.x; A[o + 7] = y; A[o + 8] = g.z; A[o + 9] = dep; }, wall = (g, h, nx, nz) => { if (g.y - g.p < 0.01 && h.y - h.p < 0.01) return; v(g, g.y, nx, 0, nz, 0.15); v(h, h.y, nx, 0, nz, 0.15); v(h, h.p, nx, 0, nz, h.y - h.p + 0.15); v(g, g.y, nx, 0, nz, 0.15); v(h, h.p, nx, 0, nz, h.y - h.p + 0.15); v(g, g.p, nx, 0, nz, g.y - g.p + 0.15); }; const flip = cx * kz - cz * kx < 0, top = g => { if (g.t >= 0) { G.again(g.t); return; } g.t = G.n; T.normal(g.x, g.z, nor); v(g, g.y, nor.x, nor.y, nor.z, g.dug); }, low = g => { if (g.b >= 0) { G.again(g.b); return; } g.b = G.n; v(g, g.p, -n.x, -n.y, -n.z, g.y - g.p + 0.2); }; const quad = (p, q, r, s, fn) => { for (const g of flip ? [p, r, q, p, s, r] : [p, q, r, p, r, s]) fn(g); };
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const p = grid[i][j], q = grid[i + 1][j], r = grid[i + 1][j + 1], s = grid[i][j + 1]; if (Math.max(p.y - p.p, q.y - q.p, r.y - r.p, s.y - s.p) < 0.01) continue; quad(p, s, r, q, top); quad(p, q, r, s, low); if (j === nv - 1 && i % 10 === 9) yield; }
    for (let i = 0; i < nu; i++) flip ? wall(grid[i][nv], grid[i + 1][nv], kx, kz) : wall(grid[i + 1][nv], grid[i][nv], kx, kz); for (let j = 0; j < nv; j++) { flip ? wall(grid[0][j], grid[0][j + 1], -cx, -cz) : wall(grid[0][j + 1], grid[0][j], -cx, -cz); flip ? wall(grid[nu][j + 1], grid[nu][j], cx, cz) : wall(grid[nu][j], grid[nu][j + 1], cx, cz); }
    yield; G.solid = G.k; yield* this.turf(G, grid, nu, nv, W, B, eye);
    const solids = [], mu = Math.max(1, Math.round(W / 6)), mv = Math.max(1, Math.round(B / 8)); for (let i = 0; i < mu; i++) for (let j = 0; j < mv; j++) { const pts = []; let thick = 0; for (let g = 0; g < 3; g++) for (let h = 0; h < 3; h++) { const e = Math.min(1.5, W * 0.2), u = clamp(W * (i + g / 2) / mu, e, W - e), I = clamp(u / W * nu, 0, nu - 1e-3), i0 = I | 0, A = lerp(s0[i0], s0[i0 + 1], I - i0), Z = lerp(s1[i0], s1[i0 + 1], I - i0), s = clamp(lerp(A, Z, (j + h / 2) / mv), A + 0.05, Math.max(A + 0.1, Z - 1.6)), [x, z] = at(u, s), y = T.height(x, z), p = py(x, z) + 0.03; thick = Math.max(thick, y - p); pts.push(V3(x, p, z), V3(x, Math.max(p + 0.05, y - 0.03), z)); } if (thick > 0.25) solids.push({ pts, density: 1500 }); } if (!solids.length) return null; yield; yield* this.kneading(G, solids);
    const riders = []; let room = S.mobile ? 16 : 34; const [ox, oz] = at(W / 2, (s0[nu >> 1] + s1[nu >> 1]) / 2), R = Math.hypot(W, B) / 2 + 4, kin = []; S.veg.near(ox, oz, R, q => { if (q.alive && !q.felled && inn(q.x, q.z)) kin.push(q); }); S.ruin_.every(w => { if (inn(w.p.x, w.p.z)) w.fling?.(V3((rand() - 0.5) * 2, 3, (rand() - 0.5) * 2), 'space'); });
    const slab = this.raise(G, solids, { name: 'hill', kind: 'hill', strength: 1e9, flammable: false, vol, float: 0.2 }), H = slab.m.clone().invert(); slab.home = slab.m.clone(); slab.stone = false; slab.surf = 'clod';
    for (const q of kin) { if (q.type === 'rock') { if (room > 0) { room--; const r = S.destroy.dislodge(q); if (r) { r.clean = S.clock.t + 9; r.rb.sleep(); } } continue; } if (q.soft) { S.ruin_.mow(q, 0); continue; } if (room-- > 0 && !q.elder) riders.push(this.ride(q, H)); else S.destroy.fell(q, V3(-kx, 0, -kz), 0.6, 0); }
    slab.riders = riders; slab.rb.setEnabled(false); const base = slab.draw.bind(slab); slab.draw = () => { base(); for (const r of riders) if (r.on) r.t.m.copy(slab.m).multiply(r.m); }; slab.after = slab.think = (q, h) => this.roll(q, h); const cut = this.keep({ made: [slab], took: [], p: slab.p.clone(), stays: true, hill: true, back: () => { for (const r of riders) this.stand(r); } }); slab.cutBy = cut; yield; if (slab.gone || cut.undone) return null;
    // the ground beneath it now lies in the plane of the cut
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const q of grid) for (const g of q) { x0 = Math.min(x0, g.x); x1 = Math.max(x1, g.x); z0 = Math.min(z0, g.z); z1 = Math.max(z1, g.z); } yield* E.plane((x, z) => (inn(x, z) ? py(x, z) : null), x0, z0, x1, z1); const firm = { x0: x0 - 2, x1: x1 + 2, z0: z0 - 2, z1: z1 + 2, in: inn }; E.firm.push(firm);
    const lay = slab.p.clone(); S.tasks.push(() => { if (!slab.gone && slab.enabled && !cut.undone && slab.p.distanceTo(lay) < 1.6) return true; E.loosen(firm); return false; }); // no earth runs in under it while it lies there
    const mx = V3((x0 + x1) / 2, 0, (z0 + z1) / 2); E.scar(mx.x, mx.z, Math.hypot(x1 - x0, z1 - z0) / 2 + 3); const tiles = []; for (const t of [...E.up, ...E.col.keys()]) { const X = ST.x0 + (t % TILES) * TILE_SIZE, Z = ST.z0 + Math.floor(t / TILES) * TILE_SIZE; if (X < x1 + 2 && X + TILE_SIZE > x0 - 2 && Z < z1 + 2 && Z + TILE_SIZE > z0 - 2) { tiles.push(t); E.built.delete(t); } }
    let held = 0; S.tasks.push(h => { if (slab.gone || cut.undone) return false; if (!slab.enabled) return true; /* cut again while it waited: it must not come back to the solver unseen */ held += h; if (held < wait + 0.12 || held < 3 && tiles.some(t => E.used[t] && !E.built.has(t))) return true; slab.rb.setEnabled(true); slab.p.addScaledVector(n, 0.007); slab.rb.setTranslation(slab.p, false); if (rests) this.settle(slab); else { const foot = []; for (let i = 0; i <= nu; i += Math.max(1, nu / 9 | 0)) for (let j = 0; j <= nv; j += Math.max(1, nv / 6 | 0)) { const g = grid[i][j]; if (g.y - g.p > 0.4) foot.push([g.x, g.p, g.z, g.y - g.p]); } this.sledge(slab, n, lean, foot, V3(-kx, (n.x * kx + n.z * kz) / n.y, -kz)); } return false; }); // it has no weight until the solver has seen the ground under it
    let l = null; for (let i = 0; i <= nu; i++) { const g = grid[i][0], e = [g.x, g.p + 0.05, g.z]; if (l) this.seam.add(l, e, 0, 2.6); l = e; } S.audio?.at('dig', slab.p, 1); S.note('dao'); S.note('landslip'); return slab;
  }
  /** It lies where it lies: as firm as the hill, until some power pulls hard enough. Then, for a moment, it only comes away slowly. */
  settle(b, log = false) { if (b.gone || b.fixed) return; b.rb.setBodyType(RAPIER.RigidBodyType.Fixed, false); b.fixed = true; b.strength = 6; b.anchor = { p: b.p.clone(), q: b.q.clone() }; b.onRelease = q => { q.calm = 1.6; q.top = 3; }; if (log) this.sim.phys.log(() => { if (b.gone || !b.fixed) return; b.fixed = false; b.rb.setBodyType(RAPIER.RigidBodyType.Dynamic, false); }); }
  /** A piece of hill goes down the plane it was cut along, exactly along it, faster and faster. Where ground stands in its way it stops there; where it hangs out over the edge it is left to fall. */
  sledge(b, n, lean, foot, front) {
    const S = this.sim, T = S.terrain, from = b.p.clone(), dir = V3(n.x * n.y, n.y * n.y - 1, n.z * n.y).normalize(), all = foot.reduce((q, f) => q + f[3], 0) || 1; let s = 0, v = 0.2, was = 0; b.rb.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true); S.audio?.at('slip', b.p, 1, 2.6);
    const free = (go, w) => { if (b.gone) return; b.rb.setBodyType(RAPIER.RigidBodyType.Dynamic, true); if (!go) { b.p.set(from.x + dir.x * s, from.y + dir.y * s, from.z + dir.z * s); b.rb.setTranslation(b.p, false); if (S.clock.rate > 0) this.settle(b, true); return; } b.calm = 2; b.top = v + 4; b.freed = true; b.v.copy(dir).multiplyScalar(v); b.setVel(b.v); b.rb.setAngvel({ x: dir.z * w, y: 0, z: -dir.x * w }, true); b.lighten(); };
    S.tasks.push(h => {
      if (b.gone || !b.enabled) return false; if (S.clock.rate < 0) { free(false); return false; } if (b.held || !h) return true; h *= b.ts; v = Math.min(16, v + 9.81 * lean * 0.8 * h); const to = s + v * h; let out = 0, up = 0; for (const f of foot) { const g = T.height(f[0] + dir.x * to, f[2] + dir.z * to) - f[1] - dir.y * to; if (g > 1.1) up += f[3]; else if (g < -0.35) out += f[3]; }
      if (up / all > 0.1 && s < 0.6 && front) { const y = front.y / front.length(); if (y < -0.09 && dir.dot(front) / front.length() < 0.995) { from.copy(b.p); dir.copy(front).normalize(); lean = -y; s = 0; front = null; return true; } } // the hill holds it at one end: then straight out
      if (up / all > 0.1 && to > 0.3) { S.magic.shake = Math.max(S.magic.shake, Math.min(0.5, v * 0.07)); S.audio?.at('dig', b.p, clamp(v * 0.2)); free(false); return false; }
      s = to; b.rb.setNextKinematicTranslation({ x: from.x + dir.x * s, y: from.y + dir.y * s, z: from.z + dir.z * s }); if ((was += h) > 0.05) { was = 0; const f = foot[Math.floor(rand() * foot.length)], x = f[0] + dir.x * s, z = f[2] + dir.z * s; S.fx.emit(PT.DUST, V3(x, T.height(x, z) + 0.3, z), V3(dir.x * v * 0.4, 0.6, dir.z * v * 0.4), 2, 0.6 + rand() * 0.8); }
      if (out / all > 0.46 || s > 90) { free(true, 0.12 + v * 0.02); return false; } return true;
    });
  }
  /** Blades of grass for a piece of ground that is no longer where the grass is sown. */
  *turf(G, grid, nu, nv, W, B, eye) { const S = this.sim, T = S.terrain; if (Math.hypot(grid[nu >> 1][0].x - eye.x, grid[nu >> 1][0].z - eye.z) > 110) return; const many = Math.min(S.mobile ? 2600 : 9000, W * B * 6), up = V3(), c0 = V3(); let sl = 1; void c0; for (let k = 0; k < many; k++) { if (k % 300 === 299) yield; const i = rand() * nu, j = rand() * nv, g = grid[i | 0][j | 0], q = grid[(i | 0) + 1][(j | 0) + 1], f = rand(), x = lerp(g.x, q.x, f) + (rand() - 0.5) * 0.8, z = lerp(g.z, q.z, f) + (rand() - 0.5) * 0.8; if (g.y - g.p < 0.3) continue; if (k % 4 === 0 || g.g === undefined) { g.g = T.biome(x, z)[3] > 0.5 || T.normal(x, z, up).y < 0.72 ? 0 : 1; } sl = g.g; if (!sl) continue; const y = T.height(x, z), a = rand() * 6.28, w = 0.016 + rand() * 0.016, h = 0.2 + rand() * 0.28, lx = (rand() - 0.5) * 0.3, lz = (rand() - 0.5) * 0.3; const ca = Math.cos(a) * w, sa = Math.sin(a) * w, i0 = G.n; for (let e = 0; e < 3; e++) { const o = e === 2 ? G.add(x + lx, y + h, z + lz) : e ? G.add(x + ca, y - 0.02, z + sa) : G.add(x - ca, y - 0.02, z - sa), A = G.a; A[o + 3] = 0.1; A[o + 4] = 0.98; A[o + 5] = 0.1; A[o + 6] = x; A[o + 7] = y; A[o + 8] = z; A[o + 9] = 0; } G.again(i0 + 1); G.again(i0); G.again(i0 + 2); } }
  /** A tree that stands on the piece goes where the piece goes, until it is thrown off. */
  ride(t, H) { const D = this.sim.destroy, save = t.m.clone(); D.unseat(t); t.felled = true; this.sim.veg.fallen.add(t); return { t, save, m: H.clone().multiply(t.m), on: true }; }
  stand(r) { const t = r.t, D = this.sim.destroy; if (t.body && !t.body.gone) this.sim.phys.remove(t.body); D.timber.unloose(t); r.on = false; t.body = null; t.felled = false; t.gone = false; t.alive = true; t.m.copy(r.save); D.felled.delete(t); if (!t.col) D.stand(t); }
  /** A piece of hill on the move: it takes along what stands in its way, and what stands on it goes over when it tilts. */
  roll(b, h) { if (b.calm > 0) { b.calm -= h; const l = b.v.length(), w = b.lite?.w || b.rb.angvel(), a = Math.hypot(w.x, w.y, w.z); if (l > b.top) b.setVel(b.v.multiplyScalar(b.top / l)); if (a > 0.6 && b.lite) w.multiplyScalar(0.6 / a); else if (a > 0.6) b.rb.setAngvel({ x: w.x * 0.6 / a, y: w.y * 0.6 / a, z: w.z * 0.6 / a }, true); }
    const S = this.sim; if ((b.rt = (b.rt || 0) - h) > 0) return; b.rt = 0.12; const v = b.v.length(), T = S.terrain, tilt = V3(0, 1, 0).applyQuaternion(b.q).y; if (b.riders && (tilt < 0.9 || v > 9 || b.v.y < -6)) { let n = 3; for (const r of b.riders) { if (!r.on || !n) continue; n--; r.on = false; const t = r.t, q = new THREE.Quaternion(), p = V3(); t.m.decompose(p, q, _w); p.add(V3(0, t.H / 2, 0).applyQuaternion(q)); S.destroy.timber.throw(t, p, q, b.v); } }
    if (v < 0.8) { if (b.p.y - T.height(b.p.x, b.p.z) < b.L && (b.still = (b.still || 0) + 0.12) > 1.6) { b.think = b.after = null; } return; } b.still = 0; const r = b.L * 0.42, x = b.p.x + b.v.x * 0.25, z = b.p.z + b.v.z * 0.25; let k = 5; S.veg.near(x, z, r + 3, t => { if (!k || !t.alive || t.felled || t.elder) return; if (Math.abs(t.y - b.p.y) > b.L * 0.5) return; if (t.soft) { S.ruin_.mow(t, 0); return; } k--; if (t.type === 'rock') S.destroy.dislodge(t); else S.destroy.fell(t, b.v, Math.min(5, v), 0); });
    S.phys.near(V3(x, b.p.y, z), r + 2, q => { if (q !== b && q.fixed && q.strength < 1e6 && v > 1.5) q.release(); }); if (v > 1.2) for (let i = 0; i < 3; i++) { const a = rand() * 6.28, X = b.p.x + Math.cos(a) * r, Z = b.p.z + Math.sin(a) * r; S.fx.emit(PT.DUST, V3(X, T.height(X, Z) + 0.4, Z), V3((rand() - 0.5) * 3, 1 + rand() * 2, (rand() - 0.5) * 3), 2.4, 1.4 + rand()); } S.magic.shake = Math.max(S.magic.shake, Math.min(0.35, v * 0.03 * clamp(60 / b.p.distanceTo(S.focus)))); if ((b.rumble = (b.rumble || 0) - 0.12) < 0) { b.rumble = 0.5; S.audio?.at('dig', b.p, clamp(v * 0.15, 0.2, 1)); }
  }
  /** The view itself is cut: along the line its two sides slip past each other for a tenth of a second. */
  shear(L) { const W = innerWidth, H = innerHeight, x = (L.x1 - L.x0) * W / H, y = L.y0 - L.y1, l = Math.hypot(x, y) || 1; this.R.pComp.uniforms.uSlit.value.set((L.x0 + L.x1) / 2, 1 - (L.y0 + L.y1) / 2, x / l, y / l); this.slit = { t: 0, l: l / 2 }; }
  tick(dt) { const q = this.slit; if (q) { q.t += dt; const u = q.t / 0.3; this.R.pComp.uniforms.uSlit2.value.set(q.l, 0.011 * Math.pow(Math.max(0, 1 - q.t / 0.17), 2), Math.max(0, 1 - u) ** 2, 0); if (u >= 1) this.slit = null; } this.seam.tick(dt); this.keen.tick(dt); this.glide(dt); if ((this.mt = (this.mt || 0) - dt) < 0) { this.mt = 1.3; if (this.sim.clock.rate > 0) this.mend(); } void ST; void _q; }
}
