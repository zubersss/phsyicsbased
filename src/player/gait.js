// How the magus walks and runs. A step has two halves. While the foot is down it does not move: the body travels
// over it, the heel lifts late, the toes push off. While it is up it folds behind him, swings through under the
// knee and reaches out. Between a stroll and a sprint the ground time shrinks from three fifths of a step to less
// than a third, and he begins to leave the ground altogether. Everything else, hips, shoulders, arms, follows.
import { TAU, clamp, lerp, smooth } from '../core/util.js';

/** Through the points [u, value], smoothly and without overshoot. */
function along(K, u) {
  let i = 0; while (i < K.length - 2 && u > K[i + 1][0]) i++; const a = K[i], b = K[i + 1], h = b[0] - a[0], t = clamp((u - a[0]) / h), s = j => (j <= 0 || j >= K.length - 1 ? j <= 0 ? K[0][2] ?? 0 : K[K.length - 1][2] ?? 0 : slope(K, j)); const m0 = s(i), m1 = s(i + 1), t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * a[1] + (t3 - 2 * t2 + t) * h * m0 + (3 * t2 - 2 * t3) * b[1] + (t3 - t2) * h * m1;
}
function slope(K, j) { const p = K[j - 1], q = K[j], n = K[j + 1], a = (q[1] - p[1]) / (q[0] - p[0]), b = (n[1] - q[1]) / (n[0] - q[0]); return a * b <= 0 ? 0 : 2 * a * b / (a + b); }
// the foot in the air: ankle height and pitch of the foot (toes down is positive), walking and running
const WY = [[0, 0.105, 0.5], [0.22, 0.165], [0.55, 0.075], [0.82, 0.055], [1, 0.012, -0.2]], RY = [[0, 0.15, 1.2], [0.30, 0.44], [0.55, 0.36], [0.80, 0.16], [1, 0.02, -0.5]];
const WP = [[0, 0.85], [0.25, 0.95], [0.6, 0.15], [0.85, -0.28], [1, -0.26]], RP = [[0, 0.95], [0.3, 1.35], [0.62, 0.5], [0.88, -0.1], [1, -0.08]];

export class Gait {
  constructor() { /** which foot has just come down: 1 left, 2 right */ this.fall = 0; this.ph = 0; this.v = 0; this.run = 0; this.duty = 0.6; this.reach = 0.6; this.cycle = 1.4; this.feet = [{ x: 0, y: 0, p: 0, u: 0, down: true }, { x: 0, y: 0, p: 0, u: 0.5, down: true }]; }
  /** v: metres a second over the ground. */
  step(dt, v, grounded) {
    this.v = v; const r = this.run = smooth(2.0, 4.6, v), L = this.cycle = Math.min(4.9, 0.72 + 0.56 * v), S = this.reach = Math.min(0.62 * L, lerp(0.86, 1.02, r)); this.duty = S / L; this.ph = (this.ph + dt * v / L * (grounded ? 1 : 0.25)) % 1;
    for (let i = 0; i < 2; i++) {
      const f = this.feet[i], u = f.u = (this.ph + i * 0.5) % 1, a = S * lerp(0.46, 0.38, r), b = S - a, was = f.down; f.down = u < this.duty; if (f.down && !was && v > 0.5 && grounded) this.fall = i + 1; if (f.down) { const k = u / this.duty; f.x = lerp(a, -b, k); const up = smooth(0.52, 1, k); f.y = lerp(0.105, 0.15, r) * up * up; f.p = k < 0.18 ? lerp(lerp(-0.26, -0.08, r), 0, k / 0.18) : lerp(0, lerp(0.85, 0.95, r), up * up); }
      else { const k = (u - this.duty) / (1 - this.duty), e = along([[0, 0, -0.25], [0.18, 0.05 + 0.02 * r], [0.78, 1.0], [0.9, 1.05], [1, 1, -0.6]], k); f.x = lerp(-b, a, e); f.y = lerp(along(WY, k), along(RY, k), r) * lerp(clamp(v / 1.1, 0.4, 1), clamp(0.55 + v * 0.07), r); f.p = lerp(along(WP, k), along(RP, k), r); }
    }
    return this;
  }
  /** Where in its beat the body is: 0 when the left foot carries him. */
  get beat() { return this.ph - this.duty / 2; }
  /** Rise and fall of the hips, metres. Walking he is highest over the standing leg, running lowest. */
  get bob() { return Math.cos(this.beat * 2 * TAU) * lerp(0.016, -0.042, this.run) * clamp(this.v / 1.2); }
  /** Weight over the leg he stands on: 1 left, -1 right. */
  get side() { return Math.cos(this.beat * TAU); }
  /** Which leg is in front: 1 the left. A quarter of a step ahead of the weight. */
  get fore() { return Math.cos((this.ph + 0.02) * TAU); }
  /** A hand's swing, forward of its place; the arm goes with the other side's leg. `s`: 1 left, -1 right. Out: [outward, up, forward]. */
  arm(s, out) { const a = -s * Math.cos((this.ph + 0.03) * TAU), r = this.run, w = clamp(this.v / 1.3); const f = Math.max(0, a), b = Math.max(0, -a); out[0] = lerp(-0.03 * f, -0.12 * f + 0.05 * b, r) * w; out[1] = lerp(0.045 * f + 0.02 * b, 0.13 + 0.17 * f + 0.02 * b, r) * w; out[2] = lerp(0.21 * f - 0.17 * b, 0.10 + 0.21 * f - 0.29 * b, r) * w; return out; }
}
