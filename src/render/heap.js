// Things of which there is only one: the halves of whatever was cut, and broken stone. Each has a shape of its own.
// Given a drawing call of its own as well, four times over with the shadow maps, a few hundred of them would take a phone
// longer to ask for than to draw. So all that are made of the same stuff lie in one long row of triangles and are drawn
// with a single call. Where each of them stands is read from a table, and only the rows that changed are sent again.
import * as THREE from 'three';
import { PropBatch, drift } from '../physics/world.js';

/** Which stretches of a long row are free. */
class Space {
  constructor(n) { this.free = [[0, n]]; this.n = n; }
  /** The start of the shortest free stretch that n fit into, or -1. */
  take(n) { const F = this.free; let b = -1, m = 1e9; for (let i = 0; i < F.length; i++) { const l = F[i][1]; if (l >= n && l < m) { m = l; b = i; } } if (b < 0) return -1; const f = F[b], at = f[0]; if (f[1] === n) F.splice(b, 1); else { f[0] += n; f[1] -= n; } return at; }
  give(at, n) { const F = this.free; let i = 0; while (i < F.length && F[i][0] < at) i++; const p = F[i - 1], q = F[i], a = p && p[0] + p[1] === at, b = q && at + n === q[0]; if (a) { p[1] += n; if (b) { p[1] += q[1]; F.splice(i, 1); } } else if (b) { q[0] = at; q[1] += n; } else F.splice(i, 0, [at, n]); }
}

const ROWS = 1024, ROW = 24;
/** Everything made of one surface that has no twin. `extra` names what each corner carries besides its place and its normal. */
export class Heap {
  constructor(R, surf, extra, start = 131072) {
    this.R = R; this.surf = surf; this.extra = extra; this.w = 7 + extra.reduce((n, e) => n + e[1], 0); this.list = []; this.ids = Array.from({ length: ROWS - 1 }, (_, i) => ROWS - 1 - i); this.fresh = 3; this.lo = ROWS; this.hi = -1;
    const t = this.tex = new THREE.DataTexture(this.T = new Float32Array(ROWS * ROW), 6, ROWS, THREE.RGBAFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; this.size(start); this.V.take(1); this.X.take(3); // the first corner stands nowhere: it is what an empty heap draws
    const m = R.add(this.g, surf.pooled({ value: t })); this.view = m.main; this.sh = m.shadows; for (const q of [m.main, ...m.shadows]) Object.assign(q, { isBatchedMesh: true, _multiDrawStarts: new Int32Array(ROWS), _multiDrawCounts: new Int32Array(ROWS), _multiDrawCount: 0, _multiDrawInstances: null, _matricesTexture: null, _indirectTexture: null, _colorsTexture: null, colorTexture: null }); R.casters.add(this);
  }
  /** Room for n corners. It never grows: that would mean sending all of it again, in the middle of a cut. */
  size(n) {
    this.A = new Float32Array(n * this.w); this.I = new Uint32Array(n * 4); this.V = new Space(n); this.X = new Space(n * 4); this.A.fill(0); this.I.fill(0); const g = new THREE.BufferGeometry(), b = this.vb = new THREE.InterleavedBuffer(this.A, this.w).setUsage(THREE.DynamicDrawUsage); let o = 0; for (const [k, s] of [['position', 3], ['normal', 3], ['aSlot', 1], ...this.extra]) { g.setAttribute(k, new THREE.InterleavedBufferAttribute(b, s, o)); o += s; }
    this.ix = new THREE.BufferAttribute(this.I, 1).setUsage(THREE.DynamicDrawUsage); g.setIndex(this.ix); g.boundingSphere = new THREE.Sphere(undefined, 1e6); this.g = g;
  }
  /** Lay the triangles of a piece down in the row. False when there is no room. */
  put(p) {
    const P = p.geom.attributes.position, G = p.geom.index, n = P.count, c = G ? G.count : n, { w } = this; if (!this.ids.length) return false; const v = this.V.take(n), x = v < 0 ? -1 : this.X.take(c); if (x < 0) { if (v >= 0) this.V.give(v, n); return false; }
    const { A, I } = this, id = p.id = this.ids.pop(), src = p.geom.attributes; p.v = v; p.n = n; p.x = x; p.c = c; let o = v * w; const a = P.array, b = src.normal.array; for (let i = 0, k = o; i < n * 3; i += 3, k += w) { A[k] = a[i]; A[k + 1] = a[i + 1]; A[k + 2] = a[i + 2]; A[k + 3] = b[i]; A[k + 4] = b[i + 1]; A[k + 5] = b[i + 2]; A[k + 6] = id; }
    o += 7; for (const [k, s] of this.extra) { const e = src[k].array; for (let i = 0, q = o, z = 0; i < n; i++, q += w) for (let j = 0; j < s; j++) A[q + j] = e[z++]; o += s; } if (G) { const g = G.array; for (let i = 0; i < c; i++) I[x + i] = g[i] + v; } else for (let i = 0; i < c; i++) I[x + i] = v + i;
    this.vb.addUpdateRange(v * w, n * w); this.vb.needsUpdate = true; this.ix.addUpdateRange(x, c); this.ix.needsUpdate = true; this.list.push(p); p.on = true; return true;
  }
  take(p) { this.V.give(p.v, p.n); this.X.give(p.x, p.c); this.ids.push(p.id); const L = this.list, i = L.indexOf(p); L[i] = L[L.length - 1]; L.pop(); p.on = false; }
  touch(id) { if (id < this.lo) this.lo = id; if (id > this.hi) this.hi = id; }
  /** The changed rows of the table, straight to the graphics chip. */
  send() {
    if (this.hi < 0) return; const g = this.R.gl, gl = g.getContext(), own = g.properties.get(this.tex).__webglTexture; if (!own) this.tex.needsUpdate = true; else { g.state.activeTexture(gl.TEXTURE0); g.state.bindTexture(gl.TEXTURE_2D, own); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, this.lo, 6, this.hi - this.lo + 1, gl.RGBA, gl.FLOAT, this.T, this.lo * ROW); } this.lo = ROWS; this.hi = -1;
  }
  /** What of it shows, as a list of stretches for one call. */
  fill(m, show, shade) {
    const S = m._multiDrawStarts, C = m._multiDrawCounts; let n = 0, end = -1; for (const p of this.list) { if (!show.call(this.R, p.X, p.Y, p.Z, p.r)) continue; const c = shade ? p.solid : p.c, x = p.x * 4; if (x === end) C[n - 1] += c; else { S[n] = x; C[n++] = c; } end = x + c * 4; }
    if (!n && this.fresh > 0) { S[0] = 0; C[0] = 3; n = 1; } m._multiDrawCount = n; m.visible = n > 0; // the first pictures draw a triangle of no size, so that the shader is warm when it is needed
  }
  cast(c, R) { this.send(); if (this.sh[c]) this.fill(this.sh[c], R.casts, true); }
  see(R) { const T = this.T; for (const p of this.list) if (p.hot) { const o = p.id * ROW, w = p.was; p.hot = drift(T, o + 16, T, o, w, 0); for (let i = 0; i < 12; i++) w[i] = T[o + i]; this.touch(p.id); } this.send(); this.fill(this.view, R.sees, false); if (this.fresh) this.fresh--; }
}

/** One piece of a heap. To its body it looks like a batch of one; where the heap is full, it is one. */
export class Piece {
  constructor(heap, geom) { this.heap = heap; this.geom = geom; this.on = false; this.hot = false; this.was = new Float32Array(12); if (!geom.boundingSphere) geom.computeBoundingSphere(); this.r = geom.boundingSphere.radius; this.X = this.Y = this.Z = 0; this.solid = geom.userData.solid ?? (geom.index || geom.attributes.position).count; }
  slot() { return 0; }
  set(s, m, t0 = 0, t1 = 0, t2 = 0, t3 = 0) {
    const H = this.heap; let first = false; if (!this.on) { if (this.alt || !H.put(this)) { this.lone().set(0, m, t0, t1, t2, t3); return; } first = true; } const e = m.elements, T = H.T, o = this.id * ROW, M = this.geom.boundingSphere.center;
    T[o] = e[0]; T[o + 1] = e[4]; T[o + 2] = e[8]; T[o + 3] = e[12]; T[o + 4] = e[1]; T[o + 5] = e[5]; T[o + 6] = e[9]; T[o + 7] = e[13]; T[o + 8] = e[2]; T[o + 9] = e[6]; T[o + 10] = e[10]; T[o + 11] = e[14]; T[o + 12] = t0; T[o + 13] = t1; T[o + 14] = t2; T[o + 15] = t3;
    this.X = e[0] * M.x + e[4] * M.y + e[8] * M.z + e[12]; this.Y = e[1] * M.x + e[5] * M.y + e[9] * M.z + e[13]; this.Z = e[2] * M.x + e[6] * M.y + e[10] * M.z + e[14]; if (first) { for (let i = 0; i < 12; i++) this.was[i] = T[o + i]; for (let i = 16; i < 24; i++) T[o + i] = 0; } this.hot = true; H.touch(this.id);
  }
  lone() { if (!this.alt) { this.alt = new PropBatch(this.heap.R, this.geom, this.heap.surf, 1); this.alt.slot(); } return this.alt; }
  hide() { if (this.on) this.heap.take(this); this.alt?.hide(0); }
  release() { this.hide(); }
  drop() { this.hide(); this.alt?.drop(); this.alt = null; this.geom.dispose(); }
}
/** What draws a thing without a twin. */
export const single = (R, geom, surf) => (surf.heap ? new Piece(surf.heap, geom) : new PropBatch(R, geom, surf, 1));
