// River, mere, hot pools and sea: a flowing surface with a wave-equation ripple sim and ray-traced
// reflections, plus the sheets of falling water between levels.
import * as THREE from 'three';
import { V3, TAU, lerp, clamp, rand, rng, noise2, smooth } from '../core/util.js';
import { PT } from '../render/particles.js';
import { N, CELL, EDGE, LAND, SEA, SPRINGS, CASCADE, LAKE } from './terrain.js';

const RS = 256, AREA = 56;
const CH = 64, NC = (N - 1) / CH, CW = CH * CELL; // the surface is made in squares of 100 m: fine ones round the wearer, plain ones everywhere else
export class Water {
  constructor(R, terrain) {
    this.R = R; this.T = terrain;
    // ripples
    this.rt = [0, 1].map(() => { const t = R.target(RS, RS, { type: THREE.HalfFloatType, format: THREE.RGFormat }); return t; }); this.cur = 0; this.o = new THREE.Vector2(); this.splats = [];
    this.uR = { tRip: { value: this.rt[0].texture }, uRip: { value: new THREE.Vector4(0, 0, AREA, 0) }, uFine: { value: new THREE.Vector4(9e4, 9e4, -9e4, -9e4) }, uRn: { value: 0 }, uRa: { value: [0, 1, 2].map(() => new THREE.Vector4()) }, uRk: { value: [0, 1, 2].map(() => new THREE.Vector4()) } }; this.rifts = [];
    this.sim = R.pass('ripples', /* glsl */`precision highp float; uniform sampler2D tI; uniform vec2 uShift; uniform vec4 uSp[16]; uniform int uSn; uniform float uRain,uSeed; in vec2 uv0; out vec4 o;
      float h(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
      void main(){ vec2 px=vec2(1./${RS}.), u=uv0+uShift; vec2 c=texture(tI,u).rg; float s=texture(tI,u+vec2(px.x,0)).r+texture(tI,u-vec2(px.x,0)).r+texture(tI,u+vec2(0,px.y)).r+texture(tI,u-vec2(0,px.y)).r;
        float n=c.r*2.-c.g+(s-4.*c.r)*.24; n*=.985; for(int i=0;i<uSn;i++){ float d=length((uv0-uSp[i].xy)*${AREA}.); n+=uSp[i].w*exp(-d*d/(uSp[i].z*uSp[i].z)); }
        n+=step(1.-uRain*.0016,h(floor(uv0*${RS}./2.)+uSeed))*-.35; vec2 e=smoothstep(.5,.44,abs(uv0-.5)); n*=e.x*e.y; if(any(greaterThan(abs(u-.5),vec2(.5)))) n=0.; o=vec4(clamp(n,-2.,2.),c.r*e.x*e.y,0,1); }`,
      { tI: { value: null }, uShift: { value: new THREE.Vector2() }, uSp: { value: Array.from({ length: 16 }, () => new THREE.Vector4()) }, uSn: { value: 0 }, uRain: { value: 0 }, uSeed: { value: 0 } });
    const mat = this.mat = R.fx({
      name: 'water', attrs: 'in vec2 aF;', vary: 'V vec2 vF; flat V float vK;', blend: 'premul', uniforms: this.uR, uni: 'uniform sampler2D tRip; uniform vec4 uRip,uFine,uRa[3],uRk[3]; uniform int uRn; uniform float uFlood;', defines: { STEPS: R.q.water, SSR: R.q.ssr },
      fns: /* glsl */`// how far inside a gap a blade has cut into the water, in metres; less than nothing outside
        float rift(vec2 p){ float m=-99.; for(int i=0;i<uRn;i++){ vec2 d=uRa[i].zw-uRa[i].xy; float L=length(d); d/=L; vec2 q=p-uRa[i].xy; float u=dot(q,d); m=max(m,uRk[i].x*uRk[i].y*smoothstep(0.,6.,u)*smoothstep(0.,6.,L-u)-abs(q.x*d.y-q.y*d.x)-(1.-uRk[i].y)*3.); } return m; }
        float rip(vec2 xz){ vec2 u=(xz-uRip.xy)/uRip.z+.5; return texture(tRip,u).r; }
        // three trains of swell rolling in toward the cliffs: xy slope, z height
        vec3 swell(vec2 p,float t){ vec3 r=vec3(0); const vec4 W[3]=vec4[3](vec4(-.78,-.62,.115,.34),vec4(-.52,-.85,.21,.17),vec4(-.97,-.22,.36,.08)); for(int i=0;i<3;i++){ float a=dot(p,W[i].xy)*W[i].z-t*sqrt(9.8*W[i].z)*.62; float s=sin(a); r.z+=W[i].w*(exp(s-1.)*2.-.6); r.xy+=W[i].xy*W[i].w*W[i].z*2.*exp(s-1.)*cos(a); } return r; }
        // the same sea for the eye that looks from afar: trains that bend and break up, so that no two crests run alike
        vec3 swellFar(vec2 p,float t,float k){ vec2 w=(vec2(vnoise(p*.021),vnoise(p*.021+31.))-.5)*34.+(vec2(vnoise(p*.09+7.),vnoise(p*.09+53.))-.5)*7.; return swell(p+w*k,t)*mix(1.,.14+.62*vnoise(p*.012+t*.01),k); }`,
      vert: /* glsl */`float sea=step(position.y,-2.); wpos.y+=uFlood*(1.-sea); vF=aF; vK=modelMatrix[3].x; if(sea>.5) wpos.y+=swell(position.xz,timeAt(position)).z*(1.+min(length(uWind)*.08,2.2)); vec3 p=wpos; vec4 ac=accelAt(p); vec3 w=windAt(p)-uWind; float e=length(w.xz);
        wpos.y+=clamp(ac.y*.05,-1.6,2.6)+clamp(w.y*.10,-1.2,4.)-min(e*.012,.35); wpos.xz+=clamp(ac.xz*.03,-1.,1.); float t=timeAt(p); wpos.y+=(sin(p.x*.7+t*1.6)*sin(p.z*.6-t*1.3)*.035+rip(p.xz)*.10)*(1.+min(length(uWind)*.12+e*.12,3.)); if(uRn>0){ float q=rift(p.xz); if(q>-9.) wpos.y+=.34*exp(-pow((q+1.6)/1.8,2.)); }`,
      frag: /* glsl */`
        if(vK>.5&&vW.x>uFine.x&&vW.z>uFine.y&&vW.x<uFine.z&&vW.z<uFine.w) discard; // the fine surface lies here
        vec4 bio=bioAt(vW.xz); vec3 V0=vW-uCam; float dist=length(V0); vec3 rd=V0/dist; float t=timeAt(vW); vec4 land=landAt(vW.xz);
        float ice=smoothstep(.72,.9,bio.w)*smoothstep(1.1,.3,length(vF)); vec3 wd=windAt(vW); float sea=step(land.g,-2.)*step(-50.,land.g); if(max(abs(vW.x),abs(vW.z))>LAND*.5-1.) sea=1.; ice*=1.-sea; float spr=smoothstep(SPR.z+4.,SPR.z-4.,distance(vW.xz,SPR.xy)); float rough=.05+min(length(wd)*.010,.35)+min(length(vF)*.045,.16);
        // two flow phases cross-fade so the current never stretches
        vec3 n=vec3(0,1,0); vec2 g=vec2(0); float ph=fract(t*.33); for(int k=0;k<2;k++){ float f=fract(ph+float(k)*.5), w=1.-abs(f*2.-1.); vec2 q=vW.xz-vF*(f-.5)*3.; float e=.12; vec2 a=q*.8+float(k)*7.+uWindOff*.02, b=q*2.3-t*.22;
          g+=w*vec2(vnoise(a+vec2(e,0))-vnoise(a-vec2(e,0))+.5*(vnoise(b+vec2(e,0))-vnoise(b-vec2(e,0))),vnoise(a+vec2(0,e))-vnoise(a-vec2(0,e))+.5*(vnoise(b+vec2(0,e))-vnoise(b-vec2(0,e)))); }
        float r1=.22; vec2 rg=vec2(rip(vW.xz-vec2(r1,0))-rip(vW.xz+vec2(r1,0)),rip(vW.xz-vec2(0,r1))-rip(vW.xz+vec2(0,r1)));
        float fz=smoothstep(50.,220.,dist); vec3 sw=sea>.5?swellFar(vW.xz,t,fz)*(1.+min(length(uWind)*.08,2.2)):vec3(0); if(sea>.5){ float e=.2; vec2 q=vW.xz*.33-vec2(t*.22); g+=1.6*vec2(vnoise(q+vec2(e,0))-vnoise(q-vec2(e,0)),vnoise(q+vec2(0,e))-vnoise(q-vec2(0,e))); rough+=.05; } n=normalize(vec3(-g.x*rough*9.+rg.x*.55-sw.x*1.7,1.,-g.y*rough*9.+rg.y*.55-sw.y*1.7)); n=normalize(mix(n,vec3((vnoise(vW.xz*2.)-.5)*.05,1,0),ice)); if(dist>60.) n=normalize(mix(n,vec3(0,1,0),smoothstep(40.,240.,dist)*.8));
        float rf=uRn>0?rift(vW.xz)+(vnoise(vW.xz*.55+t*.35)-.5)*1.1:-99.; if(rf>.05) discard; if(rf>-3.5) n=normalize(n+vec3(vnoise(vW.xz*2.1+t)-.5,0.,vnoise(vW.xz*2.3-t+7.)-.5)*.5*smoothstep(-3.2,-.4,rf));
        // refraction
        vec2 ru=suv+n.xz*.035*(1.-ice)/(1.+dist*.04); if(texture(tLin,ru).r<vZ) ru=suv; vec3 bed=texture(tScene,ru).rgb; float bz=texture(tLin,ru).r, thick=max(0.,(bz-vZ)*dist/vZ);
        float bog=bio.z*smoothstep(7.,4.6,land.g)*(1.-sea); vec3 deep=mix(mix(S(24.,66.,70.),S(24.,122.,126.),bio.y),mix(S(24.,118.,112.),S(22.,34.,26.),bog),bio.z); deep=mix(deep,mix(mix(S(4.,64.,90.),S(12.,104.,122.),smoothstep(26.,7.,vW.y-land.r)),S(58.,190.,176.),smoothstep(9.,1.2,vW.y-land.r)*step(max(abs(vW.x),abs(vW.z)),LAND*.5-1.)),sea); deep=mix(deep,S(84.,224.,206.),spr); deep=mix(deep,mix(S(74.,160.,140.),S(86.,190.,176.),bio.y),smoothstep(2.6,.4,vW.y-land.r)*mix(.2,.62,fz)*(1.-bog)*(1.-sea)*(1.-spr)); deep*=(dot(uAmbSky,vec3(.33))*1.6+.25*uKeyCol.g*max(uKeyDir.y,0.)); vec3 c=mix(bed*mix(vec3(1.),mix(vec3(.62,.86,.84),vec3(.72,.66,.44),bog),sat(thick)),deep,1.-exp(-thick*mix(mix(.42,.95,bog),1.7,spr)));
        // reflection: trace the depth buffer, then the height field, then the sky
        vec3 R0=reflect(rd,n); R0.y=abs(R0.y)+.015; R0=normalize(R0); vec3 rc=skyGrad(R0); { vec2 q=vW.xz+R0.xz*min((uCloud.y+30.-vW.y)/R0.y,1600.); float cl=smoothstep(.18,.6,texture(tCloudMap,q/uCloud.x+.5).r); rc=mix(rc,mix(uSkyMid*.7+uKeyCol*.10,uSkyHor,.3),cl*.6*smoothstep(.02,.2,R0.y)); }
        #if SSR
        { float s=.25+fract(ign(gl_FragCoord.xy)+.61803*mod(uFrame,32.))*.5, hit=0.; vec3 hc=vec3(0); for(int i=0;i<STEPS;i++){ vec3 p=vW+R0*s; vec4 cp=uVP*vec4(p,1.); vec2 u=cp.xy/cp.w*.5+.5; if(cp.w<.1||any(greaterThan(abs(u-.5),vec2(.499)))) break; float dz=cp.w-texture(tLin,u).r; if(dz>0.&&dz<.4+s*.22){ hc=texture(tScene,u).rgb; vec2 ed=smoothstep(.5,.40,abs(u-.5)); hit=ed.x*ed.y; break; } s*=1.24; s+=.12; }
          if(hit<.99){ float q=3.; for(int i=0;i<12;i++){ vec3 p=vW+R0*q; vec2 gv=textureLod(tGrove,p.xz/LAND+.5,1.).rg; float lh=landAt(p.xz).r; if(lh>vW.y&&lh+gv.x*gv.y*46.>p.y){ vec4 f=fogAt(p); vec4 b=bioAt(p.xz); vec3 lc=(S(120.,96.,44.)*b.x+S(196.,122.,72.)*b.y+S(110.,80.,60.)*b.z+S(190.,206.,226.)*b.w)*(uAmbSky*.6+uKeyCol*.18); rc=mix(mix(lc,f.rgb,f.a),rc,.15); break; } q*=1.42; } }
          rc=mix(rc,hc,hit); }
        #endif
        float fr=.03+.97*pow(1.-max(dot(-rd,n),0.),5.); fr*=1.-.45*spr; fr*=1.-.5*sea; fr=mix(fr,.10+.9*fr,bog); fr=mix(fr,.10+.4*fr,ice); float sh=sunShadow(vW,vec3(0,1,0))*cloudShade(vW);
        vec3 icec=mix(S(150.,190.,214.),S(214.,234.,244.),vnoise(vW.xz*.5))*(uAmbSky*.9+uKeyCol*.3*sh); float crack=smoothstep(.02,.0,abs(vnoise(vW.xz*.42)-.5))+smoothstep(.015,.0,abs(vnoise(vW.xz*1.1+9.)-.5))*.5; icec=mix(icec,vec3(.9,1.,1.)*(uAmbSky+uKeyCol*.3*sh),crack*.6); c=mix(c,icec,ice*.86);
        c=mix(c,rc,fr*mix(1.,.6,ice)); float sd=max(dot(R0,uKeyDir),0.), sp=pow(sd,320.)*9.+pow(sd,40.)*.35; if(fz>0.&&sd>.3){ float gl=vnoise(vW.xz*1.9+t*vec2(.8,-.6))*vnoise(vW.xz*3.1-t*vec2(.7,.9)); sp=mix(sp,pow(sd,240.)*.42+smoothstep(.36,.60,gl)*pow(sd,34.)*1.5+pow(sd,22.)*.05,fz*mix(.75,1.,sea)); } c+=uKeyCol*sp*sh*(1.-ice*.6);
        // foam at the banks, in rapids and wherever power touches the water
        float fo=smoothstep(.34,.0,thick)*.75*(1.-.92*bog)*mix(1.,.45,fz*(1.-sea))+smoothstep(1.7,4.2,length(vF))*.8+smoothstep(4.,16.,length(wd-uWind))*.8+smoothstep(.18,.6,abs(rip(vW.xz)))*.6; if(sea>.5&&max(abs(vW.x),abs(vW.z))<LAND*.5-2.){ float dw=vW.y-land.r, nz=vnoise(vW.xz*.22)*2.4; fo+=smoothstep(4.2,.3,dw)*smoothstep(.15,.85,.5+.5*sin(dw*2.1+t*1.15+nz))*1.15; } if(sea>.5) fo+=smoothstep(.16,.42,sw.z)*smoothstep(.45,.75,vnoise(vW.xz*.05-t*.05))*(.45+smoothstep(4.,14.,length(uWind)))*.8; fo+=smoothstep(-1.7,.0,rf)*.6; float fn=vnoise(vW.xz*3.1-vF*t*.9)*.6+vnoise(vW.xz*7.7-vF*t*1.2)*.4; fo=smoothstep(.55,.72,fn*.7+fo*.5)*sat(fo*1.6)*(1.-ice); c=mix(c,(uAmbSky*1.1+uKeyCol*.34*sh)*vec3(.95,1.,.98),fo*.8);
        vec4 f=fogAt(vW); c=mix(c,f.rgb,f.a); o=vec4(c,1.)*smoothstep(0.,mix(.10,.22,sea),thick+ice);`,
    });
    this.walls(R);
    // refraction blends itself, so draw it where the bank meets the surface without a hard edge
    // The plain surface, in sixteen pieces, with the open sea beyond the edge of the land; and the fine one, which follows the wearer.
    this.far = []; const at = new THREE.Matrix4().makeTranslation(1, 0, 0), S = 4; for (let z = 0; z < S; z++) for (let x = 0; x < S; x++) { const n = (N - 1) / S, g = this.sheet(x * n, z * n, n, 8); if (g) this.far.push(this.lay(g, at)); }
    { const E = EDGE, F = 4200, pos = [], idx = []; for (const [x0, z0, x1, z1] of [[E, -F, F, F], [-F, -F, -E, F], [-E, -F, E, -E], [-E, E, E, F]]) { const n = 8, o = pos.length / 3; for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) pos.push(x0 + (x1 - x0) * i / n, SEA, z0 + (z1 - z0) * j / n); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = o + j * (n + 1) + i; idx.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2); } } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aF', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2)); g.setIndex(idx); this.R.addFx(g, mat, { order: -10 }); }
    this.fine = new Map(); this.jobs = []; this.falls(terrain); this.pads(terrain);
  }
  lay(g, matrix) { g.computeBoundingSphere(); const { center: c, radius } = g.boundingSphere; return { m: this.R.addFx(g, this.mat, { order: -10, matrix }), x: c.x, y: c.y, z: c.z, r: radius + 3 }; }
  /** The wet part of a square of the land, n cells wide from x0, z0, taking every `step`th height. */
  sheet(x0, z0, n, step) {
    const T = this.T, W = T.water, H = T.h, F = T.flow, m = n / step + 1, map = (this.map ||= new Int32Array(512 * 512)).fill(-1, 0, m * m), pos = [], fl = [], idx = [], half = step >> 1;
    // the level where a corner is dry but its square is wet: that of the nearest water
    const level = i => { let w = W[i]; if (w > -50 || step === 1) return w; const cx = i % N, cz = i / N | 0; let best = 1e9; for (let z = Math.max(0, cz - step); z <= Math.min(N - 1, cz + step); z += half || 1) for (let x = Math.max(0, cx - step); x <= Math.min(N - 1, cx + step); x += half || 1) { const v = W[z * N + x], d = Math.abs(x - cx) + Math.abs(z - cz); if (v > -50 && d < best) { best = d; w = v; } } return w; };
    const vert = (x, z, w) => { const k = z * m + x; if (map[k] < 0) { const i = (z0 + z * step) * N + x0 + x * step; map[k] = pos.length / 3; pos.push((x0 + x * step) * CELL - EDGE, w, (z0 + z * step) * CELL - EDGE); let u = F[i] - 128, v = F[N * N + i] - 128; if (step > 1) { const cx = x0 + x * step, cz = z0 + z * step; for (let q = -half; q <= half; q += 2) for (let p = -half; p <= half; p += 2) { const X = cx + p, Z = cz + q; if (X < 0 || Z < 0 || X >= N || Z >= N) continue; const a = F[Z * N + X] - 128, b = F[N * N + Z * N + X] - 128; if (a * a + b * b > u * u + v * v) { u = a; v = b; } } } fl.push(u / 32, v / 32); } return map[k]; };
    for (let z = 0; z < m - 1; z++) for (let x = 0; x < m - 1; x++) {
      const i = (z0 + z * step) * N + x0 + x * step, b = i + step, c = i + step * N, d = c + step; let wet = false, dry = true; if (step === 1) { wet = W[i] > -50 && W[b] > -50 && W[c] > -50 && W[d] > -50; dry = H[i] > W[i] + 0.75 && H[b] > W[b] + 0.75 && H[c] > W[c] + 0.75 && H[d] > W[d] + 0.75; } else for (let q = 0; q <= step; q += half) for (let p = 0; p <= step; p += half) { const k = i + q * N + p; if (W[k] > -50) { wet = true; if (H[k] < W[k] + 0.3) dry = false; } } if (!wet || dry) continue;
      const wa = level(i), wb = level(b), wc = level(c), wd = level(d); if (wa < -50 || wb < -50 || wc < -50 || wd < -50 || Math.max(wa, wb, wc, wd) - Math.min(wa, wb, wc, wd) > 0.7 * step) continue; const va = vert(x, z, wa), vb = vert(x + 1, z, wb), vc = vert(x, z + 1, wc), vd = vert(x + 1, z + 1, wd); idx.push(va, vc, vb, vb, vc, vd);
    }
    if (!idx.length) return null; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aF', new THREE.Float32BufferAttribute(fl, 2)); g.setIndex(idx); return g;
  }
  /** Keep the fine surface round the wearer: made a square at a time, shown when all of it is there. */
  follow(p, now) {
    const c = v => Math.max(2, Math.min(NC - 3, Math.floor((v + EDGE) / CW))), cx = c(p.x), cz = c(p.z), O = this.mid; if (!O || !this.jobs.length && (now || Math.abs(p.x - O[2]) > 85 || Math.abs(p.z - O[3]) > 85) && (O[0] !== cx || O[1] !== cz)) { this.mid = [cx, cz, (cx + 0.5) * CW - EDGE, (cz + 0.5) * CW - EDGE]; for (let z = cz - 2; z <= cz + 2; z++) for (let x = cx - 2; x <= cx + 2; x++) this.jobs.push([x, z, Math.hypot(x - cx, z - cz)]); this.jobs.sort((a, b) => b[2] - a[2]); this.due = true; }
    for (let n = now || !O ? 25 : 1; n > 0 && this.jobs.length;) { const [x, z] = this.jobs.pop(), k = z * NC + x; if (this.fine.has(k)) continue; const g = this.sheet(x * CH, z * CH, CH, 1); this.fine.set(k, g ? this.lay(g) : null); if (g) this.fine.get(k).m.visible = false; n--; }
    if (this.due && !this.jobs.length) { this.due = false; const [x0, z0] = this.mid; this.uR.uFine.value.set((x0 - 2) * CW - EDGE, (z0 - 2) * CW - EDGE, (x0 + 3) * CW - EDGE, (z0 + 3) * CW - EDGE); for (const [k, q] of this.fine) { const x = k % NC, z = k / NC | 0, on = Math.abs(x - x0) < 3 && Math.abs(z - z0) < 3; if (on) { if (q) q.on = true; } else { if (q) { q.m.removeFromParent(); q.m.geometry.dispose(); } this.fine.delete(k); } } }
  }
  /** The two sides of a gap: water standing upright, running down over itself, green where the light comes through. */
  walls(R) {
    const nu = 150, nv = 13, pos = [], idx = []; for (const side of [-1, 1]) { const o = pos.length / 3; for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) pos.push(i / nu, j / nv, side); for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = o + j * (nu + 1) + i; idx.push(a, a + 1, a + nu + 1, a + 1, a + nu + 2, a + nu + 1); } }
    const g = this.gW = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.instanceCount = 0; for (const k of ['iA', 'iB']) { const a = new THREE.InstancedBufferAttribute(new Float32Array(12), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a); this['w' + k] = a; }
    this.wallM = R.addFx(g, R.fx({ name: 'wall', side: THREE.DoubleSide, attrs: 'in vec4 iA,iB;', vary: 'V vec3 vN; V vec4 vQ;', fns: /* glsl */`
      // a point of the wall: u metres along, v from the bed (0) over the crest (.78) and out onto the lake (1); w = how much water there is
      vec4 side(vec4 A,vec4 B,float u,float v,float s,float t){ vec2 d=A.zw-A.xy; float L=length(d); d/=L; vec2 m=vec2(d.y,-d.x)*s; float k=max(0.,B.x*B.y*smoothstep(0.,6.,u)*smoothstep(0.,6.,L-u)-(1.-B.y)*3.); vec2 p=A.xy+d*u+m*k; p+=m*(vnoise(p*.55+t*.35)-.5)*1.1; float lv=B.z, h=lv-landAt(p).r, dp=smoothstep(.05,1.4,h); float cr=(.42+.20*sin(t*2.3+u*.7)+.35*vnoise(vec2(u*.6-t*.8,s*4.)))*dp*smoothstep(0.,.35,B.y);
        float y,o; if(v<.78){ float w=v/.78; y=mix(lv-h-.35,lv+cr,pow(w,.85)); o=(.55*sin(w*3.14)*min(h,3.)*.4-.42*cr*w*w*w*w)*dp+(vnoise(vec2(u*1.1,w*2.-t*1.4))-.5)*.30*dp; } else { float w=(v-.78)/.22; y=mix(lv+cr,lv-.10,w*w*(3.-2.*w)); o=-.42*cr*dp+w*2.6; } p+=m*o; return vec4(p.x,y,p.y,h); }`,
      vert: 'float L=distance(iA.xy,iA.zw), u=position.x*L, t=iB.w; vec4 a=side(iA,iB,u,position.y,position.z,t), b=side(iA,iB,u,min(position.y+.05,1.),position.z,t), c=side(iA,iB,u+.4,position.y,position.z,t); if(position.y>.95) b=2.*a-side(iA,iB,u,position.y-.05,position.z,t); wpos=a.xyz; vec3 n=cross(c.xyz-a.xyz,b.xyz-a.xyz)*position.z; vN=normalize(n); vQ=vec4(u,position.y,a.w,t);',
      frag: /* glsl */`if(vQ.z<.04) discard; float t=vQ.w, wv=vQ.y/.78, lip=smoothstep(.98,1.12,wv); vec3 V0=vW-uCam; float dist=length(V0); vec3 rd=V0/dist, n=normalize(vN); if(dot(n,rd)>0.) n=-n; vec2 q=vec2(vQ.x,vW.y);
        vec2 f1=q*vec2(1.5,.42)+vec2(0.,t*1.9), f2=q*vec2(4.3,.9)+vec2(3.,t*3.1); float e=.09, a0=vnoise(f1)+.45*vnoise(f2), a1=vnoise(f1+vec2(e*1.5,0.))+.45*vnoise(f2+vec2(e*4.3,0.)), a2=vnoise(f1+vec2(0.,e))+.45*vnoise(f2+vec2(0.,e*2.)); vec3 tn=normalize(cross(vec3(0,1,0),n)+1e-4); n=normalize(n+tn*(a0-a1)*.9+vec3(0.,(a0-a2)*.9,0.));
        vec2 ru=suv+n.xz*.05/(1.+dist*.05); if(texture(tLin,ru).r<vZ) ru=suv; vec3 bed=texture(tScene,ru).rgb; vec4 bio=bioAt(vW.xz); float depth=max(0.,vQ.z*(1.-wv)), sh=sunShadow(vW,vec3(0,1,0))*cloudShade(vW), up=sat(wv);
        vec3 deep=mix(mix(S(18.,92.,98.),S(20.,140.,146.),bio.y),S(30.,96.,72.),bio.z), lit=mix(S(96.,214.,196.),S(150.,206.,132.),bio.z*.8); vec3 amb=uAmbSky*1.5+uKeyCol*.22*sh; vec3 c=mix(deep,lit,up*up*.75)*amb; c+=lit*uKeyCol*sh*pow(max(dot(rd,uKeyDir),0.),3.)*.55*up; c=mix(bed*lit,c,.80-.32*up); c*=.72+.5*a0; c*=mix(1.,.62+.38*up,smoothstep(.4,3.,vQ.z));
        float fr=.03+.97*pow(1.-max(dot(-rd,n),0.),5.); vec3 R0=reflect(rd,n); R0.y=abs(R0.y)+.02; R0=normalize(R0); c=mix(c,skyGrad(R0),fr*.8); c+=uKeyCol*sh*pow(max(dot(R0,uKeyDir),0.),120.)*3.;
        float cr=exp(-pow((wv-1.03)/.13,2.)), ft=smoothstep(.55,.0,vW.y-landAt(vW.xz).r), st=smoothstep(.92,1.22,a0+.10*up), fo=max(max(cr*.95,ft*.8),st*.42); float fn=vnoise(q*vec2(3.1,1.6)+vec2(0.,t*2.6))*.6+vnoise(q*vec2(8.3,3.7)+vec2(5.,t*4.2))*.4; fo=smoothstep(.62,.86,fn*.75+fo*.55)*sat(fo*1.7); c=mix(c,(uAmbSky*1.1+uKeyCol*.36*sh)*vec3(.95,1.,.98),fo*.86);
        vec4 f=fogAt(vW); c=mix(c,f.rgb,f.a); o=vec4(c,1.)*(1.-lip*lip)*smoothstep(.04,.3,vQ.z);` }), { order: -9 }); this.wallM.visible = false;
  }
  /** Push the water aside along a line, as wide as 2w, for a while. */
  part(a, b, w, life, y) { if (this.rifts.length > 2) this.rifts.shift(); this.rifts.push({ a: a.clone(), b: b.clone(), w, life, y, age: 0, k: 0 }); this.T.rifts = this.rifts; }
  stand(dt, S) {
    const L = this.rifts; for (const q of L) { const h = dt * clamp(S.clock.rate, -9, 6) * (S.fields.list.length ? S.fields.timeAt(q.mid ||= q.a.clone().lerp(q.b, 0.5).setY(q.y)) : 1); q.age += h; q.k = smooth(0, 0.55, q.age) * (1 - smooth(q.life - 0.9, q.life, q.age)); if (q.age > q.life - 0.75 && !q.shut && h > 0) { q.shut = true; S.weave.close(q); } }
    if (L.length) { this.rifts = L.filter(q => q.age >= 0 && q.age < q.life); this.T.rifts = this.rifts.length ? this.rifts : null; } const u = this.uR; u.uRn.value = this.rifts.length; this.rifts.forEach((q, i) => { u.uRa.value[i].set(q.a.x, q.a.z, q.b.x, q.b.z); u.uRk.value[i].set(q.w, q.k, 0, 0); this.wiA.array.set([q.a.x, q.a.z, q.b.x, q.b.z], i * 4); this.wiB.array.set([q.w, q.k, q.y + this.T.flood, q.age], i * 4); }); this.gW.instanceCount = this.rifts.length; this.wallM.visible = this.rifts.length > 0; if (this.rifts.length) this.wiA.needsUpdate = this.wiB.needsUpdate = true;
  }
  /** Only what the eye can reach is drawn. */
  see() { const R = this.R; for (const q of this.far) q.m.visible = R.sees(q.x, q.y, q.z, q.r); for (const q of this.fine.values()) if (q) q.m.visible = !!q.on && R.sees(q.x, q.y, q.z, q.r); }
  /** Lily pads and lotus: they ride the surface, flip in a gale and drift upward when gravity lets go. */
  pads(T) {
    const r = rng(91), P = [], L = []; for (let i = 0; i < 9000 && P.length < 1100; i++) { const a = r() * TAU, R = LAKE.r * Math.sqrt(r()) * 1.15, x = LAKE.x + Math.cos(a) * R, z = LAKE.z + Math.sin(a) * R, d = T.depth(x, z); if (T.waterLevel(x, z) > 6 || d < 0.12 || d > 2 || noise2(x * 0.09, z * 0.09) < 0.08 || T.bank(x, z) < 7) continue; const s = r.range(0.22, 0.52); if (P.some((q, k) => k > P.length - 260 && Math.hypot(q[0] - x, q[2] - z) < (q[3] + s) * 0.8)) continue; P.push([x, LAKE.y + 0.03, z, s, r() * TAU, r()]); if (r() < 0.09) L.push([x + s * 0.7, LAKE.y + 0.04, z, r.range(0.16, 0.24), r() * TAU, r()]); }
    const surf = this.R.surface({ name: 'lily', attrs: 'in float aK; in vec4 iA; in vec2 iB;', uni: 'uniform float uFlood;', vary: 'V vec3 vP; V float vK; V float vS;', side: THREE.DoubleSide, uniforms: { uFlood: { value: 0 } }, vert: /* glsl */`
        float c=cos(iB.x), s=sin(iB.x); vec3 q=position*iA.w; q=vec3(q.x*c-q.z*s,q.y,q.x*s+q.z*c); vec3 b=iA.xyz; float t=timeAt(b); vec3 w=windAt(b)-uWind*.5; vec4 ac=accelAt(b); float lift=smoothstep(7.,22.,length(w))+smoothstep(4.,9.,ac.y);
        vec2 d=normalize(w.xz+1e-3); float al=dot(q.xz,d); q.y+=(al+iA.w)*lift*.9*(1.-aK*.5); wpos=b+q; wpos.y+=uFlood+sin(t*1.3+b.x*.8+b.z*.6)*.018+clamp(ac.y*.05,0.,3.); wpos.xz+=vec2(sin(t*.31+iB.y*40.),cos(t*.27+iB.y*30.))*.05+clamp(ac.xz*.04,-1.5,1.5); wnor=normalize(vec3(normal.x*c-normal.z*s,normal.y,normal.x*s+normal.z*c)+vec3(-d.x,0,-d.y)*lift); vP=position; vK=aK; vS=iB.y;`,
      frag: /* glsl */`float r=length(vP.xz), an=atan(vP.z,vP.x); vec3 g=mix(S(42.,86.,40.),S(128.,154.,62.),vS*.7+.3*r); g*=.82+.18*smoothstep(.0,.35,abs(sin(an*6.))); g=mix(g,S(150.,96.,60.),smoothstep(.86,1.,r)*step(.55,vS)*.8);
        vec3 pet=mix(S(255.,250.,240.),S(236.,110.,160.),smoothstep(.2,1.,r)*step(.35,vS)); albedo=vK>1.5?S(255.,206.,70.):vK>.5?pet:g; if(vK<.5) N=normalize(vec3(0,1,0)+vec3(vP.x,0,vP.z)*-.18); gloss=vK<.5?.28:0.; trans=vK>.5?.7:.25;` });
    surf.main.uniforms.uFlood = this.R.u.uFlood; const mk = (pos, k, idx, A) => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aK', new THREE.Float32BufferAttribute(k, 1)); g.setIndex(idx); g.computeVertexNormals(); g.setAttribute('iA', new THREE.InstancedBufferAttribute(new Float32Array(A.flatMap(a => a.slice(0, 4))), 4)); g.setAttribute('iB', new THREE.InstancedBufferAttribute(new Float32Array(A.flatMap(a => a.slice(4))), 2)); g.instanceCount = A.length; return this.R.add(g, surf, { shadow: false }); };
    const pos = [0, 0, 0], k = [0], idx = [], n = 13; for (let i = 0; i <= n; i++) { const a = 0.16 + i / n * (TAU - 0.32); pos.push(Math.cos(a), 0.02, Math.sin(a)); k.push(0); if (i) idx.push(0, i + 1, i); }
    const q = [], qk = [], qi = []; for (const [m, rad, h, w, o] of [[8, 1, 0.55, 0.3, 0], [7, 0.72, 0.85, 0.24, 0.4], [5, 0.42, 1.0, 0.18, 0.2]]) for (let i = 0; i < m; i++) { const a = i / m * TAU + o, c = Math.cos(a), s = Math.sin(a), b = q.length / 3; q.push(c * 0.12, 0.05, s * 0.12, c * rad * 0.65 - s * w, h * 0.45, s * rad * 0.65 + c * w, c * rad, h, s * rad, c * rad * 0.65 + s * w, h * 0.45, s * rad * 0.65 - c * w); qk.push(1, 1, 1, 1); qi.push(b, b + 1, b + 2, b, b + 2, b + 3); } { const b = q.length / 3; q.push(0.14, 0.42, 0, -0.07, 0.42, 0.12, -0.07, 0.42, -0.12); qk.push(2, 2, 2); qi.push(b, b + 1, b + 2); }
    this.lily = [mk(pos, k, idx, P), mk(q, qk, qi, L)];
  }
  /** Every place water drops from one level to the next. The sheets bend with wind and hang in stopped time. */
  falls(T) {
    const F = this.list = [], C = CASCADE, at = s => V3(C.x + C.ux * s, 0, C.z + C.uz * s), add = (p, y0, y1, dx, dz, reach, w) => F.push({ p: V3(p.x, y0, p.z), y1, dx, dz, reach, w, foot: V3(p.x + dx * reach, y1, p.z + dz * reach) });
    add(at(-0.7), C.y[0], C.y[1], C.ux, C.uz, 3.4, 6.4); add(at(15.3), C.y[1], C.y[2], C.ux, C.uz, 4.2, 9.5);
    const P = SPRINGS.pools; for (const a of P) { let n = 0; for (const b of [...P].sort((u, v) => v[3] - u[3])) { const dx = b[0] - a[0], dz = b[1] - a[1], d = Math.hypot(dx, dz), up = a[3] - b[3]; if (up < 0.4 || d > a[2] + b[2] + 4 || n > 1) continue; n++; const ux = dx / d, uz = dz / d, o = a[2] * 0.96; add({ x: SPRINGS.x + a[0] + ux * o, z: SPRINGS.z + a[1] + uz * o }, SPRINGS.y + a[3] + 0.02, SPRINGS.y + b[3], ux, uz, Math.min(3, Math.max(1.6, d - a[2] - b[2] + 2.4)), 2.8); } }
    const U = 12, V = 18, pos = [], idx = []; for (let j = 0; j <= V; j++) for (let i = 0; i <= U; i++) pos.push(i / U - 0.5, j / V, 0); for (let j = 0; j < V; j++) for (let i = 0; i < U; i++) { const a = j * (U + 1) + i; idx.push(a, a + U + 1, a + 1, a + 1, a + U + 1, a + U + 2); }
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.instanceCount = F.length; g.setAttribute('iA', new THREE.InstancedBufferAttribute(new Float32Array(F.flatMap(f => [f.p.x, f.p.y, f.p.z, f.w])), 4)); g.setAttribute('iB', new THREE.InstancedBufferAttribute(new Float32Array(F.flatMap(f => [f.dx, f.dz, f.reach, f.p.y - f.y1])), 4));
    const mat = this.R.fx({ name: 'falls', attrs: 'in vec4 iA,iB;', vary: 'V vec2 vU; V vec2 vD; V vec3 vN;', vert: /* glsl */`
        float u=position.x, q=position.y, D=iB.w, fall=max(q-.10,0.)/.90; vec3 f=vec3(iB.x,0,iB.y), sd=vec3(-iB.y,0,iB.x); vec3 top=iA.xyz; float tl=timeAt(top-vec3(0,D*.5,0));
        float st=vnoise(vec2(u*iA.w*1.3,3.)), ou=iB.z*(q<.1?q*2.:.2+.8*sqrt(fall)); wpos=top+f*(ou+(st-.5)*.9*fall)+sd*u*iA.w*(1.-.12*fall+.14*fall*fall); wpos.y=top.y+.05-D*fall-(q<.1?0.:.0)+u*u*.3*step(q,.1);
        vec3 w=windAt(wpos)-uWind*.6; vec4 ac=accelAt(wpos); float k=min(1.,D*.12)*fall; wpos+=vec3(w.x,0.,w.z)*.16*k*(1.-.3*fall); wpos+=clamp(ac.xyz*.12,-vec3(6),vec3(9))*k; wpos+=f*sin(tl*5.+u*9.+q*14.)*.10*fall;
        vU=vec2(u,fall); vD=vec2(D,iA.w); vN=normalize(f+vec3(0,.35,0)+sd*(st-.5));`,
      frag: /* glsl */`
        float t=timeAt(vW), D=vD.x, y=vU.y*D; float v=y*.16-t*1.25*(.7+.3*min(1.,D*.1)); float a=vnoise(vec2(vU.x*vD.y*2.6,v*2.4)), b=vnoise(vec2(vU.x*vD.y*6.3+4.,v*5.1+1.)), c0=vnoise(vec2(vU.x*vD.y*1.1,v*1.1+7.)); float s=a*.45+b*.3+c0*.35;
        float edge=smoothstep(.5,.36,abs(vU.x)+.16*(b-.5)); float al=smoothstep(.22,.62,s+.22*vU.y)*edge*(1.-.25*vU.y); al=max(al,edge*.55*smoothstep(.12,.0,vU.y));
        float sh=sunShadow(vW,vN)*cloudShade(vW), tr=pow(max(dot(normalize(vW-uCam),uKeyDir),0.),4.);
        vec3 c=mix(vec3(.42,.72,.76),vec3(1.,1.,.98),smoothstep(.35,.8,s))*(uAmbSky*1.15+uKeyCol*sh*(.30+.18*max(dot(vN,uKeyDir),0.)+.5*tr)); vec4 f=fogAt(vW); c=mix(c,f.rgb,f.a); al*=sat((sz-vZ)*4.)*.96; o=vec4(c,1.)*al;` });
    this.R.addFx(g, mat, { order: -8 });
  }
  /** Spray at the foot of the falls and steam off the hot pools. */
  mist(dt, sim) {
    const f = sim.focus, fx = sim.fx, v = V3(), p = V3(); if (sim.clock.rate <= 0) return; for (const F of this.list) { const D = F.p.y - F.y1, d = F.foot.distanceTo(f), far = D > 6 ? 190 : 60; if (d > far) continue; if (D > 6 && sim.fields.list.length) { let q = 0; for (let k = 0.1; k < 1 && !q; k += 0.2) { p.set(lerp(F.p.x, F.foot.x, k), lerp(F.p.y, F.y1, k), lerp(F.p.z, F.foot.z, k)); q = sim.fields.timeAt(p) < 0.2 ? 'stillfall' : sim.fields.accelAt(p, v) < 0.5 || v.y > 5 ? 'upstream' : 0; } if (q) { sim.note(q); continue; } } const big = D > 6, n = big ? 4 + 12 * smooth(24, 90, d) : 3; if (rand() < dt * n) { const u = (rand() - 0.5) * F.w; p.set(F.foot.x - F.dz * u, F.y1 + 0.3, F.foot.z + F.dx * u); if (big) fx.emit(PT.SMOKE, p, v.set((rand() - 0.5) * 2 + F.dx * 1.4, 1.4 + rand() * 2.2, (rand() - 0.5) * 2 + F.dz * 1.4), 2.6 + rand() * 2.4, 1.1 + rand() * 1.4, 2.7); } if (d < 70 && rand() < dt * n * 2) { const u = (rand() - 0.5) * F.w; p.set(F.foot.x - F.dz * u, F.y1 + 0.15, F.foot.z + F.dx * u); fx.emit(PT.SPLASH, p, v.set((rand() - 0.5) * 3 + F.dx, 1.5 + rand() * (big ? 4 : 1.4), (rand() - 0.5) * 3 + F.dz), 0.9, 0.05 + rand() * 0.05); if (d < 26) this.splash(p, 0.5, -0.5); } }
    const d = Math.hypot(f.x - SPRINGS.x, f.z - SPRINGS.z); if (d < 170) for (let i = 0; i < 2; i++) if (rand() < dt * (d < 80 ? 11 : 6)) { const P = SPRINGS.pools[rand() * SPRINGS.pools.length | 0], a = rand() * TAU, r = P[2] * Math.sqrt(rand()) * 0.85; fx.emit(PT.SMOKE, p.set(SPRINGS.x + P[0] + Math.cos(a) * r, SPRINGS.y + P[3] + 0.2, SPRINGS.z + P[1] + Math.sin(a) * r), v.set(0, 0.7 + rand() * 0.7, 0), 5 + rand() * 4, 0.9 + rand() * 1.3, 2.3); } for (const m of this.lily) m.visible(Math.hypot(f.x - LAKE.x, f.z - LAKE.z) < 330);
  }
  setQuality() { this.mat.defines.STEPS = this.R.q.water; this.mat.defines.SSR = this.R.q.ssr; this.mat.needsUpdate = true; }
  /** Disturb the surface at a world position. */
  splash(p, r, amp) { if (this.splats.length < 16) this.splats.push([p.x, p.z, r, amp]); }
  tick(focus, rain, rate) {
    const g = AREA / RS, nx = Math.round(focus.x / g) * g, nz = Math.round(focus.z / g) * g, u = this.sim.uniforms, a = this.rt[this.cur], b = this.rt[1 - this.cur];
    u.tI.value = a.texture; u.uShift.value.set((nx - this.o.x) / AREA, (nz - this.o.y) / AREA); this.o.set(nx, nz); let n = 0; for (const s of this.splats) { const x = (s[0] - nx) / AREA + 0.5, z = (s[1] - nz) / AREA + 0.5; if (x > 0 && x < 1 && z > 0 && z < 1) u.uSp.value[n++].set(x, z, s[2], s[3]); } u.uSn.value = n; this.splats.length = 0; u.uRain.value = rain * (rate ? 1 : 0); u.uSeed.value = Math.random() * 91;
    this.R.fs(this.sim, b); this.cur = 1 - this.cur; this.uR.tRip.value = b.texture; this.uR.uRip.value.set(nx, nz, AREA, 0);
  }
}
