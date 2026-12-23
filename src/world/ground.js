// A living map of the ground: scorched, burning, wet, snowed. 256 x 256 cells of simple chemistry.
// Fire needs fuel, dry ground and wind; rain puts it out; time heals the scars.
import * as THREE from 'three';
import { clamp, V3, smooth } from '../core/util.js';
import { WORLD, HALF } from './terrain.js';

const G = 256, C = WORLD / G;
export class Ground {
  constructor(terrain) {
    this.T = terrain; const n = G * G; for (const k of ['burn', 'fire', 'wet', 'snow', 'fuel']) this[k] = new Float32Array(n);
    this.active = new Set(); this.data = new Uint8Array(n * 4); this.row = 0; this.up = 0;
    for (let z = 0; z < G; z++) for (let x = 0; x < G; x++) { const X = -HALF + (x + 0.5) * C, Z = -HALF + (z + 0.5) * C, b = terrain.biome(X, Z); this.fuel[z * G + x] = terrain.depth(X, Z) > -0.2 ? 0 : (b[0] * 0.8 + b[1] * 1 + b[2] * 0.95 + b[3] * 0.02) * smooth(1.2, 3, terrain.pathDist(X, Z)) * smooth(0.68, 0.85, terrain.slope(X, Z)); }
    const t = this.tex = new THREE.DataTexture(this.data, G, G); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; this.uniforms = { tState: { value: t } };
  }
  i(x, z) { return clamp((z + HALF) / C | 0, 0, G - 1) * G + clamp((x + HALF) / C | 0, 0, G - 1); }
  get(a, x, z) { return a[this.i(x, z)]; }
  ignite(x, z, a = 1) { const i = this.i(x, z); if (this.fuel[i] < 0.15 || this.burn[i] > 0.6 || this.wet[i] > 0.5 || this.snow[i] > 0.4) return false; this.fire[i] = Math.max(this.fire[i], clamp(a, 0.02, 1)); this.active.add(i); return true; }
  /** Apply fn(cell, falloff) inside a disc. */
  disc(x, z, r, fn) { const k = Math.ceil(r / C); for (let j = -k; j <= k; j++) for (let i = -k; i <= k; i++) { const d = Math.hypot(i, j) * C; if (d <= r + C) { const X = x + i * C, Z = z + j * C; if (Math.abs(X) < HALF && Math.abs(Z) < HALF) fn(this.i(X, Z), clamp(1.2 - d / r)); } } }
  soak(x, z, r, a) { this.disc(x, z, r, (i, f) => { this.wet[i] = Math.min(1, this.wet[i] + a * f); }); }
  tick(dt, sim) {
    const { burn, fire, wet, snow, fuel } = this, w = V3(), p = V3(), rew = sim.clock.rate < 0; let n = 0;
    for (const i of this.active) {
      const x = -HALF + (i % G + 0.5) * C, z = -HALF + ((i / G | 0) + 0.5) * C, y = this.T.height(x, z), ts = sim.fields.timeAt(p.set(x, y, z)), d = dt * ts;
      if (rew) { fire[i] = Math.max(0, fire[i] - dt * 0.6); burn[i] = Math.max(0, burn[i] - dt * 0.35); if (fire[i] <= 0) this.active.delete(i); continue; }
      sim.fields.windAt(p, w); const sp = Math.hypot(w.x, w.z);
      fire[i] = Math.min(1, fire[i] + d * (0.55 + sp * 0.03) * (1 - wet[i] * 2.4)); burn[i] = Math.min(1, burn[i] + d * 0.13 * fire[i]);
      if (sp > 24 && fire[i] < 0.5) fire[i] -= d * 1.6;          // a gale snuffs a young flame
      if (burn[i] >= 0.98 || fire[i] <= 0) { fire[i] = Math.max(0, fire[i] - d * 0.7); if (fire[i] <= 0.02) { fire[i] = 0; this.active.delete(i); continue; } }
      n++; if (n < 90 && Math.random() < d * 9) { p.set(x + (Math.random() - 0.5) * C * 1.2, 0, z + (Math.random() - 0.5) * C * 1.2); p.y = this.T.height(p.x, p.z) + 0.1; sim.fx.flame(p, 0.5 + fire[i] * 0.55); }
      if (n % 7 === 1) sim.R?.light(p.set(x, y + 1.2, z), 12, 6 * fire[i], 2.3 * fire[i], 0.5 * fire[i]);
      if (fire[i] > 0.35) for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const j = i + ox + oz * G; if (j < 0 || j >= G * G || fire[j] > 0 || burn[j] > 0.5) continue; const dir = (w.x * ox + w.z * oz) / Math.hypot(ox, oz);
        if (Math.random() < d * fuel[j] * (0.045 + Math.max(0, dir) * 0.055) * clamp(1 - wet[j] * 2.2) * (1 - snow[j])) { fire[j] = 0.05; this.active.add(j); }
      }
      if (Math.random() < d * 0.5) sim.veg.near(x, z, 2.6, t => { if (t.type === 'tree') sim.veg.ignite(t, sim, 0.5); });
      if (Math.random() < d * 0.8) sim.phys.near(p.set(x, y + 0.5, z), 2.4, b => b.heat?.(0.5));
    }
    this.fires = n;
    // slow chemistry, a few rows at a time
    const rows = 16, k = dt * G / rows; for (let q = 0; q < rows; q++) {
      const z = this.row = (this.row + 1) % G, Z = -HALF + (z + 0.5) * C; for (let x = 0; x < G; x++) {
        const i = z * G + x, X = -HALF + (x + 0.5) * C, r = sim.sky.rainAt(X, Z), cold = this.T.bio[this.T.idx(X, Z) * 4 + 3];
        if (r > 0.02) { if (cold > 0.5) snow[i] = Math.min(1, snow[i] + k * r * 0.03); else wet[i] = Math.min(1, wet[i] + k * r * 0.075); }
        else { wet[i] = Math.max(0, wet[i] - k * (0.008 + (sim.sky.day > 0.3 ? 0.007 : 0))); }
        if (cold < 0.5) snow[i] = Math.max(0, snow[i] - k * 0.012); if (!fire[i]) burn[i] = Math.max(0, burn[i] - k * (rew ? 0.35 : 0.0035 + wet[i] * 0.006));
      }
    }
    this.up -= dt; if (this.up <= 0) { this.up = 0.08; const d = this.data; for (let i = 0, o = 0; i < G * G; i++, o += 4) { d[o] = burn[i] * 255; d[o + 1] = fire[i] * 255; d[o + 2] = wet[i] * 255; d[o + 3] = snow[i] * 255; } this.tex.needsUpdate = true; }
  }
}
