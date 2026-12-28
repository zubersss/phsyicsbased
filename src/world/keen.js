// What a keen edge does to the stuff it goes through. Wood gives sawdust and a rain of leaves, stone gives sparks
// and a rim that glows, thatch gives straw, snow and sand lift off the line as a low curtain, grass flies up in
// clippings, a fire is cut off from what it feeds on. Everything is small, brief, and in the plane of the cut.
import { V3, clamp, lerp, rand } from '../core/util.js';
import { PT } from '../render/particles.js';
import { F } from '../physics/fields.js';

const p = V3(), v = V3(), u = V3(), w = V3();
export class Keen {
  constructor(sim) { this.S = sim; this.top = sim.mobile ? 260 : 700; this.left = this.top; this.showers = []; }
  tick(dt) {
    this.left = Math.min(this.top, this.left + dt * this.top * 0.9); const S = this.S, h = dt * clamp(S.clock.rate, 0, 2);
    // leaves shaken loose by the stroke let go one after another, for as long as it takes the crown to notice
    this.showers = this.showers.filter(q => { q.t -= h; q.due += h * q.n / q.T; while (q.due > 1 && q.t > 0) { q.due--; const a = rand() * 6.283, r = Math.sqrt(rand()) * q.r; q.at(p); p.x += Math.cos(a) * r; p.z += Math.sin(a) * r; p.y += (rand() - 0.5) * q.r; this.put(PT.LEAF, p, v.set((rand() - 0.5) * 1.4, -0.4 - rand() * 0.6, (rand() - 0.5) * 1.4), 6 + rand() * 5, (0.11 + rand() * 0.09), clamp(q.hue + (rand() - 0.5) * 0.12)); } return q.t > 0; });
  }
  put(type, at, vel, life, size, hue) { if (this.left < 1) return; this.left--; this.S.fx.emit(type, at, vel, life, size, hue); }
  /** How large a thing must be to be seen from here. */
  seen(at) { return 1 + Math.max(0, at.distanceTo(this.S.R.cam.position) - 25) * 0.022; }
  /** Something thrown off at a place on the cut: out of the plane a little, along it a lot. */
  spray(n, k) { u.set(n.z, 0, -n.x); if (u.lengthSq() < 0.01) u.set(1, 0, 0); u.normalize(); w.crossVectors(n, u); const a = rand() * 6.283; return v.copy(u).multiplyScalar(Math.cos(a) * k).addScaledVector(w, Math.sin(a) * k).addScaledVector(n, (rand() - 0.35) * k * 0.4); }

  /** A trunk, a log, a beam: o on the axis, r its thickness there. */
  wood(o, n, r, x) {
    const z = this.seen(o); if (z > 6 && rand() < 0.5) return; const m = Math.round(clamp(3 + r * 14, 3, 12) / Math.sqrt(z));
    for (let i = 0; i < m; i++) { this.spray(n, 1.2 + rand() * 1.6); p.copy(o).addScaledVector(v, r * 0.35); this.put(PT.DUST, p, v, 1.1 + rand() * 1.1, (0.22 + r * 0.6) * z, i % 2 ? 1.35 : 0.8); }
    if (z < 2.5) for (let i = 0; i < m; i++) { this.spray(n, 2 + rand() * 3); v.y += 1; p.copy(o).addScaledVector(v, r * 0.2); this.put(PT.CHIP, p, v, 1.2 + rand() * 0.6, 0.035 + rand() * 0.05, 0.95); }
    const t = x?.t || x; if (t?.leafy !== false && t?.H > 3 && !(t.bare > 0.8) && (t.type === 'tree' || t.leafy)) this.shower(t, z);
  }
  shower(t, z) { if (this.showers.length > 14 || this.S.terrain.biome(t.x, t.z)[1] > 0.6) return; const T = 1.6 + rand() * 1.6; this.showers.push({ t: T, T, n: (26 + t.H * 2.4) / z, due: 0, r: clamp(t.H * 0.2, 0.8, 3.6), hue: t.hue ?? 0.15, at: q => { const b = t.body || t.loose; if (b?.p) q.copy(b.p).y += 1; else q.set(t.x, t.y + t.H * 0.68, t.z); } }); }

  /** The outline of a cut through something solid. Rim is pairs of points; what is one of stone, metal, house. */
  rim(rim, n, what) {
    const c = rim.length; if (c < 2) return; const m = Math.min(S0(this.S) ? 12 : 26, 4 + c / 5 | 0); for (let i = 0; i < m; i++) {
      const e = rim[(rand() * c | 0) & ~1], z = this.seen(p.set(e[0], e[1], e[2])); this.spray(n, 1);
      if (what === 'metal') { v.multiplyScalar(4 + rand() * 6); v.y += 2; this.put(PT.SPARK, p, v, 0.5 + rand() * 0.7, 0.012 * z); this.put(PT.SPARK, p, w.copy(v).multiplyScalar(0.6), 0.5 + rand() * 0.7, 0.010 * z); }
      else if (what === 'stone') { this.put(PT.DUST, p, v, 1.8 + rand(), 0.6 * z, i % 2 ? 1.02 : 0.05); if (i % 2) { this.spray(n, 3 + rand() * 5); v.y += 1.5; this.put(PT.SPARK, p, v, 0.35 + rand() * 0.5, 0.010 * z); } else { this.spray(n, 2 + rand() * 2); this.put(PT.CHIP, p, v, 1.4, 0.03 + rand() * 0.05, 0.1); } }
      else { this.put(PT.DUST, p, v, 1.6 + rand(), 0.55 * z, i % 3 ? 1.3 : 0.6); if (z < 3) { this.spray(n, 1.5 + rand() * 2.5); v.y += 0.8; this.put(PT.CHIP, p, v, 1.6, 0.03 + rand() * 0.05, 0.95); } }
    }
  }

  /** The line in the ground: pts along it, w its width, t0 how far off it is. */
  ground(pts, n, wide, wet) {
    const S = this.S, T = S.terrain, g = S.ground, L = pts[0].distanceTo(pts[pts.length - 1]), m = Math.min(S.mobile ? 60 : 130, 8 + L * 1.2) | 0; if (L < 1) return; const side = V3(-(pts[pts.length - 1].z - pts[0].z), 0, pts[pts.length - 1].x - pts[0].x).normalize();
    for (let i = 0; i < m; i++) {
      const f = (i + rand()) / m * (pts.length - 1), a = pts[f | 0], b = pts[Math.min(pts.length - 1, (f | 0) + 1)]; p.lerpVectors(a, b, f % 1); if (wet(p)) continue; const z = this.seen(p), far = z > 3 ? 1 : 0, s = rand() < 0.5 ? 1 : -1, bi = T.biome(p.x, p.z); p.y = T.natural ? Math.max(T.height(p.x, p.z), T.natural(p.x, p.z)) + 0.1 : p.y; p.addScaledVector(side, s * wide * 0.5);
      if (bi[3] > 0.5) { v.copy(side).multiplyScalar(s * (0.8 + rand())).setY(1.6 + rand() * 1.8); this.put(PT.DUST, p, v, 2 + rand() * 1.4, (0.5 + rand() * 0.6) * z, far + 0.97); if (z < 3) { v.y += 1.5; this.put(PT.SNOW, p, v, 2.5 + rand() * 2, 0.025 + rand() * 0.02); } }
      else if (bi[1] > 0.5) { v.copy(side).multiplyScalar(s * (0.7 + rand() * 1.2)).setY(1.2 + rand() * 1.6); this.put(PT.DUST, p, v, 1.8 + rand() * 1.4, (0.45 + rand() * 0.6) * z, far + 0.8); if (z < 3 && i % 2) this.put(PT.CHIP, p, v.multiplyScalar(1.5), 1.6, 0.03 + rand() * 0.05, 0.8); }
      else { v.copy(side).multiplyScalar(s * (0.6 + rand())).setY(0.8 + rand() * 1.2); this.put(PT.DUST, p, v, 1.5 + rand(), (0.35 + rand() * 0.4) * z, far + 0.3); if (z < 3) { v.multiplyScalar(1.6).setY(1.8 + rand() * 2.4); this.put(i % 3 ? PT.LEAF : PT.CHIP, p, v, i % 3 ? 3 + rand() * 2 : 1.6, i % 3 ? 0.035 + rand() * 0.03 : 0.05 + rand() * 0.05, i % 3 ? 0.04 : 0.1); } }
    }
    // a fire has to go round what has been taken from under it
    if (g?.fuel) { const was = [], seen = new Set(); for (let i = 0; i + 1 < pts.length; i++) { const a = pts[i], b = pts[i + 1], k = Math.ceil(a.distanceTo(b) / 1.4); for (let j = 0; j <= k; j++) { const c = g.i(lerp(a.x, b.x, j / k), lerp(a.z, b.z, j / k)); if (seen.has(c)) continue; seen.add(c); was.push([c, g.fuel[c], g.fire[c]]); if (g.fire[c] > 0) this.put(PT.SMOKE, p.lerpVectors(a, b, j / k), v.set(0, 1.4, 0), 2.6, 0.8, 0.6); g.fuel[c] = 0; g.fire[c] = 0; } } S.phys.log(() => { for (const [c, f] of was) g.fuel[c] = f; }); }
  }
  /** The air it goes through closes behind it with a clap. */
  air(o, mid, reach) { const S = this.S; if (S.fields.list.length > 7) return; S.fields.add(F.GUST, o.clone().addScaledVector(mid, 6), 7, 15, { d: mid, life: clamp(reach / 150, 0.25, 1.4), fadeIn: 0.03, fadeOut: 0.3, extra: { speed: 150, keen: true } }); }
}
const S0 = S => S.mobile;
