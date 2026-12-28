// Shapes every animal once and packs the result: node --import ./tools/bake/three.mjs tools/bake/beasts.mjs
// Run it again whenever species.js, clay.js or the shapes in rig.js change.
import { writeFileSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';
import { SPECIES } from '../../src/life/species.js';
import { Sculpt } from '../../src/life/rig.js';

const oct = (x, y, z, out, o) => { const s = Math.abs(x) + Math.abs(y) + Math.abs(z); if (s < 1e-6) { out[o] = -128; out[o + 1] = 0; return; } let a = x / s, b = y / s; if (z < 0) { const t = a; a = (1 - Math.abs(b)) * (a >= 0 ? 1 : -1); b = (1 - Math.abs(t)) * (b >= 0 ? 1 : -1); } out[o] = Math.round(a * 127); out[o + 1] = Math.round(b * 127); };
const parts = []; let at = 0; const put = a => { const b = a.BYTES_PER_ELEMENT, pad = Math.ceil(at / b) * b - at; if (pad) parts.push(new Uint8Array(pad)); at += pad + a.byteLength; parts.push(new Uint8Array(a.buffer, a.byteOffset, a.byteLength)); };
function lay(S) {
  const n = S.p.length / 3, m = S.i.length, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; if (n > 65535) throw new Error('too fine'); S.p.forEach((v, i) => { lo[i % 3] = Math.min(lo[i % 3], v); hi[i % 3] = Math.max(hi[i % 3], v); }); const by = hi.map((v, i) => v - lo[i] || 1); let top = 1, fur = 1e-6; for (const v of S.c) top = Math.max(top, v); for (let i = 3; i < S.f.length; i += 4) fur = Math.max(fur, S.f[i]);
  const P = new Uint16Array(n * 3), I = new Uint16Array(m), N = new Int8Array(n * 2), C = new Uint8Array(n * 3), B = new Uint8Array(n * 4), V = new Uint8Array(n * 2), F = new Int8Array(n * 2), W = new Uint8Array(n);
  for (let j = 0; j < 3; j++) { let k = 0; for (let i = 0; i < n; i++) { const q = Math.round((S.p[i * 3 + j] - lo[j]) / by[j] * 65535); P[j * n + i] = q - k; k = q; } }
  for (let i = 0; i < n; i++) { oct(S.n[i * 3], S.n[i * 3 + 1], S.n[i * 3 + 2], N, i * 2); if (N[i * 2] === -128) N[i * 2] = 0; for (let j = 0; j < 3; j++) C[j * n + i] = Math.round(Math.sqrt(Math.max(0, S.c[i * 3 + j]) / top) * 255); B[i] = S.b[i * 4]; B[n + i] = S.b[i * 4 + 1]; B[2 * n + i] = Math.round(S.b[i * 4 + 2] * 255); B[3 * n + i] = S.b[i * 4 + 3]; V[i] = S.v[i * 2]; V[n + i] = S.v[i * 2 + 1]; oct(S.f[i * 4], S.f[i * 4 + 1], S.f[i * 4 + 2], F, i * 2); W[i] = Math.round(S.f[i * 4 + 3] / fur * 255); }
  let k = 0; for (let i = 0; i < m; i++) { let d = S.i[i] - k; if (d > 32767) d -= 65536; if (d < -32768) d += 65536; I[i] = d < 0 ? -d * 2 - 1 : d * 2; k = S.i[i]; }
  if (at % 4) { const p = 4 - at % 4; parts.push(new Uint8Array(p)); at += p; } const h = { at, n, m, lo, by, top, fur }; for (const a of [P, I, N, C, B, V, F, W]) put(a); return h;
}
const index = {}, geom = Sculpt.prototype.geom; let L; Sculpt.prototype.geom = function () { L.push(lay(this)); return geom.call(this); };
for (const k in SPECIES) { L = index[k] = []; SPECIES[k](); }
const head = Buffer.from(JSON.stringify(index)), first = Math.ceil((4 + head.length) / 4) * 4, h = Buffer.alloc(first); h.writeUInt32LE(head.length, 0); head.copy(h, 4); const raw = Buffer.concat([h, ...parts]), w = 4096, rows = Math.ceil(raw.length / w), px = Buffer.alloc(rows * (w + 1)); for (let y = 0; y < rows; y++) raw.copy(px, y * (w + 1) + 1, y * w, Math.min(raw.length, (y + 1) * w));
const bit = (t, d) => { const b = Buffer.alloc(d.length + 12); b.writeUInt32BE(d.length, 0); b.write(t, 4, 'latin1'); d.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, d.length + 8)), d.length + 8); return b; }, ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(rows, 4); ih[8] = 8;
const all = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), bit('IHDR', ih), bit('IDAT', deflateSync(px, { level: 9 })), bit('IEND', Buffer.alloc(0))]);
writeFileSync(new URL('../../assets/beasts.png', import.meta.url), all); console.log(Object.keys(index).length, 'kinds,', (at / 1e6).toFixed(1), 'MB,', (all.length / 1e6).toFixed(1), 'MB packed');
