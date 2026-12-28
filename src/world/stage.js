// The stage: the 800 m round the wearer in which the ground can be dug, burnt and flooded and things have weight.
// It travels with them in steps of 25 m. Whatever it leaves behind is kept as it was, and is there again on the way back.
import { EDGE, HALF, WORLD, SPAN, TILE, LAND } from './shape.js';
import { clamp } from '../core/util.js';

export const LINE = LAND / TILE; // squares of 25 m from one end of the land to the other
/** Where the stage stands: ox, oz the first square, x0, z0 its corner in metres. */
export const ST = { ox: (EDGE - HALF) / TILE, oz: (EDGE - HALF) / TILE, x0: -HALF, z0: -HALF };
const SLACK = 60;
export class Stage {
  constructor(sim) { this.sim = sim; this.parts = []; this.box(); }
  /** Anything with cells on the stage: moved(dx, dz) is told by how many squares it has gone. */
  add(p) { this.parts.push(p); return p; }
  box() { const u = this.sim.R?.u; if (u) u.uBox.value.set(ST.x0 + 1, ST.z0 + 1, ST.x0 + WORLD - 1, ST.z0 + WORLD - 1); }
  has(x, z, m = 0) { return x > ST.x0 + m && z > ST.z0 + m && x < ST.x0 + WORLD - m && z < ST.z0 + WORLD - m; }
  follow(p, now) {
    const at = v => clamp(Math.round((v - HALF + EDGE) / TILE), 0, LINE - SPAN), cx = ST.x0 + HALF, cz = ST.z0 + HALF; if (!now && Math.abs(p.x - cx) < (this.slack || SLACK) && Math.abs(p.z - cz) < (this.slack || SLACK)) return false; const ox = at(p.x), oz = at(p.z), dx = ox - ST.ox, dz = oz - ST.oz; if (!dx && !dz) return false;
    for (const q of this.parts) q.leaving?.(dx, dz); ST.ox = ox; ST.oz = oz; ST.x0 = ox * TILE - EDGE; ST.z0 = oz * TILE - EDGE; this.box(); for (const q of this.parts) q.moved?.(dx, dz); return true;
  }
}
