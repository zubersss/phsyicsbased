// Things in people's hands that the figure itself has no part for: a fiddle and its bow, a night watchman's
// lantern, the pot on the wheel. Each hangs from a bone of whoever holds it.
import * as THREE from 'three';
import { V3 } from '../core/util.js';
import { PT } from '../render/particles.js';
import { M } from '../world/props.js';
import { B } from './people.js';

const m = new THREE.Matrix4(), k = new THREE.Matrix4(), p = V3();
export class Extras {
  constructor(F) {
    this.F = F; const V = F.sim.village, wood = '#8a4a24';
    V.batch('fiddle', 1, s => { s.at(0, 0, 0).lathe([[0, -0.028], [0.1, -0.028], [0.105, 0], [0.1, 0.028], [0, 0.028]], 14, wood, 1); s.at(0, 0, 0.13).lathe([[0, -0.027], [0.076, -0.027], [0.08, 0], [0.076, 0.027], [0, 0.027]], 12, wood, 1); s.at(0, 0.02, 0.3).box(0.026, 0.02, 0.26, '#2c1c18', 1); s.at(0, 0.03, 0.45).box(0.035, 0.04, 0.05, wood, 1); s.at(0, 0.042, 0.03).box(0.05, 0.03, 0.006, '#e8d0a0', 1); for (const x of [-0.009, -0.003, 0.003, 0.009]) s.at(x, 0.05, 0.18).box(0.0015, 0.0015, 0.5, '#f0ead8', 3); });
    V.batch('bow', 1, s => { s.at(0, 0, 0.27).box(0.008, 0.012, 0.66, '#5a3420', 1); s.at(0, -0.022, 0.28).box(0.006, 0.002, 0.6, '#f4efe0'); s.at(0, -0.012, 0).box(0.012, 0.03, 0.03, '#2c1c18', 1); });
    V.batch('watchlamp', 2, s => { s.at(0, -0.05, 0).box(0.012, 0.1, 0.012, '#3a3436', 3); s.at(0, -0.11, 0).lathe([[0.075, -0.02], [0.05, 0.02], [0, 0.04]], 8, '#3a3436', 3); s.at(0, -0.2, 0).cyl(0.05, 0.05, 0.15, 8, '#ffc060', M.GLOW); s.at(0, -0.29, 0).cyl(0.075, 0.07, 0.03, 8, '#3a3436', 3); for (const [x, z] of [[0.055, 0.055], [-0.055, 0.055], [0.055, -0.055], [-0.055, -0.055]]) s.at(x, -0.2, z).box(0.01, 0.17, 0.01, '#3a3436', 3); });
    this.B = Object.fromEntries(['fiddle', 'bow', 'watchlamp'].map(n => [n, { b: V.B[n], s: V.B[n].slot(), on: 0 }])); this.fid = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-0.12, 0.55, -0.25)).setPosition(0.12, 1.45, 0.16);
  }
  /** The bone's own matrix, out of the row that was just worked out for the crowd. */
  bone(d, o, b) { const q = o + b * 12, e = d; m.set(e[q], e[q + 1], e[q + 2], e[q + 3], e[q + 4], e[q + 5], e[q + 6], e[q + 7], e[q + 8], e[q + 9], e[q + 10], e[q + 11], 0, 0, 0, 1); return m; }
  put(n) { const q = this.B[n]; q.on = 2; q.b.set(q.s, m, 0.4); }
  take(a, d, o) {
    const S = this.F.sim; if (a.pose === 'fiddle') { this.bone(d, o, B.chest).multiply(this.fid); this.put('fiddle'); this.bone(d, o, B.lAR).multiply(k.makeRotationFromEuler(new THREE.Euler(-1.25, 0.6, 0)).setPosition(-0.222, 0.82, 0.03)); this.put('bow'); }
    if (a.lamp) { this.bone(d, o, B.lAL); p.set(0.222, 0.8, 0.03).applyMatrix4(m); const w = Math.sin((a.phase || 0)) * 0.22 * Math.min(1, a.speed || 0); m.makeRotationFromEuler(new THREE.Euler(w, a.yaw, 0)).setPosition(p); this.put('watchlamp'); p.y -= 0.2; if (S.sky.night > 0.2) S.R.light(p, 10, 4.4, 2.6, 0.9); }
  }
  draw(dt) {
    for (const n in this.B) { const q = this.B[n]; if (q.on > 0 && --q.on === 0) q.b.hide(q.s); }
    const W = this.F.sites.wheel; if (W && !W.one.cut) { W.w *= Math.exp(-Math.abs(dt) * 0.8); if (W.w > 0.05) { W.a += W.w * dt; const h = 0.86 + 0.24 * Math.sin(this.F.sim.time * 0.16); k.makeRotationY(W.a).scale(p.set(1.1 - h * 0.12, h, 1.1 - h * 0.12)).setPosition(W.p); W.one.m.copy(k); W.one.show(); } }
    this.bees(dt);
  }
  /** Bees about their hives by day; if a hive is knocked over they come out in a cloud and go for whoever is nearest. */
  bees(dt) {
    const F = this.F, S = F.sim; if (S.sky.night > 0.4 || S.sky.rain > 0.3 || dt <= 0) return; for (const b of F.sites.hives) { if (b.gone || b.p.distanceToSquared(S.focus) > 900) continue; const wild = (b.angry = Math.max(0, (b.angry || 0) - dt)); for (let i = 0; i < 2; i++) if (Math.random() < dt * (wild ? 60 : 9)) { const t = Math.random() * 6.28, r = wild ? 1.6 : 0.7; S.fx.emit(PT.FIREFLY, p.set(b.p.x + Math.cos(t) * r * Math.random(), b.p.y + 0.4 + Math.random() * (wild ? 1.6 : 0.5), b.p.z + Math.sin(t) * r * Math.random()), V3((Math.random() - 0.5) * 2, (Math.random() - 0.4) * 1.2, (Math.random() - 0.5) * 2), 1.5, 0.028, 2); } if (wild && Math.random() < dt * 0.8) for (const a of F.list) if (!a.inside && !a.busy && a.dist(b.p) < 9 && a.d.id !== 'bea') { a.scare(b.p, 3); break; } }
  }
}
