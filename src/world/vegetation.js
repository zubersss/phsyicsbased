// Trees, bushes and boulders: where they grow, how they bend, burn, fall and grow back.
import * as THREE from 'three';
import { rng, V3, TAU, clamp, lerp, smooth, noise2, lin, damp } from '../core/util.js';
import { WORLD, HALF, VILLAGE, ELDER, OVERLOOK, OBSERVATORY, LAKE } from './terrain.js';
import { buildTree, buildRock } from './trees.js';

const PAL = {
  oak: ['#66752a', '#dba032', '#dd6c22', '#a8361c'], aspen: ['#4d8034', '#8fa53a', '#d0b83e', '#e2a03a'], pine: ['#1f4a34', '#2d6440', '#3f7a46', '#557f3c'],
  sapling: ['#2b6a3a', '#43893f', '#5b9a44', '#7aa546'], bush: ['#3f6a28', '#6f8f30', '#c79a34', '#cf5f2a'], snag: ['#333', '#333', '#333', '#333'].map(() => '#3a3030'), elder: ['#3a3030', '#3a3030', '#3a3030', '#3a3030'],
};
const BARK = { oak: ['#4a352e', '#8d6f66'], aspen: ['#a9a6a0', '#e8e2d2'], pine: ['#3d2c28', '#80604c'], sapling: ['#3d2c28', '#6b5040'], bush: ['#3a2c24', '#5c4636'], snag: ['#2a2020', '#6f5146'], elder: ['#2e2422', '#6a5448'] };
const SPECIES = [['oak', 11], ['oak', 29], ['oak', 53], ['aspen', 5], ['aspen', 17], ['pine', 3], ['pine', 8], ['pine', 21], ['snag', 4], ['snag', 9], ['snag', 15], ['sapling', 6], ['bush', 2], ['bush', 12], ['elder', 77]];
const ID = k => SPECIES.map((s, i) => [s, i]).filter(([s]) => s[0] === k).map(([, i]) => i);
const LODD = { oak: [34, 95], aspen: [30, 85], pine: [36, 105], snag: [30, 90], sapling: [18, 50], bush: [20, 55], elder: [90, 200] };
const FARCUT = { sapling: 110, bush: 130 };

const VERT = /* glsl */`
  mat3 rs=mat3(iA.xyz,iB.xyz,iC.xyz); vec3 base=vec3(iA.w,iB.w,iC.w); vec3 lp=position; vec4 T=iT; vHue=T.x; vBurn=T.y; vD=aD; vUv2=uv; vL=position;
  wpos=lp*rs+base; float scl=length(iB.xyz); wnor=normalize(normal*rs);
  vec3 upv=normalize(vec3(iA.y,iB.y,iC.y)); float stand=smoothstep(.6,.95,upv.y);
  vec3 w=windAt(base+vec3(0,uTall*.55*scl,0)); float tl=timeAt(base+vec3(0,2,0)); vec4 ac=accelAt(base+vec3(0,uTall*.5*scl,0));
  float h=aD.x, sp=length(w); vec3 bend=w*(.010+.004*sin(tl*(1.1+T.z)+T.z*40.))*uFlex+vec3(ac.x,0.,ac.z)*.02*uFlex; float bl=length(bend); bend*=min(1.,.5/max(bl,1e-3));
  float lf=step(.5,aD.w), am=min(sp*.012+.012,.34);
  wpos+=stand*bend*h*h*uTall*scl*.55; wpos.y-=stand*dot(bend,bend)*h*h*uTall*.22;
  vec3 fl=vec3(sin(tl*(2.6+T.z)+aD.y*3.+wpos.x*.6),sin(tl*3.3+aD.y*5.),cos(tl*(2.2+T.z)+aD.y*4.+wpos.z*.6));
  wpos+=fl*am*(lf*1.15+aD.y*.02*(1.-lf)*step(.5,aD.y))*(.35+h)*min(1.,uTall*.2)*stand;
  wpos.y+=lf*ac.y*.03*h;`;

export class Vegetation {
  constructor(R, terrain, atlas) {
    this.R = R; this.T = terrain; this.items = []; this.rocks = []; this.burning = new Set(); this.changed = new Set();
    const attrs = 'in vec2 aT; in vec4 aD; in vec4 iA,iB,iC,iT;'.replace('in vec2 aT; ', ''), vary = 'V vec4 vD; V vec2 vUv2; V float vHue; V float vBurn; V vec3 vL;';
    const uni = 'uniform float uTall,uFlex; uniform sampler2D tLeaf; uniform vec3 uPal[4]; uniform vec3 uBk[2]; uniform float uKind;';
    const surfs = {};
    const surfFor = kind => surfs[kind] ||= (() => {
      const u = { tLeaf: { value: atlas }, uPal: { value: PAL[kind].map(h => lin(h)) }, uBk: { value: BARK[kind].map(h => lin(h)) }, uKind: { value: kind === 'aspen' ? 1 : kind === 'snag' || kind === 'elder' ? 2 : kind === 'pine' || kind === 'sapling' ? 3 : 0 }, uTall: { value: kind === 'bush' ? 1.3 : kind === 'sapling' ? 2.2 : 15 }, uFlex: { value: kind === 'elder' ? 0.12 : kind === 'aspen' ? 1.25 : kind === 'snag' ? 0.35 : 1 } };
      const wood = R.surface({
        name: 'bark', attrs, uni, vary, vert: VERT, uniforms: u, frag: /* glsl */`
          vec2 q=vec2(vUv2.x*.16,vUv2.y*.11); vec4 s=texture(tStroke,q.yx*vec2(1.,1.)), s2=texture(tStroke,vUv2.yx*vec2(.05,.4)); float t=s.r*.65+s2.r*.35;
          albedo=mix(uBk[0],uBk[1],smoothstep(.2,.8,t));
          if(uKind>.5&&uKind<1.5){ float m=vnoise(vec2(vUv2.x*3.,vUv2.y*2.6)); float dk=smoothstep(.70,.78,m)*step(.4,vnoise(vec2(vUv2.x*9.,vUv2.y*14.))); dk=max(dk,smoothstep(.16,.02,vD.x)*smoothstep(.35,.6,t)); albedo=mix(albedo,S(38.,30.,30.),dk*.9); }
          vec4 bio=texture(tBiome,wuv(vW.xz)); N=normalize(N+(vec3(s.g,s.b,s2.g)-.5)*.9);
          float moss=smoothstep(.45,.85,vnoise(vW.xz*.8+vL.y*.5)*.6+N.z*-.25+.42*exp(-max(vL.y,0.)*.35))*bio.x*step(uKind,.5); albedo=mix(albedo,mix(S(66.,78.,24.),S(142.,150.,40.),s2.a),moss*.9);
          float sn=max(bio.w,texture(tState,vW.xz/WORLD+.5).w)*smoothstep(.35,.75,N.y+s.r*.3-.1); albedo=mix(albedo,S(232.,240.,250.),sn);
          albedo=mix(albedo,S(20.,17.,18.)*(.5+t),smoothstep(0.,.6,vBurn)*.95); float em=smoothstep(.15,.5,vBurn)*smoothstep(.98,.6,vBurn)*smoothstep(.5,.75,vnoise3(vW*2.5+uTime*.5)); albedo=mix(albedo,S(255.,96.,20.),em); emis=em*7.;`,
      });
      const leaf = R.surface({
        name: 'leaf', attrs, uni, vary, vert: VERT, uniforms: u, side: THREE.DoubleSide,
        alpha: /* glsl */`vec4 tx=texture(tLeaf,vUv2); float gone=smoothstep(.35,.95,vBurn); if(tx.a<.38||h31(floor(vL*3.))<gone) discard;`,
        frag: /* glsl */`
          float hu=clamp(vHue+(vD.z-.5)*.62+(tx.g-.5)*.5,0.,1.)*3.; vec3 c=mix(uPal[0],uPal[1],sat(hu)); c=mix(c,uPal[2],sat(hu-1.)); c=mix(c,uPal[3],sat(hu-2.));
          c*=.42+tx.r*.95; c=mix(c,uBk[0],tx.b*.85); float dc=length(vW-uCam); if(dc<1.4&&ign(gl_FragCoord.xy)>dc/1.4) discard;
          albedo=c*(.72+.4*vD.x); trans=.85*(1.-tx.b); if(vD.w>1.5) trans=.35;
          vec4 bio=texture(tBiome,wuv(vW.xz)); float sn=max(bio.w,texture(tState,vW.xz/WORLD+.5).w)*smoothstep(.05,.7,N.y+(tx.r-.5)*.9); albedo=mix(albedo,S(226.,236.,250.),sn*.92); trans*=1.-sn;
          albedo=mix(albedo,S(48.,34.,26.)*tx.r,smoothstep(0.,.4,vBurn)); float em=smoothstep(.05,.3,vBurn)*smoothstep(.95,.5,vBurn)*smoothstep(.45,.7,vnoise3(vW*2.+uTime)); albedo=mix(albedo,S(255.,120.,30.),em); emis=em*6.;`,
      });
      return { wood, leaf };
    })();
    this.species = SPECIES.map(([kind, seed]) => {
      const g = buildTree(kind, seed), sf = surfFor(kind), cap = kind === 'elder' ? 4 : 1200, sp = { ...g, lods: [], sh: [], n: [0, 0, 0] };
      const inst = (geom, buf) => { const q = new THREE.InstancedBufferGeometry(); q.index = geom.index; for (const k in geom.attributes) q.setAttribute(k, geom.attributes[k]);['iA', 'iB', 'iC', 'iT'].forEach((n, i) => q.setAttribute(n, new THREE.InterleavedBufferAttribute(buf, 4, i * 4))); q.instanceCount = 0; return q; };
      const pair = (l, opts, cap2) => { const buf = new THREE.InstancedInterleavedBuffer(new Float32Array(cap2 * 16), 16).setUsage(THREE.DynamicDrawUsage), gs = [inst(g.wood[l], buf)], ms = [R.add(gs[0], sf.wood, opts)]; if (g.leaves) { gs.push(inst(g.leaves[l], buf)); ms.push(R.add(gs[1], sf.leaf, opts)); } return { buf, gs, ms, cap: cap2 }; };
      sp.lods = [0, 1, 2].map(l => pair(l, { shadow: false }, l === 2 ? cap : 300)); sp.sh = [0, 1, 2].map(c => pair(c === 2 ? 2 : c, { main: false, cascades: [c] }, 500));
      return sp;
    });
    this.rockSurf = R.surface({
      name: 'rock', attrs: 'in vec4 aD; in vec4 iA,iB,iC,iT;', vary: 'V vec3 vL; V vec4 vT; V vec3 vLn;', side: THREE.FrontSide,
      vert: 'mat3 rs=mat3(iA.xyz,iB.xyz,iC.xyz); float sc=length(vec3(iA.x,iB.x,iC.x)); wpos=position*rs+vec3(iA.w,iB.w,iC.w); vec3 is=vec3(dot(vec3(iA.x,iB.x,iC.x),vec3(iA.x,iB.x,iC.x)),dot(vec3(iA.y,iB.y,iC.y),vec3(iA.y,iB.y,iC.y)),dot(vec3(iA.z,iB.z,iC.z),vec3(iA.z,iB.z,iC.z))); wnor=normalize((normal/is)*rs); vL=position*sqrt(is); vLn=normal; vT=iT;',
      frag: ROCK_FRAG,
    });
    this.rockTypes = [0, 1, 2, 3, 4, 5].map(i => { const a = buildRock(100 + i * 7, 3, i > 3 ? 1.15 : 0.72), b = buildRock(100 + i * 7, 1, i > 3 ? 1.15 : 0.72), mk = (g, o, c) => { const buf = new THREE.InstancedInterleavedBuffer(new Float32Array(c * 16), 16).setUsage(THREE.DynamicDrawUsage), q = new THREE.InstancedBufferGeometry(); q.index = g.index; for (const k in g.attributes) q.setAttribute(k, g.attributes[k]);['iA', 'iB', 'iC', 'iT'].forEach((n, j) => q.setAttribute(n, new THREE.InterleavedBufferAttribute(buf, 4, j * 4))); q.instanceCount = 0; return { buf, gs: [q], ms: [R.add(q, this.rockSurf, o)], cap: c }; }; return { hull: a.hull, geom: a.geom, lods: [mk(a.geom, { shadow: false }, 160), mk(b.geom, { shadow: false }, 400)], sh: [0, 1, 2].map(c => mk(c ? b.geom : a.geom, { main: false, cascades: [c] }, 300)) }; });
    this.grid = new Map(); this.place();
  }
  cell(x, z) { return ((x + HALF) / 12 | 0) + ((z + HALF) / 12 | 0) * 80; }
  /** Trees and rocks within r of a point. */
  near(x, z, r, fn) { const c = Math.ceil(r / 12); for (let j = -c; j <= c; j++) for (let i = -c; i <= c; i++) { const l = this.grid.get(this.cell(x + i * 12, z + j * 12)); if (l) for (const t of l) if (Math.hypot(t.x - x, t.z - z) < r) fn(t); } }
  put(o) { const k = this.cell(o.x, o.z); if (!this.grid.has(k)) this.grid.set(k, []); this.grid.get(k).push(o); }
  place() {
    const r = rng(4242), T = this.T, ok = (x, z, pad = 2.6, slope = 0.82) => T.pathDist(x, z) > pad && T.waterLevel(x, z) < T.height(x, z) - 0.25 && T.slope(x, z) > slope && Math.hypot(x - VILLAGE.x, z - VILLAGE.z) > 47 && Math.hypot(x - ELDER.x, z - ELDER.z) > 17 && Math.hypot(x - OVERLOOK.x, z - OVERLOOK.z) > 8 && Math.hypot(x - OBSERVATORY.x, z - OBSERVATORY.z) > 15;
    const tree = (kind, x, z, s, hue, o = {}) => {
      const v = r.pick(ID(kind)), y = T.height(x, z) - 0.06, a = r() * TAU, l = kind === 'bush' ? 0 : 0.05, m = new THREE.Matrix4().compose(V3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(r.range(-l, l), a, r.range(-l, l))), V3(s, s, s));
      const t = { type: 'tree', kind, sp: v, x, y, z, s, m, hue: clamp(hue), burn: 0, seed: r(), alive: true, felled: null, heat: 0, H: this.species[v].H * s, R: this.species[v].R * s, home: null, ...o }; t.home = m.clone(); this.items.push(t); this.put(t); return t;
    };
    const step = 5.4;
    for (let gz = -HALF + 14; gz < HALF - 14; gz += step) for (let gx = -HALF + 14; gx < HALF - 14; gx += step) {
      const x = gx + r.range(-0.46, 0.46) * step, z = gz + r.range(-0.46, 0.46) * step, b = T.biome(x, z), q = r(), clump = noise2(x * 0.021, z * 0.021) * 0.5 + 0.5, open = noise2(x * 0.05 + 40, z * 0.05) * 0.5 + 0.5;
      if (!ok(x, z)) continue; const hue = noise2(x * 0.013 + 3, z * 0.013) * 0.55 + 0.52 + r.range(-0.16, 0.16), west = smooth(-20, -120, x + noise2(z * 0.03, 2) * 30);
      if (b[0] > r()) { const d = 0.16 + 0.34 * smooth(0.3, 0.75, clump); if (q < d) { if (r() < 0.15 + west * 0.62) tree('aspen', x, z, r.range(0.8, 1.15), 0.12 + r() * 0.42); else if (r() < 0.1) tree('pine', x, z, r.range(0.6, 0.95), 0.4 + r() * 0.5); else tree('oak', x, z, r.range(0.72, 1.18), hue); } else if (q < d + 0.09) tree('bush', x, z, r.range(0.6, 1.25), hue * 0.8); }
      else if (b[1] > r()) { if (q < 0.03 + 0.12 * smooth(0.5, 0.8, clump)) tree('pine', x, z, r.range(0.55, 1.1), 0.25 + r() * 0.6); else if (q > 0.93) tree('bush', x, z, r.range(0.5, 1), 0.25 + r() * 0.3); }
      else if (b[2] > r()) { const far = smooth(60, 110, Math.hypot(x - LAKE.x, z - LAKE.z)); if (q < 0.05 + 0.15 * open) tree('snag', x, z, r.range(0.7, 1.25), 0); else if (q < 0.2 + 0.05 * far && clump > 0.52) tree('pine', x, z, r.range(0.6, 1.1), 0.2 + r() * 0.5); else if (q > 0.86) tree('sapling', x, z, r.range(0.6, 1.3), r()); }
      else if (b[3] > 0.4) { if (z > -330 && q < 0.05 + 0.24 * smooth(0.45, 0.75, clump)) tree('pine', x, z, r.range(0.55, 1.05), 0.1 + r() * 0.35); else if (q > 0.95) tree('sapling', x, z, r.range(0.5, 1), 0.2); }
    }
    // framing trees beside the forest trail, close enough to arch over it
    for (const k of ['north', 'south', 'west']) { const P = T.paths[k]; for (let i = 14; i < P.length - 10; i += 9) { const p = P[i], n = P[i + 1], l = Math.hypot(n[0] - p[0], n[1] - p[1]) || 1, sd = r.sign(), o = r.range(3.6, 5.2), x = p[0] - (n[1] - p[1]) / l * o * sd, z = p[1] + (n[0] - p[0]) / l * o * sd; if (T.biome(x, z)[0] > 0.75 && ok(x, z, 2.7)) tree('oak', x, z, r.range(1, 1.25), noise2(x * 0.013 + 3, z * 0.013) * 0.5 + 0.55); } }
    const e = tree('elder', ELDER.x, ELDER.z, 1.15, 0); e.elder = true;
    // boulders
    const rock = (x, z, s, sink = 0.28) => { const ty = r.int(0, 5), q = new THREE.Quaternion().setFromEuler(new THREE.Euler(r.range(-0.25, 0.25), r() * TAU, r.range(-0.25, 0.25))), S = V3(s * r.range(0.85, 1.25), s * r.range(0.75, 1.05), s * r.range(0.85, 1.25)), y = T.height(x, z) + S.y * (0.5 - sink) * 0.7, k = { type: 'rock', ty, x, y, z, s, m: new THREE.Matrix4().compose(V3(x, y, z), q, S), q, S, alive: true, seed: r(), R: s * 0.85, H: S.y }; this.rocks.push(k); this.put(k); return k; };
    for (let i = 0; i < 2600 && this.rocks.length < 640; i++) {
      const x = r.range(-HALF + 20, HALF - 20), z = r.range(-HALF + 20, HALF - 20), b = T.biomeId(x, z), pd = T.pathDist(x, z), n = T.slope(x, z); if (pd < 2.2 || Math.hypot(x - VILLAGE.x, z - VILLAGE.z) < 46 || Math.hypot(x - ELDER.x, z - ELDER.z) < 7 || Math.hypot(x - OBSERVATORY.x, z - OBSERVATORY.z) < 14) continue;
      const wet = T.depth(x, z), rv = T.riv[T.idx(x, z)], cl = noise2(x * 0.03 + 8, z * 0.03);
      if (wet > 1.6) continue; if (b === 0 && cl < 0.1 && rv > 14) continue; const big = r() * r();
      rock(x, z, wet > -0.4 || rv < 13 ? r.range(0.35, 1.1) : b === 1 ? lerp(0.7, 6.5, big) : b === 3 ? lerp(0.6, 4.5, big) : lerp(0.5, 2.6, big));
    }
    for (const [x, z, s] of [[OVERLOOK.x + 9, OVERLOOK.z - 6, 4.4], [OVERLOOK.x - 10, OVERLOOK.z - 9, 5.4], [ELDER.x + 13, ELDER.z + 9, 2.1], [ELDER.x - 11, ELDER.z + 6, 1.6], [LAKE.x + 22, LAKE.z - 18, 3.4], [LAKE.x + 28, LAKE.z - 14, 2.1], [-27, 62, 2.1], [15, 66, 1.6], [48, 214, 2], [8, 262, 2.4], [-60, 288, 1.7]]) rock(x, z, s);
  }
  /** Sort everything visible into level-of-detail buffers. */
  update(cam, frustum) {
    const sph = this._s ||= new THREE.Sphere(); this.list(this.species, sp => sp.lods, (push) => {
      for (const t of this.items) { if (!t.alive) continue; const e = t.m.elements, h = t.H, x = e[12], z = e[14], d = Math.hypot(x - cam.x, z - cam.z); if (d > (FARCUT[t.kind] || 900)) continue; sph.center.set(x + e[4] * h * 0.5 / t.s, e[13] + e[5] * h * 0.5 / t.s, z + e[6] * h * 0.5 / t.s); sph.radius = Math.max(h * 0.62, this.species[t.sp].spread * t.s) + 1.5; if (!frustum.intersectsSphere(sph)) continue; const L = LODD[t.kind], l = d < L[0] ? 0 : d < L[1] ? 1 : 2; push(t.sp, l, t); }
    });
    this.list(this.rockTypes, sp => sp.lods, push => { for (const t of this.rocks) { if (!t.alive) continue; const d = Math.hypot(t.x - cam.x, t.z - cam.z); if (d > 60 + t.s * 260) continue; sph.center.set(t.x, t.y, t.z); sph.radius = t.s * 1.5; if (!frustum.intersectsSphere(sph)) continue; push(t.ty, d < 14 + t.s * 16 ? 0 : 1, t); } });
  }
  updateShadow(c, centre, r) {
    const f = { [c]: true }; this.list(this.species, sp => sp.sh, push => { for (const t of this.items) if (t.alive && Math.hypot(t.m.elements[12] - centre.x, t.m.elements[14] - centre.z) < r * 1.35 + 12) push(t.sp, c, t); }, f);
    this.list(this.rockTypes, sp => sp.sh, push => { for (const t of this.rocks) if (t.alive && Math.hypot(t.x - centre.x, t.z - centre.z) < r * 1.35 + t.s * 2) push(t.ty, c, t); }, f);
  }
  list(sets, pick, fill, only) {
    for (const s of sets) pick(s).forEach((p, i) => { if (!only || only[i]) p.n = 0; });
    fill((k, l, t) => { const p = pick(sets[k])[l]; if (p.n >= p.cap) return; const e = t.m.elements, a = p.buf.array, o = p.n++ * 16; a[o] = e[0]; a[o + 1] = e[4]; a[o + 2] = e[8]; a[o + 3] = e[12]; a[o + 4] = e[1]; a[o + 5] = e[5]; a[o + 6] = e[9]; a[o + 7] = e[13]; a[o + 8] = e[2]; a[o + 9] = e[6]; a[o + 10] = e[10]; a[o + 11] = e[14]; a[o + 12] = t.hue ?? 0; a[o + 13] = t.burn ?? 0; a[o + 14] = t.seed; a[o + 15] = 0; });
    for (const s of sets) pick(s).forEach((p, i) => { if (only && !only[i]) return; for (const g of p.gs) g.instanceCount = p.n; for (const m of p.ms) m.visible(p.n > 0); if (p.n) { p.buf.clearUpdateRanges(); p.buf.addUpdateRange(0, p.n * 16); p.buf.needsUpdate = true; } });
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
  vec3 an=abs(vLn); an=pow(an,vec3(4.)); an/=an.x+an.y+an.z; vec3 q=vL*.24+vT.z*7.;
  vec4 s=texture(tStroke,q.zy)*an.x+texture(tStroke,q.xz)*an.y+texture(tStroke,q.xy)*an.z; float t=s.r;
  vec4 bio=texture(tBiome,wuv(vW.xz)); vec4 st=texture(tState,vW.xz/WORLD+.5);
  albedo=mix(S(82.,78.,90.),S(168.,158.,158.),t)*bio.x+mix(S(186.,98.,58.),S(246.,176.,112.),t)*bio.y+mix(S(112.,82.,82.),S(206.,140.,116.),t)*bio.z+mix(S(78.,92.,120.),S(156.,172.,198.),t)*bio.w;
  N=normalize(N+(s.gba-.5)*.62);
  float up=N.y+(s.a-.5)*.7; float moss=smoothstep(.45,.8,up)*bio.x; albedo=mix(albedo,mix(S(70.,84.,26.),S(176.,172.,54.),s.a),moss);
  float sn=max(bio.w,st.w)*smoothstep(.35,.6,up); albedo=mix(albedo,S(232.,240.,252.),sn);
  float wl=landAt(vW.xz).g; float wet=max(st.z*.8,smoothstep(.25,.0,vW.y-wl)*step(-50.,wl)); albedo*=1.-.45*wet; gloss=wet*.6;
  albedo*=.78+.22*smoothstep(-1.,.4,vN.y);`;
