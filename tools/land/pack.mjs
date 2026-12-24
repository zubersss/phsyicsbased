// The writing side of src/core/png.js.
import zlib from 'node:zlib';
const T = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; }), crc = b => { let c = ~0; for (const v of b) c = T[(c ^ v) & 255] ^ (c >>> 8); return ~c >>> 0; };
const chunk = (t, d) => { const o = Buffer.alloc(d.length + 12); o.writeUInt32BE(d.length, 0); o.write(t, 4, 'latin1'); d.copy(o, 8); o.writeUInt32BE(crc(o.subarray(4, 8 + d.length)), 8 + d.length); return o; };
/** An 8-bit grey picture, w across. filter: 0 as is, 4 against its neighbours. */
export function pack(d, w, filter = 0) {
  const h = Math.ceil(d.length / w), raw = Buffer.alloc((w + 1) * h); for (let y = 0; y < h; y++) { raw[y * (w + 1)] = filter; for (let x = 0; x < w; x++) { const i = y * w + x, v = d[i] || 0; let p = 0; if (filter) { const a = x ? d[i - 1] : 0, b = y ? d[i - w] : 0, c = x && y ? d[i - w - 1] : 0, e = a + b - c, A = Math.abs(e - a), B = Math.abs(e - b), C = Math.abs(e - c); p = A <= B && A <= C ? a : B <= C ? b : c; } raw[y * (w + 1) + 1 + x] = v - p; } }
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw, { level: 9, memLevel: 9, strategy: zlib.constants.Z_DEFAULT_STRATEGY })), chunk('IEND', Buffer.alloc(0))]);
}
export function weave(g, n) { const m = n * n, o = new Uint8Array(m * 2); for (let y = 0, i = 0; y < n; y++) for (let x = 0; x < n; x++, i++) { const a = x ? g[i - 1] : 0, b = y ? g[i - n] : 0, c = x && y ? g[i - n - 1] : 0, e = ((g[i] - (a + b - c)) << 16) >> 16, z = ((e << 1) ^ (e >> 31)) & 65535; o[i] = z >> 8; o[m + i] = z & 255; } return o; }
