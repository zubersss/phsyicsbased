// A blow does not reach everything at once. It sets out from where it fell as a ring, at a speed of its own, and
// each thing answers when the ring comes by: crowns let go of leaves, snow slides off the boughs, dust and sand
// lift and roll along with it, still water jumps, wet ground steams where the heat went in.
import { V3, clamp, rand, smooth, TAU } from '../core/util.js';
import { PT } from '../render/particles.js';
import { defoliate } from '../player/twister.js';

const p = V3(), v = V3(), STEAM = 2.7;
export class Fronts {
  constructor(sim) { this.S = sim; this.list = []; }
  /** From p out to R, with force e (1: a stroke of lightning), at so many metres a second. */
  send(at, R, e = 1, speed = 70, hot = 0) { if (this.list.length > 3) this.list.shift(); this.list.push({ p: at.clone(), R, e, speed, r: 1, due: 0, wet: 0, seen: new Set() }); if (hot) this.steam(at, hot); }
  /** Heat into water or snow: a white column, and the snow is gone. */
  steam(at, k) {
    const S = this.S, T = S.terrain, wet = T.depth(at.x, at.z) > 0.08 && !T.isIce(at.x, at.z), cold = T.biome(at.x, at.z)[3] > 0.5 || S.ground.get(S.ground.snow, at.x, at.z) > 0.2, damp = S.ground.get(S.ground.wet, at.x, at.z); if (!wet && !cold && damp < 0.35) return; const y = Math.max(T.height(at.x, at.z), T.waterLevel(at.x, at.z)), n = Math.round(6 + 10 * Math.min(2, k)); let t = 0;
    S.audio?.at('hiss', at, Math.min(1, 0.5 + k * 0.4)); if (cold) S.ground.disc(at.x, at.z, 2 + k * 3, (i, f) => { S.ground.snow[i] = Math.max(0, S.ground.snow[i] - f); S.ground.wet[i] = Math.min(1, S.ground.wet[i] + f); }); let left = n;
    S.tasks.push(h => { if (S.clock.rate < 0) return false; t += h * n / 1.4; while (t > 1 && left > 0) { t--; left--; const a = rand() * TAU, r = rand() * (0.6 + k * 1.2); S.fx.emit(PT.SMOKE, p.set(at.x + Math.cos(a) * r, y + 0.2, at.z + Math.sin(a) * r), v.set((rand() - 0.5) * 0.8, 2.2 + rand() * 2.4 + k, (rand() - 0.5) * 0.8), 2.4 + rand() * 1.6, 0.5 + k * 0.6 + rand() * 0.4, STEAM); } return left > 0; });
  }
  tick(dt) {
    const S = this.S, T = S.terrain; if (!this.list.length) return; if (S.clock.rate < 0) { this.list.length = 0; return; } const h = dt * clamp(S.clock.rate, 0, 2);
    this.list = this.list.filter(q => {
      const ts = S.fields.list.length ? S.fields.timeAt(q.p) : 1, was = q.r; q.r += q.speed * h * ts; const k = q.e * smooth(q.R, q.R * 0.25, q.r), far = S.R.cam.position.distanceTo(q.p); if (k <= 0) return false; if (q.r === was) return true;
      let show = S.mobile ? 14 : 30; S.veg.near(q.p.x, q.p.z, q.r + 2, t => { if (t.type !== 'tree' || !t.alive || t.soft || t.felled || q.seen.has(t)) return; const d = Math.hypot(t.x - q.p.x, t.z - q.p.z); if (d > q.r) return; q.seen.add(t); if (d < was - 12) return; show -= defoliate(S, t, clamp(k * 0.30, 0.02, 0.8), null, Math.min(show, 3 + k * 5 | 0), 0.6); t.shake = Math.max(t.shake || 0, Math.min(0.35, 0.10 + k * 0.12));
        if (T.biome(t.x, t.z)[3] > 0.4 && far < 160 && t.kind === 'pine') for (let i = 0; i < 4; i++) S.fx.emit(PT.DUST, p.set(t.x + (rand() - 0.5) * t.H * 0.3, t.y + t.H * (0.3 + rand() * 0.5), t.z + (rand() - 0.5) * t.H * 0.3), v.set(0, -2 - rand() * 2, 0), 1.6, 0.5 + rand() * 0.6, 0.97); });
      if (far > q.r + 260) return true; q.due += Math.min(S.mobile ? 9 : 20, q.r * 0.5) * h * 30; const n = Math.min(S.mobile ? 12 : 26, q.due | 0); q.due -= n; const big = 1 + q.r * 0.03 + Math.max(0, far - 60) * 0.008;
      for (let i = 0; i < n; i++) { const a = rand() * TAU, c = Math.cos(a), s = Math.sin(a), x = q.p.x + c * q.r, z = q.p.z + s * q.r, y = T.height(x, z), u = q.speed * 0.22 * Math.min(1.4, k); if (Math.abs(y - q.p.y) > 14 + q.r * 0.5) continue; if (T.depth(x, z) > 0.1 && !T.isIce(x, z)) { p.set(x, T.waterLevel(x, z) + 0.05, z); S.fx.emit(PT.SPLASH, p, v.set(c * u * 0.5, 1.5 + 3 * k, s * u * 0.5), 0.9, 0.05 + 0.02 * big); if (q.wet-- < 0) { q.wet = 5; S.water.splash(p, 1.6 + q.r * 0.05, 0.5 * k); } continue; }
        const b = T.biome(x, z); p.set(x, y + 0.15, z); v.set(c * u, 0.6 + rand() * 1.4 * k, s * u); if (b[3] > 0.5) S.fx.emit(rand() < 0.6 ? PT.DUST : PT.SNOW, p, v, 1.7, rand() < 0.6 ? 0.5 * big : 0.05, 0.97); else if (b[1] > 0.5) S.fx.emit(PT.DUST, p, v, 1.8, (0.4 + rand() * 0.4) * big, 0.8); else if (rand() < 0.45) S.fx.emit(PT.LEAF, p, v.setY(1.5 + rand() * 3 * k), 3 + rand() * 2, 0.10 + rand() * 0.08, 0.1 + rand() * 0.7); else S.fx.emit(PT.DUST, p, v, 1.4, (0.3 + rand() * 0.3) * big, 0.3); }
      return q.r < q.R;
    });
  }
}
