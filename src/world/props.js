// Shape builder and shader for everything people made, plus the catalogue of loose objects.
import * as THREE from 'three';
import { linArr, V3, TAU, rng } from '../core/util.js';
import { RAPIER, PropBatch, hull } from '../physics/world.js';

export const M = { PAINT: 0, WOOD: 1, SHINGLE: 2, METAL: 3, CLOTH: 4, WINDOW: 5, STONE: 6, GLOW: 7, STRAW: 8, LEAF: 9, LEATHER: 12, SKIN: 13 };
export class Shape {
  constructor(seed = 1) { this.p = []; this.n = []; this.c = []; this.m = []; this.uv = []; this.grain = 1; this.off = [0, 0]; this.r = rng(seed); this.ur = rng(seed + 91); this.x = new THREE.Matrix4(); }
  at(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) { this.grain = 1; this.off = [this.ur() * 7, this.ur() * 7]; this.x.compose(V3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), V3(1, 1, 1)); return this; }
  /** uv is in metres, v along the grain: along a box's longest side, up a lathe, up a wall. */
  tri(a, b, c, col, mat, na, nb, nc, uvs) {
    { const q = [a.x, a.y, a.z].map((_, i) => { const e = 'xyz', j = e[(i + 1) % 3], k = e[(i + 2) % 3]; return Math.abs((b[j] - a[j]) * (c[k] - a[k]) - (b[k] - a[k]) * (c[j] - a[j])); }), k = q[0] > q[1] && q[0] > q[2] ? 0 : q[1] > q[2] ? 1 : 2, g = this.grain === k ? (k === 1 ? 2 : k === 0 ? 1 : 0) : this.grain, h = 3 - k - g, e = 'xyz';[a, b, c].forEach((v, i) => { const u = uvs ? uvs[i] : [v[e[h]], v[e[g]]]; this.uv.push(u[0] + this.off[0], u[1] + this.off[1]); }); } const nn = na ? null : V3().subVectors(b, a).cross(V3().subVectors(c, a)).normalize(), ro = new THREE.Matrix3().setFromMatrix4(this.x);[[a, na], [b, nb], [c, nc]].forEach(([v, k]) => { const p = v.clone().applyMatrix4(this.x), q = (k || nn).clone().applyMatrix3(ro).normalize(); this.p.push(p.x, p.y, p.z); this.n.push(q.x, q.y, q.z); this.c.push(...col); this.m.push(mat); }); }
  quad(a, b, c, d, col, mat) { this.tri(a, b, c, col, mat); this.tri(a, c, d, col, mat); }
  /** Box with chamfered edges, so corners catch a painted highlight. */
  box(w, h, d, hex, mat = 0, bev = 0.02) {
    this.grain = w >= h && w >= d ? 0 : h >= d ? 1 : 2; if (mat === 2) this.grain = d > w ? 0 : 2; if (mat === 6 || mat === 0) this.grain = 1;
    const col = linArr(hex), W = w / 2, Hh = h / 2, D = d / 2, b = Math.min(bev, W * 0.4, Hh * 0.4, D * 0.4), hi = col.map(x => Math.min(1, x * 1.35)); const P = (x, y, z) => V3(x, y, z);
    for (const s of [-1, 1]) {
      const q = (a, bb, c, dd, k = col) => (s > 0 ? this.quad(a, bb, c, dd, k, mat) : this.quad(dd, c, bb, a, k, mat));
      q(P(-W + b, -Hh + b, s * D), P(W - b, -Hh + b, s * D), P(W - b, Hh - b, s * D), P(-W + b, Hh - b, s * D)); q(P(s * W, -Hh + b, D - b), P(s * W, -Hh + b, -D + b), P(s * W, Hh - b, -D + b), P(s * W, Hh - b, D - b)); q(P(-W + b, s * Hh, D - b), P(W - b, s * Hh, D - b), P(W - b, s * Hh, -D + b), P(-W + b, s * Hh, -D + b));
      for (const t of [-1, 1]) { const f = (a, bb, c, dd) => { const n = V3().subVectors(bb, a).cross(V3().subVectors(c, a)), m = V3().add(a).add(bb).add(c).add(dd); n.dot(m) > 0 ? this.quad(a, bb, c, dd, hi, mat) : this.quad(dd, c, bb, a, hi, mat); }; f(P(s * (W - b), -Hh + b, t * D), P(s * W, -Hh + b, t * (D - b)), P(s * W, Hh - b, t * (D - b)), P(s * (W - b), Hh - b, t * D)); f(P(-W + b, s * (Hh - b), t * D), P(W - b, s * (Hh - b), t * D), P(W - b, s * Hh, t * (D - b)), P(-W + b, s * Hh, t * (D - b))); f(P(s * W, t * (Hh - b), -D + b), P(s * W, t * (Hh - b), D - b), P(s * (W - b), t * Hh, D - b), P(s * (W - b), t * Hh, -D + b)); }
    } return this;
  }
  /** Lathe around y: profile is [[radius, y], ...] from bottom to top. */
  lathe(pr, sides, hex, mat = 0, o = {}) {
    const cols = Array.isArray(hex) ? hex.map(linArr) : pr.map(() => linArr(hex)), pt = (k, s) => { const a = s / sides * TAU + (o.rot || 0); return V3(Math.cos(a) * pr[k][0] * (o.sx || 1), pr[k][1], Math.sin(a) * pr[k][0] * (o.sz || 1)); }, sl = k => { const a = pr[Math.max(0, k - 1)], b = pr[Math.min(pr.length - 1, k + 1)]; return V3(b[1] - a[1], a[0] - b[0], 0).normalize(); };
    const Rm = Math.max(...pr.map(q => q[0])), Lk = [0]; for (let k = 1; k < pr.length; k++) Lk.push(Lk[k - 1] + Math.hypot(pr[k][0] - pr[k - 1][0], pr[k][1] - pr[k - 1][1])); const wu = Math.max(0.5, Math.round(TAU * Rm)); // whole metres round, so the seam closes
    for (let k = 0; k < pr.length - 1; k++) for (let s = 0; s < sides; s++) { const a = pt(k, s), b = pt(k, s + 1), c = pt(k + 1, s + 1), d = pt(k + 1, s), col = cols[k], T = (kk, ss) => [ss / sides * wu * (TAU * Rm < 0.6 ? TAU * Rm / 0.5 : 1), Lk[kk]]; if (o.flat) { this.quad(b, a, d, c, col, mat); continue; } const N = (kk, ss) => { const an = ss / sides * TAU + (o.rot || 0), q = sl(kk); return V3(Math.cos(an) * q.x, q.y, Math.sin(an) * q.x).normalize(); }; if (pr[k][0] > 1e-5) this.tri(b, a, d, col, mat, N(k, s + 1), N(k, s), N(k + 1, s), [T(k, s + 1), T(k, s), T(k + 1, s)]); if (pr[k + 1][0] > 1e-5) this.tri(b, d, c, col, mat, N(k, s + 1), N(k + 1, s), N(k + 1, s + 1), [T(k, s + 1), T(k + 1, s), T(k + 1, s + 1)]); }
    return this;
  }
  cyl(r0, r1, h, sides, hex, mat = 0, o = {}) { const b = o.bev ?? 0.015; return this.lathe([[0, -h / 2], [Math.max(0, r0 - b), -h / 2], [r0, -h / 2 + b], [r1, h / 2 - b], [Math.max(0, r1 - b), h / 2], [0, h / 2]], sides, hex, mat, o); }
  ball(r, hex, mat = 0, o = {}) { const n = o.n || 6, pr = []; for (let i = 0; i <= n; i++) { const a = i / n * Math.PI; pr.push([Math.sin(a) * r, -Math.cos(a) * r * (o.sy || 1)]); } return this.lathe(pr, o.sides || 10, hex, mat, o); }
  torus(R, r, hex, mat = 0, sides = 24, ring = 7, arc = TAU) { const col = linArr(hex), P = (i, j) => { const a = i / sides * arc, b = j / ring * TAU; return [V3(Math.cos(a) * (R + Math.cos(b) * r), Math.sin(a) * (R + Math.cos(b) * r), Math.sin(b) * r), V3(Math.cos(a) * Math.cos(b), Math.sin(a) * Math.cos(b), Math.sin(b))]; }; for (let i = 0; i < sides; i++) for (let j = 0; j < ring; j++) { const [a, na] = P(i, j), [b, nb] = P(i + 1, j), [c, nc] = P(i + 1, j + 1), [d, nd] = P(i, j + 1); this.tri(a, b, c, col, mat, na, nb, nc); this.tri(a, c, d, col, mat, na, nc, nd); } return this; }
  /** Polygon extruded along z, both faces drawn. pts are counter-clockwise [x, y]. */
  slab(pts, d, hex, mat = 0) { const col = linArr(hex), f = pts.map(p => V3(p[0], p[1], d / 2)), b = pts.map(p => V3(p[0], p[1], -d / 2)); for (let i = 1; i + 1 < pts.length; i++) { this.tri(f[0], f[i], f[i + 1], col, mat); this.tri(b[0], b[i + 1], b[i], col, mat); } for (let i = 0; i < pts.length; i++) { const j = (i + 1) % pts.length; this.quad(f[j], f[i], b[i], b[j], col, mat); } return this; }
  geom() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('aCol', new THREE.Float32BufferAttribute(this.c, 3)); g.setAttribute('aMt', new THREE.Float32BufferAttribute(this.m, 1)); g.setAttribute('aUv', new THREE.Float32BufferAttribute(this.uv, 2)); return g; }
}

/** Shared look for props, buildings, tools and gear. */
export const PROP_FRAG = /* glsl */`
  int mt=int(vMt+.5); vec2 q=vUv*.5; vec2 dx=dFdx(q), dy=dFdy(q); float layer=L_PLASTER, k=.45, gk=.7, sc=1.; float t=.5;
  if(mt==1){ layer=L_TIMBER; k=1.; gk=.9; } else if(mt==2){ layer=L_SHINGLES; k=1.3; sc=1.15; vec3 up=cross(dFdy(vW),N)*dx.y+cross(N,dFdx(vW))*dy.y; if(up.y<0.){ q.y=-q.y; dx.y=-dx.y; dy.y=-dy.y; } }
  else if(mt==3||mt==7){ layer=L_METAL; k=.8; gk=1.; sc=2.; } else if(mt==4||mt==14){ layer=L_WEAVE; k=.9; sc=2.; } else if(mt==6){ layer=L_MASONRY; k=1.3; } else if(mt==8){ layer=L_THATCH; k=1.; sc=1.4; } else if(mt==9){ layer=L_LEATHER; sc=2.; k=.5; } else if(mt==12||mt==13){ layer=L_LEATHER; sc=mt==13?6.:3.; k=mt==13?.25:.9; gk=mt==13?.8:1.1; }
  Mt m=matG(layer,q*sc,dx*sc,dy*sc); vec4 s=texture(tStroke,vUv*.6); t=s.r; albedo=vCol*mix(vec3(1),m.c,mt==0?.8:mt==13?.35:1.)*(.86+.28*t); gloss=sat((1.-m.r)*gk+.03); ao=mix(1.,m.ao,mt==0?.4:.75); N=bump(N,vW,dx,dy,m.n*k);
  if(mt==3){ metal=1.; albedo=min(vCol*m.c*1.25,vec3(.98)); gloss=clamp(1.-m.r*.95,.25,.9); }
  else if(mt==4){ trans=.35; } else if(mt==9){ trans=.6; } else if(mt==8){ trans=.15; }
  else if(mt==5){ float gl=smoothstep(.15,.55,uNight+uStorm*.5); N=normalize(vN+(s.gba-.5)*.05); albedo=mix(S(20.,28.,34.),S(255.,186.,90.),gl); emis=gl*3.4; gloss=.93; ao=1.; }
  else if(mt==7){ emis=vT.w>.0?0.:4.5; albedo=vCol; }
  vec4 st=texture(tState,vW.xz/WORLD+.5); albedo*=1.-.3*st.z; gloss=max(gloss,st.z*.35*step(.3,N.y)); float sn=max(st.w,texture(tBiome,wuv(vW.xz)).w*.85)*smoothstep(.55,.85,N.y+(s.a-.5)*.4); albedo=mix(albedo,S(232.,240.,252.),sn*step(vMt,6.5)); metal*=1.-sn;
  albedo=mix(albedo,S(22.,18.,18.)*(.6+t),smoothstep(0.,.7,vT.y)); metal*=1.-smoothstep(0.,.3,vT.y); float em=smoothstep(.05,.4,vT.y)*smoothstep(1.,.6,vT.y)*smoothstep(.5,.75,vnoise3(vW*3.+uTime)); albedo=mix(albedo,S(255.,96.,20.),em); emis=max(emis,em*6.);
  if(vT.z>.01){ float a=smoothstep(.62,.7,vnoise3(vL*4.+uTime*9.)); albedo=mix(albedo,vec3(.4,.7,1.),a*vT.z); emis=max(emis,a*vT.z*9.); }`;

export function propSurface(R, extra = {}) {
  return R.surface({
    name: 'prop', attrs: 'in vec3 aCol; in float aMt; in vec2 aUv; in vec4 iA,iB,iC,iT;', vary: 'V vec3 vL; V vec3 vLn; V vec3 vCol; V float vMt; V vec4 vT; V vec2 vUv;', uni: 'uniform float uNight,uStorm;',
    vert: 'mat3 rs=mat3(iA.xyz,iB.xyz,iC.xyz); wpos=position*rs+vec3(iA.w,iB.w,iC.w); wnor=normalize(normal*rs+1e-6); vL=position; vLn=normal; vCol=aCol; vMt=aMt; vT=iT; vUv=aUv;', was: 'drift', frag: PROP_FRAG, ...extra,
  });
}

const C = RAPIER.ColliderDesc, wood = '#8a5a38', dark = '#5a3a28', brass = '#c8963c', steel = '#7c8490';
/** name -> geometry, collider, physical properties */
export const CATALOG = {
  crate: { cap: 60, make: s => { s.box(0.86, 0.86, 0.86, '#9a6a40', 1); for (const y of [-0.4, 0.4]) for (const [x, z, w, d] of [[0, 0.41, 0.92, 0.1], [0, -0.41, 0.92, 0.1], [0.41, 0, 0.1, 0.72], [-0.41, 0, 0.1, 0.72]]) s.at(x, y, z).box(w, 0.1, d, '#7a4e2e', 1); }, col: () => C.cuboid(0.46, 0.46, 0.46).setDensity(210), vol: 0.72, area: 0.9, flammable: true, hp: 9, shards: 'plank' },
  barrel: { cap: 40, make: s => { s.lathe([[0, -0.5], [0.3, -0.5], [0.37, -0.2], [0.39, 0], [0.37, 0.2], [0.3, 0.5], [0, 0.5]], 14, '#8c5c38', 1); for (const y of [-0.3, 0.3]) s.at(0, y, 0).lathe([[0.355, -0.03], [0.375, 0], [0.355, 0.03]], 14, steel, 3); }, col: () => C.cylinder(0.5, 0.36).setDensity(230), vol: 0.42, area: 0.6, flammable: true, hp: 9, shards: 'plank' },
  log: { cap: 90, make: s => { s.at(0, 0, 0, 0, 0, Math.PI / 2).cyl(0.17, 0.16, 1.5, 9, '#6e4a36', 8); s.at(0.752, 0, 0, 0, 0, Math.PI / 2).cyl(0.14, 0.14, 0.012, 9, '#d8a870', 0); s.at(-0.752, 0, 0, 0, 0, Math.PI / 2).cyl(0.14, 0.14, 0.012, 9, '#d8a870', 0); }, col: () => C.cylinder(0.75, 0.165).setRotation({ x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 }).setDensity(520), vol: 0.13, area: 0.5, flammable: true },
  plank: { cap: 140, make: s => s.box(0.7, 0.05, 0.14, '#94623c', 1), col: () => C.cuboid(0.35, 0.025, 0.07).setDensity(420), vol: 0.008, area: 0.1, flammable: true, sliceable: false },
  hay: { cap: 26, make: s => { s.at(0, 0, 0, Math.PI / 2).cyl(0.62, 0.62, 1.0, 16, '#d8ac50', 8, { bev: 0.07 }); }, col: () => C.cylinder(0.5, 0.62).setRotation({ x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 }).setDensity(95), vol: 1.2, area: 1.3, flammable: true, float: 0.6 },
  pumpkin: { cap: 40, make: s => { for (let i = 0; i < 9; i++) { const a = i / 9 * TAU; s.at(Math.cos(a) * 0.12, 0, Math.sin(a) * 0.12).ball(0.17, i % 2 ? '#e07a22' : '#d06a1a', 0, { sy: 0.95, sides: 8 }); } s.at(0, 0.2, 0, 0.2, 0, 0.1).cyl(0.03, 0.02, 0.13, 6, '#5c7a30'); }, col: () => C.ball(0.24).setDensity(420), vol: 0.06, area: 0.2, hp: 7, shards: 'pulp' },
  pulp: { cap: 60, make: s => s.lathe([[0, -0.03], [0.1, 0], [0.06, 0.07], [0, 0.05]], 5, '#ea8a30'), col: () => C.ball(0.06).setDensity(420), vol: 0.001, area: 0.02, sliceable: false },
  trash: { cap: 14, make: s => { s.lathe([[0, -0.45], [0.27, -0.45], [0.33, 0.4], [0.35, 0.42], [0.35, 0.45], [0.31, 0.45], [0.26, -0.38], [0, -0.38]], 14, '#6a7a78', 3); }, col: () => C.cylinder(0.45, 0.32).setDensity(120), vol: 0.2, area: 0.5, metal: true },
  lid: { cap: 14, make: s => { s.lathe([[0.37, -0.03], [0.37, 0.0], [0.2, 0.07], [0, 0.09]], 14, '#7c8c88', 3); s.at(0, 0.11, 0).box(0.14, 0.05, 0.04, '#4c5654', 3); }, col: () => C.cylinder(0.04, 0.36).setDensity(200), vol: 0.02, area: 0.35, metal: true, drag: 1.6 },
  scrap: { cap: 50, make: s => { s.box(0.12, 0.05, 0.09, '#d8cba8'); s.at(0.05, 0.03, 0.02).ball(0.045, '#b0402c'); }, col: () => C.cuboid(0.07, 0.035, 0.05).setDensity(300), vol: 0.001, area: 0.04, flammable: true, sliceable: false },
  stool: { cap: 24, make: s => { s.at(0, 0.22, 0).cyl(0.2, 0.2, 0.06, 12, wood, 1); for (let i = 0; i < 3; i++) { const a = i / 3 * TAU; s.at(Math.cos(a) * 0.13, -0.04, Math.sin(a) * 0.13, Math.sin(a) * 0.15, 0, -Math.cos(a) * -0.15).cyl(0.025, 0.02, 0.48, 6, dark, 1); } }, col: () => C.cylinder(0.26, 0.19).setDensity(170), vol: 0.03, area: 0.2, flammable: true, hp: 12, shards: 'plank' },
  table: { cap: 14, make: s => { s.at(0, 0.36, 0).box(1.7, 0.07, 0.8, '#9a6a42', 1); for (const x of [-0.72, 0.72]) for (const z of [-0.3, 0.3]) s.at(x, 0, z).box(0.08, 0.7, 0.08, dark, 1); }, col: () => [C.cuboid(0.85, 0.035, 0.4).setTranslation(0, 0.36, 0).setDensity(260), C.cuboid(0.76, 0.35, 0.34).setTranslation(0, -0.01, 0).setDensity(40)], vol: 0.14, area: 0.9, flammable: true, hp: 14, shards: 'plank' },
  lantern: { cap: 24, make: s => { s.at(0, -0.14, 0).cyl(0.09, 0.09, 0.03, 8, '#3a3436', 3); s.at(0, 0, 0).cyl(0.07, 0.07, 0.22, 8, '#ffb54a', 7); s.at(0, 0.15, 0).lathe([[0.1, -0.03], [0.09, 0], [0.02, 0.07], [0, 0.07]], 8, '#3a3436', 3); s.at(0, 0.25, 0).torus(0.04, 0.008, '#3a3436', 3, 10, 5); }, col: () => C.cylinder(0.17, 0.09).setDensity(300), vol: 0.008, area: 0.06, metal: true, lamp: [1, 0.62, 0.24], sliceable: false },
  boat: { cap: 4, make: s => { const L = 1.9, h = [], N2 = 9; for (let i = 0; i <= N2; i++) { const t = i / N2 * 2 - 1, w = 0.62 * Math.pow(1 - Math.abs(t) ** 2.4, 0.6), y = 0.13 * t * t; h.push([t * L, w, y]); } const c = linArr('#8a4a34'), ci = linArr('#b07a50'); for (let i = 0; i < N2; i++) { const [x0, w0, y0] = h[i], [x1, w1, y1] = h[i + 1]; for (const k of [-1, 1]) { const o = [V3(x0, -0.28 + y0, 0), V3(x1, -0.28 + y1, 0), V3(x1, 0.05 + y1, k * w1), V3(x1, 0.26 + y1, k * w1 * 1.05), V3(x0, 0.26 + y0, k * w0 * 1.05), V3(x0, 0.05 + y0, k * w0)], m = [V3(x0, -0.05 + y0 * 0.6, k * w0 * 0.55), V3(x1, -0.05 + y1 * 0.6, k * w1 * 0.55)]; const f = (a, b, d, e, col, inn) => ((k > 0) !== inn ? s.quad(a, b, d, e, col, 1) : s.quad(e, d, b, a, col, 1)); f(o[0], o[1], o[2], o[5], c, true); f(o[5], o[2], o[3], o[4], c, true); f(o[4], o[3], m[1], m[0], ci, true); f(m[0], m[1], V3(x1, -0.05 + y1 * 0.6, 0), V3(x0, -0.05 + y0 * 0.6, 0), ci, true); } } for (const x of [-0.7, 0.5]) s.at(x, 0.1, 0).box(0.26, 0.05, 1.05, wood, 1); }, col: () => [C.cuboid(1.6, 0.16, 0.5).setTranslation(0, -0.08, 0).setDensity(180), C.cuboid(1.5, 0.14, 0.05).setTranslation(0, 0.16, 0.55).setDensity(90), C.cuboid(1.5, 0.14, 0.05).setTranslation(0, 0.16, -0.55).setDensity(90)], vol: 0.85, area: 1.2, flammable: true, sliceable: false },
  anvil: { cap: 2, make: s => { s.box(0.24, 0.18, 0.2, '#4a4e56', 3); s.at(0, 0.18, 0).box(0.6, 0.18, 0.22, '#5c626c', 3); s.at(0.4, 0.2, 0, 0, 0, -Math.PI / 2).lathe([[0.09, 0], [0.06, 0.12], [0, 0.24]], 8, '#5c626c', 3); }, col: () => C.cuboid(0.32, 0.18, 0.12).setTranslation(0, 0.09, 0).setDensity(3000), vol: 0.03, area: 0.15, metal: true },
  fish: { cap: 40, make: s => { s.at(0, 0, 0, 0, 0, -Math.PI / 2).lathe([[0, -0.2], [0.03, -0.17], [0.065, -0.05], [0.06, 0.05], [0.02, 0.15], [0, 0.17]], 8, ['#d87a5a', '#c86a50', '#b8c0c4', '#8aa0aa', '#7890a0', '#7890a0'], 3, { sz: 0.55 }); s.at(-0.2, 0, 0).slab([[0, 0], [-0.09, 0.07], [-0.06, 0], [-0.09, -0.07]].reverse(), 0.012, '#7890a0', 3); }, col: () => C.cuboid(0.18, 0.05, 0.03).setDensity(900), vol: 0.0012, area: 0.03, sliceable: false },
  apple: { cap: 60, make: s => { s.ball(0.055, '#c8382c', 0, { sides: 8, n: 5 }); }, col: () => C.ball(0.055).setDensity(700), vol: 0.0008, area: 0.01, sliceable: false },
  pebble: { cap: 90, make: s => { const r = s.r, pr = [[0, -0.13], [0.13, -0.09], [0.2, 0.0], [0.15, 0.1], [0, 0.14]]; s.lathe(pr, 7, '#9a8f92', 6, { flat: true, sx: 1.2, sz: 0.85 }); void r; }, col: () => C.ball(0.16).setDensity(1700), vol: 0.017, area: 0.1, sliceable: false },
};
export class Props {
  constructor(R, phys) { this.R = R; this.ph = phys; this.surf = propSurface(R); this.b = {}; for (const [k, d] of Object.entries(CATALOG)) { const s = new Shape(k.length); d.make(s); d.geom = s.geom(); this.b[k] = new PropBatch(R, d.geom, this.surf, d.cap); } this.shards = []; }
  spawn(kind, p, o = {}) {
    const d = CATALOG[kind], B = this.b[kind]; if (!B.free.length && !this.ph.forget(b => b.kind === kind && !b.keep)) { const old = this.ph.list.find(b => b.kind === kind && !b.held && !b.keep); if (!old) return null; this.ph.remove(old); }
    const e = new THREE.Quaternion().setFromEuler(new THREE.Euler(o.rx || 0, o.ry || 0, o.rz || 0)), rb = RAPIER.RigidBodyDesc.dynamic().setTranslation(p.x, p.y, p.z).setRotation(o.q || e).setCanSleep(true).setLinearDamping(0.05).setAngularDamping(0.25).setCcdEnabled(!!o.ccd); if (o.v) rb.setLinvel(o.v.x, o.v.y, o.v.z);
    const cols = d.col(); for (const c of Array.isArray(cols) ? cols : [cols]) c.setFriction(0.75).setRestitution(d.bounce || 0.12);
    return this.ph.add(rb, cols, { name: kind, kind, batch: B, area: d.area, vol: d.vol, flammable: !!d.flammable, metal: !!d.metal, hp: d.hp || Infinity, shards: d.shards, sliceable: d.sliceable !== false, drag: d.drag || 1.1, float: d.float || 1, lamp: d.lamp, geom: d.geom, ...o.props });
  }
  /** A one-off convex body from arbitrary geometry: used for the halves of cut things. */
  shard(geom, p, q, o = {}, surf = this.surf) {
    const a = geom.attributes.position.array, col = hull(a); if (!col) return null; const batch = new PropBatch(this.R, geom, surf, 1), rb = (o.fixed ? RAPIER.RigidBodyDesc.fixed() : RAPIER.RigidBodyDesc.dynamic()).setTranslation(p.x, p.y, p.z).setRotation(q).setLinearDamping(0.05).setAngularDamping(0.3);
    const b = this.ph.add(rb, col.setDensity(o.density || 400).setFriction(0.8), { name: 'shard', kind: 'shard', batch, geom, ...o, onRemove: () => { batch.mesh.remove(); geom.dispose(); batch.g.dispose(); this.shards.splice(this.shards.indexOf(b), 1); } }); this.shards.push(b); if (this.shards.length > 150) { const old = this.shards.find(s => s !== b && !s.held); if (old) this.ph.remove(old); } return b;
  }
}
