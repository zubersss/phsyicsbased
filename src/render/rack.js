// The village is built from a hundred and fifty kinds of part: walls, sashes, tiles, stools, lanterns. Asked for kind by
// kind, and again for each shadow map, that is two hundred drawing calls and as many tables to send, and it kept a phone's
// processor busier than everything that moves. So the shapes of all kinds made of one stuff lie in one row, once each, and a
// picture asks for all of them with a single call: how many of each, and where in one table their places begin.
import * as THREE from 'three';

const WIDE = 256; // instances to a line of the table
export class Rack {
  /** kinds: how many shapes there may be; room: how many things may show at once, in the picture and in a shadow map. */
  constructor(R, surf, extra, { kinds = 1000, room = [8192, 4096] } = {}) { this.R = R; this.surf = surf; this.extra = extra; this.kinds = kinds; this.room = room; this.shapes = []; this.lots = null; this.open = -1; R.racks.push(this); }
  get sealed() { return !!this.lots; }
  /** A shape for the row. Returns its number; what is drawn of it is then said picture by picture. */
  shape(geom, by) { let i = this.shapes.findIndex(s => s.geom === geom && s.by === by); if (i < 0 && !this.lots && this.shapes.length < this.kinds) i = this.shapes.push({ geom, by, at: 0, n: geom.attributes.position.count }) - 1; return i; }
  /** Lay all shapes in the row and make the four pictures of it. After this no more can be added. */
  seal() {
    if (this.lots) return; let n = 0; for (const s of this.shapes) { s.at = n; n += s.n; } const w = 7 + this.extra.reduce((a, e) => a + e[1], 0), A = new Float32Array(Math.max(3, n) * w);
    this.shapes.forEach((s, id) => { const src = s.geom.attributes, P = src.position.array, N = src.normal.array; let o = s.at * w; for (let i = 0, k = o; i < s.n * 3; i += 3, k += w) { A[k] = P[i]; A[k + 1] = P[i + 1]; A[k + 2] = P[i + 2]; A[k + 3] = N[i]; A[k + 4] = N[i + 1]; A[k + 5] = N[i + 2]; A[k + 6] = id; } o += 7; for (const [name, c] of this.extra) { const e = src[name].array; for (let i = 0, q = o, z = 0; i < s.n; i++, q += w) for (let j = 0; j < c; j++) A[q + j] = e[z++]; o += c; } });
    const g = this.g = new THREE.BufferGeometry(), b = new THREE.InterleavedBuffer(A, w).onUpload(function () { this.array = new Float32Array(0); }); let o = 0; for (const [k, s] of [['position', 3], ['normal', 3], ['aSlot', 1], ...this.extra]) { g.setAttribute(k, new THREE.InterleavedBufferAttribute(b, s, o)); o += s; } g.boundingSphere = new THREE.Sphere(undefined, 1e6); g.setDrawRange(0, 3);
    this.lots = [0, 1, 2, 3].map(k => { // the picture, and the three shadow maps
      const per = k ? 4 : 6, lines = Math.ceil(this.room[k ? 1 : 0] / WIDE), data = new Float32Array((lines + 1) * WIDE * per * 4), tex = new THREE.DataTexture(data, WIDE * per, lines + 1, THREE.RGBAFormat, THREE.FloatType); tex.minFilter = tex.magFilter = THREE.NearestFilter; tex.needsUpdate = true;
      const mat = this.surf.racked({ value: tex }, per, lines), m = k ? this.R.add(g, { shadow: mat.shadow }, { main: false, cascades: [k - 1] }).shadows[0] : this.R.add(g, { main: mat.main }, { shadow: false }).main, max = this.shapes.length;
      Object.assign(m, { isBatchedMesh: true, _multiDrawStarts: new Int32Array(max), _multiDrawCounts: new Int32Array(max), _multiDrawInstances: new Int32Array(max), _multiDrawCount: 0, _matricesTexture: null, _indirectTexture: null, _colorsTexture: null, colorTexture: null }); m.visible = false; return { m, tex, data, per, lines, max: lines * WIDE, base: lines * WIDE * per * 4, n: 0, k: 0, fresh: 3, dirty: true, was: new Int32Array(max).fill(-1), at: new Int32Array(max) };
    });
  }
  /** Begin a picture: 0 is the one that is seen, 1 to 3 are the shadow maps. */
  begin(k) { const L = this.lots?.[k]; if (L) { L.n = L.k = 0; L.m._multiDrawInstances.fill(0); } }
  /** So many of shape id stand here. at: sixteen numbers each; mv: how they moved, eight numbers each, of which the first `hot` count; fresh: is any of it other than last time? */
  put(k, id, at, n, mv = null, hot = 0, fresh = true) {
    const L = this.lots[k], slot = L.k; if (fresh || L.was[slot] !== id || L.at[slot] !== L.n) L.dirty = true; L.was[slot] = id; L.at[slot] = L.n; n = Math.min(n, L.max - L.n); if (n <= 0) return; const { data: D, per } = L, m = L.m, s = this.shapes[id], step = per * 4; let o = L.n * step;
    if (!mv) D.set(n * 16 === at.length ? at : at.subarray(0, n * 16), o); else for (let i = 0, a = 0, b = 0; i < n; i++, o += step) { for (let j = 0; j < 16; j++) D[o + j] = at[a++]; if (b < hot) for (let j = 16; j < 24; j++) D[o + j] = mv[b++]; else for (let j = 16; j < 24; j++) D[o + j] = 0; }
    D[L.base + id * 4] = L.n; m._multiDrawStarts[L.k] = s.at; m._multiDrawCounts[L.k] = s.n; m._multiDrawInstances[L.k++] = n; L.n += n;
  }
  /** All is said: send the table, before the pass that reads it begins. */
  end(k) {
    const L = this.lots?.[k]; if (!L) return; const m = L.m; if (!L.k && L.fresh > 0) { m._multiDrawStarts[0] = 0; m._multiDrawCounts[0] = 3; m._multiDrawInstances[0] = 1; L.data.fill(0, 0, L.per * 4); L.data[L.base] = 0; L.k = L.n = 1; L.dirty = true; } if (L.fresh) L.fresh--; // the first pictures draw something, so that the shader is warm when it is needed
    m._multiDrawCount = L.k; m.visible = L.k > 0; if (!L.k) return;
    const g = this.R.gl, own = g.properties.get(L.tex).__webglTexture; if (!own) { L.tex.needsUpdate = true; return; } if (!L.dirty) return; L.dirty = false; const gl = g.getContext(), w = WIDE * L.per; g.state.activeTexture(gl.TEXTURE0); g.state.bindTexture(gl.TEXTURE_2D, own); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    const lines = Math.ceil(L.n / WIDE); if (lines === 1) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, L.n * L.per, 1, gl.RGBA, gl.FLOAT, L.data, 0); else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, lines, gl.RGBA, gl.FLOAT, L.data, 0); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, L.lines, this.shapes.length, 1, gl.RGBA, gl.FLOAT, L.data, L.base);
  }
}
