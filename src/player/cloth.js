// Position-based cloth. The robe is not animated: it hangs, swings, catches the wind and floats when
// gravity is switched off, because it obeys the same fields as everything else.
import * as THREE from 'three';
import { V3, clamp } from '../core/util.js';

const w = V3(), a = V3(), p = V3();
export class Cloth {
  /** rest(c, r) gives the rest position of column c, row r in the wearer's frame (row 0 is pinned). */
  constructor(cols, rows, rest, o = {}) {
    Object.assign(this, { cols, rows, drag: 0.9, up: 2, stiff: 0.9, thick: 0.02 }, o); const n = cols * rows; this.x = new Float32Array(n * 3); this.v = new Float32Array(n * 3); this.rest = new Float32Array(n * 3); this.len = new Float32Array(n); this.k = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const q = rest(c, r), i = (r * cols + c) * 3; this.rest.set(q, i); } this.x.set(this.rest); this.v.set(this.rest);
    const d = (i, j) => Math.hypot(this.rest[i * 3] - this.rest[j * 3], this.rest[i * 3 + 1] - this.rest[j * 3 + 1], this.rest[i * 3 + 2] - this.rest[j * 3 + 2]), add = (i, j, s) => this.k.push([i, j, d(i, j), s]);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const i = r * cols + c; if (r) { add(i - cols, i, 1); this.len[i] = this.len[i - cols] + d(i - cols, i); } if (c + 1 < cols && r) add(i, i + 1, 0.9); if (r && c + 1 < cols) { add(i - cols, i + 1, 0.35); add(i - cols + 1, i, 0.35); } if (r > 1) add(i - 2 * cols, i, 0.12); if (c + 2 < cols && r) add(i, i + 2, o.bend ?? 0.10); }
    this.K = new Float32Array(this.k.flat()); // render mesh: Catmull-Rom upsampled
    const U = this.up, C = (cols - 1) * U + 1, R = (rows - 1) * U + 1; this.C = C; this.R = R; const g = this.g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(C * R * 3), 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(C * R * 3), 3).setUsage(THREE.DynamicDrawUsage)); const uv = [], idx = []; for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) { uv.push(c / (C - 1), r / (R - 1)); if (r + 1 < R && c + 1 < C) { const i = r * C + c; idx.push(i, i + C, i + 1, i + 1, i + C, i + C + 1); } } g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); this.tmp = new Float32Array(C * rows * 3); this.fold = 0;
  }
  reset(m) { for (let i = 0; i < this.x.length; i += 3) { p.fromArray(this.rest, i).applyMatrix4(m); p.toArray(this.x, i); p.toArray(this.v, i); } }
  shift(d) { for (let i = 0; i < this.x.length; i += 3) { this.x[i] += d.x; this.x[i + 1] += d.y; this.x[i + 2] += d.z; this.v[i] += d.x; this.v[i + 1] += d.y; this.v[i + 2] += d.z; } }
  /** caps: [ax,ay,az,bx,by,bz,ra,rb] tapered capsules in world space. */
  step(h, m, env, caps, carry, floorY, air = null) {
    const { x, v, cols, rows, rest, len, K } = this, n = cols * rows, mid = p.fromArray(x, ((rows >> 1) * cols + (cols >> 1)) * 3); const g = env.fields.accelAt(mid, a), gx = a.x, gy = a.y - 9.81 * g, gz = a.z; env.fields.windAt(mid, w); if (air) w.add(air); const hh = h * h, dr = this.drag;
    for (let i = 0; i < cols; i++) { p.fromArray(rest, i * 3).applyMatrix4(m); p.toArray(x, i * 3); p.toArray(v, i * 3); }
    for (let i = cols; i < n; i++) {
      const j = i * 3; let vx = (x[j] - v[j]) / h, vy = (x[j + 1] - v[j + 1]) / h, vz = (x[j + 2] - v[j + 2]) / h; v[j] = x[j]; v[j + 1] = x[j + 1]; v[j + 2] = x[j + 2];
      // flutter: air pushes on each patch a little differently
      const t = env.time * 5 + i * 0.7, fl = 1 + 0.55 * Math.sin(t + x[j] * 5) * Math.sin(t * 0.63 + x[j + 1] * 7), k = dr * h * fl, sp = Math.min(1, k); vx += (w.x * 0.9 - vx) * sp; vy += (w.y - vy) * sp; vz += (w.z * 0.9 - vz) * sp; const l = Math.hypot(vx, vy, vz); if (l > 22) { const q = 22 / l; vx *= q; vy *= q; vz *= q; }
      x[j] += vx * h + gx * hh + carry.x; x[j + 1] += vy * h + gy * hh + carry.y; x[j + 2] += vz * h + gz * hh + carry.z; v[j] += carry.x; v[j + 1] += carry.y; v[j + 2] += carry.z;
    }
    for (let it = 0; it < 5; it++) {
      for (let q = 0; q < K.length; q += 4) { const i = K[q] * 3, j = K[q + 1] * 3, L = K[q + 2]; const dx = x[j] - x[i], dy = x[j + 1] - x[i + 1], dz = x[j + 2] - x[i + 2], d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6, s = (d - L) / d * K[q + 3] * (K[q] < cols ? 1 : 0.5); if (K[q] >= cols) { x[i] += dx * s; x[i + 1] += dy * s; x[i + 2] += dz * s; } if (K[q + 1] >= cols) { x[j] -= dx * s; x[j + 1] -= dy * s; x[j + 2] -= dz * s; } }
      for (let i = cols; i < n; i++) {
        const j = i * 3, b = (i % cols) * 3; let dx = x[j] - x[b], dy = x[j + 1] - x[b + 1], dz = x[j + 2] - x[b + 2]; const d = Math.sqrt(dx * dx + dy * dy + dz * dz), mx = len[i] * 1.03; if (d > mx) { const s = mx / d; x[j] = x[b] + dx * s; x[j + 1] = x[b + 1] + dy * s; x[j + 2] = x[b + 2] + dz * s; }
        for (const c of caps) { const ex = c[3] - c[0], ey = c[4] - c[1], ez = c[5] - c[2], t = clamp(((x[j] - c[0]) * ex + (x[j + 1] - c[1]) * ey + (x[j + 2] - c[2]) * ez) / (ex * ex + ey * ey + ez * ez + 1e-9)); dx = x[j] - c[0] - ex * t; dy = x[j + 1] - c[1] - ey * t; dz = x[j + 2] - c[2] - ez * t; const r = c[6] + (c[7] - c[6]) * t + this.thick, q = dx * dx + dy * dy + dz * dz; if (q < r * r) { const s = r / Math.sqrt(q + 1e-9) - 1; x[j] += dx * s; x[j + 1] += dy * s; x[j + 2] += dz * s; v[j] += (x[j] - v[j]) * 0.2; v[j + 1] += (x[j + 1] - v[j + 1]) * 0.05; v[j + 2] += (x[j + 2] - v[j + 2]) * 0.2; } }
        if (x[j + 1] < floorY + 0.015) { x[j + 1] = floorY + 0.015; v[j] += (x[j] - v[j]) * 0.5; v[j + 2] += (x[j + 2] - v[j + 2]) * 0.5; }
      }
    }
    for (let i = 0; i < x.length; i++) if (!(Math.abs(x[i]) < 1e5)) { this.reset(m); break; }
  }
  mesh() {
    const { x, cols, rows, up: U, C, R, tmp } = this, P = this.g.attributes.position.array, Nn = this.g.attributes.normal.array, cr = (p0, p1, p2, p3, t) => 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t * t * t);
    for (let r = 0; r < rows; r++) for (let c = 0; c < C; c++) { const k = Math.min(cols - 2, (c / U) | 0), t = c / U - k, a0 = Math.max(0, k - 1), a3 = Math.min(cols - 1, k + 2), b = r * cols; for (let d = 0; d < 3; d++) tmp[(r * C + c) * 3 + d] = t ? cr(x[(b + a0) * 3 + d], x[(b + k) * 3 + d], x[(b + k + 1) * 3 + d], x[(b + a3) * 3 + d], t) : x[(b + k) * 3 + d]; }
    for (let r = 0; r < R; r++) { const k = Math.min(rows - 2, (r / U) | 0), t = r / U - k, a0 = Math.max(0, k - 1) * C, a1 = k * C, a2 = (k + 1) * C, a3 = Math.min(rows - 1, k + 2) * C; for (let c = 0; c < C; c++) for (let d = 0; d < 3; d++) P[(r * C + c) * 3 + d] = t ? cr(tmp[(a0 + c) * 3 + d], tmp[(a1 + c) * 3 + d], tmp[(a2 + c) * 3 + d], tmp[(a3 + c) * 3 + d], t) : tmp[(a1 + c) * 3 + d]; }
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) { const l = (r * C + Math.max(0, c - 1)) * 3, q = (r * C + Math.min(C - 1, c + 1)) * 3, u = (Math.max(0, r - 1) * C + c) * 3, d = (Math.min(R - 1, r + 1) * C + c) * 3, ax = P[q] - P[l], ay = P[q + 1] - P[l + 1], az = P[q + 2] - P[l + 2], bx = P[d] - P[u], by = P[d + 1] - P[u + 1], bz = P[d + 2] - P[u + 2]; let nx = by * az - bz * ay, ny = bz * ax - bx * az, nz = bx * ay - by * ax; const s = 1 / (Math.hypot(nx, ny, nz) || 1), i = (r * C + c) * 3; Nn[i] = nx * s; Nn[i + 1] = ny * s; Nn[i + 2] = nz * s; }
    this.g.attributes.position.needsUpdate = true; this.g.attributes.normal.needsUpdate = true;
  }
}
