// The far forest. Beyond the distance at which trees are drawn as trees, each one is a small picture of itself standing in the same place.
// The pictures are taken of the real trees, from a low and from a high viewpoint, when the game starts.
import * as THREE from 'three';
import { V3 } from '../core/util.js';
import { LAND, EDGE } from './terrain.js';
import { KINDS, ROCK, COLUMN, size } from './kinds.js';

const LINE = LAND / 25, CELL = 128, ROW = 16, SHEET = CELL * ROW, BIG = 512, BL = 16; // drawn in squares of 400 m
const TINY = new Set(['sage', 'sapling', 'reeds', 'brom', 'cactus']), VARY = { bush: 2 }, LIFT = [0.10, 0.74]; // how high the two viewpoints stand, in radians
/** How high a tree reaches and how wide. */
const reach = sp => { let H = 0, w = 0; for (const g of [sp.wood[1], sp.leaves?.[1]]) if (g) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { H = Math.max(H, p.getY(i)); w = Math.max(w, Math.hypot(p.getX(i), p.getZ(i))); } } return [H, w]; };
export class FarForest {
  constructor(R, terrain, veg) {
    this.R = R; this.T = terrain; this.veg = veg; veg.far = this; const D = terrain.things, m = veg.count, first = veg.first, n = KINDS.length + 9, K = this.K = Array.from({ length: n }, () => new THREE.Vector4()); let cell = 0; this.shots = [];
    // what each kind needs: half the width of its picture, the height of its middle, where the picture takes over, and which cells it has
    for (let c = 0; c < n; c++) {
      const rock = c >= KINDS.length, sp = rock ? veg.rockTypes[c - KINDS.length] : veg.species[c], kind = rock ? 'rock' : KINDS[c][0]; if (TINY.has(kind)) continue; const v = rock ? 1 : VARY[kind] || 4, [H, wide] = rock ? [0, 0] : reach(sp), r = rock ? c - KINDS.length > 5 ? 1.5 : 1.15 : Math.max(H * 0.5, wide, H * 0.37 + wide * 0.67) * 1.03;
      K[c].set(r, H * 0.5, rock ? 1e9 : Math.min(veg.reach, veg.farcut(kind)), cell); for (let i = 0; i < v * 2; i++) this.shots.push({ c, sp, rock, r, y: H * 0.5, cell: cell++, lift: LIFT[i & 1], turn: (i >> 1) / v, hue: ((i >> 1) + 0.5) / v, v }); this.V ||= []; this.V[c] = v;
    }
    // every tree and boulder of the land that can be seen from afar, by those squares, the largest first
    this.chunks = []; const N = Math.ceil(LINE / BL), by = Array.from({ length: N * N }, () => []), o0 = LINE * LINE * 2; this.slot = new Int32Array(m).fill(-1);
    for (let bz = 0; bz < LINE; bz++) for (let bx = 0; bx < LINE; bx++) { const k = bz * LINE + bx, L = by[(bz / BL | 0) * N + (bx / BL | 0)]; for (let id = first[k]; id < first[k + 1]; id++) { let c = D[o0 + id + m * 2], s = size(D[o0 + id + m * 3]), y = -0.06; const x = (bx + D[o0 + id] / 256) * 25 - EDGE, z = (bz + D[o0 + id + m] / 256) * 25 - EDGE; if (c >= COLUMN) { c = KINDS.length + 6 + c - COLUMN; y = s * 0.5; s = 1.6; } else if (c >= ROCK) { if (s < 1.5) continue; c = KINDS.length + (c - ROCK) % 6; y = s * 0.06; } else if (TINY.has(KINDS[c][0])) continue; L.push([id, c, x, terrain.height(x, z) + y, z, s, D[o0 + id + m * 4], D[o0 + id + m * 5], K[c].x * s]); } }
    const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); q.setIndex([0, 1, 2, 0, 2, 3]);
    this.t = R.target(SHEET, SHEET, { count: 2, type: THREE.UnsignedByteType, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: false }); this.t.scissorTest = true;
    const surf = R.surface({
      name: 'far-tree', attrs: 'in vec4 iP,iQ;', uni: `uniform vec4 uK[${n}]; uniform sampler2D tFarA,tFarB; uniform vec2 uPix;`, vary: 'V vec2 vU; flat V vec4 vC; flat V vec4 vF; flat V vec3 vR,vUp; V float vH;', side: THREE.DoubleSide,
      uniforms: { uK: { value: K }, tFarA: { value: this.t.textures[0] }, tFarB: { value: this.t.textures[1] }, uPix: { value: this.pix = new THREE.Vector2(500, 0) } },
      vert: /* glsl */`int c=int(iQ.x+.5); vec4 k=uK[c]; vec3 b=iP.xyz; float s=iP.w, r=k.x*s; b.y+=k.y*s; vec3 e=b-uCam; float d=length(e), h=length(e.xz); vec3 f=vec3(e.x,0,e.z)/max(h,1e-3); bool rock=c>=${KINDS.length};
        float hi=step(.36+.12*fract(iQ.w*7.3),-e.y/max(h,1.)), lift=hi>.5?${LIFT[1]}:${LIFT[0]}, near=rock?uPix.y:k.z; vR=vec3(-f.z,0,f.x); vUp=vec3(0,cos(lift),0)+f*sin(lift); if(hi<.5) vUp=vec3(0,1,0);
        vU=position.xy; vH=position.y; float l=clamp(log2(${(CELL / 2).toFixed(1)}*d/(uPix.x*r)),0.,4.); vC=vec4(k.w+iQ.y*2.+hi,l,sat((d-near+14.)/14.),rock?1.:0.); vF=vec4(f,iQ.w); bool gone=d<near-14.||r*uPix.x/d<.45; wpos=gone?vec3(0,-9e3,0):b+(vR*position.x+vUp*position.y)*r; wnor=vec3(0,1,0);`,
      alpha: /* glsl */`float l=vC.y, pad=.5*exp2(l)/${CELL}.; vec2 cu=clamp(vU*.5+.5,pad,1.-pad); float ci=vC.x; if(vF.w>.5) cu.x=1.-cu.x; vec2 fu=(vec2(mod(ci,${ROW}.),floor(ci/${ROW}.))+cu)/${ROW}.; vec4 fa=textureLod(tFarA,fu,l); if(fa.a<mix(.5,.30,l*.25)||vC.z<1.&&fract(ign(gl_FragCoord.xy)+LEAFT)>vC.z) discard;`,
      frag: /* glsl */`vec4 fb=textureLod(tFarB,fu,l); albedo=fa.rgb*fa.rgb; vec3 nc=vec3(fb.xy*2.-1.,0.); if(vF.w>.5) nc.x=-nc.x; nc.z=sqrt(max(.02,1.-dot(nc.xy,nc.xy))); N=normalize(vR*nc.x+vUp*nc.y-normalize(cross(vUp,vR))*nc.z); trans=fb.z; gloss=.06;
        vec4 bio=bioAt(vW.xz); float low=smoothstep(-.9,.35,vH); albedo*=mix(.42,1.,low)*(.93+.14*fract(vF.w*13.)); trans*=.25+.5*low;
        if(vC.w>.5){ albedo=(S(140.,128.,128.)*bio.x+S(222.,142.,92.)*bio.y+S(134.,122.,100.)*bio.z+S(124.,138.,166.)*bio.w)*(.55+.6*albedo.g); trans=0.; }
        albedo*=mix(vec3(1),vec3(1.7,1.5,1.05),bio.y*(1.-vC.w)); trans=max(trans,.25*bio.y*(1.-vC.w)); // the plain lights its few trees from below
        { float over=smoothstep(.1,.6,(uCam.y-vW.y)/max(distance(uCam,vW),1.)); albedo=mix(albedo,S(232.,240.,252.),max(bio.w,stateAt(vW.xz).w)*smoothstep(mix(.05,.70,over),mix(.7,1.10,over),N.y+fract(vF.w*5.)*.24-.1)*.88); }`,
    });
    for (const L of by) if (L.length) {
      L.sort((a, b) => b[8] - a[8]); const P = new Float32Array(L.length * 4), Q = new Float32Array(L.length * 4), c = { x: 0, y: 0, z: 0, r: 0, d: 0, n: L.length, sizes: new Float32Array(L.length), P }; const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
      L.forEach(([id, k, x, y, z, s, hue, turn, r], i) => { P.set([x, y, z, s], i * 4); Q.set([k, Math.min(this.V[k] - 1, Math.floor(hue / 256 * this.V[k])), 0, turn / 256], i * 4); c.sizes[i] = r; this.slot[id] = this.chunks.length * 65536 + i; [x, y, z].forEach((v, a) => { lo[a] = Math.min(lo[a], v - r); hi[a] = Math.max(hi[a], v + r * (a === 1 ? 2 : 1)); }); });
      c.x = (lo[0] + hi[0]) / 2; c.y = (lo[1] + hi[1]) / 2; c.z = (lo[2] + hi[2]) / 2; c.r = Math.hypot(hi[0] - c.x, hi[1] - c.y, hi[2] - c.z); const g = c.g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', q.attributes.position); g.setIndex(q.index); g.setAttribute('iP', c.a = new THREE.InstancedBufferAttribute(P, 4)); g.setAttribute('iQ', new THREE.InstancedBufferAttribute(Q, 4)); g.instanceCount = L.length; c.m = R.add(g, surf, { shadow: false, order: 7 }); c.m.visible(false); this.chunks.push(c);
    }
    this.grove(); this.ready = false; this.odd = new Set();
  }
  /** How thickly the land is grown over, and how high: this shades the ground under far woods and dims the light inside them. */
  grove() {
    const D = this.T.things, m = this.veg.count, F = this.veg.first, o = LINE * LINE * 2, G = 992, c = LAND / G, a = new Uint8Array(G * G * 2); for (let bz = 0; bz < LINE; bz++) for (let bx = 0; bx < LINE; bx++) { const k = bz * LINE + bx; for (let id = F[k]; id < F[k + 1]; id++) {
      const q = D[o + id + m * 2]; if (q >= ROCK || TINY.has(KINDS[q][0]) || KINDS[q][0] === 'snag') continue; const s = size(D[o + id + m * 3]), sp = this.veg.species[q], r = Math.min(9, Math.max(1.5, sp.spread * 0.62 * s)), H = Math.min(255, sp.H * s * 4), x = ((bx + D[o + id] / 256) * 25) / c, z = ((bz + D[o + id + m] / 256) * 25) / c, e = r / c + 0.5, w = KINDS[q][0] === 'bush' ? 90 : 175;
      for (let j = Math.max(0, z - e | 0); j <= Math.min(G - 1, z + e); j++) for (let i = Math.max(0, x - e | 0); i <= Math.min(G - 1, x + e); i++) { const f = 1 - Math.hypot(i + 0.5 - x, j + 0.5 - z) / e; if (f <= 0) continue; const p = (j * G + i) * 2; a[p] = Math.min(255, a[p] + w * Math.min(1, f * 1.8)); if (H > a[p + 1]) a[p + 1] = H; } } }
    const t = new THREE.DataTexture(a, G, G, THREE.RGFormat, THREE.UnsignedByteType); t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping; t.needsUpdate = true; this.R.u.tGrove.value = t; this.T.grove = a; this.T.groveN = G;
  }
  /** Take the next few pictures. Returns true once all are done. */
  bake(n) {
    if (this.ready) return true; const R = this.R, gl = R.gl, u = R.u; if (!this.studio) {
      const S = this.studio = { rt: R.target(BIG, BIG, { count: 3, depthBuffer: true, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthTexture: new THREE.DepthTexture(BIG, BIG, THREE.UnsignedIntType) }), scene: new THREE.Scene(), cam: new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 900) }; S.rt.textures[0].type = THREE.UnsignedByteType; S.rt.depthTexture.format = THREE.DepthFormat; S.scene.matrixWorldAutoUpdate = false;
      S.pass = R.pass('far-shrink', `precision highp float; precision highp sampler2D; uniform sampler2D tA,tB,tD; uniform vec3 uX,uY,uZ; uniform vec2 uO; in vec2 uv0; layout(location=0) out vec4 a; layout(location=1) out vec4 b;
        vec3 octD(vec2 e){vec3 n=vec3(e,1.-abs(e.x)-abs(e.y));float t=max(-n.z,0.);n.x+=n.x>=0.?-t:t;n.y+=n.y>=0.?-t:t;return normalize(n);}
        void main(){ ivec2 p=ivec2(gl_FragCoord.xy-uO)*4; vec3 c=vec3(0),n=vec3(0); float w=0.,cov=0.,tr=0.; for(int y=0;y<4;y++) for(int x=0;x<4;x++){ ivec2 q=p+ivec2(x,y); if(texelFetch(tD,q,0).r>=1.) continue; vec4 A=texelFetch(tA,q,0); vec3 k=octD(texelFetch(tB,q,0).xy); k=vec3(dot(k,uX),dot(k,uY),dot(k,uZ)); if(k.z<0.) k=-k; c+=A.rgb*A.rgb; n+=k; tr+=A.a>.5?0.:A.a*2.; w+=1.; } cov=w/16.;
          if(w<.5) for(int r=1;r<7;r++){ for(int k=0;k<8;k++){ float an=float(k)*.7854; ivec2 q=p+2+ivec2(vec2(cos(an),sin(an))*float(r*r)*3.); if(any(lessThan(q,ivec2(0)))||any(greaterThanEqual(q,ivec2(${BIG})))||texelFetch(tD,q,0).r>=1.) continue; vec4 A=texelFetch(tA,q,0); vec3 m=octD(texelFetch(tB,q,0).xy); m=vec3(dot(m,uX),dot(m,uY),abs(dot(m,uZ))); c+=A.rgb*A.rgb; n+=m; tr+=A.a>.5?0.:A.a*2.; w+=1.; } if(w>.5) break; }
          w=max(w,1.); n=normalize(n+vec3(0,0,1e-3)); a=vec4(sqrt(c/w),cov); b=vec4(n.xy*.5+.5,tr/w,1.); }`, { tA: { value: S.rt.textures[0] }, tB: { value: S.rt.textures[1] }, tD: { value: S.rt.depthTexture }, uX: { value: V3() }, uY: { value: V3() }, uZ: { value: V3() }, uO: { value: new THREE.Vector2() } });
    }
    const S = this.studio, wind = u.uWind?.value.clone(), eye = u.uCam.value.clone(), dug = u.uDug.value, was = gl.getRenderTarget(); if (wind) u.uWind.value.set(0, 0, 0); u.uDug.value = 0; const at = V3(12, 0, 168);
    while (n-- > 0 && this.shots.length) {
      const s = this.shots.shift(), a = s.turn * Math.PI * 2 + 0.6, ce = Math.cos(s.lift), se = Math.sin(s.lift), Z = V3(Math.sin(a) * ce, se, Math.cos(a) * ce), X = V3(Math.cos(a), 0, -Math.sin(a)), Y = V3().crossVectors(Z, X), mid = V3(at.x, at.y + s.y, at.z), c = S.cam; c.left = c.bottom = -s.r; c.right = c.top = s.r; c.position.copy(mid).addScaledVector(Z, 400); c.up.copy(Y); c.lookAt(mid); c.updateMatrixWorld(true); c.matrixWorldInverse.copy(c.matrixWorld).invert(); c.updateProjectionMatrix(); u.uCam.value.copy(c.position);
      const one = (g, mat) => { const q = new THREE.InstancedBufferGeometry(); q.index = g.index; for (const k in g.attributes) q.setAttribute(k, g.attributes[k]); const I = (k, v) => q.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(v), 4)); I('iA', [1, 0, 0, at.x]); I('iB', [0, 1, 0, at.y]); I('iC', [0, 0, 1, at.z]); I('iT', [s.hue, 0, 0.3 + s.turn * 0.4, 0]); I('iM', [0, 0, 0, 0]); I('iW', [0, 0, 0, 0]); q.instanceCount = 1; const m = new THREE.Mesh(q, mat); m.frustumCulled = false; m.matrixAutoUpdate = m.matrixWorldAutoUpdate = false; S.scene.add(m); return m; }, L = s.rock ? s.sp.lods[1] : s.sp.lods[1], ms = L.gs.map((g, i) => one(s.rock ? g : i ? s.sp.leaves[1] : s.sp.wood[1], L.ms[i].main.material));
      gl.setRenderTarget(S.rt); gl.clear(true, true, false); gl.render(S.scene, c); for (const m of ms) { m.removeFromParent(); m.geometry.dispose(); }
      const x = s.cell % ROW * CELL, y = (s.cell / ROW | 0) * CELL, p = S.pass.uniforms; p.uX.value.copy(X); p.uY.value.copy(Y); p.uZ.value.copy(Z); p.uO.value.set(x, y); this.t.viewport.set(x, y, CELL, CELL); this.t.scissor.set(x, y, CELL, CELL); R.fs(S.pass, this.t);
    }
    if (wind) u.uWind.value.copy(wind); u.uCam.value.copy(eye); u.uDug.value = dug;
    if (!this.shots.length) { const g = gl.getContext(); for (const t of this.t.textures) { gl.state.activeTexture(g.TEXTURE0); gl.state.bindTexture(g.TEXTURE_2D, gl.properties.get(t).__webglTexture); g.generateMipmap(g.TEXTURE_2D); } S.rt.dispose(); S.pass.dispose(); this.studio = null; this.ready = true; }
    gl.setRenderTarget(was); return this.ready;
  }
  /** Something has been felled, broken or grown back while it was near: far away it must look the same. */
  mark(t) { if (t.id !== undefined && this.slot[t.id] >= 0) this.odd.add(t); }
  tick() {
    if (!this.odd.size || (this.n = (this.n || 0) + 1) % 40) return; for (const t of this.odd) { const s = this.slot[t.id], c = this.chunks[s >> 16], i = s & 65535, up = t.alive && !t.felled && !this.veg.away.has(t); c.keep ||= c.P.slice(); const v = up ? c.keep[i * 4 + 3] : 0; if (c.P[i * 4 + 3] !== v) { c.P[i * 4 + 3] = v; c.a.addUpdateRange(i * 4, 4); c.a.needsUpdate = true; } if (up && !t.touched) this.odd.delete(t); }
  }
  see(cam, h, fov) {
    if (!this.ready) return; const R = this.R, px = this.pix.x = h / (2 * Math.tan(fov * Math.PI / 360)); this.pix.y = this.veg.reach; let n = 0;
    for (const c of this.chunks) { const d = Math.hypot(c.x - cam.x, c.y - cam.y, c.z - cam.z), far = d - c.r, on = d + c.r > 110 && R.sees(c.x, c.y, c.z, c.r); c.m.visible(on); if (!on) continue; const least = 0.8 * Math.max(far, 1) / px; let lo = 0, hi = c.n; while (lo < hi) { const m = lo + hi >> 1; if (c.sizes[m] > least) lo = m + 1; else hi = m; } c.g.instanceCount = lo; n += lo; } this.count = n;
  }
}
