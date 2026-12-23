// River, lake and tarn: a flowing surface with a wave-equation ripple sim and ray-traced reflections.
import * as THREE from 'three';
import { N, CELL, HALF } from './terrain.js';

const RS = 256, AREA = 56;
export class Water {
  constructor(R, terrain) {
    this.R = R; const T = terrain, pos = [], fl = [], idx = [], map = new Int32Array(N * N).fill(-1), W = T.water;
    const v = i => { if (map[i] < 0) { map[i] = pos.length / 3; pos.push(-HALF + (i % N) * CELL, W[i], -HALF + (i / N | 0) * CELL); fl.push(T.flow[i * 2], T.flow[i * 2 + 1]); } return map[i]; };
    for (let z = 0; z < N - 1; z++) for (let x = 0; x < N - 1; x++) { const i = z * N + x, q = [i, i + 1, i + N, i + N + 1]; if (q.some(k => W[k] < -50) || q.every(k => T.h[k] > W[k] + 0.75)) continue; const [a, b, c, d] = q.map(v); idx.push(a, c, b, b, c, d); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aF', new THREE.Float32BufferAttribute(fl, 2)); g.setIndex(idx);
    // ripples
    this.rt = [0, 1].map(() => { const t = R.target(RS, RS, { type: THREE.HalfFloatType, format: THREE.RGFormat }); return t; }); this.cur = 0; this.o = new THREE.Vector2(); this.splats = [];
    this.uR = { tRip: { value: this.rt[0].texture }, uRip: { value: new THREE.Vector4(0, 0, AREA, 0) } };
    this.sim = R.pass('ripples', /* glsl */`precision highp float; uniform sampler2D tI; uniform vec2 uShift; uniform vec4 uSp[16]; uniform int uSn; uniform float uRain,uSeed; in vec2 uv0; out vec4 o;
      float h(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
      void main(){ vec2 px=vec2(1./${RS}.), u=uv0+uShift; vec2 c=texture(tI,u).rg; float s=texture(tI,u+vec2(px.x,0)).r+texture(tI,u-vec2(px.x,0)).r+texture(tI,u+vec2(0,px.y)).r+texture(tI,u-vec2(0,px.y)).r;
        float n=c.r*2.-c.g+(s-4.*c.r)*.24; n*=.985; for(int i=0;i<uSn;i++){ float d=length((uv0-uSp[i].xy)*${AREA}.); n+=uSp[i].w*exp(-d*d/(uSp[i].z*uSp[i].z)); }
        n+=step(1.-uRain*.0016,h(floor(uv0*${RS}./2.)+uSeed))*-.35; vec2 e=smoothstep(.5,.44,abs(uv0-.5)); n*=e.x*e.y; if(any(greaterThan(abs(u-.5),vec2(.5)))) n=0.; o=vec4(clamp(n,-2.,2.),c.r*e.x*e.y,0,1); }`,
      { tI: { value: null }, uShift: { value: new THREE.Vector2() }, uSp: { value: Array.from({ length: 16 }, () => new THREE.Vector4()) }, uSn: { value: 0 }, uRain: { value: 0 }, uSeed: { value: 0 } });
    const mat = this.mat = R.fx({
      name: 'water', attrs: 'in vec2 aF;', vary: 'V vec2 vF;', blend: 'premul', uniforms: this.uR, uni: 'uniform sampler2D tRip; uniform vec4 uRip; uniform mat4 uSunM; uniform float uFlood;', defines: { STEPS: R.q.water, SSR: R.q.ssr },
      fns: 'float rip(vec2 xz){ vec2 u=(xz-uRip.xy)/uRip.z+.5; return texture(tRip,u).r; }',
      vert: /* glsl */`wpos.y+=uFlood; vF=aF; vec3 p=wpos; vec4 ac=accelAt(p); vec3 w=windAt(p)-uWind; float e=length(w.xz);
        wpos.y+=clamp(ac.y*.05,-1.6,2.6)+clamp(w.y*.10,-1.2,4.)-min(e*.012,.35); wpos.xz+=clamp(ac.xz*.03,-1.,1.); float t=timeAt(p); wpos.y+=(sin(p.x*.7+t*1.6)*sin(p.z*.6-t*1.3)*.035+rip(p.xz)*.10)*(1.+min(length(uWind)*.12+e*.12,3.));`,
      frag: /* glsl */`
        vec4 bio=texture(tBiome,wuv(vW.xz)); vec3 V0=vW-uCam; float dist=length(V0); vec3 rd=V0/dist; float t=timeAt(vW); vec4 land=landAt(vW.xz);
        float ice=smoothstep(.72,.9,bio.w)*smoothstep(1.1,.3,length(vF)); vec3 wd=windAt(vW); float rough=.05+min(length(wd)*.010,.35)+min(length(vF)*.045,.16);
        // two flow phases cross-fade so the current never stretches
        vec3 n=vec3(0,1,0); vec2 g=vec2(0); float ph=fract(t*.33); for(int k=0;k<2;k++){ float f=fract(ph+float(k)*.5), w=1.-abs(f*2.-1.); vec2 q=vW.xz-vF*(f-.5)*3.; float e=.12; vec2 a=q*.8+float(k)*7.+uWindOff*.02, b=q*2.3-t*.22;
          g+=w*vec2(vnoise(a+vec2(e,0))-vnoise(a-vec2(e,0))+.5*(vnoise(b+vec2(e,0))-vnoise(b-vec2(e,0))),vnoise(a+vec2(0,e))-vnoise(a-vec2(0,e))+.5*(vnoise(b+vec2(0,e))-vnoise(b-vec2(0,e)))); }
        float r1=.22; vec2 rg=vec2(rip(vW.xz-vec2(r1,0))-rip(vW.xz+vec2(r1,0)),rip(vW.xz-vec2(0,r1))-rip(vW.xz+vec2(0,r1)));
        n=normalize(vec3(-g.x*rough*9.+rg.x*.55,1.,-g.y*rough*9.+rg.y*.55)); n=normalize(mix(n,vec3((vnoise(vW.xz*2.)-.5)*.05,1,0),ice)); if(dist>60.) n=normalize(mix(n,vec3(0,1,0),smoothstep(60.,260.,dist)*.6));
        // refraction
        vec2 ru=suv+n.xz*.035*(1.-ice)/(1.+dist*.04); if(texture(tLin,ru).r<vZ) ru=suv; vec3 bed=texture(tScene,ru).rgb; float bz=texture(tLin,ru).r, thick=max(0.,(bz-vZ)*dist/vZ);
        vec3 deep=mix(mix(S(24.,62.,66.),S(18.,84.,92.),bio.y),S(40.,34.,52.),bio.z*.6)*(dot(uAmbSky,vec3(.33))*1.6+.25*uKeyCol.g*max(uKeyDir.y,0.)); vec3 c=mix(bed*mix(vec3(1.),vec3(.62,.86,.84),sat(thick)),deep,1.-exp(-thick*.42));
        // reflection: trace the depth buffer, then the height field, then the sky
        vec3 R0=reflect(rd,n); R0.y=abs(R0.y)+.015; R0=normalize(R0); vec3 rc=skyGrad(R0); { vec2 q=vW.xz+R0.xz*min((uCloud.y+30.-vW.y)/R0.y,1600.); float cl=smoothstep(.18,.6,texture(tCloudMap,q/uCloud.x+.5).r); rc=mix(rc,mix(uSkyMid*.7+uKeyCol*.10,uSkyHor,.3),cl*.6*smoothstep(.02,.2,R0.y)); }
        #if SSR
        { float s=.25+ign(gl_FragCoord.xy+uTime*60.)*.5, hit=0.; vec3 hc=vec3(0); for(int i=0;i<STEPS;i++){ vec3 p=vW+R0*s; vec4 cp=uVP*vec4(p,1.); vec2 u=cp.xy/cp.w*.5+.5; if(cp.w<.1||any(greaterThan(abs(u-.5),vec2(.499)))) break; float dz=cp.w-texture(tLin,u).r; if(dz>0.&&dz<.4+s*.22){ hc=texture(tScene,u).rgb; vec2 ed=smoothstep(.5,.40,abs(u-.5)); hit=ed.x*ed.y; break; } s*=1.24; s+=.12; }
          if(hit<.99){ float q=3.; for(int i=0;i<12;i++){ vec3 p=vW+R0*q; if(landAt(p.xz).r+7.*texture(tBiome,wuv(p.xz)).x>p.y){ vec4 f=fogAt(p); vec4 b=texture(tBiome,wuv(p.xz)); vec3 lc=(S(120.,96.,44.)*b.x+S(196.,122.,72.)*b.y+S(110.,80.,60.)*b.z+S(190.,206.,226.)*b.w)*(uAmbSky*.6+uKeyCol*.18); rc=mix(mix(lc,f.rgb,f.a),rc,.15); break; } q*=1.42; } }
          rc=mix(rc,hc,hit); }
        #endif
        float fr=.03+.97*pow(1.-max(dot(-rd,n),0.),5.); fr=mix(fr,.10+.4*fr,ice); float sh=sunShadow(vW,vec3(0,1,0),ign(gl_FragCoord.xy)*6.28,4)*cloudShade(vW);
        vec3 icec=mix(S(150.,190.,214.),S(214.,234.,244.),vnoise(vW.xz*.5))*(uAmbSky*.9+uKeyCol*.3*sh); float crack=smoothstep(.02,.0,abs(vnoise(vW.xz*.42)-.5))+smoothstep(.015,.0,abs(vnoise(vW.xz*1.1+9.)-.5))*.5; icec=mix(icec,vec3(.9,1.,1.)*(uAmbSky+uKeyCol*.3*sh),crack*.6); c=mix(c,icec,ice*.86);
        c=mix(c,rc,fr*mix(1.,.6,ice)); float sp=pow(max(dot(R0,uKeyDir),0.),320.)*9.+pow(max(dot(R0,uKeyDir),0.),40.)*.35; c+=uKeyCol*sp*sh*(1.-ice*.6);
        // foam at the banks, in rapids and wherever power touches the water
        float fo=smoothstep(.34,.0,thick)*.75+smoothstep(1.7,4.2,length(vF))*.8+smoothstep(4.,16.,length(wd-uWind))*.8+smoothstep(.18,.6,abs(rip(vW.xz)))*.6; float fn=vnoise(vW.xz*3.1-vF*t*.9)*.6+vnoise(vW.xz*7.7-vF*t*1.2)*.4; fo=smoothstep(.55,.72,fn*.7+fo*.5)*sat(fo*1.6)*(1.-ice); c=mix(c,(uAmbSky*1.1+uKeyCol*.34*sh)*vec3(.95,1.,.98),fo*.8);
        vec4 f=fogAt(vW); c=mix(c,f.rgb,f.a); o=vec4(c,1.)*smoothstep(0.,.10,thick+ice);`,
    });
    // refraction blends itself, so draw it where the bank meets the surface without a hard edge
    this.mesh = R.addFx(g, mat, { order: -10 });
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
