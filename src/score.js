// The music. Each country has a piece of its own, the night has another; they are played once and then leave the
// place to its birds for a while. Tear the land about and a darker one comes up under it, and sinks away with the dust.
// The pieces are written in tools/music/score.py. They are streamed, so that a phone never holds a whole one unpacked.
import { clamp, damp, rand, smooth } from './core/util.js';

const PLACE = ['valley', 'ember', 'moss', 'peaks'], LEVEL = { valley: 0.6, night: 0.62, ember: 0.58, moss: 0.58, peaks: 0.62, storm: 0.85, found: 0.6, dawn: 0.95 };
const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';
export class Score {
  constructor(sim) { this.sim = sim; this.heat = 0; this.wait = 0; this.name = null; this.files = new Map(); this.on = false; }
  /** A piece as something a player can be pointed at; asked for once, kept packed as it came. */
  get(name) { let f = this.files.get(name); if (!f) { f = fetch(new URL(`assets/music/${name}.mp3`, document.baseURI)).then(r => r.ok ? r.blob() : Promise.reject(r.status)).then(b => URL.createObjectURL(b)); f.catch(() => this.files.delete(name)); this.files.set(name, f); } return f; }
  /** From a touch: three players, each allowed to sound from now on. */
  start(c, out) {
    if (this.on || typeof Audio_ === 'undefined') return; this.c = c; this.gain = c.createGain(); this.gain.gain.value = 1; this.gain.connect(out);
    const deck = () => { const el = new Audio_(); el.preload = 'auto'; el.src = SILENCE; el.play?.()?.catch?.(() => {}); const g = c.createGain(); g.gain.value = 0; c.createMediaElementSource(el).connect(g).connect(this.gain); return { el, g, name: null, k: 0 }; };
    this.place = deck(); this.storm = deck(); this.call = deck(); this.storm.el.loop = true; this.on = true; this.get('storm').catch(() => {});
  }
  async put(d, name, k, fade = 1.5) { d.name = name; try { const u = await this.get(name); if (d.name !== name) return; d.el.src = u; d.el.currentTime = 0; await d.el.play(); this.fade(d, k, fade); } catch { d.name = null; } }
  fade(d, k, s) { d.k = k; const g = d.g.gain, t = this.c.currentTime; g.cancelScheduledValues(t); g.setTargetAtTime(k, t, Math.max(0.02, s / 3)); }
  /** A short call over everything: the first sight of the valley, a thing found out. */
  sting(name) { if (!this.on || !this.sim.store.get('music', 1)) return; if (name === 'found' && this.call.name && !this.call.el.ended) return; this.put(this.call, name, LEVEL[name], 0.05); if (name === 'dawn') this.wait = 24; }
  /** Something heavy has happened: 1 is a great blow. */
  stir(x) { this.heat = Math.min(2.2, this.heat + x); }
  hold(on) { if (!this.on) return; for (const d of [this.place, this.storm, this.call]) if (on) { d.held = !d.el.paused; d.el.pause(); } else if (d.held) { d.held = false; d.el.play()?.catch?.(() => {}); } }
  tick(dt) {
    if (!this.on) return; const S = this.sim, sky = S.sky, f = S.focus, want = sky.night > 0.6 ? 'night' : PLACE[S.terrain.biomeId(f.x, f.z)], off = !S.store.get('music', 1), P = this.place, W = this.storm;
    // how wild it is: what has just been done, what still goes on, and the weather
    let going = 0; for (const q of S.fields.list) if (!q.dead && !q.updraft) { if (q.type === 3) going = Math.max(going, smooth(16, 70, q.r * 2)); else if (q.type === 4) going = 1; } if (S.clock.rate < 0) going = 0; this.heat = Math.max(0, this.heat - dt * (this.heat > 1 ? 0.10 : 0.075)); const wild = Math.max(this.heat, going * 1.2, sky.storm > 0.55 ? 0.55 : 0);
    if (!off && !this.wild && wild > 0.95) { this.wild = true; this.calm = 0; if (W.name !== 'storm' || W.el.paused) this.put(W, 'storm', LEVEL.storm, 2.4); else this.fade(W, LEVEL.storm, 2); this.duck(0.12, 2); }
    if (this.wild) { this.calm = wild < 0.35 || off ? this.calm + dt : 0; if (this.calm > 4 || off) { this.wild = false; this.fade(W, 0, 6); this.stopAt = 7; this.duck(1, 8); } } else if ((this.stopAt = (this.stopAt || 0) - dt) < 0 && !W.el.paused && W.k === 0) { W.el.pause(); W.name = null; }
    const folk = S.folk, bard = folk?.playing > 0 && folk.sites?.fire && Math.hypot(f.x - folk.sites.fire.x, f.z - folk.sites.fire.z) < 45; if (bard !== this.bard) { this.bard = bard; if (!this.wild) this.duck(bard ? 0.1 : 1, 3); }
    // the piece of the place
    if (want !== this.want) { this.want = want; this.since = 0; } this.since += dt; const playing = P.name && !P.el.ended && !P.el.paused;
    if (off) { if (playing && P.k > 0) { this.fade(P, 0, 1); this.name = null; this.wait = 1; } if (P.k === 0 && !P.el.paused && (this.wait -= dt) < -2) { P.el.pause(); P.name = null; } return; }
    if (playing) { if (this.since > 9 && P.name !== want && P.k > 0) { this.fade(P, 0, 6); this.wait = 9 + rand() * 6; this.leaving = 7; } if (this.leaving > 0 && (this.leaving -= dt) <= 0) { P.el.pause(); P.name = null; } return; }
    if (P.name && P.el.ended) { P.name = null; this.wait = 45 + rand() * 50; } // then only the wind for a while
    if ((this.wait -= dt) < 0 && !P.name && this.since > 3 && !this.wild) this.put(P, want, LEVEL[want] * (this.low ?? 1), 1);
  }
  duck(k, s) { this.low = k; if (this.place.name && !(this.leaving > 0)) this.fade(this.place, LEVEL[this.place.name] * k, s); }
}
const Audio_ = globalThis.HTMLAudioElement && globalThis.Audio;
