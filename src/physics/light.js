// Falling without the solver. The solver tries every body against everything round it, and what a hundred things
// at once cost there no phone can pay. A body may instead fall as a light one: a few small balls that feel the
// ground, the water, the fields and the face of the cut they came off, and nothing else. It slides, topples, rolls
// and comes to rest like the others, at a twentieth of the price. What has come to rest costs nothing at all.
import * as THREE from 'three';
import { V3, clamp, rand } from '../core/util.js';

const G = V3(), W = V3(), I = new Float64Array(9), C = new Float64Array(9), _q = new THREE.Quaternion(), _a = V3(), E = 0.8;
// the thing in hand: how fast it goes and turns
let vx = 0, vy = 0, vz = 0, wx = 0, wy = 0, wz = 0, hard = 0;

/** The frame of a body and its unwillingness to turn, in the world: C holds the frame, I what a push does to its spin. */
function frame(q, k) {
  const x = q.x, y = q.y, z = q.z, w = q.w, x2 = x + x, y2 = y + y, z2 = z + z, xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2;
  C[0] = 1 - yy - zz; C[1] = xy + wz; C[2] = xz - wy; C[3] = xy - wz; C[4] = 1 - xx - zz; C[5] = yz + wx; C[6] = xz + wy; C[7] = yz - wx; C[8] = 1 - xx - yy;
  const a = k[0], b = k[1], c = k[2]; I[0] = a * C[0] * C[0] + b * C[3] * C[3] + c * C[6] * C[6]; I[4] = a * C[1] * C[1] + b * C[4] * C[4] + c * C[7] * C[7]; I[8] = a * C[2] * C[2] + b * C[5] * C[5] + c * C[8] * C[8]; I[1] = I[3] = a * C[0] * C[1] + b * C[3] * C[4] + c * C[6] * C[7]; I[2] = I[6] = a * C[0] * C[2] + b * C[3] * C[5] + c * C[6] * C[8]; I[5] = I[7] = a * C[1] * C[2] + b * C[4] * C[5] + c * C[7] * C[8];
}
/** How much a push at c along d moves that very spot. */
function give(cx, cy, cz, dx, dy, dz) { const x = cy * dz - cz * dy, y = cz * dx - cx * dz, z = cx * dy - cy * dx; return 1 + x * (I[0] * x + I[1] * y + I[2] * z) + y * (I[3] * x + I[4] * y + I[5] * z) + z * (I[6] * x + I[7] * y + I[8] * z); }
function push(cx, cy, cz, dx, dy, dz, j) { vx += dx * j; vy += dy * j; vz += dz * j; const x = cy * dz - cz * dy, y = cz * dx - cx * dz, z = cx * dy - cy * dx; wx += (I[0] * x + I[1] * y + I[2] * z) * j; wy += (I[3] * x + I[4] * y + I[5] * z) * j; wz += (I[6] * x + I[7] * y + I[8] * z) * j; }
/** It touches something with the normal n at c, seen from its middle; mu: how rough that is. */
function touch(cx, cy, cz, nx, ny, nz, mu) {
  const vn = (vx + wy * cz - wz * cy) * nx + (vy + wz * cx - wx * cz) * ny + (vz + wx * cy - wy * cx) * nz; if (vn >= 0) return; if (-vn > hard) hard = -vn; const j = -vn * (vn < -3 ? 1.1 : 1) / give(cx, cy, cz, nx, ny, nz); push(cx, cy, cz, nx, ny, nz, j);
  let x = vx + wy * cz - wz * cy, y = vy + wz * cx - wx * cz, z = vz + wx * cy - wy * cx; const un = x * nx + y * ny + z * nz; x -= nx * un; y -= ny * un; z -= nz * un; const t = Math.sqrt(x * x + y * y + z * z); if (t < 1e-4) return; x /= t; y /= t; z /= t; push(cx, cy, cz, x, y, z, -Math.min(mu * j, t / give(cx, cy, cz, x, y, z)));
}
/** One step. l: p, q, v, w; pts: balls x, y, z, r in its own frame; k: how readily it turns about each of its axes; B: how far it reaches; air: how much the wind has to hold on to; float: above 1 it swims.
 *  While `slide` is set it goes down its cut and nowhere else; then the `bed`, the face it came off, still holds up what lies over it. Later the bed is whatever solid thing Physics.beneath finds below: that one is rough (mu), and it may lie there for good. */
export function fall(l, dt, F, T) {
  if (l.lie > 1.2 && !l.slide && l.v.lengthSq() < 0.7) { l.owed = (l.owed || 0) + dt; if (l.owed < 0.03) return; dt = Math.min(0.05, l.owed); l.owed = 0; } // what has all but come to rest is looked at every other step
  const { p, q, v, w } = l, on = F.list.length > 0 && F.near(p); let h = dt, g = 1, gx = 0, gy = 0, gz = 0; if (on) { h *= l.ts = Math.max(0.015, F.timeAt(p)); g = F.accelAt(p, G); gx = G.x; gy = G.y; gz = G.z; } else l.ts = 1; if (h < 1e-5) return;
  const P = l.pts, s = l.slide; if (s) {
    if (on && (g < 0.6 || gx * gx + gy * gy + gz * gz > 9)) l.slide = l.bed = null; else {
      if ((s.wait -= h) > 0) { v.set(0, 0, 0); w.set(0, 0, 0); return; } if (s.begin) { s.begin(); s.begin = null; } s.v = Math.min(18, s.v + s.a * h); const d = s.v * h; s.s += d; p.x += s.d.x * d; p.y += s.d.y * d; p.z += s.d.z * d; v.copy(s.d).multiplyScalar(s.v);
      // where the ground stands in its way it has arrived
      if (s.s > 0.3) { frame(q, l.k); for (let i = 0; i < P.length; i += 4) if (T.height(p.x + C[0] * P[i] + C[3] * P[i + 1] + C[6] * P[i + 2], p.z + C[2] * P[i] + C[5] * P[i + 1] + C[8] * P[i + 2]) + P[i + 3] > p.y + C[1] * P[i] + C[4] * P[i + 1] + C[7] * P[i + 2] + 0.25) { s.s = 1e9; break; } }
      if (s.s >= s.len) { l.slide = null; if (s.s < 1e8) { const c = (0.2 + s.v * 0.1) / Math.max(1, l.B * 0.35); w.set(s.d.z * c + (rand() - 0.5) * 0.1, (rand() - 0.5) * 0.12, -s.d.x * c + (rand() - 0.5) * 0.1); } } return; // over the edge, its front goes down first
    }
  }
  vx = v.x + gx * h; vy = v.y + (gy - 9.81 * g) * h; vz = v.z + gz * h; wx = w.x; wy = w.y; wz = w.z; let windy = 0;
  if (on) { F.windAt(p, W); const x = W.x - vx, y = W.y - vy, z = W.z - vz; windy = Math.sqrt(x * x + y * y + z * z); const k = Math.min(1, h * windy * l.air); vx += x * k; vy += y * k; vz += z * k; if (W.x * W.x + W.y * W.y + W.z * W.z > 200) { const c = h * windy * 0.25; wx += (rand() - 0.5) * c; wy += (rand() - 0.5) * c; wz += (rand() - 0.5) * c; } if (g < 0.3) { const e = Math.exp(-h * 0.6); vx *= e; vy *= e; vz *= e; } } else { const k = 1 / (1 + h * Math.sqrt(vx * vx + vy * vy + vz * vz) * l.air); vx *= k; vy *= k; vz *= k; }
  let sp = Math.sqrt(vx * vx + vy * vy + vz * vz); if (sp > 80) { const k = 80 / sp; vx *= k; vy *= k; vz *= k; sp = 80; } { const m = Math.sqrt(wx * wx + wy * wy + wz * wz), k = (1 - h * 0.3) * (m > 7 ? 7 / m : 1); wx *= k; wy *= k; wz *= k; }
  const wl = T.waterLevel(p.x, p.z), swims = wl > -50 && l.float > 1; if (wl > -50 && p.y - l.B * 0.5 < wl) { const k = Math.exp(-h * 1.7); T.flowAt(p.x, p.z, _a); const c = (1 - k) * (swims ? 1 : 0.3); vx = vx * k + _a.x * c; vy *= k; vz = vz * k + _a.z * c; wx *= k; wy *= k; wz *= k; }
  const n = sp > 14 || sp > 7 && l.near ? 2 : 1, e = h / n, bed = l.bed; let hit = 0; hard = 0;
  for (let u = 0; u < n; u++) {
    p.x += vx * e; p.y += vy * e; p.z += vz * e; const a = Math.sqrt(wx * wx + wy * wy + wz * wz); if (a > 1e-4) { _q.setFromAxisAngle(_a.set(wx / a, wy / a, wz / a), a * e); q.premultiply(_q).normalize(); } frame(q, l.k); let up = 0, off = 0; const g0 = l.B > 1.2 ? T.height(p.x, p.z) + 1.2 : 1e9; // what is well clear of the ground under it need not ask about every foot of ground
    for (let i = 0; i < P.length; i += 4) {
      const x = P[i], y = P[i + 1], z = P[i + 2], R = P[i + 3], rx = C[0] * x + C[3] * y + C[6] * z, ry = C[1] * x + C[4] * y + C[7] * z, rz = C[2] * x + C[5] * y + C[8] * z, X = p.x + rx, Y = p.y + ry, Z = p.z + rz;
      if (Y - R > g0 + 2.2 * (Math.abs(rx) + Math.abs(rz)) && !bed && Y - R > wl) continue;
      if (bed) { const dx = X - bed.x, dz = Z - bed.z; if (dx * dx + dz * dz < bed.r * bed.r) { const N = bed.n, d = bed.d + R - N.x * X - N.y * Y - N.z * Z; if (d > 0 && d < 0.9) { if (d > off) off = d; touch(rx - N.x * R, ry - N.y * R, rz - N.z * R, N.x, N.y, N.z, bed.mu || 0.03); if (bed.mu) hit++; continue; } } }
      let gy = T.height(X, Z); const top = wl - R * 1.6, swim = swims && top > gy; if (swim) gy = top; if (gy + R <= Y) continue; let nx = 0, ny = 1, nz = 0; if (!swim) { const dx = (T.height(X + E, Z) - gy) / E, dz = (T.height(X, Z + E) - gy) / E; ny = 1 / Math.sqrt(1 + dx * dx + dz * dz); nx = -dx * ny; nz = -dz * ny; } const d = (gy - Y) * ny + R; if (d <= 0) continue; hit++; if (d > up) up = d; touch(rx - nx * R, ry - ny * R, rz - nz * R, nx, ny, nz, swim ? 0.02 : 0.8);
    }
    if (up) p.y += Math.min(up, 0.5) * 0.7; if (off) p.addScaledVector(bed.n, off * 0.5);
  }
  if (bed && (!bed.mu && hit > 1 || (p.x - bed.x) ** 2 + (p.z - bed.z) ** 2 > (bed.r + l.B) ** 2)) l.bed = null; l.age += h;
  if (hit) { const k = Math.exp(-h * 1.6), o = l.lie = (l.lie || 0) + h, c = Math.exp(-h * (Math.min(3, o * 0.3) + clamp(o - 9, 0, 12) * 1.5)); wx *= k; wy *= k; wz *= k; vx *= c; vz *= c; if (hard > l.thud) l.thud = hard; } // what lies on the ground does not roll for ever, and what creeps down a steep place digs itself in
  v.set(vx, vy, vz); w.set(wx, wy, wz); const lax = 1 + Math.max(0, (l.lie || 0) - 2.5), calm = hit && g > 0.6 && (!on || W.x * W.x + W.y * W.y + W.z * W.z < 150); if (calm && vx * vx + vy * vy + vz * vz < 0.05 * lax && wx * wx + wy * wy + wz * wz < 0.02 * lax) l.rest += h; else l.rest = 0;
  // on uneven ground a thing can shiver from one foot to the other without end: if it has got nowhere for a second, it lies
  if (calm && l.lie > 3 && (l.ct = (l.ct || 0) + h) > 1) { const m = l.spot ||= new Float64Array(7), d = (p.x - m[0]) ** 2 + (p.y - m[1]) ** 2 + (p.z - m[2]) ** 2, t = Math.abs(q.x * m[3] + q.y * m[4] + q.z * m[5] + q.w * m[6]); l.ct = 0; m[0] = p.x; m[1] = p.y; m[2] = p.z; m[3] = q.x; m[4] = q.y; m[5] = q.z; m[6] = q.w; if (d < 0.03 && (t > 0.995 || l.lie > 8)) { l.rest = 1; v.set(0, 0, 0); w.set(0, 0, 0); } }
  // Wedged in a trench or across a ledge it would rock on the spot for ever: a long way travelled and nowhere got to. It is held back until it lies, and then it lies.
  const J = l.jam ||= new Float32Array(4), lies = l.lie || 0, far = 0.3 + l.B * 0.12 + Math.min(1.5, Math.max(0, lies - 8) * 0.08); if (!hit && !J[3] || g < 0.6 || windy > 12 || (p.x - J[0]) ** 2 + (p.y - J[1]) ** 2 + (p.z - J[2]) ** 2 > far * far) { J[0] = p.x; J[1] = p.y; J[2] = p.z; J[3] = 0; } else if ((J[3] += h) > 1.6 && lies > 1) { const k = J[3] > 2.6 ? 0.5 : 0.8; v.multiplyScalar(k); w.multiplyScalar(k); if (J[3] > 3.4 && hit) { v.set(0, 0, 0); w.set(0, 0, 0); l.rest = 1; J[3] = 0; } }
}
/** Time has been wound back and runs on again: what was still on its way down a cut goes on from there. */
export function resume(l) { l.rest = l.lie = 0; l.w.set(0, 0, 0); const s = l.path; l.slide = null; if (!s) return; _a.copy(l.p).sub(s.from); const d = _a.dot(s.d); if (d < s.len + l.B) l.bed = s.bed; if (d < s.len && _a.addScaledVector(s.d, -d).lengthSq() < 0.04) { s.s = Math.max(0, d); s.v = Math.max(0.2, l.v.length()); s.wait = d > 0.02 ? 0 : 0.2; l.slide = s; } }
/** The way down a cut with the normal n through `at`: `len` metres of it from p, after `wait` seconds; r: how far the face reaches round `at`. */
export function chute(p, n, at, r, len, wait, begin = null) { return { d: V3(n.x * n.y, n.y * n.y - 1, n.z * n.y).normalize(), from: p.clone(), s: 0, v: 0.2, a: 9.81 * Math.hypot(n.x, n.z) * 0.92, len, wait, begin, bed: { x: at.x, z: at.z, r, n: n.clone(), d: n.dot(at) } }; }
/** Everything a light body needs besides its place. */
export function light(o, shape, path = null) { const a = shape.pts; if (!shape.B) { shape.B = 0.05; for (let i = 0; i < a.length; i += 4) shape.B = Math.max(shape.B, Math.hypot(a[i], a[i + 1], a[i + 2]) + a[i + 3]); } return Object.assign(o, { pts: a, k: shape.k, B: shape.B, rest: 0, age: 0, lie: 0, thud: 0, ts: 1, near: true, slide: path, path, bed: path?.bed || null }); }
/** The balls of a trunk along y from -half to half, with a crown, or without. */
export function rod(half, r, crown = null) {
  const n = Math.max(0.01, half - r), L = half * half / 3 + r * r / 4, c = crown ? crown[3] ** 2 * 0.12 : 0, P = [0, -n, 0, r, 0, 0, 0, r, 0, n, 0, r * 0.7]; if (crown) { const [x, y, z, R] = crown, k = R * 0.62; P.push(x + k, y, z, R * 0.5, x - k * 0.5, y, z + k * 0.87, R * 0.5, x - k * 0.5, y, z - k * 0.87, R * 0.5); } return { pts: Float32Array.from(P), k: [1 / (L + c), 1 / Math.max(0.02, r * r * 0.5 + c), 1 / (L + c)] };
}
const WAYS = []; for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) { const m = Math.abs(x) + Math.abs(y) + Math.abs(z); if (m === 3 || m === 1) WAYS.push([x, y, z]); }
/** The points of a solid that stick out furthest, from the corners of its picture. */
export function horns(geom, scale = null) {
  const P = geom.attributes.position, a = P.array, s = 3 * Math.max(1, Math.floor(P.count / 400)), best = WAYS.map(() => [-1e9, 0]), on = new Set(); for (let i = 0; i < a.length; i += s) for (let k = 0; k < WAYS.length; k++) { const w = WAYS[k], d = a[i] * w[0] + a[i + 1] * w[1] + a[i + 2] * w[2]; if (d > best[k][0]) { best[k][0] = d; best[k][1] = i; } } for (const b of best) on.add(b[1]);
  if (!geom.boundingBox) geom.computeBoundingBox(); const b = geom.boundingBox, big = Math.max(b.max.x - b.min.x, b.max.z - b.min.z); if (big > 7) { const low = new Map(), n = big > 24 ? 5 : 4, w = 3 * Math.max(1, Math.floor(P.count / 3000)); for (let i = 0; i < a.length; i += w) { const c = Math.min(n - 1, (a[i] - b.min.x) / (b.max.x - b.min.x + 1e-6) * n | 0) + n * Math.min(n - 1, (a[i + 2] - b.min.z) / (b.max.z - b.min.z + 1e-6) * n | 0), o = low.get(c); if (o === undefined || a[i + 1] < a[o + 1]) low.set(c, i); } for (const i of low.values()) on.add(i); } // a wide slab lies on more than its corners
  const o = [], S = scale || { x: 1, y: 1, z: 1 }; for (const i of on) o.push(a[i] * S.x, a[i + 1] * S.y, a[i + 2] * S.z, 0); const x = (b.max.x - b.min.x) * S.x, y = (b.max.y - b.min.y) * S.y, z = (b.max.z - b.min.z) * S.z; return { pts: Float32Array.from(o), k: [10 / (y * y + z * z + 0.01), 10 / (x * x + z * z + 0.01), 10 / (x * x + y * y + 0.01)] };
}
