// GPU particles. Positions and velocities live in float textures and are integrated in a shader that reads
// the same force fields as everything else and collides with the terrain and water.
import * as THREE from 'three';
import { COMMON } from './glsl.js';
import { rand, V3, TAU } from '../core/util.js';
import { TILE } from './textures.js';

export const PT = { LEAF: 0, EMBER: 1, SMOKE: 2, SPARK: 3, DUST: 4, SPLASH: 5, SNOW: 6, GALE: 7, CHRONO: 8, VOID: 9, GRAV: 10, FIREFLY: 11, CHIP: 12, FLAME: 13, MOTE: 14, PETAL: 15 };
const MAXE = 2048;

export class Particles {
  constructor(R, atlas) {
    this.R = R; this.atlas = atlas; this.head = 0; this.n = 0; this.alloc();
    const e = this.eg = new THREE.BufferGeometry(), at = (n, s) => { const a = new THREE.BufferAttribute(new Float32Array(MAXE * s), s).setUsage(THREE.DynamicDrawUsage); e.setAttribute(n, a); return a.array; }; this.aI = at('aI', 1); this.aP = at('aP', 4); this.aV = at('aV', 4); this.aM = at('aM', 4); e.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAXE * 3), 3)); e.setDrawRange(0, 0);
    this.uS = { value: this.S };
    this.emitMat = new THREE.ShaderMaterial({ name: 'emit', glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, blending: THREE.NoBlending, uniforms: { uS: this.uS }, vertexShader: 'in float aI; in vec4 aP,aV,aM; uniform float uS; out vec4 a,b,c; void main(){ a=aP;b=aV;c=aM; vec2 q=vec2(mod(aI,uS),floor(aI/uS))+.5; gl_Position=vec4(q/uS*2.-1.,0,1); gl_PointSize=1.; }', fragmentShader: 'precision highp float; in vec4 a,b,c; layout(location=0) out vec4 x; layout(location=1) out vec4 y; layout(location=2) out vec4 z; void main(){x=a;y=b;z=c;}' });
    this.es = new THREE.Scene(); const pts = new THREE.Points(e, this.emitMat); pts.frustumCulled = false; pts.renderOrder = 1; this.es.add(pts); this.cam = new THREE.Camera();
    // gravity, wind coupling, drag, bounce
    const K = [[1.5, 1.7, 1.7, 0], [-1.6, 2.4, 1.6, 0], [-0.9, 1.4, 1.2, 0], [9.8, 0.15, 0.3, 0.45], [0.25, 1.8, 1.8, 0], [9.8, 0.35, 0.3, 0], [1.1, 2.2, 1.9, 0], [0, 5, 4.2, 0], [0, 0.5, 1.4, 0], [0, 0.35, 1.2, 0], [0, 0.6, 0.9, 0], [0, 0.5, 1.6, 0], [9.8, 0.1, 0.2, 0.35], [-1.5, 1.3, 1.6, 0], [0.02, 1.4, 1.5, 0], [0.9, 2.1, 1.9, 0]];
    this.simMat = R.pass('particle-sim', `${COMMON}
      uniform sampler2D t0,t1,t2; uniform float uDt,uFlood; layout(location=0) out vec4 o0; layout(location=1) out vec4 o1; layout(location=2) out vec4 o2;
      const vec4 K[16]=vec4[16](${K.map(k => `vec4(${k.map(x => x.toFixed(3)).join(',')})`).join(',')});
      void main(){ ivec2 i=ivec2(gl_FragCoord.xy); vec4 a=texelFetch(t0,i,0); vec4 m=texelFetch(t2,i,0); o2=m; if(a.w<=0.){o0=vec4(0,-999,0,0);o1=vec4(0);return;} vec4 b=texelFetch(t1,i,0); vec3 p=a.xyz,v=b.xyz; int ty=int(b.w+.5); vec4 k=K[ty];
        float dt=uDt*timeRateAt(p), ad=abs(dt); vec4 ac=accelAt(p); vec3 w=windAt(p); float sd=m.w; if(ty<2||ty==11||ty==15){ float wl=length(w); if(wl>20.) w*=(20.+(wl-20.)*(.10+.12*sd))/wl; } // light things are carried, not shot: a leaf tumbles and never keeps up with a gale
        if(ty==0||ty==15||ty==6) w+=vec3(sin(uTime*2.+sd*60.),sin(uTime*1.3+sd*30.)*.6,cos(uTime*1.7+sd*50.))*1.0;
        if(ty==11) w+=vec3(sin(uTime*.9+sd*70.),sin(uTime*1.4+sd*31.)*.5,cos(uTime*.8+sd*43.))*.9+step(1.5,m.z)*vec3(sin(uTime*6.+sd*90.),sin(uTime*5.+sd*57.),cos(uTime*7.+sd*71.))*1.5; if(ty==14) w+=vec3(sin(uTime*.5+sd*70.),cos(uTime*.6+sd*31.),cos(uTime*.4+sd*43.))*.25;
        if(ty==2||ty==13) w+=(vec3(vnoise3(p*1.1+uTime),0.,vnoise3(p*1.1+9.-uTime))-vec3(.5,0,.5))*2.6;
        vec4 l=landAt(p.xz); float wy=l.g>-50.?l.g+uFlood-ebbAt(p.xz):-99.; bool rest=false;
        if((ty==0||ty==15)&&p.y<l.r+.05&&p.y>l.r-.6){ rest=length(w.xz)<4.5&&w.y<2.&&ac.w>.5; if(rest){ v=vec3(0); p.y=l.r+.03; } }
        if((ty==0||ty==15)&&p.y<wy+.05){ p.y=wy+.03; if(length(w)<6.&&ac.w>.5){ rest=true; p.xz+=(vec2(texture(tNormal,wuv(p.xz)).a-.5)*4.)*vec2(1,0)*dt*.6+uWind.xz*.05*dt; } }
        if(!rest){ v+=(vec3(0,-k.x*ac.w,0)+ac.xyz)*dt; v+=(w-v)*(1.-exp(-ad*k.y*k.z*.5)); v*=exp(-ad*k.z*.12*(ac.w<.5?2.5:1.)); p+=v*dt; float h=landAt(p.xz).r; if(p.y<h){ if(k.w>0.){ p.y=h+.02; v=reflect(v,normalize(texture(tNormal,wuv(p.xz)).xyz*2.-1.))*k.w; } else if(ty==5||ty==6){ a.w=0.; } else p.y=h+.03; }
          if(p.y<wy&&(ty==3||ty==5||ty==1||ty==12||ty==13)) a.w=0.; }
        float lf=a.w-dt*(rest?.45:1.); if(lf>m.x) lf=0.; o0=vec4(p,lf); o1=vec4(v,b.w); }`, { t0: { value: null }, t1: { value: null }, t2: { value: null }, uDt: { value: 0 } });
    this.buildDraw();
  }
  alloc() {
    this.S = this.R.q.particles; this.life = new Float32Array(this.S); this.uS && (this.uS.value = this.S); this.rt?.forEach(t => t.dispose());
    this.rt = [0, 1].map(() => { const t = new THREE.WebGLRenderTarget(this.S, this.S, { count: 3, type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, generateMipmaps: false }); t.textures[0].type = THREE.FloatType; return t; }); this.cur = 0; this.head = 0;
    for (const t of this.rt) { this.R.gl.setRenderTarget(t); this.R.gl.setClearColor(0, 0); this.R.gl.clear(true, false, false); }
  }
  buildDraw() {
    const g = this.dg = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = 0;
    this.dU = { t0: { value: null }, t1: { value: null }, t2: { value: null }, uS: this.uS, uFrom: { value: 0 }, tLeaf: { value: this.atlas } };
    const mat = this.R.fx({
      name: 'particles', quick: '(ty==2||ty==4||ty==14)?0.:max(o.a,max(o.r,max(o.g,o.b))*.7)*1.6-.05', uniforms: this.dU, uni: 'uniform sampler2D t0,t1,t2,tLeaf; uniform float uS,uFrom;', vary: 'V vec2 vQ; V vec4 vC; flat V float vT; V float vA; V float vSd;', vert: /* glsl */`
        int id=(gl_InstanceID+int(uFrom))%int(uS*uS); ivec2 i=ivec2(id%int(uS),id/int(uS)); vec4 a=texelFetch(t0,i,0); vQ=position.xy; vC=vec4(0); vT=0.; vA=0.; vSd=0.; if(a.w<=0.){ gl_Position=vec4(9.,9.,9.,1.); vW=vec3(0); vZ=0.; return; }
        vec4 b=texelFetch(t1,i,0), m=texelFetch(t2,i,0); int ty=int(b.w+.5); vT=float(ty); float n=sat(1.-a.w/m.x), s=m.y, hu=m.z; vA=n; vSd=m.w; vec3 v=b.xyz; float inn=min(1.,(m.x-a.w)*(ty==2||ty==4?6.:ty==0||ty==15||ty==12?30.:10.)+.1), out1=smoothstep(1.,.75,n);
        vec3 X=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]), Y=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]); float sp=length(v), st=0.; vec4 c=vec4(1);
        if(ty==0||ty==15){ float an=uTime*(1.+m.w*3.)*min(1.,sp)+m.w*40.; vec3 ax=normalize(vec3(sin(m.w*91.),cos(m.w*47.)*.8,sin(m.w*23.)+.1)); if(sp<.05){ X=vec3(cos(m.w*40.),0.,sin(m.w*40.)); Y=vec3(-X.z,.12,X.x); } else { X=normalize(cross(ax,vec3(sin(an),cos(an),.3))); Y=cross(ax,X); } vec3 lc=hu<.25?mix(S(96.,140.,46.),S(214.,196.,66.),hu*4.):hu<.6?mix(S(240.,196.,60.),S(236.,130.,40.),(hu-.25)*2.86):mix(S(226.,96.,34.),S(176.,48.,30.),(hu-.6)*2.5); if(ty==15) lc=mix(S(255.,70.,150.),S(255.,170.,210.),hu); c=vec4(lc,inn*out1); }
        else if(ty==1){ c=vec4(mix(S(255.,190.,80.),S(255.,60.,10.),n)*(9.*(1.-n)+1.)*(.6+.4*sin(uTime*20.+m.w*80.)),0.); s*=out1; st=.03; }
        else if(ty==2){ s*=.5+n*2.6; c=vec4(mix(vec3(.10,.09,.09),vec3(.34,.33,.36),hu),.34*inn*(1.-n)); }
        else if(ty==3){ c=vec4(mix(vec3(2.,1.8,1.4),vec3(3.,.7,.1),n)*5.*(1.-n),0.); st=.045; }
        else if(ty==4){ float dn=step(1.,hu); hu-=dn; s*=mix(.6+n*2.,.55+1.5*sqrt(n),dn); c=vec4(mix(mix(mix(S(170.,140.,110.),S(186.,172.,150.),dn),S(226.,150.,100.),hu),S(230.,238.,250.),step(.9,hu)),mix(.30,.85*smoothstep(1.,.35,n),dn)*inn*(1.-n)); } // a hue above one: the thick dust of something huge
        else if(ty==5){ c=vec4(.8,.95,1.,.75*(1.-n)); st=.03; }
        else if(ty==6){ c=vec4(.95,.98,1.,.9*out1); }
        else if(ty==7){ c=vec4(vec3(.55,1.,.82)*(.5+hu*.7),.10)*inn*out1*.55; st=.075; }
        else if(ty==8){ c=vec4(mix(vec3(1.,.74,.26),vec3(1.,.95,.7),hu)*3.2*(1.-n)*inn*(.7+.3*sin(uTime*7.+m.w*60.)),0.); }
        else if(ty==9){ c=vec4(mix(vec3(.42,.22,1.),vec3(1.,.42,.9),hu)*3.*(1.-n)*inn,0.); st=.02; }
        else if(ty==10){ c=vec4(mix(vec3(.25,.55,1.),vec3(.85,.5,1.),hu)*2.6*inn*out1,0.); st=.035; }
        else if(ty==11&&hu>1.5){ c=vec4(S(200.,130.,30.)*(uKeyCol*.22+uAmbSky*.5),.95*inn*out1); } // a bee
        else if(ty==11){ c=vec4(vec3(.75,1.,.30)*7.*pow(.5+.5*sin(uTime*2.2+m.w*70.),3.)*inn*out1*max(uNight,.25),0.); }
        else if(ty==12){ c=vec4(mix(S(110.,100.,100.),S(214.,140.,90.),hu),out1); }
        else if(ty==13){ s*=(.75+.5*sat(n*3.)-n*.45)*inn*smoothstep(1.2,4.5,distance(a.xyz,uCam)); a.y+=s*1.2; c=vec4(1.,1.,1.,1.-n); }
        else if(ty==14){ c=vec4(uKeyCol*vec3(1.,.92,.7)*.75*inn*out1,0.); }
        if(ty==12){ s*=.75+.5*fract(m.w*17.); float an=n*m.x*(4.+m.w*7.)+m.w*40.; vec3 ax=normalize(vec3(sin(m.w*91.),cos(m.w*47.)*.8,sin(m.w*23.)+.1)); X=normalize(cross(ax,vec3(.31,.2,.9))); Y=cross(ax,X); vec3 X0=X*cos(an)+Y*sin(an), Z0=ax; Y=normalize(Y*cos(an)-X*sin(an)+Z0*.35); X=X0; c.rgb*=.55+.75*sat(dot(normalize(cross(X,Y)),uKeyDir)*sign(dot(cross(X,Y),uCam-a.xyz))*.5+.5); }
        if(ty==2||ty==4) c.a*=smoothstep(s*.4,s*2.4,distance(a.xyz,uCam)); /* a cloud one stands in is thin air, not a wall */ bool lit=ty==0||ty==2||ty==4||ty==6||ty==12||ty==15||ty==5; if(lit){ vec3 q; int cc=cascadeOf(a.xyz,q,.485,1); float sh=cc>=0?shTap(cc,vec3(q.xy,q.z-.002)):1.; vec3 am=uAmbSky*.9; float ky=.42*sh; if(ty==4){ am=mix(am,vec3(dot(am,vec3(.3,.5,.2))),.7); ky=.16+.28*sh; } c.rgb*=am+uKeyCol*ky+uFlash*.6; if(ty==2&&hu>2.) c.rgb=mix(vec3(dot(c.rgb,vec3(.3,.45,.25))),c.rgb,.25)*vec3(.98,1.06,1.12)*1.15; } if(ty==14) { vec3 q; int cc=cascadeOf(a.xyz,q,.485,1); c.rgb*=cc>=0?shTap(cc,vec3(q.xy,q.z-.002)):1.; }
        if(ty==13){ vec3 up=normalize(vec3(0,1.6,0)+v*.35); X=normalize(cross(up,a.xyz-uCam))*(m.w>.5?1.15:-1.15); Y=up*1.6; }
        if(st>0.&&sp>.4){ vec3 d=v/sp; Y=d*(1.+sp*st/max(s,.001)); X=normalize(cross(d,a.xyz-uCam)); }
        vec4 f=fogAt(a.xyz); c.rgb=mix(c.rgb,f.rgb*c.a,f.a*step(.01,c.a)); c*=mix(1.,1.-f.a,1.-step(.01,c.a)); vC=c; wpos=a.xyz+X*position.x*s+Y*position.y*s;`,
      frag: /* glsl */`
        int ty=int(vT+.5); float r=length(vQ); vec4 c=vC; float soft=sat((sz-vZ)*(ty==2||ty==4?.9:5.)); float near=smoothstep(.25,.9,vZ);
        if(ty==0||ty==15){ vec2 u=(vec2(${TILE.LEAF % 4}.,${TILE.LEAF >> 2}.)+.5+vQ*.46)/4.; vec4 t=texture(tLeaf,u); if(t.a<.4) discard; o=vec4(c.rgb*(.5+t.r*.7),1.)*c.a*near; }
        else if(ty==2||ty==4){ float n1=vnoise(vQ*2.2+vSd*50.+vA*2.), n2=vnoise(vQ*5.+vSd*31.-vA*3.); float n3=vnoise(vQ*11.+vSd*17.-vA*4.); float m=smoothstep(1.,.15,r+(n1-.5)*.9+(n2-.5)*.45+(n3-.5)*.24); o=vec4(c.rgb*(.66+.50*sat(vQ.y*.6+.5+(n1-.5)*1.1+(n2-.5)*.5)+.10*(n3-.5)),1.)*c.a*m*soft*smoothstep(.4,3.,vZ); }
        else if(ty==12){ float an=atan(vQ.y,vQ.x); if(r>.62+.28*sin(floor(an*1.2+vSd*6.)*2.7+vSd*50.)) discard; float fc=step(0.,vQ.x*sin(vSd*30.)+vQ.y*cos(vSd*30.)+.1); o=vec4(c.rgb*(.72+.5*fc),1.)*c.a*smoothstep(.5,1.6,vZ); }
        else if(ty==13){ // a sheet of flame: gas that rises, tears and burns out from its edges inward; hot and pale where it is thick, red where it thins
          float h=vQ.y*.5+.5, tt=uTime*1.25+vSd*40.; float sway=(vnoise(vec2(h*1.7-tt*1.1,vSd*31.))-.5)*1.1*h; vec2 q=vec2((vQ.x+sway)*1.5+vSd*17.,h*1.7-tt*1.7);
          float n1=vnoise(q), n2=vnoise(q*2.3+vec2(n1*1.6,-tt*1.3)), n3=vnoise(q*5.1+vec2(3.,-tt*2.6)), nn=n1*.55+n2*.33+n3*.2;
          float side=1.-pow(abs(vQ.x+sway*.6),1.6)*(.95+.5*h), d=side*(.30+nn*1.18)-h*(.86+.3*nn)-.22*(1.-vC.a)-.20; float b=smoothstep(0.,.30,d)*smoothstep(.02+.10*n2,.30,h), heat=sat(d*1.35)*(.45+.55*vC.a);
          vec3 fc=mix(vec3(.34,.026,.003),vec3(1.25,.24,.018),smoothstep(.03,.26,heat)); fc=mix(fc,vec3(2.1,.80,.11),smoothstep(.22,.50,heat)); fc=mix(fc,vec3(2.7,1.65,.60),smoothstep(.50,.92,heat));
          o=vec4(fc,.82)*b*smoothstep(0.,.35,vC.a)*soft*near; }
        else if(ty==6||ty==5){ float m=smoothstep(1.,.3,r); o=vec4(c.rgb,1.)*c.a*m*near; }
        else { float m=exp(-r*r*4.5)-.011; o=c*max(m,0.)*soft*near; }`,
    }); this.attach(mat);
  }
  attach(mat) {
    // the vertex shader also needs fog, sun and shadows
    const extra = this.R.fxVertexExtras; mat.vertexShader = mat.vertexShader.replace('V vec3 vW; V float vZ;', `${extra}\nV vec3 vW; V float vZ;`); this.mesh = this.R.addFx(this.dg, mat, { order: 20 });
  }
  setQuality() { if (this.S !== this.R.q.particles) { this.alloc(); this.dg.instanceCount = 0; } }
  emit(type, p, v, life, size, hue = rand(), seed = rand()) {
    if (this.n >= MAXE) return; const i = this.n++, S = this.S, row = this.head / S | 0, last = type === PT.LEAF || type === PT.PETAL ? life / 0.45 : life; if (this.life[row] < last) this.life[row] = last; this.aI[i] = this.head; this.head = (this.head + 1) % (S * S); const j = i * 4;
    this.aP[j] = p.x; this.aP[j + 1] = p.y; this.aP[j + 2] = p.z; this.aP[j + 3] = life; this.aV[j] = v.x; this.aV[j + 1] = v.y; this.aV[j + 2] = v.z; this.aV[j + 3] = type; this.aM[j] = life + 0.001; this.aM[j + 1] = size; this.aM[j + 2] = hue; this.aM[j + 3] = seed;
  }
  /** n particles in a ball of radius r, flying outward at up to `speed` on top of a base velocity. */
  burst(type, p, n, o = {}) {
    const { r = 0.2, speed = 3, life = 1, size = 0.1, vel = null, up = 0, hue = null, flat = false } = o; const a = this._a ||= V3(), b = this._b ||= V3(); if (this.R.qname === 'low') n = Math.ceil(n * 0.5);
    for (let i = 0; i < n; i++) { const z = rand() * 2 - 1, t = rand() * TAU, s = Math.sqrt(1 - z * z); a.set(Math.cos(t) * s, flat ? z * 0.12 : z, Math.sin(t) * s); const q = Math.cbrt(rand()); b.copy(p).addScaledVector(a, r * q); a.multiplyScalar(speed * (0.35 + 0.65 * rand())); a.y += up * rand(); if (vel) a.add(vel); this.emit(type, b, a, life * (0.6 + 0.6 * rand()), size * (0.6 + 0.8 * rand()), hue ?? rand()); }
  }
  flame(p, s) { const v = this._v ||= V3(); v.set((rand() - 0.5) * 0.5, 0.35 + rand() * 0.6, (rand() - 0.5) * 0.5); this.emit(PT.FLAME, p, v, 0.6 + rand() * 0.55, s * (0.55 + rand() * 0.55)); if (rand() < 0.26) { v.y += 1.6; this.emit(PT.SMOKE, p, v, 3.2 + rand() * 3, s * 1.3, rand() * 0.35); } if (rand() < 0.35) { v.set((rand() - 0.5) * 2, 2 + rand() * 3, (rand() - 0.5) * 2); this.emit(PT.EMBER, p, v, 1.5 + rand() * 2.5, 0.022 + rand() * 0.02); } }
  /** Which rows of the ring may still hold something alive? Only that stretch is drawn. A leaf at rest ages at less than half speed, and in slowed time nothing is known to die. */
  stretch(dt) {
    const L = this.life, S = this.S, u = this.R.u; let slow = 1, fast = 1; for (let i = 0; i < u.uFn.value; i++) if (Math.round(u.uFi.value[i].x) === 6) { slow = 0; fast = 1000; } const d = dt > 0 ? dt * slow : dt * fast;
    if (d) for (let r = 0; r < S; r++) if (L[r] > -0.2) L[r] = Math.min(600, L[r] - d); const h = this.head / S | 0; let k = 1; while (k <= S && L[(h + k) % S] <= -0.2) k++; const n = S + 1 - k; this.dU.uFrom.value = (h + k) % S * S; this.dg.instanceCount = Math.max(0, n) * S; this.mesh.visible = n > 0;
  }
  tick(dt) {
    this.stretch(dt);
    const R = this.R, a = this.rt[this.cur], b = this.rt[1 - this.cur], u = this.simMat.uniforms;[u.t0.value, u.t1.value, u.t2.value] = a.textures; u.uDt.value = dt; if (!this.n) R.fs(this.simMat, b);
    if (this.n) { for (const k of ['aI', 'aP', 'aV', 'aM']) { const t = this.eg.attributes[k]; t.clearUpdateRanges(); t.addUpdateRange(0, this.n * t.itemSize); t.needsUpdate = true; } this.eg.setDrawRange(0, this.n); if (!this.all) { this.all = new THREE.Mesh(R.fsMesh.geometry, this.simMat); this.all.frustumCulled = false; this.es.add(this.all); } R.gl.setRenderTarget(b); R.forget(3); R.gl.render(this.es, this.cam); this.n = 0; } // the old ones move and the new ones join in one pass
    this.cur = 1 - this.cur;[this.dU.t0.value, this.dU.t1.value, this.dU.t2.value] = b.textures;
  }
}

/** Rain, snow and hail: thousands of streaks wrapped around the camera, held still inside stasis bubbles. */
export class Rain {
  constructor(R) {
    const n = 9000, g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); const s = new Float32Array(n * 4).map(() => Math.random()); g.setAttribute('aS', new THREE.InstancedBufferAttribute(s, 4)); this.g = g; this.max = n; this.u = { uFall: { value: 0 }, uAmt: { value: 0 }, uCold: { value: 0 } };
    const m = R.fx({
      name: 'rain', attrs: 'in vec4 aS;', uniforms: this.u, uni: 'uniform float uFall,uAmt,uCold,uFlood;', vuni: 'uniform sampler2D tCloudMap;', vary: 'V vec2 vQ; V float vA; V vec3 vC;', vert: /* glsl */`
        vec3 B=vec3(44.,26.,44.); float cold=step(aS.w,uCold); float sp=mix(19.,2.1,cold)*(.8+.4*aS.x); vec3 vel=vec3(uWind.x*.9,-sp,uWind.z*.9); 
        #define AT(t) (uCam+(fract(aS.xyz+(vel*(t)-uCam)/B)-.5)*B)
        vec3 p=AT(uFall); float vis=1., still=0.;
        for(int i=0;i<uFn;i++) if(uFi[i].x>5.5&&uFi[i].x<6.5){ vec3 f=AT(uFi[i].w+(uFall-uFi[i].w)*uFi[i].z); if(distance(f,uFp[i].xyz)<uFp[i].w){ p=mix(p,f,step(.3,uFd[i].w)); still=1.; } else if(distance(p,uFp[i].xyz)<uFp[i].w) vis=0.; }
        if(cold>.5) p.xz+=vec2(sin(uTime*1.3+aS.x*40.),cos(uTime*1.1+aS.z*40.))*.35; vec3 w=windAt(p)-uWind; vec4 ac=accelAt(p); p+=w*.05+ac.xyz*.03; vec4 cm=texture(tCloudMap,p.xz/2600.+.5); float amt=smoothstep(.32,.8,cm.g)*min(1.,cm.r*1.4); vis*=step(aS.w*.999+fract(aS.x*7.)*.001,1.)*step(fract(aS.y*13.),amt);
        vec4 l=landAt(p.xz); if(p.y<max(l.r,l.g>-50.?l.g+uFlood-ebbAt(p.xz):-99.)) vis=0.; vec3 d=normalize(vel+w*2.), X=normalize(cross(d,p-uCam)); float len=mix(mix(.55,.05,still),.035,cold), wd=mix(.0065,.035,cold); vec3 Y=d; if(cold>.5){ Y=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]); X=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]); len=.07; } if(still>.5&&cold<.5) wd=.02;
        wpos=vis>.5?p+X*position.x*wd-Y*(position.y-.5)*len:vec3(0,-9999,0); vQ=vec2(position.x,position.y*2.-1.); vA=mix(.34,.95,max(cold,still))*smoothstep(22.,14.,length(p-uCam))*smoothstep(.7,2.6,length(p-uCam))*mix(smoothstep(.12,.45,length(cross(d,normalize(p-uCam)))),1.,max(cold,still)); vC=vec3(.75,.85,1.); // a drop that falls at the eye is a dot, not a streak: leave it out`,
      frag: 'float m=smoothstep(1.,.2,abs(vQ.x))*smoothstep(1.,.5,abs(vQ.y)); vec3 c=vC*(uAmbSky*1.25+uKeyCol*.12+uFlash); o=vec4(c,1.)*m*vA;',
    });
    this.mesh = R.addFx(g, m, { order: 15 });
  }
  tick(dt, rate, sky, cold, q) { this.u.uFall.value = sky.clock.v; const c = this.u.uCold; c.value += (cold - c.value) * Math.min(1, dt); this.mesh.visible = sky.rain > 0.01 || sky.storm > 0.05; this.g.instanceCount = Math.round(this.max * Math.min(1, q)); }
}
