// What lies about on the ground near the feet: stones, twigs, toadstools. Placed by the square metre, the same every time one comes by.
import * as THREE from 'three';
import { rng, linArr } from '../core/util.js';
import { Shape, M } from './props.js';
import { SITES } from './shape.js';

const S = 8, R = 3, SIDE = R * 2 + 1, EACH = [16, 5, 3], SEEN = S * R - 1; // squares of 8 m, three each way
const STONE = [['#b0a294', '#948880', '#ccbca4'], ['#cc9266', '#e2ba92', '#ac7050'], ['#969078', '#aca48a', '#7e8264'], ['#9ea8bc', '#bcc6d8', '#808ca4']].map(l => l.map(linArr));
const CAP = ['#b83a24', '#c8783a', '#d8c8a8', '#8a4a30'].map(linArr);

const stone = () => {
  const g = new THREE.IcosahedronGeometry(1, 1), p = g.attributes.position, r = rng(31), m = new Map(), v = [], idx = []; for (let i = 0; i < p.count; i++) { const q = [p.getX(i), p.getY(i), p.getZ(i)], k = q.map(c => c.toFixed(2)).join(); if (!m.has(k)) { m.set(k, v.length / 3); const s = 0.74 + r() * 0.4; v.push(...q.map(c => c * s)); } idx.push(m.get(k)); }
  const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); o.setIndex(idx); o.computeVertexNormals(); o.setAttribute('aCol', new THREE.BufferAttribute(new Float32Array(v.length).fill(1), 3)); return o;
};
const made = f => { const s = new Shape(5); f(s); const g = s.geom(); g.deleteAttribute('aMt'); g.deleteAttribute('aUv'); return g; };
const twig = () => made(s => { const c = '#6a4e3a'; s.at(-0.3, 0, 0, 0, 0.2, Math.PI / 2 + 0.1).cyl(0.045, 0.035, 0.8, 4, c, M.WOOD); s.at(0.42, 0.05, 0.06, 0, -0.25, Math.PI / 2 - 0.1).cyl(0.035, 0.018, 0.76, 3, c, M.WOOD); s.at(0.1, 0.05, 0.24, 0, -0.9, Math.PI / 2 - 0.2).cyl(0.022, 0.01, 0.5, 3, c, M.WOOD); });
const shroom = () => made(s => { for (const [x, z, k] of [[0, 0, 1], [0.62, 0.3, 0.6]]) { s.at(x, 0.42 * k, z, 0.1, 0, 0.12).lathe([[0.13 * k, -0.45 * k], [0.1 * k, 0.4 * k]], 5, '#e8dcc4'); s.at(x + 0.05 * k, 0.8 * k, z, 0.1, 0, 0.12).lathe([[0.1 * k, -0.1 * k], [0.5 * k, -0.12 * k], [0.4 * k, 0.14 * k], [0, 0.31 * k]], 7, '#ffffff'); } });

export class Litter {
  constructor(R0, terrain, sim) {
    this.R = R0; this.T = terrain; this.sim = sim; this.at = null; this.wait = []; this.kinds = [stone(), twig(), shroom()].map((geom, k) => {
      const cap = SIDE * SIDE * EACH[k], g = new THREE.InstancedBufferGeometry(), P = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4), Q = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); for (const n in geom.attributes) g.setAttribute(n, geom.attributes[n]); g.setIndex(geom.index); P.usage = Q.usage = THREE.DynamicDrawUsage; g.setAttribute('iP', P); g.setAttribute('iQ', Q); g.instanceCount = 0;
      const surf = R0.surface({
        name: 'litter', attrs: 'in vec3 aCol; in vec4 iP,iQ;', vary: 'V vec3 vL; V vec3 vC; V float vG;',
        vert: /* glsl */`float s=iP.w*smoothstep(${SEEN.toFixed(1)},${(SEEN - 7).toFixed(1)},distance(iP.xz,uCam.xz)), a=iQ.w*6.2832, b=fract(iQ.w*17.)*6.2832; vec2 dg=digAt(iP.xz); ${k ? 's*=step(dg.y,.12);' : ''}
          mat3 ry=mat3(cos(a),0.,-sin(a),0.,1.,0.,sin(a),0.,cos(a)); vec3 q=position${k ? '' : '*vec3(1.,.62+.3*fract(iQ.w*7.),.72+.28*fract(iQ.w*31.))'}, m=normal; ${k ? '' : 'mat3 rz=mat3(cos(b),sin(b),0.,-sin(b),cos(b),0.,0.,0.,1.); q=mix(q,rz*q,.35); m=normalize(mix(m,rz*m,.35));'}
          vL=position*3.; vG=position.y; vC=iQ.rgb*aCol; wpos=s>0.?iP.xyz+vec3(0.,dg.x,0.)+ry*q*s:vec3(0.,-9e3,0.); wnor=ry*m;`,
        frag: k ? 'albedo=vC; gloss=.12; ao=.55+.45*smoothstep(-.1,.3,vG);' + (k === 2 ? 'trans=.25;' : '') : /* glsl */`vec3 w=abs(N); vec2 uv=w.y>w.x&&w.y>w.z?vL.xz:w.x>w.z?vL.zy:vL.xy; uv*=.22; vec2 dx=dFdx(uv),dy=dFdy(uv); Mt m=matG(L_GRANITE,uv,dx,dy); N=bump(N,vW,dx,dy,m.n*.8); vec4 bi=bioAt(vW.xz), st=stateAt(vW.xz); albedo=vC*m.c; gloss=max((1.-m.r)*.6,st.z*.5); ao=m.ao*(.42+.58*smoothstep(-.35,.35,vG));
          albedo=mix(albedo,S(74.,92.,38.),bi.z*smoothstep(.4,.9,N.y+(m.h-.5)*.8)*.6); albedo=mix(albedo,S(226.,234.,248.),max(bi.w,st.w)*smoothstep(.35,.75,N.y+(m.h-.5)*.6)); albedo*=1.-.35*st.z;`,
      }); return { g, P, Q, p: new Float32Array(cap * 4), q: new Float32Array(cap * 4), m: R0.add(g, surf, { shadow: false, order: 6 }) };
    });
  }
  /** Fill one square: how much of what lies there depends on the country, the path, the slope and the water. */
  fill(cx, cz) {
    const T = this.T, slot = ((cz % SIDE + SIDE) % SIDE) * SIDE + (cx % SIDE + SIDE) % SIDE, r = rng((cx * 73856093 ^ cz * 19349663) >>> 0), near = this.sim.obstacles.filter(o => Math.abs(o[0] - (cx + 0.5) * S) < o[2] + 6 && Math.abs(o[1] - (cz + 0.5) * S) < o[2] + 6), W = this.sim.village?.wilds;
    this.kinds.forEach((K, k) => {
      const n = EACH[k], o = slot * n; for (let i = 0; i < n; i++) {
        const x = (cx + r()) * S, z = (cz + r()) * S, u = r(), v = r(), e = (o + i) * 4, B = T.biome(x, z), d = T.depth(x, z), sl = T.slope(x, z), path = T.pathDist(x, z), b = B.indexOf(Math.max(...B)); let s = 0, c = STONE[b][u * 3 | 0];
        if (k === 0) { const shore = d > -0.9 && d < 0.5, many = shore ? 0.95 : path < 2.2 ? 0.62 : [0.12, 0.5, 0.2, 0.22][b] + (1 - sl) * 0.9; if (v < many && sl > 0.6) s = 0.035 + u * u * u * (path < 2 ? 0.12 : shore ? 0.3 : 0.24); }
        else if (d < -0.15 && sl > 0.75) { if (k === 1) { if (v < [0.8, 0.1, 0.8, 0.15][b] * (path < 1.6 ? 0.3 : 1)) s = 0.22 + u * 0.4; c = [1, 1, 1]; } else if (v < [0.5, 0, 0.6, 0][b] && path > 2.4) { s = 0.1 + u * 0.13; c = CAP[(u * 97 | 0) % 4]; } }
        if (s && near.some(q => Math.hypot(q[0] - x, q[1] - z) < q[2] + 0.5)) s = 0; if (s && k && W && SITES.some(q => Math.hypot(q.x - x, q.z - z) < q.r)) s = 0;
        K.p.set([x, T.height(x, z) - (T.earth?.any ? T.earth.at(x, z) : 0) + (this.R.q.paint ? T.round(x, z) : 0) + s * (k === 0 ? 0.12 : k === 1 ? 0.05 : 0), z, s], e); K.q.set([c[0], c[1], c[2], r()], e);
      }
    });
  }
  /** Hand over only what is really there, close together. */
  pack() { for (const K of this.kinds) { let n = 0; for (let e = 0; e < K.p.length; e += 4) if (K.p[e + 3]) { K.P.array.set(K.p.subarray(e, e + 4), n * 4); K.Q.array.set(K.q.subarray(e, e + 4), n * 4); n++; } K.g.instanceCount = n; for (const a of [K.P, K.Q]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * 4); a.needsUpdate = true; } K.m.main.visible = n > 0; } }
  follow(p, now) {
    const cx = Math.floor(p.x / S), cz = Math.floor(p.z / S), A = this.at; if (!A || A[0] !== cx || A[1] !== cz) { const list = []; for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) { const x = cx + i, z = cz + j; if (!A || Math.abs(x - A[0]) > R || Math.abs(z - A[1]) > R || this.wait.some(w => w[0] === x && w[1] === z)) list.push([x, z, i * i + j * j]); } list.sort((a, b) => a[2] - b[2]); this.wait = list; this.at = [cx, cz]; }
    if (!this.wait.length) return; for (let n = now ? 99 : 2; n > 0 && this.wait.length; n--) this.fill(...this.wait.shift()); this.pack();
  }
}
