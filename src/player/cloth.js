// Position-based cloth. The robe is not animated: it hangs, swings, catches the wind and floats when
// gravity is switched off, because it obeys the same fields as everything else.
import * as THREE from 'three';
import { V3, clamp } from '../core/util.js';

const w = V3(), a = V3(), p = V3();
export class Cloth {
  static caps = new Float32Array(88);
  /** rest(c, r) gives the rest position of column c, row r in the wearer's frame (row 0 is pinned). */
  constructor(cols, rows, rest, o = {}) {
    Object.assign(this, { cols, rows, drag: 0.9, up: 2, stiff: 0.9, thick: 0.02 }, o); const n = cols * rows; this.x = new Float32Array(n * 3); this.v = new Float32Array(n * 3); this.rest = new Float32Array(n * 3); this.len = new Float32Array(n); this.k = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const q = rest(c, r), i = (r * cols + c) * 3; this.rest.set(q, i); } this.x.set(this.rest); this.v.set(this.rest);
    const d = (i, j) => Math.hypot(this.rest[i * 3] - this.rest[j * 3], this.rest[i * 3 + 1] - this.rest[j * 3 + 1], this.rest[i * 3 + 2] - this.rest[j * 3 + 2]), add = (i, j, s) => this.k.push([i, j, d(i, j), s]);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const i = r * cols + c; if (r) { add(i - cols, i, 1); this.len[i] = this.len[i - cols] + d(i - cols, i); } if (c + 1 < cols && r) add(i, i + 1, 0.9); if (r && c + 1 < cols) { add(i - cols, i + 1, 0.35); add(i - cols + 1, i, 0.35); } if (r > 1) add(i - 2 * cols, i, 0.12); if (c + 2 < cols && r) add(i, i + 2, o.bend ?? 0.10); }
    // links as flat lists: the two ends, the length, and how much of a stretch each end gives back (a pinned end gives nothing)
    const m = this.k.length; this.ki = new Int32Array(m); this.kj = new Int32Array(m); this.kl = new Float32Array(m); this.ka = new Float32Array(m); this.kb = new Float32Array(m); this.k.forEach(([i, j, l, s], q) => { s = 1 - (1 - s) ** 1.25; const h = i < cols ? 1 : 0.5; this.ki[q] = i * 3; this.kj[q] = j * 3; this.kl[q] = l * l; this.ka[q] = i < cols ? 0 : s * h; this.kb[q] = j < cols ? 0 : s * h; }); // render mesh: Catmull-Rom upsampled
    const U = this.up, C = (cols - 1) * U + 1, R = (rows - 1) * U + 1; this.C = C; this.R = R; const g = this.g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(C * R * 3), 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(C * R * 3), 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('aOld', new THREE.BufferAttribute(new Float32Array(C * R * 3), 3).setUsage(THREE.DynamicDrawUsage)); const uv = [], idx = []; for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) { uv.push(c / (C - 1), r / (R - 1)); if (r + 1 < R && c + 1 < C) { const i = r * C + c; idx.push(i, i + C, i + 1, i + 1, i + C, i + C + 1); } } g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); this.tmp = new Float32Array(C * rows * 3); this.fold = 0;
  }
  reset(m) { for (let i = 0; i < this.x.length; i += 3) { p.fromArray(this.rest, i).applyMatrix4(m); p.toArray(this.x, i); p.toArray(this.v, i); } }
  shift(d) { for (let i = 0; i < this.x.length; i += 3) { this.x[i] += d.x; this.x[i + 1] += d.y; this.x[i + 2] += d.z; this.v[i] += d.x; this.v[i + 1] += d.y; this.v[i + 2] += d.z; } }
  /** Swing the whole cloth about an upright axis. */
  turn(t, px, pz) { const s = Math.sin(t), c = Math.cos(t); for (const q of [this.x, this.v]) for (let i = 0; i < q.length; i += 3) { const dx = q[i] - px, dz = q[i + 2] - pz; q[i] = px + dx * c + dz * s; q[i + 2] = pz + dz * c - dx * s; } }
  /** caps: [ax,ay,az,bx,by,bz,ra,rb] tapered capsules in world space. */
  step(h, m, env, caps, carry, floorY, air = null) {
    const { x, v, cols, rows, rest, len } = this, n = cols * rows, mid = p.fromArray(x, ((rows >> 1) * cols + (cols >> 1)) * 3); const g = env.fields.accelAt(mid, a); { const l = a.length(); if (l > 11) a.multiplyScalar(11 / l); if (a.y > 6) a.y = 6; } const gx = a.x, gy = a.y - 9.81 * g * (this.heavy ?? 1), gz = a.z; env.fields.windAt(mid, w); if (air) w.add(air); if (w.y > 7) w.y = 7 + (w.y - 7) * 0.2; // whatever pulls or blows, a robe billows; it does not go over its wearer's head
    const hh = h * h, dr = this.drag;
    for (let i = 0; i < cols; i++) { p.fromArray(rest, i * 3).applyMatrix4(m); p.toArray(x, i * 3); p.toArray(v, i * 3); }
    // what streams past a loose edge makes it beat like a flag: waves that run down the cloth, the quicker and the stronger the faster the air
    const m3 = ((rows >> 1) * cols + (cols >> 1)) * 3, rx = w.x - (x[m3] - v[m3] - carry.x) / h, ry = w.y - (x[m3 + 1] - v[m3 + 1] - carry.y) / h, rz = w.z - (x[m3 + 2] - v[m3 + 2] - carry.z) / h, q0 = this.gale = (this.gale || 0) + (Math.min(30, Math.hypot(rx, ry, rz)) - (this.gale || 0)) * Math.min(1, h * 6), beat = Math.max(0, q0 - 2.2); this.wave = (this.wave || 0) + h * (5 + q0 * 1.05); const A = Math.min(52, beat * beat * 0.42) * (this.flag ?? 1), W1 = this.wave;
    for (let i = cols; i < n; i++) {
      const j = i * 3; let vx = (x[j] - v[j]) / h, vy = (x[j + 1] - v[j + 1]) / h, vz = (x[j + 2] - v[j + 2]) / h; v[j] = x[j]; v[j + 1] = x[j + 1]; v[j + 2] = x[j + 2];
      // flutter: air pushes on each patch a little differently
      const c = i % cols / cols, t = env.time * 4.2 - i / n * 5, fl = 1 + 0.5 * Math.sin(t + c * 5) * Math.sin(t * 0.63 + c * 9 + 1.7), k = dr * h * fl, sp = Math.min(1, k); vx += (w.x * 0.9 - vx) * sp; vy += (w.y - vy) * sp; vz += (w.z * 0.9 - vz) * sp; const l = Math.hypot(vx, vy, vz); if (l > 22) { const q = 22 / l; vx *= q; vy *= q; vz *= q; }
      let nx = 0, ny = 0, nz = 0; if (A > 0.5) { const c0 = i % cols, l = (c0 ? i - 1 : i) * 3, q = (c0 < cols - 1 ? i + 1 : i) * 3, u = (i - cols) * 3, ax = x[q] - x[l], ay = x[q + 1] - x[l + 1], az = x[q + 2] - x[l + 2], bx = x[j] - x[u], by = x[j + 1] - x[u + 1], bz = x[j + 2] - x[u + 2]; nx = ay * bz - az * by; ny = az * bx - ax * bz; nz = ax * by - ay * bx; const f = i / n, e = A * f * (0.4 + f) * (Math.sin(W1 - f * 8.5 + c * 7) + 0.55 * Math.sin(W1 * 1.63 - f * 13 - c * 15 + 1.3) + 0.35 * Math.sin(W1 * 0.47 + c * 23)) / (Math.sqrt(nx * nx + ny * ny + nz * nz) + 1e-6); nx *= e; ny *= e; nz *= e; }
      x[j] += vx * h + (gx + nx) * hh + carry.x; x[j + 1] += vy * h + (gy + ny) * hh + carry.y; x[j + 2] += vz * h + (gz + nz) * hh + carry.z; v[j] += carry.x; v[j + 1] += carry.y; v[j + 2] += carry.z;
    }
    const N3 = n * 3, C3 = cols * 3, thick = this.thick, B = Cloth.caps, nc = caps.length; for (let c = 0; c < nc; c++) { const q = caps[c], o = c * 11, ex = q[3] - q[0], ey = q[4] - q[1], ez = q[5] - q[2]; B[o] = q[0]; B[o + 1] = q[1]; B[o + 2] = q[2]; B[o + 3] = ex; B[o + 4] = ey; B[o + 5] = ez; B[o + 6] = 1 / (ex * ex + ey * ey + ez * ez + 1e-9); B[o + 7] = q[6] + thick; B[o + 8] = q[7] - q[6]; const rm = Math.max(q[6], q[7]) + thick; B[o + 9] = Math.min(q[1], q[4]) - rm; B[o + 10] = Math.max(q[1], q[4]) + rm; }
    const { ki, kj, kl, ka, kb } = this, M = ki.length, fy = floorY + 0.015;
    for (let it = 0; it < 3; it++) {
      for (let q = 0; q < M; q++) { // as good as the true stretch near the right length, without a root
        const i = ki[q], j = kj[q], dx = x[j] - x[i], dy = x[j + 1] - x[i + 1], dz = x[j + 2] - x[i + 2], l = kl[q], e = 1 - 2 * l / (dx * dx + dy * dy + dz * dz + l), s = e * ka[q], t = e * kb[q]; x[i] += dx * s; x[i + 1] += dy * s; x[i + 2] += dz * s; x[j] -= dx * t; x[j + 1] -= dy * t; x[j + 2] -= dz * t; }
      if (it === 1) continue; // the body is felt before and after: cloth cannot get far in one pass
      for (let j = C3, b = 0, i = cols; j < N3; j += 3, i++, b = b + 3 === C3 ? 0 : b + 3) {
        let X = x[j], Y = x[j + 1], Z = x[j + 2], dx = X - x[b], dy = Y - x[b + 1], dz = Z - x[b + 2]; const d = dx * dx + dy * dy + dz * dz, mx = len[i] * 1.03; if (d > mx * mx) { const s = mx / Math.sqrt(d); X = x[b] + dx * s; Y = x[b + 1] + dy * s; Z = x[b + 2] + dz * s; } { const hi = x[b + 1] - len[i] * 0.12 + 0.05; if (Y > hi) { Y += (hi - Y) * 0.6; v[j + 1] += (Y - v[j + 1]) * 0.5; } }
        for (let o = 0; o < nc * 11; o += 11) { if (Y < B[o + 9] || Y > B[o + 10]) continue; const ax = X - B[o], ay = Y - B[o + 1], az = Z - B[o + 2], ex = B[o + 3], ey = B[o + 4], ez = B[o + 5]; let t = (ax * ex + ay * ey + az * ez) * B[o + 6]; t = t < 0 ? 0 : t > 1 ? 1 : t; dx = ax - ex * t; dy = ay - ey * t; dz = az - ez * t; const r = B[o + 7] + B[o + 8] * t, q = dx * dx + dy * dy + dz * dz; if (q < r * r) { const s = r / Math.sqrt(q + 1e-9) - 1; X += dx * s; Y += dy * s; Z += dz * s; v[j] += (X - v[j]) * 0.36; v[j + 1] += (Y - v[j + 1]) * 0.1; v[j + 2] += (Z - v[j + 2]) * 0.36; } }
        if (Y < fy) { Y = fy; v[j] += (X - v[j]) * 0.75; v[j + 2] += (Z - v[j + 2]) * 0.75; } x[j] = X; x[j + 1] = Y; x[j + 2] = Z;
      }
    }
    for (let i = 0; i < x.length; i++) if (!(Math.abs(x[i]) < 1e5)) { this.reset(m); break; }
  }
  /** How far this cloth stands off an upright axis, all round and row by row, for another that is worn over it. */
  round(px, pz) {
    const { x, cols, rows } = this, A = this.pol ||= new Float32Array(rows * 32), Y = this.poy ||= new Float32Array(rows); A.fill(0); for (let r = 0, j = 0; r < rows; r++) { let y = 0, a0 = 0, l0 = 0; for (let c = 0; c < cols; c++, j += 3) { const dx = x[j] - px, dz = x[j + 2] - pz, l = Math.hypot(dx, dz), a = Math.atan2(dx, dz); y += x[j + 1]; if (c) { let d = a - a0; d -= Math.round(d / 6.28319) * 6.28319; const n = Math.min(12, Math.ceil(Math.abs(d) * 7)); if (Math.abs(d) < 1.6) for (let k = 0; k <= n; k++) { const f = k / Math.max(1, n), b = (Math.floor((a0 + d * f) * 5.09296 + 64) & 31) + r * 32, q = l0 + (l - l0) * f; if (q > A[b]) A[b] = q; } } a0 = a; l0 = l; } Y[r] = y / cols; }
    this.ax = px; this.az = pz;
  }
  /** Keep outside of what `u` has measured. */
  over(u, gap) {
    const { x, v, cols } = this, A = u.pol, Y = u.poy, R = Y.length; for (let j = cols * 3; j < x.length; j += 3) { const y = x[j + 1]; if (y > Y[0]) continue; let r = 0; while (r < R - 2 && Y[r + 1] > y) r++; if (y < Y[R - 1] - 0.12) continue; const t = Math.min(1, Math.max(0, (Y[r] - y) / (Y[r] - Y[r + 1] + 1e-6))), dx = x[j] - u.ax, dz = x[j + 2] - u.az, l = Math.hypot(dx, dz) || 1e-4, a = Math.atan2(dx, dz) * 5.09296 + 63.5, b = Math.floor(a), f = a - b, at = (r, b) => A[r * 32 + (b & 31)], R0 = (at(r, b) * (1 - f) + at(r, b + 1) * f) * (1 - t) + (at(r + 1, b) * (1 - f) + at(r + 1, b + 1) * f) * t; if (!R0) continue; const e = Math.min(R0 + gap, 0.75) - l; if (e <= 0) continue; const m = Math.min(e, 0.05) / l, ox = dx * m, oz = dz * m; x[j] += ox; x[j + 2] += oz; v[j] += ox * 0.8; v[j + 2] += oz * 0.8; }
  }
  mesh() {
    const { x, cols, rows, up: U, C, R, tmp } = this, P = this.g.attributes.position.array, Nn = this.g.attributes.normal.array; this.g.attributes.aOld.array.set(P); const cr = (p0, p1, p2, p3, t) => 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t * t * t);
    // what is drawn is a little smoother than what is reckoned: no thread stands up by itself
    const X = this.sm ||= new Float32Array(x.length), W3 = cols * 3; X.set(x); for (let r = 1; r < rows; r++) for (let c = 0, j = r * W3; c < cols; c++, j += 3) for (let d = 0; d < 3; d++) { const l = c ? x[j - 3 + d] : x[j + d], q = c < cols - 1 ? x[j + 3 + d] : x[j + d], u = x[j - W3 + d], w = r < rows - 1 ? x[j + W3 + d] : 2 * x[j + d] - u; X[j + d] = x[j + d] * 0.60 + (c && c < cols - 1 ? (l + q) * 0.14 : x[j + d] * 0.28) + (u + w) * 0.06; }
    for (let r = 0; r < rows; r++) for (let c = 0; c < C; c++) { const k = Math.min(cols - 2, (c / U) | 0), t = c / U - k, a0 = Math.max(0, k - 1), a3 = Math.min(cols - 1, k + 2), b = r * cols; for (let d = 0; d < 3; d++) tmp[(r * C + c) * 3 + d] = t ? cr(X[(b + a0) * 3 + d], X[(b + k) * 3 + d], X[(b + k + 1) * 3 + d], X[(b + a3) * 3 + d], t) : X[(b + k) * 3 + d]; }
    for (let r = 0; r < R; r++) { const k = Math.min(rows - 2, (r / U) | 0), t = r / U - k, a0 = Math.max(0, k - 1) * C, a1 = k * C, a2 = (k + 1) * C, a3 = Math.min(rows - 1, k + 2) * C; for (let c = 0; c < C; c++) for (let d = 0; d < 3; d++) P[(r * C + c) * 3 + d] = t ? cr(tmp[(a0 + c) * 3 + d], tmp[(a1 + c) * 3 + d], tmp[(a2 + c) * 3 + d], tmp[(a3 + c) * 3 + d], t) : tmp[(a1 + c) * 3 + d]; }
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) { const l = (r * C + Math.max(0, c - 1)) * 3, q = (r * C + Math.min(C - 1, c + 1)) * 3, u = (Math.max(0, r - 1) * C + c) * 3, d = (Math.min(R - 1, r + 1) * C + c) * 3, ax = P[q] - P[l], ay = P[q + 1] - P[l + 1], az = P[q + 2] - P[l + 2], bx = P[d] - P[u], by = P[d + 1] - P[u + 1], bz = P[d + 2] - P[u + 2]; let nx = by * az - bz * ay, ny = bz * ax - bx * az, nz = bx * ay - by * ax; const s = 1 / (Math.hypot(nx, ny, nz) || 1), i = (r * C + c) * 3; Nn[i] = nx * s; Nn[i + 1] = ny * s; Nn[i + 2] = nz * s; }
    this.g.attributes.position.needsUpdate = true; this.g.attributes.normal.needsUpdate = true; this.g.attributes.aOld.needsUpdate = true;
  }
}
