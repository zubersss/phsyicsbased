// What years do to a meadow, seen in seconds. When time runs ahead, flowers, ferns and rings of mushrooms come up
// round the wearer, open, stand a while and wilt, and the trees let go of leaves by the armful. Each is a function of
// the clock and nothing else, so when time is turned back they fold up and sink into the ground again.
import * as THREE from 'three';
import { V3, TAU, rand, linArr, smooth, clamp } from '../core/util.js';
import { PT } from '../render/particles.js';
import { M } from './props.js';

const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ'), s = V3(), p = V3();
const petals = (b, y, n, r, w, col, tilt) => { for (let i = 0; i < n; i++) { const a = i / n * TAU; b.at(Math.sin(a) * r * 0.55, y + Math.sin(tilt) * r * 0.5, Math.cos(a) * r * 0.55, -tilt, a, 0).box(w, 0.006, r, col, M.PAINT, 0.002); } };
const leaves = (b, n, l, col) => { for (let i = 0; i < n; i++) { const a = i / n * TAU + 0.4; b.at(Math.sin(a) * 0.03, 0.02, Math.cos(a) * 0.03, 0.75 + (i % 2) * 0.25, a, 0).slab([[-0.018, 0], [0.018, 0], [0.03, l * 0.5], [0, l], [-0.03, l * 0.5]], 0.004, col[i % col.length], M.LEAF); } };
const KINDS = {
  daisy: b => { leaves(b, 6, 0.16, ['#5a8a34', '#74a040']); for (const [x, z, h] of [[0, 0, 0.34], [0.07, 0.03, 0.26], [-0.05, 0.06, 0.29]]) { b.at(x, h / 2, z).cyl(0.007, 0.005, h, 5, '#5a7a34', M.LEAF, { bev: 0.001 }); const f = b.base; b.under((f ? f.clone() : new THREE.Matrix4()).multiply(new THREE.Matrix4().makeTranslation(x, 0, z))); petals(b, h, 9, 0.05, 0.02, '#f8f2ea', 0.25); b.at(0, h + 0.008, 0).ball(0.017, '#f0b83a', M.PAINT, { sides: 7, n: 4 }); b.under(f || null); } },
  bell: b => { leaves(b, 5, 0.22, ['#4c7a34', '#6a9a3a']); b.at(0, 0.3, 0, 0.06, 0, 0).cyl(0.011, 0.006, 0.6, 5, '#5a7a3a', M.LEAF, { bev: 0.001 }); for (let i = 0; i < 9; i++) { const a = i * 2.4, y = 0.26 + i * 0.036, r = 0.045 - i * 0.003; b.at(Math.sin(a) * r, y, Math.cos(a) * r, 2.5, a, 0).lathe([[0.004, -0.02], [0.017, -0.008], [0.016, 0.012], [0.024, 0.026]], 6, ['#6a5ad8', '#8a6ae8', '#b88af0'][i % 3], M.PAINT); } },
  poppy: b => { leaves(b, 5, 0.15, ['#5a7a44', '#6a8a4c']); for (const [x, z, h] of [[0, 0, 0.42], [0.08, -0.04, 0.33]]) { b.at(x, h / 2, z).cyl(0.006, 0.005, h, 5, '#5a7a44', M.LEAF, { bev: 0.001 }); const f = b.base; b.under((f ? f.clone() : new THREE.Matrix4()).multiply(new THREE.Matrix4().makeTranslation(x, 0, z))); petals(b, h, 5, 0.075, 0.06, '#e8402a', 0.7); b.at(0, h + 0.015, 0).ball(0.016, '#2a2028', M.PAINT, { sides: 7, n: 4 }); b.under(f || null); } },
  fern: b => { for (let i = 0; i < 7; i++) { const a = i / 7 * TAU; for (let k = 0; k < 5; k++) { const t = (k + 1) / 5, r = Math.sin(t * 1.4) * 0.26, y = 0.05 + Math.sin(t * 2.2) * 0.26, w = 0.075 * (1.15 - t); b.at(Math.sin(a) * r, y, Math.cos(a) * r, 0.5 - t * 1.3, a, 0).slab([[-w, 0], [0, -0.03], [w, 0], [0, 0.045]].map(z => [z[0], z[1]]), 0.004, k % 2 ? '#5a8a30' : '#7aa03c', M.LEAF); } } },
  cap: b => { for (const [x, z, h, r] of [[0, 0, 0.13, 0.075], [0.09, 0.05, 0.085, 0.05], [-0.06, 0.08, 0.07, 0.042]]) { b.at(x, h / 2, z).cyl(0.02, 0.015, h, 7, '#f0e6d4', M.PAINT, { bev: 0.003 }); b.at(x, h, z).lathe([[0.012, -0.012], [r, -0.006], [r * 0.92, r * 0.3], [r * 0.5, r * 0.62], [0, r * 0.72]], 10, '#c8402c', M.PAINT); for (let i = 0; i < 6; i++) { const a = i * 2.4, k = 0.3 + (i % 3) * 0.24; b.at(x + Math.sin(a) * r * k, h + r * (0.7 - k * k * 0.62), z + Math.cos(a) * r * k).ball(r * 0.11, '#f8f0e4', M.PAINT, { sides: 5, n: 3 }); } } },
};
export class Ages {
  constructor(sim) {
    this.sim = sim; const V = sim.village, small = sim.mobile, n = small ? 130 : 260, K = Object.keys(KINDS); for (const k of K) V.batch('age-' + k, Math.ceil(n / K.length) + 2, KINDS[k], 9);
    this.list = Array.from({ length: n }, (_, i) => { const b = V.B['age-' + K[i % K.length]]; return { b, s: b.slot(), k: K[i % K.length], t: -1e9, live: 0, on: false, p: V3(), yaw: rand() * TAU, z: 1 }; }); this.at = 0; this.dt = 0;
  }
  /** One of them starts to grow where the clock now stands. */
  sow(a, t) {
    const S = this.sim, T = S.terrain, F = S.focus; const r = 1.6 + Math.pow(rand(), 0.6) * (this.wave || 40), an = rand() * TAU; let x = F.x + Math.cos(an) * r, z = F.z + Math.sin(an) * r; const c = (this.beds ||= {})[a.k]; if (a.k !== 'cap' && c && c.n > 0) { c.n--; x = c.x + (rand() + rand() - 1) * 1.5; z = c.z + (rand() + rand() - 1) * 1.5; } else if (a.k !== 'cap') this.beds[a.k] = { x, z, n: 7 }; if (a.k === 'cap' && this.ring && rand() < 0.8) { const q2 = this.ring, u = q2.n++ / 9 * TAU; x = q2.x + Math.cos(u) * q2.r; z = q2.z + Math.sin(u) * q2.r; if (q2.n > 8) this.ring = null; } else if (a.k === 'cap') this.ring = { x, z, r: 1 + rand() * 1.4, n: 0 };
    if (T.depth(x, z) > -0.1 || T.slope(x, z) < 0.8 || T.pathDist(x, z) < 1.2 && a.k !== 'cap') return; const B = T.biome(x, z); if (B[3] > 0.4 || B[1] > 0.6 && a.k !== 'poppy' || S.earth.bare?.(x, z) > 0.3) return; for (const o of S.obstacles) if (Math.hypot(o[0] - x, o[1] - z) < (o[2] || 1) + 0.3) return;
    a.p.set(x, T.height(x, z) - 0.01, z); a.t = t; a.live = 70 + rand() * 260; a.z = 1.15 + rand() * 0.95; a.yaw = rand() * TAU; a.on = true; if (a.p.distanceTo(F) < 14 && rand() < 0.5) S.fx.emit(PT.CHRONO, a.p, V3(0, 0.7, 0), 1.2, 0.03);
  }
  tick(dt) {
    const S = this.sim, C = S.clock, fast = C.rate > 6, t = C.t; if (fast) { this.due = (this.due || 0) + dt * Math.min(130, 40 + C.rate * 1.2); this.wave = Math.min(40, (this.wave || 2) + dt * 11); while (this.due > 1) { this.due--; const a = this.list[this.at++ % this.list.length]; if (!a.on) this.sow(a, t); } this.shed(dt); } else this.wave = 2;
    for (const a of this.list) { if (!a.on) continue; const u = t - a.t; if (u < 0 || u > a.live + 45 || C.rate > 0 && a.p.distanceToSquared(S.focus) > 8100) { a.on = false; a.b.hide(a.s); continue; } const g = smooth(0, 22, u) * (1 + 0.12 * Math.exp(-((u - 24) ** 2) / 30)), w = clamp((u - a.live) / 45), wind = Math.sin(S.time * 1.7 + a.p.x * 0.6 + a.p.z * 0.4) * 0.05; if (!fast && C.rate === 1 && g > 0.99 && w === 0 && (this.q + a.s) % 3) continue; m.compose(a.p, q.setFromEuler(e.set(wind + w * 1.1, a.yaw, wind * 0.6 + w * 0.5)), s.set(a.z * (0.35 + 0.65 * g) * Math.min(1, g * 4), a.z * g * (1 - w * 0.75), a.z * (0.35 + 0.65 * g) * Math.min(1, g * 4))); a.b.set(a.s, m, 0.3 + (a.yaw * 0.1) % 0.4); } this.q = (this.q || 0) + 1;
  }
  /** The years go through the crowns. */
  shed(dt) { const S = this.sim, F = S.focus; this.lt = (this.lt || 0) - dt; if (this.lt > 0) return; this.lt = 0.05; const x = F.x + (rand() - 0.5) * 60, z = F.z + (rand() - 0.5) * 60; let t = null; S.veg.near(x, z, 12, o => { if (!t && o.type === 'tree' && o.alive && !o.felled && !o.soft) t = o; }); if (!t) return; for (let i = 0; i < 5; i++) { const a = rand() * TAU, r = t.H * 0.26 * rand(); S.fx.emit(PT.LEAF, p.set(t.x + Math.cos(a) * r, (t.y ?? F.y) + t.H * (0.45 + rand() * 0.45), t.z + Math.sin(a) * r), V3((rand() - 0.5) * 2, -0.4 - rand(), (rand() - 0.5) * 2), 5, 0.13 + rand() * 0.07, rand() * 0.8); } }
}
