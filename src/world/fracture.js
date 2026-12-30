// What is built in one piece, a tower, a mill, a cabin, a pier, breaks where it is hit: cracks run out from the blow, the
// small pieces next to it fly, the larger ones further off lose their hold, and what still stands on the ground stays.
import { V3, rand, clamp } from '../core/util.js';
import { PT } from '../render/particles.js';

const _c = V3(), _n = V3();
const ball = b => { const g = b.geom; if (!g.boundingSphere) g.computeBoundingSphere(); _c.copy(g.boundingSphere.center).applyMatrix4(b.m); return g.boundingSphere.radius * Math.max(b.scale.x, b.scale.y, b.scale.z); };
const foot = b => { const g = b.geom; if (!g.boundingBox) g.computeBoundingBox(); return g.boundingBox; };

export class Fracture {
  constructor(sim) { this.s = sim; this.busy = 0; }
  /** Whether a blow at p that reaches r metres, k hard, takes a building in one piece apart. */
  batter(p, r, k, dir = null) {
    const S = this.s; if (k < 5 || S.clock.rate <= 0 || this.busy > 1) return 0; let n = 0; for (const b of S.phys.list) {
      if (n > 1) break; if (!b.enabled || b.gone || b.held || !b.geom || b.sliceable === false || !(b.kind === 'fixture' && b.fixed || b.shard) || b.giant || (b.sore || -9) > S.clock.t - 1.2) continue; const R = ball(b), d = _c.distanceTo(p); if (R < 0.9 || d > R + r * 0.55) continue; const box = foot(b), q = V3().copy(p).applyMatrix4(b.m.clone().invert()); if (box.distanceToPoint(q) > r * 0.5) continue; box.clampPoint(q, q); q.applyMatrix4(b.m); b.sore = S.clock.t; n++; this.crack(b, q, clamp(r, 1.5, 14), k, dir || V3().subVectors(_c, p).setY(0.2).normalize());
    } return n;
  }
  crack(b, p, r, k, dir) {
    const S = this.s, B = S.blade, near = p.distanceTo(S.focus) < (S.mobile ? 160 : 260); let left = Math.round(clamp(2 + k * 0.12 + r * 0.2, 3, near ? (S.mobile ? 9 : 13) : 4)), L = [b], wait = 0, job = null, at = 0; this.busy++; const stone = b.stone || b.metal, hue = stone ? 1.1 : 0.9;
    S.audio?.at(stone ? 'stone' : 'crack', p, 1); S.fx.burst(PT.CHIP, p, 26, { r: r * 0.3, speed: 4 + k * 0.2, up: 3, life: 1.6, size: 0.1, hue }); for (let i = 0; i < 12; i++) S.fx.emit(PT.DUST, V3(p.x + (rand() - 0.5) * r, p.y + rand() * r * 0.5, p.z + (rand() - 0.5) * r), V3(dir.x * 2 + (rand() - 0.5) * 3, 0.5 + rand() * 2, dir.z * 2 + (rand() - 0.5) * 3), 3.4, 1 + rand() * 1.2, 1.35);
    if (near) for (let i = 0; i < (S.mobile ? 7 : 14); i++) S.props.spawn(stone ? 'pebble' : 'plank', V3(p.x + (rand() - 0.5) * r * 0.5, p.y + (rand() - 0.3) * r * 0.4, p.z + (rand() - 0.5) * r * 0.5), { v: V3(dir.x * k * 0.2 + (rand() - 0.5) * 6, 2 + rand() * 4, dir.z * k * 0.2 + (rand() - 0.5) * 6) });
    const end = () => { this.busy--; this.part(L, p, r, k, dir); return false; };
    S.tasks.push(h => {
      if (S.clock.rate < 0) { this.busy--; return false; } if ((wait -= h) > 0) return true; if (left <= 0 || B.live > B.max * 3) return end();
      // the largest piece that the blow reaches is cracked next, along a plane that runs near its middle and near the blow
      if (!job) { L = L.filter(q => q.enabled && !q.gone); let best = null, m = 0.7; for (const q of L) { const R = ball(q), d = _c.distanceTo(p); if (d > R + r) continue; const s = R / (1 + d / r); if (s > m) { m = s; best = q; } } if (!best) return end(); left--; const R = ball(best), c = _c.clone().lerp(p, 0.45); _n.set(rand() - 0.5, (rand() - 0.35) * 0.9, rand() - 0.5).normalize(); c.addScaledVector(_n, (rand() - 0.5) * R * 0.5); at = B.blocks.length; job = B.dividing([best], _n.clone(), _n.dot(c)); this.from = best; B.quiet = true; }
      const t0 = performance.now(); let s; do { B.quiet = true; s = job.next(); B.quiet = false; } while (!s.done && performance.now() - t0 < 4); if (!s.done) return true; job = null; if (!(s.value > 0)) return true; const fresh = B.blocks.slice(at); for (const q of fresh) { q.shard = true; q.sore = S.clock.t; } L = L.filter(q => q.enabled && !q.gone).concat(fresh); return true;
    });
  }
  /** What flies, what falls and what stays. */
  part(L, p, r, k, dir) {
    const S = this.s, T = S.terrain; L = [...new Set(L)].filter(q => q.enabled && !q.gone && q.shard); const top = L.map(q => { const R = ball(q); return { q, R, c: _c.clone(), lo: q.p.y + foot(q).min.y }; });
    for (const { q, R, c, lo } of top) { const d = c.distanceTo(p), u = clamp(1 - d / (r + R)); if (q.dozing) q.rouse(); const ground = lo < T.height(c.x, c.z) + 0.6; if (q.fixed && ground && (u < 0.55 || R > r * 0.8)) continue; if (q.fixed) q.release(); if (q.fixed) continue; q.think = null; const m = clamp(2.5 / R, 0.15, 1.2), v = V3().subVectors(c, p).normalize().multiplyScalar(k * 0.16 * u * m).addScaledVector(dir, k * 0.22 * u * m); v.y += k * 0.08 * u * m; q.setVel(v); q.rb.setAngvel({ x: (rand() - 0.5) * 2 * m, y: (rand() - 0.5) * m, z: (rand() - 0.5) * 2 * m }, true); }
    // nothing hangs in the air: a piece that stood on others falls when they are gone
    let t = 0.4; S.tasks.push(h => { if (S.clock.rate < 0) return false; if ((t -= h) > 0) return true; for (const { q } of top) if (q.fixed && !q.dozing && q.enabled && !q.gone) { ball(q); if (q.p.y + foot(q).min.y > T.height(_c.x, _c.z) + 1.2 && !S.phys.seatOf?.(q)) q.release(); } return false; });
  }
}
