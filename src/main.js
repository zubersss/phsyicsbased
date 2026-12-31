// Boot order, the simulation loop and the glue between systems.
import * as THREE from 'three';
import { V3, clamp, lerp, damp, rand, smooth, nextTask, TAU } from './core/util.js';
import { Fields, F } from './physics/fields.js';
import { Renderer, QUALITY } from './render/pipeline.js';
import { loadMaterials, loadLight } from './render/materials.js';
import { loadMagus } from './player/wizard.js';
import { loadModel } from './render/model.js';
import { strokeTexture, leafAtlas, noiseTable } from './render/textures.js';
import { Particles, Rain, PT } from './render/particles.js';
import { Terrain, TerrainMesh, SPRINGS } from './world/terrain.js';
import { Stage } from './world/stage.js';
import { Vegetation } from './world/vegetation.js';
import { FarForest } from './world/far.js';
import { Ships } from './life/ships.js';
import { Aloft } from './world/aloft.js';
import { Hearths } from './world/hearths.js';
import { Litter } from './world/litter.js';
import { Heft } from './world/heft.js';
import { Grass } from './world/grass.js';
import { Ground } from './world/ground.js';
import { Sky } from './world/sky.js';
import { Water } from './world/water.js';
import { Props } from './world/props.js';
import { Village } from './world/village.js';
import { Destruction } from './world/destruction.js';
import { Blade } from './world/blade.js';
import { Globes } from './world/globes.js';
import { Flood } from './world/flood.js';
import { Rills } from './world/rill.js';
import { Earth } from './world/earth.js';
import { Physics, RAPIER } from './physics/world.js';
import { Player } from './player/controller.js';
import { Weave } from './player/weave.js';
import { Ebb } from './world/ebb.js';
import { Bend } from './world/bend.js';
import { Powers } from './player/powers.js';
import { Magic } from './render/magic.js';
import { Prints } from './render/prints.js';
import { Whirl } from './render/whirl.js';
import { Fronts } from './world/front.js';
import { Fired } from './life/fired.js';
import { Fauna } from './life/fauna.js';
import { Folk } from './life/folk.js';
import { Small } from './life/small.js';
import { Ages } from './world/ages.js';
import { Audio } from './audio.js';
import { UI } from './ui.js';

const params = new URLSearchParams(location.search), TEST = params.has('test');
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('verdigris:' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('verdigris:' + k, JSON.stringify(v)); } catch { /* private mode */ } } };
const mobile = matchMedia('(pointer: coarse)').matches;
/** Is this one of the fast phone chips (a Galaxy S23 Ultra has an Adreno 740)? If the browser will not say, start low; the governor climbs from there.
 *  Every iPhone calls itself "Apple GPU", the oldest and the newest alike, so that is only a first guess: see rate(). */
function strong() { try { const g = document.createElement('canvas').getContext('webgl2'), x = g.getExtension('WEBGL_debug_renderer_info'), n = String(g.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : g.RENDERER)); g.getExtension('WEBGL_lose_context')?.loseContext(); return /Adreno[^0-9]*(7[3-9]\d|8[2-9]\d)|Immortalis|Mali-G7(1[05]|2\d)|Xclipse 9|Apple/i.test(n); } catch { return false; } }

class Game {
  constructor() { this.store = store; this.mobile = mobile; this.test = TEST; this.paused = true; this.time = 0; this.strain = 0; this.clock = { t: 0, v: 0, rate: 1 }; this.focus = V3(); this.found = new Set(); this.obstacles = []; this.fps = store.get('fps', mobile ? 30 : 0); this.ui = new UI(this); this.stats = { fps: 60, ms: 16 }; this.tasks = []; }

  async boot() {
    const ui = this.ui, step = async (p, msg, fn) => { ui.progress(p, msg); await nextTask(); return fn(); };
    const canvas = document.getElementById('view'), shared = { uniforms: { uTime: { value: 0 } }, debug: TEST, fine: mobile && store.get('rated2', null)?.fine }; this.canvas = canvas; this.shared = shared;
    const rated = mobile ? store.get('rated2', null) : null; this.quality = params.get('q') || store.get('quality', null) || rated?.q || (mobile ? strong() ? 'phone' : 'low' : 'medium');
    if (!QUALITY[this.quality]) this.quality = 'medium';
    this.fields = new Fields(this.clock); Object.assign(shared.uniforms, this.fields.uniforms);
    this.terrain = new Terrain(); await this.terrain.load(p => ui.progress(0.04 + p * 0.22, 'Raising the hills')); Object.assign(shared.uniforms, this.terrain.uniforms);
    this.ebb = new Ebb(this); this.bend = new Bend(this); Object.assign(shared.uniforms, this.ebb.u, this.bend.u); this.stage = new Stage(this); const ice = V3(); this.terrain.isIce = (x, z) => { const T = this.terrain; return T.land(x, z, 3) > 0.82 && T.natural(x, z) > -2 && Math.hypot(x - SPRINGS.x, z - SPRINGS.z) > SPRINGS.r + 14 && T.flowAt(x, z, ice).lengthSq() < 0.4; }; // still water freezes over in Moonveil
    await step(0.28, 'Laying soil', () => { this.ground = new Ground(this.terrain); Object.assign(shared.uniforms, this.ground.uniforms); });
    await step(0.31, 'Gathering clouds', () => { this.sky = new Sky(shared, this.fields, this.clock); });
    let atlas; await step(0.34, 'Laying out bark and stone', async () => { const [{ tMatA, tMatB }, light] = await Promise.all([loadMaterials(), loadLight()]); Object.assign(shared.uniforms, { tMatA, tMatB, ...light }); });
    const fired = Fired.load(); const magus = loadMagus(this.quality === 'low' || this.quality === 'phone' ? 1024 : 2048); magus.catch(() => {}); const folk = loadModel('folk', this.quality === 'low' || this.quality === 'phone' ? 1024 : 2048); folk.catch(() => {});
    await step(0.38, 'Pressing leaves', async () => { shared.uniforms.tStroke = { value: strokeTexture() }; shared.uniforms.tNoise = { value: noiseTable() }; const [leaves, slopes] = await leafAtlas(); atlas = leaves; shared.uniforms.tLeafN = { value: slopes }; });
    await step(0.42, 'Grinding lenses', () => { this.R = new Renderer(canvas, shared, this.quality); this.R.focus = this.focus; this.R.bend = this.bend; this.ground.attach(this.R); this.stage.box(); this.R.paintAmount = store.get('oil', 0); const t = store.get('tune5', null); if (t?.q === this.quality && !TEST) this.R.dyn = clamp(+t.d || 1, this.softest(), this.sharpest()); });
    const R = this.R;
    await step(0.47, 'Painting the ground', () => { this.tmesh = new TerrainMesh(R, this.terrain); });
    await step(0.52, 'Growing the forest', () => { this.veg = new Vegetation(R, this.terrain, atlas); this.far = new FarForest(R, this.terrain, this.veg); this.aloft = new Aloft(R, this.terrain); });
    await step(0.60, 'Sowing grass', () => { this.push = Array.from({ length: 6 }, () => new THREE.Vector4(0, -99, 0, 0.01)); // never of no size at all: that would press flat every flower there is
       this.grass = new Grass(R, atlas, this.push); });
    await step(0.64, 'Filling the river', () => { this.water = new Water(R, this.terrain); this.fx = new Particles(R, atlas); this.rainFx = new Rain(R); });
    await step(0.68, 'Switching on gravity', async () => { this.phys = await new Physics().init(this.terrain, this.clock, this.fields); this.props = new Props(R, this.phys); this.destroy = new Destruction(this); this.blade = new Blade(this); this.globes = new Globes(this); this.earth = new Earth(this); this.flood = new Flood(this); this.rills = new Rills(this); for (const p of [this.earth, this.phys, this.flood, this.ground, this.grass]) this.stage.add(p); this.phys.moved(); });
    await step(0.74, 'Building Hollowford', () => { this.village = new Village(this); this.litter = new Litter(R, this.terrain, this); this.heft = new Heft(this); });
    await step(0.80, 'Stitching a robe', async () => { shared.magus = await magus; this.magic = new Magic(this); this.whirl = new Whirl(this); this.prints = new Prints(this); this.fronts = new Fronts(this); this.player = new Player(this); this.powers = new Powers(this); this.weave = new Weave(this); });
    await step(0.86, 'Waking the animals', async () => { this.fired = await fired; this.fauna = new Fauna(this); this.fired = null; });
    await step(0.91, 'Waking the villagers', async () => { shared.folk = await folk; this.folk = new Folk(this); this.ships = new Ships(this); this.ages = new Ages(this); this.small = new Small(this, this.quality === 'low' || this.quality === 'phone' ? 32 : 48); });
    await step(0.95, 'Tuning the wind', () => { this.audio = new Audio(this); });
    R.ground = (x, z) => Math.max(this.terrain.height(x, z), this.terrain.waterLevel(x, z));
    R.onShadow = (i, c, r) => { this.tmesh.updateShadow(i, R); this.veg.updateShadow(i, R); };
    R.onView = cam => { R.veil.update(cam, this.terrain, R.reset > 0); if (this.turned(cam)) { this.tmesh.update(cam.position, R.frustum); this.veg.update(cam.position, R.frustum); } this.destroy.timber.draw(cam.position, R.frustum); this.water.see(); this.far.see(cam.position, R.view.h, cam.fov); for (const r of R.racks) r.begin(0); for (const s of R.casters) s.see?.(R); for (const r of R.racks) r.end(0); this.grass.update(cam.position, R.frustum, this.terrain); };
    this.resize(); addEventListener('resize', () => this.resize()); if (window.ResizeObserver) new ResizeObserver(() => { if (canvas.clientWidth !== this.wide || canvas.clientHeight !== this.tall) this.resize(); }).observe(canvas); // an iPhone says that it was turned before it knows its new size
    await step(0.96, 'Letting the light in', () => { this.sky.look(this.terrain.biome(this.focus.x, this.focus.z), 0, R); for (const r of R.racks) r.seal(); this.update(1 / 60); R.later = [this.destroy.rockSurf.main, this.destroy.rockSurf.shadow, this.blade.clod.main, this.blade.clod.shadow, this.destroy.woods.surf.main, this.destroy.woods.surf.shadow, ...this.veg.sawn(), this.fx.simMat, this.fx.emitMat, this.water.sim]; return R.ready(k => ui.progress(0.96 + k * 0.03, 'Letting the light in')); });
    await step(0.99, 'Letting the light in', () => { R.rehearse(); this.blade.limber(); this.render(); const no = R.refused(); if (no.length) { console.warn('Shaders refused:', no.join(', ')); if (no.some(n => R.vital.has(n))) throw new Error('shader refused: ' + no.join(', ')); } });
    if (mobile && !rated && (params.has('rate') || !TEST && !params.has('q') && !store.get('quality', null))) await step(0.99, 'Measuring this phone', () => this.rate());
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.keep(); this.paused = true; if (!document.hidden && rated) store.set('rated2', null); ui.lost(); }); // iOS takes the picture from a game in the background when it needs the memory
    ui.ready(); this.last = performance.now(); if (!params.has('still')) requestAnimationFrame(t => this.loop(t));
  }
  resize() { this.dirty = 3; const w = this.wide = this.canvas.clientWidth || innerWidth, h = this.tall = this.canvas.clientHeight || innerHeight; this.ui.edges(); this.R.resize(w, h, devicePixelRatio || 1); }
  /** Where the wearer stands, for the day the phone throws the page away behind their back. */
  keep() { if (!TEST && this.ui.began && this.player) store.set('place', { p: this.player.p.toArray(), hour: this.sky.hour, found: [...this.found], at: Date.now() }); }
  /** The first time only: how long does this phone need for a picture of this valley? The names of the chips say little, so it is measured,
   *  and the best picture that leaves half the time to spare is taken: a phone in the hand grows warm, and then slower. */
  async rate() {
    const R = this.R, gap = 1000 / (this.fps || 30), look = async () => { const a = [], t0 = performance.now(); for (let i = 0; i < 40 && (i < 8 || performance.now() - t0 < 450) && performance.now() - t0 < 2500; i++) { a.push(R.weigh()); await nextTask(); } const b = a.slice(a.length >> 1); return b.reduce((s, v) => s + v, 0) / b.length; };
    const seen = [], set = (q, fine) => { R.fine = fine; this.quality = q; R.setQuality(q); this.water.setQuality(); this.fx.setQuality(); R.reset = 2; return R.ready(); }, measure = async () => { const t = await look(); seen.push(`${this.quality}${R.fine ? ', every pixel' : ''}: ${t.toFixed(1)} ms`); return t; };
    let q = this.quality, ms = await measure(), fine = false, d = 1;
    /** Would this be better, and is there room for it? If not, go back. */
    const climb = async (n, f = false) => { await set(n, f); const t = await measure(); if (t < gap * 0.52) { q = n; fine = f; ms = t; return true; } await set(q, fine); return false; };
    if (ms > gap * 1.5 && q !== 'low') { await set(q = 'low', false); ms = await measure(); }
    if (q === 'low' && ms < gap * 0.3) await climb('phone');
    if (q === 'phone' && ms < gap * 0.45) await climb('ultra') || await climb('high');
    if (q === 'ultra' && ms < gap * 0.38) await climb('ultra', true);
    if (ms > gap * 0.7) d = clamp(Math.sqrt(gap * 0.65 / ms), this.softest(), 1); R.dyn = d; this.resize(); store.set('rated2', { q, fine, seen }); store.set('tune5', { q, d }); return seen;
  }
  setQuality(q) { this.quality = q; store.set('quality', q); this.R.setQuality(q); this.water.setQuality(); this.fx.setQuality(); this.R.reset = 2; this.dirty = 3; }

  loop(t) {
    requestAnimationFrame(q => this.loop(q)); if (this.bench) { this.last = t; this.bench.tick(t); return; }
    const gap = this.fps ? 1000 / this.fps : 0; if (gap && t - this.last < gap - 4) return; // evenly spaced frames look smoother than more of them, unevenly, and keep a phone cool
    const raw = Math.max(0, t - this.last) / 1000; this.last = t; if (document.hidden) return; const dt = clamp(raw, 0.001, 0.05);
    if (this.paused && !this.menu) { if (this.dirty > 0) { this.dirty--; this.render(); } return; } // a paused world costs nothing
    const a = performance.now(); this.update(dt); this.render(); const ms = performance.now() - a; this.pace(ms); this.adapt(raw, ms);
  }
  /** How hard the processor is pressed, 0 to 1. Fewer pixels do not help it, so when it falls behind, what nobody would miss is done half as often:
   *  the shade underfoot, the steps of animals far off, the folds of the robe, the crumbling of the ground. */
  pace(ms) { if (TEST) return; const gap = 1000 / (this.fps || (mobile ? 30 : 60)), k = clamp((ms / gap - 0.66) / 0.24); this.strain += (k - this.strain) * (k > this.strain ? 0.3 : 0.02); this.R.strained = this.strain > (this.R.strained ? 0.25 : 0.6); }
  /** The most detail worth drawing: past a full-size picture there is nothing left to see. */
  sharpest() { return mobile && this.quality === 'low' ? 1 : 1.3; }
  /** And the least: below this the eye sees the pixels before it sees the pace. */
  softest() { return this.quality === 'low' ? 0.5 : 0.65; }
  tune(d) { store.set('tune5', { q: this.quality, d }); this.trial = this.firm = this.ceil = this.wins = this.win = null; if (this.R.dyn !== d) { this.R.dyn = d; this.resize(); } }
  /** Hold the frame rate by trading resolution, then quality tier. It looks at late frames and at how long each chip was busy,
   *  gives way at once, and climbs back only when there was time to spare for a while. */
  adapt(raw, cpu) {
    if (raw > 0.5) return; const s = this.stats, R = this.R, W = this.win ||= { t: 0, n: 0, late: 0, cpu: 0 }, cap = this.fps, gap = 1000 / (cap || (mobile ? 30 : 48)); s.ms = lerp(s.ms, raw * 1000, 0.06); s.fps = 1000 / s.ms; if (W.n % 6 === 0) R.stopwatch();
    W.t += raw; W.n++; W.cpu += cpu; if (raw * 1000 > gap * 1.22) W.late++; if (W.t < 1.5) return; const ms = W.t * 1000 / W.n, late = W.late / W.n, busy = W.cpu / W.n, gpu = R.gpuMs; this.win = null; s.cpu = busy; s.gpu = gpu;
    const auto = !store.get('quality', null), names = Object.keys(QUALITY), at = names.indexOf(this.quality), tier = q => { this.quality = q; if (mobile) store.set('rated2', { ...store.get('rated2', {}), q }); R.setQuality(q); this.water.setQuality(); this.fx.setQuality(); R.reset = 2; this.wins = 0; this.trial = this.ceil = null; }; let d = R.dyn; const least = this.softest(), T = this.trial;
    if (T && ++T.n > 1) { this.trial = null; if (ms > T.ms * 0.97 && late > 0.12) { this.ceil = null; R.dyn = T.d; this.resize(); store.set('tune5', { q: this.quality, d: T.d }); this.firm = 40; return; } } // fewer pixels made it no faster, so have them back
    if (this.firm > 0) this.firm--;
    if (this.ceil && (this.ceil.t -= 1) <= 0) this.ceil = null;
    if (late > 0.12 && ms > gap * 1.06) { this.wins = 0; if (busy > gap * 0.9 && gpu < gap * 0.75) return; // the processor is behind, and fewer pixels would not help it
      if (d <= least + 0.02) { this.slow = (this.slow || 0) + 1; if (this.slow > 4 && ms > gap * 1.35 && auto && at > 0) { this.slow = 0; tier(names[at - 1]); return; } } else this.slow = 0;
      if (this.firm > 0 || this.trial || d <= least) return; this.trial = { d: R.dyn, ms, n: 0 }; this.ceil = { d: d - 0.04, t: 30 }; d *= clamp(Math.sqrt(gap * 0.92 / ms), 0.8, 0.96);
    } else if (late < 0.04 && (cap ? gpu < gap * 0.62 : ms < gap * 0.86)) { this.slow = 0; if (++this.wins > 2) { this.wins = 0; if (d < 1 || cap && gpu < gap * 0.5) d += 0.05; else if (mobile && this.quality === 'low' && !this.rose && auto && gpu < gap * 0.4) { this.rose = true; tier('phone'); return; } }
    } else this.wins = 0;
    d = clamp(d, least, this.ceil ? Math.max(least, this.ceil.d) : this.sharpest()); if (Math.abs(d - R.dyn) > 0.025) { R.dyn = d; this.resize(); store.set('tune5', { q: this.quality, d }); }
  }

  update(dt) {
    const { clock, fields } = this, live = !this.paused; if (this.paused && !this.menu) return; const cdt = dt * clock.rate; clock.t = Math.max(0, clock.t + cdt); clock.v = Math.max(0, clock.v + dt * clamp(clock.rate, -7, 7)); this.time += dt; this.shared.uniforms.uTime.value = clock.v; const rew = clock.rate < 0;
    // When time runs fast, whatever can keep up does; the sky, the crops and the forest take the whole of it.
    const fast = Math.max(1, clock.rate), quick = dt * Math.min(fast, 12);
    this.R.stir = true; this.travel(); const at = this.prof; at?.cpu('Magus and powers'); this.player.input(dt, live); this.powers.update(dt, live); const jobs = this.tasks; this.tasks = []; for (const f of jobs) if (f(dt)) this.tasks.push(f); fields.update(dt); this.weave.tick(dt); this.ebb.tick(dt); this.bend.tick(dt); this.water.stand(dt, this); this.sky.tick(dt, this);
    at?.cpu('Physics'); if (!rew) this.phys.step(dt * Math.min(fast, 6), this, fast > 1.2 ? 6 : this.mobile ? 2 : 3); else this.phys.rewind(dt);
    at?.cpu('Plants and ground'); this.ground.tick(quick, this); this.veg.tick(rew ? 0 : quick, this); at?.cpu('Houses and wreckage'); this.village.tick(dt, this); this.destroy.tick(dt); this.blade.tick(dt); this.earth.tick(dt); at?.cpu('Water'); this.globes.tick(rew ? dt : dt * Math.min(fast, 4)); this.flood.tick(dt); this.rills.tick(dt * clamp(clock.rate, 0, 3)); this.heft.tick(dt * clamp(clock.rate, 0, 3), dt);
    at?.cpu('Magus and powers'); this.player.update(dt); at?.cpu('Animals and people'); this.life(dt, fast); at?.cpu('Particles'); this.ambience(dt); this.pushers();
    this.fx.tick(clamp(dt * clock.rate, -0.1, 0.1)); const cold = this.terrain.biome(this.focus.x, this.focus.z)[3]; this.rainFx.tick(dt, clamp(clock.rate, -7, 7), this.sky, cold, Math.min(1, 0.3 + this.R.q.grass * 0.7)); at?.cpu('Water'); this.water.tick(this.focus, this.sky.rain, clock.rate); this.water.mist(dt, this);
    at?.cpu('Particles'); this.lamps(); this.prints.tick(); this.aloft.update(this.R.cam.position, this.aloft.t = (this.aloft.t || 40) + dt * clamp(clock.rate, -4, 6), dt); (this.hearths ||= new Hearths(this)).tick(); this.magic.update(dt); this.whirl.tick(dt, clamp(clock.rate, -7, 7)); this.fronts.tick(dt); this.ages.tick(dt); this.sky.look(this.terrain.biome(this.R.cam.position.x, this.R.cam.position.z), dt, this.R); at?.cpu('Sound and interface'); this.audio?.tick(dt); this.ui.tick(dt); at?.cpu(null);
  }
  /** Bring the land along: the stage, the forest and the fine surface of the water follow the wearer. */
  /** Where the living part of the land should lie: round the wearer, and from high up further out, where they are looking. */
  heart() { const P = this.player, p = P.p, up = p.y - this.terrain.height(p.x, p.z), k = clamp((up - 60) / 140) * Math.min(230, up / Math.tan(Math.max(0.25, -P.cp))), q = this._heart ||= p.clone(); this.stage.slack = 60 + 55 * clamp((up - 60) / 140); return q.set(p.x + Math.sin(P.cy) * k, p.y, p.z + Math.cos(P.cy) * k); }
  travel(now) { const p = this.player.p; this.stage.follow(this.heart(), now); this.veg.gather(p, now ? 1e9 : 1); if (!this.far.ready) this.far.bake(now ? 1e9 : 3); this.far.tick(); this.litter.follow(p, now); this.water.follow(p, now); }
  /** Creatures and people live through fast time in ordinary steps, as many as the frame can afford. */
  life(dt, fast) {
    this.small.tick(dt * Math.max(0, Math.min(2, fast))); this.ships.tick(dt * clamp(fast, 0, 4)); if (fast < 1.2) { this.fauna.tick(dt); this.folk.tick(dt); return; } const h = Math.min(0.1, dt * fast), n = Math.min(24, Math.ceil(dt * fast / h)), t0 = performance.now(); for (let i = 0; i < n; i++) { const last = i === n - 1 || performance.now() - t0 > 7; this.fauna.tick(h, last); this.folk.tick(h, last); if (last) break; }
  }
  /** Has the view moved enough for the land and the woods to be picked out anew? Always, unless the processor is behind. */
  turned(cam) { const L = this.sawn ||= { p: V3(1e9), d: V3(), n: 0 }, d = cam.getWorldDirection(V3()); if (this.R.strained && !L.n && !this.R.reset && !this.bend.on && L.p.distanceToSquared(cam.position) < 0.09 && L.d.dot(d) > 0.99985) { L.n = 1; return false; } L.n = 0; L.p.copy(cam.position); L.d.copy(d); return true; }
  render() { const p = this.player.p; this.R.hero?.set(p.x, p.y - 0.05, p.z, this.menu ? 0.6 : 1); this.R.render(); this.R.lights.length = 0; }
  /** What presses the grass down: the wearer, then whoever is nearest. */
  pushers() {
    const P = this.push, p = this.player.p, { x, z } = this.focus, B = this.nigh ||= Array.from({ length: 5 }, () => ({ q: 0, p: null, r: 0 })); P[0].set(p.x, p.y, p.z, 0.85); let n = 0;
    const by = (o, r) => { const a = o.x - x, b = o.z - z, q = a * a + b * b; if (q > 1600 || n === 5 && q >= B[4].q) return; let i = n < 5 ? n++ : 4; const e = B[i]; while (i > 0 && B[i - 1].q > q) { B[i] = B[i - 1]; i--; } B[i] = e; e.q = q; e.p = o; e.r = r; }; // only the five nearest are kept
    for (const a of this.fauna.list) if (a.alive !== false && !a.bird) by(a.p, a.size * 0.7); for (const a of this.folk.list) by(a.p, 0.55); for (const b of this.phys.list) if (!b.fixed && b.area > 0.3 && b.enabled) by(b.p, 0.8);
    for (let i = 0; i < 5; i++) { const e = B[i]; if (i < n) P[i + 1].set(e.p.x, e.p.y, e.p.z, e.r); else P[i + 1].set(0, -99, 0, 0.01); }
  }
  lamps() { const R = this.R, L = this.lit ||= []; if (!((this.lampN = (this.lampN || 0) + 1) % 20) || !L.length) { L.length = 0; for (const b of this.phys.list) if (b.lamp) L.push(b); } for (const b of L) if (b.enabled && !b.gone && b.p.distanceToSquared(this.focus) < 4900) { const k = b.ts < 0.5 ? 1.3 : 1 + 0.12 * Math.sin(this.clock.t * 11 + b.tint * 40); R.light(b.p, 8, b.lamp[0] * 3.4 * k, b.lamp[1] * 3.4 * k, b.lamp[2] * 3.4 * k); } }

  /** Leaves, embers, motes, snow: each country has its own air. */
  ambience(dt) {
    if (this.clock.rate < 0) return; const T = this.terrain, c = this.R.cam.position, b = T.biome(c.x, c.z), fx = this.fx, p = V3(), v = V3(), at = (r, h0, h1) => { const a = rand() * TAU, d = Math.sqrt(rand()) * r; p.set(c.x + Math.cos(a) * d, 0, c.z + Math.sin(a) * d); p.y = T.height(p.x, p.z) + lerp(h0, h1, rand()); return p; }, chance = r => rand() < r * dt, gust = this.fields.wind.length() / 2.5;
    if (b[0] > 0.3) { for (let i = 0; i < 3; i++) if (chance(5 * gust)) { at(30, 5, 13); if (T.depth(p.x, p.z) < 0) fx.emit(PT.LEAF, p, v.set(0, -0.5, 0), 9, 0.13 + rand() * 0.07, rand() * 0.75); } if (this.sky.night > 0.35 && this.sky.rain < 0.2) { for (let i = 0; i < 2; i++) if (chance(12)) fx.emit(PT.FIREFLY, at(34, 0.4, 2.6), v.set(rand() - 0.5, 0.1, rand() - 0.5), 7, 0.05); } else if (chance(16)) fx.emit(PT.MOTE, at(18, 0.3, 5), v.set(0, 0.05, 0), 6, 0.018 + rand() * 0.02); }
    if (b[1] > 0.3) { if (chance(6 * gust)) fx.emit(PT.DUST, at(40, 0, 0.6), v.copy(this.fields.wind).multiplyScalar(0.7), 4, 0.9 + rand(), 0.1); if (chance(10)) fx.emit(PT.MOTE, at(20, 0.4, 5), v.set(0, 0, 0), 6, 0.02); }
    if (b[2] > 0.3) { if (this.sky.night > 0.3) { for (let i = 0; i < 3; i++) if (chance(14)) fx.emit(PT.FIREFLY, at(36, 0.4, 3), v.set(rand() - 0.5, 0.1, rand() - 0.5), 7, 0.05); } else for (let i = 0; i < 2; i++) if (chance(13)) fx.emit(PT.MOTE, at(20, 0.3, 6), v.set(0, 0.06, 0), 7, 0.018 + rand() * 0.02); if (chance(2.4) && this.sky.rain < 0.4) { at(70, 0, 0); p.y = Math.max(p.y, T.waterLevel(p.x, p.z)) + 0.4; fx.emit(PT.SMOKE, p, v.set(0.3, 0.05, 0.1), 11, 3 + rand() * 3, 1.5); } if (chance(1.6 * gust)) fx.emit(PT.LEAF, at(26, 5, 12), v.set(0, -0.4, 0), 9, 0.11, rand() * 0.22); }
    if (b[3] > 0.3) { for (let i = 0; i < 3; i++) if (chance(10 * gust)) fx.emit(PT.SNOW, at(26, 0.5, 8), v.copy(this.fields.wind).multiplyScalar(0.6), 6, 0.025 + rand() * 0.02); }
  }

  // --- things any system may ask for
  splash(p, r, amp) { this.water.splash(p, r, amp); const n = Math.min(26, 5 + amp * 8 | 0); this.fx.burst(PT.SPLASH, p, n, { r: r * 0.6, speed: 1.5 + amp * 1.4, up: 1.6 + amp, life: 0.8, size: 0.06 + amp * 0.03 }); this.audio?.at('splash', p, clamp(amp * 0.5, 0.1, 1)); }
  thud(b, sp) { this.audio?.at(b.metal ? 'clang' : b.kind === 'shard' && b.stone ? 'stone' : 'thud', b.p, clamp(sp * 0.08, 0.05, 0.9)); if (sp > 4 && this.terrain.height(b.p.x, b.p.z) > b.p.y - b.area - 0.6) this.fx.burst(PT.DUST, b.p, Math.min(8, sp | 0), { r: 0.4, speed: 1.2, life: 1.2, size: 0.35, hue: 0.1 }); }
  /** Knock living things outward from a point. */
  shove(p, r, k) { for (const L of [this.fauna.list, this.folk.list]) for (const a of L) if (!a.gone && !a.inside && a.p.distanceTo(p) < r) { const d = V3().subVectors(a.p, p).setY(0).normalize(); a.fling(d.multiplyScalar(k).setY(k * 0.7)); } }
  breakBody(b, where, burnt) { this.destroy.breakBody(b, where, burnt); }
  lightningFromSky(x, z) { this.powers.skyStrike(x, z); }
  note(id) { if (this.bench || this.found.has(id)) return; this.found.add(id); this.ui.discover(id); this.folk?.news(id); }
  say(who, text) { this.ui.say(who, text); }
}

const game = new Game(); window.game = game; if (TEST) Object.assign(window, { THREE, V3, F, PT, RAPIER, smooth, damp });
const start = () => game.boot().catch(e => { console.error(e); game.ui.fail(e); });
window.claude?.hot?.snapshot?.(() => ({ hour: game.sky?.hour, p: game.player?.p.toArray(), found: [...game.found] }));
const place = TEST ? null : store.get('place', null), back = place && Date.now() - place.at < 9e5 ? place : null; // away for less than a quarter of an hour: carry on from there
if (window.claude?.hot?.ready) window.claude.hot.ready(d => { game.saved = d || back; start(); }); else { game.saved = window.claude?.hot?.data || back; start(); }
