// How trees stand up to things. Every kind has wood of its own strength and a hold on the ground of its own.
// A load, whatever makes it, is told as the wind it equals, in metres a second. Below what the wood can take a tree
// groans, leans and loses leaves and boughs; near its limit it tires; past it the trunk snaps and the stump stays in
// the ground. Only a load far beyond that has the roots out, and what they come out with depends on the kind.
import * as THREE from 'three';
import { V3, clamp, lerp, rand, rng, linArr as lin, TAU } from '../core/util.js';
import { RAPIER, PropBatch, TRUNK } from '../physics/world.js';
import { PT } from '../render/particles.js';
import { Shape } from './props.js';

/** snap: the wind that breaks an average one. root: how many times that it takes to pull it out. at: how high it breaks, from a hard blow to a slow one.
 *  hang: how readily the broken top hangs on by its fibres. splint: length of the splinters, in trunk widths. roots: what comes out of the ground, [radius, and how much of it grows with the trunk]. */
export const WOODS = {
  oak: { snap: 158, root: 1.7, at: [0.14, 0.34], hang: 0.7, splint: 1.5, roots: 'bowl', reach: [0.75, 1.9], tug: 3.4 },
  aspen: { snap: 96, root: 2.7, at: [0.30, 0.62], hang: 0.9, splint: 2.6, roots: 'mat', reach: [0.7, 2.2], tug: 1.7 },
  pine: { snap: 108, root: 1.36, at: [0.26, 0.56], hang: 0.4, splint: 2.2, roots: 'plate', reach: [1.0, 3.2], tug: 2.1 },
  snag: { snap: 72, root: 3, at: [0.10, 0.6], hang: 0, splint: 2.8, roots: 'mat', reach: [0.5, 1.4], tug: 1.2 },
  titan: { snap: 285, root: 1.55, at: [0.42, 0.68], hang: 0.15, splint: 1.1, roots: 'plate', reach: [1.4, 2.3], tug: 6.5 },
  cypress: { snap: 160, root: 2.5, at: [0.24, 0.5], hang: 0.45, splint: 1.6, roots: 'plate', reach: [1.0, 2.0], tug: 3.2 },
  jungle: { snap: 142, root: 1.26, at: [0.28, 0.5], hang: 0.6, splint: 1.4, roots: 'plate', reach: [1.1, 2.4], tug: 3.0 },
  treefern: { snap: 88, root: 1.3, at: [0.45, 0.75], hang: 0.8, splint: 1.0, roots: 'mat', reach: [0.45, 1.4], tug: 1.1 },
  acacia: { snap: 134, root: 1.9, at: [0.16, 0.36], hang: 0.55, splint: 1.9, roots: 'tap', reach: [0.75, 1.7], tug: 2.8 },
  wind: { snap: 176, root: 2.1, at: [0.12, 0.3], hang: 0.7, splint: 1.7, roots: 'bowl', reach: [0.8, 1.9], tug: 3.4 },
};
const UP = V3(0, 1, 0), _a = V3(), _b = V3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _n = new THREE.Matrix4(), _h = new THREE.Matrix4(), flat = (d, x = 1) => { const v = V3(d.x, 0, d.z); return v.lengthSq() > 1e-6 ? v.normalize() : V3(x, 0, 0); };
export const wood = t => WOODS[t.kind] || WOODS.oak;
/** How far the roots that come up with a tree reach. */
export const span = t => { const w = wood(t); return w.reach[0] + w.reach[1] * t.R; };

/** What was under the ground, one across: a cake of earth with its turf still on top, thick roots run out of it and torn off, thin ones hanging down. */
function dug(style) {
  const r = rng({ plate: 11, bowl: 23, mat: 37, tap: 53 }[style]), s = new Shape(5), P = { plate: { deep: 0.26, n: 15, out: 1.22, fall: 0.22, thick: 0.062, hair: 60 }, bowl: { deep: 0.52, n: 15, out: 1.08, fall: 0.62, thick: 0.084, hair: 54 }, mat: { deep: 0.32, n: 12, out: 1.14, fall: 0.34, thick: 0.05, hair: 70 }, tap: { deep: 0.4, n: 9, out: 1.02, fall: 0.5, thick: 0.07, hair: 36 } }[style], N = 26, M = 7;
  const earth = '#8d7562', bark = '#8f7258', edge = Array.from({ length: N }, () => 0.72 + 0.28 * r()), hump = (a, u) => 0.5 + 0.25 * Math.sin(a * 3 + 1.3 + u * 4) + 0.17 * Math.sin(a * 5 - u * 7 + 0.6) + 0.12 * Math.sin(a * 9 + u * 11), at = (k, j) => { j = (j + N) % N; const a = j / N * TAU, u = k / M, e = (edge[j] + edge[(j + 1) % N] + edge[(j + N - 1) % N]) / 3 * Math.pow(u, 0.62); return V3(Math.cos(a) * e, -P.deep * (1 - Math.pow(u, 2.1)) * (0.62 + 0.62 * hump(a, u) * Math.min(1, u * 3)) - 0.05 * u, Math.sin(a) * e); }, round = (k, j) => { const p = at(k, j), da = V3().subVectors(at(k, j + 1), at(k, j - 1)), dr = V3().subVectors(at(Math.min(M, k + 1), j), k > 0 ? at(k - 1, j) : at(1, j + (N >> 1))); return k ? V3().crossVectors(dr, da).normalize() : V3(0, -1, 0); };
  for (let k = 0; k < M; k++) for (let j = 0; j < N; j++) { const a = at(k, j), b = at(k, j + 1), c = at(k + 1, j + 1), d = at(k + 1, j), na = round(k, j), nb = round(k, j + 1), nc = round(k + 1, j + 1), nd = round(k + 1, j), uv = v => [v.x * 1.3 + v.y, v.z * 1.3 - v.y]; if (k) s.tri(a, c, b, lin(earth), 0, na, nc, nb, [uv(a), uv(c), uv(b)]); s.tri(a, d, c, lin(earth), 0, na, nd, nc, [uv(a), uv(d), uv(c)]); }
  for (let j = 0; j < N; j++) { const a = at(M, j), b = at(M, j + 1), o = V3(0, 0.035, 0), m = q => q.clone().multiplyScalar(0.62).setY(0.012), uv = v => [v.x, v.z]; const x = m(a), y = m(b); s.tri(o, y, x, lin('#7d7a52'), 2, UP, UP, UP, [uv(o), uv(y), uv(x)]); s.tri(x, y, b, lin('#7d7a52'), 2, UP, UP, UP, [uv(x), uv(y), uv(b)]); s.tri(x, b, a, lin('#7d7a52'), 2, UP, UP, UP, [uv(x), uv(b), uv(a)]); }
  const tube = (pts, r0, r1, sides) => { let l = 0; const ring = pts.map((p, i) => { const t = V3().subVectors(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(0, i - 1)]).normalize(), u = V3().crossVectors(t, Math.abs(t.y) > 0.9 ? V3(1, 0, 0) : UP).normalize(), w = V3().crossVectors(t, u); if (i) l += p.distanceTo(pts[i - 1]); const R = lerp(r0, r1, Math.pow(i / (pts.length - 1), 0.8)); return Array.from({ length: sides + 1 }, (_, k) => { const a = k / sides * TAU, n = u.clone().multiplyScalar(Math.cos(a)).addScaledVector(w, Math.sin(a)); return { p: p.clone().addScaledVector(n, R), n, u: [k / sides * 0.5, l] }; }); });
    for (let i = 0; i + 1 < ring.length; i++) for (let k = 0; k < sides; k++) { const a = ring[i][k], b = ring[i][k + 1], c = ring[i + 1][k + 1], d = ring[i + 1][k]; for (const [x, y, z] of [[a, b, c], [a, c, d]]) s.tri(x.p, y.p, z.p, lin(bark), 1, x.n, y.n, z.n, [x.u, y.u, z.u]); }
    if (r1 > 0.008) { const e = ring[ring.length - 1], c = pts[pts.length - 1].clone(), t = c.clone().sub(pts[pts.length - 2]).normalize(); c.addScaledVector(t, r1 * 1.6); for (let k = 0; k < sides; k++) s.tri(e[k].p, e[k + 1].p, c, lin('#c79a66'), 1, t, t, t, [e[k].u, e[k + 1].u, [0, 0]]); } }; // torn off, and pale where it tore
  for (let i = 0; i < P.n; i++) { const a = (i + r() * 0.7) / P.n * TAU, L = P.out * (0.7 + 0.6 * r()), th = P.thick * (0.6 + 0.8 * r()), dn = P.fall * (0.5 + r()), bend = (r() - 0.5) * 1.3, pts = []; for (let k = 0; k <= 5; k++) { const u = k / 5, b = a + bend * u * u, q = 0.05 + L * u; const kink = 0.09 * u * Math.sin(k * 2.3 + i); pts.push(V3(Math.cos(b) * q - Math.sin(b) * kink, (k ? -P.deep * (1 - Math.pow(Math.min(1, q), 2.1)) * 0.86 - 0.06 : 0) - (i % 3 ? 0.10 : -0.04) * u - dn * 0.35 * u * u + 0.05 * (r() - 0.5), Math.sin(b) * q + Math.cos(b) * kink)); } tube(pts, th * 1.5, th * 0.34, 6); if (r() < 0.75) { const f = pts[2 + (r() * 2 | 0)], b = a + (r() < 0.5 ? 1 : -1) * (0.5 + r() * 0.5), l = 0.2 + r() * 0.3; tube([f, f.clone().add(V3(Math.cos(b) * l * 0.5, -0.05 - r() * 0.08, Math.sin(b) * l * 0.5)), f.clone().add(V3(Math.cos(b) * l, -0.08 - r() * 0.22, Math.sin(b) * l))], th * 0.6, th * 0.16, 5); } }
  if (style === 'tap') { const pts = []; for (let k = 0; k <= 7; k++) pts.push(V3(Math.sin(k * 1.1) * 0.05 * k * 0.4, -k * 0.27, Math.cos(k * 0.8) * 0.04 * k * 0.4)); tube(pts, 0.25, 0.03, 7); }
  for (let i = 0; i < P.hair; i++) { const a = r() * TAU, q = Math.sqrt(r()) * 0.86, y = -P.deep * (1 - Math.pow(q, 3)) * 0.8 - 0.03, l = 0.14 + r() * 0.34, p = V3(Math.cos(a) * q, y, Math.sin(a) * q), o = V3(Math.cos(a) * (0.2 + r() * 0.5), -0.7 - r() * 0.5, Math.sin(a) * (0.2 + r() * 0.5)).multiplyScalar(l); tube([p, p.clone().addScaledVector(o, 0.55).add(V3((r() - 0.5) * 0.06, 0, (r() - 0.5) * 0.06)), p.clone().add(o)], 0.010 + r() * 0.014, 0.003, 3); }
  return s.geom();
}

export class Woods {
  constructor(D) {
    this.D = D; this.s = D.sim; this.hinges = []; this.left = 9; this.t = {}; this.mats = new Map();
    this.surf = this.s.R.surface({ name: 'root', attrs: 'in vec3 aCol; in float aMt; in vec2 aUv; in vec4 iA,iB,iC,iT;', vary: 'V vec3 vL; V vec3 vLn; V vec3 vCol; V float vMt; V vec2 vUv; V vec4 vT;', was: 'drift',
      vert: 'mat3 rs=mat3(iA.xyz,iB.xyz,iC.xyz); wpos=position*rs+vec3(iA.w,iB.w,iC.w); wnor=normalize(normal*rs+1e-6); float k=length(iB.xyz); vL=position*k; vLn=normal; vCol=aCol; vMt=aMt; vUv=aUv*k; vT=iT;',
      frag: /* glsl */`
        int mt=int(vMt+.5); vec3 col=vCol; Mt m; float dk=1.;
        if(mt==1){ vec2 q=vUv, dx=dFdx(q), dy=dFdy(q); m=matG(L_OAK,q,dx,dy); N=bump(N,vW,dx,dy,m.n*1.3); float mud=smoothstep(.4,.7,vnoise3(vL*4.+vT.x*9.)); m.c=mix(m.c,vec3(.6),mud*.5); col=mix(col,vCol*.62,mud*.6); m.r=mix(m.r,1.,mud); }
        else { m=side3(L_SOIL,vL+vT.x*7.,normalize(vLn),.55,1.5,N); if(mt==2){ vec2 q=vL.xz*.5+vT.x, dx=dFdx(q), dy=dFdy(q); m=over(m,matG(L_TURF,q,dx,dy),.62); } else { dk=.55+.6*vnoise3(vL*2.6+vT.x*5.); m.c=mix(vec3(dot(m.c,vec3(.33))),m.c,.62); } }
        albedo=col*m.c*1.25*dk; gloss=(1.-m.r)*.6; ao=m.ao*m.ao*.7+.3; vec4 st=stateAt(vW.xz); albedo*=1.-.35*st.z; gloss=max(gloss,st.z*.3); albedo=mix(albedo,S(20.,17.,18.),smoothstep(0.,.7,vT.y)*.9);` });
    this.roots = {}; for (const k of ['plate', 'bowl', 'mat', 'tap']) this.roots[k] = new PropBatch(this.s.R, dug(k), this.surf, 70);
  }

  // --- strength
  /** What this one tree can take: wood by its kind, its size and its luck, roots by the ground they are in. */
  grip(t) {
    if (!t.str) { const w = wood(t), T = this.s.terrain, r = (t.seed * 7.31) % 1, b = T.biomeId(t.x, t.z), k = w.snap * (0.7 + 0.3 * clamp(t.s, 0.4, 1.6)) * (0.87 + 0.28 * r), firm = b === 3 ? 1.22 : b === 2 ? 0.94 : b === 1 ? 1.05 : 1; t.str = [k, k * w.root * firm * (0.93 + 0.18 * ((t.seed * 13.7) % 1))]; }
    const e = (1 - 0.6 * clamp(t.burn || 0)) * (t.zap ? 0.8 : 1); return { snap: t.str[0] * e, root: t.str[1] * (0.6 + 0.4 * e) };
  }
  /** Lean on a tree for h seconds with the force of a wind of `load` metres a second along dir. Returns what broke off or came out, or null while it holds.
   *  o.up: speed at which whatever does it lifts. o.push: speed it gives along dir. o.deep: how much of the roots' hold is left to it; a pull straight up does not bend the trunk, so the roots go first. */
  strain(t, load, dir, h, o = {}) {
    if (!t.alive || t.felled || t.elder || t.soft || t.type === 'rock') return null; const g = this.grip(t), u = load / g.snap; if (u < 0.34) return null; const now = this.s.clock.t; if (t.at > now) t.wear = 0; else if (now - (t.at ?? now) > 1.5) t.wear *= 0.8; t.at = now;
    if (h < 0.5 || u < 1) this.groan(t, u, dir, Math.min(h, 0.2)); if (u > 0.85) t.wear = (t.wear || 0) + h * (u - 0.85) * 3.2; if (t.wear > 0.12 && u < 3) this.lean(t, dir, Math.min(1, t.wear) * (load > g.root * 0.8 ? 0.13 : 0.05));
    if (!(t.wear >= 1) || u < 1 || this.left <= 0) return null; this.left--; t.wear = 0; return load >= g.root * (o.deep || 1) ? this.uproot(t, dir, o) : this.snap(t, dir, u, o);
  }
  /** Not broken yet, but you can hear it: creaking, leaves, and now and then a bough. */
  groan(t, u, dir, h) {
    const S = this.s, near = Math.hypot(t.x - S.focus.x, t.z - S.focus.z); if (near > 170 || S.clock.rate <= 0) return; const bare = t.kind === 'snag', at = k => _a.set(t.x + (rand() - 0.5) * t.H * 0.26, t.y + t.H * k, t.z + (rand() - 0.5) * t.H * 0.26);
    if (u > 0.55 && near < 90 && rand() < h * 3 * u && (this.t.creak || 0) < S.time) { this.t.creak = S.time + 0.16 + rand() * 0.2; S.audio?.at('creak', V3(t.x, t.y + 2, t.z), clamp(u * 0.7, 0.2, 1), clamp(t.R * 1.6, 0.15, 1)); }
    if (!bare && rand() < h * 9 * u) { const v = _b.copy(dir).setY(0).normalize().multiplyScalar(4 + 9 * u); v.y = 0.5 + rand() * 2; for (let i = 0; i < 1 + u * 2; i++) S.fx.emit(PT.LEAF, at(0.45 + rand() * 0.45), v, 6, t.kind === 'pine' ? 0.09 : 0.15, t.hue); }
    if (u > 0.72 && (t.lost || 0) < (S.mobile ? 2 : 4) && rand() < h * 0.9 * u) { t.lost = (t.lost || 0) + 1; const p = at(0.4 + rand() * 0.35).clone(), b = S.props.spawn('bough', p, { ry: rand() * TAU, rz: (rand() - 0.5) * 2, v: flat(dir).multiplyScalar(3 + 5 * u).add(V3(0, 1, 0)) }); if (b) { b.spin(4); S.phys.log(() => { t.lost--; S.phys.remove(b); }); } S.audio?.at('twig', p, 0.7); }
  }
  /** Tip a standing tree over its foot. */
  lean(t, dir, a) {
    const D = this.s, d = flat(dir); if (!t.leant) { const was = t.stood = t.m.clone(); t.leant = 1; t.touched = true; D.phys.log(() => { t.m.copy(was); t.leant = 0; t.wear = 0; if (!t.felled) D.veg.fit(t); }); } _q.setFromAxisAngle(_a.crossVectors(UP, d).normalize(), a); _m.makeRotationFromQuaternion(_q); _n.makeTranslation(t.x, t.y, t.z); t.m.copy(_n).multiply(_m).multiply(_n.makeTranslation(-t.x, -t.y, -t.z)).multiply(t.stood); D.veg.fit(t);
  }

  // --- giving way
  /** The trunk goes, somewhere up its length; the stump stays where it is. */
  snap(t, dir, u = 1.2, o = {}) {
    const S = this.s, T = this.D.timber, w = wood(t), k = clamp((u - 1) / 1.3) * 0.7 + rand() * 0.3, y = o.y ?? t.H * lerp(w.at[1], w.at[0], k), d = flat(dir, rand() < 0.5 ? 1 : -1), A = T.axis(S.veg.species[t.sp]), e = clamp(y / t.s / A.top, 0, 0.999) * 7, i = e | 0, a = A.rings[i], b = A.rings[Math.min(7, i + 1)], f = e - i, R = lerp(a.r, b.r, f) * t.s, at = V3(lerp(a.x, b.x, f), y / t.s, lerp(a.z, b.z, f)).applyMatrix4(t.m), n = V3(-d.x * (0.12 + rand() * 0.22), 1, -d.z * (0.12 + rand() * 0.22)).normalize();
    const push = o.push ?? 1.2 + 2.6 * (u - 0.6), up = o.up || 0, light = T.nb > T.cap * 0.75, was = V3(t.x, t.y, t.z), made = T.split(t, n, at, 0, true, { jag: clamp(R * w.splint, 0.12, 1.5), light }); if (!made) return this.uproot(t, dir, o);
    const top = made[0], near = at.distanceTo(S.focus), twice = t.kind === 'snag' && u > 1.25 && !light; S.audio?.at('snap', at, clamp(0.5 + R), clamp(R * 1.7, 0.1, 1)); if (near < 60) { S.magic.shake = Math.max(S.magic.shake, clamp(R * 1.1, 0.1, 0.6) * (1 - near / 60)); if (near < 26) S.ui?.buzz?.(R > 0.35 ? [18, 24, 36] : 18); }
    const chips = Math.min(26, 8 + R * 26) | 0; for (let j = 0; j < chips; j++) S.fx.emit(PT.CHIP, at.clone().add(V3((rand() - 0.5) * R, (rand() - 0.5) * R * 2, (rand() - 0.5) * R)), V3(d.x * (2 + rand() * push * 1.6) + (rand() - 0.5) * 4, 1 + rand() * 4, d.z * (2 + rand() * push * 1.6) + (rand() - 0.5) * 4), 1.7, 0.05 + rand() * 0.11, 0.35); this.shed(t, at, 0.7);
    if (top.loose) { const l = top.loose; l.v.copy(d).multiplyScalar(push).add(V3(0, up || 0.6, 0)); l.w.crossVectors(UP, d).multiplyScalar(0.5 + push * 0.12); } else if (top.body) { const lift = up > 2 || push > 9; if (!lift && !twice && rand() < w.hang) this.hinge(top.body, made[1]?.body, at, d, 0.35 + push * 0.05, 1.2 + rand() * 0.75); else this.topple(top.body, d, push, up); if (o.spin) top.body.spin(o.spin); }
    // dead wood does not break once
    if (twice) { const c = top.body?.p.clone().add(V3(0, top.L * 0.1, 0)); if (c) { const m = T.split(top, n.clone().add(V3(rand() - 0.5, 0, rand() - 0.5).multiplyScalar(0.4)).normalize(), c, 0, true, { jag: clamp(R * w.splint, 0.12, 1) }); if (m) for (const x of m) x.body && this.topple(x.body, d, push * (0.7 + rand() * 0.6), up); } }
    void was; return top;
  }
  /** A stump that had held is torn out after all. */
  stump(x) { const S = this.s, t = x.t, r = span(t); x.roots = r; S.phys.log(() => { x.roots = 0; }); S.earth.bite(t.x, t.z, r * 0.9, clamp(r * 0.3, 0.25, 1.2)); S.earth.scar(t.x, t.z, r * 1.4); S.audio?.at('uproot', x.p, 0.8, clamp(r / 4)); this.soil(V3(t.x, t.y, t.z), r, 4, 14); }
  topple(b, d, push, up = 0) { const w = 0.25 + push * 0.10 * 4 / Math.max(4, b.L || 4); b.setVel(V3(d.x * push * 0.8, up, d.z * push * 0.8)); b.rb.setAngvel({ x: d.z * w, y: (rand() - 0.5) * 0.4, z: -d.x * w }, true); }
  /** Out it comes, with whatever its roots hold on to. Pushed over, it turns about the far edge of its roots; pulled, it rises. */
  uproot(t, dir, o = {}) {
    if (!t.alive || t.felled || t.elder) return null; const S = this.s, D = this.D, T = D.timber, d = flat(dir), r = span(t), up = o.up || 0, push = o.push ?? 1.6, near = Math.hypot(t.x - S.focus.x, t.z - S.focus.z), light = !o.must && T.nb > T.cap * 0.75;
    t.roots = r; S.phys.log(() => { t.roots = 0; }); const b = light ? T.flee(t, dir, push) : D.whole(t, d, push * 0.5);
    if (near < 150) { const deep = clamp(r * 0.34, 0.25, 1.3); if (S.terrain.depth(t.x, t.z) < 0.6) S.earth.bite(t.x, t.z, r * 0.95, deep); S.earth.scar(t.x, t.z, r * 1.4); S.audio?.at('uproot', V3(t.x, t.y, t.z), clamp(0.45 + r * 0.2), clamp(r / 4)); this.soil(V3(t.x, t.y, t.z), r, up > 2 ? up : 3, up > 2 ? 26 : 16); if (near < 60) S.magic.shake = Math.max(S.magic.shake, clamp(r * 0.16, 0.1, 0.6) * (1 - near / 60)); }
    this.shed(t, V3(t.x, t.y + t.H * 0.6, t.z), 1);
    if (light) { const l = t.loose; if (l) { l.v.y += up; if (o.spin) l.w.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(o.spin); } return t; }
    if (up > 1.5 || o.must) { b.setVel(V3(d.x * push, up, d.z * push)); if (o.spin) b.spin(o.spin * 0.5); this.ball(b, 0.7); } else { b.rb.setAngularDamping(1.6); this.hinge(b, null, V3(t.x + d.x * r * 0.62, t.y - 0.2, t.z + d.z * r * 0.62), d, 0.22 + push * 0.04, 1.28, () => { if (!b.gone) { b.rb.setAngularDamping(0.55); this.ball(b); } }); }
    return b;
  }
  /** The weight of earth and roots, once it is clear of the hole it came from. */
  ball(b, wait = 0) {
    const S = this.s, t = b.tree; if (!t) return; let left = wait; S.tasks.push(h => { if ((left -= h) > 0) return true; if (b.gone || !b.enabled || !t.roots || b.balled) return false; const r = t.roots, foot = _a.set(0, -b.L / 2, 0).applyQuaternion(b.q).add(b.p), lie = Math.abs(_b.set(0, 1, 0).applyQuaternion(b.q).y); if (wait && foot.y - S.terrain.height(foot.x, foot.z) < r * (1 - lie) * 0.9 + 0.2 && left > -4) return true; b.balled = true; const c = S.phys.world.createCollider(RAPIER.ColliderDesc.cylinder(r * 0.14, r * 0.72).setTranslation(0, -b.L / 2 - r * 0.1, 0).setDensity(620).setFriction(1).setCollisionGroups(TRUNK), b.rb); b.cols.push(c); S.phys.byCol.set(c.handle, b); return false; });
  }
  /** Earth and clods thrown up at p. */
  soil(p, r, v, n) { const S = this.s, m = S.mobile ? 0.6 : 1; for (let i = 0; i < n * m; i++) { const a = rand() * TAU, q = r * (0.3 + rand() * 0.6), c = Math.cos(a), s = Math.sin(a); S.fx.emit(PT.CHIP, V3(p.x + c * q, p.y + 0.2, p.z + s * q), V3(c * v * 0.5 * rand(), v * (0.4 + rand() * 0.9), s * v * 0.5 * rand()), 1.9, 0.07 + rand() * 0.17, 0.92); if (i % 3 === 0) S.fx.emit(PT.DUST, V3(p.x + c * q, p.y + 0.2, p.z + s * q), V3(c * 1.4, 0.6 + rand() * 1.3, s * 1.4), 2.2, 0.5 + r * 0.22, 0.1); } }
  shed(t, p, k) { if (t.kind !== 'snag') this.s.fx.burst(PT.LEAF, p, 22 * k * (this.s.mobile ? 0.7 : 1) | 0, { r: t.H * 0.2, speed: 2.6, up: 0.6, life: 6, size: t.kind === 'pine' ? 0.1 : 0.15, hue: t.hue }); }

  // --- hanging on
  /** Hold b to `to` (or to the ground) by a hinge at `at`, so that it swings over along d and tears free once it has gone `far` radians. */
  hinge(b, to, at, d, w, far, done, last = 14) {
    const W = this.s.phys.world; let own = null, rb = to && !to.gone && to.rb; if (!rb) rb = own = W.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(at.x, at.y, at.z).setRotation(b.q)); const p2 = V3().subVectors(at, b.p).applyQuaternion(_q.copy(b.q).invert()), p1 = own ? V3() : V3().subVectors(at, to.p).applyQuaternion(_q.copy(to.q).invert()), ax = V3().crossVectors(UP, d).normalize(), la = ax.clone().applyQuaternion(_q.copy(b.q).invert()).normalize();
    const j = W.createImpulseJoint(RAPIER.JointData.revolute(p1, p2, la), rb, b.rb, false); j.setContactsEnabled(false); const v = V3().crossVectors(ax, V3().subVectors(b.p, at)).multiplyScalar(w); b.setVel(v); b.rb.setAngvel({ x: ax.x * w, y: ax.y * w, z: ax.z * w }, true); const H = { j, own, b, to, q: b.q.clone(), far, t: 0, last, done, creak: 0 }; this.hinges.push(H); b.unhinge = () => { const i = this.hinges.indexOf(H); if (i >= 0) { this.hinges.splice(i, 1); this.free(H, false); } };
  }
  free(H, wake = true) { const W = this.s.phys.world; H.b.unhinge = null; if (!H.b.gone && !(H.to && H.to.gone) && H.j.isValid()) W.removeImpulseJoint(H.j, wake); if (H.own) W.removeRigidBody(H.own); H.done?.(); }

  // --- blows
  /** Something heavy ran into a standing tree. j is the blow in newton seconds. */
  hit(t, b, j) {
    if (t.type !== 'tree' || !t.alive || t.felled || t.elder || t.soft || (t.hitT || 0) > this.s.clock.t) return; const S = this.s, g = this.grip(t), u = j / (420 * g.snap * t.R * t.R + 60); if (u < 0.12) return; t.hitT = S.clock.t + 0.1; const d = flat(V3(t.x - b.p.x, 0, t.z - b.p.z).multiplyScalar(0.6).add(V3(b.v.x, 0, b.v.z).multiplyScalar(0.3))), at = V3(t.x, clamp(b.p.y, t.y + 0.3, t.y + t.H * 0.7), t.z);
    this.shed(t, V3(t.x, t.y + t.H * 0.65, t.z), clamp(u, 0.15, 1)); S.audio?.at('knock', at, clamp(u)); if (u > 0.4) { S.audio?.at('creak', at, clamp(u * 0.6, 0.2, 1), clamp(t.R * 1.6, 0.15, 1)); t.wear = (t.wear || 0) + u * 0.4; t.at = S.clock.t; this.lean(t, d, Math.min(1, t.wear) * 0.05); } if ((u > 1 || t.wear > 1.2) && this.left > 0) { this.left--; t.wear = 0; S.tasks.push(() => { if (t.alive && !t.felled) this.snap(t, d, 1.1 + Math.min(u * 0.2, 1), { y: clamp(at.y - t.y, t.H * 0.06, t.H * 0.6), push: Math.min(7, 1 + b.v.length() * 0.35) }); return false; }); } // not in the middle of a step of the solver
  }
  shallow(t) { return wood(t).root < 1.4; }
  /** Pulled straight at: what holds on to the ground harder than its trunk can bear breaks off at the foot, the rest comes out roots and all. */
  wrench(t, d) { const w = wood(t); if (w.root > 2.2) { const x = this.snap(t, d, 1.6, { y: clamp(t.H * 0.07, 0.35, 1.6), push: 1, up: 2.5 }); return x && (x.body || this.D.timber.firm(x.loose)); } const b = this.uproot(t, d, { push: 1, up: 2.5, must: true }); return b && b.rb ? b : null; }
  /** Struck by lightning: the sap boils, the trunk bursts. Most are split from the crown down; thin ones snap where they were hit. */
  blaze(t, d, power, y) {
    const S = this.s, T = this.D.timber, at = V3(t.x, t.y + clamp(y, t.H * 0.2, t.H * 0.6), t.z); if (t.R > 0.22 && rand() < 0.65) { const a = rand() * TAU, n = V3(Math.cos(a), 0.10, Math.sin(a)).normalize(), m = T.split(t, n, V3(t.x, t.y + t.H * 0.4, t.z), 0, true, { jag: clamp(t.R * 0.7, 0.08, 0.5) }); if (m) { S.audio?.at('snap', at, 1, clamp(t.R * 1.7)); const both = rand() < 0.4; for (const x of m) if (x.body && (both || x === m[0])) { x.body.onRelease = null; if (x.body.fixed) x.body.release(); this.topple(x.body, V3(n.x, 0, n.z).multiplyScalar(x === m[0] ? 1 : -1), 1.5 + power * 0.5, 0.6); } for (let i = 0; i < 22; i++) S.fx.emit(i % 3 ? PT.CHIP : PT.EMBER, V3(t.x, t.y + rand() * t.H * 0.7, t.z), V3((rand() - 0.5) * 11, 2 + rand() * 6, (rand() - 0.5) * 11), 1.7, 0.06 + rand() * 0.12, 0.35); this.shed(t, at, 1); return m[0]; } }
    return this.snap(t, d, 1.3, { y: at.y - t.y, push: 2 });
  }
  /** How long the heaviest hand needs to have this one out. */
  tug(t) { return wood(t).tug * (0.55 + 0.45 * clamp(t.s, 0.4, 1.6)) * (this.s.terrain.biomeId(t.x, t.z) === 3 ? 1.25 : 1); }

  tick(dt) {
    const S = this.s; this.left = S.mobile ? 3 : 6;
    for (let i = this.hinges.length - 1; i >= 0; i--) { const H = this.hinges[i], b = H.b; H.t += dt; const a = 2 * Math.acos(Math.min(1, Math.abs(H.q.dot(b.q)))); if ((H.creak -= dt) < 0 && !b.gone && a > 0.05 && a < H.far) { H.creak = 0.28 + rand() * 0.3; S.audio?.at('creak', b.p, 0.7, clamp((b.L || 6) / 16, 0.2, 1)); } if (b.gone || !b.enabled || b.held || H.to && (H.to.gone || !H.to.enabled || !H.to.fixed) || a > H.far || H.t > H.last || S.clock.rate < 0 || b.v.length() > 24) { this.hinges.splice(i, 1); this.free(H); if (!b.gone && a > H.far && S.clock.rate > 0) S.audio?.at('twig', b.p, 0.9); } }
  }
  /** Roots are drawn wherever the foot of an uprooted tree is, whole or in pieces. */
  draw(cam) {
    const D = this.D, B = this.roots; for (const k in B) B[k].begin(); const put = (o, M, t, k) => { if (Math.hypot(M.elements[12] - cam.x, M.elements[14] - cam.z) > 240) return; const w = o.rootWas; B[wood(t).roots].push(M, t.seed, t.burn || 0, 0, 0, w); const e = M.elements, a = o.rootWas ||= new Float32Array(12); for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) a[r * 4 + c] = e[c * 4 + r]; void k; };
    for (const t of D.felled) if (t.roots && !t.gone && t.alive) { const k = t.roots / t.s; put(t, _h.copy(t.m).multiply(_m.makeScale(k, k, k)), t); }
    for (const x of D.timber.list) if (x.roots) { const k = x.roots, one = _a.set(1, 1, 1); _h.compose(x.p, x.q, one).multiply(_m.makeTranslation(-x.c.x, -x.c.y, -x.c.z)).multiply(_n.makeScale(k, k, k)); if (x.G) _h.premultiply(x.G); put(x, _h, x.t); }
    for (const k in B) B[k].end();
  }
}
