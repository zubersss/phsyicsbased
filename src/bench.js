// The speed test. It plays seven fixed moments, light and heavy, measures what every part of a frame costs
// on this very device, picks the sharpest picture that holds the frame rate, checks that it does hold, and
// then winds the valley back to how it was.
import { V3, clamp } from './core/util.js';
import { DIALS } from './player/powers.js';

/** Adds up milliseconds by name. cpu(name) and gpu(name) close whatever was open and start the next; null closes. */
export class Prof {
  constructor(gl) {
    this.g = gl; this.c = new Map(); this.p = new Map(); this.fb = gl.createFramebuffer(); this.tx = gl.createTexture(); const T = gl.TEXTURE_2D, F = gl.FRAMEBUFFER, old = gl.getParameter(gl.TEXTURE_BINDING_2D), of = gl.getParameter(gl.FRAMEBUFFER_BINDING);
    gl.bindTexture(T, this.tx); gl.texStorage2D(T, 1, gl.RGBA8, 1, 1); gl.bindFramebuffer(F, this.fb); gl.framebufferTexture2D(F, gl.COLOR_ATTACHMENT0, T, this.tx, 0); gl.bindTexture(T, old); gl.bindFramebuffer(F, of); this.px = new Uint8Array(4); this.base = 0;
    for (let i = 0; i < 24; i++) this.wait(); const t = performance.now(); for (let i = 0; i < 16; i++) this.wait(); this.base = (performance.now() - t) / 16;
  }
  /** Ask for a pixel that can only exist once everything before it is done. The one wait that every browser honours. */
  wait() { const g = this.g, old = g.getParameter(g.FRAMEBUFFER_BINDING); g.bindFramebuffer(g.FRAMEBUFFER, this.fb); g.clearBufferfv(g.COLOR, 0, [0, 0, 0, 1]); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, this.px); g.bindFramebuffer(g.FRAMEBUFFER, old); }
  cpu(n) { const t = performance.now(); if (this.cn) this.c.set(this.cn, (this.c.get(this.cn) || 0) + t - this.ct); this.cn = n; this.ct = t; }
  gpu(n) { this.wait(); if (this.gn) this.p.set(this.gn, (this.p.get(this.gn) || 0) + Math.max(0, performance.now() - this.gt - this.base)); this.gn = n; this.gt = performance.now(); }
  drop() { this.g.deleteFramebuffer(this.fb); this.g.deleteTexture(this.tx); }
}

// name, where to stand and look; then the power, its two dials, its button and how long to let it build
const SCENES = [
  ['Hollowford', 12, 199, 12, 168], ['Autumn wood', -46, 208, -62, 176], ['Moonveil peaks', -48, -264, -28, -299], ['The falls', -306, -96, -345, -118],
  ['Tornado', -46, 208, -62, 176, { i: 0, d: [150, 100], k: 'b', n: 40 }], ['Great wave', 12, 206, 12, 160, { i: 5, d: [140, 7], k: 'd', n: 45, tap: 1 }], ['Black hole', 12, 206, 12, 160, { i: 4, d: [150, 0], k: 'b', n: 30, tap: 1 }],
];
const mid = a => [...a].sort((x, y) => x - y)[a.length >> 1] ?? 0, mean = a => a.reduce((s, v) => s + v, 0) / (a.length || 1), STOP = 'stopped';

export class Bench {
  constructor(g) { this.g = g; this.k = g.test ? 0.05 : 1; this.scenes = SCENES; this.el = document.createElement('div'); this.el.id = 'bench'; this.el.innerHTML = '<div role="status"><b>Speed test</b><span></span><i><i></i></i><button>Stop</button></div>'; this.el.querySelector('button').onclick = () => this.stop(); }
  stop() { this.dead = true; }
  say(text, u) { this.el.querySelector('span').textContent = text; this.el.querySelector('i i').style.width = `${Math.round(u * 100)}%`; }
  /** The game loop hands every frame of the screen over while the test runs. */
  tick(t) { const f = this.wake; this.wake = null; f?.(t); }
  next() { if (this.dead) throw STOP; return new Promise(r => { this.wake = r; }); }
  frame(dt) { this.g.update(dt); this.g.render(); }
  look(x, y, z) { const P = this.g.player; for (let k = 0; k < 4; k++) { const d = V3(x, y, z).sub(this.g.R.cam.position).normalize(); P.cy = Math.atan2(d.x, d.z); P.cp = Math.asin(d.y); this.g.update(1 / 60); } }
  key(k, on) { const I = this.g.player.in; if (on) { I.hold[k] = true; I.hits.add(k); } else I.hold[k] = false; }
  clear() { const g = this.g; for (const k of ['a', 'b', 'c', 'd']) this.key(k, false); g.player.in.clear(); for (const f of [...g.fields.list]) g.fields.end(f); }
  scale(d) { const R = this.g.R; if (Math.abs(R.dyn - d) > 0.001) { R.dyn = d; this.g.resize(); } }

  async go([name, x, z, tx, tz, act]) {
    const g = this.g, T = g.terrain, P = g.player; P.teleport(V3(x, T.height(x, z) + 0.1, z), Math.atan2(tx - x, tz - z) - P.cy); await this.next(); for (let i = 0; i < 3; i++) g.update(1 / 30); this.look(tx, T.height(tx, tz) + (act ? 2.4 : 1), tz);
    if (act) { const W = g.powers; W.select(act.i); for (let n = 0; n < 24; n += 3) { await this.next(); g.update(1 / 30); g.update(1 / 30); this.frame(1 / 30); } act.d.forEach((v, k) => W.dial(k, DIALS[act.i][k].pos(v))); this.key(act.k, true); for (let n = 0; n < act.n; n += 3) { await this.next(); g.update(1 / 30); if (act.tap) this.key(act.k, false); g.update(1 / 30); this.frame(1 / 30); } }
    void name; const t0 = performance.now(); for (let n = 0; n < 3 || performance.now() - t0 < 500 * this.k; n++) { await this.next(); this.frame(1 / 30); }
  }
  /** As fast as it will go for a while: how long frames really take, and what the processor does in them. */
  async race(ms) {
    const g = this.g, F = this.prof, gaps = [], work = [], draw = []; let last = await this.next(), n = 0; const t0 = last; this.frame(1 / 30); g.prof = F;
    while (n < 4 || last - t0 < ms * this.k) { const t = await this.next(), raw = t - last; last = t; const a = performance.now(); g.update(clamp(raw / 1000, 0.001, 0.05)); const b = performance.now(); g.render(); const c = performance.now(); if (raw < 1500) gaps.push(raw); work.push(c - a); draw.push(c - b); n++; g.pace(c - a); }
    g.prof = null; return { gaps, work: mean(work), draw: mean(draw), n };
  }
  /** What the graphics chip needs for a frame, start to finish, with nothing else in the queue. */
  async weigh() { const F = this.prof, g = this.g, a = [], s = [], n = this.k < 1 ? 2 : 7; for (let i = 0; i < n; i++) { await this.next(); F.wait(); g.update(1 / 30); const u = performance.now(); F.wait(); const v = performance.now(); g.render(); F.wait(); s.push(Math.max(0, v - u - F.base)); a.push(performance.now() - v - F.base); } return { pic: mid(a), sim: mid(s) }; }

  /** Play on at the pace of the game, at this sharpness, and count what comes late. */
  async hold(d, goal) {
    this.scale(d); for (let i = 0; i < 6; i++) { await this.next(); this.frame(1 / 30); } const gaps = [], gap = 1000 / goal; let last = await this.next(), n = 0; const t0 = last; this.frame(1 / 30);
    while (n < 4 || last - t0 < 3500 * this.k) { const t = await this.next(); if (t - last < gap - 4) continue; gaps.push(t - last); this.frame(clamp((t - last) / 1000, 0.001, 0.05)); last = t; n++; }
    return { d, fps: 1000 / mean(gaps), late: gaps.filter(q => q > gap * 1.25).length, of: gaps.length };
  }
  /** The sharpest picture that holds the pace in the heaviest of the quiet places. Fewer pixels are kept only if they really did make it faster:
   *  when something else is the brake, a blurred picture is all that they would buy. */
  async settle(rows, list, goal, top, ratio, u) {
    const calm = rows.some(q => !q.heavy) ? rows.filter(q => !q.heavy) : rows, worst = [...calm].sort((a, b) => a.fps - b.fps)[0], need = Math.max(...calm.map(q => q.gpu)), room = 750 / goal, high = clamp(Math.floor(Math.sqrt(Math.max(0, room - need * (1 - ratio)) / Math.max(need * ratio, 0.01)) * 20) / 20, 1, top);
    this.say(`Looking for the sharpest picture that holds ${goal} a second`, u); await this.go(list.find(q => q[0] === worst.name)); let best = await this.hold(high, goal);
    for (const d of [1, 0.88, 0.76, 0.65]) { if (d >= best.d) continue; if (best.fps >= goal * 0.95) break; const r = await this.hold(d, goal); if (r.fps < best.fps * 1.04) break; best = r; }
    this.scale(1); return { ...best, where: worst.name };
  }

  async run() {
    const g = this.g, R = g.R, W = g.powers, P = g.player, gl = R.gl.getContext(), keep = { p: P.p.clone(), cy: P.cy, cp: P.cp, i: W.i, dials: W.dials.map(d => [...d]), hour: g.sky.hour, t: g.clock.t, dyn: R.dyn }; this.el.hidden = false; document.body.append(this.el); g.bench = this; g.paused = false; let out = null, err = null;
    try {
      this.prof = new Prof(gl); const F = this.prof, rows = [], pass = new Map(), sys = new Map(), list = this.scenes, L = list.length, N = L + 2; this.say('Getting ready', 0); this.scale(1); g.sky.hour = 16.2; let ratio = 0.3, best = null; const goal = g.fps || 60, top = g.sharpest();
      for (const [k, S] of list.entries()) {
        this.say(`${k + 1} of ${L}, ${S[0]}`, k / N); await this.go(S); F.c.clear(); const r = await this.race(2600), w = await this.weigh(); for (const [q, v] of F.c) sys.set(q, (sys.get(q) || 0) + v / r.n / L); sys.set('Handing over the picture', (sys.get('Handing over the picture') || 0) + r.draw / L);
        F.p.clear(); F.gn = null; R.prof = F; for (let i = 0; i < (this.k < 1 ? 2 : 5); i++) { await this.next(); this.frame(1 / 30); } R.prof = null; let sum = 0; for (const v of F.p.values()) sum += v; for (const [q, v] of F.p) pass.set(q, (pass.get(q) || 0) + v / sum * w.pic / L); pass.set('Moving water and sparks', (pass.get('Moving water and sparks') || 0) + w.sim / L);
        const s = [...r.gaps].sort((a, b) => b - a), low = mean(s.slice(0, Math.max(1, Math.round(s.length * 0.01)))); rows.push({ name: S[0], fps: 1000 / mean(r.gaps), low: 1000 / low, gpu: w.pic + w.sim, cpu: r.work, tris: R.gl.info.render.triangles, calls: R.gl.info.render.calls, heavy: !!S[5] });
        if (k === 1) { // the same view at fewer pixels tells how much of the cost follows the resolution
          this.scale(0.7); for (let i = 0; i < 4; i++) { await this.next(); this.frame(1 / 30); } const b = await this.weigh(), all = w.pic + w.sim; ratio = clamp((all - b.pic - b.sim) / (1 - 0.49) / Math.max(all, 0.01), 0.05, 1); this.scale(1); }
        this.clear(); if (!best && (k === L - 1 || list[k + 1][5])) best = await this.settle(rows, list, goal, top, ratio, (k + 1) / N);
      }
      this.scale(best.d); this.say('Adding it up', (L + 1) / N);
      const pack = m => [...m].filter(q => q[1] >= 0.05).sort((a, b) => b[1] - a[1]); out = { goal, dyn: best.d, quality: g.quality, where: best.where, held: best.fps, late: best.late, of: best.of, rows, pass: pack(pass), sys: pack(sys), chip: chip(gl), size: `${R.ow} x ${R.oh}`, inner: `${Math.round(R.ow * R.q.scale * best.d)} x ${Math.round(R.oh * R.q.scale * best.d)}`, when: Date.now() };
    } catch (e) { if (e !== STOP) { err = e; console.error(e); } }
    // put the valley back: time runs backwards over everything the test did
    try { g.prof = R.prof = null; this.dead = false; this.clear(); this.say('Putting the valley back', 0.94); W.select(2); for (let i = 0; i < 30; i++) g.update(1 / 30); W.dials[2] = [W.dials[2][0], 1]; this.key('b', true); for (let i = 0; i < 4000 && g.clock.t > keep.t + 0.05; i++) { g.update(1 / 30); if (i % 8 === 7) { g.render(); await this.next(); } } this.key('b', false); g.update(1 / 30); } catch (e) { console.error(e); }
    this.clear(); W.dials = keep.dials; W.select(keep.i); g.sky.hour = keep.hour; P.v.set(0, 0, 0); P.teleport(keep.p, keep.cy - P.cy); P.cp = keep.cp; g.update(1 / 60); if (out) g.tune(out.dyn); else this.scale(keep.dyn); this.prof?.drop(); g.bench = null; g.paused = true; g.dirty = 3; this.el.remove(); if (out) g.store.set('test', out); return out || err;
  }
}
function chip(gl) { try { const x = gl.getExtension('WEBGL_debug_renderer_info'); return String(gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER)).replace(/^ANGLE \((.*)\)$/, '$1').slice(0, 90); } catch { return 'unknown'; } }

/** The result in words that can be pasted anywhere. */
export function plain(r) {
  const f = v => v.toFixed(v < 10 ? 1 : 0), list = a => a.map(([k, v]) => `  ${k}: ${v.toFixed(1)} ms`).join('\n');
  return `Verdigris speed test, ${new Date(r.when).toLocaleString()}\nChip: ${r.chip}\nPicture: ${r.quality}, ${r.size} on screen, drawn at ${r.inner} (sharpness ${Math.round(r.dyn * 100)}%)\nHeld ${f(r.held)} of ${r.goal} fps in ${r.where}, ${r.late} late of ${r.of} frames\n\nPlace: fps, slowest 1%, graphics ms, processor ms, triangles, draw calls (at full sharpness, no limit)\n${r.rows.map(q => `  ${q.name}: ${f(q.fps)}, ${f(q.low)}, ${q.gpu.toFixed(1)}, ${q.cpu.toFixed(1)}, ${(q.tris / 1e6).toFixed(2)}M, ${q.calls}`).join('\n')}\n\nGraphics chip, average frame\n${list(r.pass)}\n\nProcessor, average frame\n${list(r.sys)}`;
}
/** The result as a page of the menu. */
export function report(P, r, again) {
  const ok = r.held > r.goal * 0.96, bad = r.rows.filter(q => q.fps < r.goal * 0.96).map(q => q.name), f = v => v.toFixed(v < 10 ? 1 : 0), bars = (t, a) => { const m = Math.max(...a.map(q => q[1]), 1); return `<section><h3>${t} <small>${f(a.reduce((s, q) => s + q[1], 0))} ms a frame</small></h3><ul class="bars">${a.slice(0, 9).map(([k, v]) => `<li><span>${k}</span><i><i style="width:${(v / m * 100).toFixed(1)}%"></i></i><b>${v.toFixed(1)}</b></li>`).join('')}</ul></section>`; };
  P.innerHTML = `<div class="verdict"><h2>${ok ? `Holds ${r.goal} fps` : `Reaches ${f(r.held)} of ${r.goal} fps`}</h2><p>${r.late} late of ${r.of} frames in ${r.where}, now set to ${Math.round(r.dyn * 100)}% sharpness.${bad.length ? ` At full sharpness these dip below ${r.goal}: ${bad.join(', ')}.` : ' Every scene clears it at full sharpness too.'}</p><div class="do"><button class="main" id="bcopy">Copy results</button><button class="plain" id="bagain">Run again</button></div></div>
    <table class="runs"><thead><tr><th>At full sharpness</th><th>fps</th><th>Slowest</th><th>Graphics ms</th><th>Processor ms</th></tr></thead><tbody>${r.rows.map(q => `<tr><td>${q.name}</td><td>${f(q.fps)}</td><td>${f(q.low)}</td><td>${q.gpu.toFixed(1)}</td><td>${q.cpu.toFixed(1)}</td></tr>`).join('')}</tbody></table>
    <div class="cost">${bars('Graphics chip', r.pass)}${bars('Processor', r.sys)}</div><p class="fine">${r.chip.replace(/[<&]/g, '')}. ${r.size} pixels on screen, drawn at ${r.inner}. The two chips work side by side, so the slower one sets the pace.</p>`;
  const c = P.querySelector('#bcopy'); c.onclick = async () => { const s = plain(r); try { await navigator.clipboard.writeText(s); c.textContent = 'Copied'; } catch { let t = P.querySelector('textarea'); if (!t) { t = document.createElement('textarea'); t.readOnly = true; t.setAttribute('aria-label', 'Results as text'); P.querySelector('.verdict').append(t); } t.value = s; t.focus(); t.select(); let done = false; try { done = document.execCommand('copy'); } catch { /* the text is selected */ } c.textContent = done ? 'Copied' : 'Select and copy below'; } }; P.querySelector('#bagain').onclick = again;
}
