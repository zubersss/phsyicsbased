// Trees, bushes and boulders: where they grow, how they bend, burn, fall and grow back.
import { drift, drifting } from '../physics/world.js';
import * as THREE from 'three';
import { V3, TAU, clamp, lin } from '../core/util.js';
import { LAND, EDGE } from './terrain.js';
import { KINDS, ROCK, COLUMN, SINKS, size } from './kinds.js';
import { buildTree, buildRock, buildColumn } from './trees.js';

const PAL = {
  oak: ['#66752a', '#dba032', '#dd6c22', '#a8361c'], aspen: ['#4d8034', '#8fa53a', '#d0b83e', '#e2a03a'], pine: ['#1f4a34', '#2d6440', '#3f7a46', '#557f3c'],
  sapling: ['#2b6a3a', '#43893f', '#5b9a44', '#7aa546'], bush: ['#3f6a28', '#6f8f30', '#c79a34', '#cf5f2a'], snag: ['#333', '#333', '#333', '#333'].map(() => '#3a3030'), elder: ['#3a3030', '#3a3030', '#3a3030', '#3a3030'],
  titan: ['#2f5a34', '#4a7434', '#6c8a34', '#8f9a3c'], cypress: ['#2c4a30', '#46683a', '#6f8440', '#a08a3e'], jungle: ['#1c4a2c', '#2c6430', '#4a7a32', '#8a963c'], treefern: ['#1f5a2c', '#357834', '#56903c', '#86a848'], reeds: ['#4a6a2e', '#6f8a38', '#98a044', '#b49a4c'], brom: ['#2e6a34', '#3f8038', '#5a9440', '#78a848'],
  acacia: ['#41591f', '#5f7228', '#7f8630', '#a0943a'], wind: ['#1f3f2c', '#33582f', '#4c6c34', '#6d7c38'], sage: ['#5a6a52', '#7c8c6c', '#9ca47c', '#b8ac74'], cactus: ['#4a7a40', '#4a7a40', '#4a7a40', '#4a7a40'],
};
const BARK = { oak: ['#4a352e', '#8d6f66'], aspen: ['#a9a6a0', '#e8e2d2'], pine: ['#3d2c28', '#80604c'], sapling: ['#3d2c28', '#6b5040'], bush: ['#3a2c24', '#5c4636'], snag: ['#2a2020', '#6f5146'], elder: ['#2e2422', '#6a5448'],
  titan: ['#3a1e18', '#a8644a'], cypress: ['#3c2f28', '#9a8068'], jungle: ['#3a2a20', '#94714e'], treefern: ['#2a1c14', '#6a4a30'], reeds: ['#4a3a20', '#7a5a30'], brom: ['#3a5a2a', '#5a7a3a'], acacia: ['#3a2a22', '#8a6a50'], wind: ['#4a3c34', '#a89480'], sage: ['#4a3c30', '#7c6850'], cactus: ['#2f5c34', '#86a854'] };
const LODD = { oak: [34, 95], aspen: [30, 85], pine: [36, 105], snag: [30, 90], sapling: [18, 50], bush: [20, 55], elder: [90, 200], titan: [42, 120], cypress: [34, 95], jungle: [32, 85], treefern: [22, 60], reeds: [14, 36], brom: [11, 26], acacia: [36, 110], wind: [36, 105], cactus: [20, 60], sage: [15, 42] };
/** How far small things stay in the picture, set against the phone's. On ultra nothing you could still make out at 200 m may be missing. */
const KEEN = { low: 0.9, phone: 1.35, medium: 1.35, high: 1.8, ultra: 2.2 };
const FARCUT = { sapling: 110, bush: 130, sage: 100, cactus: 130, reeds: 95, brom: 60, treefern: 240 };
const TALL = { bush: 1.3, sapling: 2.2, titan: 28, cypress: 20, jungle: 20, treefern: 4.4, reeds: 1.9, brom: 1, acacia: 8, wind: 9, cactus: 1.2, sage: 1 }, FLEX = { elder: 0.12, aspen: 1.25, snag: 0.35, titan: 0.4, cypress: 0.6, jungle: 0.7, wind: 0.8, cactus: 0.05, reeds: 1.6 };
/** How far trees are drawn as trees; beyond that the far forest stands in for them. */
const REACH = { low: 280, phone: 430, medium: 430, high: 440, ultra: 480 };
const LINE = LAND / 25, BL = 50, BN = LAND / BL; // the planted land comes in squares of 25 m and is brought in by squares of 50
const WOOD = { aspen: 1, snag: 2, elder: 2, pine: 3, sapling: 3, cactus: 4, titan: 5, cypress: 5, jungle: 5 };
/** How burnt and how bare, in one number: a tree is told to the graphics chip in sixteen, and all of them are taken. */
/** How burnt, how bare, and how much snow it brought along from where it grew (nothing said: as much as lies here). */
export const foliage = (burn, bare, cold) => (burn || 0) + (bare > 0 ? 2 * Math.min(16, Math.round(bare * 16)) : 0) + (cold === undefined ? 0 : 64 * (1 + Math.round(cold * 7)));
/** How firmly leaves sit. Needles and fronds hold on, aspen lets go at a breath. */
const CLING = { aspen: 0.7, oak: 1, pine: 3.4, wind: 3, cypress: 2.4, titan: 2, jungle: 1.5, treefern: 1.8, acacia: 1.3 };
const _s = new THREE.Vector3();
/** Plants too small to be bodies: they bend and burn but never block. */
export const SOFT = new Set(['bush', 'sapling', 'sage', 'cactus', 'reeds', 'brom']);

const VERT = /* glsl */`
  mat3 rs=mat3(iA.xyz,iB.xyz,iC.xyz); vec3 base=vec3(iA.w,iB.w,iC.w); vec3 lp=position; vec4 T=iT; { float kc=floor(T.y/64.); T.y-=kc*64.; vHue=T.x+2.*kc; } vBurn=mod(T.y,2.); float bare=floor(T.y*.5+.001)/16.; vD=aD; vUv2=uv; vL=position;
  wpos=lp*rs+base; float scl=length(iB.xyz); wnor=normalize(normal*rs);
  vec3 upv=normalize(vec3(iA.y,iB.y,iC.y)); float stand=smoothstep(.6,.95,upv.y);
  vec3 w=windAt(base+vec3(0,uTall*.55*scl,0)); float tl=timeAt(base+vec3(0,2,0)); vec4 ac=accelAt(base+vec3(0,uTall*.5*scl,0));
  float h=aD.x, sp=length(w); vec3 bend=w*(.010+.004*sin(tl*(1.1+T.z)+T.z*40.))*uFlex+vec3(ac.x,0.,ac.z)*.02*uFlex; float bl=length(bend); bend*=min(1.,.5/max(bl,1e-3));
  float lf=step(.5,aD.w); if(lf>.5) vD.y=length(normal); bool shorn=lf>.5&&bare>.01&&fract(aD.y*7.137+aD.z*3.71+aD.x*11.3+T.z*5.)<bare*1.02; float am=min(sp*.012+.012,.34);
  wpos+=stand*bend*h*h*uTall*scl*.55; wpos.y-=stand*dot(bend,bend)*h*h*uTall*.22*min(1.,scl);
  vec3 fl=vec3(sin(tl*(2.6+T.z)+aD.y*3.+wpos.x*.6),sin(tl*3.3+aD.y*5.),cos(tl*(2.2+T.z)+aD.y*4.+wpos.z*.6));
  wpos+=fl*am*(lf*1.15+aD.y*.02*(1.-lf)*step(.5,aD.y))*(.35+h)*min(1.,uTall*.2)*min(1.,scl*2.)*stand;
  // boughs carry their own weight: more of it and they hang, less and they rise
  { vec2 out2=wpos.xz-base.xz; wpos.y+=stand*(clamp(ac.y*.030,-1.,0.)*.42+(1.-ac.w)*.10)*min(dot(out2,out2)/max(uTall*scl*.42,.6),uTall*scl*.34)*step(1.5,uTall); }
  wpos.y+=lf*max(ac.y,-8.)*.03*h; if(shorn) wpos=base;`; // a cluster of leaves the wind has taken is folded away to nothing

// Pieces of a cut tree: every fragment outside the cutting planes is dropped, and where the eye then looks
// into the hollow mesh, the cut face itself is worked out and drawn there: rings, sapwood and all.
const CUT_VARY = 'V vec3 vLp; flat V float vIx; flat V vec3 vRa,vRb,vRc,vB;', CUT_VERT = VERT.replace('smoothstep(.6,.95,upv.y)', '0.') + 'vIx=iT.w; vLp=lp*scl; vRa=normalize(iA.xyz); vRb=normalize(iB.xyz); vRc=normalize(iC.xyz); vB=base;';
// Where wood was torn and not cut, the plane is only where the break runs on average: splinters stand up from it, along the grain.
const JAG = p => `ja*((vnoise(${p}.xz*jk*1.9+jo.x)-.5)*1.3+pow(vnoise(${p}.xz*jk*6.1+jo.x*1.7),3.)*1.5-.22)`, JAG0 = 'vec4 jo=texelFetch(tCut,ivec2(11,int(vIx+.5)),0); int jp=int(jo.z), jn=int(jo.w); float ja=fract(jo.z)*2., jk=1./max(jo.y,.05);';
// Every piece is drawn as its whole tree, so most of the cards of leaves it draws belong to another piece. They are told by their middle (aC) and folded away before a single point of them is filled; and one that lies all on the right side is not asked again, point by point.
const CARD_VERT = `{ int cj=int(iT.w+.5); vec4 cg=texelFetch(tCut,ivec2(11,cj),0); vec3 cm=aC.xyz*scl; float cr=aC.w*scl+fract(cg.z)*3., ci=1e6; for(int i=0;i<11;i++){ vec4 cp=texelFetch(tCut,ivec2(i,cj),0); if(cp.w<-1e5) break; ci=min(ci,dot(cp.xyz,cm)-cp.w); } if(ci<-cr) wpos=base; else if(ci>cr) vIx=-1.; }`;
const CUT_ALPHA = `if(vIx>-.5){ ${JAG0} float jh=ja>.02?${JAG('vLp')}:0.; for(int i=0;i<11;i++){ vec4 cp=texelFetch(tCut,ivec2(i,int(vIx+.5)),0); if(cp.w<-1e5) break; if(dot(cp.xyz,vLp)-cp.w+jh*float(((jp>>i)&1)-((jn>>i)&1))<0.) discard; } }`;
const CUT_FACE = /* glsl */`
  // how round the limb is here, and which way it runs: a cut face lies inside the wood, never in the air in front of it
  vec3 px=dFdx(vW),py=dFdy(vW),on=normalize(vN),nx=dFdx(on),ny=dFdy(on),cc=dot(nx,nx)>dot(ny,ny)?nx:ny; float ar=dot(cross(px,py),on), cu=(dot(cross(nx,py),on)+dot(cross(px,ny),on))/(abs(ar)>1e-12?ar:1e-12);
  gl_FragDepth=gl_FragCoord.z; if(!gl_FrontFacing){ vec3 e=uCam-vB, C=vRa*e.x+vRb*e.y+vRc*e.z; float te=0., torn=0.; vec3 pn=vec3(0); ${JAG0} for(int i=0;i<11;i++){ vec4 cp=texelFetch(tCut,ivec2(i,int(vIx+.5)),0); if(cp.w<-1e5) break; float a=dot(cp.xyz,C)-cp.w, b=dot(cp.xyz,vLp)-cp.w; float sg=ja>.02?float(((jp>>i)&1)-((jn>>i)&1)):0.; if(sg==0.){ if(a<0.&&b>=0.){ float t=a/(a-b); if(t>te){ te=t; pn=cp.xyz; torn=0.; } } } else { float t=clamp(a/(a-b),0.,1.); vec3 J; for(int k=0;k<4;k++){ J=C+(vLp-C)*t; float o=sg*${JAG('J')}; t=mix(t,clamp((a+o)/(a-b),0.,1.),.8); } if(a<0.&&t>te){ te=t; torn=1.; J=C+(vLp-C)*t; float e0=.05/jk, h0=${JAG('J')}; vec3 Jx=J+vec3(e0,0,0), Jz=J+vec3(0,0,e0); pn=normalize(cp.xyz+sg*vec3(${JAG('Jx')}-h0,0.,${JAG('Jz')}-h0)/e0*.7); } } }
    vec3 H=C+(vLp-C)*te, wH=uCam+(vW-uCam)*te; if(te>0.&&abs(cu)>.25){ float rr=1./abs(cu); vec3 ax=px*dot(ny,cc)-py*dot(nx,cc), qq=wH-vW+on*rr; if(dot(ax,ax)>0.){ ax=normalize(ax); qq-=ax*dot(qq,ax); if(length(qq)>rr*1.25+.02) te=0.; } }
    if(te>0.){ vec4 q=uVP*vec4(wH,1.); gl_FragDepth=clamp(q.z/q.w*.5+.5,0.,1.); N=-vec3(dot(vRa,pn),dot(vRb,pn),dot(vRc,pn)); vec4 g=texelFetch(tCut,ivec2(11,int(vIx+.5)),0); float ay=clamp(H.y/g.x,0.,.9999)*7.; int k=int(ay); vec4 a0=texelFetch(tCut,ivec2(12+k/2,int(vIx+.5)),0), a1=texelFetch(tCut,ivec2(12+(k+1)/2,int(vIx+.5)),0); vec2 c0=(k&1)==0?a0.xy:a0.zw, c1=((k+1)&1)==0?a1.xy:a1.zw; vec2 rv=H.xz-mix(c0,c1,fract(ay)); float r=length(rv)+(vnoise(rv*5.+3.)-.5)*.05;
      float ring=.5+.5*sin(r*mix(150.,60.,smoothstep(.2,.9,g.y))+vnoise(rv*9.)*2.), gr=vnoise(vec2(atan(rv.y,rv.x)*18.,H.y*3.)); vec3 wd=mix(S(236.,192.,132.),S(198.,138.,82.),ring*.55+gr*.25); wd=mix(S(168.,104.,62.),wd,smoothstep(.0,g.y*.55,r)); if(torn>.5){ float fb=vnoise(rv*jk*17.), f2=vnoise(vec2(atan(rv.y,rv.x)*31.,H.y*5.+r*20.)); wd=mix(S(238.,206.,150.),S(176.,112.,62.),fb*.55+f2*.35); wd=mix(wd,S(120.,70.,42.),smoothstep(g.y*.8,g.y*1.08,r)*.6); ao*=.6+.4*fb; } albedo=wd*(.86+.2*vnoise3(H*3.)); albedo=mix(albedo,S(30.,22.,20.),smoothstep(.1,.7,vBurn)*.9); gloss=.08; emis=smoothstep(.15,.5,vBurn)*smoothstep(.98,.6,vBurn)*3.*step(.6,vnoise3(H*4.+uTime*.4)); if(emis>0.) albedo=S(255.,96.,20.); }
    else { albedo*=.35; N=-N; } }`;

export class Vegetation {
  constructor(R, terrain, atlas) {
    this.R = R; this.T = terrain; this.burning = new Set(); this.changed = new Set(); this.shorn = new Set();
    const attrs = 'in vec2 aT; in vec4 aD; in vec4 iA,iB,iC,iT;'.replace('in vec2 aT; ', ''), vary = 'V vec4 vD; V vec2 vUv2; V float vHue; V float vBurn; V vec3 vL;';
    const uni = 'uniform float uTall,uFlex; uniform sampler2D tLeaf,tLeafN; uniform vec3 uPal[4]; uniform vec3 uBk[2]; uniform float uKind;';
    const surfs = {}; this.cutU = { tCut: { value: null } };
    const make = (kind, cut) => {
      const u = { tLeaf: { value: atlas }, uPal: { value: PAL[kind].map(h => lin(h)) }, uBk: { value: BARK[kind].map(h => lin(h)) }, uKind: { value: WOOD[kind] || 0 }, uTall: { value: TALL[kind] || 15 }, uFlex: { value: FLEX[kind] || 1 }, ...this.cutU };
      const X = cut ? { attrs, uni: uni + 'uniform sampler2D tCut; uniform mat4 uVP;', vary: vary + CUT_VARY, vert: CUT_VERT, was: 'drift' } : { attrs, uni, vary, vert: VERT, was: 'drift' };
      const wood = R.surface({
        name: cut ? 'cut-bark' : 'bark', ...X, uniforms: u, side: cut ? THREE.DoubleSide : THREE.FrontSide, alpha: cut ? CUT_ALPHA : '', frag: /* glsl */`
          vec4 s=texture(tStroke,vUv2.yx*vec2(.11,.16)), s2=texture(tStroke,vUv2.yx*vec2(.05,.4)); float t=s.r*.65+s2.r*.35; bool big=uKind>4.5; vec2 bu=big?vec2(vUv2.x*.5,vUv2.y*.32):vec2(vUv2.x,vUv2.y*.62);
          Mt m=matU(uKind>.5&&uKind<1.5?L_ASPEN:big?L_REDWOOD:uKind>3.5?L_LEATHER:uKind>2.5?L_PINEBARK:L_OAK,bu); albedo=mix(uBk[0],uBk[1],.36+.42*t)*m.c*1.12; gloss=(1.-m.r)*.7; ao=m.ao*.75+.25;
          if(uKind>.5&&uKind<1.5){ float dk=smoothstep(.16,.02,vD.x)*smoothstep(.35,.6,t); albedo=mix(albedo,S(38.,30.,30.),dk*.8); }
          else if(uKind>3.5&&!big){ vec2 a=(vUv2-.5)*11.; vec2 c=fract(a+.5*step(1.,mod(a.y,2.))*vec2(1,0))-.5; albedo=mix(uBk[0],uBk[1],.25+.6*t+.25*(vHue-.5)); albedo=mix(albedo,S(236.,220.,160.),smoothstep(.16,.06,length(c))*.7); albedo*=.7+.5*smoothstep(1.2,.2,length(vUv2-.5)*2.); }
          N=bump(N,vW,dFdx(bu),dFdy(bu),m.n*1.35);
          vec4 bio=bioAt(vW.xz);
          float moss=smoothstep(.45,.85,vnoise(vW.xz*.8+vL.y*.5)*.6+(m.h-.5)*.35+N.z*-.25+.42*exp(-max(vL.y,0.)*(uKind>4.5?.24:.35))+(uKind>4.5?.16*max(N.y,0.):0.))*(bio.x+bio.z)*(1.-step(.5,uKind)*step(uKind,4.5)); albedo=mix(albedo,mix(S(66.,78.,24.),S(142.,150.,40.),s2.a),moss*.9);
          float kc=floor(vHue*.5+.01), sn=max(kc>.5?(kc-1.)/7.:bio.w,stateAt(vW.xz).w)*smoothstep(.35,.75,N.y+s.r*.3-.1); albedo=mix(albedo,S(232.,240.,250.),sn);
          albedo=mix(albedo,S(20.,17.,18.)*(.5+t),smoothstep(0.,.6,vBurn)*.95); float em=smoothstep(.15,.5,vBurn)*smoothstep(.98,.6,vBurn)*smoothstep(.5,.75,vnoise3(vW*2.5+uTime*.5)); albedo=mix(albedo,S(255.,96.,20.),em); emis=em*7.;${cut ? CUT_FACE : ''}`,
      });
      const leaf = R.surface({
        name: cut ? 'cut-leaf' : 'leaf', ...X, ...(cut ? { attrs: attrs + ' in vec4 aC;', vert: CUT_VERT + CARD_VERT } : {}), uniforms: u, side: THREE.DoubleSide, // a crown covers its own shadow many times over, so its shadow asks one question only
        alphaS: `${cut ? CUT_ALPHA : ''}if(texture(tLeaf,vUv2).a<.14+.6*fract(52.98*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))))||vBurn>.35&&h31(floor(vL*3.))<smoothstep(.35,.95,vBurn)) discard;`,
        alpha: /* glsl */`${cut ? CUT_ALPHA : ''}vec4 tx=texture(tLeaf,vUv2); float cut=.45; { vec2 q1=dFdx(vUv2)*2048.,q2=dFdy(vUv2)*2048.; float ml=.5*log2(max(dot(q1,q1),dot(q2,q2))); cut=mix(.45,.27+.26*fract(ign(gl_FragCoord.xy)+LEAFT),clamp(ml*.45-.3,0.,1.)); }
#ifndef SHADOW
float fd=distance(vW,uCam), fk=smoothstep(5.,22.,fd), lf=.5; if(fk>0.&&tx.a>.08){ float lk=1.-smoothstep(70.,150.,fd); lf=mix(vnoise3(vL*4.2+3.),vnoise3(vL*10.5),.35+.3*lk); lf=sat((lf-.5)*2.1+.5); cut+=(lf-.42)*.58*fk; }
#endif
float gone=smoothstep(.35,.95,vBurn); if(tx.a<cut||h31(floor(vL*3.))<gone) discard;
#ifndef SHADOW
{ vec3 fq=cross(dFdx(vW),dFdy(vW)); if(abs(dot(fq,normalize(vW-uCam)))<length(fq)*(.2+.07*fract(ign(gl_FragCoord.xy+17.)+LEAFT))) discard; } // a card of leaves seen edge-on is a splinter: let it dissolve
#endif`,
        frag: /* glsl */`
          float hue0=fract(vHue*.5)*2.; float hu=clamp(hue0+(vD.z-.5)*.36+(tx.g-.5)*.8,0.,1.)*3.; vec3 c=mix(uPal[0],uPal[1],sat(hu)); c=mix(c,uPal[2],sat(hu-1.)); c=mix(c,uPal[3],sat(hu-2.));
          { vec2 ln=texture(tLeafN,vUv2).rg*2.-1.; N=bump(N,vW,dFdx(vUv2),dFdy(vUv2),vec2(ln.x,-ln.y)*(vD.w>1.5?1.15:.8)); } gloss=.34*(1.-tx.b);
          c*=.42+tx.r*.95; c*=mix(1.,1.50-lf*1.02,fk*.9); /* far off, a painted card stands for a whole bough: give it leaves again */ c=mix(c,uBk[0]*.8,tx.b*.9); float dc=length(vW-uCam); if(dc<1.4&&fract(ign(gl_FragCoord.xy)+LEAFT)>dc/1.4) discard;
          ao=vD.y*sat(.42+tx.r*1.15); albedo=c*(.72+.4*vD.x)*(.62+.42*vD.y); trans=.85*(1.-tx.b); if(vD.w>1.5) trans=.35;
          if(vD.w>3.5){ if(tx.g>.9) albedo=(hue0<.45?mix(S(190.,20.,70.),S(255.,90.,120.),tx.r):vHue<.75?mix(S(230.,70.,20.),S(255.,170.,50.),tx.r):mix(S(220.,150.,20.),S(255.,226.,90.),tx.r)); trans=.6; }
          else if(vD.w>2.5){ albedo=mix(S(54.,72.,64.),S(134.,152.,130.),tx.r); trans=.38; }
          vec4 bio=bioAt(vW.xz); float kc=floor(vHue*.5+.01), sn=max(kc>.5?(kc-1.)/7.:bio.w,stateAt(vW.xz).w)*smoothstep(.05,.7,N.y+(tx.r-.5)*.9); albedo=mix(albedo,S(226.,236.,250.),sn*.92); trans*=1.-sn;
          albedo=mix(albedo,S(48.,34.,26.)*tx.r,smoothstep(0.,.4,vBurn)); float em=smoothstep(.05,.3,vBurn)*smoothstep(.95,.5,vBurn)*smoothstep(.45,.7,vnoise3(vW*2.+uTime)); albedo=mix(albedo,S(255.,120.,30.),em); emis=em*6.;`,
      });
      return { wood, leaf };
    }, surfFor = kind => surfs[kind] ||= make(kind, false); this.cutFor = kind => surfs['cut-' + kind] ||= make(kind, true); this.sawn = () => { const s = this.cutFor(Object.keys(surfs)[0]); return [s.wood.main, s.wood.shadow, s.leaf.main, s.leaf.shadow]; }; // for the loading bar: any sort will do, they share their shaders
    this.species = KINDS.map(([kind, seed]) => {
      const g = buildTree(kind, seed), sf = surfFor(kind), cap = kind === 'elder' ? 4 : 1200, sp = { ...g, high: g.H > 4.5, lods: [], sh: [], n: [0, 0, 0] }; // the shade of a high crown is soft: the finest shadow map does without it
      const inst = (geom, buf) => { const q = new THREE.InstancedBufferGeometry(); q.index = geom.index; for (const k in geom.attributes) q.setAttribute(k, geom.attributes[k]);['iA', 'iB', 'iC', 'iT'].forEach((n, i) => q.setAttribute(n, new THREE.InterleavedBufferAttribute(buf, 4, i * 4))); q.instanceCount = 0; return q; };
      const pair = (l, opts, cap2, w = l) => { const buf = new THREE.InstancedInterleavedBuffer(new Float32Array(cap2 * 16), 16).setUsage(THREE.DynamicDrawUsage), gs = [inst(g.wood[w] || g.wood[2], buf)], ms = [R.add(gs[0], sf.wood, opts)]; if (g.leaves && !(opts.cascades?.[0] === 0 && sp.high)) { gs.push(inst(g.leaves[l], buf)); ms.push(R.add(gs[1], sf.leaf, opts)); } const mv = opts.main === false ? null : drifting(gs[0], cap2); if (mv && gs[1]) for (const n of ['iM', 'iW']) gs[1].setAttribute(n, gs[0].attributes[n]); return { buf, gs, ms, cap: cap2, mv, at: [], hot: 0 }; };
      sp.lods = [0, 1, 2].map(l => pair(l, { shadow: false, order: l * 2 }, l === 2 ? cap : 300)); sp.sh = [0, 1, 2].map(c => pair(Math.max(1, c), { main: false, cascades: [c] }, c ? 1200 : 500, c + 1)); // a shadow needs far less of the tree than the eye does
      return sp;
    });
    this.rockSurf = R.surface({
      name: 'rock', attrs: 'in vec4 aD; in vec4 iA,iB,iC,iT;', vary: 'V vec3 vL; V vec4 vT; V vec3 vLn;', side: THREE.FrontSide,
      vert: 'mat3 rs=mat3(iA.xyz,iB.xyz,iC.xyz); float sc=length(vec3(iA.x,iB.x,iC.x)); wpos=position*rs+vec3(iA.w,iB.w,iC.w); vec3 is=vec3(dot(vec3(iA.x,iB.x,iC.x),vec3(iA.x,iB.x,iC.x)),dot(vec3(iA.y,iB.y,iC.y),vec3(iA.y,iB.y,iC.y)),dot(vec3(iA.z,iB.z,iC.z),vec3(iA.z,iB.z,iC.z))); wnor=normalize((normal/is)*rs); vL=position*sqrt(is); vLn=normal; vT=iT;', was: 'drift',
      frag: ROCK_FRAG,
    });
    this.rockTypes = [0, 1, 2, 3, 4, 5, 6, 7, 8].map(i => { const a = i > 5 ? buildColumn(500 + i * 3) : buildRock(100 + i * 7, 3, i > 3 ? 1.15 : 0.72), b = i > 5 ? a : buildRock(100 + i * 7, 1, i > 3 ? 1.15 : 0.72), mk = (g, o, c) => { const buf = new THREE.InstancedInterleavedBuffer(new Float32Array(c * 16), 16).setUsage(THREE.DynamicDrawUsage), q = new THREE.InstancedBufferGeometry(); q.index = g.index; for (const k in g.attributes) q.setAttribute(k, g.attributes[k]);['iA', 'iB', 'iC', 'iT'].forEach((n, j) => q.setAttribute(n, new THREE.InterleavedBufferAttribute(buf, 4, j * 4))); q.instanceCount = 0; return { buf, gs: [q], ms: [R.add(q, this.rockSurf, o)], cap: c, mv: o.main === false ? null : drifting(q, c), at: [], hot: 0 }; }; return { hull: a.hull, geom: a.geom, lods: [mk(a.geom, { shadow: false }, 160), mk(b.geom, { shadow: false }, 400)], sh: [0, 1, 2].map(c => mk(c ? b.geom : a.geom, { main: false, cascades: [c] }, 300)) }; });
    this.haste = { low: 1.6, phone: 1.45, medium: 1.35, high: 1.12, ultra: 1.05 }[R.qname] || 1; this.reach = REACH[R.qname] || 400; this.keen = KEEN[R.qname] || 1; this.grid = new Map(); this.blocks = new Map(); this.away = new Set(); this.fallen = new Set(); this.known = new Map(); this.live = new Set(); this.want = [];
    { const D = terrain.things, n = LINE * LINE, F = this.first = new Uint32Array(n + 1); for (let i = 0; i < n; i++) F[i + 1] = F[i] + D[i * 2] * 256 + D[i * 2 + 1]; this.count = F[n]; }
    const flat = f => [...this.species, ...this.rockTypes].flatMap(f); this.views = flat(s => s.lods); this.shades = [0, 1, 2].map(c => flat(s => [s.sh[c]])); this.order = []; this.turn = 0;
  }
  farcut(kind) { return FARCUT[kind] * this.keen || 900; }
  cell(x, z) { return Math.floor((x + EDGE) / 12) + Math.floor((z + EDGE) / 12) * 300; }
  /** Trees and rocks within r of a point. */
  near(x, z, r, fn) { const c = Math.ceil(r / 12), R = r * r, far = (r + 17) * (r + 17); for (let j = -c; j <= c; j++) for (let i = -c; i <= c; i++) { if ((i * i + j * j) * 144 > far) continue; const l = this.grid.get(this.cell(x + i * 12, z + j * 12)); if (l) for (const t of l) { const a = t.x - x, b = t.z - z; if (a * a + b * b < R) fn(t); } } }
  lift(o) { const l = this.grid.get(this.cell(o.x, o.z)), i = l ? l.indexOf(o) : -1; if (i >= 0) l.splice(i, 1); const b = o.block; if (b) { b.list.splice(b.list.indexOf(o), 1); o.block = null; } this.away.add(o); o.touched = true; this.far?.mark(o); }
  put(o) {
    const k = this.cell(o.x, o.z); if (!this.grid.has(k)) this.grid.set(k, []); this.grid.get(k).push(o); this.away.delete(o); this.fit(o);
    // a second, coarser division for drawing: a block that is out of the picture takes all of its trees with it
    const q = Math.floor((o.x + EDGE) / BL) + Math.floor((o.z + EDGE) / BL) * BN; let b = this.blocks.get(q); if (!b) { this.blocks.set(q, b = { key: q, list: [], lo: [1e9, 1e9, 1e9], hi: [-1e9, -1e9, -1e9], x: 0, y: 0, z: 0, r: 0, d: 0 }); this.order?.push(b); } b.list.push(o); o.block = b;
    [o.cx, o.cy, o.cz].forEach((v, i) => { b.lo[i] = Math.min(b.lo[i], v - o.cr); b.hi[i] = Math.max(b.hi[i], v + o.cr); }); b.x = (b.lo[0] + b.hi[0]) / 2; b.y = (b.lo[1] + b.hi[1]) / 2; b.z = (b.lo[2] + b.hi[2]) / 2; b.r = Math.hypot(b.hi[0] - b.x, b.hi[1] - b.y, b.hi[2] - b.z);
  }
  /** The ball that holds it, sway and all, and its placement laid out the way the graphics chip wants it. */
  fit(t) {
    const e = t.m.elements, a = t.row ||= new Float32Array(16); for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) a[r * 4 + c] = e[c * 4 + r]; a[12] = t.hue ?? 0; a[14] = t.seed;
    if (t.type === 'rock') { t.cx = e[12]; t.cy = e[13]; t.cz = e[14]; t.cr = t.s * 1.5; } else { const h = t.H * 0.5 / t.s; t.cx = e[12] + e[4] * h; t.cy = e[13] + e[5] * h; t.cz = e[14] + e[6] * h; t.cr = Math.max(t.H * 0.62, this.species[t.sp].spread * t.s) + 1.5; t.cut = Math.min(this.farcut(t.kind), this.reach); t.lod ??= LODD[t.kind]; }
  }
  /** Everything standing near the wearer, for whoever wants to go through it all. */
  get items() { return [...this.known.values()].filter(t => t.type === 'tree'); }
  get rocks() { return [...this.known.values()].filter(t => t.type === 'rock'); }
  /** One planted thing by its number. The planted land gives place, kind and size; the rest follows from the number, so it is the same every time. */
  make(id, bx, bz) {
    const D = this.T.things, m = this.count, o = LINE * LINE * 2 + id, x = (bx + D[o] / 256) * 25 - EDGE, z = (bz + D[o + m] / 256) * 25 - EDGE, c = D[o + m * 2], b = D[o + m * 3], hue = D[o + m * 4] / 255, a = D[o + m * 5] / 256 * TAU; let h = Math.imul(id + 1, 0x9e3779b1) >>> 0; const r = (l = 0, k = 1) => { h = Math.imul(h ^ h >>> 15, 0x2c1b3c6d) >>> 0; h = (h ^ h >>> 13) >>> 0; return l + (k - l) * h / 4294967296; }, T = this.T, q = new THREE.Quaternion(), E = new THREE.Euler();
    if (c >= COLUMN) { const H = size(b) + 2.5, S = V3(1.04, H / 2, 1.04), y = T.height(x, z) + H / 2 - 2.5; q.setFromEuler(E.set(r(-0.03, 0.03), a, r(-0.03, 0.03))); return { id, type: 'rock', ty: 6 + c - COLUMN, x, y, z, s: 1.3, m: new THREE.Matrix4().compose(V3(x, y, z), q, S), q, S, alive: true, seed: r(), hue: 1, R: 1.04, H, basalt: true }; }
    if (c >= ROCK) { const s = size(b), S = V3(s * r(0.85, 1.25), s * r(0.75, 1.05), s * r(0.85, 1.25)), y = T.height(x, z) + S.y * (0.5 - SINKS[(c - ROCK) / 6 | 0]) * 0.7; q.setFromEuler(E.set(r(-0.25, 0.25), a, r(-0.25, 0.25))); return { id, type: 'rock', ty: (c - ROCK) % 6, x, y, z, s, m: new THREE.Matrix4().compose(V3(x, y, z), q, S), q, S, alive: true, seed: r(), R: s * 0.85, H: S.y }; }
    const kind = KINDS[c][0], s = size(b), l = kind === 'bush' ? 0 : 0.05, y = T.height(x, z) - 0.06; q.setFromEuler(E.set(r(-l, l), a, r(-l, l))); const w = new THREE.Matrix4().compose(V3(x, y, z), q, V3(s, s, s)), P = this.species[c];
    return { id, type: 'tree', kind, sp: c, x, y, z, s, m: w, hue, burn: 0, seed: r(), alive: true, felled: null, heat: 0, H: P.H * s, R: P.R * s, home: w.clone(), soft: SOFT.has(kind), elder: kind === 'elder' };
  }
  /** Bring in what stands near a point and let go of what is far behind. Whatever has been touched stays as it was left. */
  gather(p, n = 1) {
    const R = this.reach + 60, cx = (p.x + EDGE) / BL, cz = (p.z + EDGE) / BL;
    if (n > 9 || (this.tick0 = (this.tick0 || 0) + 1) % 16 === 0) {
      const c = Math.ceil(R / BL) + 1, W = this.want = []; for (let z = Math.max(0, cz - c | 0); z <= Math.min(BN - 1, cz + c); z++) for (let x = Math.max(0, cx - c | 0); x <= Math.min(BN - 1, cx + c); x++) { const k = z * BN + x, d = Math.hypot(x + 0.5 - cx, z + 0.5 - cz) * BL; if (d < R && !this.live.has(k)) W.push([d, x, z]); } W.sort((a, b) => b[0] - a[0]);
      for (const k of this.live) if (Math.hypot(k % BN + 0.5 - cx, (k / BN | 0) + 0.5 - cz) * BL > R + 60) this.leave(k);
    }
    while (n-- > 0 && this.want.length) { const [, x, z] = this.want.pop(); this.arrive(x, z); }
  }
  arrive(x, z) {
    this.live.add(z * BN + x); for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) { const bx = x * 2 + i, bz = z * 2 + j, k = bz * LINE + bx; for (let id = this.first[k]; id < this.first[k + 1]; id++) if (!this.known.has(id)) { const t = this.make(id, bx, bz); this.known.set(id, t); this.put(t); if (this.hold && !t.soft) this.hold(t); } }
  }
  leave(k) {
    this.live.delete(k); const b = this.blocks.get(k); if (!b) return; b.list = b.list.filter(t => { if (t.touched) { this.far?.mark(t); return true; } this.free?.(t); this.known.delete(t.id); const g = this.grid.get(this.cell(t.x, t.z)), i = g ? g.indexOf(t) : -1; if (i >= 0) g.splice(i, 1); return false; });
    if (!b.list.length) { this.blocks.delete(k); this.order.splice(this.order.indexOf(b), 1); }
  }
  /** Sort everything visible into level-of-detail buffers. */
  update(cam, frustum) {
    const P = this.planes ||= new Float64Array(24); frustum.planes.forEach((p, i) => { P[i * 4] = p.normal.x; P[i * 4 + 1] = p.normal.y; P[i * 4 + 2] = p.normal.z; P[i * 4 + 3] = p.constant; });
    if (this.turn-- <= 0) { this.turn = 12; for (const b of this.order) b.d = Math.hypot(b.x - cam.x, b.z - cam.z) - b.r; this.order.sort((a, b) => a.d - b.d); } // near ones first, so that what they hide need not be painted
    for (const p of this.views) { p.n = p.hot = 0; if (p.at.length) { for (const k of p.at) p.mv.array.fill(0, k, k + 8); p.at.length = 0; } }
    const side = (x, y, z, r) => { let all = true; for (let i = 0; i < 24; i += 4) { const d = P[i] * x + P[i + 1] * y + P[i + 2] * z + P[i + 3]; if (d < -r) return 0; if (d < r) all = false; } return all ? 2 : 1; }, haste = this.haste, away = this.away, veil = this.R.veil, fallen = this.fallen, up = Math.max(0, cam.y - (this.T || this.terrain).height(cam.x, cam.z) - 25);
    const bent = this.R.bend?.on ? this.R.bend : null, show = (t, part) => {
      let dx = t.cx - cam.x, dz = t.cz - cam.z; if (bent) { _s.set(t.cx, t.cy, t.cz); if (!this.R.bentIn(_s, t.cr)) return; dx = _s.x - cam.x; dz = _s.z - cam.z; } const d = Math.sqrt(dx * dx + dz * dz); if (t.type === 'rock') { if (d > (60 + t.s * 260) * this.keen || d > this.reach || part && !side(t.cx, t.cy, t.cz, t.cr) || veil.hides(t.cx, t.cy + t.cr, t.cz, t.cr)) return; this.push(this.rockTypes[t.ty].lods[d < 14 + t.s * 16 ? 0 : 1], t); return; }
      if (d > t.cut || part && !side(t.cx, t.cy, t.cz, t.cr) || veil.hides(t.cx, t.cy + t.cr, t.cz, t.cr * 0.8)) return; const D = Math.sqrt(d * d + up * up) * haste, L = t.lod; this.push(this.species[t.sp].lods[D < L[0] ? 0 : D < L[1] ? 1 : 2], t);
    };
    for (const b of this.order) { const k = side(b.x, b.y, b.z, b.r); if (k && !veil.hides(b.x, b.y + b.r, b.z, b.r)) for (const t of b.list) if (t.alive && !(t.felled && fallen.has(t))) show(t, k < 2); }
    for (const S of [fallen, away]) for (const t of S) if (t.alive) { this.fit(t); show(t, true); } this.send(this.views);
  }
  updateShadow(c, R) {
    const L = this.shades[c]; for (const p of L) p.n = 0; const fallen = this.fallen, low = c > 1 ? 1.5 : 0, cast = t => { if (t.H < low) return; if // far off, what is lower than the grass around it throws no shadow anyone could see
       (t.type === 'rock') { if (R.casts(t.cx, t.cy, t.cz, t.cr)) this.push(this.rockTypes[t.ty].sh[c], t); } else if (R.casts(t.cx, t.cy, t.cz, t.cr - 1, this.species[t.sp].high)) this.push(this.species[t.sp].sh[c], t); };
    for (const b of this.order) if (R.casts(b.x, b.y, b.z, b.r, true)) for (const t of b.list) if (t.alive && !(t.felled && fallen.has(t))) cast(t);
    for (const S of [fallen, this.away]) for (const t of S) if (t.alive) { this.fit(t); cast(t); } this.send(L);
  }
  push(p, t) {
    if (p.n >= p.cap) return; const e = t.m.elements, w = t.row; if (w[3] !== Math.fround(e[12]) || w[7] !== Math.fround(e[13]) || w[0] !== Math.fround(e[0])) this.fit(t); const a = p.buf.array, o = p.n++ * 16; w[13] = foliage(t.burn, t.bare, t.cold); for (let i = 0; i < 16; i++) { const v = w[i]; if (a[o + i] !== v) { a[o + i] = v; p.fresh = true; } } // what is there already need not be sent again
    if (!p.mv || !t.felled && !this.away.has(t)) return; const k = t.was, j = o / 2; if (k && drift(p.mv.array, j, w, 0, k, 0)) { p.hot = j + 8; p.at.push(j); } (t.was ||= new Float32Array(12)).set(w.subarray(0, 12)); // a tree on its way down says where it was a picture ago
  }
  send(L) {
    for (const p of L) { const on = p.n > 0; for (const g of p.gs) g.instanceCount = p.n; for (const m of p.ms) m.visible(on); if (on && p.fresh) { p.fresh = false; p.buf.clearUpdateRanges(); p.buf.addUpdateRange(0, p.n * 16); p.buf.needsUpdate = true; } if (p.mv && (p.hot || p.old)) { p.mv.clearUpdateRanges(); p.mv.addUpdateRange(0, Math.max(p.hot, p.old || 0)); p.mv.needsUpdate = true; } p.old = p.hot; }
  }
  /** Fire creeps up trees; char recovers slowly once the flames are gone. */
  tick(dt, sim) {
    for (const t of this.burning) {
      if (!t.alive) { this.burning.delete(t); this.changed.add(t); continue; } // cut up, swallowed or carried off: no flames where it was
      const e = t.m.elements, x = e[12], z = e[14], wet = sim.ground.get(sim.ground.wet, x, z); t.burn = clamp(t.burn + dt * (wet > 0.45 ? -0.22 : t.kind === 'bush' ? 0.12 : 0.045));
      if (wet > 0.45) sim.note?.('rainfire');
      const h = t.H * clamp(t.burn * 1.6 + 0.1), p = V3(); if (Math.random() < dt * 26) { p.set(e[12] + (Math.random() - 0.5) * 2.4, e[13] + Math.random() * h, e[14] + (Math.random() - 0.5) * 2.4); if (t.felled) p.set(e[12] + e[4] / t.s * Math.random() * t.H, e[13] + e[5] / t.s * Math.random() * t.H, e[14] + e[6] / t.s * Math.random() * t.H); sim.fx.flame(p, 1 + t.H * 0.06); }
      if (!t.felled) sim.ground.ignite(x, z, 0.35 * dt);
      t.lightT = (t.lightT || 0) + dt; if (sim.R) sim.R.light(p.set(x, e[13] + h * 0.6 + 1, z), 13, 9 + Math.sin(t.lightT * 13) * 2, 3.6, 0.8);
      // embers ride the wind to the next tree
      if (Math.random() < dt * 0.55) { const w = sim.fields.windAt(p.set(x, e[13] + 5, z), V3()), a = Math.random() * TAU, d = 3 + Math.random() * 6; this.near(x + Math.cos(a) * d * 0.6 + w.x * 0.8, z + Math.sin(a) * d * 0.6 + w.z * 0.8, 3.2, o => { if (o !== t && o.type === 'tree') this.ignite(o, sim, 0.6); }); }
      if (t.burn >= 1 || t.burn <= 0) { this.burning.delete(t); if (t.burn >= 1) this.changed.add(t); }
    }
    for (const t of this.changed) { if (this.burning.has(t)) continue; if (t.kind === 'snag') { t.burn = 0; this.changed.delete(t); continue; } t.burn = Math.max(0, t.burn - dt * 0.004); if (t.burn === 0) this.changed.delete(t); }
    for (const t of this.shorn) { t.bare = Math.max(0, t.bare - dt * 0.0022); if (!t.bare) this.shorn.delete(t); } // new leaves take some minutes
  }
  /** Take leaves off a tree: k is the share a passing wind would take from an oak. Says how much really came off. */
  shear(t, k, sim) {
    if (t.type !== 'tree' || t.soft || !t.alive || t.kind === 'snag' || t.kind === 'elder' || t.kind === 'cactus') return 0; const was = t.bare || 0, a = Math.min(1 - was, k / (CLING[t.kind] || 1) * (1 - was * 0.45)); if (a <= 0) return 0; t.bare = was + a; if (!this.shorn.has(t)) this.shorn.add(t);
    if ((was * 8 | 0) !== (t.bare * 8 | 0) || !was) { t.touched = true; sim.phys.log(() => { t.bare = was; }); } return a;
  }
  ignite(t, sim, chance = 1) { if (!t.alive || t.burn > 0.05 || t.elder || this.burning.has(t) || Math.random() > chance || sim.ground.get(sim.ground.wet, t.x, t.z) > 0.4 || this.burning.size > 60) return false; t.burn = 0.03; t.touched = true; this.burning.add(t); return true; }
}

export const ROCK_FRAG = /* glsl */`
  vec3 rp=vL+vT.z*7.; vec4 s=texture(tStroke,rp.xz*.24+rp.y*.13); float t=s.r; bool rd=vnoise(vW.xz*1.7+vW.yy*vec2(1.3,-.9))<bioAt(vW.xz).y;
  Mt m=side3(rd?L_SANDSTONE:L_GRANITE,rp,vLn,rd?.34:.42,1.2,N);
  vec4 bio=bioAt(vW.xz); vec4 st=stateAt(vW.xz);
  albedo=mix(S(82.,78.,90.),S(186.,170.,162.),t)*bio.x+mix(mix(S(186.,98.,58.),S(246.,176.,112.),t),mix(S(112.,78.,62.),S(206.,156.,116.),t),smoothstep(60.,130.,vW.z))*bio.y+mix(S(74.,76.,70.),S(170.,150.,122.),t)*bio.z+mix(S(78.,92.,120.),S(156.,172.,198.),t)*bio.w;
  albedo*=m.c*1.08; ao=m.ao*.7+.3; gloss=(1.-m.r)*.8; { vec3 fk=floor(normalize(vLn)*2.2+.5); float ft=h31(fk+floor(vT.z*50.)); albedo*=vec3(.86,.88,.94)+vec3(.30,.24,.14)*ft; }
  float up=N.y+(s.a-.5)*.7; float moss=smoothstep(.45,.8,up+(m.h-.5)*.5)*(bio.x+bio.z); if(vT.x>.5){ albedo=mix(S(40.,34.,44.),S(122.,108.,120.),t*.7+.3*fract(vT.z*17.)); albedo=mix(albedo,S(206.,140.,70.),smoothstep(.75,1.05,up)*.55); moss*=.2; } albedo=mix(albedo,mix(S(58.,72.,26.),S(112.,126.,50.),s.a)*matU(L_TURF,vW.xz*.7).c,moss);
  float kc=floor(vT.y/64.), sn=max(kc>.5?(kc-1.)/7.:bio.w,st.w)*smoothstep(.35,.6,up); albedo=mix(albedo,S(232.,240.,252.),sn);
  float wl=landAt(vW.xz).g; float wet=max(st.z*.8,smoothstep(.25,.0,vW.y-wl)*step(-50.,wl)); albedo*=1.-.45*wet; gloss=max(gloss,wet*.75);
  albedo*=.78+.22*smoothstep(-1.,.4,vN.y);`;
