// Writes the still world (land, trees, rocks, buildings) to a folder for the light bake: node tools/blender/export.mjs OUT
import { createRequire } from 'node:module'; import fs from 'node:fs'; import { serve } from '../serve.mjs';
const out = process.argv[2]; fs.mkdirSync(out, { recursive: true }); const { chromium } = createRequire(import.meta.url)('playwright'), port = 5700 + (process.pid % 4000), server = await serve(port);
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), p = await b.newPage({ viewport: { width: 160, height: 90 } }); p.on('pageerror', e => console.log(e.message));
await p.goto(`http://127.0.0.1:${port}/?test&still&q=low`); await p.waitForFunction(() => window.READY || window.FAILED, null, { timeout: 90000 });
const n = await p.evaluate(() => {
  const g = window.game, T = g.terrain, files = window.FILES = {}, list = [], add = (k, a) => { files[k] = a; return k; };
  const geom = (k, q, inst, kind, keep = 1) => { if (!inst.length) return; const P = q.attributes.position, ix = q.index ? Uint32Array.from(q.index.array) : Uint32Array.from({ length: P.count }, (_, i) => i), c = q.attributes.aCol; add(k + '.pos', Float32Array.from(P.array)); add(k + '.idx', ix); if (c) add(k + '.col', Float32Array.from(c.array)); add(k + '.mat', Float32Array.from(inst.flat())); list.push({ k, kind, keep, col: !!c, n: inst.length }); };
  const rows = e => [e[0], e[4], e[8], e[12], e[1], e[5], e[9], e[13], e[2], e[6], e[10], e[14]];
  g.veg.species.forEach((sp, i) => { const at = g.veg.items.filter(t => t.sp === i && t.alive); geom('wood' + i, sp.wood[1], at.map(t => rows(t.m.elements)), 'wood'); if (sp.leaves) geom('leaf' + i, sp.leaves[2], at.map(t => rows(t.m.elements)), /oak|aspen/.test(at[0]?.kind) ? 'autumn' : 'leaf', .55); });
  g.veg.rockTypes.forEach((r, i) => geom('rock' + i, r.lods[1].gs[0], g.veg.rocks.filter(t => t.ty === i && t.alive).map(t => rows(t.m.elements)), 'rock'));
  const V = g.village; for (const k in V.B) { const q = V.B[k], a = q.buf.array, inst = []; for (let s = 0; s < q.max; s++) if (a[s * 16] || a[s * 16 + 1] || a[s * 16 + 2]) inst.push([...a.slice(s * 16, s * 16 + 12)]); geom('prop' + list.length, q.geom, inst, 'prop'); }
  add('height', T.h); add('level', T.water); const S = 512, gl = g.R.gl || g.R.renderer, px = new Uint8Array(2048 * 2048 * 4); (g.R.renderer || g.R.three || gl).readRenderTargetPixels(g.grass.map, 0, 0, 2048, 2048, px);
  const c = new Uint8Array(S * S * 3); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) for (let j = 0; j < 3; j++) c[(y * S + x) * 3 + j] = px[(y * 4 * 2048 + x * 4) * 4 + j]; add('ground', c);
  files.meta = new TextEncoder().encode(JSON.stringify({ list, N: Math.sqrt(T.h.length), world: 800 })); return Object.fromEntries(Object.entries(files).map(([k, a]) => [k, a.byteLength]));
});
let sum = 0; for (const [k, len] of Object.entries(n)) { const parts = []; for (let o = 0; o < len; o += 3e6) parts.push(Buffer.from(await p.evaluate(([k, o]) => { const a = window.FILES[k], u = new Uint8Array(a.buffer, a.byteOffset + o, Math.min(3e6, a.byteLength - o)); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); }, [k, o]), 'base64')); fs.writeFileSync(`${out}/${k}`, Buffer.concat(parts)); sum += len; }
console.log(Object.keys(n).length, 'files', (sum / 1e6).toFixed(1), 'MB'); await b.close(); server.close(); process.exit(0);
