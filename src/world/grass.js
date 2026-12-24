// Grass and flowers: three rings of tiles that follow the camera. Every blade is a single brush stroke
// that takes its root colour from the ground, bends with the wind field, burns, freezes and gets trampled.
import * as THREE from 'three';
import { rng, TAU } from '../core/util.js';
import { TILE } from '../render/textures.js';

const HEAD = 'in vec4 aB; in vec4 aV; in vec4 iTile;', UNI = 'uniform vec4 uPush[6]; uniform vec2 uRing; uniform float uW; uniform sampler2D tLeaf;';
const ROOT = /* glsl */`
  float c=iTile.w>1.5?-1.:1., s=mod(iTile.w,2.)>.5?-1.:1.; vec2 r=(aB.xy-.5)*vec2(c,s); if(iTile.w>3.5) r=r.yx; vec2 xz=iTile.xy+(r+.5)*iTile.z;
  float dist=distance(xz,uCam.xz); vec4 land=landAt(xz); vec3 gn=normalize(texture(tNormal,wuv(xz)).xyz*2.-1.); vec4 bio=texture(tBiome,wuv(xz)), st=texture(tState,xz/WORLD+.5);
  Ground g=groundAt(vec3(xz.x,land.r,xz.y),gn,land,bio,st,.6); vec3 root=vec3(xz.x,land.r-.03,xz.y);
  float ring=smoothstep(uRing.y,uRing.y*.8,dist)*smoothstep(max(uRing.x,.01)*.72,max(uRing.x,.01),dist+.01);`;

export class Grass {
  constructor(R, atlas, push) {
    this.R = R; this.build(atlas, push);
  }
  build(atlas, push) {
    const R = this.R, q = R.q.grass; this.meshes?.forEach(m => m.remove()); this.meshes = []; this.rings = [];
    const defs = [{ size: 7, near: 0, far: 27, n: 520, blades: 3, seg: 3, w: 0.028, h: 1 }, { size: 16, near: 26, far: 78, n: 760, blades: 3, seg: 2, w: 0.062, h: 1.08 }, { size: 36, near: 76, far: 210, n: 1150, blades: 2, seg: 1, w: 0.2, h: 1.25 }];
    for (const [k, d] of defs.entries()) {
      const r = rng(k + 60), pos = [], b = [], v = [], idx = [];
      for (let i = 0; i < Math.round(d.n * q); i++) {
        const x = r(), z = r(), hue = r();
        for (let j = 0; j < d.blades; j++) {
          const ox = x + r.range(-0.1, 0.1) / d.size, oz = z + r.range(-0.1, 0.1) / d.size, a = r() * TAU, h = r.range(0.6, 1.25), base = pos.length / 3;
          for (let s = 0; s <= d.seg; s++) { const t = s / d.seg; for (const e of s === d.seg ? [0] : [-1, 1]) { pos.push(e, t, 0); b.push(ox, oz, a, h); v.push(hue, r(), r.range(0.1, 0.5), i / (d.n * q)); } }
          for (let s = 0; s < d.seg; s++) { const p = base + s * 2; if (s === d.seg - 1) idx.push(p, p + 1, p + 2); else idx.push(p, p + 1, p + 2, p + 2, p + 1, p + 3); }
        }
      }
      const surf = R.surface({
        name: 'grass', attrs: HEAD, uni: UNI, vary: 'V vec3 vC; V float vT; V float vEm;', side: THREE.DoubleSide, uniforms: { uPush: { value: push }, uRing: { value: new THREE.Vector2(d.near, d.far) }, uW: { value: d.w / Math.sqrt(q) }, tLeaf: { value: atlas } },
        vert: ROOT + /* glsl */`
          float clump=vnoise(xz*.55), m=vnoise(xz*.07+3.); float dens=g.grass*smoothstep(.12,.4,clump*.55+m*.6);
          float hgt=(bio.x*mix(.26,.62,m)+bio.y*mix(.5,.95,m)+bio.z*mix(.22,.6,m)+bio.w*.3)*aB.w*(.55+.75*clump)*${d.h.toFixed(2)}*ring*smoothstep(aV.w-.12,aV.w+.02,dens*1.1);
          float t=position.y, tl=timeAt(root); vec3 w=windAt(root+vec3(0,.4,0)); vec4 ac=accelAt(root+vec3(0,.5,0)); float sp=length(w);
          vec2 fc=vec2(cos(aB.z),sin(aB.z)); vec3 lean=vec3(fc.y,0,-fc.x)*aV.z*.9+w*(.055+.035*sin(tl*(3.+aV.y*2.)+xz.x*.8+xz.y*.6))+vec3(ac.x,0.,ac.z)*.05;
          for(int i=0;i<6;i++){ vec2 e=xz-uPush[i].xz; float R=uPush[i].w; float k=smoothstep(R,0.,length(e))*step(abs(land.r-uPush[i].y),R+1.); lean+=vec3(e.x,0,e.y)/max(length(e),.05)*k*1.8; hgt*=1.-.45*k; }
          float ll=length(lean); lean*=min(1.,1.7/max(ll,.001)); vec3 dir=normalize(vec3(0,1.+ac.y*.02,0)+lean*t); 
          wpos=root+dir*t*hgt; float wd=uW*(1.+dist*.012); vec3 sd=vec3(fc.x,0,fc.y); wpos+=sd*position.x*wd*(1.-t*.75)*step(.02,hgt);
          wnor=normalize(gn*1.6+cross(sd,dir)*.35*sign(dot(cross(sd,dir),uCam-root))+vec3(0,.6,0));
          vec3 tip=S(116.,136.,54.)*bio.x+S(218.,184.,118.)*bio.y+S(112.,142.,66.)*bio.z+S(180.,196.,190.)*bio.w; float sun=smoothstep(.52,.78,vnoise(xz*.13)+.3*(aV.x-.5)); tip=mix(tip,mix(S(206.,186.,84.),S(232.,196.,124.),bio.y),sun*(1.-bio.w)*.6);
          vC=mix(g.c*.72,mix(g.c*1.25,tip,.62),t*t*.9+t*.1)*(.8+.4*aV.y); vC=mix(vC,S(230.,238.,250.),st.w*t*.8); vT=t; vEm=st.y*step(.3,aV.y)*(1.-t)*6.;`,
        frag: 'albedo=vC; trans=.55*vT; emis=vEm; albedo=mix(albedo,vec3(1.,.28,.05),sat(vEm*.2));',
      });
      this.ring(d, pos, b, v, idx, surf, k);
    }
    // flowers and ferns ride on the same tiles
    const r = rng(5), pos = [], b = [], v = [], idx = [], n = Math.round(190 * Math.sqrt(q));
    for (let i = 0; i < n; i++) { const x = r(), z = r(), a = r() * TAU, h = r.range(0.7, 1.25), hue = r(), k = r(); for (let c = 0; c < 2; c++) { const o = pos.length / 3; for (const [px, py] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) { pos.push(px, py, c); b.push(x, z, a + c * 1.57, h); v.push(hue, k, 0, i / n); } idx.push(o, o + 1, o + 2, o, o + 2, o + 3); } }
    const fl = R.surface({
      name: 'flower', attrs: HEAD, uni: UNI, vary: 'V vec2 vU; V vec3 vC; V vec3 vG; V float vK;', side: THREE.DoubleSide, uniforms: { uPush: { value: push }, uRing: { value: new THREE.Vector2(0, 62) }, uW: { value: 1 }, tLeaf: { value: atlas } },
      vert: ROOT + /* glsl */`
        float k=vnoise(xz*.10+20.), f2=vnoise(xz*.16+50.); float tile=${TILE.FERN}.,sz=.5; vC=S(74.,104.,42.); float on=0.;
        if(bio.x>.5){ on=smoothstep(.5,.66,k); if(aV.x<.70){tile=${TILE.DAISY}.;vC=mix(S(255.,206.,54.),S(250.,244.,226.),step(.5,f2));sz=mix(.20,.30,aV.y);} else {on=smoothstep(.45,.6,f2)*.9;sz=.46;vC=mix(S(62.,96.,38.),S(120.,122.,44.),aV.y*aV.y);} }
        else if(bio.y>.5){ on=smoothstep(.62,.72,k)*.7; tile=${TILE.DAISY}.; vC=mix(S(255.,190.,60.),S(250.,120.,60.),aV.y); sz=.4; }
        else if(bio.z>.5){ if(aV.x<.62){ on=smoothstep(.34,.5,f2); tile=${TILE.FROND}.; sz=.62; vC=mix(S(28.,66.,34.),S(72.,108.,44.),aV.y); } else { on=smoothstep(.58,.7,k); tile=${TILE.DAISY}.; vC=f2<.4?S(255.,206.,70.):f2<.58?S(250.,240.,250.):S(228.,96.,168.); sz=.3; } }
        else { on=smoothstep(.7,.8,k)*.6; tile=${TILE.DAISY}.; vC=mix(S(150.,190.,255.),S(220.,200.,255.),aV.y); sz=.3; }
        on*=step(.35,g.grass+bio.w*.5)*step(aV.w,on)*ring; vK=tile; float hh=sz*aB.w*on*(1.-st.x)*(1.-.6*st.w), tl=timeAt(root); vec3 w=windAt(root+vec3(0,.4,0)); vec4 ac=accelAt(root+vec3(0,.5,0));
        vec3 lean=w*(.05+.02*sin(tl*3.+xz.x+xz.y))+vec3(ac.x,0.,ac.z)*.05; for(int i=0;i<6;i++){ vec2 e=xz-uPush[i].xz; float kk=smoothstep(uPush[i].w,0.,length(e)); lean+=vec3(e.x,0,e.y)/max(length(e),.05)*kk*1.4; } lean*=min(1.,1.2/max(length(lean),.001));
        vec3 up=normalize(vec3(0,1,0)+lean*position.y), sd=vec3(cos(aB.z),0,sin(aB.z)); wpos=root+up*position.y*hh+sd*position.x*hh*.5; wnor=normalize(gn+vec3(0,.5,0));
        vU=vec2((mod(tile,4.)+.5+position.x*.485)/4.,(floor(tile/4.)+.99-position.y*.98)/4.); vG=mix(g.c,S(96.,120.,40.),.5);`,
      alpha: 'vec4 tx=texture(tLeaf,vU); if(tx.a<.4) discard;', frag: `float pet=vK==${TILE.FERN}.?1.:smoothstep(.75,.95,tx.g); albedo=mix(vG,vC,pet)*(.45+tx.r*.75); trans=.6; if(vK==${TILE.DAISY}.&&tx.g>.5&&tx.g<.75) albedo=S(240.,170.,30.);`,
    });
    this.ring({ size: 7, near: 0, far: 62 }, pos, b, v, idx, fl, 3);
  }
  ring(d, pos, b, v, idx, surf, k) {
    const cap = Math.ceil((2 * d.far / d.size + 2) ** 2), g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aB', new THREE.Float32BufferAttribute(b, 4)); g.setAttribute('aV', new THREE.Float32BufferAttribute(v, 4)); g.setIndex(idx);
    const t = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute('iTile', t); g.instanceCount = 0; this.meshes.push(this.R.add(g, surf, { shadow: false })); this.rings.push({ ...d, g, t });
  }
  update(cam, frustum, T) {
    const box = this._b ||= new THREE.Box3();
    for (const r of this.rings) {
      let n = 0; const s = r.size, c0x = Math.floor(cam.x / s), c0z = Math.floor(cam.z / s), R = Math.ceil(r.far / s);
      for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
        const x = (c0x + i) * s, z = (c0z + j) * s, dx = Math.max(x - cam.x, 0, cam.x - x - s), dz = Math.max(z - cam.z, 0, cam.z - z - s); if (dx * dx + dz * dz > r.far * r.far) continue;
        const fx = Math.max(Math.abs(x - cam.x), Math.abs(x + s - cam.x)), fz = Math.max(Math.abs(z - cam.z), Math.abs(z + s - cam.z)); if (r.near && fx * fx + fz * fz < r.near * r.near * 0.5) continue;
        if (x < -398 || z < -398 || x + s > 398 || z + s > 398) continue; const h = T.height(x + s / 2, z + s / 2), v = s * 0.8 + 1.5; box.min.set(x - 0.6, h - v, z - 0.6); box.max.set(x + s + 0.6, h + v, z + s + 0.6); if (!frustum.intersectsBox(box)) continue;
        const hsh = Math.abs(((c0x + i) * 73856093) ^ ((c0z + j) * 19349663)) % 5; r.t.array.set([x, z, s, hsh], n++ * 4);
      }
      r.g.instanceCount = n; r.t.needsUpdate = true;
    }
  }
}
export const PUSH = Array.from({ length: 6 }, () => new THREE.Vector4(0, -999, 0, 0.001));
