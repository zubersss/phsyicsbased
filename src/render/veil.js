// What the hills hide. Round the eye runs a table that says, for every direction and distance, how high the
// land in between reaches into the view. Whatever stays wholly below that line need not be sent to the chip at all.
const N = 256, M = 54, D0 = 6, G = 1.1, LG = Math.log(G), TAU = Math.PI * 2, DIST = Float64Array.from({ length: M }, (_, i) => D0 * G ** i);

export class Veil {
  constructor() { this.t = new Float32Array(N * M); this.at = new Int32Array(N).fill(-9); this.n = 0; this.on = false; this.x = this.y = this.z = 1e9; this.sin = Float64Array.from({ length: N }, (_, k) => Math.sin(k / N * TAU)); this.cos = Float64Array.from({ length: N }, (_, k) => Math.cos(k / N * TAU)); }
  /** A third of the directions in view are measured anew every picture; those that come into view, and all of them after a leap, at once. */
  update(cam, T, fresh) {
    const c = cam.position, n = ++this.n; this.on = c.y - T.height(c.x, c.z) < 90; if (!this.on) { this.x = 1e9; return; }
    const all = fresh || Math.abs(c.x - this.x) + Math.abs(c.y - this.y) + Math.abs(c.z - this.z) > 1.2; this.x = c.x; this.y = c.y; this.z = c.z;
    const e = cam.matrixWorld.elements, fx = -e[8], fy = -e[9], fz = -e[10], tv = Math.tan(cam.fov * Math.PI / 360), th = tv * cam.aspect, l = Math.hypot(fx, fz) - Math.abs(fy) * tv, half = l < 0.12 ? N / 2 : Math.min(N / 2, Math.ceil((Math.atan2(th, l) + 0.1) / TAU * N) + 2), mid = Math.round(Math.atan2(fx, fz) / TAU * N) + N;
    for (let j = -half; j <= half; j++) { const k = (mid + j) % N; if (all || this.at[k] < n - 3 || (k + n) % 3 === 0) { this.at[k] = n; const s = this.sin[k], q = this.cos[k], o = k * M; let m = -99; for (let i = 0; i < M; i++) { const d = DIST[i], v = (T.height(c.x + s * d, c.z + q * d) - 0.35 - d * 0.009 - c.y) / d; if (v > m) m = v; this.t[o + i] = m; } } }
  }
  /** Is something r wide and no higher than `top` wholly behind the land? */
  hides(x, top, z, r) {
    if (!this.on || this.off) return false; const dx = x - this.x, dz = z - this.z, d = Math.sqrt(dx * dx + dz * dz), near = d - r; if (near < D0 * 1.6) return false;
    const h = top - this.y, a = h / (h > 0 ? near : d + r), i = Math.min(M - 1, Math.log(near / D0) / LG | 0), b = (Math.atan2(dx, dz) / TAU + 1) * N, w = r / near / TAU * N + 0.01; if (w > N / 4) return false;
    for (let k = Math.floor(b - w), z1 = Math.ceil(b + w); k <= z1; k++) { const j = (k + N) % N; if (this.at[j] < this.n - 3 || this.t[j * M + i] <= a) return false; } return true;
  }
}
