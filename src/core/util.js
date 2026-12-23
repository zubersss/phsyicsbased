import * as THREE from 'three';

export const TAU = Math.PI * 2;
export const clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x;
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
/** Frame-rate independent exponential approach. */
export const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
export const wrapAngle = a => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };
export const dampAngle = (a, b, k, dt) => a + wrapAngle(b - a) * (1 - Math.exp(-k * dt));
export const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** mulberry32: tiny seedable generator, so the world is the same for everyone. */
export function rng(seed) {
  let s = seed >>> 0;
  const f = () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  f.range = (a, b) => a + (b - a) * f();
  f.int = (a, b) => Math.floor(f.range(a, b + 1));
  f.pick = arr => arr[Math.floor(f() * arr.length)];
  f.sign = () => f() < 0.5 ? -1 : 1;
  return f;
}
export const rand = rng((Math.random() * 1e9) | 0);

// ---- gradient noise -------------------------------------------------------
const PERM = new Uint8Array(512);
{
  const r = rng(90210), p = [...Array(256).keys()];
  for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) PERM[i] = p[i & 255];
}
const G2 = new Float32Array(16);
for (let i = 0; i < 8; i++) { G2[i * 2] = Math.cos(i * TAU / 8); G2[i * 2 + 1] = Math.sin(i * TAU / 8); }
const fade = t => t * t * t * (t * (t * 6 - 15) + 10);

export function noise2(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = fade(xf), v = fade(yf), X = xi & 255, Y = yi & 255;
  const g = (h, a, b) => { h = (h & 7) * 2; return G2[h] * a + G2[h + 1] * b; };
  const A = PERM[X] + Y, B = PERM[X + 1] + Y;
  return 1.5 * lerp(
    lerp(g(PERM[A], xf, yf), g(PERM[B], xf - 1, yf), u),
    lerp(g(PERM[A + 1], xf, yf - 1), g(PERM[B + 1], xf - 1, yf - 1), u), v);
}
export function fbm(x, y, oct = 4, gain = 0.5) {
  let a = 1, s = 0, n = 0;
  for (let i = 0; i < oct; i++) { s += a * noise2(x, y); n += a; a *= gain; x = x * 2.03 + 17.1; y = y * 2.03 - 9.7; }
  return s / n;
}
export function ridge(x, y, oct = 4) {
  let a = 1, s = 0, n = 0;
  for (let i = 0; i < oct; i++) { const v = 1 - Math.abs(noise2(x, y)) * 1.25; s += a * v * v; n += a; a *= 0.5; x = x * 2.07 + 31.7; y = y * 2.07 + 11.3; }
  return s / n;
}

// ---- colour ---------------------------------------------------------------
const toLin = c => c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
/** '#rrggbb' to a linear-light Vector3. All shading happens in linear light. */
export function lin(hex, mul = 1) {
  const n = parseInt(hex.slice(1), 16);
  return new THREE.Vector3(toLin((n >> 16) / 255) * mul, toLin(((n >> 8) & 255) / 255) * mul, toLin((n & 255) / 255) * mul);
}
export const linArr = hex => { const v = lin(hex); return [v.x, v.y, v.z]; };

/** Catmull-Rom through N-dimensional control points, resampled at roughly `step` metres. */
export function spline(pts, step = 2) {
  const out = [], dim = pts[0].length;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    const n = Math.max(1, Math.round(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step));
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t, q = [];
      for (let d = 0; d < dim; d++) q.push(0.5 * (2 * p1[d] + (p2[d] - p0[d]) * t + (2 * p0[d] - 5 * p1[d] + 4 * p2[d] - p3[d]) * t2 + (3 * p1[d] - p0[d] - 3 * p2[d] + p3[d]) * t3));
      out.push(q);
    }
  }
  out.push(pts[pts.length - 1].slice());
  return out;
}

/** Binary heap keyed by number: used by the path finder. */
export class Heap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) {
    const { k, v } = this; let i = k.length; k.push(key); v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = val;
  }
  pop() {
    const { k, v } = this, top = v[0], key = k.pop(), val = v.pop(), n = k.length;
    if (n) {
      let i = 0;
      for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && k[c + 1] < k[c]) c++; if (k[c] >= key) break; k[i] = k[c]; v[i] = v[c]; i = c; }
      k[i] = key; v[i] = val;
    }
    return top;
  }
}

export const nextTask = () => new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = () => r(); c.port2.postMessage(0); });
