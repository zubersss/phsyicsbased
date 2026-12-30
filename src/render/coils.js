// Bodies of water: the dragon, its whiskers, arms that reach out of a river, columns that burst out of the ground.
// Each is a line of points with a thickness; one mesh is drawn through all of them, and all are lit as water is:
// what stands behind is bent, the deep of it is green, the thin edge shines, and foam runs along the skin.
import * as THREE from 'three';
import { V3 } from '../core/util.js';
import { Clay } from '../life/clay.js';
import { Sculpt } from '../life/rig.js';

export const NODES = 96; const ROWS = 10, SIDES = 18, SUB = 2;
/** The look of a body of water: n outward, r how thick it is there, fo foam, lit a light of its own. */
const BODY = /* glsl */`
  vec3 waterBody(vec3 n,vec3 v,float r,float fo,float lit){
    vec2 suv=gl_FragCoord.xy/uRes; float f=clamp(-dot(v,n),0.,1.), th=f*2.*r; vec3 rf=refract(v,n,.75); vec4 q=uVP*vec4(vW+rf*(min(th,3.)*1.3+.12),1.); vec2 u=clamp(q.xy/q.w*.5+.5,vec2(.002),vec2(.998)); if(texture(tLin,u).r<vZ) u=suv;
    vec3 bg=underSea(texture(tScene,u).rgb,uCam+(vW-uCam)*(texture(tLin,u).r/vZ)), R=reflect(v,n), rc=skyGrad(normalize(vec3(R.x,abs(R.y)+.02,R.z)));
    float sh=sunShadow(vW,n)*cloudShade(vW), fr=.03+.97*pow(1.-f,4.); vec3 li=uAmbSky*1.35+uKeyCol*sh*.5+uFlash;
    vec3 deep=mix(S(4.,52.,86.),S(28.,150.,172.),pow(1.-f,1.6)*.75+.30*max(n.y,0.)); float body=1.-exp(-th*2.6); vec3 c=mix(bg*mix(vec3(1),vec3(.40,.78,.86),sat(th*2.6)),deep*li,body*.90);
    c+=S(60.,214.,200.)*uKeyCol*sh*pow(max(dot(v,uKeyDir),0.),4.)*.55*sat(r*2.); // the sun stands in it
    c=mix(c,rc,fr*.85); c+=uKeyCol*sh*(pow(max(dot(R,uKeyDir),0.),260.)*11.+pow(max(dot(R,uKeyDir),0.),26.)*.32);
    c+=S(70.,240.,255.)*lit; c=mix(c,vec3(.94,.985,.98)*li*1.12,fo); return c; }
        // scales laid like roof tiles: x how high, y how near the edge
        vec2 scaleAt(vec2 p){ vec2 best=vec2(0,1); for(int j=0;j<2;j++){ vec2 g=p+vec2(0.,float(j)); float row=floor(g.y); vec2 c=vec2(fract(g.x+.5*mod(row,2.))-.5,fract(g.y)+float(j)*0.); float d=length(vec2(c.x*1.15,(c.y-.15-float(j)))); if(d<.80&&best.x<=0.){ best=vec2(1.-d*.9,smoothstep(.80,.66,d)); } } return best; }`;

export class Coils {
  constructor(sim) {
    this.sim = sim; this.rows = Array(ROWS).fill(null); const t = this.tex = new THREE.DataTexture(new Float32Array(NODES * ROWS * 3 * 4), NODES, ROWS * 3, THREE.RGBAFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true;
    const g = this.g = new THREE.InstancedBufferGeometry(), pos = [], idx = [], M = (NODES - 1) * SUB, W = SIDES + 1; for (let k = 0; k <= M; k++) for (let s = 0; s <= SIDES; s++) { pos.push(k / SUB, s / SIDES * Math.PI * 2, -1); if (k < M && s < SIDES) { const i = k * W + s; idx.push(i, i + W, i + 1, i + 1, i + W, i + W + 1); } }
    // the fin along the back: three rows, from the spine to the tips
    { const o = pos.length / 3; for (let k = 0; k <= M; k++) for (let s = 0; s < 3; s++) { pos.push(k / SUB, 0, s / 2); if (k < M && s < 2) { const i = o + k * 3 + s; idx.push(i, i + 3, i + 1, i + 1, i + 3, i + 4); } } }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); this.iR = new THREE.InstancedBufferAttribute(new Float32Array(ROWS * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute('iR', this.iR); g.instanceCount = 0; const R = sim.R;
    this.mesh = R.addFx(g, R.fx({
      name: 'coil', attrs: 'in vec4 iR;', uni: 'uniform highp sampler2D tCo;', vary: 'V vec3 vN; V vec4 vQ; V vec4 vX;', uniforms: { tCo: { value: t } },
      vert: /* glsl */`
        int row=int(iR.x+.5), k=int(floor(position.x+1e-4)); float f=position.x-float(k), t=uTime;
        #define PK(j,m) texelFetch(tCo,ivec2(clamp(j,0,${NODES - 1}),row*3+m),0)
        vec4 a=PK(k-1,0),b=PK(k,0),c=PK(k+1,0),d=PK(k+2,0); vec3 p=.5*(2.*b.xyz+(c.xyz-a.xyz)*f+(2.*a.xyz-5.*b.xyz+4.*c.xyz-d.xyz)*f*f+(3.*b.xyz-a.xyz-3.*c.xyz+d.xyz)*f*f*f), T=.5*((c.xyz-a.xyz)+2.*(2.*a.xyz-5.*b.xyz+4.*c.xyz-d.xyz)*f+3.*(3.*b.xyz-a.xyz-3.*c.xyz+d.xyz)*f*f);
        T=dot(T,T)<1e-9?vec3(0,0,1):normalize(T); vec4 u0=mix(PK(k,1),PK(k+1,1),f), x0=mix(PK(k,2),PK(k+1,2),f); vec3 q=normalize(u0.xyz-T*dot(u0.xyz,T)), s=cross(q,T); float r=max(mix(b.w,c.w,f),0.), fin=position.z; vX=vec4(iR.y,u0.w,x0.y,fin);
        if(fin<0.){ // the skin: lumps belong to the water and travel with it
          vec3 dir=s*cos(position.y)+q*sin(position.y); float id=x0.x/max(iR.z,.2), rough=iR.y>1.5?1.:.45; float wob=(vnoise3(vec3(id*.55-t*.4,dir.xy*1.3+id*.13))-.5)*.62+(vnoise3(vec3(id*1.7+t*.9,dir.yz*2.6))-.5)*.28; if(iR.y>2.5) wob+=(vnoise3(vec3(id*1.1-t*5.,dir.xz*2.2))-.5)*.9; wpos=p+dir*r*(1.+wob*rough); vN=normalize(dir-T*wob*.25*rough); vQ=vec4(id,position.y,r,x0.x);
        } else { float H=r*u0.w*0.+r*x0.z, saw=abs(fract(x0.x/max(iR.z,.2)*.55)-.5)*2.; float h=H*(.45+.75*saw*saw)*fin; vec3 sway=s*sin(x0.x/max(iR.z,.2)*1.3-t*5.)*.35*H*fin*fin; wpos=p+q*(r*.82+h)+T*h*.75+sway; vN=normalize(s+q*.15); vQ=vec4(x0.x/max(iR.z,.2),fin,H,x0.x); }`,
      quick: '.7', ffns: BODY,
      frag: /* glsl */`
        vec3 v=normalize(vW-uCam), n=normalize(vN); float t=uTime;
        if(vX.w>=0.){ if(vQ.z<.01) discard; float w=vX.w; if(dot(n,v)>0.) n=-n; float ray=abs(fract(vQ.x*2.2+w*.5)-.5)*2., g=vnoise(vec2(vQ.x*3.-t*3.,w*3.+vQ.x)); float a=smoothstep(1.02,.55,w+.32*(g-.5))*(.30+.55*pow(ray,3.)+.35*w); n=normalize(n+vec3(g-.5,.2,ray-.5)*.7); vec3 c=waterBody(n,v,.05,sat(.25*w+pow(ray,4.)*.35+smoothstep(.62,.8,g)*.6),0.); vec4 fg=fogAt(vW); c=mix(c,fg.rgb,fg.a); if(a<.02) discard; o=vec4(c,1.)*sat(a*1.25); return; }
        if(vQ.z<.004||dot(n,v)>0.) discard; vec3 ring=vec3(vQ.x*1.6-t*.5,cos(vQ.y)*1.5,sin(vQ.y)*1.5); float g0=vnoise3(ring), g1=vnoise3(ring*vec3(2.1,2.3,2.3)+4.), g2=vnoise3(ring*vec3(5.3,6.,6.)+9.-vec3(t*2.,0,0)); n=normalize(n+(vec3(g0,g1,g2)-.5)*vec3(.55,.55,.35)); float dist=distance(vW,uCam);
        float tw=vQ.x*.22, ca=cos(vQ.y+tw), sa=sin(vQ.y+tw), k=vX.y, w1=vnoise3(vec3(vQ.x*.75-t*1.3,ca*3.4,sa*3.4)), w2=vnoise3(vec3(vQ.x*1.9-t*2.1+5.,ca*8.,sa*8.)), w3=vnoise3(vec3(vQ.x*5.-t*3.+9.,ca*19.,sa*19.)), w=w1*.50+w2*.32+w3*.18, la=sat((w-.40)*2.6); n=normalize(n+(vec3(w1,w2,w3)-.5)*vec3(.5,.45,.25)); // drawn out along it by its own speed
        float fo=smoothstep(.63-.20*k,.86-.16*k,w)*(.30+.70*sat(k*1.4)); 
        if(vX.x>2.5){ // a column under pressure: ropes of white water shooting up inside a ragged coat of spray, clear and green where it leaves the ground
          vec2 cr=vec2(cos(vQ.y),sin(vQ.y)); cr=mat2(cos(vQ.x*.12),sin(vQ.x*.12),-sin(vQ.x*.12),cos(vQ.x*.12))*cr; float s0=vnoise3(vec3(vQ.x*.42,cr*2.3)), s1=vnoise3(vec3(vQ.x*1.15+7.,cr*5.6)), s2=vnoise3(vec3(vQ.x*3.3+3.,cr*12.)), hi=sat(k-.75), d0=s0*.46+s1*.34+s2*.20, fc=clamp(-dot(v,normalize(vN)),0.,1.);
          float a=smoothstep(.30,.62,fc*.62+(d0-.5)*mix(1.1,2.1,hi)+.34-.10*hi)*smoothstep(.5,2.6,dist); if(a<.01) discard; n=normalize(normalize(vN)+vec3(s0-.5,s1-.5,s2-.5)*1.3); float fm=sat(smoothstep(.34,.60,d0+.16*hi)*.92);
          vec3 c=waterBody(n,v,vQ.z*.55,fm,vX.z*.4); c*=mix(.58,1.16,smoothstep(.30,.66,d0))*(.80+.34*dot(n,uKeyDir)); vec4 fg=fogAt(vW); o=vec4(mix(c,fg.rgb,fg.a),1.)*a; return; } if(vX.x>.5&&vX.x<1.5){ // the dragon has scales, large on the back and wide plates under the belly
          float dn=sin(vQ.y); vec2 q=vec2(vQ.y/6.2832*(dn<-.55?6.:18.),vQ.x*(dn<-.55?2.2:3.4)); float px=max(fwidth(vQ.x)*3.4,1e-4), vis=smoothstep(.42,.10,px); if(vis>0.){ vec2 s0=scaleAt(q), sx=scaleAt(q+vec2(.06,0.)), sy=scaleAt(q+vec2(0.,.06)); vec3 side=normalize(cross(n,vec3(0,1,0))+1e-4), up=cross(side,n); n=normalize(n+(side*(s0.x-sx.x)+up*(s0.x-sy.x))*3.2*vis); fo=max(fo,(1.-s0.y)*.38*vis); } fo=max(fo,pow(1.-clamp(-dot(v,n),0.,1.),3.)*.28);
        }
        vec3 c=waterBody(n,v,vX.x<.5?vQ.z*2.2+.25:vQ.z,sat(fo)*(vX.x>2.5?.95:.72),vX.z*(.10+.5*pow(la,3.))); vec4 fg=fogAt(vW); c=mix(c,fg.rgb,fg.a); o=vec4(c,1.);` }), { order: -5 }); this.mesh.visible = false;
  }
  /** kind: 0 an arm, 1 the dragon, 2 a whisker, 3 a column. fill(p, i, u) sets p.x, y, z, r, s and foam for every point. */
  open(kind) { const i = this.rows.indexOf(null); if (i < 0) return null; const q = { i, kind, R: 1, P: Array.from({ length: NODES }, () => ({ x: 0, y: -99, z: 0, r: 0, s: 0, fo: 0, lit: 0, fin: 0, ux: 0, uy: 1, uz: 0 })), on: true }; this.rows[i] = q; return q; }
  shut(q) { if (q && this.rows[q.i] === q) this.rows[q.i] = null; }
  /** Turn the frames along the line so that nothing twists: up stays up where it can. */
  frame(q) {
    const P = q.P; let ux = 0, uy = 1, uz = 0; for (let i = 0; i < NODES; i++) { const a = P[Math.max(0, i - 1)], b = P[Math.min(NODES - 1, i + 1)]; let x = b.x - a.x, y = b.y - a.y, z = b.z - a.z; const l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l; const w = 0.10 * (1 - y * y); uy += w; let d = ux * x + uy * y + uz * z; ux -= x * d; uy -= y * d; uz -= z * d; d = Math.hypot(ux, uy, uz); if (d < 1e-4) { ux = 1; uy = 0; uz = 0; d = 1; } ux /= d; uy /= d; uz /= d; P[i].ux = ux; P[i].uy = uy; P[i].uz = uz; }
  }
  tick() {
    let n = 0; const D = this.tex.image.data, A = this.iR.array; for (const q of this.rows) { if (!q || !q.on) continue; this.frame(q); let o = q.i * 3 * NODES * 4; for (let i = 0; i < NODES; i++, o += 4) { const p = q.P[i]; D[o] = p.x; D[o + 1] = p.y; D[o + 2] = p.z; D[o + 3] = i === 0 && q.kind !== 1 || i === NODES - 1 ? 0 : p.r; const a = o + NODES * 4, b = a + NODES * 4; D[a] = p.ux; D[a + 1] = p.uy; D[a + 2] = p.uz; D[a + 3] = p.fo; D[b] = p.s; D[b + 1] = p.lit; D[b + 2] = p.fin; } A[n * 4] = q.i; A[n * 4 + 1] = q.kind; A[n * 4 + 2] = q.R; n++; }
    this.g.instanceCount = n; this.mesh.visible = n > 0; if (n) { this.tex.needsUpdate = true; this.iR.needsUpdate = true; }
  }
}

/** The head: a skull, a jaw that opens, brows, horns, teeth, and eyes that burn. One unit is the thickness of the neck. */
export class Head {
  constructor(sim) {
    // a deep skull, a dip between the eyes, a long snout that swells to the nose; a lip that waves over the teeth
    const C = new Clay({ k: 0.16 });
    C.blob([0, 0.12, 0.15], [1.0, 0.98, 1.1], 0).blob([0, 0.42, 0.80], [0.86, 0.62, 0.80], 0).limb([0, 0.30, 1.25], [0, 0.10, 2.35], 0.50, 0.33, 0, { w: 1.25, bow: -0.05 }).limb([0, 0.10, 2.3], [0, 0.12, 3.05], 0.33, 0.37, 0, { w: 1.2 }).blob([0, 0.30, 3.12], [0.36, 0.27, 0.36], 0, { k: 0.12 });
    for (let i = 0; i < 4; i++) C.blob([0, 0.62 - i * 0.075, 1.55 + i * 0.34], [0.10, 0.09, 0.15], 0, { k: 0.08 }); // knots along the bridge of the nose
    for (const s of [-1, 1]) {
      C.blob([s * 0.26, 0.36, 3.20], [0.20, 0.18, 0.24], 0, { k: 0.08 }).blob([s * 0.30, 0.37, 3.42], [0.085, 0.075, 0.12], 0, { sub: true, k: 0.05 }); // nostrils
      C.chain([[s * 0.30, -0.12, 3.20, 0.12], [s * 0.45, -0.02, 2.80, 0.13], [s * 0.47, -0.18, 2.35, 0.12], [s * 0.62, -0.06, 1.85, 0.14], [s * 0.72, -0.20, 1.30, 0.16], [s * 0.86, -0.05, 0.75, 0.22]], 0, { k: 0.09 }); // the lip
      C.blob([s * 0.80, 0.10, 0.55], [0.36, 0.52, 0.55], 0, { k: 0.16 }).blob([s * 0.60, 0.46, 1.30], [0.25, 0.20, 0.29], 0, { sub: true, k: 0.06 }).blob([s * 0.545, 0.46, 1.30], [0.215, 0.185, 0.245], 3, { k: 0.01 }); // cheek, and an eye deep in it
      C.chain([[s * 0.30, 0.72, 1.72, 0.10], [s * 0.54, 0.80, 1.40, 0.16], [s * 0.76, 0.84, 1.00, 0.15], [s * 1.00, 1.04, 0.55, 0.09], [s * 1.18, 1.36, 0.20, 0.02]], 0, { k: 0.08 }); // the brow, drawn out to a point
      for (let i = 0; i < 3; i++) C.limb([s * (0.60 + i * 0.13), 0.90, 1.22 - i * 0.26], [s * (0.78 + i * 0.22), 1.36 + i * 0.10, 0.92 - i * 0.38], 0.10, 0.012, 2, { k: 0.05 });
      // antlers, forked twice
      C.chain([[s * 0.36, 0.88, 0.40, 0.19], [s * 0.56, 1.50, -0.25, 0.155], [s * 0.80, 1.95, -1.15, 0.125], [s * 0.92, 2.55, -2.00, 0.09], [s * 0.80, 3.35, -2.65, 0.05], [s * 0.60, 3.95, -2.85, 0.015]], 2, { k: 0.09 }).chain([[s * 0.66, 1.70, -0.60, 0.12], [s * 1.10, 2.25, -0.70, 0.08], [s * 1.30, 2.95, -0.95, 0.015]], 2, { k: 0.07 }).chain([[s * 0.90, 2.40, -1.80, 0.09], [s * 1.35, 2.75, -2.30, 0.055], [s * 1.60, 3.30, -2.55, 0.012]], 2, { k: 0.06 });
      C.chain([[s * 0.86, 0.72, 0.05, 0.16], [s * 1.42, 1.02, -0.35, 0.17], [s * 1.86, 1.12, -0.95, 0.02]], 2, { k: 0.08, w: 0.5, side: [0, 1, 0.3] }); // an ear
      // the mane: long tongues that stream back from cheek and jaw
      for (let i = 0; i < 6; i++) { const a = 0.75 - i * 0.42, x = 0.92 * Math.cos(a * 0.8), y = 0.15 + 0.85 * Math.sin(a), l = 1.9 + 0.5 * Math.sin(i * 2.1); C.chain([[s * x, y, 0.10, 0.23], [s * (x + 0.50), y * 1.35 + 0.10, -0.75, 0.19], [s * (x + 0.62), y * 1.5 - 0.05, -0.75 - l * 0.55, 0.12], [s * (x + 0.45), y * 1.7 + 0.20, -0.75 - l, 0.012]], 2, { k: 0.09, w: 0.55, side: [0, 1, 0.3] }); }
      for (const [z, h, r] of [[3.02, 0.34, 0.07], [2.72, 0.72, 0.115], [2.34, 0.30, 0.07], [2.02, 0.40, 0.08], [1.68, 0.28, 0.065], [1.38, 0.24, 0.06]]) C.limb([s * (0.36 + (3 - z) * 0.17), -0.16, z], [s * (0.34 + (3 - z) * 0.17), -0.20 - h, z - 0.10], r, 0.01, 2, { k: 0.02 });
      for (const [z, h, r] of [[2.90, 0.58, 0.095], [2.50, 0.24, 0.06], [2.16, 0.30, 0.065], [1.84, 0.22, 0.055]]) C.limb([s * (0.31 + (2.9 - z) * 0.15), -0.66, z], [s * (0.36 + (2.9 - z) * 0.15), -0.62 + h, z + 0.04], r, 0.01, 1.5, { k: 0.02 });
      C.chain([[s * 0.42, -0.86, 1.5, 0.12], [s * 0.62, -1.20, 0.85, 0.10], [s * 0.66, -1.45, 0.05, 0.012]], 1, { k: 0.08, w: 0.6, side: [0, 1, 0] });
    }
    for (let i = 0; i < 3; i++) C.chain([[(i - 1) * 0.12, 0.98, 0.30 - i % 2 * 0.2, 0.20], [(i - 1) * 0.42, 1.55, -0.55, 0.16], [(i - 1) * 0.50, 1.62, -1.50, 0.10], [(i - 1) * 0.40, 1.95, -2.35 - i % 2 * 0.5, 0.012]], 2, { k: 0.09, w: 0.6 });
    C.limb([0, -0.62, 0.55], [0, -0.80, 2.85], 0.46, 0.25, 1, { w: 1.4, k: 0.12 }).limb([0, -0.54, 1.0], [0, -0.42, 2.6], 0.20, 0.09, 1, { w: 1.8, k: 0.05 }); for (const x of [-0.16, 0, 0.16]) C.chain([[x, -0.98, 2.65, 0.12], [x * 1.9, -1.42, 2.40, 0.10], [x * 2.2, -1.95, 1.95, 0.06], [x * 1.4, -2.35 - (x ? 0 : 0.35), 1.65, 0.01]], 1, { k: 0.08 }); // the beard
    this.u = { uJaw: { value: 0 }, uLit: { value: 0 }, uScale: { value: 1 } }; this.m = new THREE.Matrix4(); this.mesh = this.cast(sim, C, 0.07, this.u, this.m);
    // four legs, each with a paw of long claws; they paddle as it flies
    const G = new Clay({ k: 0.12 }); G.chain([[0, 0, 0, 0.52], [0.42, -0.62, -0.42, 0.40], [0.50, -1.25, -0.85, 0.27]], 0).chain([[0.50, -1.25, -0.85, 0.27], [0.52, -1.72, -0.10, 0.19], [0.52, -2.00, 0.42, 0.22]], 0).limb([0.52, -1.18, -0.95], [0.55, -0.70, -1.75], 0.16, 0.015, 2, { k: 0.08 });
    for (let i = 0; i < 4; i++) { const x = i < 3 ? (i - 1) * 0.36 : 0.05, z = i < 3 ? 1 : -1; G.chain([[0.52 + x * 0.4, -2.02, 0.45, 0.15], [0.52 + x, -2.02, 0.45 + z * 0.48, 0.12], [0.52 + x * 1.25, -2.26, 0.45 + z * 0.80, 0.09]], 0, { k: 0.05 }).limb([0.52 + x * 1.25, -2.26, 0.45 + z * 0.80], [0.52 + x * 1.35, -2.72, 0.45 + z * 0.98], 0.085, 0.008, 2, { k: 0.03 }); }
    this.lu = { uJaw: { value: 0 }, uLit: this.u.uLit, uScale: { value: 0.4 } }; this.legs = [0, 1, 2, 3].map(() => { const m = new THREE.Matrix4(); return { m, mesh: this.cast(sim, G, 0.085, this.lu, m) }; });
  }
  show(v) { this.mesh.visible = v; for (const l of this.legs) l.mesh.visible = v; }
  cast(sim, C, fine, uniforms, matrix) {
    let g = C.geom; if (!g) { const S = C.mesh(new Sculpt(), fine), n = S.p.length / 3, k = new Float32Array(n * 2); for (let i = 0; i < n; i++) { const b = S.b[i * 4]; k[i * 2] = b === 1 || b === 1.5 ? 1 : 0; k[i * 2 + 1] = b === 3 ? 2 : b === 2 || b === 1.5 ? 1 : 0; }
    g = C.geom = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(S.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(S.n, 3)); g.setAttribute('aK', new THREE.BufferAttribute(k, 2)); g.setIndex(S.i); this.n = (this.n || 0) + n; } const R = sim.R;
    const mesh = R.addFx(g, R.fx({
      name: 'wyrm', attrs: 'in vec2 aK;', uni: 'uniform float uJaw,uLit,uScale;', vary: 'V vec3 vN; V vec3 vP; V vec2 vK;', uniforms, quick: '.7', ffns: BODY,
      vert: /* glsl */`vec3 p=position, n=normal; if(aK.x>.5){ float a=uJaw; vec3 h=vec3(0,-.30,.55), q=p-h; float c=cos(a), s=sin(a); p=h+vec3(q.x,q.y*c-q.z*s,q.y*s+q.z*c); n=vec3(n.x,n.y*c-n.z*s,n.y*s+n.z*c); } if(aK.y>.5&&aK.y<1.5&&p.z<.3){ float w=sat((.3-p.z)*.4); p.x+=sin(uTime*3.4+p.z*2.4)*.10*w*sign(p.x+1e-3); p.y+=sin(uTime*2.9+p.z*2.)*.08*w; } float wob=(vnoise3(p*1.7+vec3(0,0,uTime*1.6))-.5)*.09; if(aK.y<.5) p+=n*wob; vP=p; vK=aK; wpos=(modelMatrix*vec4(p,1.)).xyz; vN=normalize(mat3(modelMatrix)*n);`,
      frag: /* glsl */`vec3 v=normalize(vW-uCam), n=normalize(vN); if(dot(n,v)>0.) discard; float t=uTime; if(vK.y>1.5){ vec3 c=mix(vec3(.4,2.6,2.4),vec3(5.,4.6,2.2),pow(max(dot(-v,n),0.),4.))*(1.+uLit*2.); vec4 fg=fogAt(vW); o=vec4(mix(c,fg.rgb,fg.a*.6),1.); return; }
        vec3 q=vP; float g0=vnoise3(q*2.2+vec3(0,0,t*1.4)), g1=vnoise3(q*4.6+vec3(3.,0,t*2.4)), g2=vnoise3(q*11.+vec3(0,5.,t*4.)); n=normalize(n+(vec3(g0,g1,g2)-.5)*vec3(.42,.42,.3)); float f=clamp(-dot(v,n),0.,1.), la=sat(1.-min(abs(g1-.5)*5.,abs(g2-.5)*6.+.15))*.7+g0*.35;
        float hard=smoothstep(.5,1.,vK.y), fo=smoothstep(.98,1.25,la)*.5+pow(1.-f,3.)*.22; { vec2 q2=vec2(atan(vP.x,vP.y+.2)*2.6,vP.z*3.2); vec2 s0=scaleAt(q2), sx=scaleAt(q2+vec2(.06,0.)), sy=scaleAt(q2+vec2(0.,.06)); float vis=(1.-hard)*smoothstep(1.6,.9,vP.z)*smoothstep(.6,.15,fwidth(q2.y)); vec3 side=normalize(cross(n,vec3(0,1,0))+1e-4); n=normalize(n+(side*(s0.x-sx.x)+cross(side,n)*(s0.x-sy.x))*2.6*vis); fo=max(fo,(1.-s0.y)*.35*vis); } fo=mix(fo,.30+.35*g1,hard*.8); vec3 c=waterBody(n,v,uScale*mix(.85,.16,hard),sat(fo)*.8,uLit*.18*la); if(vP.z>1.2&&abs(vP.x)<.55&&vP.y<-.10&&vP.y>-.75) c=mix(c,S(18.,120.,150.)*(uAmbSky+uKeyCol*.2)*.8+S(60.,230.,255.)*uLit*.35,.55); vec4 fg=fogAt(vW); c=mix(c,fg.rgb,fg.a); o=vec4(c,1.);` }), { order: -4, matrix }); mesh.visible = false; return mesh;
  }
  put(p, f, up, s) { const x = V3().crossVectors(up, f).normalize(), y = V3().crossVectors(f, x); this.m.makeBasis(x.multiplyScalar(s), y.multiplyScalar(s), f.clone().multiplyScalar(s)); this.m.setPosition(p); this.u.uScale.value = s; }
}
