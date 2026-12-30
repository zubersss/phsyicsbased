// Creatures: swept-surface sculpting, tiny skeletons and an instanced crowd renderer that keeps every
// pose in one float texture, so a whole species costs one draw call.
import * as THREE from 'three';
import { V3, TAU, clamp, lin, linArr, lerp } from '../core/util.js';

/** Affine 3x4 helpers on flat arrays: [m00 m01 m02 tx, m10 ...]. */
export function eulerTo(m, o, rx, ry, rz, s = 1) { const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz); m[o] = (cy * cz + sy * sx * sz) * s; m[o + 1] = (sy * sx * cz - cy * sz) * s; m[o + 2] = sy * cx * s; m[o + 4] = cx * sz * s; m[o + 5] = cx * cz * s; m[o + 6] = -sx * s; m[o + 8] = (cy * sx * sz - sy * cz) * s; m[o + 9] = (sy * sz + cy * sx * cz) * s; m[o + 10] = cy * cx * s; }
const L = new Float32Array(12);

export class Skeleton {
  /** bones: [name, parentIndex, x, y, z] in model space. */
  constructor(bones) { this.b = bones; this.n = bones.length; this.id = Object.fromEntries(bones.map((b, i) => [b[0], i])); this.g = new Float32Array(this.n * 12); }
  /** pose: Float32Array(n * 4) of rx, ry, rz, scale-1. root: 12 floats. Writes skinning rows into out at o. */
  solve(pose, root, out, o) {
    const { b, g, n } = this; for (let i = 0; i < n; i++) {
      const [, p, x, y, z] = b[i], q = i * 4; eulerTo(L, 0, pose[q], pose[q + 1], pose[q + 2], 1 + pose[q + 3]); let P, k; if (p < 0) { P = root; k = 0; L[3] = x; L[7] = y; L[11] = z; } else { P = g; k = p * 12; L[3] = x - b[p][2]; L[7] = y - b[p][3]; L[11] = z - b[p][4]; } const w = i * 12;
      for (let r = 0; r < 3; r++) { const a = P[k + r * 4], c = P[k + r * 4 + 1], d = P[k + r * 4 + 2], t = P[k + r * 4 + 3]; g[w + r * 4] = a * L[0] + c * L[4] + d * L[8]; g[w + r * 4 + 1] = a * L[1] + c * L[5] + d * L[9]; g[w + r * 4 + 2] = a * L[2] + c * L[6] + d * L[10]; g[w + r * 4 + 3] = a * L[3] + c * L[7] + d * L[11] + t; }
      const e = o + w; for (let r = 0; r < 3; r++) { const a = g[w + r * 4], c = g[w + r * 4 + 1], d = g[w + r * 4 + 2]; out[e + r * 4] = a; out[e + r * 4 + 1] = c; out[e + r * 4 + 2] = d; out[e + r * 4 + 3] = g[w + r * 4 + 3] - a * x - c * y - d * z; }
    }
  }
  at(i, out) { const w = i * 12, g = this.g; return out.set(g[w + 3], g[w + 7], g[w + 11]); }
  point(i, x, y, z, out) { const w = i * 12, g = this.g; return out.set(g[w] * x + g[w + 1] * y + g[w + 2] * z + g[w + 3], g[w + 4] * x + g[w + 5] * y + g[w + 6] * z + g[w + 7], g[w + 8] * x + g[w + 9] * y + g[w + 10] * z + g[w + 11]); }
}

/** Mesh builder. Colours are linear triples; `slot` picks a per-instance palette colour instead. */
export class Sculpt {
  constructor() { this.p = []; this.n = []; this.c = []; this.b = []; this.v = []; this.f = []; this.i = []; this.va = 0; this.mat = 0; }
  as(variant = 0, mat = 0) { this.va = variant; this.mat = mat; return this; }
  col(c) { return typeof c === 'number' ? [[1, 1, 1], c] : [linArr(c), 0]; }
  vert(p, n, c, b) { const [k, s] = c; this.p.push(p.x, p.y, p.z); this.n.push(n.x, n.y, n.z); this.c.push(...k); this.b.push(b[0], b[1], b[2], s); this.v.push(this.va, this.mat); this.f.push(0, 0, 0, 0); return this.p.length / 3 - 1; }
  /** rings: [x, y, z, rx, ry, bone | [a, b, w], colour?, belly?]. Sweeps an ellipse along the points. */
  tube(rings, o = {}) {
    const { sides = 10, col = '#888', belly = null, up = V3(0, 1, 0), cap = true, flat = 1, squash = 1 } = o, P = rings.map(r => V3(r[0], r[1], r[2])), base = []; let prev = null; const N = rings.length;
    for (let i = 0; i < N; i++) {
      const r = rings[i], d = V3().subVectors(P[Math.min(N - 1, i + 1)], P[Math.max(0, i - 1)]).normalize(), u = (prev || up).clone().addScaledVector(d, -(prev || up).dot(d)); if (u.lengthSq() < 1e-3) u.set(0, 0, 1).addScaledVector(d, -d.z); u.normalize(); prev = u; const s = V3().crossVectors(u, d), c = this.col(r[6] ?? col), cb = belly || r[7] ? this.col(r[7] ?? belly) : c, bo = Array.isArray(r[5]) ? r[5] : [r[5], r[5], 0]; const row = [];
      const r0 = rings[Math.max(0, i - 1)], r1 = rings[Math.min(N - 1, i + 1)], dl = P[Math.min(N - 1, i + 1)].distanceTo(P[Math.max(0, i - 1)]) || 1, sl = -((r1[3] + r1[4]) - (r0[3] + r0[4])) / 2 / dl;
      for (let k = 0; k <= sides; k++) { const a = k / sides * TAU, ca = Math.cos(a), sa = Math.sin(a), sy = sa < 0 ? squash : 1; const p = P[i].clone().addScaledVector(s, ca * r[3]).addScaledVector(u, sa * r[4] * sy), nn = s.clone().multiplyScalar(ca / Math.max(r[3], 0.004)).addScaledVector(u, sa / Math.max(r[4], 0.004)).normalize().addScaledVector(d, sl * flat).normalize(); const t = belly || r[7] ? clamp(-sa * 1.6 - 0.35) : 0; const cc = t > 0 && !c[1] ? [[lerp(c[0][0], cb[0][0], t), lerp(c[0][1], cb[0][1], t), lerp(c[0][2], cb[0][2], t)], 0] : c; row.push(this.vert(p, nn, cc, bo)); } base.push(row);
    }
    for (let i = 0; i + 1 < N; i++) for (let k = 0; k < sides; k++) { const a = base[i][k], b = base[i][k + 1], c = base[i + 1][k], d = base[i + 1][k + 1]; this.i.push(a, b, c, b, d, c); }
    if (cap) for (const e of [0, N - 1]) { const r = rings[e], d = V3().subVectors(P[e], P[e ? N - 2 : 1]).normalize(), bo = Array.isArray(r[5]) ? r[5] : [r[5], r[5], 0], c = this.vert(P[e].clone().addScaledVector(d, Math.min(r[3], r[4]) * 0.35), d, this.col(r[6] ?? col), bo); for (let k = 0; k < sides; k++) e ? this.i.push(base[e][k], base[e][k + 1], c) : this.i.push(base[e][k + 1], base[e][k], c); }
    return this;
  }
  ball(x, y, z, rx, ry, rz, bone, col, o = {}) { const { sides = 9, n = 6 } = o, c = this.col(col), b = Array.isArray(bone) ? bone : [bone, bone, 0], rows = []; for (let j = 0; j <= n; j++) { const f = j / n * Math.PI, row = []; for (let k = 0; k <= sides; k++) { const a = k / sides * TAU, nx = Math.sin(f) * Math.cos(a), ny = Math.cos(f), nz = Math.sin(f) * Math.sin(a); row.push(this.vert(V3(x + nx * rx, y + ny * ry, z + nz * rz), V3(nx / rx, ny / ry, nz / rz).normalize(), c, b)); } rows.push(row); } for (let j = 0; j < n; j++) for (let k = 0; k < sides; k++) { const a = rows[j][k], d = rows[j][k + 1], e = rows[j + 1][k], f = rows[j + 1][k + 1]; this.i.push(a, d, e, d, f, e); } return this; }
  /** Thin double-sided plate from an outline, thickness along z of the given frame. */
  plate(pts, th, bone, col, m) { const c = this.col(col), b = Array.isArray(bone) ? bone : [bone, bone, 0], ro = new THREE.Matrix3().setFromMatrix4(m), ctr = pts.reduce((a, q) => [a[0] + q[0] / pts.length, a[1] + q[1] / pts.length], [0, 0]); for (const s of [1, -1]) { const nn = V3(0, 0, s).applyMatrix3(ro).normalize(), o = this.vert(V3(ctr[0], ctr[1], s * th * 0.5).applyMatrix4(m), nn, c, b), ids = pts.map(q => this.vert(V3(q[0], q[1], s * th * 0.5).applyMatrix4(m), nn, c, b)); for (let i = 0; i < pts.length; i++) { const j = (i + 1) % pts.length; s > 0 ? this.i.push(o, ids[i], ids[j]) : this.i.push(o, ids[j], ids[i]); } } return this; }
  geom() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('aCol', new THREE.Float32BufferAttribute(this.c, 3)); g.setAttribute('aB', new THREE.Float32BufferAttribute(this.b, 4)); g.setAttribute('aV', new THREE.Float32BufferAttribute(this.v, 2)); g.setAttribute('aF', new THREE.Float32BufferAttribute(this.f, 4)); g.setIndex(this.i); return g; }
}
export const frame = (x, y, z, rx = 0, ry = 0, rz = 0) => new THREE.Matrix4().compose(V3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), V3(1, 1, 1));
export { lin };

/** What a cut or a vanishing body looks like, whoever it belongs to. */
const CUT = /* glsl */`
        // a cut body shows no inside, only the dark the blade came from, with a bright edge
        if(vCl.z>.5){ if(!gl_FrontFacing){ float st=smoothstep(.80,.92,vnoise(vP.xy*31.+vP.z*17.)); albedo=mix(vec3(.05,.02,.12),vec3(.75,.55,1.),st); N=eyeV; emis=.5+st*5.; gloss=0.; } float ed=smoothstep(.028,.0,vCl.x); albedo=mix(albedo,vec3(.72,.45,1.),ed); emis+=ed*5.; } if(vCl.y>0.){ float dq=vnoise(vW.xz*9.+vW.y*7.)*.6+vnoise(vW.zy*23.+vW.x*11.)*.4, e=smoothstep(.16,.0,dq-(vCl.y*1.25-.12)); albedo=mix(albedo,vec3(.70,.95,.62),e); emis+=e*4.; }`;

/** A crude stand-in for a shape, for shadows seen from a distance: points that share a small cube become one of them.
 *  It uses the same points, so it bends with the same bones. `same` tells apart parts that must not melt together. */
export function crude(g, cell, same) {
  const P = g.attributes.position.array, I = g.index ? g.index.array : null, V = P.length / 3, n = I ? I.length : V, rep = new Map(), to = new Int32Array(V).fill(-1), seen = new Set(), out = [];
  const at = i => { if (to[i] >= 0) return to[i]; const k = (((Math.round(P[i * 3] / cell) + 512) * 1024 + Math.round(P[i * 3 + 1] / cell) + 512) * 1024 + Math.round(P[i * 3 + 2] / cell) + 512) * 1024 + (same ? same(i) + 1 : 0); let r = rep.get(k); if (r === undefined) rep.set(k, r = i); return (to[i] = r); };
  for (let i = 0; i < n; i += 3) { const a = at(I ? I[i] : i), b = at(I ? I[i + 1] : i + 1), c = at(I ? I[i + 2] : i + 2); if (a === b || b === c || a === c) continue; const lo = Math.min(a, b, c), hi = Math.max(a, b, c), k = (lo * V + a + b + c - lo - hi) * V + hi; if (seen.has(k)) continue; seen.add(k); out.push(a, b, c); }
  return out;
}

/** aV.x packs group * 16 + id; an instance shows a vertex when id is 0 or matches its choice for that group.
 *  Three meshes read the same poses: a fine one for whoever is close, a light one for the rest and for all
 *  shadows, and thin shells of fur around the nearest. */
export class Crowd {
  constructor(R, skel, s, cap) {
    this.sk = skel; this.cap = cap; this.w = skel.n * 3 + 12; this.R = R; this.seen = new WeakMap(); this.nb = skel.n; this.d = new Float32Array(this.w * cap * 4); const t = this.tex = new THREE.DataTexture(this.d, this.w, cap, THREE.RGBAFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.NearestFilter; this.n = 0; this.D = new Float32Array(cap); this.Z = new Float32Array(cap); this.P = new Float32Array(cap * 3); R.casters.add(this);
    const small = R.qname === 'low' || R.qname === 'phone', coat = { value: s.coats ? 1 : 0 }, S = Crowd.surface(R, t, skel.n, false, null, coat), rows = (g, n) => { const q = new THREE.InstancedBufferGeometry(); for (const k in g.attributes) q.setAttribute(k, g.attributes[k]); q.setIndex(g.index); if (!g.boundingSphere) g.computeBoundingSphere(); q.boundingSphere = g.boundingSphere; const a = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2).setUsage(THREE.DynamicDrawUsage); q.setAttribute('aRow', a); q.instanceCount = 0; return { g: q, a, n: 0 }; };
    this.maxHi = small ? 5 : 14; this.maxFur = R.qname === 'low' ? 0 : small ? 2 : 5; this.shells = small ? 7 : R.qname === 'ultra' ? 13 : 11; const lo = s.lo || s.geom; this.hi = rows(s.model?.geom || s.geom, cap); this.lo = rows(lo, cap); this.sh = [0, 1, 2].map(() => rows(lo, cap)); { lo.computeBoundingBox(); const b = lo.boundingBox, M = lo.attributes.aM, V = lo.attributes.aV, id = M ? i => M.getY(i) : V ? i => V.getX(i) : null, c = crude(lo, (b.max.y - b.min.y + b.max.z - b.min.z) * 0.024, id); const Z = b.max.y - b.min.y + b.max.z - b.min.z, f = crude(lo, Z * 0.012, id); this.sh[0].g.setIndex(f); this.sh[1].g.setIndex(c); this.sh[2].g.setIndex(crude(lo, Z * 0.036, id)); this.far = rows(lo, cap); this.far.g.setIndex(f); this.dot = rows(lo, cap); this.dot.g.setIndex(crude(lo, Z * 0.02, id)); } this.dot.m = R.add(this.dot.g, S, { shadow: false }); this.hi.m = R.add(this.hi.g, s.model ? Crowd.surface(R, t, skel.n, false, s.model) : S, { shadow: false }); this.lo.m = R.add(this.lo.g, S, { shadow: false }); this.far.m = R.add(this.far.g, S, { shadow: false }); this.sh.forEach((q, c) => { q.m = R.add(q.g, S, { main: false, cascades: [c] }); });
    if (s.shells && this.maxFur) { const f = this.fur = rows(s.geom, this.maxFur * this.shells), F = s.geom.attributes.aF, I = s.geom.index.array, keep = []; for (let i = 0; i < I.length; i += 3) if (F.getW(I[i]) + F.getW(I[i + 1]) + F.getW(I[i + 2]) > 0.012) keep.push(I[i], I[i + 1], I[i + 2]); f.g.setIndex(keep); f.m = R.add(f.g, Crowd.surface(R, t, skel.n, true, null, coat), { shadow: false }); }
  }
  static surface(R, tex, nb, fur = false, model = null, coat = { value: 0 }) {
    if (model) return Crowd.sculpted(R, tex, nb, model);
    return R.surface({
      name: fur ? 'fur' : 'creature', attrs: 'in vec3 aCol; in vec4 aB; in vec2 aV; in vec4 aF; in vec2 aRow;', uni: 'uniform highp sampler2D tBone; uniform float uNb,uNight,uStorm,uCoat;', vary: 'V vec3 vC; V float vM; V vec3 vP; V vec4 vI; V vec3 vCl; V vec4 vFl; V vec3 vSd; V vec3 vNo; V float vBk; V vec3 vHx; V vec3 vHy; V vec3 vHz;', fns: 'float fh(vec2 p){ p=fract(p*vec2(.1031,.1030)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x); }', uniforms: { tBone: { value: tex }, uNb: { value: nb }, uCoat: coat }, side: fur ? THREE.FrontSide : THREE.DoubleSide, flip: !fur,
      alpha: 'if(vCl.x<0.) discard; if(vCl.y>0.){ float dq=vnoise(vW.xz*9.+vW.y*7.)*.6+vnoise(vW.zy*23.+vW.x*11.)*.4; if(dq<vCl.y*1.25-.12) discard; }' + (fur ? /* glsl */`
        // hairs: one strand to a cell of the coat, each a little shorter and thinner than the last
        float hh=vFl.w; vec3 an=abs(vNo); vec2 fq=an.x>an.y&&an.x>an.z?vP.yz:an.y>an.z?vP.xz:vP.xy; float fs=vM; fq*=fs; vec2 fc=floor(fq), fr2=fract(fq)-.5; float r1=fh(fc),r2=fh(fc+17.3); float cl2=vnoise(fq*.16); vec2 fo=(vec2(r1,r2)-.5)*.5; float hgt=(.45+.55*r2)*(.62+.6*cl2); if(hh>hgt||length(fr2-fo)>mix(.62,.16,hh/hgt)) discard;` : ''),
      vert: /* glsl */`
        int gi=int(aRow.x+.5), b0=int(aB.x+.5)*3, b1=int(aB.y+.5)*3, B=int(uNb+.5)*3; vec4 p=vec4(position,1.); vec4 x0=texelFetch(tBone,ivec2(b0,gi),0),y0=texelFetch(tBone,ivec2(b0+1,gi),0),z0=texelFetch(tBone,ivec2(b0+2,gi),0);
        if(aB.z>0.){ x0=mix(x0,texelFetch(tBone,ivec2(b1,gi),0),aB.z); y0=mix(y0,texelFetch(tBone,ivec2(b1+1,gi),0),aB.z); z0=mix(z0,texelFetch(tBone,ivec2(b1+2,gi),0),aB.z); }
        vFl=vec4(aF.xyz,aRow.y); ${fur ? 'float fl=aF.w*aRow.y; p.xyz+=normal*fl*(1.-.45*aRow.y)+aF.xyz*fl*aRow.y*1.25; vM=1./clamp(aF.w*.11,.0016,.006);' : 'vM=aV.y;'}
        wpos=vec3(dot(x0,p),dot(y0,p),dot(z0,p)); vec3 sn=${fur ? 'normalize(normal+aF.xyz*aRow.y*.55)' : 'normal'}; wnor=normalize(vec3(dot(x0.xyz,sn),dot(y0.xyz,sn),dot(z0.xyz,sn))); vec3 sd=cross(normal,aF.xyz); vSd=vec3(dot(x0.xyz,sd),dot(y0.xyz,sd),dot(z0.xyz,sd)); vNo=normal; vHx=vec3(x0.x,y0.x,z0.x); vHy=vec3(x0.y,y0.y,z0.y); vHz=vec3(x0.z,y0.z,z0.z);
        ${fur ? 'vec3 wv=windAt(wpos); float wl=length(wv); wpos+=wv/max(wl,.01)*aF.w*aRow.y*aRow.y*(min(wl*.045,.8)+.25*sin(uTime*5.+position.x*9.+position.z*7.)*min(wl*.05,.5));' : ''}
        vec4 I=texelFetch(tBone,ivec2(B,gi),0), S=texelFetch(tBone,ivec2(B+1,gi),0); int grp=int(aV.x+.1)/16, id=int(aV.x+.1)%16; float pick=grp==0?S.x:grp==1?S.y:grp==2?S.z:S.w; if(id>0&&int(pick+.5)!=id) wpos=vec3(0.,-500.,0.);
        int sl=int(aB.w+.5); vC=sl>0?texelFetch(tBone,ivec2(B+1+sl,gi),0).rgb*aCol:aCol*(.82+.36*I.x); if(uCoat>0.&&sl==0){ vec4 ct=texelFetch(tBone,ivec2(B+2,gi),0); float hx=max(aCol.r,max(aCol.g,aCol.b)), hn=min(aCol.r,min(aCol.g,aCol.b)); vC=mix(vC,ct.rgb*dot(vC,vec3(.45,.45,.1)),ct.w*smoothstep(.12,.42,1.-hn/max(hx,.001))*smoothstep(.985,.95,1.-hn/max(hx,.001))); } vP=position; vI=I; vec4 pl=texelFetch(tBone,ivec2(B+9,gi),0), ds=texelFetch(tBone,ivec2(B+10,gi),0); vCl=vec3(dot(pl.xyz,wpos)+pl.w,ds.x,ds.y); vBk=ds.z;`,
      was: 'wold=wpos-texelFetch(tBone,ivec2(B+11,gi),0).xyz;',
      frag: /* glsl */`
        vec4 s=texture(tStroke,vP.xy*1.7+vP.zx*1.3+vI.x*7.); albedo=vC*(.74+.5*s.r); trans=.08; vec3 eyeV=normalize(uCam-vW);
        ${fur ? /* glsl */`
        float rk=fh(fc+5.1); albedo=vC*mix(.42,1.28,hh)*(.72+.56*rk)*(.8+.4*cl2); N=normalize(N+vSd*(r1-.5)*.9+vec3(0.,.15,0.)); trans=.3; gloss=.0;` : /* glsl */`
        N=normalize(N+(s.gba-.5)*.22);
        if(vFl.w>.0009){ vec3 f=normalize(vFl.xyz), sdm=normalize(cross(vNo,f)); vec2 q=vec2(dot(vP,sdm)*mix(16.,7.,sat(vFl.w*18.)),dot(vP,f)*2.6); vec4 h1=texture(tStroke,q),h2=texture(tStroke,q*2.7+.37); float nr=smoothstep(11.,2.5,distance(uCam,vW)), st=mix(h1.r,h1.r*.6+h2.r*.4,nr); albedo=vC*(1.+(st-.5)*mix(.26,.80,nr)); N=normalize(N+vSd*((h1.g-.5)*.9+(h2.g-.5)*.6)*mix(.25,.9,nr)); trans=.16; } // hair by hair from close by; from further off a coat, not a sprinkle of dots
        else if(vM<.5){ // bare hide: a net of creases, deeper round the joints, with dust in them
          float hx=max(vC.r,max(vC.g,vC.b)), nh=smoothstep(26.,3.,distance(uCam,vW))*smoothstep(.50,.36,1.-min(vC.r,min(vC.g,vC.b))/max(hx,.001))*smoothstep(.6,.35,hx); if(nh>0.){ vec3 q=vP*vec3(7.,13.,7.); q+=2.2*vnoise3(vP*3.1)+vec3(0.,1.4*vnoise3(vP*7.3+4.),0.); const float e=.05; float a0=vnoise3(q), b0=vnoise3(q*2.6+5.), d0=vnoise3(q*6.1+9.); float cr=smoothstep(.13,.0,abs(a0-.5))*.62+smoothstep(.15,.0,abs(b0-.5))*.40+smoothstep(.2,.0,abs(d0-.5))*.16; vec3 gr=vec3(vnoise3(q+vec3(e,0.,0.)),vnoise3(q+vec3(0.,e,0.)),vnoise3(q+vec3(0.,0.,e)))-a0, g2=vec3(vnoise3(q*2.6+5.+vec3(e,0.,0.)),vnoise3(q*2.6+5.+vec3(0.,e,0.)),vnoise3(q*2.6+5.+vec3(0.,0.,e)))-b0; float k1=smoothstep(.18,.02,abs(a0-.5)), k2=smoothstep(.2,.02,abs(b0-.5)); vec3 bump=gr/e*sign(a0-.5)*k1*.16+g2/e*sign(b0-.5)*k2*.10; bump-=vNo*dot(bump,vNo); N=normalize(N-(bump.x*vHx+bump.y*vHy+bump.z*vHz)*nh);
            albedo=mix(albedo,vC*(1.-.40*cr)*(.86+.28*vnoise3(vP*5.+2.)),nh); gloss=.10*(1.-cr)*nh; trans=.05; } }
        if(vM>4.5){ float lm=dot(vC,vec3(.33)), w=max(fwidth(lm)*.7,.02), k=smoothstep(.33-w,.33+w,lm); albedo*=mix(vec3(.030,.026,.028),vec3(.80,.77,.71),k)/max(vC,vec3(.02)); trans=.1; } else
        if(vM>.5&&vM<1.5){ albedo=vC*.5; gloss=.9; emis=vI.w; if(vBk>.5){ albedo=vec3(.10,.06,.045); gloss=0.; emis=0.; } } else if(vM>1.5&&vM<2.5){ gloss=.7; } else if(vM>2.5&&vM<3.5){ trans=.55; } else if(vM>3.5){ trans=.42; gloss=.12; }`}
        float fr=pow(1.-abs(dot(eyeV,N)),3.); albedo*=1.+fr*.7; albedo=mix(albedo,vec3(.03),vI.y); albedo=mix(albedo,mix(albedo,vec3(1.,.8,.45),.55),vI.z); emis=max(emis,vI.z*.25);
        ${fur ? CUT.replace(/if\(!gl_FrontFacing\)\{.*?gloss=0\.; \}/s, '') : CUT}`,
    });
  }
  /** Someone sculpted in Blender: the same skeleton rows, with baked sheets and a colour of one's own for each slot. */
  static sculpted(R, tex, nb, model) {
    return R.surface({
      name: 'villager', attrs: 'in vec3 aB; in vec3 aM; in vec2 aRow;', uni: 'uniform highp sampler2D tBone; uniform float uNb; uniform sampler2D tCol,tMix,tNor;', vary: 'V vec3 vP; V vec2 vU; flat V vec3 vM; flat V vec3 vC; V vec3 vR0; V vec3 vR1; V vec3 vR2; flat V vec4 vI; V vec3 vCl; flat V float vBk; flat V float vTk; flat V vec3 vAc;', fns: `/** How deep the cloth lies: gathered at the belt, crossed at the elbow, soft everywhere else. */ float drape(vec3 p){ float arm=smoothstep(.165,.19,abs(p.x)), up=smoothstep(.93,.97,p.y); vec2 rd=p.xz/max(length(p.xz),1e-3); float g=vnoise3(vec3(rd*7.,p.y*2.5+3.))*exp(-abs(p.y-.985)*8.)+.8*vnoise3(vec3(rd*4.5+9.,p.y*1.6))*(1.-up)*smoothstep(1.0,.80,p.y); float w=1.-abs(vnoise3(vec3(p.x*11.+p.y*7.,p.y*9.-p.x*5.,p.z*11.))*2.-1.); float el=exp(-pow((p.y-1.07)/.07,2.))+.8*exp(-pow((p.y-.955)/.035,2.)); float s=1.-abs(vnoise3(vec3(p.x*9.,p.y*34.+p.z*16.*sign(p.x),p.z*9.))*2.-1.); return mix(g*.030*(.4+.6*up)+w*.006*up+g*.02*(1.-up),s*s*.011*el+w*.005,arm); }`, uniforms: { tBone: { value: tex }, uNb: { value: nb }, ...model.tex }, side: THREE.DoubleSide,
      alpha: 'if(vCl.x<0.) discard; if(vCl.y>0.){ float dq=vnoise(vW.xz*9.+vW.y*7.)*.6+vnoise(vW.zy*23.+vW.x*11.)*.4; if(dq<vCl.y*1.25-.12) discard; }',
      vert: /* glsl */`
        int gi=int(aRow.x+.5), b0=int(aB.x+.5)*3, b1=int(aB.y+.5)*3, B=int(uNb+.5)*3; vec4 p=vec4(position,1.), ds=texelFetch(tBone,ivec2(B+10,gi),0); vTk=ds.w; p.y-=ds.w*.013*smoothstep(1.525,1.500,p.y)*smoothstep(1.40,1.45,p.y)*smoothstep(.015,.075,p.z); vec4 x0=texelFetch(tBone,ivec2(b0,gi),0),y0=texelFetch(tBone,ivec2(b0+1,gi),0),z0=texelFetch(tBone,ivec2(b0+2,gi),0);
        if(aB.z>0.){ x0=mix(x0,texelFetch(tBone,ivec2(b1,gi),0),aB.z); y0=mix(y0,texelFetch(tBone,ivec2(b1+1,gi),0),aB.z); z0=mix(z0,texelFetch(tBone,ivec2(b1+2,gi),0),aB.z); }
        wpos=vec3(dot(x0,p),dot(y0,p),dot(z0,p)); vR0=x0.xyz; vR1=y0.xyz; vR2=z0.xyz; vec4 I=texelFetch(tBone,ivec2(B,gi),0), S=texelFetch(tBone,ivec2(B+1,gi),0); int gv=int(aM.y+.5), grp=gv/16, id=gv%16; float pick=grp==0?S.x:grp==1?S.y:grp==2?S.z:S.w; if(id>0&&int(pick+.5)!=id) wpos=vec3(0.,-500.,0.);
        int sl=int(aM.z+.5); vC=sl>0?texelFetch(tBone,ivec2(B+1+sl,gi),0).rgb*1.12:vec3(1); vAc=texelFetch(tBone,ivec2(B+6,gi),0).rgb; vP=position; vU=uv; vM=aM; vI=I; vec4 pl=texelFetch(tBone,ivec2(B+9,gi),0); vCl=vec3(dot(pl.xyz,wpos)+pl.w,ds.x,ds.y); vBk=ds.z;`,
      was: 'wold=wpos-texelFetch(tBone,ivec2(B+11,gi),0).xyz;',
      frag: /* glsl */`
        vec3 on=texture(tNor,vU,uMip.x).xyz*2.-1., mx=texture(tMix,vU,uMip.x).xyz, c0=texture(tCol,vU,uMip.x).xyz; N=normalize(vec3(dot(vR0,on),dot(vR1,on),dot(vR2,on))); int mt=int(vM.x+.5); float rough=mx.x, near=smoothstep(8.,3.,distance(uCam,vW)); metal=mx.y; ao=mx.z; vec3 eyeV=normalize(uCam-vW);
        albedo=c0*c0*vC; if(mt==5){ albedo=vBk>.5?vC*.62:c0*c0; rough=vBk>.5?.6:.06; emis=vI.w; }
        if(near>0.&&(mt==4||mt==12||mt==9)){ Mt w=side3(mt==4?L_WEAVE:mt==9?L_THATCH:L_LEATHER,vP,normalize(on),mt==4?5.:4.,near*.7,N); albedo*=mix(vec3(1),w.c,near*.7); rough=mix(rough,clamp(rough+(w.r-.7)*.5,.05,1.),near); }
        if(mt==4&&near>0.){ // needlework: folds, a buttoned front, braid at the cuffs and the hem
          float e=.004, d0=drape(vP); vec3 gd=vec3(drape(vP+vec3(e,0.,0.)),drape(vP+vec3(0.,e,0.)),drape(vP+vec3(0.,0.,e)))-d0; gd*=near/e; vec3 rn=normalize(on), t=gd-rn*dot(gd,rn); N=normalize(N-vec3(dot(vR0,t),dot(vR1,t),dot(vR2,t))*1.1); ao*=mix(1.,.72+.28*smoothstep(-.35,.25,rn.y*0.+d0*42.-.15),near);
          int sl=int(vM.z+.5); if(sl==3){ float arm=smoothstep(.168,.180,abs(vP.x)), hem=arm*(1.-smoothstep(.934,.940,vP.y))+(1.-arm)*(1.-smoothstep(.752,.758,vP.y)); vec3 tr=mix(vAc,vC*.45,step(dot(abs(vAc-vC),vec3(1.)),.10)); float zz=step(.5,fract((arm>.5?atan(vP.x-.22*sign(vP.x),vP.z)*2.4:atan(vP.x,vP.z)*9.)+abs(fract(vP.y*42.)-.5))); albedo=mix(albedo,tr*tr/max(tr,.05)*(.62+.5*zz)*c0.g,hem*near*.9);
            float fr0=step(.0,vP.z)*(1.-arm)*smoothstep(1.375,1.36,vP.y)*smoothstep(1.005,1.01,vP.y); float ln=smoothstep(.0022,.0008,abs(vP.x-.014)); albedo*=1.-.5*ln*fr0*near; float by=(fract((vP.y-1.02)/.066)-.5)*.066; float bd=length(vec2(vP.x,by)); float bt=smoothstep(.0086,.0074,bd)*fr0*near; albedo=mix(albedo*(1.-.4*smoothstep(.013,.008,bd)*fr0*near),vec3(.62,.42,.16),bt); rough=mix(rough,.35,bt); metal=mix(metal,.8,bt); } }
        if(vTk>.02&&mt==13&&vP.z>.08){ float o=length(vec2(vP.x/.0165,(vP.y-1.5155)/(.0025+.0065*vTk))); albedo=mix(vec3(.05,.012,.012),albedo,smoothstep(.75,1.05,o)); } gloss=1.-rough; float fr=pow(1.-abs(dot(eyeV,N)),3.); if(mt==4){ albedo*=1.+fr*.8; trans=.10; } else if(mt==13) trans=.22; else if(mt==8) trans=.2; else if(mt==9) trans=.3;
        vec4 st=stateAt(vW.xz); albedo*=1.-.28*st.z*(1.-metal); gloss=max(gloss,st.z*.3); albedo=mix(albedo,vec3(.03),vI.y); albedo=mix(albedo,mix(albedo,vec3(1.,.8,.45),.55),vI.z); emis=max(emis,vI.z*.25); if(vI.y>.01||vI.z>.01) metal=0.;
        ${CUT}`,
    });
  }
  begin() { this.n = 0; }
  /** The last two texels: whole, or on one side of a plane, or coming apart into light. */
  whole(o, di = 0, lid = 0) { const e = o + this.nb * 12 + 36, d = this.d; d[e] = d[e + 1] = d[e + 2] = 0; d[e + 3] = 1; d[e + 4] = di; d[e + 5] = 0; d[e + 6] = lid; d[e + 7] = 0; }
  /** Turn the instance at o into the two parts of a cut body. */
  halves(o, cut) {
    const d = this.d, W = this.w * 4, at0 = o / W * 3, o2 = this.next(this.D[o / W], this.Z[o / W], { x: this.P[at0], y: this.P[at0 + 1], z: this.P[at0 + 2] }), nb = this.nb * 12, src = this._t ||= new Float32Array(W); src.set(d.subarray(o, o + W)); cut.parts.forEach((P, i) => {
      const at = i ? o2 : o; if (at < 0) return; if (i) d.set(src, at); const G = P.G; for (let b = 0; b < nb; b += 12) for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) d[at + b + r * 4 + c] = G[r] * src[b + c] + G[4 + r] * src[b + 4 + c] + G[8 + r] * src[b + 8 + c] + (c === 3 ? G[12 + r] : 0);
      // the plane travels with its half
      const n = cut.n, k = P.k, nx = (G[0] * n.x + G[4] * n.y + G[8] * n.z) * k, ny = (G[1] * n.x + G[5] * n.y + G[9] * n.z) * k, nz = (G[2] * n.x + G[6] * n.y + G[10] * n.z) * k, q = cut.o, X = G[0] * q.x + G[4] * q.y + G[8] * q.z + G[12], Y = G[1] * q.x + G[5] * q.y + G[9] * q.z + G[13], Z = G[2] * q.x + G[6] * q.y + G[10] * q.z + G[14], e = at + nb + 36; d[e] = nx; d[e + 1] = ny; d[e + 2] = nz; d[e + 3] = -(nx * X + ny * Y + nz * Z); d[e + 4] = cut.di; d[e + 5] = 1; d[e + 6] = d[e + 7] = 0;
    });
  }
  /** Returns the write offset for the next instance, or -1. D is its distance, z its size, p where it stands. */
  next(D = 0, z = 1, p = null) { if (this.n >= this.cap) return -1; this.D[this.n] = D; this.Z[this.n] = z; const o = this.n * 3, a = this.n * this.w * 4, m = a + this.nb * 12 + 44, d = this.d; if (p) { this.P[o] = p.x; this.P[o + 1] = p.y; this.P[o + 2] = p.z; } else this.P[o] = NaN; d[m] = d[m + 1] = d[m + 2] = d[m + 3] = 0;
    if (p?.isVector3) { let w = this.seen.get(p); const f = this.R.frame; if (!w) this.seen.set(p, w = { f, x: p.x, y: p.y, z: p.z, X: p.x, Y: p.y, Z: p.z }); if (w.f !== f) { if (f - w.f < 3) { w.x = w.X; w.y = w.Y; w.z = w.Z; } else { w.x = p.x; w.y = p.y; w.z = p.z; } w.f = f; } w.X = p.x; w.Y = p.y; w.Z = p.z; d[m] = p.x - w.x; d[m + 1] = p.y - w.y; d[m + 2] = p.z - w.z; } this.n++; return a; }
  end() {
    const { hi, lo, far, dot, fur, n, D, Z, shells } = this, ord = this.ord ||= []; ord.length = n; for (let i = 0; i < n; i++) ord[i] = i; ord.sort((a, b) => D[a] / Z[a] - D[b] / Z[b]); hi.n = lo.n = far.n = dot.n = 0; let f = 0; for (let k = 0; k < n; k++) { const i = ord[k], near = k < this.maxHi && D[i] < 7 + Z[i] * 11, q = near ? hi : D[i] > 22 + Z[i] * 24 ? dot : D[i] > 8 + Z[i] * 10 ? far : lo; q.a.array[q.n++ * 2] = i; if (fur && k < this.maxFur && D[i] < 4 + Z[i] * 7) for (let j = 1; j <= shells; j++, f++) { fur.a.array[f * 2] = i; fur.a.array[f * 2 + 1] = j / shells; } } if (fur) fur.n = f;
    for (const q of fur ? [hi, lo, far, dot, fur] : [hi, lo, far, dot]) { q.g.instanceCount = q.n; q.m.visible(q.n > 0); if (q.n) q.a.needsUpdate = true; } if (n) this.tex.needsUpdate = true;
  }
  /** Which of them throw a shadow into cascade c. */
  cast(c, R) {
    const q = this.sh[c], P = this.P; let n = 0; for (let i = 0; i < this.n; i++) { const z = this.Z[i], o = i * 3; if (P[o] === P[o] && (c === 2 && this.D[i] < 22 || !R.casts(P[o], P[o + 1] + z * 0.5, P[o + 2], z * 1.1 + 0.2))) continue; q.a.array[n++ * 2] = i; }
    q.g.instanceCount = n; q.m.visible(n > 0); if (n) { q.a.clearUpdateRanges(); q.a.addUpdateRange(0, n * 2); q.a.needsUpdate = true; }
  }
}
