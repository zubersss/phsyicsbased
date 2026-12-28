// The sailing ships' timber: a planked hull drawn through its ribs, a deck, masts, and sails with the wind in them.
import RAPIER from '../../vendor/rapier.js';
import { V3, TAU, linArr, lerp } from '../core/util.js';

const WOOD = 1, METAL = 3, CLOTH = 4, PANE = 5, GLOW = 7, DYED = 14, C = RAPIER.ColliderDesc;
/** L half length, B half beam, deck height, D keel depth, wl where the water stands on it. */
function hull(s, { L, B, deck, D, wl, n = 14, wood = '#7c4a2c', low = '#3c2a2c', trim = '#e8d8b0' }) {
  const ring = i => { const t = i / n * 2 - 1, w = B * (t > 0 ? Math.pow(1 - t ** 2.7, 0.62) : 1 - 0.32 * t * t), up = (t > 0 ? 0.5 : 0.72) * t * t * B * 0.42, k = t > 0.72 ? (t - 0.72) * D * 2.1 : t < -0.86 ? (-0.86 - t) * D * 1.4 : 0, x = t * L; return [V3(x, -D + k, 0), V3(x, -D * 0.62 + k * 0.5, w * 0.66), V3(x, wl, w * 0.97), V3(x + 0.02, lerp(wl, deck, 0.62) + up * 0.6, w * 1.03), V3(x + 0.04, deck + 0.42 + up, w), V3(x + 0.04, deck + 0.52 + up, w * 1.02), V3(x + 0.04, deck + 0.5 + up, w * 0.9), V3(x + 0.02, deck + up * 0.55, w * 0.88)]; };
  const cl = linArr(low), cw = linArr(wood), cd = linArr('#5e3822'), ct = linArr(trim), ci = linArr('#8e5c38'), flip = v => V3(v.x, v.y, -v.z); s.at();
  for (let i = 0; i < n; i++) { const a = ring(i), b = ring(i + 1); [cl, cl, cd, cw, ct, ct, ci].forEach((c, j) => { const m = j === 4 || j === 5 ? 0 : j < 2 ? 0 : WOOD; s.quad(a[j], b[j], b[j + 1], a[j + 1], c, m); s.quad(flip(a[j + 1]), flip(b[j + 1]), flip(b[j]), flip(a[j]), c, m); }); const p = a[7], q = b[7], f = i % 2 ? linArr('#a8784c') : linArr('#9c6e44'); s.quad(p, q, V3(q.x, q.y, 0), V3(p.x, p.y, 0), f, WOOD); s.quad(V3(p.x, p.y, 0), V3(q.x, q.y, 0), flip(q), flip(p), f, WOOD); }
  const t = ring(0); for (let j = 0; j < 7; j++) s.quad(flip(t[j]), flip(t[j + 1]), t[j + 1], t[j], j < 2 ? cl : cw, j < 2 ? 0 : WOOD); return ring;
}
/** A cloth hung by its four corners, a at the top left, round to d: it swells by `belly`. */
function sail(s, a, b, c, d, belly, col, stripe = 0, nu = 6, nv = 6) {
  s.at(); const P = (u, v) => { const t = a.clone().lerp(b, u), w = d.clone().lerp(c, u), k = Math.sin(Math.PI * Math.min(1, Math.max(0, u))) * Math.sin(Math.PI * Math.pow(v, 0.8)) + 0.25 * v * Math.sin(Math.PI * u); return t.lerp(w, v).addScaledVector(belly, k); };
  const q = linArr(col); for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const A = P(i / nu, j / nv), B = P((i + 1) / nu, j / nv), E = P((i + 1) / nu, (j + 1) / nv), F = P(i / nu, (j + 1) / nv), m = stripe && (stripe === 1 ? i % 2 : j % 3 === 1) ? DYED : CLOTH, c = m === DYED ? [1, 1, 1] : q; s.quad(A, B, E, F, c, m); s.quad(F, E, B, A, c.map(x => x * 0.86), m); }
}
const rope = (s, a, b, r = 0.022) => { const d = V3().subVectors(b, a), l = d.length(), rz = Math.acos(d.y / l), ry = Math.atan2(-d.z, -d.x); s.near(() => { const m = a.clone().lerp(b, 0.5); s.at(m.x, m.y, m.z, 0, ry, rz).cyl(r, r, l, 4, '#6a5644', 0); }); };
const lantern = (s, x, y, z, k = 1) => { s.at(x, y, z).box(0.2 * k, 0.28 * k, 0.2 * k, '#ffcf80', GLOW); for (const h of [-0.17, 0.18]) s.at(x, y + h * k, z).box(0.27 * k, 0.05 * k, 0.27 * k, '#4a3a30', METAL); };

/** A two-master. Bow towards +x. */
export function ship(s) {
  const g = { L: 7, B: 2.05, deck: 0.35, D: 2.5, wl: -0.95 }, R = hull(s, g), T = '#6e4630'; void R; s.at(0, -2.4, 0).box(11.4, 0.5, 0.2, '#33252a', WOOD); s.at(-7.05, -1.2, 0).box(0.3, 2.7, 0.14, '#4c3222', WOOD);
  s.at(-4.95, 0.98, 0).box(3.0, 1.2, 2.7, '#8a5634', WOOD, 0.04); s.at(-4.95, 1.62, 0).box(3.3, 0.12, 3.0, '#5e3a24', WOOD); for (const z of [-0.75, 0, 0.75]) { s.at(-3.43, 1.1, z).box(0.05, 0.5, 0.42, '#c8e0e8', PANE); s.at(-3.42, 1.1, z).box(0.03, 0.62, 0.05, '#e8d8b0', 0); s.at(-6.47, 1.1, z).box(0.05, 0.5, 0.42, '#c8e0e8', PANE); }
  for (const z of [-1.4, 1.4]) { s.at(-4.95, 2.15, z).box(3.2, 0.07, 0.08, '#e8d8b0', 0); for (let i = 0; i < 6; i++) s.at(-6.4 + i * 0.6, 1.9, z).box(0.06, 0.5, 0.06, '#8a5634', WOOD); } s.at(-6.55, 2.15, 0).box(0.08, 0.07, 2.8, '#e8d8b0', 0);
  s.at(-4.2, 2.05, 0, 0, 0, Math.PI / 2).torus(0.42, 0.04, '#6a3e22', WOOD, 14, 6); for (let i = 0; i < 4; i++) s.at(-4.2, 2.05, 0, i * TAU / 8, 0, 0).box(0.04, 1.02, 0.04, '#6a3e22', WOOD); s.at(-4.28, 1.85, 0).box(0.12, 0.5, 0.16, '#5e3a24', WOOD); lantern(s, -6.75, 2.65, 0, 1.4); s.at(-6.75, 2.3, 0).box(0.06, 0.5, 0.06, '#4a3a30', METAL);
  s.at(0.9, 0.55, 0).box(1.7, 0.36, 1.4, '#6e4630', WOOD); s.at(0.9, 0.75, 0).box(1.5, 0.06, 1.2, '#4c3222', WOOD); for (const [x, z] of [[-2.3, 1.1], [-2.75, 0.75], [4.2, 0.7]]) s.at(x, 0.9, z).lathe([[0, -0.45], [0.27, -0.45], [0.35, 0], [0.27, 0.45], [0, 0.45]], 10, '#8c5c38', WOOD); for (const [x, z, k] of [[-2.4, -1.0, 0.7], [-1.7, -1.15, 0.55], [2.6, -0.95, 0.6]]) s.at(x, 0.42 + k / 2, z, 0, x).box(k, k, k, '#9a6a40', WOOD);
  s.at(7.9, 1.35, 0, 0, 0, -Math.PI / 2 + 0.36).cyl(0.13, 0.06, 3.6, 8, T, WOOD); s.at(7.05, 0.7, 0).ball(0.26, '#d8a840', METAL, { sides: 8, n: 5 }); // bowsprit
  const mast = (x, h, r) => { s.at(x, h / 2 + 0.2, 0).cyl(r, r * 0.5, h, 9, T, WOOD); s.at(x, h * 0.72, 0).cyl(0.5, 0.56, 0.36, 10, '#5e3a24', WOOD); s.at(x, h + 0.25, 0).ball(0.13, '#d8a840', METAL, { sides: 6, n: 4 }); }; mast(-0.9, 11.6, 0.2); mast(3.9, 9.6, 0.17);
  const rig = (x, y0, y1, w0, w1, k, st) => { for (const [y, w] of [[y0, w0], [y1, w1]]) s.at(x + 0.16, y, 0, Math.PI / 2).cyl(0.075, 0.075, w * 2 + 0.5, 6, T, WOOD); sail(s, V3(x + 0.28, y1, -w1), V3(x + 0.28, y1, w1), V3(x + 0.3, y0 + 0.1, w0), V3(x + 0.3, y0 + 0.1, -w0), V3(k, 0, 0), '#f2e8d0', st); };
  rig(-0.9, 2.5, 7.3, 2.9, 2.4, 1.15, 1); rig(-0.9, 7.6, 10.9, 2.3, 1.6, 0.8, 0); rig(3.9, 2.3, 6.1, 2.5, 2.0, 1.0, 1); rig(3.9, 6.4, 9.1, 1.9, 1.3, 0.7, 0);
  sail(s, V3(4.15, 8.6, 0), V3(4.2, 8.55, 0), V3(9.35, 1.95, 0), V3(4.7, 1.9, 0), V3(0.1, 0, 0.75), '#f2e8d0', 0, 4, 6); sail(s, V3(-1.1, 9.9, 0), V3(-1.05, 9.9, 0), V3(-1.2, 2.8, 0), V3(-5.4, 2.9, 0), V3(0, 0, 0.7), '#f2e8d0', 2, 4, 6);
  for (const [x, h] of [[-0.9, 8.3], [3.9, 7]]) for (const z of [-1, 1]) for (const q of [-0.8, 0, 0.8]) rope(s, V3(x, h, z * 0.1), V3(x + q - 0.2, 0.8, z * 1.95)); rope(s, V3(3.9, 9.3, 0), V3(9.4, 2, 0)); rope(s, V3(-0.9, 11.4, 0), V3(3.9, 9.3, 0)); rope(s, V3(-0.9, 11.4, 0), V3(-6.6, 2.2, 0));
  sail(s, V3(-0.85, 12.6, 0), V3(-2.9, 12.45, 0.15), V3(-2.9, 11.95, 0.15), V3(-0.85, 11.85, 0), V3(0, 0, 0.18), '#ffffff', 1, 5, 2); s.at(-0.9, 12.2, 0).cyl(0.03, 0.03, 1.2, 5, T, WOOD);
}
/** A fishing smack with one tan sail. */
export function smack(s) {
  hull(s, { L: 3.7, B: 1.12, deck: 0.12, D: 1.05, wl: -0.5, n: 11, wood: '#39617a', low: '#6a2c26' }); const T = '#7a5236'; s.at(-3.72, -0.32, 0).box(0.3, 0.95, 0.07, '#4c3222', WOOD); s.at(-3.3, 0.62, 0, 0, 0, 1.35).cyl(0.035, 0.03, 1.1, 6, T, WOOD);
  s.at(0.9, 3.4, 0).cyl(0.1, 0.05, 6.8, 8, T, WOOD); s.at(-0.75, 1.0, 0.03, 0, 0, Math.PI / 2 + 0.03).cyl(0.055, 0.05, 3.5, 6, T, WOOD); s.at(-0.2, 5.45, 0.02, 0, 0, Math.PI / 2 - 0.62).cyl(0.045, 0.04, 2.7, 6, T, WOOD);
  sail(s, V3(0.78, 4.72, 0), V3(-1.25, 6.15, 0), V3(-2.4, 1.12, 0), V3(0.76, 1.08, 0), V3(0, 0, 0.62), '#b8653a', 0, 5, 6); sail(s, V3(0.98, 5.9, 0), V3(1.0, 5.9, 0), V3(4.0, 0.85, 0), V3(1.35, 0.9, 0), V3(0, 0, 0.45), '#ead9b4', 0, 4, 5); rope(s, V3(0.9, 6.3, 0), V3(4.05, 0.7, 0)); for (const z of [-1, 1]) rope(s, V3(0.9, 5.2, 0), V3(0.3, 0.4, z * 1.05));
  s.at(1.9, 0.38, 0).box(0.9, 0.5, 1.0, '#8a5634', WOOD, 0.03); s.at(1.9, 0.67, 0).box(1.05, 0.07, 1.15, '#5e3a24', WOOD); for (const z of [-0.52, 0.52]) s.at(1.9, 0.4, z).box(0.3, 0.2, 0.04, '#c8e0e8', PANE); lantern(s, 0.9, 2.1, 0.16, 0.8);
  s.at(-1.4, 0.28, 0.35).box(0.62, 0.34, 0.45, '#9a6a40', WOOD); for (let i = 0; i < 5; i++) s.at(-1.6 + i * 0.1, 0.48, 0.25 + (i % 3) * 0.1, 0, i).box(0.24, 0.05, 0.08, i % 2 ? '#a8b8c0' : '#d88a6a', METAL); s.at(-0.7, 0.26, -0.45).lathe([[0, -0.2], [0.17, -0.2], [0.2, 0.18], [0, 0.18]], 8, '#8c5c38', WOOD);
  sail(s, V3(0.88, 7.15, 0), V3(-0.1, 7.05, 0.08), V3(-0.1, 6.8, 0.08), V3(0.88, 6.75, 0), V3(0, 0, 0.08), '#ffffff', 1, 4, 1); s.at(0.9, 6.95, 0).cyl(0.02, 0.02, 0.6, 5, T, WOOD);
}
const box = (w, h, d, x, y, z, k) => C.cuboid(w / 2, h / 2, d / 2).setTranslation(x, y, z).setDensity(k), pole = (h, r, x, y) => C.cylinder(h / 2, r).setTranslation(x, y, 0).setDensity(420);
export const shipSolid = () => [box(10.6, 2.5, 3.0, -1, -1.0, 0, 215), box(2.6, 1.7, 1.7, 5.3, -0.6, 0, 215), box(3.1, 1.3, 2.8, -4.95, 1.0, 0, 120), pole(11.6, 0.18, -0.9, 6), pole(9.6, 0.15, 3.9, 5), box(0.4, 8.4, 4.8, -0.2, 6.7, 0, 9), box(0.4, 6.6, 4.0, 4.5, 5.7, 0, 9), C.cylinder(1.9, 0.09).setTranslation(7.9, 1.35, 0).setRotation({ x: 0, y: 0, z: -0.57, w: 0.82 }).setDensity(420)];
export const smackSolid = () => [box(5.6, 1.1, 1.7, -0.7, -0.4, 0, 215), box(1.4, 0.8, 1.0, 2.8, -0.25, 0, 215), box(0.95, 0.55, 1.0, 1.9, 0.42, 0, 120), pole(6.8, 0.09, 0.9, 3.4), box(2.7, 4.2, 0.2, -0.7, 3.2, 0.25, 12)];
