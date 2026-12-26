// Boots the real game in a headless browser, uses every power, runs a few hours of village life and
// fails on any page error, lost position or power that does nothing. Needs Playwright with Chromium:
//   npm i --no-save playwright && npx playwright install chromium && npm test
import { createRequire } from 'node:module';
import { serve } from './serve.mjs';

const pw = await import('playwright').catch(() => { try { return createRequire(import.meta.url)('playwright'); } catch { return null; } });
if (!pw) { console.error('Playwright is not installed. See the top of tools/smoke.mjs.'); process.exit(2); }
const { chromium } = pw.chromium ? pw : pw.default, port = 5400 + (process.pid % 4000), server = await serve(port), problems = [];
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
/** Open the game, wait until it stands, and put `tests` to it. */
const run = async tests => {
  const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
  page.on('pageerror', e => problems.push('page error: ' + e.message)); page.on('console', m => { if (m.type() === 'error') problems.push('console: ' + m.text().slice(0, 300)); });
  await page.goto(`http://127.0.0.1:${port}/?test&still&q=low`); await page.waitForFunction(() => window.READY || window.FAILED, null, { timeout: 120000 });
  const failed = await page.evaluate(() => window.FAILED || null); if (failed) { problems.push('boot: ' + failed); return []; } return page.evaluate(tests);
};

// the wide land: going far, finding it alive, leaving marks and coming back to them
const wide = async () => {
  const g = window.game, P = g.player, T = g.terrain, out = [], check = (name, ok, info = '') => out.push([name, !!ok, String(info)]), step = (n, dt = 1 / 30) => { for (let i = 0; i < n; i++) g.update(dt); };
  const { ST } = await import('./src/world/stage.js'), { SITES, EDGE } = await import('./src/world/shape.js'), { paintMap } = await import('./src/map.js'), gl = g.R.gl.getContext(); while (gl.getError()) { /* start clean */ }
  const go = (x, z) => { P.teleport(P.p.clone().set(x, T.height(x, z) + 0.2, z), 0); g.travel(true); step(12); }; step(20);
  check('the land is 3.1 km across', EDGE * 2 === 3100 && [[-1500, -1500], [1500, 1500], [-1500, 1500], [1500, -1500]].every(([x, z]) => Number.isFinite(T.height(x, z))), `${(EDGE * 2 / 1000).toFixed(1)} km, ${((EDGE * 2) ** 2 / 640000).toFixed(1)} times the valley`);
  const pit = (x, z) => { const a = T.height(x, z); g.earth.crater(x, z, 5, 2.4); step(80); return [a, T.height(x, z)]; }, home = [-60, 175], away = [-900, 110];
  go(-60, 160); const dug = pit(...home); let oak = null; g.veg.near(-90, 200, 80, t => { if (!oak && t.type === 'tree' && t.alive && !t.felled && !t.soft) oak = t; }); const id = oak?.id; if (oak) g.destroy.fell(oak, P.p.clone().set(1, 0, 0), 9); step(40);
  go(-900, 95); check('the stage comes along', Math.abs(ST.x0 + 400 - P.p.x) < 120 && Math.abs(ST.z0 + 400 - P.p.z) < 120, `middle at ${ST.x0 + 400}, ${ST.z0 + 400}`); let near = 0; g.veg.near(P.p.x, P.p.z, 120, () => { near++; }); check('things grow out there', near > 20, `${near} within 120 m`);
  const cut = pit(...away); check('far ground can be dug', cut[1] < cut[0] - 0.8, `${(cut[0] - cut[1]).toFixed(1)} m`); step(90); const beasts = g.fauna.list.filter(a => !a.gone && Math.hypot(a.p.x - P.p.x, a.p.z - P.p.z) < 330); check('animals turn up', beasts.length > 3, beasts.length);
  go(-60, 160); step(30); const now = T.height(...home); check('a pit is still there on coming back', Math.abs(now - dug[1]) < 0.15 && dug[1] < dug[0] - 0.8, `${dug[0].toFixed(2)} dug to ${dug[1].toFixed(2)}, found at ${now.toFixed(2)}`); const again = g.veg.items.find(t => t.id === id); check('so is a felled tree', again && (!again.alive || again.felled || again.gone));
  let dry = 0, odd = []; for (const s of SITES) { go(s.x, s.z + s.r * 0.6); step(8); if (T.depth(P.p.x, P.p.z) < 0.4) dry++; if (!Number.isFinite(P.p.y) || P.p.y < T.height(P.p.x, P.p.z) - 0.6) odd.push(s.name || s.id); } check('twelve places to find', SITES.length === 12 && !odd.length, `${SITES.length}, ${dry} on dry land ${odd}`);
  { const x = 12, z = 215, y = T.height(x, z) + 300, R = g.R, up = n => { for (let i = 0; i < n; i++) { P.p.set(x, y, z); P.v.set(0, 0, 0); P.cp = -1.1; g.update(1 / 30); } }; P.teleport(P.p.clone().set(x, y, z), 0); P.soaring = true; g.travel(true); up(12); g.render(); up(2); g.render();
    const c = R.cam.position, d = R.cam.getWorldDirection(P.p.clone()), t = 290 / Math.max(0.2, -d.y), q = c.clone().addScaledVector(d, t).applyMatrix4(R.u.uShM.value[1]); check('from 300 metres up the shadows lie where the eye looks', R.lift === 2 && Math.abs(q.x - 0.5) < 0.5 && Math.abs(q.y - 0.5) < 0.5, `${q.x.toFixed(2)}, ${q.y.toFixed(2)}`); up(40); check('and cranes fly below', g.aloft.birds.visible && g.aloft.u.uFlock.value.y < c.y - 20 && g.aloft.u.uFlock.value.y > T.height(x, z), `${(c.y - g.aloft.u.uFlock.value.y).toFixed(0)} m below`);
    P.soaring = false; P.cp = -0.12; go(x, z); g.render(); check('on the ground they lie close again', R.lift === 0 && R.cascades[1].r === 54); }
  const W = g.village.wilds, D = W.decks; check('the bridges clear the water', D.length > 5 && D.every(d => { const x = d.x + d.ux * d.L / 2, z = d.z + d.uz * d.L / 2; return W.floor(x, z, T.height(x, z)) > T.waterLevel(x, z) + 0.4; }), `${D.length} bridges`);
  const cv = document.createElement('canvas'); for (const _ of paintMap(cv, T)) { /* row by row */ } const px = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data, tints = new Set(); for (let i = 0; i < px.length; i += 4004) tints.add(px[i] >> 4 << 8 | px[i + 1] >> 4 << 4 | px[i + 2] >> 4); check('the map is painted', cv.width >= 512 && tints.size > 30, `${tints.size} colours`);
  go(1400, -1400); step(20); for (const [x, z] of [[1700, 0], [0, -1700]]) { P.teleport(P.p.clone().set(x, 60, z), 0); step(20); } check('nobody walks off the edge', Math.abs(P.p.x) <= EDGE && Math.abs(P.p.z) <= EDGE, `${P.p.x.toFixed(0)}, ${P.p.z.toFixed(0)}`); check('all bodies are somewhere', g.phys.list.every(q => Number.isFinite(q.p.x + q.p.y + q.p.z))); g.render(); check('the graphics chip has no complaint', gl.getError() === 0);
  const fits = tier => { const big = g.R.needs().filter(n => n.tex > 16 || n.attrs > 16 || n.rows > 224), top = g.R.needs().reduce((a, b) => b.tex > a.tex ? b : a); check(`every ${tier} shader fits a phone`, !big.length && !g.R.refused().length, big.map(n => `${n.name}: ${n.tex} textures, ${n.rows} rows`).join('; ') || `at most ${top.tex} textures, in ${top.name}`); }; g.setQuality('ultra'); step(1); g.render(); fits('ultra'); return out;
};

const valley = async () => {
  const { DIALS } = await import('./src/player/powers.js'), g = window.game, P = g.player, T = g.terrain, W = g.powers, out = [], check = (name, ok, info = '') => out.push([name, !!ok, String(info)]);
  const step = (n, dt = 1 / 30) => { for (let i = 0; i < n; i++) g.update(dt); }, V = (x, y, z) => P.p.clone().set(x, y, z), h = (x, z) => T.height(x, z);
  const aim = (x, y, z) => { for (let k = 0; k < 4; k++) { const c = g.R.cam.position, d = V(x - c.x, y - c.y, z - c.z).normalize(); P.cy = Math.atan2(d.x, d.z); P.cp = Math.asin(d.y); g.update(1 / 60); } };
  const place = (x, z, tx, ty, tz) => { P.teleport(V(x, h(x, z) + 0.1, z), Math.atan2(tx - x, tz - z)); step(6); aim(tx, ty, tz); step(6); };
  const down = k => { P.in.hold[k] = true; P.in.hits.add(k); }, up = k => { P.in.hold[k] = false; step(1); }, press = (k, hold = 2) => { down(k); step(hold); up(k); step(1); }, types = () => g.fields.list.filter(f => !f.dead).map(f => f.type);
  const pick = (i, size, force) => { W.select(i); step(26); W.dial(0, DIALS[i][0].pos(size)); W.dial(1, DIALS[i][1].pos(force)); }, clear = () => { for (const f of [...g.fields.list]) g.fields.end(f); step(60); };
  const trees = (x, z, r) => { let n = 0; g.veg.near(x, z, r, t => { if (t.type === 'tree' && t.alive && !t.felled && !t.soft) n++; }); return n; };
  /** Open ground: nothing but grass, not steep, dry. */
  const open = (x, z, R = 24) => { let best = null; for (let i = 0; i < 200; i++) { const a = i * 2.4, r = 90 * Math.sqrt(i / 200), px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r; if (T.depth(px, pz) > 0) continue; let s = trees(px, pz, R) * 3; for (let k = 0; k < 8; k++) s += Math.abs(h(px + Math.cos(k) * 9, pz + Math.sin(k) * 9) - h(px, pz)) * 0.5; if (!best || s < best.s) best = { x: px, z: pz, s }; } return best; };
  step(30);
  const seen = new Set(); for (let x = -390; x < 390; x += 10) for (let z = -390; z < 390; z += 10) seen.add(T.biomeId(x, z)); check('four biomes', seen.size === 4, [...seen]);

  // a body without a place would stop the physics for good
  { const lost = g.phys.list.filter(q => q.enabled && !q.fixed && !q.gone).slice(0, 24); lost.forEach((q, i) => q.rb.setTranslation({ x: i % 2 ? NaN : 1e30, y: 0, z: 0 }, true)); lost[0]?.impulse(V(0, 0, 0).setY(NaN)); step(40); check('what loses its place finds it again', lost.length > 4 && lost.every(q => q.gone || Math.abs(q.rb.translation().x) < 2e3), lost.length); const far = lost.find(q => !q.gone && !q.wall && !q.keep && q.enabled); far?.rb.setTranslation({ x: 2600, y: 90, z: 0 }, true); far?.rb.setLinvel({ x: 40, y: 5, z: 0 }, true); step(6); check('what is flung off the world is let go', far && (far.gone || !far.enabled)); }

  // wind
  place(12, 196, 12, 12, 172); pick(0, 40, 60); press('a'); check('gust', types().includes(2), types()); clear();
  P.cp = -0.4; step(2); { const n = g.fields.list.length, c = g.R.cam, seen = V(0, 0, 0); W.tap(0.72, 0.6); step(1); seen.copy(W.aim.p).project(c); check('a touch lands where it was put', Math.abs(seen.x - 0.44) < 0.06 && Math.abs(seen.y + 0.2) < 0.06 && g.fields.list.length > n, `${seen.x.toFixed(2)}, ${seen.y.toFixed(2)}`); step(8); check('and ends by itself', !W.ray && !W.on.a); W.flick(0, -1); step(4); const up = g.fields.list.find(f => f.type === 2 && f.d.y > 0.9); check('a flick lifts', up); clear(); }
  pick(0, 60, 60); press('b', 12); check('tornado', types().includes(3), types()); clear(); aim(12, 11.5, 180); press('c', 12); check('updraft', P.p.y - h(P.p.x, P.p.z) > 1 || types().includes(5), types()); clear();
  place(-20, 240, -60, 12, 200); pick(0, 90, 100); const wood = trees(-45, 215, 40); down('a'); step(80); up('a'); step(60); check('charged wind fells trees', trees(-45, 215, 40) < wood, `${wood} before, ${trees(-45, 215, 40)} after`); clear(); // wood is strong: a tap only bends it, a hard blow breaks it over its stump, and only a great one has the roots out
  { const W2 = g.destroy.woods, D = V(1, 0, 0), used = new Set(), stand = k => { let q = null; g.veg.near(-90, 200, 170, t => { if (!q && t.type === 'tree' && t.kind === k && t.alive && !t.felled && !t.leant && !t.soft && !used.has(t)) q = t; }); used.add(q); return q; };
    const press2 = (k, f) => { const t = stand(k); if (!t) return 'none'; const s = W2.grip(t), load = f < 1 ? s.snap * f : f < 2 ? s.snap * 0.45 + s.root * 0.53 : s.root * 1.1; for (let i = 0; i < 90 && t.alive && !t.felled; i++) { W2.left = 9; g.destroy.strain(t, load, D, 1 / 30); step(1); } return t.alive && !t.felled ? 'stands' : t.roots ? 'roots' : t.pieces?.some(x => x.body?.fixed) ? 'snapped' : 'gone'; };
    const r = [press2('oak', 0.8), press2('oak', 1.5), press2('oak', 3), press2('pine', 1.5), press2('pine', 3), press2('aspen', 1.5)]; check('trees bend, then snap, then come up by the roots', r.join() === 'stands,snapped,roots,snapped,roots,snapped', r.join(', ')); }

  // storm
  place(0, 206, 20, 60, 120); pick(1, 60, 3); down('b'); step(90); up('b'); step(30); check('storm', g.sky.rain > 0.3, g.sky.rain.toFixed(2));
  const plain = open(250, 150); place(plain.x - 16, plain.z, plain.x, h(plain.x, plain.z), plain.z); down('a'); step(80); const full = W.charge, at = W.aim.p.clone(), dug = h(at.x, at.z); up('a'); step(12); check('superbolt', full > 0.98 && h(at.x, at.z) < dug - 0.5, `charge ${full.toFixed(2)}, crater ${(dug - h(at.x, at.z)).toFixed(1)} m`);

  // space
  aim(20, 60, 120); place(0, 206, 20, 60, 120); pick(3, 24, 500); press('a'); step(40); check('clouds split', Math.max(...g.sky.cut) > 0.3);
  const f = open(-60, 225, 12); place(f.x - 8, f.z, f.x, h(f.x, f.z), f.z); const e0 = g.earth.list.length; press('a'); step(20); check('a cut opens the ground', g.earth.list.length > e0 || g.earth.scars.length > 0, `${g.earth.scars.length} scars`);
  let oak = null; g.veg.near(-90, 200, 60, t => { if (!oak && t.type === 'tree' && t.alive && !t.felled && !t.soft && t.H > 8 && !trees(t.x + 6, t.z + 3, 2)) oak = t; }); let cuts = 0; const logs = g.phys.list.filter(b => b.kind === 'log').length; if (oak) { place(oak.x + 7, oak.z + 4, oak.x, h(oak.x, oak.z) + 1.6, oak.z); for (let k = 0; k < 5; k++) { aim(oak.x, h(oak.x, oak.z) + 1.6 + k * 0.5, oak.z); press('a'); step(18); cuts++; } } check('a sliced tree stays a tree', oak && oak.felled !== undefined && g.phys.list.filter(b => b.kind === 'log').length === logs, `${cuts} cuts, ${g.destroy.timber.list.length} pieces, no logs`);
  place(-14, 190, -30, 12, 206); step(30); down('b'); step(12); up('b'); step(60); const got = W.pocket.count; check('pocket', W.pocket.full && got > 0, `${got} things`); const q = open(60, 230, 14); place(q.x - 14, q.z, q.x, h(q.x, q.z), q.z); down('b'); step(12); up('b'); step(80); check('unfold', !W.pocket.full);
  place(-250, 0, 300, 60, 0); P.teleport(V(-20, 90, 60), 1.5); step(1); aim(300, h(300, 60), 60); const p0 = P.p.clone(); down('c'); step(8); up('c'); step(4); check('blink', P.p.distanceTo(p0) > 200, `${P.p.distanceTo(p0).toFixed(0)} m`);

  // time
  place(12, 196, 12, 12, 182); pick(2, 300, 60); press('a'); step(6); const fz = g.fields.list.find(f => f.type === 6); check('time bubble', fz && Math.abs(fz.r - 150) < 1, `${fz ? (fz.r * 2).toFixed(0) : 0} m across`); clear();
  // throw a crate, then wind time back: it has to land where it started
  const b = g.phys.list.filter(q => !q.fixed && q.enabled && q.kind === 'crate' && !q.inWater)[0], from = b.p.clone(); b.impulse(V(b.mass * 5, b.mass * 6, 0)); step(40); const thrown = b.p.distanceTo(from), t0 = g.clock.t; down('b'); for (let i = 0; i < 90 && g.clock.t > t0 - 2.4; i++) step(1); P.in.hold.b = false; step(3); check('rewind', thrown > 1 && b.p.distanceTo(from) < 0.4, `thrown ${thrown.toFixed(1)} m, back within ${b.p.distanceTo(from).toFixed(2)} m, ${(t0 - g.clock.t).toFixed(1)} s back${b.enabled && !b.gone ? '' : ', but gone'}`);
  const c0 = g.clock.t; pick(2, 60, 300); down('b'); for (let i = 0; i < 400 && g.clock.t > 2; i++) step(1); up('b'); step(2); check('rewind has no end', g.clock.t < 4, `${(c0 - g.clock.t).toFixed(0)} s back of ${c0.toFixed(0)}`);
  const c1 = g.clock.t; pick(2, 60, 300); down('d'); step(150); const rate = g.clock.rate; up('d'); step(2); check('forward', rate > 250, `${rate.toFixed(0)} times, ${(g.clock.t - c1).toFixed(0)} s ahead`);
  W.scrub(1); step(90); const ahead = g.clock.rate; W.scrub(-1); step(60); const back = g.clock.rate; W.scrub(0); step(3); check('the hourglass runs both ways', ahead > 200 && back < -60 && g.clock.rate === 1, `${ahead.toFixed(0)} and ${back.toFixed(0)} times`);

  // water
  const pond = T.riverPts.reduce((a, q) => T.depth(q[0], q[1]) > 0.9 && Math.hypot(q[0] - 20, q[1] - 130) < Math.hypot(a[0] - 20, a[1] - 130) ? q : a, [999, 999]); let bank = null; for (let r = 8; r < 24 && !bank; r++) for (let i = 0; i < 16 && !bank; i++) { const x = pond[0] + Math.cos(i * 0.393) * r, z = pond[1] + Math.sin(i * 0.393) * r; if (T.depth(x, z) < 0) bank = [x, z]; } place(bank[0], bank[1], pond[0], T.waterLevel(...pond), pond[1]);
  pick(5, 60, 6); const v0 = W.tide.v; down('b'); step(50); up('b'); step(4); check('drawing from the river', W.tide.v > v0 + 50, `${((W.tide.v - v0) * 1000).toFixed(0)} litres`);
  down('c'); step(50); const mass = W.tide.mass?.x.r || 0; up('c'); check('commanding water', mass > 1, `${(mass * 2).toFixed(1)} m across`);
  const dry = open(-60, 225, 16); place(dry.x - 9, dry.z, dry.x, h(dry.x, dry.z), dry.z); down('a'); step(60); up('a'); step(30); check('poured water stays', g.flood.volume > 5, `${g.flood.volume.toFixed(0)} cubic metres on the ground`); step(60); const whole = g.village.houses.reduce((n, q) => n + q.pieces.filter(p => p.fixed).length, 0);
  place(12, 206, 12, h(12, 160), 160); pick(5, 160, 8); down('d'); step(2); up('d'); step(110); const left = g.village.houses.reduce((n, q) => n + q.pieces.filter(p => p.fixed).length, 0); check('the great wave', left < whole - 20, `${whole - left} pieces of the village came loose`);
  pick(2, 60, 20); down('b'); step(170); up('b'); step(3); check('and is undone', g.village.houses.reduce((n, q) => n + q.pieces.filter(p => p.fixed).length, 0) >= whole, `${g.flood.on.size} wet tiles left`);

  // gravity
  place(plain.x - 26, plain.z, plain.x, h(plain.x, plain.z), plain.z); pick(4, 40, 1); press('b', 3); step(20); check('black hole', types().includes(4), types()); step(150); check('it burns out', !types().includes(4)); clear();
  place(12, 200, 12, 11.4, 184); pick(4, 300, 0); press('c', 3); step(20); const wf = W.field; check('weight field', wf && !wf.dead && Math.abs(wf.r - 150) < 1 && g.fields.accelAt(V(12, 13, 184), V(0, 0, 0)) < 0.1, `${wf ? (wf.r * 2).toFixed(0) : 0} m`); W.dial(1, 1); step(30); const pull = V(0, 0, 0); g.fields.accelAt(V(12, 13, 184), pull); // the acceleration itself is squeezed to about 25 g so that nothing falls through the floor
  check('a thousand times the weight', wf.param > 900 && -pull.y > 200, `dial at ${wf.param.toFixed(0)}, ${(-pull.y / 9.81 + 1).toFixed(0)} g`); W.dial(1, DIALS[4][1].pos(1)); step(10); press('c', 3); clear();
  W.lever(0); step(20); const lv = W.field; check('the lever opens a field', lv && !lv.dead && lv.param < 0.2, `${lv ? (lv.r * 2).toFixed(0) : 0} m across`); W.lever(1); W.lighten(); step(60); check('and the notch closes it', !W.weighing());
  place(bank[0], bank[1], pond[0], T.waterLevel(...pond), pond[1]); W.dial(0, DIALS[4][0].pos(40)); W.dial(1, 0); press('c', 3); for (let i = 0; i < 6 && !g.globes.list.length; i++) step(30); check('weightless water rises', g.globes.list.length > 0, `${g.globes.list.length} globes`); W.dial(1, DIALS[4][1].pos(1)); press('c', 3); clear();

  // flight
  place(plain.x - 26, plain.z, plain.x, h(plain.x, plain.z) + 20, plain.z); press('fly', 1); P.in.hold.fly = false; step(60); check('fly', P.soaring && P.p.y > h(P.p.x, P.p.z) + 1, `${(P.p.y - h(P.p.x, P.p.z)).toFixed(1)} m up`); press('fly', 1); P.in.hold.fly = false; step(200); check('land', !P.soaring && P.ground);

  // village life, fast-forwarded
  const t1 = performance.now(), h0 = g.sky.hour; let n = 0, lost = new Set(); const modes = new Set(); while (performance.now() - t1 < 15000) { step(1); if (++n % 30 === 0) for (const a of [...g.folk.list, ...g.fauna.list]) { modes.add(a.mode || a.task); if (!Number.isFinite(a.p.x + a.p.y + a.p.z) || a.p.y < h(a.p.x, a.p.z) - 2) lost.add(a.kind || a.d.id); } }
  check('nobody lost or under the ground', !lost.size, [...lost]); check('animals busy', modes.size > 4, `${n} steps from ${h0.toFixed(1)} h: ${[...modes].filter(Boolean).slice(0, 14).join(', ')}`);
  check('bodies finite', g.phys.list.every(q => Number.isFinite(q.p.x + q.p.y + q.p.z))); check('light and sound on every tool', [0, 1, 2, 3, 4, 5].every(i => { W.select(i); step(10); return W.i === i; })); g.render();
  const fits = tier => { const big = g.R.needs().filter(n => n.tex > 16 || n.attrs > 16 || n.rows > 224), top = g.R.needs().reduce((a, b) => b.tex > a.tex ? b : a); check(`every ${tier} shader fits a phone`, !big.length && !g.R.refused().length, big.map(n => `${n.name}: ${n.tex} textures, ${n.rows} rows`).join('; ') || `at most ${top.tex} textures, in ${top.name}`); }; fits('low'); return out;
};
const only = process.argv[2], results = (await Promise.all([valley, wide].filter(t => !only || t.name === only).map(run))).flat(); // `npm test -- wide` runs one half
for (const [name, ok, info] of results) { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${info ? '  (' + info + ')' : ''}`); if (!ok) problems.push(name); }
await browser.close(); server.close(); if (problems.length) { console.error('\n' + problems.join('\n')); process.exit(1); } console.log('\nAll good.'); process.exit(0);
