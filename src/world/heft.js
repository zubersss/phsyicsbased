// What shows that weight has changed: where things weigh little, stones and clods of turf leave the ground, turn over and hang there;
// where they weigh much, they come down like shot. They are light things in the air like any other, so wind carries them off,
// a black hole swallows them and stopped time holds them.
import * as THREE from 'three';
import { V3, clamp, rand, rng, TAU } from '../core/util.js';
import { F } from '../physics/fields.js';
import { PT } from '../render/particles.js';

const _a = V3(), _w = V3(), _p = V3();
const lump = () => {
  const g = new THREE.IcosahedronGeometry(1, 1), p = g.attributes.position, r = rng(57), m = new Map(), v = [], idx = []; for (let i = 0; i < p.count; i++) { const q = [p.getX(i), p.getY(i), p.getZ(i)], k = q.map(c => c.toFixed(2)).join(); if (!m.has(k)) { m.set(k, v.length / 3); const s = 0.7 + r() * 0.45; v.push(q[0] * s, q[1] * s * 0.8, q[2] * s); } idx.push(m.get(k)); }
  const o = new THREE.InstancedBufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); o.setIndex(idx); o.computeVertexNormals(); return o;
};
export class Heft {
  constructor(sim) {
    this.s = sim; const R = sim.R, cap = this.cap = sim.mobile ? 210 : 320, g = this.g = lump(), at = n => { const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); a.usage = THREE.DynamicDrawUsage; g.setAttribute(n, a); return a; }; this.list = []; this.owe = 0;
    this.P = at('iP'); this.Q = at('iQ'); this.M = at('iV'); g.instanceCount = 0; // where and how large; which way it is turned; how far it went since the last picture, and its luck
    this.m = R.add(g, R.surface({
      name: 'heft', attrs: 'in vec4 iP,iQ,iV;', vary: 'V vec3 vL; V vec3 vM; flat V float vS;', was: 'wold=wpos-iV.xyz;',
      vert: /* glsl */`vec3 q=position*vec3(1.,.75+.4*fract(iV.w*7.),.8+.3*fract(iV.w*31.)); vL=q; vS=iV.w; vM=normal; wpos=iP.xyz+(q+2.*cross(iQ.xyz,cross(iQ.xyz,q)+iQ.w*q))*iP.w; wnor=normal+2.*cross(iQ.xyz,cross(iQ.xyz,normal)+iQ.w*normal);`,
      frag: /* glsl */`vec3 w=abs(vM); vec2 uv=w.y>w.x&&w.y>w.z?vL.xz:w.x>w.z?vL.zy:vL.xy; uv=uv*.55+vS*7.; vec2 dx=dFdx(uv),dy=dFdy(uv); vec4 b=bioAt(vW.xz); float clod=step(fract(vS*13.),.55*(1.-b.w)); Mt m=matG(clod>.5?L_SOIL:L_GRANITE,uv,dx,dy); N=bump(N,vW,dx,dy,m.n*.9);
        vec3 st=S(156.,146.,136.)*b.x+S(204.,146.,102.)*b.y+S(146.,146.,122.)*b.z+S(166.,178.,200.)*b.w, so=S(112.,82.,58.)*b.x+S(170.,92.,56.)*b.y+S(82.,68.,50.)*b.z+S(150.,160.,180.)*b.w, tu=S(108.,122.,46.)*b.x+S(206.,168.,88.)*b.y+S(74.,118.,48.)*b.z+S(230.,237.,248.)*b.w;
        float top=smoothstep(.22,.42,vL.y+(m.h-.5)*.4); albedo=mix(st,mix(so,tu,top),clod)*m.c*(.9+.25*fract(vS*5.)); albedo=mix(albedo,S(228.,236.,248.),b.w*top*.8); ao=m.ao; gloss=.08; trans=clod*top*.2;`,
    }), { cascades: [0], order: 6 }); this.m.visible(false);
  }
  /** One more leaves the ground of a field, near enough to be seen. */
  rise(q) {
    const S = this.s, T = S.terrain, c = S.player.p, d = Math.hypot(c.x - q.p.x, c.z - q.p.z), out = d > q.r * 1.05, a = out ? Math.atan2(q.p.x - c.x, q.p.z - c.z) : S.player.cy, f = (out ? d - q.r : 0) + 3 + 34 * rand() ** 1.25, l = (rand() - 0.5) * (7 + f * 1.5), x = c.x + Math.sin(a) * f + Math.cos(a) * l, z = c.z + Math.cos(a) * f - Math.sin(a) * l;
    if (Math.hypot(x - q.p.x, z - q.p.z) > q.r * 0.93 || T.depth(x, z) > -0.02) return; const u = rand(), s = 0.06 + 0.46 * u * u * u, y = T.height(x, z); if (Math.abs(y - q.p.y) > q.r * 0.8 || Math.hypot(x - S.R.cam.position.x, z - S.R.cam.position.z) < 1.6) return;
    const e = V3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize(); this.list.push({ p: V3(x, y - s * 0.6, z), v: V3(), o: V3(x, y - s * 0.6, z), s, k: 1, q: new THREE.Quaternion(), e, w: (0.25 + rand() * 1.1) * (0.12 / (s + 0.08)), top: 0.9 + rand() * (5 + 8 * s), luck: rand(), up: true, rest: 0 });
    if (s > 0.12 && rand() < 0.7) S.fx.burst(PT.DUST, _p.set(x, y + 0.05, z), 3, { r: s, speed: 0.4, up: 0.3, life: 1.4, size: 0.2 + s });
  }
  tick(dt, real) {
    const S = this.s, L = this.list, Fd = S.fields; let light = null; for (const f of Fd.list) if (f.type === F.LIFT && f.param < 0.9 && f.k > 0.25 && !f.quiet) light = f; if (!light && !L.length) { if (this.g.instanceCount) { this.g.instanceCount = 0; this.m.visible(false); } return; }
    const T = S.terrain, A = this.P.array, B = this.Q.array, M = this.M.array, back = S.clock.rate < 0, eye = S.R.cam.position; if (light && dt > 0) { const want = this.cap * (1 - light.param); this.owe += dt * want * 0.7; while (this.owe >= 1) { this.owe--; if (L.length < want) this.rise(light); } }
    let n = 0; for (let i = L.length - 1; i >= 0; i--) {
      const e = L[i], y0 = T.height(e.p.x, e.p.z) + e.s * 0.35; e.o.copy(e.p); let gone = false;
      if (back) { e.p.y -= real * 5; if (e.p.y < y0 - e.s) gone = true; } else if (dt > 0) {
        const h = Math.min(dt, 0.05) * (Fd.list.length ? Fd.timeAt(e.p) : 1), g = Fd.accelAt(e.p, _a); Fd.windAt(e.p, _w); const up = g < 0.92; _w.sub(e.v); const rel = _w.length(); e.v.addScaledVector(_w, Math.min(0.6, h * (0.10 + rel * 0.012) / Math.sqrt(e.s + 0.03))); e.v.addScaledVector(_a, h); e.v.y -= 9.81 * g * h;
        if (up && _a.lengthSq() < 60) { const over = e.p.y - y0 - e.top; if (over > 0) e.v.y -= (over * 1.4 + e.v.y * 1.6) * h; } if (e.v.lengthSq() > 6400) e.v.setLength(80); e.p.addScaledVector(e.v, h); const t = Math.min(1, e.w * h * (up ? 0.8 : 2) * (1 + Math.min(4, e.v.length() * 0.15))); e.q.multiply(_q.set(e.e.x * t * 0.5, e.e.y * t * 0.5, e.e.z * t * 0.5, 1)).normalize();
        if (e.p.y < y0) { const hit = -e.v.y; e.p.y = Math.min(y0, Math.max(e.p.y, y0 - e.s * 0.9)); if (hit > 0.2 || !up) { e.p.y = y0; if (hit > 5 && Math.hypot(e.p.x - eye.x, e.p.z - eye.z) < 50) { S.fx.burst(PT.DUST, e.p, hit > 14 ? 5 : 2, { r: e.s, speed: 0.6 + hit * 0.05, up: 0.4 + hit * 0.03, life: 1.2, size: 0.18 + e.s * 1.2, flat: true }); if (e.s > 0.09) S.audio?.at('thud', e.p, clamp(e.s * hit * 0.06, 0.05, 0.6)); } e.v.y = hit > 1.5 ? hit * 0.16 : 0; e.v.x *= 0.55; e.v.z *= 0.55; e.w *= 0.6; } } if (!up && e.p.y < y0 + 0.05 && e.v.lengthSq() < 0.4) { e.rest += h; if (e.rest > 2.5 + e.luck * 3) { e.k -= h * 0.9; gone = e.k <= 0; } }
        const wl = T.waterLevel(e.p.x, e.p.z); if (wl > -50 && e.p.y < wl && y0 < wl) { S.splash(_p.set(e.p.x, wl, e.p.z), 0.5 + e.s * 3, 1); gone = true; } for (const f of Fd.list) if (f.type === F.WELL && e.p.distanceTo(f.p) < Math.max(1.2, f.r * 0.05)) gone = true; if (Math.hypot(e.p.x - eye.x, e.p.z - eye.z) > 130) gone = true;
      }
      if (gone) { L[i] = L[L.length - 1]; L.pop(); continue; } const o = n * 4; A[o] = e.p.x; A[o + 1] = e.p.y; A[o + 2] = e.p.z; A[o + 3] = e.s * clamp(e.k); B[o] = e.q.x; B[o + 1] = e.q.y; B[o + 2] = e.q.z; B[o + 3] = e.q.w; M[o] = e.p.x - e.o.x; M[o + 1] = e.p.y - e.o.y; M[o + 2] = e.p.z - e.o.z; M[o + 3] = e.luck; n++;
    }
    this.g.instanceCount = n; this.m.visible(n > 0); for (const a of [this.P, this.Q, this.M]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * 4); a.needsUpdate = true; }
  }
  /** All at once and as hard as the weight says. */
  slam(p, r, v = 30) { for (const e of this.list) if (e.p.distanceTo(p) < r) e.v.y = -v; }
}
const _q = new THREE.Quaternion();
