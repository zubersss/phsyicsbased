// Spell effects: lightning, shells, glyph discs, tornado funnels, portal surfaces and the lens around a
// black hole. Everything is instanced and lives in the forward pass, on top of the lit world.
import * as THREE from 'three';
import { V3, TAU, clamp, lerp, smooth, rand } from '../core/util.js';

export const SHELL = { STASIS: 0, ZEROG: 1, HOLE: 2, AURA: 3 };
export const DISC = { CLOCK: 0, SHOCK: 1, RIM: 2, ACCRETION: 3, CRESCENT: 4, TARGET: 5, SEAL: 6 };
const dyn = (g, n, cap, s) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * s), s).setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); return a; };
const FLIP = new THREE.Matrix4().makeRotationY(Math.PI);

export class Magic {
  constructor(sim) {
    this.sim = sim; const R = this.R = sim.R; this.bolts = []; this.discs = []; this.shells = []; this.funnels = []; this.portals = [null, null]; this.shake = 0; this.wave = null; this.lens = [];
    // --- ribbons: lightning, tethers, slash trails
    { const cap = this.capR = 1500, g = this.gR = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); this.rA = dyn(g, 'iA', cap, 4); this.rB = dyn(g, 'iB', cap, 4); this.rC = dyn(g, 'iC', cap, 4); g.instanceCount = 0;
      const m = R.fx({ name: 'ribbon', blend: 'add', attrs: 'in vec4 iA,iB,iC;', vary: 'V vec2 vQ; V vec4 vC;', vert: 'vec3 a=iA.xyz,b=iB.xyz,p=mix(a,b,position.x),d=normalize(b-a+1e-5),s=normalize(cross(d,p-uCam)); float w=mix(iA.w,iB.w,position.x); w=max(w,distance(p,uCam)*.0011*step(.0001,w)); wpos=p+s*position.y*w*3.5+d*(position.x-.5)*w*.6; vQ=position.xy; vC=iC;', frag: 'float r=abs(vQ.y); float core=smoothstep(.30,.14,r), hal=exp(-r*r*5.)-.0067; o=vec4((core*vec3(1.,1.,1.)*3.4+vC.rgb*hal*1.6)*vC.a,0.);' }); this.meshR = R.addFx(g, m, { order: 30 }); }
    // --- spheres
    { const cap = this.capS = 12, src = new THREE.SphereGeometry(1, 56, 36), g = this.gS = new THREE.InstancedBufferGeometry(); g.index = src.index; g.setAttribute('position', src.attributes.position); this.sA = dyn(g, 'iA', cap, 4); this.sB = dyn(g, 'iB', cap, 4); g.instanceCount = 0;
      const m = R.fx({
        name: 'shell', soft: false, attrs: 'in vec4 iA,iB;', vary: 'V vec3 vN; V vec3 vL; V vec4 vT; V float vR;', vert: 'wpos=iA.xyz+position*iA.w; vN=position; vL=position; vT=iB; vR=iA.w;',
        frag: /* glsl */`
          if(dot(vec4(vW,1.),uClip)<0.) discard; int ty=int(vT.x+.5); float k=vT.y, ag=vT.z; vec3 n=normalize(vN), v=normalize(uCam-vW); float inside=step(distance(uCam,vW-n*vR),vR); float f=abs(dot(n,v)), rim=pow(1.-f,3.); bool hid=vZ>sz; float touch=smoothstep(.55,0.,abs(sz-vZ))*step(vZ-.6,sz);
          if(ty==2){ if(hid) discard; o=vec4(vec3(.5,.35,1.)*pow(1.-f,6.)*3.*k,1.)*smoothstep(0.,.15,k); return; }
          if(hid&&touch<.01) discard; float lat=vL.y, lon=atan(vL.z,vL.x);
          if(ty==0){ // stasis: a brass clockwork cage of light
            float ln=lon+ag*.05; float h=abs(fract(ln*12./6.2832)-.5), g=smoothstep(.486,.499,h)*smoothstep(.98,.7,abs(lat)); float ring=smoothstep(.014,.004,abs(abs(lat)-.33))+smoothstep(.012,.003,abs(lat)); float tick=step(.42,abs(fract(ln*60./6.2832)-.5))*smoothstep(.055,.045,abs(lat)); float hand=smoothstep(.02,.008,abs(fract((lon-ag*.35)/6.2832+.5)-.5))*step(abs(lat),.33); float sw=.5+.5*sin(lat*40.-ag*1.4);
            vec3 c=vec3(1.,.74,.28); float gl=rim*.9+(g*.5+ring*.8+tick*.7+hand*.6)*.55+touch*1.6; o=vec4(c*gl*k*(hid?touch:1.),mix(.04,.10,rim)*k*(hid?0.:1.)); o.rgb+=vec3(.16,.13,.08)*k*(hid?0.:1.)*(.25+.1*sw); if(inside>.5) o*=.45; }
          else if(ty==1){ float a=lon*3.+ag*.8, sp=smoothstep(.06,.0,abs(fract(lat*2.5+a*.16-ag*.25)-.5)-.0)*.35; float wv=vnoise(vec2(lon*3.,lat*6.-ag*1.2)); vec3 c=mix(vec3(1.,.42,.72),vec3(.45,.55,1.),lat*.5+.5); float gl=rim*.75+sp*.32*(.4+wv)+touch*1.5; o=vec4(c*gl*k*(hid?touch:1.),0.); if(inside>.5) o*=.4; }
          else { float a=smoothstep(.2,.9,vnoise(vec2(lon*2.5+ag,lat*5.-ag*3.))); o=vec4(vec3(.42,1.,.72)*(rim*1.2+a*.12)*k*(hid?touch:1.),0.); }`,
      }); this.meshS = R.addFx(g, m, { order: 26 }); }
    // --- glyph discs and arcs
    { const cap = this.capD = 40, g = this.gD = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); for (const n of ['iA', 'iB', 'iC', 'iD']) this['d' + n] = dyn(g, n, cap, 4); g.instanceCount = 0;
      const m = R.fx({
        name: 'glyph', attrs: 'in vec4 iA,iB,iC,iD;', vary: 'V vec2 vQ; V vec4 vT; V vec4 vC;', vert: 'wpos=iA.xyz+(iB.xyz*position.x+iC.xyz*position.y)*iA.w; vQ=position.xy; vT=vec4(iB.w,iC.w,iD.w,0.); vC=vec4(iD.rgb,1.);',
        frag: /* glsl */`
          int ty=int(vT.x+.5); float k=vT.y, ag=vT.z, r=length(vQ), a=atan(vQ.y,vQ.x); vec3 c=vC.rgb; float s=0.; float px=max(fwidth(r),.002);
          #define LN(R,W) smoothstep((W)+px,(W)-px,abs(r-(R)))
          if(ty==0){ float t12=abs(fract(a/6.2832*12.+.5)-.5)/12.*6.2832*r, t60=abs(fract(a/6.2832*60.+.5)-.5)/60.*6.2832*r; s=LN(.95,.012)+LN(.80,.005)+LN(.42,.006)+smoothstep(.02,.012,t12)*step(.66,r)*step(r,.8)+smoothstep(.007,.003,t60)*step(.80,r)*step(r,.87); vec2 h1=vec2(cos(-ag),sin(-ag)), h2=vec2(cos(-ag*.0833),sin(-ag*.0833)); float d1=abs(vQ.x*h1.y-vQ.y*h1.x), d2=abs(vQ.x*h2.y-vQ.y*h2.x); s+=smoothstep(.016,.008,d1)*step(0.,dot(vQ,h1))*step(r,.76)+smoothstep(.026,.016,d2)*step(0.,dot(vQ,h2))*step(r,.5); float fl=abs(sin(a*6.+ag*.2))*.09+.52; s+=LN(fl,.006)*.8; s+=exp(-r*r*18.)*.8; }
          else if(ty==1){ float R=.12+.86*vT.z; s=exp(-pow((r-R)/.045,2.))*1.6+exp(-pow((r-R*.86)/.12,2.))*.35; s*=1.-vT.z; }
          else if(ty==2){ float w=vnoise(vec2(a*3.+ag*2.,r*4.-ag*1.5))*.5+vnoise(vec2(a*7.-ag*3.,r*9.))*.5; float R=.80; s=exp(-pow((r-R)/(.035+.03*w),2.))*3.2+exp(-pow((r-R-.04)/.09,2.))*(.4+w)*1.1; s*=smoothstep(1.,.93,r); if(r<R-.05) s*=.6; }
          else if(ty==3){ float w=vnoise(vec2(a*2.5-ag*5.+log(r+.05)*6.,r*7.)); float d=smoothstep(.24,.32,r)*smoothstep(1.,.35,r); s=d*(.35+w*1.9)*(1.+.6*cos(a-1.2)); c=mix(vec3(1.,.72,.42),c,smoothstep(.3,.8,r)); }
          else if(ty==4){ float b=length(vQ-vec2(0.,-.42)); float o2=smoothstep(1.02,.98,r)*smoothstep(.94,1.02,b*1.02); float e=exp(-pow((r-.97)/.035,2.)); float cut=smoothstep(-.1,.5,vQ.y); s=(o2*.55+e*2.6*step(r,1.02))*cut; o=vec4(c*s*k,o2*cut*k*.55); return; }
          else if(ty==5){ s=LN(.92,.02)+LN(.70,.008)+smoothstep(.05,.03,abs(abs(fract(a/6.2832*4.+ag*.1)-.5)-.0))*step(.7,r)*step(r,.92)*.9; }
          else { s=LN(.95,.012)+LN(.72,.006); float st=abs(cos(a*2.5+ag*.3)); s+=LN(.36+.3*st,.007)+LN(.18,.006); s+=smoothstep(.03,.015,abs(fract(a/6.2832*24.)-.5)*r*.26)*step(.76,r)*step(r,.90)*.6; s+=exp(-r*r*9.)*.25; }
          o=vec4(c*s*k,0.);`,
      }); this.meshD = R.addFx(g, m, { order: 27 }); }
    // --- tornado funnels
    { const cap = 3, src = new THREE.CylinderGeometry(1, 1, 1, 48, 24, true), g = this.gF = new THREE.InstancedBufferGeometry(); g.index = src.index; g.setAttribute('position', src.attributes.position); g.setAttribute('uv', src.attributes.uv); this.fA = dyn(g, 'iA', cap, 4); this.fB = dyn(g, 'iB', cap, 4); this.fC = dyn(g, 'iC', cap, 4); g.instanceCount = 0;
      const m = R.fx({
        name: 'funnel', attrs: 'in vec4 iA,iB,iC;', vary: 'V vec2 vQ; V float vK; V vec3 vC; V float vF; V float vG;', vert: 'float h=position.y+.5, H=iB.x, r=iA.w*(.16+.84*pow(h,1.25))*(1.+.07*sin(h*9.-uTime*4.)); float ph=uTime*1.1+h*3.; vec3 c=iA.xyz+vec3(sin(ph),0.,cos(ph*.83))*h*iA.w*.35+vec3(iB.z,0.,iB.w)*h*h*3.; wpos=c+vec3(position.x*r,h*H,position.z*r); vQ=vec2(uv.x,h); vK=iB.y; vC=iC.rgb; vG=iC.a; vec3 n=normalize(vec3(position.x,-.3,position.z)); vF=abs(dot(n,normalize(uCam-wpos)));',
        frag: 'float a=vQ.x*6.2832; float n=vnoise(vec2(vQ.x*8.+uTime*2.6-vQ.y*3.,vQ.y*7.-uTime*1.1))*.6+vnoise(vec2(vQ.x*24.+uTime*4.4-vQ.y*7.,vQ.y*15.-uTime*1.7))*.4; n=mix(n,vnoise(vec2((1.-vQ.x)*8.+uTime*2.6-vQ.y*3.,vQ.y*7.)),smoothstep(.93,1.,vQ.x)); float d=smoothstep(.20,.60,n)*smoothstep(0.,.04,vQ.y)*smoothstep(1.,.66,vQ.y)*vK*mix(.5,1.,smoothstep(0.,.5,vF))*sat((sz-vZ)*.6); vec3 lit=vC*mix(.42,1.,n*n*1.4)*(uAmbSky*1.0+uKeyCol*.22*(.35+.65*n)+uFlash); vec3 c=mix(lit,vC*(1.2+2.6*n*n),vG); vec4 f=fogAt(vW); c=mix(c,f.rgb,f.a*(1.-vG)); float al=min(.94,d*.86)*(1.-f.a*.45); o=vec4(c*al,al*(1.-vG*.8));',
      }); this.meshF = R.addFx(g, m, { order: 22 }); }
    // --- portal surfaces
    this.pMeshes = [0, 1].map(i => { const g = new THREE.CircleGeometry(1, 48), mat = new THREE.Matrix4(), m = R.fx({ name: 'portal', blend: 'premul', uniforms: { tP: { value: null }, uK: { value: 0 }, uSeen: { value: 0 }, uHue: { value: i ? V3(1, 0.62, 0.22) : V3(0.6, 0.3, 1) } }, uni: 'uniform sampler2D tP; uniform float uK,uSeen; uniform vec3 uHue;', vary: 'V vec2 vQ;', vert: 'wpos=(modelMatrix*vec4(position,1.)).xyz; vQ=position.xy;', frag: 'float r=length(vQ), a=atan(vQ.y,vQ.x); float w=vnoise(vec2(a*2.+uTime,r*5.-uTime*.8)); vec2 s=suv+normalize(vQ+1e-4)*smoothstep(.72,1.,r)*(.012+.02*w); vec3 c=mix(uHue*.05*(.4+w)+uHue*uHue*pow(r,4.)*.6,texture(tP,s).rgb,uSeen); c+=uHue*smoothstep(.78,1.,r)*(.35+w)*.9; o=vec4(c,1.)*smoothstep(1.,.985,r)*step(.02,uK);' }); const mesh = R.addFx(g, m, { order: 25, matrix: mat }); mesh.visible = false; return { mesh, mat, m }; }); this.vcam = [0, 1].map(() => new THREE.PerspectiveCamera(58, 1, 0.12, 2600));
  }
  /** A clean straight ray that fades: the Riftblade's reach. */
  ribbonShot(a, b, col, w = 0.12) { this.bolt(a, b, { w, col, life: 0.32, branches: 0, jag: 0.004, flick: false }); }
  // --- lightning ------------------------------------------------------------------------------------
  /** Midpoint-displaced bolt with branches. */
  bolt(a, b, o = {}) {
    const { w = 0.05, col = V3(0.45, 0.65, 1.6), life = 0.24, branches = 4, jag = 0.16, flick = true } = o; let pts = [a.clone(), b.clone()]; const L = a.distanceTo(b), n = clamp(Math.ceil(Math.log2(L / 0.5)), 2, 6); let amp = L * jag;
    for (let i = 0; i < n; i++) { const q = [pts[0]]; for (let j = 0; j + 1 < pts.length; j++) { const m = pts[j].clone().lerp(pts[j + 1], 0.35 + rand() * 0.3); m.x += (rand() - 0.5) * amp; m.y += (rand() - 0.5) * amp * 0.8; m.z += (rand() - 0.5) * amp; q.push(m, pts[j + 1]); } pts = q; amp *= 0.52; }
    this.bolts.push({ pts, w, col, life, age: 0, flick }); const d = V3().subVectors(b, a).normalize(); for (let i = 0; i < branches; i++) { const s = pts[1 + (rand() * (pts.length - 2) | 0)], e = s.clone().addScaledVector(d, L * (0.08 + rand() * 0.2)).add(V3((rand() - 0.5), (rand() - 0.5), (rand() - 0.5)).multiplyScalar(L * 0.24)); this.bolt(s, e, { w: w * 0.45, col, life: life * 0.7, branches: 0, jag: 0.22 }); } return pts;
  }
  disc(type, p, n, size, o = {}) { const d = { type, p: p.clone(), n: n.clone().normalize(), up: o.up?.clone() || null, size, life: 1, age: 0, k: 1, col: V3(1, 1, 1), roll: 0, grow: 0, spin: 0, fade: 0.3, ...o }; this.discs.push(d); return d; }
  shell(type, p, r, o = {}) { const s = { type, p: p.clone(), r, k: 1, age: 0, life: Infinity, ...o }; this.shells.push(s); return s; }
  drop(x) { if (x) x.dead = true; }
  shock(p, size, col, life = 0.6) { this.disc(DISC.SHOCK, p.clone().add(V3(0, 0.15, 0)), V3(0, 1, 0), size, { life, col }); }
  /** A ripple across the whole picture, centred on a point in the world. */
  ripple(p, k = 0.03, sp = 1.6) { this.wave = { p: p.clone(), r: 0.02, k, sp }; }

  // --- portals --------------------------------------------------------------------------------------
  setPortal(i, p, n, up) {
    const x = V3().crossVectors(up, n).normalize(), y = V3().crossVectors(n, x).normalize(), M = new THREE.Matrix4().makeBasis(x, y, n).setPosition(p); const P = this.portals[i] = { p: p.clone(), n: n.clone(), up: y, M, inv: M.clone().invert(), k: 0, R: 1.45, born: this.sim.time }; this.link(); return P;
  }
  link() { const [a, b] = this.portals, u = this.sim.fx.portalU; if (a && b) { a.to = new THREE.Matrix4().copy(b.M).multiply(FLIP).multiply(a.inv); b.to = new THREE.Matrix4().copy(a.M).multiply(FLIP).multiply(b.inv); a.out = b; b.out = a; u.uPn.value = 2;[a, b].forEach((P, i) => { u.uPa.value[i].set(P.p.x, P.p.y, P.p.z, P.R); u.uPm.value[i].copy(P.to); u.uPnm.value[i].copy(P.n); }); this.sim.phys.portals = this; } else { u.uPn.value = 0; this.sim.phys.portals = null; if (a) a.out = null; if (b) b.out = null; } }
  closePortals() { this.portals = [null, null]; this.link(); }
  /** If something at p moving with v is entering a portal, return that portal. */
  entering(p, v, size = 0.3) { if (!this.portals[0]?.out) return null; for (const P of this.portals) { const d = V3().subVectors(p, P.p), s = d.dot(P.n); if (s > 0.12 + size || s < -1.2) continue; if (v.dot(P.n) > -0.05) continue; if (d.addScaledVector(P.n, -s).length() < P.R * 0.92) return P; } return null; }
  through(P, p, v, q) { const o = P.out, np = p.clone().applyMatrix4(P.to), s = V3().subVectors(np, o.p).dot(o.n); if (s < 0.45) np.addScaledVector(o.n, 0.45 - s); const nv = v.clone().transformDirection(P.to).multiplyScalar(v.length()); if (nv.dot(o.n) < 1.5) nv.addScaledVector(o.n, 1.5 - nv.dot(o.n)); return { p: np, v: nv, q: q && q.clone().premultiply(new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(P.to))) }; }
  passBody(b) { if (b.fixed || b.held || (b.pcd || 0) > this.sim.time) return; const P = this.entering(b.p, b.v, Math.min(0.9, Math.cbrt(b.vol) * 0.6 + 0.1)); if (!P) return; const t = this.through(P, b.p, b.v, b.q); b.teleport(t.p, t.q, t.v); b.pcd = this.sim.time + 0.35; this.zip(P); this.sim.note('courier'); }
  zip(P) { for (const s of [P, P.out]) this.sim.fx.burst(9, s.p, 16, { r: 0.9, speed: 2.5, life: 0.7, size: 0.045 }); this.sim.audio?.at('portal', P.p, 0.7); }
  portalViews() {
    const R = this.R; this.pMeshes.forEach((m, i) => { m.mesh.visible = false; m.m.uniforms.uSeen.value = 0; }); const [a, b] = this.portals; const views = [];
    this.portals.forEach((P, i) => { if (!P) return; P.k = Math.min(1, P.k + 0.08); const m = this.pMeshes[i], s = smooth(0, 1, P.k) * P.R; m.mat.copy(P.M).scale(V3(s, s * 1.08, 1)); m.m.uniforms.uK.value = P.k; });
    if (a?.out) this.portals.forEach((P, i) => { const e = R.cam.position, d = V3().subVectors(e, P.p), front = d.dot(P.n); if (front < 0.02 || d.length() > 90) return; const f = V3().subVectors(P.p, e).normalize(); if (f.dot(R.cam.getWorldDirection(V3())) < 0.35 && d.length() > 4) return; views.push([i, P]); });
    if (R.qname === 'low' && views.length > 1) views.splice(R.frame & 1, 1);
    for (const [i, P] of views) { const c = this.vcam[i]; c.matrixWorldAutoUpdate = false; c.matrixAutoUpdate = false; c.matrixWorld.multiplyMatrices(P.to, R.cam.matrixWorld); c.matrixWorldInverse.copy(c.matrixWorld).invert(); c.position.setFromMatrixPosition(c.matrixWorld); const o = P.out, clip = new THREE.Vector4(o.n.x, o.n.y, o.n.z, -o.n.dot(o.p) - 0.02), hold = this.meshS.visible; this.pMeshes[i].tex = R.renderPortal(i, c, clip); this.meshS.visible = hold; }
    for (const [i, P] of [[0, a], [1, b]]) if (P) { const m = this.pMeshes[i]; m.mesh.visible = true; if (m.tex && P.out) { m.m.uniforms.tP.value = m.tex; m.m.uniforms.uSeen.value = P.k; } }
  }
  // --- per frame ------------------------------------------------------------------------------------
  update(dt) {
    const S = this.sim, R = this.R, cam = R.cam; let n = 0; const A = this.rA.array, B = this.rB.array, C = this.rC.array;
    const seg = (a, b, w0, w1, c, k) => { if (n >= this.capR) return; const i = n++ * 4; A[i] = a.x; A[i + 1] = a.y; A[i + 2] = a.z; A[i + 3] = w0; B[i] = b.x; B[i + 1] = b.y; B[i + 2] = b.z; B[i + 3] = w1; C[i] = c.x; C[i + 1] = c.y; C[i + 2] = c.z; C[i + 3] = k; };
    for (const b of this.bolts) { b.age += dt; const t = b.age / b.life, k = (1 - t) * (b.flick && rand() < 0.25 ? 0.4 : 1); const N = b.pts.length - 1; for (let i = 0; i < N; i++) seg(b.pts[i], b.pts[i + 1], b.w * (1 - 0.55 * i / N), b.w * (1 - 0.55 * (i + 1) / N), b.col, k); } this.bolts = this.bolts.filter(b => b.age < b.life); this.seg = seg; for (const f of this.ribbons || []) f(seg); this.gR.instanceCount = n; for (const a of [this.rA, this.rB, this.rC]) a.needsUpdate = true; this.meshR.visible = n > 0;
    // discs
    const x = V3(), y = V3(), put = (a, i, X, Y, Z, W) => { const o = i * 4; a.array[o] = X; a.array[o + 1] = Y; a.array[o + 2] = Z; a.array[o + 3] = W; }; let d = 0;
    const drawDisc = (D, k, ag) => { if (d >= this.capD) return; const nr = D.n; x.copy(D.up || (Math.abs(nr.y) > 0.9 ? V3(0, 0, 1) : V3(0, 1, 0))); x.cross(nr).normalize(); y.crossVectors(nr, x); const c = Math.cos(D.roll), s = Math.sin(D.roll), X = x.clone().multiplyScalar(c).addScaledVector(y, s), Y = y.clone().multiplyScalar(c).addScaledVector(x, -s); put(this.diA, d, D.p.x, D.p.y, D.p.z, D.size); put(this.diB, d, X.x, X.y, X.z, D.type); put(this.diC, d, Y.x, Y.y, Y.z, k); put(this.diD, d, D.col.x, D.col.y, D.col.z, ag); d++; };
    for (const D of this.discs) { D.age += dt; D.roll += D.spin * dt; D.size += D.grow * dt; if (D.v) D.p.addScaledVector(D.v, dt); D.onStep?.(D, dt); if (D.age > D.life) D.dead = true; const k = D.k * clamp(D.age / 0.08) * (D.life === Infinity ? 1 : clamp((D.life - D.age) / D.fade)); drawDisc(D, k, D.type === DISC.SHOCK ? D.age / D.life : D.turn ?? D.age); } this.discs = this.discs.filter(D => !D.dead);
    this.portals.forEach((P, i) => { if (P) { drawDisc({ type: DISC.RIM, p: P.p.clone().addScaledVector(P.n, 0.02), n: P.n, up: P.up, size: P.R * 1.28 * smooth(0, 1, P.k), col: i ? V3(1, 0.6, 0.2) : V3(0.6, 0.3, 1), roll: 0 }, 1, S.time + i * 9); R.light(P.p.clone().addScaledVector(P.n, 0.7), 7, ...(i ? [3.4, 1.9, 0.6] : [1.7, 0.8, 3.6])); } }); this.gD.instanceCount = d; for (const a of [this.diA, this.diB, this.diC, this.diD]) a.needsUpdate = true; this.meshD.visible = d > 0;
    // shells and lenses
    let s = 0, l = 0; const pv = V3(); const lens = this.R.u.uLens.value; for (const q of lens) q.set(0, 0, 0, 0); cam.updateMatrixWorld(true); const vp = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorld.clone().invert());
    for (const q of this.shells) { q.age += dt; if (q.field) { q.p.copy(q.field.p); q.k = q.field.k; if (q.field.dead) q.dead = true; } if (q.age > q.life) q.dead = true; if (q.dead || s >= this.capS) continue; const r = q.r * (q.pop ? smooth(0, q.pop, q.age) : 1); put(this.sA, s, q.p.x, q.p.y, q.p.z, r); put(this.sB, s, q.type, q.k, q.age, 0); s++; if (q.type === SHELL.HOLE && l < 3) { pv.copy(q.p); const dist = pv.distanceTo(cam.position); pv.applyMatrix4(vp); if (pv.z < 1 && Math.abs(pv.x) < 1.6 && Math.abs(pv.y) < 1.6) lens[l++].set(pv.x * 0.5 + 0.5, pv.y * 0.5 + 0.5, r * q.k / (dist * Math.tan(cam.fov * Math.PI / 360) * 2), q.k); } } this.shells = this.shells.filter(q => !q.dead); this.gS.instanceCount = s; this.sA.needsUpdate = this.sB.needsUpdate = true; this.meshS.visible = s > 0;
    // funnels
    let f = 0; for (const F of this.funnels) { if (F.f.dead) continue; const k = F.f.k; if (f < 3) { put(this.fA, f, F.f.p.x, F.f.p.y - 0.3, F.f.p.z, F.f.r * 1.15); put(this.fB, f, F.f.param, k, F.lean.x, F.lean.z); put(this.fC, f, F.col.x, F.col.y, F.col.z, F.glow); f++; } } this.funnels = this.funnels.filter(F => !F.f.dead); this.gF.instanceCount = f; this.fA.needsUpdate = this.fB.needsUpdate = this.fC.needsUpdate = true; this.meshF.visible = f > 0;
    const cu = R.pComp.uniforms; if (this.wave) { const w = this.wave; w.r += dt * w.sp; const q = w.p.clone().applyMatrix4(vp); if (w.r > 1.6 || q.z > 1) { this.wave = null; cu.uWave.value.set(0, 0, 0, 0); } else cu.uWave.value.set(q.x * 0.5 + 0.5, q.y * 0.5 + 0.5, w.r, w.k * (1 - w.r / 1.6)); }
    this.shake = Math.max(0, this.shake - dt * 1.8); void lerp; void TAU;
  }
}
