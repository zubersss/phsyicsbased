// Textures made at start-up: uneven tone for large surfaces, a noise table, and foliage.
import * as THREE from 'three';
import { rng, TAU, clamp } from '../core/util.js';
import { image } from './materials.js';

const canvas = (w, h = w) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d', { willReadFrequently: true })]; };

/** R uneven tone, GB its slope, A a second independent tone: the irregularity that keeps large surfaces from looking stamped. */
export function strokeTexture(size = 512) {
  const r = rng(7), layer = (base, gain) => {
    const o = new Float32Array(size * size); let sum = 0; for (let f = base, a = 1; f <= size / 2; f *= 2, a *= gain) {
      const g = Float32Array.from({ length: f * f }, () => r() * 2 - 1), k = f / size; sum += a * a; const S = new Float32Array(size), I = new Int32Array(size); for (let x = 0; x < size; x++) { const t = x * k, i = Math.floor(t), q = t - i; I[x] = i; S[x] = q * q * (3 - 2 * q); }
      for (let y = 0; y < size; y++) { const y0 = I[y] * f, y1 = ((I[y] + 1) % f) * f, v = S[y]; for (let x = 0; x < size; x++) { const x0 = I[x], x1 = (x0 + 1) % f, u = S[x]; o[y * size + x] += a * ((g[y0 + x0] * (1 - u) + g[y0 + x1] * u) * (1 - v) + (g[y1 + x0] * (1 - u) + g[y1 + x1] * u) * v); } }
    } const n = 0.42 / Math.sqrt(sum * 0.14); return o.map(v => clamp(0.5 + v * n * 0.42, 0, 1));
  };
  const a = layer(6, 0.74), b = layer(8, 0.66), out = new Uint8Array(size * size * 4), at = (x, y) => a[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const i = y * size + x, o = i * 4; out[o] = a[i] * 255; out[o + 1] = clamp(128 + (at(x - 1, y) - at(x + 1, y)) * 230, 0, 255); out[o + 2] = clamp(128 + (at(x, y - 1) - at(x, y + 1)) * 230, 0, 255); out[o + 3] = b[i] * 255; }
  const t = new THREE.DataTexture(out, size, size); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

export const TILE = { MAPLE: 0, ASPEN: 1, BOUGH: 2, TIP: 3, FERN: 4, BUSH: 5, FIREWEED: 6, UMBEL: 7, LEAF: 8, DAISY: 9, TWIG: 10, MAPLE2: 11, MOSS: 12, FROND: 13, REED: 14, BROM: 15 };
/** 4 x 4 atlas. R brightness, G hue shift, B 1 for twigs, A coverage. */
export async function leafAtlas(T = 512) {
  const S = T * 4, [c, g] = canvas(S), r = rng(33);
  const col = (tone, hue, wood = 0) => `rgb(${tone | 0},${hue | 0},${wood ? 255 : 0})`;
  const tile = (i, fn) => { g.save(); g.beginPath(); g.rect((i % 4) * T, (i >> 2) * T, T, T); g.clip(); g.translate((i % 4) * T, (i >> 2) * T); g.scale(T / 256, T / 256); fn(); g.restore(); };
  const lobed = (x, y, s, a, tone, hue, lobes = 5) => { g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = col(tone, hue); g.beginPath(); for (let k = 0; k <= 40; k++) { const t = k / 40 * TAU, q = s * (0.72 + 0.28 * Math.cos(t * lobes)) * (1 + 0.12 * Math.sin(t * 3 + a)); g.lineTo(Math.cos(t) * q, Math.sin(t) * q * 0.86); } g.fill(); g.fillStyle = col(Math.min(255, tone + 34), hue); g.globalAlpha = 0.6; g.beginPath(); g.ellipse(-s * 0.15, -s * 0.2, s * 0.5, s * 0.3, 0.5, 0, TAU); g.fill(); g.restore(); };
  const drop = (x, y, l, w, a, tone, hue) => { g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = col(tone, hue); g.beginPath(); g.moveTo(-l, 0); g.quadraticCurveTo(-l * 0.1, -w * 1.5, l, 0); g.quadraticCurveTo(-l * 0.1, w * 1.5, -l, 0); g.fill(); g.fillStyle = col(Math.min(255, tone + 40), hue); g.globalAlpha = 0.5; g.beginPath(); g.moveTo(-l, 0); g.quadraticCurveTo(-l * 0.1, -w * 1.5, l, 0); g.fill(); g.restore(); };
  const line = (x0, y0, x1, y1, w, st) => { g.strokeStyle = st; g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); };
  const cluster = (n, size, fn) => { for (let i = 0; i < n; i++) { const a = r() * TAU, d = Math.sqrt(r()) * (118 - size), x = 128 + Math.cos(a) * d, y = 128 + Math.sin(a) * d; fn(x, y, 0.35 + 0.65 * (i / n)); } };
  for (const t of [TILE.MAPLE, TILE.MAPLE2]) tile(t, () => { for (let k = 0; k < 6; k++) { const a = r() * TAU; line(128, 128, 128 + Math.cos(a) * 90, 128 + Math.sin(a) * 90, 3, col(60, 128, 1)); } cluster(t ? 26 : 34, 24, (x, y, q) => lobed(x, y, r.range(14, 24), r() * TAU, 90 + q * 150, 60 + r() * 136)); });
  tile(TILE.ASPEN, () => { for (let k = 0; k < 5; k++) { const a = r() * TAU; line(128, 128, 128 + Math.cos(a) * 96, 128 + Math.sin(a) * 96, 3, col(70, 128, 1)); } cluster(40, 18, (x, y, q) => drop(x, y, r.range(15, 21), r.range(9, 12), r() * TAU, 90 + q * 140, 70 + r() * 120)); });
  tile(TILE.BUSH, () => cluster(74, 13, (x, y, q) => drop(x, y, r.range(9, 15), r.range(4, 7), r() * TAU, 80 + q * 150, 70 + r() * 120)));
  // A conifer bough seen from above: root at the left edge, feathered fingers narrowing to a tip.
  tile(TILE.BOUGH, () => {
    line(0, 128, 236, 128, 7, col(50, 128, 1));
    for (let pass = 0; pass < 3; pass++) for (let i = 0; i < 24; i++) { const t = i / 24, x = 6 + t * 218, side = i & 1 ? 1 : -1, L = (18 + 104 * Math.pow(1 - t, 0.75) * smoothUp(t)) * r.range(0.72, 1), a = side * (0.95 - t * 0.35 + r.range(-0.12, 0.12)), ex = x + Math.cos(a) * L, ey = 128 + Math.sin(a) * L;
      for (let k = 0; k < 13; k++) { const q = k / 12, px = x + (ex - x) * q, py = 128 + (ey - 128) * q, nl = 15 * (1 - q * 0.45); for (const s of [-1, 1]) line(px, py, px + Math.cos(a + s * 0.62) * nl, py + Math.sin(a + s * 0.62) * nl, 3.3, col(70 + pass * 52 + r() * 40, 90 + r() * 70)); } }
    for (let k = 0; k < 14; k++) line(214 + k * 1.6, 128, 224 + k * 2, 128 + (k & 1 ? 1 : -1) * (15 - k * 0.8), 4, col(190, 128));
  });
  tile(TILE.TIP, () => { line(128, 250, 128, 20, 5, col(50, 128, 1)); for (let i = 0; i < 70; i++) { const t = i / 70, y = 248 - t * 236, L = 12 + 76 * (1 - t), s = i & 1 ? 1 : -1; for (let k = 0; k < 3; k++) line(128, y, 128 + s * L * r.range(0.6, 1), y + 14 - L * 0.22 + r.range(-8, 8), 5, col(90 + k * 45 + r() * 30, 90 + r() * 70)); } });
  tile(TILE.FERN, () => { for (let f = 0; f < 5; f++) { const a = -Math.PI / 2 + (f - 2) * 0.42; for (let k = 0; k < 24; k++) { const t = k / 24, bend = (f - 2) * 0.35 * t, x = 128 + Math.cos(a + bend) * t * 210, y = 250 + Math.sin(a + bend) * t * 210, L = 34 * Math.sin(Math.PI * (0.12 + t * 0.86)); for (const s of [-1, 1]) drop(x + Math.cos(a + s * 1.15) * L * 0.5, y + Math.sin(a + s * 1.15) * L * 0.5, L * 0.55, 5, a + s * 1.15, 110 + t * 110, 100 + r() * 60); } } });
  tile(TILE.FIREWEED, () => { line(128, 256, 128, 40, 5, col(90, 60, 1)); for (let i = 0; i < 26; i++) { const y = 250 - i * 4, s = i & 1 ? 1 : -1; drop(128 + s * 26, y, 26, 5, s * -0.5, 90, 0); } for (let i = 0; i < 90; i++) { const t = i / 90, y = 158 - t * 140; g.fillStyle = col(150 + r() * 105, 255); g.beginPath(); g.ellipse(128 + r.range(-1, 1) * 34 * (1 - t), y, 10 - t * 5, 8 - t * 4, r() * 3, 0, TAU); g.fill(); } });
  tile(TILE.UMBEL, () => { line(128, 256, 128, 96, 5, col(90, 60, 1)); for (let i = 0; i < 9; i++) { const a = -Math.PI / 2 + (i - 4) * 0.3, x = 128 + Math.cos(a) * 88, y = 118 + Math.sin(a) * 66; line(128, 130, x, y, 3, col(100, 60, 1)); for (let k = 0; k < 9; k++) { g.fillStyle = col(210 + r() * 45, 255); g.beginPath(); g.ellipse(x + r.range(-17, 17), y + r.range(-10, 10), 7, 6, 0, 0, TAU); g.fill(); } } });
  tile(TILE.DAISY, () => { for (const [x, y, s] of [[90, 80, 1], [168, 110, 0.85], [122, 158, 0.7]]) { line(x, y, 128, 256, 4, col(90, 60, 1)); for (let k = 0; k < 9; k++) drop(x + Math.cos(k * TAU / 9) * 21 * s, y + Math.sin(k * TAU / 9) * 17 * s, 19 * s, 7 * s, Math.atan2(Math.sin(k * TAU / 9) * 17, Math.cos(k * TAU / 9) * 21), 225 + r() * 30, 255); g.fillStyle = col(200, 160); g.beginPath(); g.arc(x, y, 9 * s, 0, TAU); g.fill(); } });
  tile(TILE.LEAF, () => { lobed(128, 128, 92, 0.3, 190, 128); line(128, 128, 210, 190, 8, col(120, 128, 1)); });
  tile(TILE.TWIG, () => { const br = (x, y, a, l, w) => { if (l < 9) return; const ex = x + Math.cos(a) * l, ey = y + Math.sin(a) * l; line(x, y, ex, ey, w, col(120, 128, 1)); br(ex, ey, a + r.range(0.2, 0.7), l * 0.72, w * 0.7); br(ex, ey, a - r.range(0.2, 0.7), l * 0.68, w * 0.7); }; br(128, 252, -Math.PI / 2, 62, 9); });
  // hanging moss: ragged strands that thin toward the bottom
  tile(TILE.MOSS, () => { for (let i = 0; i < 46; i++) { const x = r.range(18, 238), L = r.range(70, 244) * (1 - Math.abs(x - 128) / 260); let px = x, py = 0; for (let k = 0; k < 12; k++) { const nx = px + r.range(-6, 6), ny = py + L / 12; line(px, py, nx, ny, 7.5 * (1 - k / 13), col(96 + r() * 120, 90 + r() * 70)); if (k > 1 && r() < 0.6) line(px, py, px + r.range(-14, 14), py + 15, 3.4, col(120 + r() * 100, 90 + r() * 80)); px = nx; py = ny; } } });
  // one long feathered frond, root at the left edge
  tile(TILE.FROND, () => { line(0, 128, 244, 128, 7, col(120, 110, 1)); for (let i = 0; i < 15; i++) { const t = i / 15, x = 10 + t * 226, L = 112 * Math.pow(Math.sin(Math.PI * (0.13 + t * 0.84)), 0.8); for (const s of [-1, 1]) { const a = s * (1.12 - t * 0.55); drop(x + Math.cos(a) * L * 0.5, 128 + Math.sin(a) * L * 0.5, L * 0.53, 4.6, a, 70 + r() * 90 + t * 40, 60 + r() * 90); } } });
  // cattails and sword leaves
  tile(TILE.REED, () => { for (let i = 0; i < 26; i++) { const x = r.range(70, 186), a = (x - 128) / 150 + r.range(-0.1, 0.1), L = r.range(120, 236); let px = x, py = 256, an = -Math.PI / 2 + a * 0.6; for (let k = 0; k < 9; k++) { an += a * 0.08; const nx = px + Math.cos(an) * L / 9, ny = py + Math.sin(an) * L / 9; line(px, py, nx, ny, 9 * (1 - k / 10), col(84 + k * 13 + r() * 40, 70 + r() * 90)); px = nx; py = ny; } } for (const [x, y] of [[104, 40], [140, 20], [168, 58]]) { line(x, 256, x, y - 16, 4, col(130, 90)); g.fillStyle = col(96, 128, 1); g.beginPath(); g.ellipse(x, y + 20, 8, 27, 0, 0, TAU); g.fill(); } });
  // a bromeliad: sword leaves with a burning spike
  tile(TILE.BROM, () => { for (let i = 0; i < 18; i++) { const a = -Math.PI / 2 + (i / 17 - 0.5) * 2.7, L = r.range(80, 120); drop(128 + Math.cos(a) * L * 0.5, 236 + Math.sin(a) * L * 0.5, L * 0.55, 10, a, 80 + r() * 80, 0); } for (let k = 0; k < 15; k++) for (const s of [-1, 1]) { const y = 196 - k * 11, a = -Math.PI / 2 + s * (0.95 - k * 0.045); drop(128 + Math.cos(a) * 16, y + Math.sin(a) * 16, 22 - k * 0.7, 6, a, 175 + r() * 80, 255); } });
  const px = g.getImageData(0, 0, S, S).data, out = new Uint8Array(px.length), nor = new Uint8Array(px.length).fill(128);
  for (let i = 0; i < px.length; i += 4) { const a = px[i + 3]; out[i] = a > 20 ? px[i] : 150; out[i + 1] = a > 20 ? px[i + 1] : 128; out[i + 2] = a > 20 ? px[i + 2] : 0; out[i + 3] = a; }
  // the leaves modelled in Blender (tools/blender/foliage.py) replace the drawn ones wherever both exist
  try {
    const [la, lb] = await Promise.all(['assets/leaf-a.jpg', 'assets/leaf-b.jpg'].map(image)), grab = im => { g.globalCompositeOperation = 'copy'; g.drawImage(im, 0, 0, S, S); return g.getImageData(0, 0, S, S).data; }, A = grab(la).slice(), B = grab(lb);
    for (const i of [TILE.MAPLE, TILE.MAPLE2, TILE.ASPEN, TILE.BUSH, TILE.BOUGH, TILE.TIP, TILE.FERN, TILE.FROND, TILE.LEAF]) for (let y = (i >> 2) * T; y < ((i >> 2) + 1) * T; y++) for (let x = (i % 4) * T, o = (y * S + x) * 4; x < (i % 4 + 1) * T; x++, o += 4) { out[o] = A[o]; out[o + 1] = A[o + 1]; out[o + 2] = A[o + 2] > 128 ? 255 : 0; out[o + 3] = B[o + 2]; nor[o] = B[o]; nor[o + 1] = B[o + 1]; }
  } catch (e) { console.warn('Leaf sheets could not be loaded; drawn leaves are used instead.', e); }
  const tex = d => { const t = new THREE.DataTexture(d, S, S); t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t; };
  return [tex(out), tex(nor)];
}
const smoothUp = t => Math.min(1, 0.45 + t * 2.4);

/** Tiling cloud noise volume (inverted Worley over Perlin-like value noise). */
export function volumeNoise(n = 40) {
  const r = rng(11), d = new Uint8Array(n * n * n), cells = c => { const p = []; for (let i = 0; i < c * c * c; i++) p.push(r(), r(), r()); return p; };
  const W = [[4, cells(4)], [8, cells(8)]], val = c => { const g = new Float32Array(c * c * c).map(() => r()); return (x, y, z) => { const f = v => { const i = Math.floor(v), t = v - i; return [((i % c) + c) % c, (((i + 1) % c) + c) % c, t * t * (3 - 2 * t)]; }, [x0, x1, u] = f(x * c), [y0, y1, v] = f(y * c), [z0, z1, w] = f(z * c), a = (i, j, k) => g[(k * c + j) * c + i], m = (p, q, t) => p + (q - p) * t; return m(m(m(a(x0, y0, z0), a(x1, y0, z0), u), m(a(x0, y1, z0), a(x1, y1, z0), u), v), m(m(a(x0, y0, z1), a(x1, y0, z1), u), m(a(x0, y1, z1), a(x1, y1, z1), u), v), w); }; };
  const v1 = val(5), v2 = val(10);
  for (let z = 0, i = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++, i++) {
    let s = 0, am = 0.65;
    for (const [c, p] of W) {
      const X = x / n * c, Y = y / n * c, Z = z / n * c, xi = X | 0, yi = Y | 0, zi = Z | 0; let m = 9;
      for (let k = -1; k < 2; k++) for (let j = -1; j < 2; j++) for (let q = -1; q < 2; q++) { const a = (xi + q + c) % c, b = (yi + j + c) % c, e = (zi + k + c) % c, h = ((e * c + b) * c + a) * 3, dx = xi + q + p[h] - X, dy = yi + j + p[h + 1] - Y, dz = zi + k + p[h + 2] - Z; m = Math.min(m, dx * dx + dy * dy + dz * dz); }
      s += am * clamp(1 - Math.sqrt(m)); am = 0.35;
    }
    d[i] = clamp((s * 0.62 + (v1(x / n, y / n, z / n) * 0.65 + v2(x / n, y / n, z / n) * 0.35) * 0.5) * 1.12 - 0.05) * 255;
  }
  const t = new THREE.Data3DTexture(d, n, n, n); t.format = THREE.RedFormat; t.type = THREE.UnsignedByteType; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true;
  return t;
}

/** 256 x 256 random lattice for value noise. G is R shifted by one slice, so the same table does 3D. */
export function noiseTable() {
  const n = 256, r = rng(1337), v = Float32Array.from({ length: n * n }, () => r()), d = new Uint16Array(n * n * 2); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = (y * n + x) * 2; d[i] = THREE.DataUtils.toHalfFloat(v[y * n + x]); d[i + 1] = THREE.DataUtils.toHalfFloat(v[((y + 17) % n) * n + (x + 37) % n]); }
  const t = new THREE.DataTexture(d, n, n, THREE.RGFormat, THREE.HalfFloatType); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}
