// Shaping the animals out of clay takes seconds, so it is done beforehand (node tools/bake/beasts.mjs) and what comes
// out of the kiln is packed into one
// picture, like the land. Where that file is missing or can't be read, they are shaped on the spot.
import * as THREE from 'three';
import { Clay } from './clay.js';
import { Sculpt } from './rig.js';
import { unpack } from '../core/png.js';

const ox = (a, i, o, q) => { let x = q[i * 2] / 127, y = q[i * 2 + 1] / 127; const z = 1 - Math.abs(x) - Math.abs(y), t = Math.max(-z, 0); x += x >= 0 ? -t : t; y += y >= 0 ? -t : t; const l = 1 / Math.hypot(x, y, z); a[o] = x * l; a[o + 1] = y * l; a[o + 2] = z * l; };
// Half as many bits are plenty for everything but the places of the points. Each is looked up, not worked out: there are half a million.
const H = THREE.DataUtils.toHalfFloat, table = (n, f) => Uint16Array.from({ length: n }, (_, i) => H(f(i))), INT = table(256, i => i), PART = table(256, i => i / 255), UNIT = table(2049, i => i / 1024 - 1), _n = new Float32Array(3), drop = function () { this.array = null; }; // once the graphics chip has it, nobody here needs it
/** What `lay` in tools/bake/beasts.mjs wrote, read back. */
function lift(buf, at, h) {
  const n = h.n, take = (T, c) => { const b = T.BYTES_PER_ELEMENT; at = Math.ceil(at / b) * b; const a = new T(buf, at, c); at += c * b; return a; }, P = take(Uint16Array, n * 3), I = h.m ? take(Uint16Array, h.m) : null, N = take(Int8Array, n * 2), C = take(Uint8Array, n * 3), B = take(Uint8Array, n * 4), V = take(Uint8Array, n * 2), F = take(Int8Array, n * 2), W = take(Uint8Array, n);
  const p = new Float32Array(n * 3), nn = new Uint16Array(n * 4), c = new Uint16Array(n * 4), b = new Uint16Array(n * 4), v = new Uint16Array(n * 2), f = new Uint16Array(n * 4), hue = table(256, i => (i / 255) ** 2 * h.top), fur = table(256, i => i / 255 * h.fur), way = (a, i, o, q) => { ox(_n, i, 0, q); for (let j = 0; j < 3; j++) a[o + j] = UNIT[Math.round(_n[j] * 1024) + 1024]; }, ix = new Uint16Array(h.m), k = [0, 0, 0];
  for (let j = 0; j < 3; j++) for (let i = 0; i < n; i++) { k[j] = k[j] + P[j * n + i] & 65535; p[i * 3 + j] = h.lo[j] + k[j] / 65535 * h.by[j]; }
  for (let i = 0; i < n; i++) { way(nn, i, i * 4, N); for (let j = 0; j < 3; j++) c[i * 4 + j] = hue[C[j * n + i]]; b[i * 4] = INT[B[i]]; b[i * 4 + 1] = INT[B[n + i]]; b[i * 4 + 2] = PART[B[2 * n + i]]; b[i * 4 + 3] = INT[B[3 * n + i]]; v[i * 2] = INT[V[i]]; v[i * 2 + 1] = INT[V[n + i]]; if (F[i * 2] !== -128) way(f, i, i * 4, F); f[i * 4 + 3] = fur[W[i]]; }
  let q = 0; for (let i = 0; i < h.m; i++) { const d = I[i]; q = q + (d >> 1 ^ -(d & 1)) & 65535; ix[i] = q; }
  const g = new THREE.BufferGeometry(), A = (k, a, s) => g.setAttribute(k, (a instanceof Uint16Array ? new THREE.Float16BufferAttribute(a, s) : new THREE.BufferAttribute(a, s)).onUpload(drop)); A('position', p, 3); A('normal', nn, 4); A('aCol', c, 4); A('aB', b, 4); A('aV', v, 2); A('aF', f, 4); g.setIndex(new THREE.BufferAttribute(ix, 1).onUpload(drop)); return [g, at];
}
export class Fired {
  static async load(url = 'assets/beasts.png') {
    try {
      const r = await fetch(new URL(url, document.baseURI)); if (!r.ok) return null; const buf = (await unpack(await r.arrayBuffer())).data.buffer;
      const n = new Uint32Array(buf, 0, 1)[0], o = new Fired(); o.buf = buf; o.at = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))); o.from = Math.ceil((4 + n) / 4) * 4; return o;
    } catch { return null; }
  }
  /** Build one kind with everything but the slow part. */
  make(kind, fn) {
    const L = this.at[kind]; if (!L) return fn(); const mesh = Clay.prototype.mesh, geom = Sculpt.prototype.geom; let i = 0; Clay.prototype.mesh = function (S) { return S; }; Sculpt.prototype.geom = () => lift(this.buf, this.from + L[i].at, L[i++])[0];
    try { return fn(); } finally { Clay.prototype.mesh = mesh; Sculpt.prototype.geom = geom; }
  }
}
