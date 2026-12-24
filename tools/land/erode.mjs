// Rain on bare ground: droplets that pick soil up where they run fast and lay it down where they slow.
import { rng } from '../../src/core/util.js';
/** h: heights in cells (metres divided by the size of a cell), n by n. hard(i) says how much a spot gives way, 0 to 1. */
export function erode(h, n, hard, { drops = 1e6, seed = 1, life = 60, r = 3, cap = 6, dig = 0.3, drop = 0.3, dry = 0.012, turn = 0.06, least = 0.01, deep = 9 } = {}) {
  const was = h.slice(); // no spot is ever worn down more than `deep` cells
  const R = rng(seed), off = [], wt = []; { let s = 0; for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { const w = Math.max(0, r - Math.hypot(i, j)); if (w > 0) { off.push(j * n + i); wt.push(w); s += w; } } for (let k = 0; k < wt.length; k++) wt[k] /= s; }
  const O = Int32Array.from(off), W = Float32Array.from(wt), M = O.length, lo = r + 1, hi = n - r - 3;
  for (let q = 0; q < drops; q++) {
    let x = lo + R() * (hi - lo), z = lo + R() * (hi - lo), dx = 0, dz = 0, v = 1, water = 1, sed = 0;
    for (let s = 0; s < life; s++) {
      const ix = x | 0, iz = z | 0, i = iz * n + ix, u = x - ix, w = z - iz, a = h[i], b = h[i + 1], c = h[i + n], d = h[i + n + 1], gx = (b - a) * (1 - w) + (d - c) * w, gz = (c - a) * (1 - u) + (d - b) * u, y = (a * (1 - u) + b * u) * (1 - w) + (c * (1 - u) + d * u) * w;
      dx = dx * turn - gx * (1 - turn); dz = dz * turn - gz * (1 - turn); const l = Math.hypot(dx, dz); if (l < 1e-9) break; dx /= l; dz /= l; x += dx; z += dz; if (x < lo || z < lo || x > hi || z > hi) break;
      const jx = x | 0, jz = z | 0, j = jz * n + jx, U = x - jx, V = z - jz, y2 = (h[j] * (1 - U) + h[j + 1] * U) * (1 - V) + (h[j + n] * (1 - U) + h[j + n + 1] * U) * V, dy = y2 - y, can = Math.max(-dy, least) * v * water * cap;
      if (sed > can || dy > 0) { const lay = dy > 0 ? Math.min(dy, sed) : (sed - can) * drop; sed -= lay; h[i] += lay * (1 - u) * (1 - w); h[i + 1] += lay * u * (1 - w); h[i + n] += lay * (1 - u) * w; h[i + n + 1] += lay * u * w; }
      else { const t = Math.min((can - sed) * dig, -dy) * hard[i]; if (t > 0) { for (let k = 0; k < M; k++) { const e = i + O[k]; if (was[e] - h[e] < deep) h[e] -= t * W[k]; } sed += t; } }
      v = Math.sqrt(Math.max(0, v * v - dy * 4)); water *= 1 - dry; if (v < 1e-4) break;
    }
  }
}
/** Whatever is steeper than it can stand slides. lim(i) is the steepest step from cell to cell that holds, in cells. */
export function slump(h, n, lim, rounds) {
  const K = [1, -1, n, -n]; for (let q = 0; q < rounds; q++) for (let z = 1; z < n - 1; z++) for (let x = 1; x < n - 1; x++) { const i = z * n + x; let m = 0, to = -1; for (const k of K) { const d = h[i] - h[i + k]; if (d > m) { m = d; to = i + k; } } const e = m - lim[i]; if (e > 0) { h[i] -= e * 0.25; h[to] += e * 0.25; } }
}
