// Boots the real game in a headless browser, uses every power, runs a few hours of village life and
// fails on any page error, lost position or power that does nothing. Needs Playwright with Chromium:
//   npm i --no-save playwright && npx playwright install chromium && npm test
import { createRequire } from 'node:module';
import { serve } from './serve.mjs';

const pw = await import('playwright').catch(() => { try { return createRequire(import.meta.url)('playwright'); } catch { return null; } });
if (!pw) { console.error('Playwright is not installed. See the top of tools/smoke.mjs.'); process.exit(2); }
const { chromium } = pw.chromium ? pw : pw.default, port = 5400 + (process.pid % 4000), server = await serve(port), problems = [];
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
page.on('pageerror', e => problems.push('page error: ' + e.message)); page.on('console', m => { if (m.type() === 'error') problems.push('console: ' + m.text().slice(0, 300)); });
await page.goto(`http://127.0.0.1:${port}/?test&still&q=low`); await page.waitForFunction(() => window.READY || window.FAILED, null, { timeout: 120000 });
const failed = await page.evaluate(() => window.FAILED || null); if (failed) problems.push('boot: ' + failed);

const results = failed ? [] : await page.evaluate(() => {
  const g = window.game, P = g.player, T = g.terrain, out = [], check = (name, ok, info = '') => out.push([name, !!ok, String(info)]);
  const step = (n, dt = 1 / 30) => { for (let i = 0; i < n; i++) g.update(dt); }, V = (x, y, z) => P.p.clone().set(x, y, z);
  const place = (x, z, tx, ty, tz) => { P.teleport(V(x, T.height(x, z) + 0.1, z), Math.atan2(tx - x, tz - z)); step(6); aim(tx, ty, tz); step(6); };
  const aim = (x, y, z) => { for (let k = 0; k < 4; k++) { const c = g.R.cam.position, d = V(x - c.x, y - c.y, z - c.z).normalize(); P.cy = Math.atan2(d.x, d.z); P.cp = Math.asin(d.y); g.update(1 / 60); } };
  const press = (k, hold = 2) => { P.in.hold[k] = true; P.in.hits.add(k); step(hold); P.in.hold[k] = false; step(2); }, types = () => g.fields.list.map(f => f.type);
  const clear = () => { for (const f of [...g.fields.list]) g.fields.end(f); step(90); };
  step(30);
  const seen = new Set(); for (let x = -390; x < 390; x += 10) for (let z = -390; z < 390; z += 10) seen.add(T.biomeId(x, z)); check('four biomes', seen.size === 4, [...seen]);

  place(12, 196, 12, 12, 172);
  g.powers.select(0); step(24); press('a'); check('gust', types().includes(2), types()); clear();
  press('b', 12); check('tornado', types().includes(3), types()); clear(); aim(12, 11.5, 180); press('c', 12); check('updraft', P.p.y - T.height(P.p.x, P.p.z) > 1 || types().includes(5), types()); clear();
  place(0, 206, 20, 60, 120); g.powers.select(1); step(24); P.in.hold.b = true; P.in.hits.add('b'); step(90); P.in.hold.b = false; step(30); check('storm', g.sky.rain > 0.3, g.sky.rain.toFixed(2));
  aim(20, 60, 120); g.powers.select(3); step(24); press('b'); step(40); check('clouds split', Math.max(...g.sky.cut) > 0.3);
  place(12, 200, -6, 11, 186); press('a'); step(24); aim(16, 11.2, 192); press('a'); step(20); check('portals', g.magic.portals.filter(p => p?.out).length === 2 || g.magic.portals.length === 2, g.magic.portals.length);
  place(12, 196, 12, 12, 182); g.powers.select(2); step(24); press('a'); step(6); check('time bubble', types().includes(6), types()); clear();

  // throw a crate, then wind time back: it has to land where it started
  const b = g.phys.list.filter(q => !q.fixed && q.kind === 'crate' && !q.inWater)[0], from = b.p.clone(); b.impulse(V(b.mass * 5, b.mass * 6, 0)); step(40); const thrown = b.p.distanceTo(from), t0 = g.clock.t; P.in.hold.b = true; P.in.hits.add('b'); for (let i = 0; i < 90 && g.clock.t > t0 - 2.4; i++) step(1); P.in.hold.b = false; step(3); check('rewind', thrown > 1 && b.p.distanceTo(from) < 0.3, `thrown ${thrown.toFixed(1)} m, back within ${b.p.distanceTo(from).toFixed(2)} m`);
  g.powers.select(4); step(24); aim(12, 11.4, 182); press('b', 12); check('black hole', types().includes(4), types()); clear(); aim(12, 11.4, 184); press('c', 4); check('float', types().includes(5), types()); clear();

  // village life, fast-forwarded
  const t1 = performance.now(), h0 = g.sky.hour; let n = 0, lost = new Set(); const modes = new Set(); while (performance.now() - t1 < 15000) { step(1); if (++n % 30 === 0) for (const a of [...g.folk.list, ...g.fauna.list]) { modes.add(a.mode || a.task); if (!Number.isFinite(a.p.x + a.p.y + a.p.z) || a.p.y < T.height(a.p.x, a.p.z) - 2) lost.add(a.kind || a.d.id); } }
  check('nobody lost or under the ground', !lost.size, [...lost]); check('animals busy', modes.size > 4, `${n} steps from ${h0.toFixed(1)} h: ${[...modes].filter(Boolean).slice(0, 14).join(', ')}`);
  check('bodies finite', g.phys.list.every(q => Number.isFinite(q.p.x + q.p.y + q.p.z))); g.render(); return out;
});
for (const [name, ok, info] of results) { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${info ? '  (' + info + ')' : ''}`); if (!ok) problems.push(name); }
await browser.close(); server.close(); if (problems.length) { console.error('\n' + problems.join('\n')); process.exit(1); } console.log('\nAll good.'); process.exit(0);
