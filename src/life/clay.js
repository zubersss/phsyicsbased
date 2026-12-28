// Clay: bodies built from bones, muscle and fat as distance fields that melt into each other, then
// skinned with one smooth surface. Every point of the skin remembers which bones it hangs on, its
// colour, how long the fur is there and which way it lies.
import { linArr, clamp } from '../core/util.js';

const cl = (x, a, b) => x < a ? a : x > b ? b : x, sm = (a, b, x) => { const t = cl((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** Distance from a point to one lump. Leaves the position along the limb in P.h. */
function dist(P, x, y, z) {
  if (P.t === 0) {
    let px = x - P.ax, py = y - P.ay, pz = z - P.az; const h = P.h = cl((px * P.bx + py * P.by + pz * P.bz) * P.il, 0, 1); px -= P.bx * h; py -= P.by * h; pz -= P.bz * h;
    if (P.w !== 1) { const s = (px * P.sx + py * P.sy + pz * P.sz) * (1 / P.w - 1); px += P.sx * s; py += P.sy * s; pz += P.sz * s; }
    return (Math.sqrt(px * px + py * py + pz * pz) - (P.ra + (P.rb - P.ra) * h + P.bow * h * (1 - h) * 4)) * P.q;
  }
  const dx = x - P.ax, dy = y - P.ay, dz = z - P.az, m = P.m, a = (m[0] * dx + m[1] * dy + m[2] * dz) / P.rx, b = (m[3] * dx + m[4] * dy + m[5] * dz) / P.ry, c = (m[6] * dx + m[7] * dy + m[8] * dz) / P.rz; P.h = 0.5;
  const k0 = Math.sqrt(a * a + b * b + c * c), a1 = a / P.rx, b1 = b / P.ry, c1 = c / P.rz, k1 = Math.sqrt(a1 * a1 + b1 * b1 + c1 * c1); return k1 < 1e-9 ? -Math.min(P.rx, P.ry, P.rz) : k0 * (k0 - 1) / k1;
}
const rows = (rx, ry, rz) => { const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz); return [cy * cz + sy * sx * sz, cx * sz, cy * sx * sz - sy * cz, sy * sx * cz - cy * sz, cx * cz, sy * sz + cy * sx * cz, sy * cx, -sx, cy * cx]; };
const I3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

export class Clay {
  /** o: k default melt, col default colour, fur default length in metres. */
  constructor(o = {}) { this.P = []; this.o = { k: 0.03, col: '#888888', fur: 0, mat: 0, ...o }; this.T = null; }
  /** Following points are given in the space of f(x, y, z) -> [x, y, z]; r scales lengths; e gives the rotation [rx, ry, rz]. */
  in(f, e = null) { this.T = f; this.E = e ? rows(...e) : null; return this; }
  add(P, bone, o) {
    const b = Array.isArray(bone) ? bone : [bone, bone], c = o.col ?? this.o.col; P.b0 = b[0]; P.b1 = b[1]; P.w0 = b[2] ?? 0.25; P.w1 = b[3] ?? 0.75; P.k = o.k ?? this.o.k; P.sub = !!o.sub; P.slot = typeof c === 'number' ? c : 0; P.c = P.slot ? [0, 0, 0] : linArr(c); P.c2 = o.col2 ? linArr(o.col2) : null; P.fur = o.fur ?? this.o.fur; P.mat = o.mat ?? this.o.mat; const f = o.flow || (P.t === 0 ? [P.bx, P.by, P.bz] : [0, -0.35, -1]), l = Math.hypot(...f) || 1; P.f = f.map(q => q / l); P.quiet = o.quiet || 0; this.P.push(P); return this;
  }
  /** A tapered capsule. w flattens it along the side axis; bow swells its middle. */
  limb(a, b, ra, rb, bone, o = {}) {
    if (this.T) { a = this.T(...a); b = this.T(...b); } const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2 || 1e-9; let s = o.side || [1, 0, 0]; const g = (s[0] * d[0] + s[1] * d[1] + s[2] * d[2]) / l2; s = [s[0] - d[0] * g, s[1] - d[1] * g, s[2] - d[2] * g]; const sl = Math.hypot(...s) || 1, w = o.w ?? 1;
    return this.add({ t: 0, ax: a[0], ay: a[1], az: a[2], bx: d[0], by: d[1], bz: d[2], il: 1 / l2, ra, rb, bow: o.bow || 0, sx: s[0] / sl, sy: s[1] / sl, sz: s[2] / sl, w, q: Math.min(1, w), h: 0 }, bone, o);
  }
  chain(pts, bones, o = {}) { for (let i = 0; i + 1 < pts.length; i++) { const p = pts[i], q = pts[i + 1], b = Array.isArray(bones) ? bones[i] : bones; this.limb(p, q, p[3], q[3], b, { ...o, col: p[4] ?? o.col }); } return this; }
  /** An ellipsoid with half-axes r, turned by rot. */
  blob(c, r, bone, o = {}) { if (this.T) c = this.T(...c); let m = o.rot ? rows(...o.rot) : I3; if (this.T && this.E) { const e = this.E, q = m; m = [0, 1, 2].flatMap(i => [0, 1, 2].map(j => q[i * 3] * e[j] + q[i * 3 + 1] * e[3 + j] + q[i * 3 + 2] * e[6 + j])); } return this.add({ t: 1, ax: c[0], ay: c[1], az: c[2], rx: r[0], ry: r[1], rz: r[2], m, h: 0 }, bone, o); }
  pair(fn) { fn(1); fn(-1); return this; }
  d(list, x, y, z) { let d = 1e3; for (let i = 0; i < list.length; i++) { const P = list[i], e = dist(P, x, y, z), k = P.k; if (P.sub) { const g = -e, h = Math.max(k - Math.abs(d - g), 0) / k; d = Math.max(d, g) + h * h * k * 0.25; } else { const h = Math.max(k - Math.abs(d - e), 0) / k; d = Math.min(d, e) - h * h * k * 0.25; } } return d; }
  /** Skin the clay into a Sculpt with cells of size s. paint(p, n, v) may change v.c, v.fur, v.f. */
  mesh(S, s, o = {}) {
    const all = this.P; let x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9; for (const P of all) { if (P.sub) continue; const g = P.t ? Math.max(P.rx, P.ry, P.rz) : Math.max(P.ra, P.rb) * Math.max(1, P.w) + P.bow; const q = P.t ? [[P.ax, P.ay, P.az]] : [[P.ax, P.ay, P.az], [P.ax + P.bx, P.ay + P.by, P.az + P.bz]]; for (const [x, y, z] of q) { x0 = Math.min(x0, x - g); y0 = Math.min(y0, y - g); z0 = Math.min(z0, z - g); x1 = Math.max(x1, x + g); y1 = Math.max(y1, y + g); z1 = Math.max(z1, z + g); } }
    const B = 6, pad = s * 1.7, nb = (a, b) => Math.ceil((b - a + pad * 2) / s / B); x0 -= pad; y0 -= pad; z0 -= pad; const bx = nb(x0 + pad, x1), by = nb(y0 + pad, y1), bz = nb(z0 + pad, z1), nx = bx * B + 1, ny = by * B + 1, nz = bz * B + 1, F = new Float32Array(nx * ny * nz).fill(1), near = new Map(), hd = s * B * 0.5, R = hd * 1.7321;
    const at = (i, j, k) => (k * ny + j) * nx + i, G = 3, hg = hd * G, Rg = R * G; for (let cg = 0; cg < bz; cg += G) for (let bg = 0; bg < by; bg += G) for (let ag = 0; ag < bx; ag += G) { // first in blocks of blocks: most of the box is air
    const some = []; { const X = x0 + ag * B * s + hg, Y = y0 + bg * B * s + hg, Z = z0 + cg * B * s + hg; for (const P of all) if (dist(P, X, Y, Z) < Rg * (P.t ? 2.6 : 1.05) + P.k + R) some.push(P); } if (!some.length) continue;
    for (let c = cg; c < Math.min(bz, cg + G); c++) for (let b = bg; b < Math.min(by, bg + G); b++) for (let a = ag; a < Math.min(bx, ag + G); a++) {
      const X = x0 + (a * B) * s + hd, Y = y0 + (b * B) * s + hd, Z = z0 + (c * B) * s + hd, L = []; let lo = 1e3; for (const P of some) { const e = dist(P, X, Y, Z); if (P.t === 1 ? e < R * 2.2 + P.k : e < R + P.k) L.push(P); if (!P.sub) lo = Math.min(lo, e); } if (lo > R * 1.9 + 0.02 || !L.some(P => !P.sub)) continue; { const top = lo + R * 2.1; let n = 0; for (const P of L) if (P.sub || P.t === 1 || dist(P, X, Y, Z) < top + P.k) L[n++] = P; L.length = n; } const D = this.d(L, X, Y, Z); if (D < -R * 1.6) { for (let k = 0; k <= B; k++) for (let j = 0; j <= B; j++) for (let i = 0; i <= B; i++) { const q = at(a * B + i, b * B + j, c * B + k); if (F[q] === 1) F[q] = -1; } continue; } if (D > R * 2.2 + 0.02) continue; near.set((c * by + b) * bx + a, L);
      for (let k = 0; k <= B; k++) for (let j = 0; j <= B; j++) for (let i = 0; i <= B; i++) { const q = at(a * B + i, b * B + j, c * B + k); if (F[q] === 1 || F[q] === -1) F[q] = this.d(L, x0 + (a * B + i) * s, y0 + (b * B + j) * s, z0 + (c * B + k) * s) || 1e-9; }
    } }
    const id = new Int32Array(nx * ny * nz).fill(-1), cells = [], v = { c: [0, 0, 0], f: [0, 0, 0], fur: 0, ao: 1 }, WB = new Int32Array(24), WW = new Float64Array(24), E = [0, 1, 2, 3, 4, 5, 6, 7, 0, 2, 1, 3, 4, 6, 5, 7, 0, 4, 1, 5, 2, 6, 3, 7], O = [0, 1, nx, nx + 1, nx * ny, nx * ny + 1, nx * ny + nx, nx * ny + nx + 1], g = new Float64Array(8), h = s * 0.35, bone = [0, 0, 0], close = [];
    for (const [key, L] of near) {
      const a = key % bx, b = Math.floor(key / bx) % by, c = Math.floor(key / bx / by); for (let k = c * B; k < c * B + B; k++) for (let j = b * B; j < b * B + B; j++) for (let i = a * B; i < a * B + B; i++) {
        const at0 = at(i, j, k); let mask = 0; for (let q = 0; q < 8; q++) if (F[at0 + O[q]] < 0) mask++; if (!mask || mask === 8) continue; for (let q = 0; q < 8; q++) g[q] = F[at0 + O[q]];
        let x = 0, y = 0, z = 0, n = 0; for (let q = 0; q < 24; q += 2) { const u = E[q], w = E[q + 1]; if (g[u] < 0 === g[w] < 0) continue; const t = g[u] / (g[u] - g[w]); x += (u & 1) + ((w & 1) - (u & 1)) * t; y += (u >> 1 & 1) + ((w >> 1 & 1) - (u >> 1 & 1)) * t; z += (u >> 2) + ((w >> 2) - (u >> 2)) * t; n++; } x = x0 + (i + x / n) * s; y = y0 + (j + y / n) * s; z = z0 + (k + z / n) * s;
        // first onto the surface along the slope the corners show, then the true slope there, felt only from what lies close
        let gx = g[1] + g[3] + g[5] + g[7] - g[0] - g[2] - g[4] - g[6], gy = g[2] + g[3] + g[6] + g[7] - g[0] - g[1] - g[4] - g[5], gz = g[4] + g[5] + g[6] + g[7] - g[0] - g[1] - g[2] - g[3], gl = Math.hypot(gx, gy, gz) || 1; { const d = cl(this.d(L, x, y, z), -s * 0.6, s * 0.6) / gl; x -= gx * d; y -= gy * d; z -= gz * d; }
        let dm = 1e3; for (const P of L) { P.e = dist(P, x, y, z); P.hh = P.h; if (!P.sub && P.e < dm) dm = P.e; } close.length = 0; for (const P of L) if (P.sub ? -P.e > dm - P.k - s * 2 : P.e < dm + P.k + s * (P.t ? 3 : 1.5)) close.push(P);
        { const d1 = this.d(close, x + h, y - h, z - h), d2 = this.d(close, x - h, y - h, z + h), d3 = this.d(close, x - h, y + h, z - h), d4 = this.d(close, x + h, y + h, z + h); gx = d1 - d2 - d3 + d4; gy = -d1 - d2 + d3 + d4; gz = -d1 + d2 - d3 + d4; gl = Math.hypot(gx, gy, gz) || 1; gx /= gl; gy /= gl; gz /= gl; }
        // who owns this bit of skin
        let nW = 0; const own = (b, w) => { for (let q = 0; q < nW; q++) if (WB[q] === b) { WW[q] += w; return; } if (nW < 24) { WB[nW] = b; WW[nW++] = w; } }; let tw = 0, best = 0, slot = 0, mat = 0; v.c[0] = v.c[1] = v.c[2] = v.f[0] = v.f[1] = v.f[2] = v.fur = 0; for (const P of L) { if (P.sub) continue; const w = Math.exp(-(P.e - dm) / (P.k * 0.34 + s * 0.3)); if (w < 0.004) continue; const t = P.b0 === P.b1 ? 0 : sm(P.w0, P.w1, P.hh); if (!P.quiet) { if (t < 1) own(P.b0, w * (1 - t)); if (t > 0) own(P.b1, w * t); } const cw = Math.pow(w, 1.6), q = P.c2 ? P.hh : 0; tw += cw; for (let u = 0; u < 3; u++) { v.c[u] += (P.c2 ? P.c[u] + (P.c2[u] - P.c[u]) * q : P.c[u]) * cw; v.f[u] += P.f[u] * cw; } v.fur += P.fur * cw; if (w > best) { best = w; slot = P.slot; mat = P.mat; } }
        for (let u = 0; u < 3; u++) v.c[u] /= tw; v.fur /= tw; let b0 = 0, w0 = -1, b1 = 0, w1 = -1; for (let q = 0; q < nW; q++) { const e = WB[q], w = WW[q]; if (w > w0) { b1 = b0; w1 = w0; b0 = e; w0 = w; } else if (w > w1) { b1 = e; w1 = w; } } bone[0] = b0; bone[1] = w1 > 0 ? b1 : b0; bone[2] = w1 > 0 ? w1 / (w0 + w1) : 0;
        const r1 = 0.03 * (o.ao || 1), r2 = r1 * 3, oc = (r1 - this.d(L, x + gx * r1, y + gy * r1, z + gz * r1)) / r1 * 0.55 + (r2 - this.d(L, x + gx * r2, y + gy * r2, z + gz * r2)) / r2 * 0.65; v.ao = 1 - cl(oc, 0, 1) * 0.72; v.slot = slot; v.mat = mat; o.paint?.([x, y, z], [gx, gy, gz], v); const fd = v.f[0] * gx + v.f[1] * gy + v.f[2] * gz; let fx = v.f[0] - gx * fd, fy = v.f[1] - gy * fd, fz = v.f[2] - gz * fd; const fl = Math.hypot(fx, fy, fz) || 1;
        id[at0] = S.p.length / 3; cells.push(i, j, k); S.p.push(x, y, z); S.n.push(gx, gy, gz); S.c.push(v.c[0] * v.ao, v.c[1] * v.ao, v.c[2] * v.ao); S.b.push(bone[0], bone[1], bone[2], v.slot); S.v.push(S.va, v.mat); S.f.push(fx / fl, fy / fl, fz / fl, v.fur);
      }
    }
    const quad = (a, b, c, d, f) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (f) S.i.push(a, b, c, a, c, d); else S.i.push(a, c, b, a, d, c); };
    for (let q = 0; q < cells.length; q += 3) { const i = cells[q], j = cells[q + 1], k = cells[q + 2], f = F[at(i, j, k)] < 0; if (j && k && f !== F[at(i + 1, j, k)] < 0) quad(id[at(i, j - 1, k - 1)], id[at(i, j, k - 1)], id[at(i, j, k)], id[at(i, j - 1, k)], f); if (i && k && f !== F[at(i, j + 1, k)] < 0) quad(id[at(i - 1, j, k - 1)], id[at(i - 1, j, k)], id[at(i, j, k)], id[at(i, j, k - 1)], f); if (i && j && f !== F[at(i, j, k + 1)] < 0) quad(id[at(i - 1, j - 1, k)], id[at(i, j - 1, k)], id[at(i, j, k)], id[at(i - 1, j, k)], f); }
    return S;
  }
}
/** Blend the colour in v towards a hex colour. */
const cache = new Map(); export const rgb = h => { let c = cache.get(h); if (!c) cache.set(h, c = linArr(h)); return c; };
export const tint = (v, hex, t) => { t = clamp(t); if (t <= 0) return; const c = rgb(hex); for (let i = 0; i < 3; i++) v.c[i] += (c[i] - v.c[i]) * t; };
export { sm };
const hs = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
export function noise(x, y, z) { const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), f = t => t * t * (3 - 2 * t), u = f(x - i), v = f(y - j), w = f(z - k), L = (a, b, t) => a + (b - a) * t; return L(L(L(hs(i, j, k), hs(i + 1, j, k), u), L(hs(i, j + 1, k), hs(i + 1, j + 1, k), u), v), L(L(hs(i, j, k + 1), hs(i + 1, j, k + 1), u), L(hs(i, j + 1, k + 1), hs(i + 1, j + 1, k + 1), u), v), w); }
