// Ropes of water in the air. Each is a chain of parcels that fly, fall and are blown about like anything
// else; a tube is drawn through them, so a jet bends when he turns and its tail still lands after he stops.
import * as THREE from 'three';
import { V3, clamp } from '../core/util.js';

const N = 44, ROWS = 6, SIDES = 11, SUB = 2, _w = V3(), _a = V3();
export class Rills {
  constructor(sim) {
    this.sim = sim; this.list = []; const t = this.tex = new THREE.DataTexture(new Float32Array(N * ROWS * 8), N, ROWS * 2, THREE.RGBAFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; this.free = [...Array(ROWS).keys()];
    const g = this.g = new THREE.InstancedBufferGeometry(), pos = [], idx = [], M = (N - 1) * SUB; for (let k = 0; k <= M; k++) for (let s = 0; s <= SIDES; s++) { pos.push(k / SUB, s / SIDES * Math.PI * 2, 0); if (k < M && s < SIDES) { const i = k * (SIDES + 1) + s; idx.push(i, i + SIDES + 1, i + 1, i + 1, i + SIDES + 1, i + SIDES + 2); } } g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); this.iR = new THREE.InstancedBufferAttribute(new Float32Array(ROWS * 3), 3).setUsage(THREE.DynamicDrawUsage); g.setAttribute('iR', this.iR); g.instanceCount = 0;
    this.mesh = sim.R.addFx(g, sim.R.fx({
      name: 'rill', attrs: 'in vec3 iR;', uni: 'uniform highp sampler2D tRl;', vary: 'V vec3 vN; V vec4 vQ;', uniforms: { tRl: { value: t } },
      vert: /* glsl */`
        int row=int(iR.x+.5), n=int(iR.z+.5), k=int(floor(position.x+1e-4)); float f=position.x-float(k);
        #define PK(j) texelFetch(tRl,ivec2(clamp(j,0,n-1),row*2),0)
        vec4 a=PK(k-1),b=PK(k),c=PK(k+1),d=PK(k+2); vec3 p=.5*(2.*b.xyz+(c.xyz-a.xyz)*f+(2.*a.xyz-5.*b.xyz+4.*c.xyz-d.xyz)*f*f+(3.*b.xyz-a.xyz-3.*c.xyz+d.xyz)*f*f*f), T=.5*((c.xyz-a.xyz)+2.*(2.*a.xyz-5.*b.xyz+4.*c.xyz-d.xyz)*f+3.*(3.*b.xyz-a.xyz-3.*c.xyz+d.xyz)*f*f);
        T=dot(T,T)<1e-8?vec3(0,0,1):normalize(T); vec3 s=normalize(cross(T,abs(T.y)>.94?vec3(1,0,0):vec3(0,1,0))), q=cross(s,T); float r=mix(b.w,c.w,f); if(position.x>float(n-1)) r=0.; vec3 dir=s*cos(position.y)+q*sin(position.y);
        // lumps belong to the water, so they travel with it
        float id=iR.y-position.x; float wob=(vnoise3(vec3(id*.55,dir.xy*1.3+id*.13))-.5)*.75+(vnoise3(vec3(id*1.7,dir.yz*2.6))-.5)*.35; wpos=p+dir*r*(1.+wob); vN=normalize(dir-T*wob*.3); vQ=vec4(id,position.y,r,texelFetch(tRl,ivec2(clamp(k,0,n-1),row*2+1),0).x);`,
      frag: /* glsl */`
        if(vQ.z<.004) discard; vec3 v=normalize(vW-uCam), n=normalize(vN); if(dot(n,v)>0.) discard; vec3 ring=vec3(vQ.x*1.6,cos(vQ.y)*1.5,sin(vQ.y)*1.5); float g0=vnoise3(ring), g1=vnoise3(ring*vec3(2.1,2.3,2.3)+4.), g2=vnoise3(ring*vec3(5.3,6.,6.)+9.); n=normalize(n+(vec3(g0,g1,g2)-.5)*vec3(.6,.6,.35)); float f=clamp(-dot(v,n),0.,1.), th=f*2.*vQ.z; vec3 rf=refract(v,n,.75); vec4 q=uVP*vec4(vW+rf*(th*1.6+.15),1.); vec2 u=clamp(q.xy/q.w*.5+.5,vec2(.002),vec2(.998)); if(texture(tLin,u).r<vZ) u=suv; vec3 bg=underSea(texture(tScene,u).rgb,uCam+(vW-uCam)*(texture(tLin,u).r/vZ)), R=reflect(v,n), rc=skyGrad(normalize(vec3(R.x,abs(R.y)+.02,R.z)));
        float sh=sunShadow(vW,n)*cloudShade(vW), fr=.03+.97*pow(1.-f,4.); vec3 li=uAmbSky*1.35+uKeyCol*sh*.5+uFlash; vec3 c=mix(bg*mix(vec3(1),vec3(.62,.90,.94),sat(th*2.5)),S(30.,132.,166.)*li,1.-exp(-th*2.4)); c=mix(c,rc,fr*.85); c+=uKeyCol*sh*(pow(max(dot(R,uKeyDir),0.),300.)*12.+pow(max(dot(R,uKeyDir),0.),30.)*.3+pow(max(dot(rf,uKeyDir),0.),12.)*.5);
        float la=sat(1.-min(abs(g1-.5)*5.,abs(g2-.5)*6.+.15))*.75+g0*.35, k=sat(vQ.w/40.); float fo=smoothstep(1.02-.45*k,1.25-.20*k,la)*sat(vQ.w/14.); fo=max(fo,pow(1.-f,3.)*.35*k); c=mix(c,vec3(.94,.97,.97)*li*1.15,fo*.68); vec4 fg=fogAt(vW); c=mix(c,fg.rgb,fg.a); o=vec4(c,1.);` }), { order: -5 }); this.mesh.visible = false;
  }
  /** emit() gives {p, v, r} for the next parcel or null; move(q, h) flies it and says true when it is done. */
  open(o) { if (!this.free.length) return null; const x = { row: this.free.pop(), pk: [], n: 0, t: 0, on: true, every: 1 / 34, ...o }; this.list.push(x); return x; }
  /** The free flight of a parcel: weight, wind and stopped time. */
  fly(q, h, drag = 0.012) { const F = this.sim.fields, ts = F.list.length ? F.timeAt(q.p) : 1, g = F.accelAt(q.p, _a); h *= ts; F.windAt(q.p, _w); _w.sub(q.v); q.v.addScaledVector(_w, Math.min(0.5, h * _w.length() * drag)).addScaledVector(_a, h * 0.8); q.v.y -= 9.81 * g * h; q.o.copy(q.p); q.p.addScaledVector(q.v, h); q.age += h; return ts; }
  tick(dt) {
    const L = this.list; if (!L.length) { this.mesh.visible = false; return; } if (this.sim.clock.rate < 0) { for (const x of L) { x.on = false; x.pk.length = 0; } }
    const D = this.tex.image.data, A = this.iR.array; let n = 0; for (let i = L.length - 1; i >= 0; i--) {
      const x = L[i]; if (x.shape) { if (!x.shape(x, dt)) x.pk.length = 0, x.on = false; } else { if (dt > 0) for (let k = 0; k < x.pk.length; k++) { const q = x.pk[k]; if (!q.dead && x.move(q, dt)) q.dead = true; } while (x.pk.length && x.pk[x.pk.length - 1].dead) x.pk.pop(); if (x.on && (x.t += dt) >= x.every) { const gap = x.t; x.t %= x.every; const e = x.emit(gap); if (e) { x.pk.unshift({ o: e.p.clone(), age: 0, ...e }); x.n++; if (x.pk.length > N) { const q = x.pk.pop(); if (!q.dead) x.lost?.(q); } } } }
      if (!x.on && !x.pk.length) { this.free.push(x.row); L.splice(i, 1); x.done?.(); continue; } if (x.pk.length < 2) continue; let o = x.row * 2 * N * 4; const mo = x.on && x.mouth && x.pk.length < N ? x.mouth() : null, m = mo ? 1 : 0; if (mo) { D[o] = mo.p.x; D[o + 1] = mo.p.y; D[o + 2] = mo.p.z; D[o + 3] = mo.r; D[o + N * 4] = x.pk[0].v.length(); o += 4; } for (let k = 0; k < N - m; k++, o += 4) { const q = x.pk[Math.min(k, x.pk.length - 1)]; D[o] = q.p.x; D[o + 1] = q.p.y; D[o + 2] = q.p.z; D[o + 3] = k === x.pk.length - 1 || q.dead ? 0 : k === 0 && !x.on ? 0 : q.r * clamp(q.age * 9 + 0.35, 0, 1); D[o + N * 4] = q.v.length(); }
      A[n * 3] = x.row; A[n * 3 + 1] = (x.n + m) % 4096; A[n * 3 + 2] = x.pk.length + m; n++;
    }
    this.g.instanceCount = n; this.mesh.visible = n > 0; if (n) { this.tex.needsUpdate = true; this.iR.needsUpdate = true; }
  }
}
