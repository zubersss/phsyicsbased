// Numbers kept in plain grey pictures: small, checked, and read back exactly (no canvas, which may change them).

/** Read an 8-bit grey picture written by pack(). */
export async function unpack(buf) {
  const v = new DataView(buf), u = new Uint8Array(buf), parts = []; let w = 0, h = 0; for (let o = 8; o < u.length;) { const n = v.getUint32(o), t = String.fromCharCode(u[o + 4], u[o + 5], u[o + 6], u[o + 7]); if (t === 'IHDR') { w = v.getUint32(o + 8); h = v.getUint32(o + 12); } else if (t === 'IDAT') parts.push(u.subarray(o + 8, o + 8 + n)); o += n + 12; }
  const raw = new Uint8Array(await new Response(new Blob(parts).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer()), out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) { const s = y * (w + 1), f = raw[s], d = y * w; if (f === 0) out.set(raw.subarray(s + 1, s + 1 + w), d); else for (let x = 0; x < w; x++) { const a = x ? out[d + x - 1] : 0, b = y ? out[d + x - w] : 0, c = x && y ? out[d + x - w - 1] : 0; let p; if (f === 1) p = a; else if (f === 2) p = b; else if (f === 3) p = (a + b) >> 1; else { const e = a + b - c, A = Math.abs(e - a), B = Math.abs(e - b), C = Math.abs(e - c); p = A <= B && A <= C ? a : B <= C ? b : c; } out[d + x] = raw[s + 1 + x] + p; } }
  return { w, h, data: out };
}
/** A grid of whole numbers (0 to 65535), n across: each is kept as how far it lies from what its neighbours suggest, high bytes above low bytes. */
export function unweave(d, n, out) { const m = n * n; for (let y = 0, i = 0; y < n; y++) for (let x = 0; x < n; x++, i++) { const z = d[i] << 8 | d[m + i], e = (z >> 1) ^ -(z & 1), a = x ? out[i - 1] : 0, b = y ? out[i - n] : 0, c = x && y ? out[i - n - 1] : 0; out[i] = a + (x || y ? (x && y ? b - c : b) : 0) + e; } return out; }
