// Water that has left its bed. Weightless water gathers into wobbling globes that drift, merge, ride the
// wind, hang in stopped time and, when their weight comes back, fall and soak whatever is underneath.
import * as THREE from 'three';
import { V3, clamp, rand, damp, TAU } from '../core/util.js';
import { F } from '../physics/fields.js';
import { Tape } from '../physics/tape.js';
import { PT } from '../render/particles.js';

const CAP = 64, _w = V3(), _a = V3(), _d = V3();
export class Globes {
  constructor(sim) {
    this.sim = sim; this.list = []; const R = sim.R, src = new THREE.IcosahedronGeometry(1, 6), g = this.g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', src.attributes.position); g.instanceCount = 0;
    for (const n of ['iA', 'iB']) { const a = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); this[n] = a; }
    const m = R.fx({
      name: 'globe', side: THREE.FrontSide, attrs: 'in vec4 iA,iB;', vary: 'V vec3 vN; V vec4 vG;', fns: 'float wob(vec3 p,float t,float k){ return 1.+k*(sin(p.x*2.6+t*2.1)*sin(p.y*2.2-t*1.7)*.5+sin(p.z*3.4+t*2.9+p.x*1.7)*.32+sin(p.y*5.1-t*3.7+p.z*2.3)*.14); }',
      vert: 'float t=timeAt(iA.xyz)+iB.x*30., k=iB.y; vec3 p=position; vec3 st=vec3(0.,iB.z,0.); float r=wob(p,t,k); vec3 a=normalize(cross(p,vec3(.31,.9,.2))), b=cross(p,a); float e=.06; vec3 p0=p*r, p1=normalize(p+a*e), p2=normalize(p+b*e); p1*=wob(p1,t,k); p2*=wob(p2,t,k); vN=normalize(cross(p1-p0,p2-p0)); if(dot(vN,p)<0.) vN=-vN; p0.y*=1.+iB.z*.35; p0.xz*=1.-iB.z*.12; wpos=iA.xyz+p0*iA.w; vG=vec4(iA.w,iB.w,iB.x,0.);',
      frag: /* glsl */`
        vec3 v=normalize(vW-uCam), n=normalize(vN); float f=clamp(-dot(v,n),0.,1.), th=f*2.*vG.x; vec3 rf=refract(v,n,.75); vec4 q=uVP*vec4(vW+rf*th*1.7,1.); vec2 u=q.xy/q.w*.5+.5; u=clamp(u,vec2(.002),vec2(.998)); if(texture(tLin,u).r<vZ-vG.x*.4) u=suv; vec3 bg=underSea(texture(tScene,u).rgb,uCam+(vW-uCam)*(texture(tLin,u).r/vZ));
        vec3 R=reflect(v,n); vec3 rc=skyGrad(normalize(vec3(R.x,abs(R.y)+.02,R.z))); if(R.y<0.) rc=mix(rc,uAmbGnd*.9,clamp(-R.y*1.6,0.,.8)); float sh=sunShadow(vW,n)*cloudShade(vW), fr=.03+.97*pow(1.-f,4.5);
        vec3 deep=S(40.,150.,150.)*(dot(uAmbSky,vec3(.33))*1.5+.3*uKeyCol.g*max(uKeyDir.y,0.)); vec3 c=mix(bg,deep,1.-exp(-th*.16)); float tr=pow(max(dot(rf,uKeyDir),0.),24.)*sh; c+=uKeyCol*tr*.7; c=mix(c,rc,fr); c+=uKeyCol*sh*(pow(max(dot(R,uKeyDir),0.),420.)*14.+pow(max(dot(R,uKeyDir),0.),50.)*.4);
        vec4 fg=fogAt(vW); c=mix(c,fg.rgb,fg.a); float vo=max(vG.y-1.,0.); if(vo>.01){ vec3 q3=n*2.3+vec3(vG.z*9.,uTime*2.6,-uTime*1.9); float r1=abs(vnoise(q3.xy*1.7+q3.z)-.5), r2=abs(vnoise(q3.yz*2.6-q3.x)-.5); float ar=smoothstep(.055,.0,r1)+smoothstep(.04,.0,r2)*.7; c+=(vec3(.7,1.2,3.4)*ar*(.35+.65*f)+vec3(.10,.22,.62)*(1.2-f))*min(vo,1.6)*(.75+.25*sin(uTime*37.+vG.z*20.)); } o=vec4(c,1.)*min(vG.y,1.);` });
    this.mesh = R.addFx(g, m, { order: -6 });
  }
  add(p, r, v = V3(), o = {}) { if (this.list.length >= CAP) { if (o.soft) return null; const i = this.list.findIndex(x => !x.held); if (i < 0) return null; this.list.splice(i, 1); } const x = { p: p.clone(), v: v.clone(), r: o.grow ? 0.05 : r, R: r, seed: rand(), wob: 0.2, st: 0, age: 0, a: 1, born: this.sim.clock.t, h: new Tape(), hT: 0, ts: 1, size: r, held: false }; this.list.push(x); return x; }
  /** Throw a spray of globes out of the water at p. */
  burst(p, n, r, sp) { for (let i = 0; i < n; i++) { const a = rand() * TAU, s = sp * (0.4 + 0.6 * rand()); this.add(V3(p.x + Math.cos(a) * r * 2, p.y + r * 0.5, p.z + Math.sin(a) * r * 2), r * (0.35 + 0.65 * rand()), V3(Math.cos(a) * s * 0.55, s, Math.sin(a) * s * 0.55), { soft: true }); } }
  /** A globe breaks: rings on water, wet ground on land, and no more fire. */
  burstAt(x, y, sp) {
    const S = this.sim, T = S.terrain, p = V3(x.p.x, y, x.p.z); if (x.volt > 0.1) S.weave.unbottle(x, p); const wl = T.waterLevel(p.x, p.z), wet = wl > T.height(p.x, p.z); S.water.splash(p, x.r * 1.3, wet ? Math.min(1.6, x.r) : 0); S.fx.burst(PT.SPLASH, p, Math.min(40, 10 + x.r * 16 | 0), { r: x.r * 0.7, speed: 2 + sp * 0.35, up: 2 + sp * 0.25, life: 1.1, size: 0.07 + x.r * 0.05 }); S.audio?.at('splash', p, clamp(0.25 + x.r * 0.35)); if (wet) return; if (x.r > 0.3) S.flood?.pour(p.x, p.z, 0.8 + x.r * 1.6, 4.19 * x.r ** 3, x.v.x * 0.4, x.v.z * 0.4);
    const G = S.ground; S.weave.douse(p, 1.5 + x.r * 2.4, 0.5 + x.r); G.soak(p.x, p.z, 1.5 + x.r * 2.4, 0.9); let out = 0; G.disc(p.x, p.z, 1.5 + x.r * 2.4, i => { if (G.fire[i] > 0) { G.fire[i] = 0; out = 1; } }); S.veg.near(p.x, p.z, 1.5 + x.r * 2, t => { if (t.type === 'tree' && S.veg.burning.has(t)) { S.veg.burning.delete(t); S.veg.changed.add(t); out = 1; } }); if (out) { S.note('rainfire'); S.audio?.at('hiss', p, 0.8); for (let i = 0; i < 6; i++) S.fx.emit(PT.SMOKE, p, V3((rand() - 0.5) * 2, 2 + rand() * 2, (rand() - 0.5) * 2), 3, 1.2); }
    S.phys.near(p, 1.4 + x.r, b => { b.burning = false; if (!b.fixed && b.mass < 1500) b.impulse(V3(b.p.x - p.x, 0.6, b.p.z - p.z).multiplyScalar(b.mass * Math.min(3, x.r))); }); if (x.r > 0.6) S.shove(p, x.r * 1.6, 2 + x.r);
  }
  tick(dt) {
    const S = this.sim, T = S.terrain, fd = S.fields, L = this.list, rate = S.clock.rate; if (rate < 0) { const t = S.clock.t; for (let i = L.length - 1; i >= 0; i--) { const x = L[i], s = x.h.back(t); if (!s || t < x.born) { L.splice(i, 1); continue; } x.p.set(s[0], s[1], s[2]); x.r = s[3]; x.v.set(0, 0, 0); } this.draw(); return; }
    // weightless water comes up by itself
    for (const f of fd.list) { const lift = f.type === F.LIFT && f.param < 0.35 && f.k > 0.3, tor = f.type === F.VORTEX && !f.updraft; if (!lift && !tor) continue; f.wq = (f.wq || 0) + dt * (lift ? clamp(f.r * 0.22, 2, 14) : 1.2); while (f.wq > 1) { f.wq--; const a = rand() * TAU, r = Math.sqrt(rand()) * f.r * (lift ? 0.92 : 0.8), x = f.p.x + Math.cos(a) * r, z = f.p.z + Math.sin(a) * r, d = T.depth(x, z), wl = T.waterLevel(x, z); if (wl < -50 || d < 0.25 || T.isIce?.(x, z) || Math.abs(wl - f.p.y) > f.r) continue; const R = clamp(0.25 + rand() ** 2 * (0.5 + f.r * 0.035), 0.25, Math.min(3.4, 0.5 + d * 0.9)), y = this.add(V3(x, wl - R * 0.2, z), R, V3((rand() - 0.5) * 0.6, tor ? 5 : 0.8 + rand() * 1.4, (rand() - 0.5) * 0.6), { grow: true, soft: true }); if (y) { if (T.natural(x, z) < T.height(x, z)) S.flood?.take(x, z, R * 1.4, 4.19 * R ** 3); S.water.splash(V3(x, wl, z), R * 1.2, -0.5); if (lift) S.note('lagoon'); } } }
    for (let i = L.length - 1; i >= 0; i--) {
      const x = L[i], ts = x.ts = fd.list.length ? fd.timeAt(x.p) : 1, h = Math.min(0.05, dt * ts), g = fd.accelAt(x.p, _a); x.age += h; x.r = damp(x.r, x.R, 2.6, h); if (x.held) { x.wob = damp(x.wob, 0.13 + x.v.length() * 0.012, 4, h); } else {
        fd.windAt(x.p, _w); _d.copy(_w).sub(x.v); const w = _d.length(); x.v.addScaledVector(_d, Math.min(0.9, h * w * 0.05 / (0.4 + x.r))); if (g > 0.55) x.v.addScaledVector(_a, h); else { x.v.y += _a.y * h * 0.5; x.v.x += _a.x * h; x.v.z += _a.z * h; x.v.multiplyScalar(Math.exp(-h * 0.35)); } x.v.y -= 9.81 * g * h; x.v.clampLength(0, 70); x.p.addScaledVector(x.v, h); x.st = damp(x.st, clamp(-x.v.y * 0.05, 0, 0.7), 4, h); x.wob = damp(x.wob, 0.06 + Math.min(0.2, w * 0.012), 2, h);
        const wl = T.waterLevel(x.p.x, x.p.z), gy = T.height(x.p.x, x.p.z), y = Math.max(wl, gy); if (x.p.y - x.r * 0.7 < y && x.age > 0.35 && (x.v.y < -1.2 || g > 0.6)) { this.burstAt(x, y + 0.05, x.v.length()); L.splice(i, 1); continue; } if (x.p.y - x.r < y && wl < gy) { x.p.y = y + x.r; x.v.y = Math.abs(x.v.y) * 0.4; } if (w > 34 && x.r > 0.5 && rand() < h * 3) { S.fx.burst(PT.SPLASH, x.p, 14, { r: x.r, speed: 3, vel: _w.clone().multiplyScalar(0.5), life: 1.6, size: 0.09 }); S.weave.moist = Math.max(S.weave.moist, 20); x.R *= 0.7; this.add(x.p, x.R * 0.8, x.v.clone().add(V3((rand() - 0.5) * 5, rand() * 3, (rand() - 0.5) * 5)), { soft: true }); }
        if (rand() < h * 0.8 * x.r && x.v.length() > 3) S.fx.emit(PT.SPLASH, V3(x.p.x, x.p.y - x.r, x.p.z), x.v.clone().multiplyScalar(0.5), 0.8, 0.07);
      }
      // creatures and small things get swallowed
      if ((x.hT += dt) > 0.12) { x.hT = 0; x.h.push(S.clock.t, [x.p.x, x.p.y, x.p.z, x.r]); }
      for (let j = i - 1; j >= 0; j--) { const y = L[j], d = x.p.distanceTo(y.p); if (d < (x.r + y.r) * 0.72 && x.age > 0.6 && y.age > 0.6) { const [a, b] = x.held || !y.held && x.R > y.R ? [x, y] : [y, x], va = a.R ** 3, vb = b.R ** 3, R = Math.cbrt(va + vb); if (R > (a.held ? 7 : 4.2)) { if (d > 0.01) { _d.subVectors(x.p, y.p).multiplyScalar(0.8 * dt * 10 / d); x.v.add(_d); y.v.sub(_d); } continue; } if (!a.held) { a.p.lerp(b.p, vb / (va + vb)); a.v.lerp(b.v, vb / (va + vb)); } a.R = a.size = R; a.wob = 0.42; if (b.volt) a.volt = Math.min(3, (a.volt || 0) + b.volt); L.splice(L.indexOf(b), 1); break; } }
    }
    this.draw();
  }
  draw() { const A = this.iA.array, B = this.iB.array; let n = 0; const c = this.sim.R.cam.position; for (const x of [...this.list].sort((a, b) => b.p.distanceToSquared(c) - a.p.distanceToSquared(c))) { const o = n++ * 4; A[o] = x.p.x; A[o + 1] = x.p.y; A[o + 2] = x.p.z; A[o + 3] = x.r; B[o] = x.seed; B[o + 1] = x.wob; B[o + 2] = x.st; B[o + 3] = x.a + Math.min(3, x.volt || 0); } this.g.instanceCount = n; this.iA.needsUpdate = this.iB.needsUpdate = true; this.mesh.visible = n > 0; }
}
