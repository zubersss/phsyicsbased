// Grass and flowers: three rings of tiles that follow the camera. Every blade is a single brush stroke
// that takes its root colour from the ground, bends with the wind field, burns, freezes and gets trampled.
import * as THREE from 'three';
import { VILLAGE, HALF } from './terrain.js';
import { ST } from './stage.js';
import { rng, TAU, lerp } from '../core/util.js';
import { TILE } from '../render/textures.js';
import { COMMON, GROUND } from '../render/glsl.js';

const HEAD = 'in vec4 aB; in vec4 aV; in vec4 iTile;', UNI = 'uniform vec4 uPush[6]; uniform vec2 uRing; uniform float uW; uniform sampler2D tLeaf,tGround;';
/** Where a blade stands and what colour the ground is there. The painting is baked once, so this costs two reads. */
// All vertices in a blade or plant share the same root and base height.
// A zero-height plant already collapses to one point. Skip the wind, time
// and lighting work for it without changing the shape of any visible plant.
const ROOT = /* glsl */`
  float c=iTile.w>1.5?-1.:1., s=mod(iTile.w,2.)>.5?-1.:1.; vec2 r=(aB.xy-.5)*vec2(c,s); if(iTile.w>3.5) r=r.yx; vec2 xz=iTile.xy+(r+.5)*iTile.z;
  float dist=distance(xz,uCam.xz);
  if(dist>=uRing.y){ gl_Position=vec4(2.,2.,2.,1.); return; }
  vec4 land=landAt(xz); vec3 gn=norAt(xz); vec4 bio=bioAt(xz), st=stateAt(xz), gm=textureLod(tGround,xz/WORLD+.5,0.);
  Gd g; g.c=gm.rgb*gm.rgb; g.grass=gm.a; float brn=smoothstep(.12,.55,st.x); g.c=mix(g.c,S(44.,38.,37.),brn*.94)*(1.-.42*st.z*(1.-bio.w)); g.grass*=1.-brn*.97; g.c=mix(g.c,S(232.,240.,250.),smoothstep(.2,.6,st.w)); g.grass*=1.-st.w*.7; g.grass*=1.-smoothstep(.10,.34,digAt(xz).y);
  vec3 root=vec3(xz.x,land.r-.03,xz.y); float ring=smoothstep(uRing.y,uRing.y*.8,dist)*smoothstep(max(uRing.x,.01)*.72,max(uRing.x,.01),dist+.01)*smoothstep(uRing.y*.62+12.,uRing.y*.4+6.,uCam.y-land.r);`;
const BAKE = 2048, MAP = 1024, OFF = 18; // OFF: where the first square of the land falls on the canvas: (−1550+400)/25 = −46, and −46 mod 32 = 18
/** How much of a tile is drawn: tiles are sorted into these, so that no blade is worked out only to be thrown away. */
const PARTS = [1, 0.72, 0.5, 0.34, 0.22, 0.12, 0.05];
/** Where each kind of plant grows: daisies, poppies, lupins, ferns, broad leaves, toadstools. */
const ON = ['bio.x*smoothstep(.48,.64,k)+bio.z*smoothstep(.60,.72,k)*.7+bio.w*smoothstep(.72,.82,k)*.5+bio.y*smoothstep(.62,.74,k)*.5', 'bio.x*smoothstep(.55,.68,f3)*.9+bio.y*smoothstep(.70,.80,f3)*.4', 'bio.x*smoothstep(.56,.68,f2)+bio.z*smoothstep(.62,.74,f2)*.6',
  'bio.x*smoothstep(.50,.62,f2)*.9+bio.z*smoothstep(.36,.52,f2)', 'bio.z*smoothstep(.40,.56,k)+bio.x*smoothstep(.62,.74,k)*.5', '(bio.x+bio.z*.8)*smoothstep(.54,.66,vnoise(xz*.33+9.))'];
const GROWS = 'float clump=vnoise(xz*.55), m=vnoise(xz*.07+3.), dens=g.grass*smoothstep(.10,.38,clump*.5+m*.62);';

export class Grass {
  constructor(R, atlas, push) {
    this.R = R; this.map = R.target(BAKE, BAKE, { type: THREE.UnsignedByteType }); const rep = t => { t.texture.wrapS = t.texture.wrapT = THREE.RepeatWrapping; return t; }, mid = this.mid = { value: new THREE.Vector2(ST.x0 + HALF, ST.z0 + HALF) }; rep(this.map);
    // The painting wraps round: a place keeps its spot on the canvas for as long as it is on the stage, so moving on means painting only what is new.
    const SPOT = 'uniform vec2 uMid; in vec2 uv0; vec2 spot(){ vec2 q=(uv0-.5)*WORLD; return q+WORLD*floor((uMid-q)/WORLD+.5); }';
    this.paint = R.pass('ground-bake', `${COMMON}${GROUND} ${SPOT} out vec4 o; void main(){ vec2 xz=spot(); vec4 l=landAt(xz); Ground g=groundAt(vec3(xz.x,l.r,xz.y),norAt(xz),l,bioAt(xz),vec4(0),.6); o=vec4(sqrt(clamp(g.c,0.,1.)),clamp(g.grass,0.,1.)); }`, { uMid: mid });
    const ask = (name, out) => ({ t: R.target(MAP, MAP, { type: THREE.UnsignedByteType }), a: new Uint8Array(MAP * MAP * 4), m: R.pass(name, `${COMMON} ${SPOT} uniform sampler2D tGround; out vec4 o; void main(){ vec2 xz=spot(); struct Q{float grass;} g; g.grass=texture(tGround,uv0).a; vec4 bio=bioAt(xz); float k=vnoise(xz*.10+20.), f2=vnoise(xz*.16+50.), f3=vnoise(xz*.21+80.), can=step(.33,g.grass+bio.w*.5); ${out} }`, { uMid: mid, tGround: { value: this.map.texture } }) });
    this.asks = [ask('grass-survey', `${GROWS} o=vec4(dens,${ON.slice(0, 3).map(e => `(${e})*can`).join(',')});`),
      ask('plant-survey', `float c=max(max(smoothstep(.5,.66,k),smoothstep(.45,.6,f2)*.9)*step(.45,bio.x),max(max(smoothstep(.62,.72,k)*.7*step(.45,bio.y),max(smoothstep(.34,.5,f2),smoothstep(.58,.7,k))*step(.45,bio.z)),smoothstep(.7,.8,k)*.6)); o=vec4(${ON.slice(3).map(e => `(${e})*can`).join(',')},c*can);`)];
    this.known = new Uint8Array(32 * 32); this.over(0, 0, 32, 32, true); this.build(atlas, push);
  }
  /** Paint a rectangle of the stage, in squares of 25 m counted over the whole land, and find out how thick grass, each kind of meadow plant and
   *  the cards of flowers can stand there. The answer comes back from the graphics chip a little later; until then a place is taken to be full. */
  over(x, z, w, h, now) {
    const R = this.R, gl = R.gl, go = (m, t, S) => { const e = S / 32; t.scissorTest = true; t.scissor.set(x * e, z * e, w * e, h * e); R.fs(m, t); }; go(this.paint, this.map, BAKE); for (const q of this.asks) go(q.m, q.t, MAP);
    const e = MAP / 32, done = (q, b) => { for (let r = 0; r < h * e; r++) q.a.set(b.subarray(r * w * e * 4, (r + 1) * w * e * 4), ((z * e + r) * MAP + x * e) * 4); }, mark = v => { for (let j = z; j < z + h; j++) for (let i = x; i < x + w; i++) this.known[j * 32 + i] = v; }; for (const r of this.rings || []) r.seen.clear(); mark(0); const bufs = this.asks.map(() => new Uint8Array(w * h * e * e * 4));
    if (now) { this.asks.forEach((q, i) => { gl.readRenderTargetPixels(q.t, x * e, z * e, w * e, h * e, bufs[i]); done(q, bufs[i]); }); mark(1); return; }
    const mine = this.wave = (this.wave || 0) + 1; Promise.all(this.asks.map((q, i) => R.fetch(q.t, x * e, z * e, w * e, h * e, bufs[i]))).then(() => { if (this.last > mine) return; this.asks.forEach((q, i) => done(q, bufs[i])); mark(1); for (const r of this.rings || []) r.seen.clear(); }).catch(() => {});
  }
  /** The stage has gone dx, dz squares on. */
  moved(dx, dz) {
    this.mid.value.set(ST.x0 + HALF, ST.z0 + HALF); if (Math.abs(dx) > 31 || Math.abs(dz) > 31) { this.last = (this.wave || 0) + 1; this.over(0, 0, 32, 32); return; }
    const spans = (from, n) => { const a = ((from % 32) + 32 + OFF) % 32, k = Math.min(n, 32 - a); return n - k > 0 ? [[a, k], [0, n - k]] : [[a, k]]; };
    if (dx) for (const [a, k] of spans(dx > 0 ? ST.ox + 32 - dx : ST.ox, Math.abs(dx))) this.over(a, 0, k, 32); if (dz) for (const [a, k] of spans(dz > 0 ? ST.oz + 32 - dz : ST.oz, Math.abs(dz))) this.over(0, a, 32, k);
  }
  /** The thickest growth anywhere on a tile, remembered: nothing makes grass denser than the survey found it. */
  thick(r, ix, iz) {
    const key = (iz + 4000) * 8000 + ix + 4000; let v = r.seen.get(key); if (v !== undefined) return v; v = 0; const e = MAP / 800, M = MAP - 1, x0 = Math.floor((ix * r.size + 400) * e) - 1, x1 = Math.ceil(((ix + 1) * r.size + 400) * e) + 1, z0 = Math.floor((iz * r.size + 400) * e) - 1, z1 = Math.ceil(((iz + 1) * r.size + 400) * e) + 1, c = r.ch & 3, a = this.asks[r.ch >> 2].a, K = this.known;
    if (!K[((z0 & M) >> 5) * 32 + ((x0 & M) >> 5)] || !K[((z1 & M) >> 5) * 32 + ((x1 & M) >> 5)] || !K[((z0 & M) >> 5) * 32 + ((x1 & M) >> 5)] || !K[((z1 & M) >> 5) * 32 + ((x0 & M) >> 5)]) return 0.8;
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) { const q = a[((z & M) * MAP + (x & M)) * 4 + c]; if (q > v) v = q; } v /= 255; r.seen.set(key, v); return v;
  }
  build(atlas, push) {
    const R = this.R, q = R.q.grass; this.meshes?.forEach(m => m.remove()); this.meshes = []; this.rings = [];
    const thin = { high: 0.95, ultra: 0.86 }[R.qname] ?? 1, defs = [{ from: 3, to: 12, lo: 1 - 0.6 * thin, size: 2.5, half: 6, near: 0, far: 15, n: 264, blades: 3, seg: 5, w: 0.0082, h: 1.06 }, { from: 14, to: 40, lo: 1 - 0.66 * thin, size: 7, half: 26, near: 14, far: 62, n: 425, blades: 4, seg: 2, w: 0.021, h: 1.04 }, { from: 60, to: 150, lo: 1 - 0.55 * thin, size: 18, near: 60, far: 215, n: 410, blades: 2, seg: 1, w: 0.125, h: 1.15 }];
    for (const [k, d] of defs.entries()) {
      const r = rng(k + 60), pos = [], b = [], v = [], idx = [];
      for (let i = 0; i < Math.round(d.n * q); i++) {
        const x = r(), z = r(), hue = r();
        for (let j = 0; j < d.blades; j++) {
          const ox = x + r.range(-0.09, 0.09) / d.size, oz = z + r.range(-0.09, 0.09) / d.size, a = r() * TAU, h = r.range(0.55, 1.25), one = r(), lean = r.range(0.1, 0.5), base = pos.length / 3; // both edges of a blade must share these, or it opens like a book
          for (let s = 0; s <= d.seg; s++) { const t = s / d.seg; for (const e of s === d.seg ? [0] : [-1, 1]) { pos.push(e, t, 0); b.push(ox, oz, a, h); v.push(hue, one, lean, i / (d.n * q)); } }
          for (let s = 0; s < d.seg; s++) { const p = base + s * 2; if (s === d.seg - 1) idx.push(p, p + 1, p + 2); else idx.push(p, p + 1, p + 2, p + 2, p + 1, p + 3); }
        }
      }
      const surf = R.surface({
        name: 'grass', attrs: HEAD, uni: UNI, fns: 'struct Gd{vec3 c;float grass;};', vary: 'V vec3 vC; V float vT; V float vEm; V float vX;', side: THREE.DoubleSide, uniforms: { uPush: { value: push }, uRing: { value: new THREE.Vector2(d.near, d.far) }, uW: { value: d.w / Math.sqrt(q) }, tLeaf: { value: atlas }, tGround: { value: this.map.texture } },
        vert: ROOT + /* glsl */`
          // tufts: neighbours share a lean, a height and a tint
          vec2 tq=xz/.62+(vec2(vnoise(xz*.9),vnoise(xz*.9+40.))-.5)*1.5, tuft=h22(floor(tq)+91.);
          ${GROWS} float few=mix(1.,${d.lo.toFixed(3)},sat((dist-${d.from.toFixed(1)})/${(d.to - d.from).toFixed(1)})), aw=aV.w/few;
          float hgt=(bio.x*mix(.20,.50,m)+bio.y*mix(.42,.86,m)+bio.z*mix(.18,.52,m)+bio.w*.26)*aB.w*(.5+.5*clump+.55*tuft.y)*${d.h.toFixed(2)}*ring*smoothstep(aw-.12,aw+.02,dens*1.12); hgt*=mix(.52,1.,smoothstep(26.,58.,distance(xz,vec2(${VILLAGE.x.toFixed(1)},${VILLAGE.z.toFixed(1)}))+8.*vnoise(xz*.12))); // sheep, feet and scythes keep the village green short
          { float cd=distance(root+vec3(0.,hgt*.6,0.),uCam); hgt*=smoothstep(.12,.75,cd); }
          if(hgt==0.){ gl_Position=vec4(2.,2.,2.,1.); return; }
          float t=position.y, tl=timeAt(root); vec3 w=windAt(root+vec3(0,.4,0)); vec4 ac=accelAt(root+vec3(0,.5,0)); float sp=length(w), an=tuft.x*6.283+(aB.z-3.14)*.55;
          vec2 fc=vec2(cos(an),sin(an)); vec3 lean=vec3(fc.y,0,-fc.x)*(.12+aV.z*1.5)+w*(.050+.032*sin(tl*(3.+aV.y*2.)+xz.x*.8+xz.y*.6))+vec3(ac.x,0.,ac.z)*.05;
          for(int i=0;i<6;i++){ vec2 e=xz-uPush[i].xz; float R=uPush[i].w; float k=smoothstep(R,0.,length(e))*step(abs(land.r-uPush[i].y),R+1.); lean+=vec3(e.x,0,e.y)/max(length(e),.05)*k*1.9; hgt*=1.-.4*k; }
          float up=clamp(ac.y*.03,-.9,.8); float L=length(lean.xz); vec3 ld=vec3(lean.x,0,lean.z)/max(L,1e-3); L=min(L*(1.-max(up,0.)*.9)+max(-up,0.)*2.4,2.1)+.02;
          // each blade is an arc of a circle: L is how far round it goes
          float a=L*t; wpos=root+(vec3(0,1,0)*sin(a)+ld*(1.-cos(a)))/L*hgt*(1.+max(up,0.)*.35); vec3 tan_=vec3(0,cos(a),0)+ld*sin(a); vec3 view=normalize(uCam-wpos);
          vec3 sd=normalize(vec3(fc.x,0,fc.y)), cr=cross(tan_,view); sd=normalize(sd+sign(dot(cr,sd))*normalize(cr+1e-4)*.8); float pl=step(.86,aV.y)*step(.35,fract(aV.x*7.3))*bio.y*smoothstep(.55,.62,t)*(1.-smoothstep(.93,1.,t)); float wd=max(uW*(.8+.6*aV.y),dist*${k ? '.00085' : '.00105'})*pow(few,-.88)*(.35+.65*smoothstep(.4,2.6,dist))*(1.-pow(t,2.4))*(1.+pl*2.6); hgt*=1.+.25*pl; wpos+=sd*position.x*wd*step(.02,hgt);
          vec3 fn=normalize(cross(sd,tan_)); fn*=sign(dot(fn,view)); float far=smoothstep(8.,70.,dist); wnor=normalize(mix(fn*.75+sd*position.x*.7+vec3(0,.75,0),gn*1.2+fn*.25,far*.85));
          vec3 tip=S(112.,134.,50.)*bio.x+S(222.,190.,126.)*bio.y+S(104.,140.,60.)*bio.z+S(180.,196.,190.)*bio.w; float sun=smoothstep(.52,.78,vnoise(xz*.13)+.3*(tuft.y-.5)); tip=mix(tip,mix(S(206.,188.,92.),S(236.,204.,136.),bio.y),sun*(1.-bio.w)*.34); tip=mix(tip,S(196.,168.,104.),step(.90,aV.y)*.5*(1.-bio.w));
          vec3 rc=mix(g.c,mix(g.c,tip,.42)*.62,1.-far); vC=mix(rc,mix(mix(g.c*1.3,tip,mix(.78,.62,far)),S(238.,214.,158.),pl*.7),smoothstep(0.,1.,t*mix(1.,.8,far)))*(.76+.3*aV.x+.24*tuft.y); vC*=1.+min(sp*.012,.25)*t; vC=mix(vC,S(230.,238.,250.),st.w*t*.8); vT=t; vX=position.x; vEm=st.y*step(.3,aV.y)*(1.-t)*6.;`,
        frag: 'albedo=vC*(.88+.26*smoothstep(-.12,.12,vX)); trans=.35+.4*vT; gloss=.10*vT; ao=.6+.4*vT; emis=vEm; albedo=mix(albedo,vec3(1.,.28,.05),sat(vEm*.2));',
      });
      // the same blade with fewer joints, for tiles a few steps away
      let far = null; const per = d.seg * 2 + 1; if (d.seg === 5) { far = []; for (let p = 0; p < pos.length / 3; p += per) far.push(p, p + 1, p + 4, p + 4, p + 1, p + 5, p + 4, p + 5, p + 8, p + 8, p + 5, p + 9, p + 8, p + 9, p + 10); } else if (d.seg === 2) { far = []; for (let p = 0; p < pos.length / 3; p += per) far.push(p, p + 1, p + 4); }
      this.ring({ ...d, order: 1 + k * 2, ch: 0, need: (D, f) => f * Math.min(1, D * 1.12 + 0.13) }, pos, b, v, idx, surf, far);
    }
    this.meadow(push, atlas, q);
    // further off, flowers and ferns are cards on the same tiles
    const r = rng(5), pos = [], b = [], v = [], idx = [], n = Math.round(240 * Math.sqrt(q));
    for (let i = 0; i < n; i++) { const x = r(), z = r(), a = r() * TAU, h = r.range(0.7, 1.25), hue = r(), k = r(); for (let c = 0; c < 2; c++) { const o = pos.length / 3; for (const [px, py] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) { pos.push(px, py, c); b.push(x, z, a + c * 1.57, h); v.push(hue, k, 0, i / n); } idx.push(o, o + 1, o + 2, o, o + 2, o + 3); } }
    const fl = R.surface({
      name: 'flower', attrs: HEAD, uni: UNI, fns: 'struct Gd{vec3 c;float grass;};', vary: 'V vec2 vU; V vec3 vC; V vec3 vG; V float vK;', side: THREE.DoubleSide, uniforms: { uPush: { value: push }, uRing: { value: new THREE.Vector2(16, 62) }, uW: { value: 1 }, tLeaf: { value: atlas }, tGround: { value: this.map.texture } },
      vert: ROOT + /* glsl */`
        float k=vnoise(xz*.10+20.), f2=vnoise(xz*.16+50.); float tile=${TILE.FERN}.,sz=.5; vC=S(74.,104.,42.); float on=0.;
        if(bio.x>.5){ on=smoothstep(.5,.66,k); if(aV.x<.70){tile=${TILE.DAISY}.;vC=mix(S(255.,206.,54.),S(250.,244.,226.),step(.5,f2));sz=mix(.20,.30,aV.y);} else {on=smoothstep(.45,.6,f2)*.9;sz=.46;vC=mix(S(62.,96.,38.),S(120.,122.,44.),aV.y*aV.y);} }
        else if(bio.y>.5){ on=smoothstep(.62,.72,k)*.7; tile=${TILE.DAISY}.; vC=mix(S(255.,190.,60.),S(250.,120.,60.),aV.y); sz=.4; }
        else if(bio.z>.5){ if(aV.x<.62){ on=smoothstep(.34,.5,f2); tile=${TILE.FROND}.; sz=.62; vC=mix(S(28.,66.,34.),S(72.,108.,44.),aV.y); } else { on=smoothstep(.58,.7,k); tile=${TILE.DAISY}.; vC=f2<.4?S(255.,206.,70.):f2<.58?S(250.,240.,250.):S(228.,96.,168.); sz=.3; } }
        else { on=smoothstep(.7,.8,k)*.6; tile=${TILE.DAISY}.; vC=mix(S(150.,190.,255.),S(220.,200.,255.),aV.y); sz=.3; }
        on*=step(.35,g.grass+bio.w*.5)*step(aV.w,on)*ring; vK=tile; float hh=sz*aB.w*on*(1.-st.x)*(1.-.6*st.w);
        if(hh==0.){ gl_Position=vec4(2.,2.,2.,1.); return; }
        float tl=timeAt(root); vec3 w=windAt(root+vec3(0,.4,0)); vec4 ac=accelAt(root+vec3(0,.5,0));
        vec3 lean=w*(.05+.02*sin(tl*3.+xz.x+xz.y))+vec3(ac.x,0.,ac.z)*.05; for(int i=0;i<6;i++){ vec2 e=xz-uPush[i].xz; float kk=smoothstep(uPush[i].w,0.,length(e)); lean+=vec3(e.x,0,e.y)/max(length(e),.05)*kk*1.4; } lean*=min(1.,1.2/max(length(lean),.001));
        vec3 up=normalize(vec3(0,1,0)+lean*position.y), sd=vec3(cos(aB.z),0,sin(aB.z)); wpos=root+up*position.y*hh+sd*position.x*hh*.5; wnor=normalize(gn+vec3(0,.5,0));
        vU=vec2((mod(tile,4.)+.5+position.x*.485)/4.,(floor(tile/4.)+.99-position.y*.98)/4.); vG=mix(g.c,S(96.,120.,40.),.5);`,
      alpha: 'vec4 tx=texture(tLeaf,vU); if(tx.a<.4) discard;', frag: `float pet=vK==${TILE.FERN}.?1.:smoothstep(.75,.95,tx.g); albedo=mix(vG,vC,pet)*(.45+tx.r*.75); trans=.6; if(vK==${TILE.DAISY}.&&tx.g>.5&&tx.g<.75) albedo=S(240.,170.,30.);`,
    });
    this.ring({ size: 7, near: 16, far: 62, ch: 7, order: 4, need: D => D < 0.004 ? 0 : D * 1.06 + 0.01 }, pos, b, v, idx, fl);
  }
  /** Close to the eye every plant is modelled: petals, cups, spikes, arching fronds, broad leaves, toadstools. */
  meadow(push, atlas, q) {
    const r = rng(17), n = Math.round(13 * Math.sqrt(q)), lots = [0, 1, 2, 3, 4, 5].map(() => ({ pos: [], b: [], v: [], idx: [], far: [], nor: [], tex: [] })); let H, O, pos, b, v, idx, far, nor, tex; const both = (...t) => { idx.push(...t); far.push(...t); }; const V = (x, y, z, nx, ny, nz, m, t = 0, u = 0, w = 0) => { pos.push(x, y, z); nor.push(nx, ny, nz); tex.push(m, t, u, w); b.push(...H); v.push(...O); return pos.length / 3 - 1; };
    const stem = (x, z, y0, y1, w, bend, a) => { const c = Math.cos(a), s = Math.sin(a), P = []; for (let i = 0; i <= 3; i++) { const t = i / 3, o = bend * t * t; for (const e of [-1, 1]) P.push(V(x + c * o - s * w * e, y0 + (y1 - y0) * t, z + s * o + c * w * e, c, 0.3, s, 0, t)); } for (let i = 0; i < 3; i++) both(P[i * 2], P[i * 2 + 1], P[i * 2 + 2], P[i * 2 + 1], P[i * 2 + 3], P[i * 2 + 2]); return [x + c * bend, y1, z + s * bend]; };
    const petals = ([x, y, z], k, len, w, rise, m, tilt) => { for (let i = 0; i < k; i++) { const a = i / k * TAU + tilt, c = Math.cos(a), s = Math.sin(a), at = (t, e, h) => [x + c * len * t - s * w * e, y + h, z + s * len * t + c * w * e], N = [-c * rise, 1, -s * rise], q1 = at(0.12, 0.3, 0), q2 = at(0.12, -0.3, 0), q3 = at(0.68, 1, rise * len * 0.62), q4 = at(0.68, -1, rise * len * 0.62), q5 = at(1, 0, rise * len * 0.8 - len * 0.06), I = [q1, q2, q3, q4, q5].map((p, j) => V(...p, ...N, m, [0, 0, 0.7, 0.7, 1][j])); both(I[0], I[1], I[2], I[1], I[3], I[2], I[2], I[3], I[4]); } };
    const dome = ([x, y, z], R, h, m, sides, under) => { const c = V(x, y + h, z, 0, 1, 0, m, 1), A = [], B = []; for (let i = 0; i <= sides; i++) { const a = i / sides * TAU, u = Math.cos(a), w = Math.sin(a); A.push(V(x + u * R * 0.62, y + h * 0.76, z + w * R * 0.62, u * 0.6, 0.8, w * 0.6, m, 0.6, a)); B.push(V(x + u * R, y, z + w * R, u, 0.12, w, m, 0, a)); } for (let i = 0; i < sides; i++) { both(c, A[i + 1], A[i], A[i], A[i + 1], B[i], B[i], A[i + 1], B[i + 1]); } if (under) { const d = V(x, y + h * 0.25, z, 0, -1, 0, 5, 0); for (let i = 0; i < sides; i++) { const a = i / sides * TAU, a2 = (i + 1) / sides * TAU; both(d, V(x + Math.cos(a) * R, y, z + Math.sin(a) * R, 0, -1, 0, 5, 1), V(x + Math.cos(a2) * R, y, z + Math.sin(a2) * R, 0, -1, 0, 5, 1)); } } };
    const blade = (a, len, w, up, fall, m, seg) => { const c = Math.cos(a), s = Math.sin(a), P = []; for (let i = 0; i <= seg; i++) { const t = i / seg, o = len * (t - 0.12 * t * t), y = 0.02 + len * (up * t - fall * t * t), ny = 1, nr = -(up - 2 * fall * t), ww = m === 3 ? w : w * Math.pow(Math.sin(Math.PI * (0.08 + 0.9 * t)), 0.7); for (const e of [-1, 0, 1]) P.push(V(c * o - s * ww * e, y - Math.abs(e) * ww * (m === 3 ? 0.3 : -0.3), s * o + c * ww * e, c * nr - s * e * 0.4, ny, s * nr + c * e * 0.4, m, t, e)); } for (let i = 0; i < seg; i++) for (let j = 0; j < 2; j++) { const q0 = i * 3 + j, st = seg > 3 ? 6 : 3; idx.push(P[q0], P[q0 + 3], P[q0 + 1], P[q0 + 1], P[q0 + 3], P[q0 + 4]); if (st === 3 || i % 2 === 0) far.push(P[q0], P[q0 + st], P[q0 + 1], P[q0 + 1], P[q0 + st], P[q0 + st + 1]); } };
    for (let i = 0; i < n * 7; i++) {
      const kind = i % 7; ({ pos, b, v, idx, far, nor, tex } = lots[kind > 3 ? kind - 1 : kind]); H = [r(), r(), r() * TAU, r.range(0.75, 1.25)]; O = [r(), r(), kind, Math.floor(i / 7) / n];
      if (kind === 0 || kind === 1) for (let k = 0; k < 3; k++) { const a = r() * TAU, d = r.range(0.02, 0.2), t = stem(Math.cos(a) * d, Math.sin(a) * d, -0.02, r.range(0.55, 1), 0.006, r.range(-0.1, 0.1), a); if (kind) { petals(t, 5, 0.15, 0.085, 1.15, 1, a); dome([t[0], t[1] + 0.012, t[2]], 0.035, 0.045, 2, 5); } else { petals(t, 9, 0.135, 0.026, 0.12, 1, a); dome(t, 0.036, 0.028, 2, 6); } if (!k) for (let j = 0; j < 3; j++) blade(a + j * 2.1, 0.3, 0.02, 0.7, 0.5, 0, 2); }
      else if (kind === 2) { const t = stem(0, 0, -0.02, 1, 0.009, r.range(-0.1, 0.1), 0); for (let k = 0; k < 26; k++) { const u = k / 26, a = k * 2.4, c = Math.cos(a), s = Math.sin(a), R = 0.075 * (1 - u * 0.8), y = 0.42 + u * 0.56, x = t[0] * y * y, I = [V(x, y + 0.03, 0, c, 0.4, s, 1, u), V(x + c * R - s * 0.02, y, s * R + c * 0.02, c, 0.5, s, 1, u), V(x + c * R * 1.1, y - 0.045, s * R * 1.1, c, -0.2, s, 1, u * 0.5), V(x + c * R + s * 0.02, y, s * R - c * 0.02, c, 0.5, s, 1, u)]; both(I[0], I[1], I[2], I[0], I[2], I[3]); } for (let j = 0; j < 5; j++) blade(j * 1.26, 0.34, 0.03, 0.75, 0.6, 0, 2); }
      else if (kind === 3 || kind === 4) for (let j = 0; j < 9; j++) blade(j * 2.4 + r.range(-0.2, 0.2), r.range(0.75, 1.1), 0.2, lerp(1.35, 0.55, j / 8), lerp(1.0, 0.75, j / 8), 3, 4);
      else if (kind === 5) for (let j = 0; j < 7; j++) blade(j * 0.9 + r.range(-0.2, 0.2), r.range(0.5, 0.75), r.range(0.13, 0.19), r.range(0.8, 1.3), r.range(0.7, 1.0), 6, 4);
      else for (let k = 0; k < 4; k++) { const a = r() * TAU, d = k ? r.range(0.12, 0.34) : 0, h = k ? r.range(0.2, 0.5) : 0.62, t = stem(Math.cos(a) * d, Math.sin(a) * d, -0.03, h, h * 0.1, 0.03, a), t2 = stem(Math.cos(a) * d, Math.sin(a) * d, -0.03, h, h * 0.1, 0.03, a + 1.57); void t2; dome([t[0], t[1] - h * 0.12, t[2]], h * 0.52, h * 0.42, 4, 9, true); }
    }
    const S = this.R.surface({
      name: 'meadow', attrs: HEAD + ' in vec4 aT;', uni: UNI, fns: 'struct Gd{vec3 c;float grass;};', vary: 'V vec4 vT; V vec3 vC; V vec3 vG; V vec2 vU;', side: THREE.DoubleSide, uniforms: { uPush: { value: push }, uRing: { value: new THREE.Vector2(0, 19) }, uW: { value: 1 }, tLeaf: { value: atlas }, tGround: { value: this.map.texture } },
      vert: ROOT + /* glsl */`
        float k=vnoise(xz*.10+20.), f2=vnoise(xz*.16+50.), f3=vnoise(xz*.21+80.), kd=aV.z, on=0., sz=.3; vC=S(250.,244.,226.);
        if(kd<.5){ on=${ON[0]}; vC=mix(S(255.,212.,70.),S(252.,248.,236.),step(.5,f2)); vC=mix(vC,S(255.,150.,40.),bio.y); vC=mix(vC,S(150.,176.,255.),bio.w); sz=.32; }
        else if(kd<1.5){ on=${ON[1]}; vC=mix(S(226.,38.,30.),S(255.,110.,40.),aV.x*aV.x); sz=.44; }
        else if(kd<2.5){ on=${ON[2]}; vC=mix(S(96.,84.,210.),S(214.,92.,186.),step(.55,f3)); sz=.62; }
        else if(kd<4.5){ on=${ON[3]}; vC=mix(S(58.,104.,36.),S(112.,136.,44.),aV.y); vC=mix(vC,S(36.,92.,42.),bio.z*.7); vC=mix(vC,S(176.,110.,40.),bio.x*step(.7,aV.x)); sz=.56; }
        else if(kd<5.5){ on=${ON[4]}; vC=mix(S(44.,96.,46.),S(92.,136.,52.),aV.y); sz=.46; }
        else { on=${ON[5]}; vC=mix(S(206.,44.,28.),S(196.,132.,70.),step(.45,vnoise(xz*.4+70.))); sz=.24*(.6+.8*aV.x); }
        on*=step(.35,g.grass+bio.w*.5)*step(aV.w,on)*ring; float hh=sz*aB.w*on*(1.-st.x)*(1.-.6*st.w)*smoothstep(.1,.7,distance(root+vec3(0.,sz*.6,0.),uCam));
        if(hh==0.){ gl_Position=vec4(2.,2.,2.,1.); return; }
        float tl=timeAt(root); vec3 w=windAt(root+vec3(0,.4,0)); vec4 ac=accelAt(root+vec3(0,.5,0));
        float ca=cos(aB.z), sa=sin(aB.z), y=position.y; vec3 lp=vec3(position.x*ca-position.z*sa,y,position.x*sa+position.z*ca), ln=vec3(normal.x*ca-normal.z*sa,normal.y,normal.x*sa+normal.z*ca);
        vec3 lean=w*(.05+.022*sin(tl*3.4+xz.x+xz.y+y*1.5))+vec3(ac.x,0.,ac.z)*.05; for(int i=0;i<6;i++){ vec2 e=xz-uPush[i].xz; float kk=smoothstep(uPush[i].w,0.,length(e)); lean+=vec3(e.x,0,e.y)/max(length(e),.05)*kk*1.2; } lean*=min(1.,1.1/max(length(lean),.001)); if(kd>5.5) lean*=.12;
        wpos=root+lp*hh+lean*y*y*hh*.9; wpos.y-=dot(lean,lean)*y*y*hh*.3; wnor=normalize(ln+lean*.3+vec3(0.,.25,0.)); vT=aT; vG=mix(g.c,S(84.,116.,40.),.6); vC*=.86+.28*aV.y;
        vU=aT.x>2.5&&aT.x<3.5?vec2((mod(${TILE.FROND}.,4.)+.02+aT.y*.96)/4.,(floor(${TILE.FROND}./4.)+.5+aT.z*.485)/4.):vec2(aT.y,aT.z);`,
      alpha: 'if(vT.x>2.5&&vT.x<3.5){ if(texture(tLeaf,vU).a<.38) discard; }',
      frag: /* glsl */`
        float m=vT.x; trans=.6; if(m<.5){ albedo=vG*(.55+.7*vT.y); } else if(m<1.5){ albedo=vC*(.62+.5*vT.y); trans=.75; } else if(m<2.5){ albedo=mix(S(150.,84.,16.),S(250.,190.,50.),vT.y); trans=.2; }
        else if(m<3.5){ vec4 tx=texture(tLeaf,vU); albedo=vC*(.40+tx.r*.95)*(.6+.5*vT.y); }
        else if(m<4.5){ float sp=length(fract(vec2(vT.z*1.6,vT.y*2.4)+.5*step(.3,vT.y))-.5); albedo=mix(vC*(.6+.55*vT.y),S(250.,240.,222.),smoothstep(.26,.18,sp)*step(vC.g*2.2,vC.r)); trans=.25; gloss=.35; }
        else if(m<5.5){ albedo=S(226.,206.,176.)*(.55+.3*sin(vT.z*40.)); trans=.4; }
        else { float rib=smoothstep(.10,.02,abs(vT.z))+.5*smoothstep(.2,.05,abs(fract(vT.y*7.-abs(vT.z)*1.6)-.5)); albedo=mix(vC,S(168.,196.,110.),sat(rib)*.45)*(.6+.5*vT.y); trans=.55; gloss=.28; }`,
    });
    lots.forEach((l, k) => this.ring({ size: 4, near: 0, half: 7, far: 19, ch: 1 + k, need: D => D < 0.004 ? 0 : D * 1.06 + 0.015 }, l.pos, l.b, l.v, l.idx, S, l.far, { normal: new THREE.Float32BufferAttribute(l.nor, 3), aT: new THREE.Float32BufferAttribute(l.tex, 4) }));
  }
  /** One ring of tiles. Its plants are stored in the order they thin out, so a part of a tile is simply its beginning. */
  ring(d, pos, b, v, idx, surf, far, more = {}) {
    const cap = Math.ceil((2 * d.far / d.size + 2) ** 2), A = { position: new THREE.Float32BufferAttribute(pos, 3), aB: new THREE.Float32BufferAttribute(b, 4), aV: new THREE.Float32BufferAttribute(v, 4), ...more }, probe = new THREE.BufferGeometry(); probe.setIndex(idx); const near = probe.index; let away = near; if (far) { probe.setIndex(far); away = probe.index; }
    const W = A.aV.array, sets = (far ? [near, away] : [near]).map(ix => PARTS.map(p => {
      const g = new THREE.InstancedBufferGeometry(); for (const k in A) g.setAttribute(k, A[k]); g.setIndex(ix); let e = ix.count; if (p < 1) { let lo = 0, hi = ix.count / 3; while (lo < hi) { const m = lo + hi >> 1; if (W[ix.array[m * 3] * 4 + 3] <= p) lo = m + 1; else hi = m; } e = lo * 3; } g.setDrawRange(0, e);
      const t = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute('iTile', t); g.instanceCount = 0; const m = this.R.add(g, surf, { shadow: false, order: d.order ?? 1 }); m.visible(false); this.meshes.push(m); return { g, t, m, n: 0, changed: false, sent: 0 };
    }));
    this.rings.push({ lo: 1, from: 0, to: 1, half: 1e9, ...d, sets, seen: new Map() });
  }
  update(cam, frustum, T) {
    const box = this._b ||= new THREE.Box3();
    const up = cam.y - T.height(cam.x, cam.z);
    for (const r of this.rings) {
      for (const l of r.sets) for (const p of l) p.n = 0; if (up > r.far * 0.62 + 40) { for (const l of r.sets) for (const p of l) p.m.visible(false); continue; } const s = r.size, c0x = Math.floor(cam.x / s), c0z = Math.floor(cam.z / s), R = Math.ceil(r.far / s);
      for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
        const x = (c0x + i) * s, z = (c0z + j) * s, dx = Math.max(x - cam.x, 0, cam.x - x - s), dz = Math.max(z - cam.z, 0, cam.z - z - s), dd = dx * dx + dz * dz; if (dd > r.far * r.far) continue;
        const fx = Math.max(Math.abs(x - cam.x), Math.abs(x + s - cam.x)), fz = Math.max(Math.abs(z - cam.z), Math.abs(z + s - cam.z)); if (r.near && fx * fx + fz * fz < r.near * r.near * 0.5) continue;
        if (x < ST.x0 + 2 || z < ST.z0 + 2 || x + s > ST.x0 + 798 || z + s > ST.z0 + 798) continue; const D = this.thick(r, c0x + i, c0z + j); if (D < 0.004) continue;
        const h = T.height(x + s / 2, z + s / 2), v = s * 0.8 + 1.5; box.min.set(x - 0.6, h - v, z - 0.6); box.max.set(x + s + 0.6, h + v, z + s + 0.6); if (!frustum.intersectsBox(box)) continue;
        const near = Math.sqrt(dd), u = Math.min(1, Math.max(0, (near - r.from) / (r.to - r.from))), need = r.need(D, 1 + (r.lo - 1) * u); let k = PARTS.length - 1; while (k > 0 && PARTS[k] < need) k--;
        const p = r.sets[r.sets.length > 1 && near > r.half ? 1 : 0][k], hsh = Math.abs(((c0x + i) * 73856093) ^ ((c0z + j) * 19349663)) % 5; const a = p.t.array, o = p.n++ * 4;
        // Tile origins and sizes are exact integers or half-integers. The
        // camera and wind may move without changing the packed tile list.
        if (a[o] !== x || a[o + 1] !== z || a[o + 2] !== s || a[o + 3] !== hsh) {
          a[o] = x; a[o + 1] = z; a[o + 2] = s; a[o + 3] = hsh; p.changed = true;
        }
      }
      for (const l of r.sets) for (const p of l) {
        p.g.instanceCount = p.n; p.m.visible(p.n > 0);
        if (p.n && (p.changed || p.n > p.sent)) {
          p.t.clearUpdateRanges(); p.t.addUpdateRange(0, p.n * 4); p.t.needsUpdate = true;
          p.changed = false; p.sent = p.n;
        }
      }
    }
  }
}
export const PUSH = Array.from({ length: 6 }, () => new THREE.Vector4(0, -999, 0, 0.001));
