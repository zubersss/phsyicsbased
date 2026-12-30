// Space that is folded or drawn out. Between the wearer and a place there is a stretch of land; a bend makes
// that stretch shorter or longer without touching anything on it. Every point of the picture goes through the
// same map, so hills, houses and trees lean in along the fold, the far place comes near, and the land beside it
// curves toward it. He walks the short way, and really arrives. Things in the world stay where they are: `out`
// turns a real place into the one where it is seen, `inv` the other way about.
import * as THREE from 'three';
import { V3, clamp, damp, lerp, smooth, rand } from '../core/util.js';
import { PT } from '../render/particles.js';

const G = 16, S0 = 2.6;
export class Bend {
  constructor(sim) {
    this.sim = sim; this.on = false; this.k = 0; this.want = 0; this.o = V3(); this.d = V3(0, 0, 1); this.L = 1; this.W = 14; this.g = new Float32Array(G + 1); this.ch = V3();
    this.u = { uFd0: { value: new THREE.Vector4() }, uFd1: { value: new THREE.Vector4(0, 1, 1, 1) }, uFd2: { value: new THREE.Vector4() }, uFd3: { value: V3() }, uFdg: { value: this.g }, uRig: { value: new THREE.Vector4(0, 0, 0, 0) } };
  }
  /** How long a metre of it looks: less than one is folded, more is drawn out. */
  get c() { const k = this.k; return k >= 0 ? lerp(1, Math.max(0.03, Math.min(0.9, this.near / this.L)), 1 - (1 - k) * (1 - k)) : 1 + 7 * k * k; }
  /** Lay it out from where he stands to a place. */
  open(from, to) {
    const T = this.sim.terrain, d = V3(to.x - from.x, 0, to.z - from.z), L = d.length(); if (L < 9) return false; d.multiplyScalar(1 / L); this.on = true; this.k = this.want = 0; this.going = false; this.o.copy(from); this.d.copy(d); this.L = L - S0 - 3; this.to = to.clone(); this.W = clamp(9 + L * 0.10, 11, 40); this.near = Math.min(clamp(5 + this.W * 0.42, 6, 20), this.L * 0.4); this.y = T.height(from.x, from.z); this.ch.set(0, 0, 0); this.shift = 0; this.passed = false; this.t = 0;
    for (let i = 0; i <= G; i++) { const s = S0 + this.L * i / G, x = from.x + d.x * s, z = from.z + d.z * s; this.g[i] = Math.max(T.height(x, z), T.waterLevel(x, z)) - this.y; } for (let i = 1; i < G; i++) this.g[i] = (this.g[i - 1] + 2 * this.g[i] + this.g[i + 1]) / 4; this.g[0] = 0; return true;
  }
  /** Where along it and how far beside it a point lies. */
  st(p) { const x = p.x - this.o.x, z = p.z - this.o.z; this.s = x * this.d.x + z * this.d.z; this.l = x * this.d.z - z * this.d.x; return this; }
  far() { const c = this.c; return c < 1 ? Math.max(30, 2.3 * (1 - c) * this.L) : Math.max(30, 1.7 * (c - 1) * this.L); }
  move(s, l, out) { // what the map adds: along, up, aside
    const f = 1 - smooth(this.W, this.W * 2.5, Math.abs(l)); out.set(0, 0, 0); if (f <= 0 || s <= S0) return out; const u = clamp((s - S0) / this.L), t = (s - S0 - this.L) / this.M, rel = t <= 0 ? 1 : 1 - smooth(0, 1, t), g = u * G, i = Math.min(G - 1, g | 0); out.x = (this.cc - 1) * this.L * u * rel * f; out.y = -lerp(this.g[i], this.g[i + 1], g - i) * rel * f * this.flat; out.z = l / Math.sqrt(l * l + 1.6) * this.part * f * smooth(0, 0.06, u) * (1 - smooth(0.94, 1.02, u)) * Math.exp(-l * l / 12); return out;
  }
  set() { this.cc = this.c; this.M = this.far(); this.flat = this.k > 0 ? smooth(0, 0.6, this.k) : 0; this.part = this.k > 0 ? 2.6 * smooth(0.1, 0.6, this.k) : 0; }
  out(p, r = V3()) { if (!this.on) return r.copy(p); this.st(p); const m = this.move(this.s, this.l, _m), d = this.d; return r.set(p.x + d.x * m.x + d.z * m.z + this.ch.x, p.y + m.y + this.ch.y, p.z + d.z * m.x - d.x * m.z + this.ch.z); }
  inv(p, r = V3()) {
    if (!this.on) return r.copy(p); const q = _q.copy(p).sub(this.ch); this.st(q); const l = this.l, a = this.s; if (Math.abs(l) > this.W * 2.5 || a <= S0) return r.copy(q); let lo = Math.min(a, S0), hi = this.cc < 1 ? a + this.L + this.M : Math.max(a, S0); if (this.cc < 1) lo = S0; for (let i = 0; i < 26; i++) { const s = (lo + hi) / 2; if (s + this.move(s, l, _m).x < a) lo = s; else hi = s; } const s = (lo + hi) / 2, m = this.move(s, l, _m); return r.set(q.x + this.d.x * (s - a), q.y - m.y, q.z + this.d.z * (s - a));
  }
  /** Lights that lie folded together do not add up. */
  dim(p) { this.st(p); return this.cc < 1 && this.s > S0 && this.s < S0 + this.L && Math.abs(this.l) < this.W * 2 ? Math.max(0.02, this.cc * this.cc) : 1; }
  /** The most that anything is moved by it. */
  reach() { return Math.abs(this.cc - 1) * this.L + this.ch.length() + 8; }
  /** What the eye really looks at along a line in the picture. */
  ray(o, d, r = V3()) { const T = this.sim.terrain; let t = 1, last = 0; for (let i = 0; i < 110 && t < 420; i++) { this.inv(_r.copy(o).addScaledVector(d, t), r); if (r.y < Math.max(T.height(r.x, r.z), T.waterLevel(r.x, r.z))) { let a = last, b = t; for (let k = 0; k < 7; k++) { const m = (a + b) / 2; this.inv(_r.copy(o).addScaledVector(d, m), r); if (r.y < Math.max(T.height(r.x, r.z), T.waterLevel(r.x, r.z))) b = m; else a = m; } return r; } last = t; t += 0.25 + t * 0.045; } return r; }
  /** A step taken inside it: as long as it looks, however far that really is. Nothing stands in the way, the path opens. */
  walk(p0, pl, dt) {
    const p = pl.p; this.st(p0); if (Math.abs(this.l) > this.W * 2.4 || this.s < S0 - 0.5 || this.s > S0 + this.L + this.M || Math.abs(this.cc - 1) < 0.02) return; const T = this.sim.terrain, a = this.out(p0, V3()), free = this.k > 0.15; a.x += free ? pl.v.x * dt : p.x - p0.x; a.z += free ? pl.v.z * dt : p.z - p0.z; const fly = pl.soaring || !pl.ground; a.y += p.y - p0.y; this.inv(a, _r); const g = Math.max(T.height(_r.x, _r.z), T.isIce?.(_r.x, _r.z) ? T.waterLevel(_r.x, _r.z) : -99); p.set(_r.x, fly ? Math.max(_r.y, g) : g, _r.z); if (!fly) pl.v.y = 0;
  }
  /** Close it. If he has walked through, it is the way behind him that springs back. */
  close(quick) { if (!this.on) return; this.going = true; this.want = 0; this.rate = quick ? 9 : 3.2; }
  /** His own frame: once he is through, his end of it is the one that stays where it is. */
  anchor(p) { const a = this.out(p, V3()).sub(this.ch); this.ch.set(p.x - a.x, p.y - a.y, p.z - a.z); }
  tick(dt) {
    const U = this.u; if (!this.on) { U.uFd2.value.w = 0; return; } const S = this.sim, P = S.player; this.t += dt; if (S.clock.rate < 0) this.close(true); this.k = damp(this.k, this.want, this.going ? this.rate : 7, dt); this.set(); this.st(P.p);
    if (this.passed) { this.ch.set(0, 0, 0); this.anchor(P.p); } else if (!this.going && this.s > S0 + this.L - 1.5) { this.passed = true; this.anchor(P.p); P.pivot.add(this.ch); S.R.reset = 1; this.close(); S.audio?.at('blink', P.p, 0.8); S.note('farstep'); S.magic.ripple(P.p.clone().add(V3(0, 1, 0)), 0.05, 1.6); } else if (Math.abs(this.l) > this.W * 2.5 && this.k !== 0 && !this.going || this.s < -60) this.close();
    if (this.going && Math.abs(this.k) < 0.004) { this.on = false; U.uFd2.value.w = 0; U.uFd3.value.set(0, 0, 0); if (this.light) { S.magic.drop(this.light); this.light = null; } return; }
    U.uFd0.value.set(this.o.x, this.o.z, this.d.x, this.d.z); U.uFd1.value.set(S0, this.L, this.cc, this.W); U.uFd2.value.set(this.M, this.part, this.flat, 1); U.uFd3.value.copy(this.ch); this.look(dt);
  }
  /** Light runs along the fold where it is tightest, and air is drawn through it. */
  look(dt) {
    const S = this.sim, a = Math.abs(this.k), n = S.mobile ? 3 : 7; if (!this.light) this.light = S.magic.pool(this.to, 5, V3(0.55, 0.30, 1.1), { k: 0.6 }); this.light.p.copy(this.to); this.light.r = 5 + this.W * 0.3; for (let i = 0; i < n; i++) { const s = S0 + rand() * this.L, l = (rand() < 0.5 ? -1 : 1) * this.W * (0.95 + rand() * 1.2), x = this.o.x + this.d.x * s + this.d.z * l, z = this.o.z + this.d.z * s - this.d.x * l, y = S.terrain.height(x, z); if (rand() < a) S.fx.emit(PT.VOID, V3(x, y + 0.3 + rand() * 5, z), V3(this.d.x, 0, this.d.z).multiplyScalar(-(this.k > 0 ? 1 : -1) * (4 + this.L * 0.15)), 1.1, 0.06); }
    if (rand() < dt * 3 * a) S.magic.shake = Math.max(S.magic.shake, 0.03);
  }
}
const _m = V3(), _q = V3(), _r = V3();
export const BEND_GLSL = /* glsl */`
uniform vec4 uFd0,uFd1,uFd2,uRig; uniform vec3 uFd3; uniform float uFdg[${G + 1}];
/** Where a place is seen while space is folded or drawn out between here and there. */
vec3 bendAt(vec3 p){ if(uFd2.w<.5) return p; vec2 q=p.xz-uFd0.xy, d=uFd0.zw, sd=vec2(d.y,-d.x); float s=dot(q,d)-uFd1.x, l=dot(q,sd), f=1.-smoothstep(uFd1.w,uFd1.w*2.5,abs(l)); if(f>0.&&s>0.){ float u=min(s/uFd1.y,1.), t=(s-uFd1.y)/uFd2.x, rel=t<=0.?1.:1.-smoothstep(0.,1.,t), g=u*${G}.; int i=min(int(g),${G - 1}); float pr=mix(uFdg[i],uFdg[i+1],g-float(i)); p.xz+=d*((uFd1.z-1.)*uFd1.y*u*rel*f)+sd*(l*inversesqrt(l*l+1.6)*uFd2.y*f*smoothstep(0.,.06,u)*(1.-smoothstep(.94,1.02,s/uFd1.y))*exp(-l*l/12.)); p.y-=pr*rel*f*uFd2.z; } return p+uFd3; }
/** The wearer keeps his shape wherever he walks. */
vec3 seenAt(vec3 p){ if(uFd2.w>.5){ if(uRig.w>.5) p+=bendAt(uRig.xyz)-uRig.xyz; else p=bendAt(p); } return p; }
`;
