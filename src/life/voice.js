// The sound of people talking. Every line in lines.js was recorded beforehand in its speaker's own voice (see
// tools/voice), one file per person. A file is fetched when its owner is first met, and each line is cut from it as
// it is needed. Voices sit where their owners stand, follow them as they walk, and run at the speed of the time
// around them: slow in slow time, stopped in stopped time.
import { V3, clamp, rand } from '../core/util.js';

const v = V3(), r = V3(), REACH = 46, MOST = 5;
export class Voices {
  constructor(sim) { this.sim = sim; this.packs = new Map(); this.busy = 0; this.on = []; this.q = 0; }
  /** Somebody is close enough to be heard soon: have their voice ready. */
  meet(a) {
    if (this.busy >= 2 || !this.sim.audio?.c || this.packs.has(a.d.id)) return; const P = { ok: false, clips: new Map() }; this.packs.set(a.d.id, P); this.busy++;
    const get = (ext, as) => fetch(new URL(`assets/voice/${a.d.id}.${ext}`, document.baseURI)).then(q => { if (!q.ok) throw new Error(q.status); return q[as](); });
    Promise.all([get('json', 'json'), get('mp3', 'arrayBuffer')]).then(([at, data]) => { P.at = at; P.data = data; P.ok = true; }).catch(() => { P.t = this.sim.time + 40; P.lost = (P.lost || 0) + 1; if (P.lost < 3) setTimeout(() => this.packs.delete(a.d.id), 20000); }).finally(() => { this.busy--; });
  }
  /** How long this line lasts when a spoken by them, or 0 if there is no recording at hand. */
  length(a, t) { return this.packs.get(a.d.id)?.at?.[t]?.[2] || 0; }
  hush(a) { for (const c of this.on) if (c.a === a) c.end(0.08); }
  /** Say it aloud. Returns its length in seconds, or 0 if it can't be said. */
  say(a, t, loud = 1) {
    const A = this.sim.audio, c = A?.c, P = this.packs.get(a.d.id); if (!c || c.state !== 'running') return 0; if (!P?.ok) { this.meet(a); return 0; } const q = P.at[t]; if (!q) return 0; const D = a.p.distanceTo(this.sim.R.cam.position); if (D > REACH * loud) return q[2];
    this.hush(a); if (this.on.length >= MOST) { const far = this.on.reduce((m, o) => o.a.p.distanceToSquared(this.sim.R.cam.position) > m.a.p.distanceToSquared(this.sim.R.cam.position) ? o : m); if (far.a.p.distanceTo(this.sim.R.cam.position) < D) return q[2]; far.end(0.1); }
    let clip = P.clips.get(t); if (!clip) { clip = new Promise((ok, no) => { const d = P.data.slice(q[0], q[0] + q[1]), p = c.decodeAudioData(d, ok, no); p?.catch?.(no); }); P.clips.set(t, clip); if (P.clips.size > 24) P.clips.delete(P.clips.keys().next().value); }
    const g = c.createGain(), pan = c.createStereoPanner ? c.createStereoPanner() : null, low = c.createBiquadFilter(), wet = c.createGain(), o = { a, g, pan, low, wet, loud, rate: 1, done: false, src: null, t0: this.sim.time, end: (s = 0.05) => { if (o.done) return; o.done = true; g.gain.setTargetAtTime(0, c.currentTime, s / 3); try { o.src?.stop(c.currentTime + s * 2); } catch { /* not begun */ } } };
    g.gain.value = 0; low.type = 'lowpass'; low.frequency.value = 9000; low.connect(g); if (pan) g.connect(pan); const last = pan || g; last.connect(A.dry); last.connect(wet).connect(A.wet); this.on.push(o); this.put(o, 0);
    clip.then(b => { if (o.done) return; const s = o.src = c.createBufferSource(); s.buffer = b; s.playbackRate.value = Math.max(0.05, o.rate); s.connect(low); s.onended = () => { o.done = true; }; s.start(); }).catch(() => { o.done = true; }); return q[2];
  }
  put(o, s = 0.06) {
    const cam = this.sim.R.cam, t = this.sim.audio.c.currentTime; v.copy(o.a.p); v.y += 1.5; v.sub(cam.position); const d = v.length(); r.setFromMatrixColumn(cam.matrixWorld, 0); const near = 1 / (1 + Math.pow(d / (8 * o.loud), 1.7)), k = 1.5 * near * clamp((REACH * o.loud - d) / 10); if (o.pan) o.pan.pan.setTargetAtTime(clamp(v.dot(r) / Math.max(d, 2.5) * 0.75, -0.85, 0.85), t, 0.05); o.g.gain.setTargetAtTime(k, t, s || 0.005); o.low.frequency.setTargetAtTime(2600 + 9000 * near, t, 0.1); o.wet.gain.setTargetAtTime(0.18 + 0.5 * clamp(d / 40), t, 0.1);
  }
  tick(dt) {
    if (!this.on.length) return; const S = this.sim, W = S.clock.rate, c = S.audio.c; let n = 0;
    for (const o of this.on) { if (o.done) continue; const a = o.a; if (S.time - o.t0 > 40 || a.gone || a.inside || a.pocket || W < 0) { o.end(0.1); continue; } const rate = clamp((a.ts ?? 1) * clamp(W, 0, 1.6), 0.02, 1.7); if (Math.abs(rate - o.rate) > 0.02) { o.rate = rate; o.src?.playbackRate.setTargetAtTime(rate, c.currentTime, 0.12); } this.put(o); this.on[n++] = o; }
    this.on.length = n;
  }
  /** Is anyone being heard right now, other than a? */
  heard() { return this.on.length; }
}
void rand;
