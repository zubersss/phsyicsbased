// Position-based cloth. The robe is not animated: it hangs, swings, catches the wind and floats when
// gravity is switched off, because it obeys the same fields as everything else.
import * as THREE from 'three';
import { V3, clamp } from '../core/util.js';

const w = V3(), a = V3(), p = V3();
// Solve in link order. Each link uses the rounded positions left by the previous one.
function solve(x, links) {
  for (let q = 0; q < links.length; q += 5) {
    const i = links[q] | 0, j = links[q + 1] | 0, ax = x[i], ay = x[i + 1], az = x[i + 2], bx = x[j], by = x[j + 1], bz = x[j + 2];
    const dx = bx - ax, dy = by - ay, dz = bz - az, d = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-9;
    const e = (d - links[q + 2]) / d, s = e * links[q + 3], t = e * links[q + 4];
    x[i] = ax + dx * s; x[i + 1] = ay + dy * s; x[i + 2] = az + dz * s;
    x[j] = bx - dx * t; x[j + 1] = by - dy * t; x[j + 2] = bz - dz * t;
  }
}
export class Cloth {
  static caps = new Float32Array(72);
  /** rest(c, r) gives the rest position of column c, row r in the wearer's frame (row 0 is pinned). */
  constructor(cols, rows, rest, o = {}) {
    Object.assign(this, { cols, rows, drag: 0.9, up: 2, stiff: 0.9, thick: 0.02 }, o); const n = cols * rows; this.x = new Float32Array(n * 3); this.v = new Float32Array(n * 3); this.rest = new Float32Array(n * 3); this.len = new Float32Array(n);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const q = rest(c, r), i = (r * cols + c) * 3; this.rest.set(q, i); } this.x.set(this.rest); this.v.set(this.rest);
    const links = [], d = (i, j) => Math.hypot(this.rest[i * 3] - this.rest[j * 3], this.rest[i * 3 + 1] - this.rest[j * 3 + 1], this.rest[i * 3 + 2] - this.rest[j * 3 + 2]);
    // The end offsets, rest length and amount of stretch each end gives back. Pinned ends give nothing.
    const add = (i, j, s) => {
      const l = d(i, j), h = i < cols ? 1 : 0.5, k = (1 - (1 - s) ** 1.25) * h;
      links.push(i * 3, j * 3, l, i < cols ? 0 : k, j < cols ? 0 : k);
      return l;
    };
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const i = r * cols + c; if (r) this.len[i] = this.len[i - cols] + add(i - cols, i, 1); if (c + 1 < cols && r) add(i, i + 1, 0.9); if (r && c + 1 < cols) { add(i - cols, i + 1, 0.35); add(i - cols + 1, i, 0.35); } if (r > 1) add(i - 2 * cols, i, 0.12); if (c + 2 < cols && r) add(i, i + 2, o.bend ?? 0.10); }
    this.links = new Float32Array(links);
    // render mesh: Catmull-Rom upsampled
    const U = this.up, C = (cols - 1) * U + 1, R = (rows - 1) * U + 1; this.C = C; this.R = R; const g = this.g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(C * R * 3), 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(C * R * 3), 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('aOld', new THREE.BufferAttribute(new Float32Array(C * R * 3), 3).setUsage(THREE.DynamicDrawUsage)); const uv = [], idx = []; for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) { uv.push(c / (C - 1), r / (R - 1)); if (r + 1 < R && c + 1 < C) { const i = r * C + c; idx.push(i, i + C, i + 1, i + 1, i + C, i + C + 1); } } g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); this.tmp = new Float32Array(C * rows * 3); this.fold = 0;
  }
  reset(m) { for (let i = 0; i < this.x.length; i += 3) { p.fromArray(this.rest, i).applyMatrix4(m); p.toArray(this.x, i); p.toArray(this.v, i); } }
  shift(d) { for (let i = 0; i < this.x.length; i += 3) { this.x[i] += d.x; this.x[i + 1] += d.y; this.x[i + 2] += d.z; this.v[i] += d.x; this.v[i + 1] += d.y; this.v[i + 2] += d.z; } }
  /** Swing the whole cloth about an upright axis. */
  turn(t, px, pz) { const s = Math.sin(t), c = Math.cos(t); for (const q of [this.x, this.v]) for (let i = 0; i < q.length; i += 3) { const dx = q[i] - px, dz = q[i + 2] - pz; q[i] = px + dx * c + dz * s; q[i + 2] = pz + dz * c - dx * s; } }
  /** caps: [ax,ay,az,bx,by,bz,ra,rb] tapered capsules in world space. */
  step(h, m, env, caps, carry, floorY, air = null) {
    const { x, v, cols, rows, rest, len } = this, n = cols * rows, mid = p.fromArray(x, ((rows >> 1) * cols + (cols >> 1)) * 3); const g = env.fields.accelAt(mid, a); { const l = a.length(); if (l > 11) a.multiplyScalar(11 / l); if (a.y > 6) a.y = 6; } const gx = a.x, gy = a.y - 9.81 * g, gz = a.z; env.fields.windAt(mid, w); if (air) w.add(air); if (w.y > 7) w.y = 7 + (w.y - 7) * 0.2; // whatever pulls or blows, a robe billows; it does not go over its wearer's head
    const hh = h * h, dr = this.drag;
    for (let i = 0; i < cols; i++) { p.fromArray(rest, i * 3).applyMatrix4(m); p.toArray(x, i * 3); p.toArray(v, i * 3); }
    for (let i = cols; i < n; i++) {
      const j = i * 3; let vx = (x[j] - v[j]) / h, vy = (x[j + 1] - v[j + 1]) / h, vz = (x[j + 2] - v[j + 2]) / h; v[j] = x[j]; v[j + 1] = x[j + 1]; v[j + 2] = x[j + 2];
      // flutter: air pushes on each patch a little differently
      const t = env.time * 5 + i * 0.7, fl = 1 + 0.55 * Math.sin(t + x[j] * 5) * Math.sin(t * 0.63 + x[j + 1] * 7), k = dr * h * fl, sp = Math.min(1, k); vx += (w.x * 0.9 - vx) * sp; vy += (w.y - vy) * sp; vz += (w.z * 0.9 - vz) * sp;
      // Leave a margin below the 22 m/s cap so even borderline speeds use the original norm.
      if (vx * vx + vy * vy + vz * vz > 21 * 21) {
        const l = Math.hypot(vx, vy, vz); if (l > 22) { const q = 22 / l; vx *= q; vy *= q; vz *= q; }
      }
      x[j] += vx * h + gx * hh + carry.x; x[j + 1] += vy * h + gy * hh + carry.y; x[j + 2] += vz * h + gz * hh + carry.z; v[j] += carry.x; v[j + 1] += carry.y; v[j + 2] += carry.z;
    }
    const N3 = n * 3, C3 = cols * 3, thick = this.thick, B = Cloth.caps, nc = caps.length; for (let c = 0; c < nc; c++) { const q = caps[c], o = c * 9, ex = q[3] - q[0], ey = q[4] - q[1], ez = q[5] - q[2]; B[o] = q[0]; B[o + 1] = q[1]; B[o + 2] = q[2]; B[o + 3] = ex; B[o + 4] = ey; B[o + 5] = ez; B[o + 6] = 1 / (ex * ex + ey * ey + ez * ez + 1e-9); B[o + 7] = q[6] + thick; B[o + 8] = q[7] - q[6]; }
    const fy = floorY + 0.015;
    for (let it = 0; it < 4; it++) {
      solve(x, this.links);
      if (!(it & 1)) continue; // the body is felt on every second pass: cloth cannot get far in one
      for (let j = C3, b = 0, i = cols; j < N3; j += 3, i++, b = b + 3 === C3 ? 0 : b + 3) {
        let X = x[j], Y = x[j + 1], Z = x[j + 2], dx = X - x[b], dy = Y - x[b + 1], dz = Z - x[b + 2]; const d = dx * dx + dy * dy + dz * dz, mx = len[i] * 1.03; if (d > mx * mx) { const s = mx / Math.sqrt(d); X = x[b] + dx * s; Y = x[b + 1] + dy * s; Z = x[b + 2] + dz * s; } { const hi = x[b + 1] - len[i] * 0.12 + 0.05; if (Y > hi) { Y += (hi - Y) * 0.6; v[j + 1] += (Y - v[j + 1]) * 0.5; } }
        for (let o = 0; o < nc * 9; o += 9) { const ax = X - B[o], ay = Y - B[o + 1], az = Z - B[o + 2], ex = B[o + 3], ey = B[o + 4], ez = B[o + 5]; let t = (ax * ex + ay * ey + az * ez) * B[o + 6]; t = t < 0 ? 0 : t > 1 ? 1 : t; dx = ax - ex * t; dy = ay - ey * t; dz = az - ez * t; const r = B[o + 7] + B[o + 8] * t, q = dx * dx + dy * dy + dz * dz; if (q < r * r) { const s = r / Math.sqrt(q + 1e-9) - 1; X += dx * s; Y += dy * s; Z += dz * s; v[j] += (X - v[j]) * 0.36; v[j + 1] += (Y - v[j + 1]) * 0.1; v[j + 2] += (Z - v[j + 2]) * 0.36; } }
        if (Y < fy) { Y = fy; v[j] += (X - v[j]) * 0.75; v[j + 2] += (Z - v[j + 2]) * 0.75; } x[j] = X; x[j + 1] = Y; x[j + 2] = Z;
      }
    }
    for (let i = 0; i < x.length; i++) if (!(Math.abs(x[i]) < 1e5)) { this.reset(m); break; }
  }
  mesh() {
    const { x, cols, rows, up: U, C, R, tmp } = this, P = this.g.attributes.position.array, Nn = this.g.attributes.normal.array; this.g.attributes.aOld.array.set(P); const cr = (p0, p1, p2, p3, t) => 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t * t * t);
    for (let r = 0; r < rows; r++) for (let c = 0; c < C; c++) { const k = Math.min(cols - 2, (c / U) | 0), t = c / U - k, a0 = Math.max(0, k - 1), a3 = Math.min(cols - 1, k + 2), b = r * cols; for (let d = 0; d < 3; d++) tmp[(r * C + c) * 3 + d] = t ? cr(x[(b + a0) * 3 + d], x[(b + k) * 3 + d], x[(b + k + 1) * 3 + d], x[(b + a3) * 3 + d], t) : x[(b + k) * 3 + d]; }
    for (let r = 0; r < R; r++) { const k = Math.min(rows - 2, (r / U) | 0), t = r / U - k, a0 = Math.max(0, k - 1) * C, a1 = k * C, a2 = (k + 1) * C, a3 = Math.min(rows - 1, k + 2) * C; for (let c = 0; c < C; c++) for (let d = 0; d < 3; d++) P[(r * C + c) * 3 + d] = t ? cr(tmp[(a0 + c) * 3 + d], tmp[(a1 + c) * 3 + d], tmp[(a2 + c) * 3 + d], tmp[(a3 + c) * 3 + d], t) : tmp[(a1 + c) * 3 + d]; }
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) { const l = (r * C + Math.max(0, c - 1)) * 3, q = (r * C + Math.min(C - 1, c + 1)) * 3, u = (Math.max(0, r - 1) * C + c) * 3, d = (Math.min(R - 1, r + 1) * C + c) * 3, ax = P[q] - P[l], ay = P[q + 1] - P[l + 1], az = P[q + 2] - P[l + 2], bx = P[d] - P[u], by = P[d + 1] - P[u + 1], bz = P[d + 2] - P[u + 2]; let nx = by * az - bz * ay, ny = bz * ax - bx * az, nz = bx * ay - by * ax; const s = 1 / (Math.hypot(nx, ny, nz) || 1), i = (r * C + c) * 3; Nn[i] = nx * s; Nn[i + 1] = ny * s; Nn[i + 2] = nz * s; }
    this.g.attributes.position.needsUpdate = true; this.g.attributes.normal.needsUpdate = true; this.g.attributes.aOld.needsUpdate = true;
  }
}
