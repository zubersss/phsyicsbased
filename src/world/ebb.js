// Water that has been drunk is gone. Each ebb is a place where the river, the lake or the sea stands lower
// than it did: as deep as what was taken from it, wider when it runs dry, and slowly filled again from all round.
// An ebb can also turn: then it is a funnel, and what floats on it goes round and down.
import * as THREE from 'three';
import { damp } from '../core/util.js';

const CAP = 5, dish = u => { u = 1 - u; return u * u; };
export class Ebb {
  constructor(sim) {
    this.sim = sim; this.list = []; const v4 = () => ({ value: Array.from({ length: CAP }, () => new THREE.Vector4()) }); this.u = { uEbn: { value: 0 }, uEb: v4(), uEf: v4() }; sim.terrain.ebb = this;
  }
  /** How far the water stands below its own level at a place. */
  at(x, z) { let s = 0; for (const q of this.list) { const dx = x - q.x, dz = z - q.z, u = (dx * dx + dz * dz) / (q.r * q.r); if (u < 1) s += q.d * dish(u) + (q.hole ? q.hole * Math.exp(-u * 14) + q.hole * 0.35 * dish(u) : 0); } return s; }
  /** How deep the water would be there if nobody had drunk from it. */
  full(x, z) { const T = this.sim.terrain, w = T.water[T.idx(x, z)]; return w < -50 ? 0 : w + (T.flood || 0) - T.height(x, z); }
  /** How much of a circle is water at all. */
  share(x, z, r) { let n = 0; for (let i = 0; i < 24; i++) { const a = i * 2.4, k = r * Math.sqrt((i + 0.5) / 24); if (this.full(x + Math.cos(a) * k, z + Math.sin(a) * k) > 0.05) n++; } return Math.max(n / 24, 0.03); }
  open(x, z, r = 5) {
    let q = null, b = 1e9; for (const e of this.list) { const d = Math.hypot(e.x - x, e.z - z); if (d < e.r * 0.75 + 5 && d < b && !e.hole) { b = d; q = e; } } if (q) return q; if (this.list.length >= CAP) { q = this.list.filter(e => !e.keep).sort((p, k) => p.d * p.r * p.r - k.d * k.r * k.r)[0]; if (!q || q.d > 0.5) return null; this.list.splice(this.list.indexOf(q), 1); }
    q = { x, z, r, d: 0, hole: 0, spin: 0, t: 0, wide: this.share(x, z, r), at: r }; this.list.push(q); return q;
  }
  /** Take so many cubic metres out near a place. Says how many there were. */
  drink(x, z, vol) {
    const q = this.open(x, z); if (!q) return 0; q.t = 5; const deep = Math.max(0.25, this.full(x, z)), top = Math.max(q.d, Math.min(deep + 0.5, 7)); if (q.r > q.at * 1.25) { q.at = q.r; q.wide = this.share(q.x, q.z, q.r); } const area = Math.PI * q.r * q.r * q.wide / 3, room = (top - q.d) * area; q.d += Math.min(vol, room) / area; let left = vol - room;
    if (left > 0 && q.r < 95) { q.r = Math.min(95, q.r + left / (q.d * Math.PI * q.r * q.wide * 0.667)); left = 0; } this.stir(q); return vol - Math.max(0, left);
  }
  /** Give it back: rain, a dragon that lies down again. */
  fill(x, z, vol) { for (const q of this.list) if (Math.hypot(q.x - x, q.z - z) < q.r) q.d = Math.max(0, q.d - vol / (Math.PI * q.r * q.r * q.wide / 3)); }
  /** Water that runs over the land asks where the river stands, and only now and then. */
  stir(q) { const F = this.sim.flood; if (!F.on.size || (q.asked || 0) > this.sim.time) return; q.asked = this.sim.time + 0.5; const n = q.r * 0.8; for (const t of F.on.values()) if (Math.abs(t.cx - q.x) < n + 14 && Math.abs(t.cz - q.z) < n + 14 && t.nat) F.dug(t.t); }
  tick(dt) {
    const S = this.sim, L = this.list, U = this.u; if (L.length) { const h = dt * Math.abs(S.clock.rate) * (S.clock.rate < 0 ? 6 : 1); for (const q of L) { if (q.t > 0 && S.clock.rate > 0) { q.t -= h; continue; } if (q.keep) continue; q.d = Math.max(0, q.d - h * (0.012 + q.d * 0.022)); q.hole = damp(q.hole, 0, 0.8, h); q.spin = damp(q.spin, 0, 0.5, h); if (q.d > 0.02) this.stir(q); else if (q.hole < 0.05) q.gone = true; } if (L.some(q => q.gone)) this.list = L.filter(q => !q.gone); }
    U.uEbn.value = this.list.length; this.list.forEach((q, i) => { U.uEb.value[i].set(q.x, q.z, q.r, q.d); U.uEf.value[i].set(q.hole, q.spin, 0, 0); });
  }
}
export const EBB_GLSL = /* glsl */`
uniform int uEbn; uniform vec4 uEb[${CAP}],uEf[${CAP}];
/** How far water has been drunk down below its own level. */
float ebbAt(vec2 p){ float s=0.; for(int i=0;i<uEbn;i++){ vec2 d=p-uEb[i].xy; float u=dot(d,d)/(uEb[i].z*uEb[i].z); if(u<1.){ float k=(1.-u)*(1.-u); s+=(uEb[i].w+uEf[i].x*.35)*k+uEf[i].x*exp(-u*14.); } } return s; }
/** Which way it turns there, metres a second. */
vec2 ebbSpin(vec2 p){ vec2 s=vec2(0); for(int i=0;i<uEbn;i++) if(uEf[i].y>.01){ vec2 d=p-uEb[i].xy; float l=length(d), u=l/uEb[i].z; if(u<1.) s+=(vec2(-d.y,d.x)*1.-d*.35)/max(l,.5)*uEf[i].y*(1.-u)*(1.-exp(-u*9.)); } return s; }
`;
