// Spell effects: lightning, shells, glyph discs, tornado funnels and the lens around a
// black hole. Everything is instanced and lives in the forward pass, on top of the lit world.
import * as THREE from 'three';
import { V3, TAU, clamp, lerp, smooth, rand } from '../core/util.js';

export const SHELL = { HOLE: 2, AURA: 3, GLOBE: 5 };
export const DISC = { SHOCK: 1, RIM: 2, ACCRETION: 3, CRESCENT: 4 };
const dyn = (g, n, cap, s) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * s), s).setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); return a; };

export class Magic {
  constructor(sim) {
    this.sim = sim; const R = this.R = sim.R; this.bolts = []; this.discs = []; this.shells = []; this.funnels = []; this.shake = 0; this.wave = null; this.lens = []; this.storms = []; this.marks = []; this.trails = []; this.pools = [];
    // --- ribbons: lightning, tethers, slash trails
    { const cap = this.capR = sim.mobile ? 3000 : 5000, g = this.gR = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); this.rA = dyn(g, 'iA', cap, 4); this.rB = dyn(g, 'iB', cap, 4); this.rC = dyn(g, 'iC', cap, 4); g.instanceCount = 0;
      const m = R.fx({ name: 'ribbon', blend: 'add', quick: 'max(o.r,max(o.g,o.b))*1.5-.03', attrs: 'in vec4 iA,iB,iC;', vary: 'V vec2 vQ; V vec4 vC;', vert: 'vec3 a=iA.xyz,b=iB.xyz,p=mix(a,b,position.x),d=normalize(b-a+1e-5),s=normalize(cross(d,p-uCam)); float w=mix(iA.w,iB.w,position.x); float dc=distance(p,uCam); w=max(w,dc*.0011*step(.0001,w)); if(iC.a<0.) w=min(w,dc*.0036); wpos=p+s*position.y*w*3.5+d*(position.x-.5)*w*.6; vQ=position.xy; vC=iC;', frag: 'float r=abs(vQ.y); if(vC.a<0.){ float e=smoothstep(1.,.0,r); vec4 f=fogAt(vW); o=vec4(vC.rgb*(uAmbSky*1.3+uKeyCol*.45)*e*e*-vC.a*(1.-f.a),0.); return; } float core=smoothstep(.30,.14,r), hal=exp(-r*r*5.)-.0067; o=vec4((core*mix(vec3(1.),vC.rgb,.12)*3.4+vC.rgb*hal*1.6)*vC.a,0.);' }); this.meshR = R.addFx(g, m, { order: 30 }); }
    // --- spheres
    { const cap = this.capS = 14, src = new THREE.SphereGeometry(1, 88, 56), g = this.gS = new THREE.InstancedBufferGeometry(); g.index = src.index; g.setAttribute('position', src.attributes.position); this.sA = dyn(g, 'iA', cap, 4); this.sB = dyn(g, 'iB', cap, 4); g.instanceCount = 0;
      const m = R.fx({
        name: 'shell', soft: false, attrs: 'in vec4 iA,iB;', vary: 'V vec3 vN; V vec3 vL; V vec4 vT; V float vR;', vert: 'wpos=iA.xyz+position*iA.w; vN=position; vL=position; vT=iB; vR=iA.w;',
        frag: /* glsl */`
          int ty=int(vT.x+.5); float k=vT.y, ag=vT.z; vec3 n=normalize(vN), v=normalize(uCam-vW); float inside=step(distance(uCam,vW-n*vR),vR); float f=abs(dot(n,v)), rim=pow(1.-f,3.); bool hid=vZ>sz; float tw=.4+vR*.012+vZ*.006, touch=smoothstep(tw,0.,abs(sz-vZ))*step(vZ-tw,sz);
          if(ty==2) discard; // the shadow of a black hole is put in with the lens, after everything else
          if(hid&&touch<.01) discard; float lat=vL.y, lon=atan(vL.z,vL.x);
          if(ty==5){ // a sealed globe with a country inside it
            if(hid) discard; vec3 R=reflect(-v,n); vec3 sk=skyGrad(normalize(vec3(R.x,abs(R.y)+.02,R.z))); float fr=.04+.96*pow(1.-f,4.); vec3 c=sk*fr*.8+vec3(.62,.36,1.3)*(pow(1.-f,2.6)*.9+smoothstep(.6,.8,vnoise(vec2(lon*2.+ag*.4,lat*4.-ag*.3)))*.05)+uKeyCol*pow(max(dot(R,uKeyDir),0.),180.)*4.; o=vec4(c*k,fr*.55*k); if(inside>.5) o=vec4(vec3(.62,.36,1.3)*(rim*.4+touch*.8)*k,0.); }
          else { float a=smoothstep(.2,.9,vnoise(vec2(lon*2.5+ag,lat*5.-ag*3.))); o=vec4(vec3(.42,1.,.72)*(rim*1.2+a*.12)*k*(hid?touch:1.),0.); }`,
      }); this.meshS = R.addFx(g, m, { order: 26 }); }
    // --- glyph discs and arcs
    { const cap = this.capD = 40, g = this.gD = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); for (const n of ['iA', 'iB', 'iC', 'iD']) this['d' + n] = dyn(g, n, cap, 4); g.instanceCount = 0;
      const m = R.fx({
        name: 'glyph', attrs: 'in vec4 iA,iB,iC,iD;', vary: 'V vec2 vQ; V vec4 vT; V vec4 vC;', vert: 'wpos=iA.xyz+(iB.xyz*position.x+iC.xyz*position.y)*iA.w; vQ=position.xy; vT=vec4(iB.w,iC.w,iD.w,0.); vC=vec4(iD.rgb,1.);',
        frag: /* glsl */`
          int ty=int(vT.x+.5); float k=vT.y, ag=vT.z, r=length(vQ), a=atan(vQ.y,vQ.x); vec3 c=vC.rgb; float s=0.;
          if(ty==1){ float R=.12+.86*vT.z; s=exp(-pow((r-R)/.045,2.))*1.6+exp(-pow((r-R*.86)/.12,2.))*.35; s*=1.-vT.z; }
          else if(ty==2){ float w=vnoise(vec2(a*3.+ag*2.,r*4.-ag*1.5))*.5+vnoise(vec2(a*7.-ag*3.,r*9.))*.5; float R=.80; s=exp(-pow((r-R)/(.035+.03*w),2.))*3.2+exp(-pow((r-R-.04)/.09,2.))*(.4+w)*1.1; s*=smoothstep(1.,.93,r); if(r<R-.05) s*=.6; }
          else if(ty==3){ float w=vnoise(vec2(a*2.5-ag*5.+log(r+.05)*6.,r*7.)); float d=smoothstep(.24,.32,r)*smoothstep(1.,.35,r); s=d*(.35+w*1.9)*(1.+.6*cos(a-1.2)); c=mix(vec3(1.,.72,.42),c,smoothstep(.3,.8,r)); }
          else if(ty==4){ float b=length(vQ-vec2(0.,-.42)); float o2=smoothstep(1.02,.98,r)*smoothstep(.94,1.02,b*1.02); float e=exp(-pow((r-.97)/.035,2.)); float cut=smoothstep(-.1,.5,vQ.y); s=(o2*.55+e*2.6*step(r,1.02))*cut; o=vec4(c*s*k,o2*cut*k*.55); return; }
          o=vec4(c*s*k,0.);`,
      }); this.meshD = R.addFx(g, m, { order: 27 }); }
    // --- tornado funnels: a short march through a turning column of dust, rope at the foot, anvil at the top
    { const cap = 3, src = new THREE.CylinderGeometry(1, 1, 1, 20, 1), g = this.gF = new THREE.InstancedBufferGeometry(); g.index = src.index; g.setAttribute('position', src.attributes.position); this.fA = dyn(g, 'iA', cap, 4); this.fB = dyn(g, 'iB', cap, 4); this.fC = dyn(g, 'iC', cap, 4); g.instanceCount = 0;
      const m = R.fx({
        name: 'funnel', soft: false, side: THREE.BackSide, defines: { FSTEP: sim.mobile ? 15 : 22 }, attrs: 'in vec4 iA,iB,iC;', vary: 'flat V vec4 vA,vB,vC; flat V float vT;', vert: 'wpos=iA.xyz+vec3(position.x,0.,position.z)*(iA.w*3.2+abs(iB.z)*3.+abs(iB.w)*3.)+vec3(0.,(position.y+.5)*iB.x*1.06-.5,0.); vA=iA; vB=iB; vC=iC; vT=timeAt(iA.xyz);',
        fns: /* glsl */`
          vec2 axis(float h,float H,float R,vec4 b){ float t=vT*.8; return vec2(sin(t+h*3.4),cos(t*.83+h*2.7))*R*.42*h*(1.-h*.35)+vec2(sin(t*2.3+h*9.),cos(t*2.1+h*8.))*R*.10*h+b.zw*h*h*3.; }
          float rad(float h,float R){ return R*(.13+.62*h*h+.20*h+1.15*pow(h,6.)); }
          // density of dust at a point given in the column's own frame, x: walls, y: the skirt of what it is throwing about
          vec2 dens(vec3 p,float H,float R,vec4 b){ float h=clamp(p.y/H,0.,1.05); vec2 q=p.xz-axis(h,H,R,b); float r=length(q), c=rad(h,R), sp=vT*(9./(4.+sqrt(R))); vec2 d=vec2(0);
            if(r<c*2.1){ // air that turns as a body, sheared with height: the same noise, wound up, and never a seam
              float an=-(sp*(1.9-.7*h)+h*5.5-r/c*.9), cs=cos(an), sn=sin(an); vec2 e=mat2(cs,sn,-sn,cs)*q/c; float up=p.y/R; float n=vnoise3(vec3(e*1.55,up*.32-vT*.35))*.56+vnoise3(vec3(e*3.9+7.,up*.95-vT*1.1))*.30+vnoise3(vec3(e*9.+3.,up*2.4-vT*2.3))*.14;
              float ed=r/c+(n-.5)*.85, wall=smoothstep(1.30,.70,ed)*(.35+.65*smoothstep(.15,.75,r/c)); float st=vnoise3(vec3(e*2.6+3.,up*.12+vT*.2)); d.x=wall*smoothstep(.34,.60,n+.10*(1.-h)+.16*(st-.5))*smoothstep(1.04,.72,h)*(1.45-.6*h); }
            float ys=p.y/(R*.55+1.5); if(ys<3.&&r<R*3.4){ float an=-(sp*1.15-r/R*1.5), cs=cos(an), sn=sin(an); vec2 e=mat2(cs,sn,-sn,cs)*q/R; float n=vnoise3(vec3(e*1.9,ys*1.1-vT*.6))*.62+vnoise3(vec3(e*4.7+5.,ys*2.3-vT*1.2))*.38; float x=(r/R-.80)/.62, hg=ys*(3.4-2.2*n)*(.8+.5*r/R); d.y=1.5*exp(-x*x)*exp(-hg*hg)*smoothstep(.46,.72,n+.08*exp(-ys*4.))*smoothstep(2.7,1.0,r/R)*smoothstep(3.,2.,ys); // billows with air between them, not a veil
              float we=max(-vC.a,0.); if(we>.01){ // over water it is a crown of torn spray: sheets that stand up, lean out and fall apart, and a thin smoke of drops blown off them
                float cr=vnoise3(vec3(e*3.1+11.,ys*.55-vT*.9)), fi=vnoise3(vec3(e*8.5+3.,ys*1.9-vT*2.6)), hi=.35+1.5*cr*cr, y=ys/hi; float w=(r/R-(.42+.34*y+.12*(fi-.5)))/(.20+.10*y); float sh=exp(-w*w)*smoothstep(1.,.35,y+(fi-.5)*.7)*smoothstep(.34,.58,cr*.62+fi*.38); float m=(r/R-.75)/.5; d.y=mix(d.y,sh*2.6+exp(-m*m)*exp(-ys*2.6)*smoothstep(.36,.80,n*.6+fi*.4)*.55,we); } } return d; }`,
        frag: /* glsl */`
          vec3 C=vA.xyz; float R=vA.w, H=vB.x, k=vB.y, W=R*3.2+abs(vB.z)*3.+abs(vB.w)*3.; vec3 ro=uCam-C, rd=normalize(vW-uCam); float A=dot(rd.xz,rd.xz)+1e-6, Bq=dot(ro.xz,rd.xz), hh=clamp((ro.y+rd.y*max(-Bq/A,0.))/H,0.,1.), lv=smoothstep(.3,.6,abs(rd.y)); W=mix(max(rad(hh,R)*1.75+.6,R*1.75*exp(-hh*H/(R*.9+2.))),W,lv); vec2 rc=ro.xz-axis(hh,H,R,vB)*(1.-lv); Bq=dot(rc,rd.xz); W=max(W,R*3.1*smoothstep(1.2,.2,hh*H/(R*.55+1.5))); float D=Bq*Bq-A*(dot(rc,rc)-W*W); if(D<0.) discard; D=sqrt(D); float t0=max((-Bq-D)/A,0.), t1=(-Bq+D)/A;
          float y0=(-.5-ro.y)/rd.y, y1=(H*1.05-ro.y)/rd.y; t0=max(t0,min(y0,y1)); t1=min(t1,max(y0,y1)); float zc=vZ/length(vW-uCam); t1=min(t1,sz/zc); if(t1<=t0) discard;
          float st=(t1-t0)/float(FSTEP), t=t0+st*(.25+.5*fract(ign(gl_FragCoord.xy)+.61803*mod(uFrame,32.))), T=1.; vec3 L=vec3(0.); vec3 kd=normalize(uKeyDir+vec3(0.,.15,0.)); float ds=1.5/max(sqrt(R),1.2);
          for(int i=0;i<FSTEP;i++){ vec3 p=ro+rd*t; vec2 d=dens(p,H,R,vB); float dd=(d.x*3.+d.y*.85*smoothstep(1.5,9.,t*length(rd)))*k; if(dd>.012){ vec2 e=dens(p+kd*R*.30,H,R,vB); float h=p.y/H, q0=length(p.xz-axis(h,H,R,vB))/rad(h,R), sh=exp(-(e.x*4.6+e.y*2.4)*2.2)*smoothstep(.1,.95,q0+.35*dot(normalize(vec3(p.xz-axis(h,H,R,vB),.01).xy),normalize(kd.xz))); vec3 c=vC.rgb*vC.rgb*mix(.80,1.15,h)*(uAmbSky*(.16+.40*h)*(.40+.60*smoothstep(.2,1.,q0))*(1.-.45*sat(e.y))+uKeyCol*(.012+1.05*sh)+uFlash*vec3(.8,.85,1.2)); { float we=max(-vC.a,0.)*exp(-h*5.); c=mix(c,vec3(.86,.93,.97)*(uAmbSky*.55+uKeyCol*(.12+.72*sh)+uFlash),we); } c=mix(c,vec3(2.2,.62,.10)*(1.3+2.6*d.x)*exp(-h*1.6),max(vC.a,0.)); float a=1.-exp(-dd*st*ds); L+=T*a*c; T*=1.-a; if(T<.02) break; } t+=st; }
          float al=1.-T; vec4 f=fogAt(C+vec3(0.,H*.3,0.)); L=mix(L,f.rgb*al,f.a*.6); o=vec4(L,al);`,
      }); this.meshF = R.addFx(g, m, { order: 22 }); }
    // --- brands: light left in the ground, drawn onto whatever the box contains
    { const cap = this.capB = 28, src = new THREE.BoxGeometry(2, 2, 2), g = this.gB = new THREE.InstancedBufferGeometry(); g.index = src.index; g.setAttribute('position', src.attributes.position); for (const n of ['iA', 'iB', 'iC']) this['b' + n] = dyn(g, n, cap, 4); g.instanceCount = 0;
      const m = R.fx({
        name: 'brand', soft: false, blend: 'add', side: THREE.BackSide, attrs: 'in vec4 iA,iB,iC;', vary: 'flat V vec4 vA,vB,vC;', vert: 'vec3 a=iA.xyz,b=iB.xyz; vec2 d=b.xz-a.xz; float L=length(d); d=L>.01?d/L:vec2(1.,0.); float W=iA.w*2.4; vec3 c=(a+b)*.5; float hh=abs(b.y-a.y)*.5+iC.z; wpos=c+vec3(d.x,0.,d.y)*position.x*(L*.5+W)+vec3(-d.y,0.,d.x)*position.z*W+vec3(0.,position.y*hh,0.); vA=iA; vB=iB; vC=iC;',
        frag: /* glsl */`
          vec3 P=uCam+(vW-uCam)*(sz/vZ); if(sz>900.) discard; float w=vA.w, k=vC.x, sd=vC.y, ty=vB.w; k*=smoothstep(1.6,.5,abs(P.y-landAt(P.xz).r)); if(ty<.5) k*=smoothstep(-.06,-.5,digAt(P.xz).x); if(k<.004) discard; vec2 ab=vB.xz-vA.xz, q=P.xz-vA.xz; float L2=max(dot(ab,ab),1e-4), t=dot(q,ab)/L2, L=sqrt(L2);
          if(ty<.5){ // the light of the blade, deep in the cut
            float s=abs(q.x*ab.y-q.y*ab.x)/L; if(t<0.||t>1.||s>w*2.2) discard; float tp=smoothstep(0.,.1,t)*smoothstep(1.,.75,t); float jit=vnoise(vec2(t*L*.9+sd,uTime*.7))-.5; float ln=exp(-pow((s+jit*.14*w)/(w*.10+.05),2.))*2.6+exp(-pow(s/(w*.42),2.))*.55; float vein=smoothstep(.09,.0,abs(vnoise(P.xz*1.7+sd+P.y)-.5))*smoothstep(w*1.6,w*.2,s); float pu=.7+.3*sin(uTime*3.-t*L*.35); o=vec4((vec3(.62,.30,1.55)*ln+vec3(.9,.6,1.7)*vein*.8)*tp*k*pu,0.); }
          else if(ty>1.5){ // the fern that lightning burns into turf: every arm forks again and again
            float r=length(q)/w; if(r>1.) discard; k*=smoothstep(.42,.04,P.y-landAt(P.xz).r); float a=atan(q.y,q.x)/6.2832+.5, wob=(vnoise(P.xz*1.3+sd)-.5)*.22+(vnoise(P.xz*4.1+sd)-.5)*.07; float u=(a+wob*min(1.,r*1.6))*6.+sd, id=floor(u), f=fract(u)-.5, len=.55+.45*h21(vec2(id,sd)); f=abs(f)-.23*smoothstep(.12,.62,r); f=abs(f)-.115*smoothstep(.34,.80,r); f=abs(f)-.055*smoothstep(.56,.95,r);
            float d=abs(f)*6.2832*r*w/6., wd=mix(.075,.018,smoothstep(.0,.8,r)), ln=smoothstep(wd+fwidth(d),.0,d)*smoothstep(len,len*.72,r); float hot=k*(1.3-r*.55); vec3 c=mix(vec3(.75,.12,.02),vec3(2.4,.95,.25),smoothstep(.2,.62,hot)); c=mix(c,vec3(2.,2.4,3.6),smoothstep(.72,1.,hot)); o=vec4(c*ln*smoothstep(.0,.35,hot)*(.8+.2*sin(uTime*23.+r*30.)),0.); }
          else { // molten: white in the middle while it is hot, dull red in the cracks as it cools
            float r=length(q)/w; if(r>2.2) discard; float n=vnoise(P.xz*.9+sd)*.6+vnoise(P.xz*2.7+sd)*.4, cr=smoothstep(.16,.0,abs(n-.5)), heat=k*(1.25-r*.75-n*.35); float a=smoothstep(.0,.6,heat); vec3 c=mix(vec3(.9,.10,.02),vec3(2.2,.75,.14),smoothstep(.15,.6,heat)); c=mix(c,vec3(3.6,2.5,1.4),smoothstep(.62,1.05,heat)); float crust=mix(1.,.12+cr*1.3,smoothstep(.95,.35,k)); o=vec4(c*a*crust*(.86+.14*sin(uTime*5.+n*20.)),0.); }`,
      }); this.meshB = R.addFx(g, m, { order: -20 }); }
  }
  /** Light left behind: along a cut (`b` given) or in a crater. */
  brand(a, b, w, o = {}) { const m = { a: a.clone(), b: (b || a).clone(), w, type: b ? 0 : 1, life: 12, age: 0, k: 1, h: 6, seed: rand() * 50, ...o }; this.marks.push(m); if (this.marks.length > this.capB) this.marks.shift(); return m; }
  /** A clean straight ray that fades: the Riftblade's reach. */
  ribbonShot(a, b, col, w = 0.12) { this.bolt(a, b, { w, col, life: 0.32, branches: 0, jag: 0.004, flick: false }); }
  // --- lightning ------------------------------------------------------------------------------------
  /** Midpoint-displaced bolt with branches. */
  bolt(a, b, o = {}) {
    const { w = 0.05, col = V3(0.45, 0.65, 1.6), life = 0.24, branches = 4, jag = 0.16, flick = true } = o; let pts = [a.clone(), b.clone()]; const L = a.distanceTo(b), n = clamp(Math.ceil(Math.log2(L / 0.5)), 2, 6); let amp = L * jag;
    for (let i = 0; i < n; i++) { const q = [pts[0]]; for (let j = 0; j + 1 < pts.length; j++) { const m = pts[j].clone().lerp(pts[j + 1], 0.35 + rand() * 0.3); m.x += (rand() - 0.5) * amp; m.y += (rand() - 0.5) * amp * 0.8; m.z += (rand() - 0.5) * amp; q.push(m, pts[j + 1]); } pts = q; amp *= 0.52; }
    this.bolts.push({ pts, w, col, life, age: 0, flick }); const d = V3().subVectors(b, a).normalize(); for (let i = 0; i < branches; i++) { const s = pts[1 + (rand() * (pts.length - 2) | 0)], e = s.clone().addScaledVector(d, L * (0.08 + rand() * 0.2)).add(V3((rand() - 0.5), (rand() - 0.5), (rand() - 0.5)).multiplyScalar(L * 0.24)); this.bolt(s, e, { w: w * 0.45, col, life: life * 0.7, branches: 0, jag: 0.22 }); } return pts;
  }
/** A path that wanders the way a leader does: big detours first, small ones on top. */
  channel(a, b, jag, step) { let pts = [a.clone(), b.clone()]; const L = a.distanceTo(b), n = clamp(Math.ceil(Math.log2(L / step)), 1, 7); let amp = L * jag; for (let i = 0; i < n; i++) { const q = [pts[0]]; for (let j = 0; j + 1 < pts.length; j++) { const m = pts[j].clone().lerp(pts[j + 1], 0.38 + rand() * 0.24); m.x += (rand() - 0.5) * amp; m.y += (rand() - 0.5) * amp * 0.7; m.z += (rand() - 0.5) * amp; q.push(m, pts[j + 1]); } pts = q; amp *= 0.6; } return pts; }
  /** Kinks as small as the eye can see from here: near the magus a channel is a crooked thread, not a straight beam. */
  fine(pts, most = 260) {
    const c = this.R.cam.position, out = [pts[0]]; let left = most; const go = (a, b, lv) => { const L = a.distanceTo(b), d = Math.max(3, Math.hypot((a.x + b.x) / 2 - c.x, (a.y + b.y) / 2 - c.y, (a.z + b.z) / 2 - c.z)); if (lv > 4 || left <= 0 || L < Math.max(0.22, d * 0.045)) { out.push(b); return; } left--; const m = a.clone().lerp(b, 0.36 + rand() * 0.28), j = L * 0.34; m.x += (rand() - 0.5) * j; m.y += (rand() - 0.5) * j * 0.5; m.z += (rand() - 0.5) * j; go(a, m, lv + 1); go(m, b, lv + 1); };
    for (let i = 0; i + 1 < pts.length; i++) go(pts[i], pts[i + 1], 0); return out;
  }
  /** Lightning as it happens: a faint leader gropes its way down and forks, touches, and then the channel burns white several times. */
  lightning(a, b, o = {}) {
    const { w = 0.14, col = V3(0.60, 0.76, 1.6), lead = clamp(a.distanceTo(b) / 1700, 0.04, 0.2), forks = 9, pulses = 3, jag = 0.15, hold = 0.32, light = 1, onHit = null, step } = o, L = a.distanceTo(b), segs = [], st = step || clamp(L / 90, 0.35, 4), dir = V3().subVectors(b, a).normalize();
    const lay = (pts, w0, w1, s0, s1, br) => { const N = pts.length - 1; for (let i = 0; i < N; i++) segs.push({ a: pts[i], b: pts[i + 1], w0: lerp(w0, w1, i / N), w1: lerp(w0, w1, (i + 1) / N), s: lerp(s0, s1, i / N), br }); return pts; };
    const main = lay(this.fine(this.channel(a, b, jag, st)), w, w * 0.8, 0, 1, 0), fork = (from, s, d, len, ww, lv) => { const ax = V3(rand() - 0.5, rand() - 0.5, rand() - 0.5).cross(d).normalize(), e = d.clone().applyAxisAngle(ax, 0.3 + rand() * 0.65), pts = lay(lv < 2 ? this.fine(this.channel(from, from.clone().addScaledVector(e, len), 0.18, st * 1.3), 36) : this.channel(from, from.clone().addScaledVector(e, len), 0.18, st * 1.3), ww, ww * 0.25, s, Math.min(1, s + len / L * 1.1), lv); if (lv < 2) for (let i = 0; i < 3 - lv; i++) if (rand() < 0.75) fork(pts[1 + rand() * (pts.length - 2) | 0], s + len / L * 0.4, e, len * (0.3 + rand() * 0.35), ww * 0.5, lv + 1); };
    for (let i = 0; i < forks; i++) { const u = 0.06 + 0.8 * (i + rand()) / forks; fork(main[Math.max(1, u * (main.length - 1) | 0)], u, dir, L * (0.10 + rand() * 0.26) * (1.1 - u * 0.5), w * (0.3 + rand() * 0.25), 0 + 1); }
    const P = []; let t = 0; for (let i = 0; i < pulses; i++) { P.push([t, i ? 0.45 + rand() * 0.5 : 1]); t += 0.045 + rand() * 0.075; } const Z = { segs, main, col, lead, P, end: lead + t + hold, hold, age: 0, light, onHit, hit: false, w, k: 0, tall: L > 60, b: b.clone() }; this.storms.push(Z); return Z;
  }
  burn(Z, dt, seg) {
    const S = this.sim, eye = this.R.cam.position, thick = 0.0042 * (1 + Z.w * 1.6), cap = e => thick * Math.max(2, Math.hypot(e.a.x - eye.x, e.a.y - eye.y, e.a.z - eye.z)); Z.age += dt; const t = Z.age - Z.lead, dim = V3(0.55, 0.5, 1.2), warm = V3(1.0, 0.45, 0.75); if (t < 0) { const u = Z.age / Z.lead; for (const e of Z.segs) if (e.s < u) { const tip = clamp(1 - (u - e.s) * 7); seg(e.a, e.b, Math.min(e.w0 * 0.3, cap(e)), Math.min(e.w1 * 0.3, cap(e)), dim, 0.10 + tip * 0.9); }
      if (Z.tall && u > 0.62 && !Z.met) { Z.met = true; for (let i = 0; i < 4; i++) { const r = i ? 1.5 + rand() * 7 : 0, t2 = rand() * TAU, q = V3(Z.b.x + Math.cos(t2) * r, 0, Z.b.z + Math.sin(t2) * r); q.y = i ? S.terrain.height(q.x, q.z) : Z.b.y; this.bolt(q, q.clone().add(V3((rand() - 0.5) * 1.2, (i ? 1 : 3) + rand() * 2.5, (rand() - 0.5) * 1.2)), { w: 0.02, col: Z.col, life: 0.14, branches: 1, jag: 0.22 }); } } Z.k = 0; return true; } // the ground reaches up to meet it
    if (!Z.hit && S.fields.list.length && S.fields.timeAt(Z.b) < 0.3) { // it came down where time stands still: it hangs there, lit, until time goes on
      if (S.clock.rate < 0) return false; if (!Z.kept) { Z.kept = true; const N = this.storms.filter(q => q.kept); if (N.length > 14) N[0].drop = true; } if (Z.drop) return false; Z.age = Z.lead; Z.wait = (Z.wait || 0) + dt; const pulse = 0.80 + 0.10 * Math.sin(Z.wait * 3 + Z.b.x) + 0.10 * rand(), first = Math.exp(-Z.wait / 0.12); for (const e of Z.segs) { const m = cap(e) * (e.br ? 0.6 : 1.05), k = (e.br ? 0.42 : 0.78) * pulse + first * 0.4; seg(e.a, e.b, Math.min(m, e.w0), Math.min(m, e.w1), Z.col, k); if (!e.br) seg(e.a, e.b, Math.min(m, e.w0) * 5, Math.min(m, e.w1) * 5, Z.col, 0.05 * pulse); }
      const N = Z.main.length - 1; for (const u of [1, 0.94]) S.R.light(Z.main[N * u | 0], 30, 7 * pulse, 9 * pulse, 15 * pulse); return true; }
    if (!Z.hit) { Z.hit = true; Z.onHit?.(Z); } let f = 0, first = Math.exp(-t / 0.05); for (const [s, k] of Z.P) if (t >= s) f += k * Math.exp(-(t - s) / 0.03); f = Math.min(1.25, f + 0.2 * Math.exp(-t / 0.22)); const after = clamp(1 - t / (Z.end - Z.lead)); Z.k = f; if (Z.tall) { S.sky.flash = Math.max(S.sky.flash, Math.min(0.95, f * (0.35 + 0.4 * Z.light))); this.R.quick = 1; }
    for (const e of Z.segs) { const k = e.br ? Math.max(first, f * 0.42) * (e.br > 1 ? 0.5 : 0.8) : f; if (k < 0.02) { if (!e.br && after > 0) { const m = cap(e) * 0.5; seg(e.a, e.b, Math.min(m, e.w0 * 0.16), Math.min(m, e.w1 * 0.16), warm, after * after * 0.35); } continue; } const g = 0.7 + 0.6 * k, m = cap(e) * (e.br ? 0.55 : 1) * g, a0 = Math.min(m, e.w0 * g), a1 = Math.min(m, e.w1 * g); seg(e.a, e.b, a0, a1, Z.col, k); if (!e.br && k > 0.15) seg(e.a, e.b, a0 * 4.5, a1 * 4.5, Z.col, k * 0.06); }
    if (Z.light && f > 0.05) { const N = Z.main.length - 1; for (const u of [1, 0.93, 0.8]) { const p = Z.main[N * u | 0]; S.R.light(p, 34 + Z.w * 60, 17 * f * Z.light, 21 * f * Z.light, 32 * f * Z.light); } } return Z.age < Z.end;
  }
  /** A thread of air that lets itself be carried, sometimes turning a loop. Drawn as a brush would draw wind. */
  trail(p, o = {}) { if (this.trails.length > (this.sim.mobile ? 34 : 60)) return null; const T = { pts: [p.clone()], v: o.v?.clone() || V3(), life: o.life || 1.5, age: 0, w: o.w || 0.05, k: o.k || 0.5, col: o.col || V3(0.9, 1.0, 0.94), loop: rand() < (o.loops ?? 0.45) ? 0.25 + rand() * 0.4 : 9, turn: rand() < 0.5 ? 1 : -1, n: o.n || 26, carry: o.carry ?? 0.8, spin: rand() * TAU, t: 0 }; this.trails.push(T); return T; }
  blow(T, dt, seg) {
    const S = this.sim, F = S.fields; if (F.list.length) dt *= Math.max(0.02, F.timeAt(T.pts[0])); for (let i = Math.ceil(dt / 0.012) - 1, h = dt / (i + 1); i >= 0; i--) this.drift(T, h, S, F);
    const u = T.age / T.life, N = T.pts.length - 1, k = T.k * smooth(0, 0.18, u) * smooth(1, 0.62, u); for (let i = 0; i < N; i++) { const a = i / N, b = (i + 1) / N; seg(T.pts[i], T.pts[i + 1], T.w * Math.sin(Math.PI * Math.min(1, a + 0.06)) + 0.002, T.w * Math.sin(Math.PI * Math.min(1, b + 0.06)) + 0.002, T.col, -k * (1 - a * 0.7)); } return T.age < T.life;
  }
  drift(T, dt, S, F) {
    T.age += dt; const u = T.age / T.life, h = T.pts[0], w = this._tw ||= V3(); if (T.at) h.copy(T.at(T.age)); else { F.windAt(h, w); T.v.lerp(w, 1 - Math.exp(-dt * 7 * T.carry)); const sp = T.v.length(); let vx = T.v.x, vy = T.v.y, vz = T.v.z; T.spin += dt * 3; if (u > T.loop && u < T.loop + 0.34) { const a = (u - T.loop) / 0.34 * TAU * T.turn, c = Math.cos(a), s = Math.sin(a), l = Math.hypot(vx, vz) || 1; vy = vy * c + l * s; vx *= c; vz *= c; } vy += Math.sin(T.spin) * sp * 0.10; h.x += vx * dt; h.y += vy * dt; h.z += vz * dt; const g = S.terrain.height(h.x, h.z) + 0.4; if (h.y < g) h.y = g; }
    T.t += dt; if (T.t > 0.022 || T.pts.length < 3) { T.t = 0; T.pts.splice(1, 0, h.clone()); if (T.pts.length > T.n) T.pts.pop(); }
  }
  disc(type, p, n, size, o = {}) { const d = { type, p: p.clone(), n: n.clone().normalize(), up: o.up?.clone() || null, size, life: 1, age: 0, k: 1, col: V3(1, 1, 1), roll: 0, grow: 0, spin: 0, fade: 0.3, ...o }; this.discs.push(d); return d; }
  shell(type, p, r, o = {}) { const s = { type, p: p.clone(), r, k: 1, age: 0, life: Infinity, ...o }; this.shells.push(s); return s; }
  /** Light lying on the land where a power reaches: no line, no glass, only the ground, the trees and whoever stands there. `field` ties it to a field, and then it soon sinks to a glimmer. */
  pool(p, r, col, o = {}) { const q = { p: p.clone(), r, col: col.clone(), k: 1, age: 0, low: 1, ...o }; this.pools.push(q); return q; }
  drop(x) { if (x) x.dead = true; }
  shock(p, size, col, life = 0.6) { this.disc(DISC.SHOCK, p.clone().add(V3(0, 0.15, 0)), V3(0, 1, 0), size, { life, col }); }
  /** A ripple across the whole picture, centred on a point in the world. */
  ripple(p, k = 0.03, sp = 1.6) { this.wave = { p: p.clone(), r: 0.02, k, sp }; }

  // --- per frame ------------------------------------------------------------------------------------
  update(dt) {
    const S = this.sim, R = this.R, cam = R.cam; let n = 0; const A = this.rA.array, B = this.rB.array, C = this.rC.array;
    const seg = (a, b, w0, w1, c, k) => { if (n >= this.capR) return; const i = n++ * 4; A[i] = a.x; A[i + 1] = a.y; A[i + 2] = a.z; A[i + 3] = w0; B[i] = b.x; B[i + 1] = b.y; B[i + 2] = b.z; B[i + 3] = w1; C[i] = c.x; C[i + 1] = c.y; C[i + 2] = c.z; C[i + 3] = k; };
    for (const b of this.bolts) { b.age += dt; const t = b.age / b.life, k = (1 - t) * (b.flick && rand() < 0.25 ? 0.4 : 1); const N = b.pts.length - 1; for (let i = 0; i < N; i++) seg(b.pts[i], b.pts[i + 1], b.w * (1 - 0.55 * i / N), b.w * (1 - 0.55 * (i + 1) / N), b.col, k); } this.bolts = this.bolts.filter(b => b.age < b.life); this.storms = this.storms.filter(Z => this.burn(Z, dt, seg)); this.trails = this.trails.filter(T => this.blow(T, dt, seg)); this.seg = seg; for (const f of this.ribbons || []) f(seg); this.gR.instanceCount = n; for (const a of [this.rA, this.rB, this.rC]) a.needsUpdate = true; this.meshR.visible = n > 0;
    // discs
    const x = V3(), y = V3(), put = (a, i, X, Y, Z, W) => { const o = i * 4; a.array[o] = X; a.array[o + 1] = Y; a.array[o + 2] = Z; a.array[o + 3] = W; }; let d = 0;
    const drawDisc = (D, k, ag) => { if (d >= this.capD) return; const nr = D.n; x.copy(D.up || (Math.abs(nr.y) > 0.9 ? V3(0, 0, 1) : V3(0, 1, 0))); x.cross(nr).normalize(); y.crossVectors(nr, x); const c = Math.cos(D.roll), s = Math.sin(D.roll), X = x.clone().multiplyScalar(c).addScaledVector(y, s), Y = y.clone().multiplyScalar(c).addScaledVector(x, -s); put(this.diA, d, D.p.x, D.p.y, D.p.z, D.size); put(this.diB, d, X.x, X.y, X.z, D.type); put(this.diC, d, Y.x, Y.y, Y.z, k); put(this.diD, d, D.col.x, D.col.y, D.col.z, ag); d++; };
    for (const D of this.discs) { D.age += dt; D.roll += D.spin * dt; D.size += D.grow * dt; if (D.v) D.p.addScaledVector(D.v, dt); D.onStep?.(D, dt); if (D.age > D.life) D.dead = true; const k = D.k * clamp(D.age / 0.08) * (D.life === Infinity ? 1 : clamp((D.life - D.age) / D.fade)); drawDisc(D, k, D.type === DISC.SHOCK ? D.age / D.life : D.age); } this.discs = this.discs.filter(D => !D.dead);
    this.gD.instanceCount = d; for (const a of [this.diA, this.diB, this.diC, this.diD]) a.needsUpdate = true; this.meshD.visible = d > 0;
    let bn = 0; for (const m of this.marks) { const rate = S.clock.rate; if (rate < 0) { m.age += dt * rate; if (m.age < 0) m.dead = true; } else m.age += dt * rate; const k = m.k * clamp(m.age / 0.05) * Math.pow(clamp(1 - m.age / m.life), m.type ? 1.1 : 1.6); if (m.age > m.life) m.dead = true; if (k > 0.004 && bn < this.capB) { put(this.biA, bn, m.a.x, m.a.y, m.a.z, m.w); put(this.biB, bn, m.b.x, m.b.y, m.b.z, m.type); put(this.biC, bn, k, m.seed, m.h, 0); bn++; } } this.marks = this.marks.filter(m => !m.dead); this.gB.instanceCount = bn; for (const a of [this.biA, this.biB, this.biC]) a.needsUpdate = true; this.meshB.visible = bn > 0;
    // shells and lenses
    let s = 0, l = 0; const pv = V3(); const lens = this.R.u.uLens.value; for (const q of lens) q.set(0, 0, 0, 0); cam.updateMatrixWorld(true); const vp = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorld.clone().invert());
    for (const q of this.shells) { q.age += dt; if (q.field) { q.p.copy(q.field.p); q.k = q.field.k; if (q.type !== SHELL.HOLE && q.field.r) q.r = q.field.r; if (q.field.dead) q.dead = true; } if (q.age > q.life) q.dead = true; if (q.dead || s >= this.capS) continue; const r = q.r * (q.pop ? smooth(0, q.pop, q.age) : 1); put(this.sA, s, q.p.x, q.p.y, q.p.z, r); put(this.sB, s, q.type, q.k, q.age, q.w || 0); s++; if (q.type === SHELL.HOLE && l < 3) { pv.copy(q.p); const dist = pv.distanceTo(cam.position); pv.applyMatrix4(vp); if (pv.z < 1 && Math.abs(pv.x) < 1.6 && Math.abs(pv.y) < 1.6) { R.pComp.uniforms.uLensZ.value[l] = Math.max(0.5, dist - r * 4); lens[l++].set(pv.x * 0.5 + 0.5, pv.y * 0.5 + 0.5, r * q.k / (dist * Math.tan(cam.fov * Math.PI / 360) * 2), q.k); } } } this.shells = this.shells.filter(q => !q.dead); this.gS.instanceCount = s; this.sA.needsUpdate = this.sB.needsUpdate = true; this.meshS.visible = s > 0;
    const PP = R.u.uPoolP.value, PC = R.u.uPoolC.value; let o = 0; for (const q of this.pools) { q.age += dt; if (q.field) { q.p.copy(q.field.p); q.r = q.field.r; q.k = q.field.k * lerp(q.low, 1, Math.exp(-q.age * (q.haste || 1.4))); if (q.field.dead) q.dead = true; } if (q.dead || o >= PP.length || q.k < 0.004) continue; PP[o].set(...(this.sim.bend.on ? this.sim.bend.out(q.p) : q.p).toArray(), q.r * smooth(-0.15, 0.3, q.age)); PC[o++].set(q.col.x * q.k, q.col.y * q.k, q.col.z * q.k, 0); } for (; o < PP.length; o++) PP[o].w = 0; this.pools = this.pools.filter(q => !q.dead);
    // funnels
    let f = 0; for (const F of this.funnels) { if (F.f.dead) continue; const k = F.f.k; if (f < 3) { put(this.fA, f, F.f.p.x, F.f.p.y - 0.3, F.f.p.z, F.f.r * 1.15); put(this.fB, f, F.f.param, k * (F.thick ?? 1), F.lean.x, F.lean.z); put(this.fC, f, F.col.x, F.col.y, F.col.z, F.glow); f++; } } this.funnels = this.funnels.filter(F => !F.f.dead); this.gF.instanceCount = f; this.fA.needsUpdate = this.fB.needsUpdate = this.fC.needsUpdate = true; this.meshF.visible = f > 0;
    const cu = R.pComp.uniforms; if (this.wave) { const w = this.wave; w.r += dt * w.sp; const q = w.p.clone().applyMatrix4(vp); if (w.r > 1.6 || q.z > 1) { this.wave = null; cu.uWave.value.set(0, 0, 0, 0); } else cu.uWave.value.set(q.x * 0.5 + 0.5, q.y * 0.5 + 0.5, w.r, w.k * (1 - w.r / 1.6)); }
    this.shake = Math.max(0, this.shake - dt * 1.8); void lerp; void TAU;
  }
}
