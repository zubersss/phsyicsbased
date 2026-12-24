// Trees, bushes and boulders: where they grow, how they bend, burn, fall and grow back.
import { drift, drifting } from '../physics/world.js';
import * as THREE from 'three';
import { rng, V3, TAU, clamp, lerp, smooth, noise2, lin, damp } from '../core/util.js';
import { HALF, VILLAGE, ELDER, OVERLOOK, OBSERVATORY, LAKE, CASCADE, SPRINGS, COVE, coast } from './terrain.js';
import { BOARDWALK, segDist } from './places.js';
import { buildTree, buildRock, buildColumn } from './trees.js';

const PAL = {
  oak: ['#66752a', '#dba032', '#dd6c22', '#a8361c'], aspen: ['#4d8034', '#8fa53a', '#d0b83e', '#e2a03a'], pine: ['#1f4a34', '#2d6440', '#3f7a46', '#557f3c'],
  sapling: ['#2b6a3a', '#43893f', '#5b9a44', '#7aa546'], bush: ['#3f6a28', '#6f8f30', '#c79a34', '#cf5f2a'], snag: ['#333', '#333', '#333', '#333'].map(() => '#3a3030'), elder: ['#3a3030', '#3a3030', '#3a3030', '#3a3030'],
  titan: ['#2f5a34', '#4a7434', '#6c8a34', '#8f9a3c'], cypress: ['#2c4a30', '#46683a', '#6f8440', '#a08a3e'], jungle: ['#1c4a2c', '#2c6430', '#4a7a32', '#8a963c'], treefern: ['#1f5a2c', '#357834', '#56903c', '#86a848'], reeds: ['#4a6a2e', '#6f8a38', '#98a044', '#b49a4c'], brom: ['#2e6a34', '#3f8038', '#5a9440', '#78a848'],
  acacia: ['#41591f', '#5f7228', '#7f8630', '#a0943a'], wind: ['#1f3f2c', '#33582f', '#4c6c34', '#6d7c38'], sage: ['#5a6a52', '#7c8c6c', '#9ca47c', '#b8ac74'], cactus: ['#4a7a40', '#4a7a40', '#4a7a40', '#4a7a40'],
};
const BARK = { oak: ['#4a352e', '#8d6f66'], aspen: ['#a9a6a0', '#e8e2d2'], pine: ['#3d2c28', '#80604c'], sapling: ['#3d2c28', '#6b5040'], bush: ['#3a2c24', '#5c4636'], snag: ['#2a2020', '#6f5146'], elder: ['#2e2422', '#6a5448'],
  titan: ['#3a1e18', '#a8644a'], cypress: ['#3c2f28', '#9a8068'], jungle: ['#3a2a20', '#94714e'], treefern: ['#2a1c14', '#6a4a30'], reeds: ['#4a3a20', '#7a5a30'], brom: ['#3a5a2a', '#5a7a3a'], acacia: ['#3a2a22', '#8a6a50'], wind: ['#4a3c34', '#a89480'], sage: ['#4a3c30', '#7c6850'], cactus: ['#2f5c34', '#86a854'] };
const SPECIES = [['oak', 11], ['oak', 29], ['oak', 53], ['aspen', 5], ['aspen', 17], ['pine', 3], ['pine', 8], ['pine', 21], ['snag', 4], ['snag', 9], ['snag', 15], ['sapling', 6], ['bush', 2], ['bush', 12], ['elder', 77],
  ['titan', 31], ['titan', 44], ['cypress', 7], ['cypress', 19], ['cypress', 33], ['jungle', 13], ['jungle', 27], ['treefern', 9], ['treefern', 22], ['reeds', 20], ['reeds', 35], ['brom', 25], ['acacia', 14], ['acacia', 26], ['acacia', 38], ['wind', 16], ['wind', 24], ['cactus', 3], ['cactus', 10], ['sage', 18], ['sage', 40]];
const ID = k => SPECIES.map((s, i) => [s, i]).filter(([s]) => s[0] === k).map(([, i]) => i);
const LODD = { oak: [34, 95], aspen: [30, 85], pine: [36, 105], snag: [30, 90], sapling: [18, 50], bush: [20, 55], elder: [90, 200], titan: [42, 120], cypress: [34, 95], jungle: [32, 85], treefern: [22, 60], reeds: [14, 36], brom: [11, 26], acacia: [36, 110], wind: [36, 105], cactus: [20, 60], sage: [15, 42] };
const FARCUT = { sapling: 110, bush: 130, sage: 100, cactus: 130, reeds: 95, brom: 60, treefern: 240 };
const TALL = { bush: 1.3, sapling: 2.2, titan: 28, cypress: 20, jungle: 20, treefern: 4.4, reeds: 1.9, brom: 1, acacia: 8, wind: 9, cactus: 1.2, sage: 1 }, FLEX = { elder: 0.12, aspen: 1.25, snag: 0.35, titan: 0.4, cypress: 0.6, jungle: 0.7, wind: 0.8, cactus: 0.05, reeds: 1.6 };
const WOOD = { aspen: 1, snag: 2, elder: 2, pine: 3, sapling: 3, cactus: 4, titan: 5, cypress: 5, jungle: 5 };
/** Plants too small to be bodies: they bend and burn but never block. */
export const SOFT = new Set(['bush', 'sapling', 'sage', 'cactus', 'reeds', 'brom']);

const VERT = /* glsl */`
  mat3 rs=mat3(iA.xyz,iB.xyz,iC.xyz); vec3 base=vec3(iA.w,iB.w,iC.w); vec3 lp=position; vec4 T=iT; vHue=T.x; vBurn=T.y; vD=aD; vUv2=uv; vL=position;
  wpos=lp*rs+base; float scl=length(iB.xyz); wnor=normalize(normal*rs);
  vec3 upv=normalize(vec3(iA.y,iB.y,iC.y)); float stand=smoothstep(.6,.95,upv.y);
  vec3 w=windAt(base+vec3(0,uTall*.55*scl,0)); float tl=timeAt(base+vec3(0,2,0)); vec4 ac=accelAt(base+vec3(0,uTall*.5*scl,0));
  float h=aD.x, sp=length(w); vec3 bend=w*(.010+.004*sin(tl*(1.1+T.z)+T.z*40.))*uFlex+vec3(ac.x,0.,ac.z)*.02*uFlex; float bl=length(bend); bend*=min(1.,.5/max(bl,1e-3));
  float lf=step(.5,aD.w), am=min(sp*.012+.012,.34);
  wpos+=stand*bend*h*h*uTall*scl*.55; wpos.y-=stand*dot(bend,bend)*h*h*uTall*.22*min(1.,scl);
  vec3 fl=vec3(sin(tl*(2.6+T.z)+aD.y*3.+wpos.x*.6),sin(tl*3.3+aD.y*5.),cos(tl*(2.2+T.z)+aD.y*4.+wpos.z*.6));
  wpos+=fl*am*(lf*1.15+aD.y*.02*(1.-lf)*step(.5,aD.y))*(.35+h)*min(1.,uTall*.2)*min(1.,scl*2.)*stand;
  wpos.y+=lf*ac.y*.03*h;`;

// Pieces of a cut tree: every fragment outside the cutting planes is dropped, and where the eye then looks
// into the hollow mesh, the cut face itself is worked out and drawn there: rings, sapwood and all.
const CUT_VARY = 'V vec3 vLp; flat V int vId; flat V vec3 vRa,vRb,vRc,vB;', CUT_VERT = VERT.replace('smoothstep(.6,.95,upv.y)', '0.') + 'vId=int(iT.w+.5); vLp=lp*scl; vRa=normalize(iA.xyz); vRb=normalize(iB.xyz); vRc=normalize(iC.xyz); vB=base;';
const CUT_ALPHA = 'for(int i=0;i<11;i++){ vec4 cp=texelFetch(tCut,ivec2(i,vId),0); if(cp.w<-1e5) break; if(dot(cp.xyz,vLp)<cp.w) discard; }';
const CUT_FACE = /* glsl */`
  gl_FragDepth=gl_FragCoord.z; if(!gl_FrontFacing){ vec3 e=uCam-vB, C=vRa*e.x+vRb*e.y+vRc*e.z; float te=0.; vec3 pn=vec3(0); for(int i=0;i<11;i++){ vec4 cp=texelFetch(tCut,ivec2(i,vId),0); if(cp.w<-1e5) break; float a=dot(cp.xyz,C)-cp.w, b=dot(cp.xyz,vLp)-cp.w; if(a<0.&&b>=0.){ float t=a/(a-b); if(t>te){ te=t; pn=cp.xyz; } } }
    if(te>0.){ vec3 H=C+(vLp-C)*te, wH=uCam+(vW-uCam)*te; vec4 q=uVP*vec4(wH,1.); gl_FragDepth=clamp(q.z/q.w*.5+.5,0.,1.); N=-vec3(dot(vRa,pn),dot(vRb,pn),dot(vRc,pn)); vec4 g=texelFetch(tCut,ivec2(11,vId),0); float ay=clamp(H.y/g.x,0.,.9999)*7.; int k=int(ay); vec4 a0=texelFetch(tCut,ivec2(12+k/2,vId),0), a1=texelFetch(tCut,ivec2(12+(k+1)/2,vId),0); vec2 c0=(k&1)==0?a0.xy:a0.zw, c1=((k+1)&1)==0?a1.xy:a1.zw; vec2 rv=H.xz-mix(c0,c1,fract(ay)); float r=length(rv)+(vnoise(rv*5.+3.)-.5)*.05;
      float ring=.5+.5*sin(r*mix(150.,60.,smoothstep(.2,.9,g.y))+vnoise(rv*9.)*2.), gr=vnoise(vec2(atan(rv.y,rv.x)*18.,H.y*3.)); vec3 wd=mix(S(236.,192.,132.),S(198.,138.,82.),ring*.55+gr*.25); wd=mix(S(168.,104.,62.),wd,smoothstep(.0,g.y*.55,r)); albedo=wd*(.86+.2*vnoise3(H*3.)); albedo=mix(albedo,S(30.,22.,20.),smoothstep(.1,.7,vBurn)*.9); gloss=.08; emis=smoothstep(.15,.5,vBurn)*smoothstep(.98,.6,vBurn)*3.*step(.6,vnoise3(H*4.+uTime*.4)); if(emis>0.) albedo=S(255.,96.,20.); }
    else { albedo*=.35; N=-N; } }`;

export class Vegetation {
  constructor(R, terrain, atlas) {
    this.R = R; this.T = terrain; this.items = []; this.rocks = []; this.burning = new Set(); this.changed = new Set();
    const attrs = 'in vec2 aT; in vec4 aD; in vec4 iA,iB,iC,iT;'.replace('in vec2 aT; ', ''), vary = 'V vec4 vD; V vec2 vUv2; V float vHue; V float vBurn; V vec3 vL;';
    const uni = 'uniform float uTall,uFlex; uniform sampler2D tLeaf,tLeafN; uniform vec3 uPal[4]; uniform vec3 uBk[2]; uniform float uKind;';
    const surfs = {}; this.cutU = { tCut: { value: null } };
    const make = (kind, cut) => {
      const u = { tLeaf: { value: atlas }, uPal: { value: PAL[kind].map(h => lin(h)) }, uBk: { value: BARK[kind].map(h => lin(h)) }, uKind: { value: WOOD[kind] || 0 }, uTall: { value: TALL[kind] || 15 }, uFlex: { value: FLEX[kind] || 1 }, ...this.cutU };
      const X = cut ? { attrs, uni: uni + 'uniform sampler2D tCut; uniform mat4 uVP;', vary: vary + CUT_VARY, vert: CUT_VERT, was: 'drift' } : { attrs, uni, vary, vert: VERT, was: 'drift' };
      const wood = R.surface({
        name: cut ? 'cut-bark' : 'bark', ...X, uniforms: u, side: cut ? THREE.DoubleSide : THREE.FrontSide, alpha: cut ? CUT_ALPHA : '', frag: /* glsl */`
          vec4 s=texture(tStroke,vUv2.yx*vec2(.11,.16)), s2=texture(tStroke,vUv2.yx*vec2(.05,.4)); float t=s.r*.65+s2.r*.35; bool big=uKind>4.5; vec2 bu=big?vec2(vUv2.x*.5,vUv2.y*.32):vec2(vUv2.x,vUv2.y*.62);
          Mt m=matU(uKind>.5&&uKind<1.5?L_ASPEN:big?L_REDWOOD:uKind>3.5?L_LEATHER:L_OAK,bu); albedo=mix(uBk[0],uBk[1],.36+.42*t)*m.c*1.12; gloss=(1.-m.r)*.7; ao=m.ao*.75+.25;
          if(uKind>.5&&uKind<1.5){ float dk=smoothstep(.16,.02,vD.x)*smoothstep(.35,.6,t); albedo=mix(albedo,S(38.,30.,30.),dk*.8); }
          else if(uKind>3.5&&!big){ vec2 a=(vUv2-.5)*11.; vec2 c=fract(a+.5*step(1.,mod(a.y,2.))*vec2(1,0))-.5; albedo=mix(uBk[0],uBk[1],.25+.6*t+.25*(vHue-.5)); albedo=mix(albedo,S(236.,220.,160.),smoothstep(.16,.06,length(c))*.7); albedo*=.7+.5*smoothstep(1.2,.2,length(vUv2-.5)*2.); }
          N=bump(N,vW,dFdx(bu),dFdy(bu),m.n*1.35);
          vec4 bio=texture(tBiome,wuv(vW.xz));
          float moss=smoothstep(.45,.85,vnoise(vW.xz*.8+vL.y*.5)*.6+(m.h-.5)*.35+N.z*-.25+.42*exp(-max(vL.y,0.)*(uKind>4.5?.24:.35))+(uKind>4.5?.16*max(N.y,0.):0.))*(bio.x+bio.z)*(1.-step(.5,uKind)*step(uKind,4.5)); albedo=mix(albedo,mix(S(66.,78.,24.),S(142.,150.,40.),s2.a),moss*.9);
          float sn=max(bio.w,texture(tState,vW.xz/WORLD+.5).w)*smoothstep(.35,.75,N.y+s.r*.3-.1); albedo=mix(albedo,S(232.,240.,250.),sn);
          albedo=mix(albedo,S(20.,17.,18.)*(.5+t),smoothstep(0.,.6,vBurn)*.95); float em=smoothstep(.15,.5,vBurn)*smoothstep(.98,.6,vBurn)*smoothstep(.5,.75,vnoise3(vW*2.5+uTime*.5)); albedo=mix(albedo,S(255.,96.,20.),em); emis=em*7.;${cut ? CUT_FACE : ''}`,
      });
      const leaf = R.surface({
        name: cut ? 'cut-leaf' : 'leaf', ...X, uniforms: u, side: THREE.DoubleSide, // a crown covers its own shadow many times over, so its shadow asks one question only
        alphaS: `${cut ? CUT_ALPHA : ''}if(texture(tLeaf,vUv2).a<.14+.6*fract(52.98*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))))||vBurn>.35&&h31(floor(vL*3.))<smoothstep(.35,.95,vBurn)) discard;`,
        alpha: /* glsl */`${cut ? CUT_ALPHA : ''}vec4 tx=texture(tLeaf,vUv2); float cut=.45; { vec2 q1=dFdx(vUv2)*2048.,q2=dFdy(vUv2)*2048.; float ml=.5*log2(max(dot(q1,q1),dot(q2,q2))); cut=mix(.45,.27+.26*fract(ign(gl_FragCoord.xy)+LEAFT),clamp(ml*.45-.3,0.,1.)); } float gone=smoothstep(.35,.95,vBurn); if(tx.a<cut||h31(floor(vL*3.))<gone) discard;
#ifndef SHADOW
{ vec3 fq=cross(dFdx(vW),dFdy(vW)); if(abs(dot(fq,normalize(vW-uCam)))<length(fq)*(.14+.14*fract(ign(gl_FragCoord.xy+17.)+LEAFT))) discard; } // a card of leaves seen edge-on is a splinter: let it dissolve
#endif`,
        frag: /* glsl */`
          float hu=clamp(vHue+(vD.z-.5)*.62+(tx.g-.5)*.5,0.,1.)*3.; vec3 c=mix(uPal[0],uPal[1],sat(hu)); c=mix(c,uPal[2],sat(hu-1.)); c=mix(c,uPal[3],sat(hu-2.));
          { vec2 ln=texture(tLeafN,vUv2).rg*2.-1.; N=bump(N,vW,dFdx(vUv2),dFdy(vUv2),vec2(ln.x,-ln.y)*.75); } gloss=.34*(1.-tx.b);
          c*=.42+tx.r*.95; c=mix(c,uBk[0]*.8,tx.b*.9); float dc=length(vW-uCam); if(dc<1.4&&ign(gl_FragCoord.xy)>dc/1.4) discard;
          albedo=c*(.72+.4*vD.x); trans=.85*(1.-tx.b); if(vD.w>1.5) trans=.35;
          if(vD.w>3.5){ if(tx.g>.9) albedo=(vHue<.45?mix(S(190.,20.,70.),S(255.,90.,120.),tx.r):vHue<.75?mix(S(230.,70.,20.),S(255.,170.,50.),tx.r):mix(S(220.,150.,20.),S(255.,226.,90.),tx.r)); trans=.6; }
          else if(vD.w>2.5){ albedo=mix(S(54.,72.,64.),S(134.,152.,130.),tx.r); trans=.38; }
          vec4 bio=texture(tBiome,wuv(vW.xz)); float sn=max(bio.w,texture(tState,vW.xz/WORLD+.5).w)*smoothstep(.05,.7,N.y+(tx.r-.5)*.9); albedo=mix(albedo,S(226.,236.,250.),sn*.92); trans*=1.-sn;
          albedo=mix(albedo,S(48.,34.,26.)*tx.r,smoothstep(0.,.4,vBurn)); float em=smoothstep(.05,.3,vBurn)*smoothstep(.95,.5,vBurn)*smoothstep(.45,.7,vnoise3(vW*2.+uTime)); albedo=mix(albedo,S(255.,120.,30.),em); emis=em*6.;`,
      });
      return { wood, leaf };
    }, surfFor = kind => surfs[kind] ||= make(kind, false); this.cutFor = kind => surfs['cut-' + kind] ||= make(kind, true);
    this.species = SPECIES.map(([kind, seed]) => {
      const g = buildTree(kind, seed), sf = surfFor(kind), cap = kind === 'elder' ? 4 : 1200, sp = { ...g, high: g.H > 4.5, lods: [], sh: [], n: [0, 0, 0] }; // the shade of a high crown is soft: the finest shadow map does without it
      const inst = (geom, buf) => { const q = new THREE.InstancedBufferGeometry(); q.index = geom.index; for (const k in geom.attributes) q.setAttribute(k, geom.attributes[k]);['iA', 'iB', 'iC', 'iT'].forEach((n, i) => q.setAttribute(n, new THREE.InterleavedBufferAttribute(buf, 4, i * 4))); q.instanceCount = 0; return q; };
      const pair = (l, opts, cap2, w = l) => { const buf = new THREE.InstancedInterleavedBuffer(new Float32Array(cap2 * 16), 16).setUsage(THREE.DynamicDrawUsage), gs = [inst(g.wood[w] || g.wood[2], buf)], ms = [R.add(gs[0], sf.wood, opts)]; if (g.leaves && !(opts.cascades?.[0] === 0 && sp.high)) { gs.push(inst(g.leaves[l], buf)); ms.push(R.add(gs[1], sf.leaf, opts)); } const mv = opts.main === false ? null : drifting(gs[0], cap2); if (mv && gs[1]) for (const n of ['iM', 'iW']) gs[1].setAttribute(n, gs[0].attributes[n]); return { buf, gs, ms, cap: cap2, mv, at: [], hot: 0 }; };
      sp.lods = [0, 1, 2].map(l => pair(l, { shadow: false, order: l * 2 }, l === 2 ? cap : 300)); sp.sh = [0, 1, 2].map(c => pair(Math.max(1, c), { main: false, cascades: [c] }, 500, c + 1)); // a shadow needs far less of the tree than the eye does
      return sp;
    });
    this.rockSurf = R.surface({
      name: 'rock', attrs: 'in vec4 aD; in vec4 iA,iB,iC,iT;', vary: 'V vec3 vL; V vec4 vT; V vec3 vLn;', side: THREE.FrontSide,
      vert: 'mat3 rs=mat3(iA.xyz,iB.xyz,iC.xyz); float sc=length(vec3(iA.x,iB.x,iC.x)); wpos=position*rs+vec3(iA.w,iB.w,iC.w); vec3 is=vec3(dot(vec3(iA.x,iB.x,iC.x),vec3(iA.x,iB.x,iC.x)),dot(vec3(iA.y,iB.y,iC.y),vec3(iA.y,iB.y,iC.y)),dot(vec3(iA.z,iB.z,iC.z),vec3(iA.z,iB.z,iC.z))); wnor=normalize((normal/is)*rs); vL=position*sqrt(is); vLn=normal; vT=iT;', was: 'drift',
      frag: ROCK_FRAG,
    });
    this.rockTypes = [0, 1, 2, 3, 4, 5, 6, 7, 8].map(i => { const a = i > 5 ? buildColumn(500 + i * 3) : buildRock(100 + i * 7, 3, i > 3 ? 1.15 : 0.72), b = i > 5 ? a : buildRock(100 + i * 7, 1, i > 3 ? 1.15 : 0.72), mk = (g, o, c) => { const buf = new THREE.InstancedInterleavedBuffer(new Float32Array(c * 16), 16).setUsage(THREE.DynamicDrawUsage), q = new THREE.InstancedBufferGeometry(); q.index = g.index; for (const k in g.attributes) q.setAttribute(k, g.attributes[k]);['iA', 'iB', 'iC', 'iT'].forEach((n, j) => q.setAttribute(n, new THREE.InterleavedBufferAttribute(buf, 4, j * 4))); q.instanceCount = 0; return { buf, gs: [q], ms: [R.add(q, this.rockSurf, o)], cap: c, mv: o.main === false ? null : drifting(q, c), at: [], hot: 0 }; }; return { hull: a.hull, geom: a.geom, lods: [mk(a.geom, { shadow: false }, 160), mk(b.geom, { shadow: false }, 400)], sh: [0, 1, 2].map(c => mk(c ? b.geom : a.geom, { main: false, cascades: [c] }, 300)) }; });
    this.haste = { low: 1.6, phone: 1.3, medium: 1.2, high: 1.12, ultra: 1.05 }[R.qname] || 1; this.grid = new Map(); this.blocks = new Map(); this.away = new Set(); this.fallen = new Set(); this.place();
    const flat = f => [...this.species, ...this.rockTypes].flatMap(f); this.views = flat(s => s.lods); this.shades = [0, 1, 2].map(c => flat(s => [s.sh[c]])); this.order = [...this.blocks.values()]; this.turn = 0;
  }
  cell(x, z) { return ((x + HALF) / 12 | 0) + ((z + HALF) / 12 | 0) * 80; }
  /** Trees and rocks within r of a point. */
  near(x, z, r, fn) { const c = Math.ceil(r / 12); for (let j = -c; j <= c; j++) for (let i = -c; i <= c; i++) { const l = this.grid.get(this.cell(x + i * 12, z + j * 12)); if (l) for (const t of l) if (Math.hypot(t.x - x, t.z - z) < r) fn(t); } }
  lift(o) { const l = this.grid.get(this.cell(o.x, o.z)), i = l ? l.indexOf(o) : -1; if (i >= 0) l.splice(i, 1); const b = o.block; if (b) { b.list.splice(b.list.indexOf(o), 1); o.block = null; } this.away.add(o); }
  put(o) {
    const k = this.cell(o.x, o.z); if (!this.grid.has(k)) this.grid.set(k, []); this.grid.get(k).push(o); this.away.delete(o); this.fit(o);
    // a second, coarser division for drawing: a block that is out of the picture takes all of its trees with it
    const q = Math.floor((o.x + HALF) / 40) + Math.floor((o.z + HALF) / 40) * 32; let b = this.blocks.get(q); if (!b) { this.blocks.set(q, b = { list: [], lo: [1e9, 1e9, 1e9], hi: [-1e9, -1e9, -1e9], x: 0, y: 0, z: 0, r: 0, d: 0 }); this.order?.push(b); } b.list.push(o); o.block = b;
    [o.cx, o.cy, o.cz].forEach((v, i) => { b.lo[i] = Math.min(b.lo[i], v - o.cr); b.hi[i] = Math.max(b.hi[i], v + o.cr); }); b.x = (b.lo[0] + b.hi[0]) / 2; b.y = (b.lo[1] + b.hi[1]) / 2; b.z = (b.lo[2] + b.hi[2]) / 2; b.r = Math.hypot(b.hi[0] - b.x, b.hi[1] - b.y, b.hi[2] - b.z);
  }
  /** The ball that holds it, sway and all, and its placement laid out the way the graphics chip wants it. */
  fit(t) {
    const e = t.m.elements, a = t.row ||= new Float32Array(16); for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) a[r * 4 + c] = e[c * 4 + r]; a[12] = t.hue ?? 0; a[14] = t.seed;
    if (t.type === 'rock') { t.cx = e[12]; t.cy = e[13]; t.cz = e[14]; t.cr = t.s * 1.5; } else { const h = t.H * 0.5 / t.s; t.cx = e[12] + e[4] * h; t.cy = e[13] + e[5] * h; t.cz = e[14] + e[6] * h; t.cr = Math.max(t.H * 0.62, this.species[t.sp].spread * t.s) + 1.5; t.cut ??= FARCUT[t.kind] || 900; t.lod ??= LODD[t.kind]; }
  }
  place() {
    const r = rng(4242), T = this.T, ok = (x, z, pad = 2.6, slope = 0.82) => T.pathDist(x, z) > pad && T.waterLevel(x, z) < T.height(x, z) - 0.25 && T.slope(x, z) > slope && Math.hypot(x - VILLAGE.x, z - VILLAGE.z) > 47 && Math.hypot(x - ELDER.x, z - ELDER.z) > 17 && Math.hypot(x - OVERLOOK.x, z - OVERLOOK.z) > 8 && Math.hypot(x - OBSERVATORY.x, z - OBSERVATORY.z) > 15;
    const tree = (kind, x, z, s, hue, o = {}) => {
      const v = r.pick(ID(kind)), y = T.height(x, z) - 0.06, a = r() * TAU, l = kind === 'bush' ? 0 : 0.05, m = new THREE.Matrix4().compose(V3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(r.range(-l, l), a, r.range(-l, l))), V3(s, s, s));
      const t = { type: 'tree', kind, sp: v, x, y, z, s, m, hue: clamp(hue), burn: 0, seed: r(), alive: true, felled: null, heat: 0, H: this.species[v].H * s, R: this.species[v].R * s, home: null, ...o }; t.home = m.clone(); this.items.push(t); this.put(t); return t;
    };
    const step = 5.4, near = (x, z, p, d) => Math.hypot(x - p.x, z - p.z) < d;
    for (let gz = -HALF + 14; gz < HALF - 14; gz += step) for (let gx = -HALF + 14; gx < HALF - 14; gx += step) {
      const x = gx + r.range(-0.46, 0.46) * step, z = gz + r.range(-0.46, 0.46) * step, b = T.biome(x, z), q = r(), clump = noise2(x * 0.021, z * 0.021) * 0.5 + 0.5;
      if (!ok(x, z)) continue; const hue = noise2(x * 0.013 + 3, z * 0.013) * 0.55 + 0.52 + r.range(-0.16, 0.16), west = smooth(-20, -120, x + noise2(z * 0.03, 2) * 30), sea = coast(x, z), dell = T.riv[T.idx(x, z)];
      if (b[0] > r()) { const d = 0.16 + 0.34 * smooth(0.3, 0.75, clump); if (dell < 9 && z > 100) { if (q < 0.3) tree('bush', x, z, r.range(0.5, 1), 0.1 + r() * 0.3); } else if (q < d) { if (r() < 0.15 + west * 0.5) tree('aspen', x, z, r.range(0.8, 1.15), 0.12 + r() * 0.42); else if (r() < 0.1) tree('pine', x, z, r.range(0.6, 0.95), 0.4 + r() * 0.5); else tree('oak', x, z, r.range(0.72, 1.18), hue); } else if (q < d + 0.09) tree('bush', x, z, r.range(0.6, 1.25), hue * 0.8); }
      else if (b[1] > r()) {
        if (near(x, z, SPRINGS, SPRINGS.r + 24)) { if (q < 0.05) tree('pine', x, z, r.range(0.4, 0.8), 0.2 + r() * 0.4); else if (q > 0.8) tree('sage', x, z, r.range(0.6, 1.1), 0.6 + r() * 0.4); }
        else if (sea > -58) { if (q < 0.17 * smooth(-60, -30, sea) && !near(x, z, COVE, 26)) tree('wind', x, z, r.range(0.75, 1.2), 0.2 + r() * 0.6); else if (q > 0.76) tree('bush', x, z, r.range(0.5, 1.3), r() * 0.35); }
        else if (z > 66 + 20 * clump) { if (q < 0.03 + 0.09 * smooth(0.4, 0.75, clump)) tree('acacia', x, z, r.range(0.75, 1.25), 0.2 + r() * 0.6); else if (q > 0.93) tree('bush', x, z, r.range(0.6, 1.5), r() * 0.3); else if (q > 0.90) tree('sage', x, z, r.range(0.7, 1.2), 0.5 + r() * 0.5); }
        else if (q < 0.02 + 0.07 * smooth(0.5, 0.8, clump)) tree('pine', x, z, r.range(0.5, 1), 0.25 + r() * 0.6); else if (q > 0.92) tree('cactus', x, z, r.range(0.7, 1.5), r()); else if (q > 0.80) tree('sage', x, z, r.range(0.6, 1.4), r()); }
      else if (b[2] > r()) {
        const fall = Math.hypot(x - CASCADE.x - 20, z - CASCADE.z - 20), deep = smooth(10, -60, z + 30 * noise2(x * 0.02, 5)); if (z > -120 || fall < 90) { if (q < 0.17 + 0.2 * smooth(0.35, 0.7, clump)) tree(r() < 0.12 + deep * 0.8 ? 'jungle' : 'cypress', x, z, r.range(0.72, 1.12), r() * 0.75); else if (q < 0.52) tree('treefern', x, z, r.range(0.7, 1.25), r()); else if (q > 0.8) tree('brom', x, z, r.range(0.7, 1.2), r()); else if (q > 0.7) tree('bush', x, z, r.range(0.6, 1.4), r() * 0.3); }
        else if (q < 0.3) tree(r() < 0.4 ? 'pine' : 'jungle', x, z, r.range(0.6, 1), r() * 0.5); else if (q > 0.85) tree('treefern', x, z, r.range(0.6, 1), r()); }
      else if (b[3] > 0.4) { if (z > -330 && q < 0.05 + 0.24 * smooth(0.45, 0.75, clump)) tree('pine', x, z, r.range(0.55, 1.05), 0.1 + r() * 0.35); else if (q > 0.95) tree('sapling', x, z, r.range(0.5, 1), 0.2); else if (q > 0.91) tree('sage', x, z, r.range(0.6, 1.1), 0.7 + r() * 0.3); }
    }
    // the mere: cypresses standing in the water, cattails wherever it is shallow
    for (let gz = LAKE.z - 128; gz < LAKE.z + 100; gz += 3.4) for (let gx = LAKE.x - 100; gx < LAKE.x + 118; gx += 3.4) {
      const x = gx + r.range(-1.5, 1.5), z = gz + r.range(-1.5, 1.5), d = T.depth(x, z), bw = segDist(x, z, BOARDWALK), q = r(); if (T.waterLevel(x, z) < 3 || T.waterLevel(x, z) > 6 || T.pathDist(x, z) < 3 || bw < 2.2 || T.riv[T.idx(x, z)] < 9 && x > -215) continue; const dock = Math.abs(x + 250) < 22 && z > 74;
      if (d > 0.2 && d < 1.5 && !dock && bw > 3.6 && q < (bw < 9 ? 0.16 : 0.085)) tree('cypress', x, z, r.range(0.8, 1.2), r()); else if (d > -0.15 && d < 0.75 && q > (dock ? 0.93 : 0.66)) tree('reeds', x, z, r.range(0.65, 1.15), r() * 0.8);
    }
    for (let i = 0; i < 420; i++) { const x = r.range(-HALF + 20, HALF - 150), z = r.range(-40, 330), d = T.depth(x, z), b = T.biomeId(x, z); if ((b === 0 || b === 2) && d > -0.12 && d < 0.3 && T.pathDist(x, z) > 3) tree('reeds', x, z, r.range(0.5, 0.9), r() * 0.7); }
    // giants along the brook
    { let sd = 1; const P = T.brook; for (let i = 8; i < P.length - 6; i += 9) { const p = P[i], n = P[i + 1], l = Math.hypot(n[0] - p[0], n[1] - p[1]) || 1, o = p[3] + r.range(2.6, 4.4), x = p[0] - (n[1] - p[1]) / l * o * sd, z = p[1] + (n[0] - p[0]) / l * o * sd; sd = -sd; if (T.pathDist(x, z) > 4.2 && Math.hypot(x - VILLAGE.x, z - VILLAGE.z) > 47) tree('titan', x, z, r.range(0.8, 1.08), r()); } }
    // framing trees beside the forest trail, close enough to arch over it
    for (const k of ['north', 'south', 'west']) { const P = T.paths[k]; for (let i = 14; i < P.length - 10; i += 9) { const p = P[i], n = P[i + 1], l = Math.hypot(n[0] - p[0], n[1] - p[1]) || 1, sd = r.sign(), o = r.range(3.6, 5.2), x = p[0] - (n[1] - p[1]) / l * o * sd, z = p[1] + (n[0] - p[0]) / l * o * sd; if (T.biome(x, z)[0] > 0.75 && ok(x, z, 2.7)) tree('oak', x, z, r.range(1, 1.25), noise2(x * 0.013 + 3, z * 0.013) * 0.5 + 0.55); } }
    const e = tree('elder', ELDER.x, ELDER.z, 1.15, 0); e.elder = true;
    // boulders
    const rock = (x, z, s, sink = 0.28) => { const ty = r.int(0, 5), q = new THREE.Quaternion().setFromEuler(new THREE.Euler(r.range(-0.25, 0.25), r() * TAU, r.range(-0.25, 0.25))), S = V3(s * r.range(0.85, 1.25), s * r.range(0.75, 1.05), s * r.range(0.85, 1.25)), y = T.height(x, z) + S.y * (0.5 - sink) * 0.7, k = { type: 'rock', ty, x, y, z, s, m: new THREE.Matrix4().compose(V3(x, y, z), q, S), q, S, alive: true, seed: r(), R: s * 0.85, H: S.y }; this.rocks.push(k); this.put(k); return k; };
    for (let i = 0; i < 2600 && this.rocks.length < 620; i++) {
      const x = r.range(-HALF + 20, HALF - 20), z = r.range(-HALF + 20, HALF - 20), b = T.biomeId(x, z), pd = T.pathDist(x, z), n = T.slope(x, z); if (pd < 2.2 || Math.hypot(x - VILLAGE.x, z - VILLAGE.z) < 46 || Math.hypot(x - ELDER.x, z - ELDER.z) < 7 || Math.hypot(x - OBSERVATORY.x, z - OBSERVATORY.z) < 14) continue;
      const wet = T.depth(x, z), rv = T.riv[T.idx(x, z)], cl = noise2(x * 0.03 + 8, z * 0.03), sea = coast(x, z); if (Math.hypot(x - SPRINGS.x, z - SPRINGS.z) < SPRINGS.r - 6 || Math.hypot(x - COVE.x, z - COVE.z) < 14 && wet < -0.2 || segDist(x, z, BOARDWALK) < 3) continue; if (sea > 4) { if (wet < 7 && r() < 0.6) rock(x, z, r.range(1.6, 5), 0.42); continue; } if (sea > -16) { rock(x, z, r.range(1.2, 4), 0.5); continue; }
      if (wet > 1.6) continue; if (b === 0 && cl < 0.1 && rv > 14) continue; const big = r() * r();
      rock(x, z, wet > -0.4 || rv < 13 ? r.range(0.35, 1.1) : b === 1 ? lerp(0.7, z > 90 ? 3.8 : 6.5, big) : b === 3 ? lerp(0.6, 4.5, big) : lerp(0.5, 2.6, big));
    }
    for (const [x, z, s] of [[OVERLOOK.x + 9, OVERLOOK.z - 6, 4.4], [OVERLOOK.x - 10, OVERLOOK.z - 9, 5.4], [ELDER.x + 13, ELDER.z + 9, 2.1], [ELDER.x - 11, ELDER.z + 6, 1.6], [LAKE.x + 22, LAKE.z - 18, 3.4], [LAKE.x + 28, LAKE.z - 14, 2.1], [-27, 62, 2.1], [15, 66, 1.6], [48, 214, 2], [8, 262, 2.4], [-60, 288, 1.7]]) rock(x, z, s);
    // faceted boulders shouldering the brook, and mossy ones round the mere and the plunge pool
    for (let i = 5; i < T.brook.length - 3; i += 2) { const p = T.brook[i], n = T.brook[i + 1], l = Math.hypot(n[0] - p[0], n[1] - p[1]) || 1, sd = r.sign(), o = p[3] * r.range(0.75, 1.5), x = p[0] - (n[1] - p[1]) / l * o * sd, z = p[1] + (n[0] - p[0]) / l * o * sd, u = r(); if (T.pathDist(x, z) > 2.4) rock(x, z, u < 0.22 ? r.range(1.3, 2.3) : r.range(0.35, 0.95), 0.34); }
    for (let i = 0; i < 700 && this.rocks.length < 860; i++) { const a = r() * TAU, R = LAKE.r * r.range(0.2, 1.3), x = LAKE.x + Math.cos(a) * R, z = LAKE.z + Math.sin(a) * R, d = T.depth(x, z), bw = segDist(x, z, BOARDWALK); if (d > -0.7 && d < 0.7 && T.pathDist(x, z) > 3 && bw > 3.2 && r() < (bw < 12 ? 0.7 : 0.25)) rock(x, z, r.range(0.7, 2.4), 0.36); }
    for (let i = 0, k = 0; i < 1500 && k < 130; i++) { const x = r.range(120, HALF - 20), z = r.range(-220, 120), n = T.slope(x, z); if (T.biomeId(x, z) !== 1 || n < 0.42 || n > 0.82 || T.pathDist(x, z) < 4 || T.depth(x, z) > -0.5) continue; k++; rock(x, z, r.range(1.4, 4.2), 0.5); }
    for (let i = 0; i < 90; i++) { const a = r() * TAU, R = r.range(9, 26), x = CASCADE.x + 22 + Math.cos(a) * R, z = CASCADE.z + 24 + Math.sin(a) * R, d = T.depth(x, z); if (d > -1.2 && d < 0.8 && T.pathDist(x, z) > 2.6) rock(x, z, r.range(0.8, 3), 0.36); }
    // basalt: an organ-pipe wall behind the springs, low steps in front
    const col = (x, z, rad, h) => { const g = T.height(x, z), H = h + 2.5, S = V3(rad, H / 2, rad), y = g + h - H / 2, q = new THREE.Quaternion().setFromEuler(new THREE.Euler(r.range(-0.03, 0.03), r.range(-0.12, 0.12), r.range(-0.03, 0.03))), k = { type: 'rock', ty: r.int(6, 8), x, y, z, s: rad * 1.25, m: new THREE.Matrix4().compose(V3(x, y, z), q, S), q, S, alive: true, seed: r(), hue: 1, R: rad, H, basalt: true }; this.rocks.push(k); this.put(k); };
    const pool = (x, z) => SPRINGS.pools.some(p => Math.hypot(x - SPRINGS.x - p[0], z - SPRINGS.z - p[1]) < p[2] + 1.6), G = 1.82; for (let j = -36; j <= 36; j++) for (let i = -36; i <= 36; i++) {
      const x = SPRINGS.x + (i + (j & 1) * 0.5) * G, z = SPRINGS.z + j * G * 0.866, dx = x - SPRINGS.x, dz = z - SPRINGS.z, d = Math.hypot(dx, dz), s1 = (dx * 0.55 + dz * 0.83) / SPRINGS.r, nz = noise2(x * 0.11, z * 0.11), nq = noise2(x * 0.05 + 7, z * 0.05); if (d > SPRINGS.r + 9 || T.pathDist(x, z) < 2.4 || pool(x, z)) continue;
      if (s1 < -0.6 + 0.05 * nz && s1 > -0.98 + 0.1 * nq) col(x, z, 1.04, lerp(1.6, 6.5, smooth(-0.6, -0.82, s1)) * (0.75 + 0.5 * nq) + nz * 3 + Math.round(noise2(x * 0.2, z * 0.2 + 3) * 2) * 0.7 + r.range(-0.4, 0.4)); else if (d > SPRINGS.r - 14 && s1 > -0.3 && nq > 0.1 && Math.abs(d - SPRINGS.r + 6 + nz * 5) < 2.4) col(x, z, 1.04, 1.1 + nz * 0.9 + r.range(-0.3, 0.3)); }
  }
  /** Sort everything visible into level-of-detail buffers. */
  update(cam, frustum) {
    const P = this.planes ||= new Float64Array(24); frustum.planes.forEach((p, i) => { P[i * 4] = p.normal.x; P[i * 4 + 1] = p.normal.y; P[i * 4 + 2] = p.normal.z; P[i * 4 + 3] = p.constant; });
    if (this.turn-- <= 0) { this.turn = 12; for (const b of this.order) b.d = Math.hypot(b.x - cam.x, b.z - cam.z) - b.r; this.order.sort((a, b) => a.d - b.d); } // near ones first, so that what they hide need not be painted
    for (const p of this.views) { p.n = p.hot = 0; if (p.at.length) { for (const k of p.at) p.mv.array.fill(0, k, k + 8); p.at.length = 0; } }
    const side = (x, y, z, r) => { let all = true; for (let i = 0; i < 24; i += 4) { const d = P[i] * x + P[i + 1] * y + P[i + 2] * z + P[i + 3]; if (d < -r) return 0; if (d < r) all = false; } return all ? 2 : 1; }, haste = this.haste, away = this.away, fallen = this.fallen;
    const show = (t, part) => {
      const dx = t.cx - cam.x, dz = t.cz - cam.z, d = Math.sqrt(dx * dx + dz * dz); if (t.type === 'rock') { if (d > 60 + t.s * 260 || part && !side(t.cx, t.cy, t.cz, t.cr)) return; this.push(this.rockTypes[t.ty].lods[d < 14 + t.s * 16 ? 0 : 1], t); return; }
      if (d > t.cut || part && !side(t.cx, t.cy, t.cz, t.cr)) return; const D = d * haste, L = t.lod; this.push(this.species[t.sp].lods[D < L[0] ? 0 : D < L[1] ? 1 : 2], t);
    };
    for (const b of this.order) { const k = side(b.x, b.y, b.z, b.r); if (k) for (const t of b.list) if (t.alive && !(t.felled && fallen.has(t))) show(t, k < 2); }
    for (const S of [fallen, away]) for (const t of S) if (t.alive) { this.fit(t); show(t, true); } this.send(this.views);
  }
  updateShadow(c, R) {
    const L = this.shades[c]; for (const p of L) p.n = 0; const fallen = this.fallen, cast = t => { if (t.type === 'rock') { if (R.casts(t.cx, t.cy, t.cz, t.cr)) this.push(this.rockTypes[t.ty].sh[c], t); } else if (R.casts(t.cx, t.cy, t.cz, t.cr - 1, this.species[t.sp].high)) this.push(this.species[t.sp].sh[c], t); };
    for (const b of this.order) if (R.casts(b.x, b.y, b.z, b.r, true)) for (const t of b.list) if (t.alive && !(t.felled && fallen.has(t))) cast(t);
    for (const S of [fallen, this.away]) for (const t of S) if (t.alive) { this.fit(t); cast(t); } this.send(L);
  }
  push(p, t) {
    if (p.n >= p.cap) return; const e = t.m.elements, w = t.row; if (w[3] !== Math.fround(e[12]) || w[7] !== Math.fround(e[13]) || w[0] !== Math.fround(e[0])) this.fit(t); const a = p.buf.array, o = p.n++ * 16; for (let i = 0; i < 16; i++) a[o + i] = w[i]; a[o + 13] = t.burn || 0;
    if (!p.mv || !t.felled && !this.away.has(t)) return; const k = t.was, j = o / 2; if (k && drift(p.mv.array, j, w, 0, k, 0)) { p.hot = j + 8; p.at.push(j); } (t.was ||= new Float32Array(12)).set(w.subarray(0, 12)); // a tree on its way down says where it was a picture ago
  }
  send(L) {
    for (const p of L) { const on = p.n > 0; for (const g of p.gs) g.instanceCount = p.n; for (const m of p.ms) m.visible(on); if (on) { p.buf.clearUpdateRanges(); p.buf.addUpdateRange(0, p.n * 16); p.buf.needsUpdate = true; } if (p.mv && (p.hot || p.old)) { p.mv.clearUpdateRanges(); p.mv.addUpdateRange(0, Math.max(p.hot, p.old || 0)); p.mv.needsUpdate = true; } p.old = p.hot; }
  }
  /** Fire creeps up trees; char recovers slowly once the flames are gone. */
  tick(dt, sim) {
    for (const t of this.burning) {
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
  }
  ignite(t, sim, chance = 1) { if (!t.alive || t.burn > 0.05 || t.elder || this.burning.has(t) || Math.random() > chance || sim.ground.get(sim.ground.wet, t.x, t.z) > 0.4 || this.burning.size > 60) return false; t.burn = 0.03; this.burning.add(t); return true; }
}

export const ROCK_FRAG = /* glsl */`
  vec3 rp=vL+vT.z*7.; vec4 s=texture(tStroke,rp.xz*.24+rp.y*.13); float t=s.r; bool rd=vnoise(vW.xz*1.7+vW.yy*vec2(1.3,-.9))<texture(tBiome,wuv(vW.xz)).y;
  Mt m=side3(rd?L_SANDSTONE:L_GRANITE,rp,vLn,rd?.34:.42,1.2,N);
  vec4 bio=texture(tBiome,wuv(vW.xz)); vec4 st=texture(tState,vW.xz/WORLD+.5);
  albedo=mix(S(82.,78.,90.),S(186.,170.,162.),t)*bio.x+mix(mix(S(186.,98.,58.),S(246.,176.,112.),t),mix(S(112.,78.,62.),S(206.,156.,116.),t),smoothstep(60.,130.,vW.z))*bio.y+mix(S(74.,76.,70.),S(170.,150.,122.),t)*bio.z+mix(S(78.,92.,120.),S(156.,172.,198.),t)*bio.w;
  albedo*=m.c*1.08; ao=m.ao*.7+.3; gloss=(1.-m.r)*.8; { vec3 fk=floor(normalize(vLn)*2.2+.5); float ft=h31(fk+floor(vT.z*50.)); albedo*=vec3(.86,.88,.94)+vec3(.30,.24,.14)*ft; }
  float up=N.y+(s.a-.5)*.7; float moss=smoothstep(.45,.8,up+(m.h-.5)*.5)*(bio.x+bio.z); if(vT.x>.5){ albedo=mix(S(40.,34.,44.),S(122.,108.,120.),t*.7+.3*fract(vT.z*17.)); albedo=mix(albedo,S(206.,140.,70.),smoothstep(.75,1.05,up)*.55); moss*=.2; } albedo=mix(albedo,mix(S(58.,72.,26.),S(112.,126.,50.),s.a)*matU(L_TURF,vW.xz*.7).c,moss);
  float sn=max(bio.w,st.w)*smoothstep(.35,.6,up); albedo=mix(albedo,S(232.,240.,252.),sn);
  float wl=landAt(vW.xz).g; float wet=max(st.z*.8,smoothstep(.25,.0,vW.y-wl)*step(-50.,wl)); albedo*=1.-.45*wet; gloss=max(gloss,wet*.75);
  albedo*=.78+.22*smoothstep(-1.,.4,vN.y);`;
