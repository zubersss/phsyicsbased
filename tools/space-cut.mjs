// Repeatable mobile CPU and upload check. Run with the same Chromium/Playwright
// setup as tools/smoke.mjs. This measures frame preparation, not display FPS.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { serve } from './serve.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || undefined,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist', '--disable-dev-shm-usage', '--disable-gpu-watchdog']
});
const server = await serve(0);
try {
  const page = await browser.newPage({
    viewport: { width: 480, height: 240 }, hasTouch: true, isMobile: true
  });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route(url => url.hostname !== '127.0.0.1', r => r.abort());
  await page.addInitScript(() => {
    let seed = 712;
    Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    // Keep the full simulation, render preparation and buffer submissions.
    // Skip rasterization so a software GPU can't dominate this CPU test.
    for (const key of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
      WebGL2RenderingContext.prototype[key] = () => {};
    }
  });
  await page.goto('http://127.0.0.1:' + server.address().port + '/?test&still&q=phone');
  await page.waitForFunction(() => window.READY || window.FAILED, null, { timeout: 360000 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable', { timeDomain: 'threadTicks' });
  const cpu = async () => {
    const { metrics } = await cdp.send('Performance.getMetrics');
    return metrics.find(m => m.name === 'ThreadTime').value * 1000;
  };
  await page.evaluate(() => {
    if (window.FAILED) throw Error(window.FAILED);
    const g = window.game, p = g.player, w = g.powers, gl = g.R.gl.getContext();
    if (!g.mobile) throw Error('Mobile path required');
    const submit = gl.bufferSubData.bind(gl);
    let bytes = 0;
    gl.bufferSubData = (target, offset, data, start, size) => {
      bytes += (size || data.length - (start || 0)) * data.BYTES_PER_ELEMENT;
      return start === undefined ? submit(target, offset, data) : submit(target, offset, data, start, size);
    };
    // Keep cut task grouping identical between runs. The engine's clock
    // still advances 1/30 s at each step. CDP measures real CPU time.
    performance.now = () => 25000;
    p.teleport(p.p.clone().set(-90, g.terrain.height(-90, 222) + 1, 222), 0);
    p.cy = p.yaw = Math.PI; p.cp = -0.045;
    g.travel(true); w.select(3);
    for (let i = 0; i < 24; i++) g.update(1 / 30);
    g.render();
    window.playScene = ([name, n]) => {
      bytes = 0;
      for (let i = 0; i < n; i++) {
        if (name === 'wide' && i % 15 === 0) {
          const k = i / 15 % 4;
          w.energy = 10000; w.cd = {};
          w.cleave({ x0: 0.015, y0: [0.47, 0.35, 0.55, 0.64][k], x1: 0.985, y1: [0.49, 0.6, 0.33, 0.42][k] });
        }
        if (name === 'shatter' && i % 52 === 0) {
          w.energy = 10000; w.cd = {};
          w.thousand(p.p.clone().set(-90, g.terrain.height(-90, 200) + 2, 200), 25);
        }
        g.update(1 / 30); g.render();
      }
      return {
        bytes, cuts: g.blade.cuts.length, timber: g.destroy.timber.list.length,
        bodies: g.phys.list.length, error: gl.getError(),
        finite: g.phys.list.every(b => Number.isFinite(b.p.x + b.p.y + b.p.z))
      };
    };
  });
  for (const [name, n] of [['warm', 50], ['wide', 150], ['shatter', 160], ['debris', 100]]) {
    const start = await cpu();
    const result = await page.evaluate(args => window.playScene(args), [name, n]);
    const ms = (await cpu() - start) / n;
    console.log(JSON.stringify({ name, n, cpuMsPerFrame: ms, ...result }));
    assert.equal(result.error, 0);
    assert(result.finite);
    if (name === 'wide') assert(result.cuts > 0 && result.timber > 0);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  server.close();
}
