// Shaping the animals out of clay takes seconds, so it is done beforehand (node tools/bake/beasts.mjs) and what comes
// out of the kiln is packed into one file. Where that file is missing or can't be read, they are shaped on the spot.
import * as THREE from 'three';
import { Clay } from './clay.js';
import { Sculpt } from './rig.js';

const ox = (a, i, o, q) => { let x = q[i * 2] / 127, y = q[i * 2 + 1] / 127; const z = 1 - Math.abs(x) - Math.abs(y), t = Math.max(-z, 0); x += x >= 0 ? -t : t; y += y >= 0 ? -t : t; const l = 1 / Math.hypot(x, y, z); a[o] = x * l; a[o + 1] = y * l; a[o + 2] = z * l; };
/** What `lay` in tools/bake/beasts.mjs wrote, read back. */
function lift(buf, at, h) {
  const n = h.n, take = (T, c) => { const b = T.BYTES_PER_ELEMENT; at = Math.ceil(at / b) * b; const a = new T(buf, at, c); at += c * b; return a; }, P = take(Uint16Array, n * 3), I = h.m ? take(Uint16Array, h.m) : null, N = take(Int8Array, n * 2), C = take(Uint8Array, n * 3), B = take(Uint8Array, n * 4), V = take(Uint8Array, n * 2), F = take(Int8Array, n * 2), W = take(Uint8Array, n);
  const p = new Float32Array(n * 3), nn = new Float32Array(n * 3), c = new Float32Array(n * 3), b = new Float32Array(n * 4), v = new Float32Array(n * 2), f = new Float32Array(n * 4), ix = new Uint16Array(h.m), k = [0, 0, 0];
  for (let j = 0; j < 3; j++) for (let i = 0; i < n; i++) { k[j] = k[j] + P[j * n + i] & 65535; p[i * 3 + j] = h.lo[j] + k[j] / 65535 * h.by[j]; }
  for (let i = 0; i < n; i++) { ox(nn, i, i * 3, N); for (let j = 0; j < 3; j++) { const q = C[j * n + i] / 255; c[i * 3 + j] = q * q * h.top; } b[i * 4] = B[i]; b[i * 4 + 1] = B[n + i]; b[i * 4 + 2] = B[2 * n + i] / 255; b[i * 4 + 3] = B[3 * n + i]; v[i * 2] = V[i]; v[i * 2 + 1] = V[n + i]; if (F[i * 2] !== -128) ox(f, i, i * 4, F); f[i * 4 + 3] = W[i] / 255 * h.fur; }
  let q = 0; for (let i = 0; i < h.m; i++) { const d = I[i]; q = q + (d >> 1 ^ -(d & 1)) & 65535; ix[i] = q; }
  const g = new THREE.BufferGeometry(), A = (k, a, s) => g.setAttribute(k, new THREE.BufferAttribute(a, s)); A('position', p, 3); A('normal', nn, 3); A('aCol', c, 3); A('aB', b, 4); A('aV', v, 2); A('aF', f, 4); g.setIndex(new THREE.BufferAttribute(ix, 1)); return [g, at];
}
export class Fired {
  static async load(url = 'assets/beasts.bin') {
    try {
      const r = await fetch(new URL(url, document.baseURI)); if (!r.ok) return null; let buf = await r.arrayBuffer(); const u = new Uint8Array(buf); if (u[0] === 31 && u[1] === 139) buf = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
      const n = new Uint32Array(buf, 0, 1)[0], o = new Fired(); o.buf = buf; o.at = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))); o.from = Math.ceil((4 + n) / 4) * 4; return o;
    } catch { return null; }
  }
  /** Build one kind with everything but the slow part. */
  make(kind, fn) {
    const L = this.at[kind]; if (!L) return fn(); const mesh = Clay.prototype.mesh, geom = Sculpt.prototype.geom; let i = 0; Clay.prototype.mesh = function (S) { return S; }; Sculpt.prototype.geom = () => lift(this.buf, this.from + L[i].at, L[i++])[0];
    try { return fn(); } finally { Clay.prototype.mesh = mesh; Sculpt.prototype.geom = geom; }
  }
}
