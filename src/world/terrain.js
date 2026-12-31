// The land: 3.1 km of ground shaped ahead of time (tools/land), read from a handful of pictures full of numbers.
// In its middle lies the valley with its village; four countries run outward from there to the mountains and the sea.
import * as THREE from 'three';
import { clamp, lerp, smooth, noise2, V3, nextTask } from '../core/util.js';
import { unpack, unweave } from '../core/png.js';
import { LAND, EDGE, N, CELL, ISLES, coast, SPRINGS, CASCADE } from './shape.js';
export * from './shape.js';

const M = N - 1, tex = (a, n, format, type, f, o = {}) => { const t = new THREE.DataTexture(a, n, n, format, type); t.minFilter = t.magFilter = f; t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping; Object.assign(t, o); t.needsUpdate = true; return t; };
export const BN = 497;
const _bc = new THREE.Vector3();
export class Terrain {
  /** Fetch and read the land. */
  async load(progress) {
    let got = 0; const get = async name => { const r = await fetch(new URL(`assets/${name}`, document.baseURI)); if (!r.ok) throw new Error(`${name}: ${r.status}`); const b = await r.arrayBuffer(); progress?.(0.6 * ++got / 7); return b; };
    const [H, W, near, flow, lands, things, info] = await Promise.all(['land-height.png', 'land-water.png', 'land-near.png', 'land-flow.png', 'land-lands.png', 'land-things.png', 'land.json'].map((n, i) => get(n).then(b => i < 6 ? unpack(b) : JSON.parse(new TextDecoder().decode(b)))));
    const n = N * N, both = new Uint16Array(n * 2), h = this.h = new Float32Array(n), water = this.water = new Float32Array(n), u = new Uint16Array(n); this.info = info; this.things = things.data;
    unweave(H.data, N, u); for (let i = 0; i < n; i++) { both[i * 2] = u[i]; h[i] = u[i] * 0.01 - 50; }
    // the shelf round each island falls away into deep water, not off an edge
    for (const [X, Z, r] of ISLES) { const c = v => clamp(Math.round((v + EDGE) / CELL), 0, N - 1), E = r + 97; for (let j = c(Z - E); j <= c(Z + E); j++) for (let i = c(X - E); i <= c(X + E); i++) { const k = j * N + i, y = h[k]; if (y > -8) continue; const x = i * CELL - EDGE, z = j * CELL - EDGE, dx = x - X, dz = z - Z, d = Math.hypot(dx, dz); if (d > E) continue; const q = d - r + 26 * noise2(x * 0.013 + 3, z * 0.013) + 12 * noise2(x * 0.04, z * 0.04 + 8), t = smooth(-8, -12, y) * smooth(0, 62, q), f = (E + 6) / d, y1 = h[c(Z + dz * f) * N + c(X + dx * f)]; if (t <= 0 || y1 > y) continue; h[k] = lerp(y, y1, t); both[k * 2] = Math.round((h[k] + 50) * 100); } }
    progress?.(0.7); await nextTask();
    unweave(W.data, N, u); for (let i = 0; i < n; i++) { both[i * 2 + 1] = u[i]; water[i] = u[i] ? u[i] * 0.01 - 50 : -99; } progress?.(0.78); await nextTask();
    this.path = near.data.subarray(0, n); this.riv = near.data.subarray(n, n * 2); this.flow = flow.data; this.lands = lands.data; const nr = new Uint8Array(n * 2), nm = new Uint8Array(n * 2), b4 = new Uint8Array(BN * BN * 4);
    for (let i = 0; i < n; i++) { nr[i * 2] = this.path[i]; nr[i * 2 + 1] = this.riv[i]; } for (let i = 0, m = BN * BN; i < m; i++) for (let k = 0; k < 4; k++) b4[i * 4 + k] = this.lands[k * m + i];
    for (let z = 0, i = 0; z < N; z++) { const a = z ? -N : 0, b = z < M ? N : 0; for (let x = 0; x < N; x++, i++) { const dx = h[i - (x ? 1 : 0)] - h[i + (x < M ? 1 : 0)], dz = h[i + a] - h[i + b], l = 127.5 / Math.sqrt(dx * dx + dz * dz + 4 * CELL * CELL); nm[i * 2] = dx * l + 127.5; nm[i * 2 + 1] = dz * l + 127.5; } if (z % 700 === 699) { progress?.(0.8 + 0.18 * z / N); await nextTask(); } }
    const mips = { minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true, unpackAlignment: 1 };
    this.uniforms = { tHeight: { value: tex(both, N, THREE.RGIntegerFormat, THREE.UnsignedShortType, THREE.NearestFilter, { internalFormat: 'RG16UI' }) }, tNear: { value: tex(nr, N, THREE.RGFormat, THREE.UnsignedByteType, THREE.LinearFilter, mips) }, tNormal: { value: tex(nm, N, THREE.RGFormat, THREE.UnsignedByteType, THREE.LinearFilter, { ...mips, anisotropy: 4 }) }, tBiome: { value: tex(b4, BN, THREE.RGBAFormat, THREE.UnsignedByteType, THREE.LinearFilter) } };
    this.brook = info.brook; this.rill = info.rill; this.riverPts = info.river; this.streams = [info.river, info.brook, info.rill, ...Object.values(info.rivers)]; progress?.(1); return this;
  }
  sampleRaw(x, z) {
    const gx = clamp((x + EDGE) / CELL, 0, N - 1.001), gz = clamp((z + EDGE) / CELL, 0, N - 1.001), ix = gx | 0, iz = gz | 0, fx = gx - ix, fz = gz - iz, i = iz * N + ix, h = this.h;
    const y = lerp(lerp(h[i], h[i + 1], fx), lerp(h[i + N], h[i + N + 1], fx), fz); return this.earth?.any ? y + this.earth.at(x, z) : y;
  }
  /** Give stored points of the land new heights, for good: the picture, its slopes and the shade that hills throw all follow. */
  reshape(K, H, R, mesh) {
    const h = this.h, U = this.uniforms, A = U.tHeight.value, B = U.tNormal.value, a = A.image.data, nm = B.image.data, gl = R.gl.getContext(), st = R.gl.state, own = t => R.gl.properties.get(t).__webglTexture; let x0 = N, x1 = 0, z0 = N, z1 = 0;
    for (let q = 0; q < K.length; q++) { const k = K[q], u = clamp(Math.round((H[q] + 50) * 100), 0, 65535), x = k % N, z = k / N | 0; a[k * 2] = u; h[k] = u * 0.01 - 50; if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; } if (x1 < x0) return;
    x0 = Math.max(1, x0 - 1); z0 = Math.max(1, z0 - 1); x1 = Math.min(M - 1, x1 + 1); z1 = Math.min(M - 1, z1 + 1); const w = x1 - x0 + 1, l = z1 - z0 + 1, p = new Uint16Array(w * l * 2), q = new Uint8Array(w * l * 2);
    for (let z = z0, o = 0; z <= z1; z++) for (let x = x0, i = z * N + x0; x <= x1; x++, i++, o += 2) { const dx = h[i - 1] - h[i + 1], dz = h[i - N] - h[i + N], r = 127.5 / Math.sqrt(dx * dx + dz * dz + 4 * CELL * CELL); q[o] = nm[i * 2] = dx * r + 127.5; q[o + 1] = nm[i * 2 + 1] = dz * r + 127.5; p[o] = a[i * 2]; p[o + 1] = a[i * 2 + 1]; }
    st.activeTexture(gl.TEXTURE0); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); st.bindTexture(gl.TEXTURE_2D, own(A)); gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, z0, w, l, gl.RG_INTEGER, gl.UNSIGNED_SHORT, p); st.bindTexture(gl.TEXTURE_2D, own(B)); gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, z0, w, l, gl.RG, gl.UNSIGNED_BYTE, q); gl.generateMipmap(gl.TEXTURE_2D); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    mesh?.resized(x0, z0, x1, z1); R.reshade?.();
  }
  /** How far the ground as it is drawn close by stands above the flat facets it is stored as: the same curve as roundAt in the shaders. */
  round(x, z) {
    const gx = clamp((x + EDGE) / CELL, 2, N - 4), gz = clamp((z + EDGE) / CELL, 2, N - 4), ix = gx | 0, iz = gz | 0, f = gx - ix, g = gz - iz, X = [f * (-0.5 + f * (1 - 0.5 * f)), 1 + f * f * (1.5 * f - 2.5), f * (0.5 + f * (2 - 1.5 * f)), f * f * (0.5 * f - 0.5)], Y = [g * (-0.5 + g * (1 - 0.5 * g)), 1 + g * g * (1.5 * g - 2.5), g * (0.5 + g * (2 - 1.5 * g)), g * g * (0.5 * g - 0.5)]; let s = 0, l = 0;
    for (let b = 0; b < 4; b++) for (let a = 0; a < 4; a++) { const h = this.h[(iz + b - 1) * N + ix + a - 1]; s += h * X[a] * Y[b]; if (a > 0 && a < 3 && b > 0 && b < 3) l += h * (a === 1 ? 1 - f : f) * (b === 1 ? 1 - g : g); } const i = this.idx(x, z), n = Math.hypot(this.h[i + 1] - this.h[i - 1], this.h[i + N] - this.h[i - N]) / (2 * CELL), m = lerp(0.05, 0.35, smooth(0.2, 0.6, n / Math.sqrt(1 + n * n))); return clamp(s - l, -m, m);
  }
  height(x, z) { return this.sampleRaw(x, z); }
  idx(x, z) { return clamp(Math.round((z + EDGE) / CELL), 0, N - 1) * N + clamp(Math.round((x + EDGE) / CELL), 0, N - 1); }
  /** Water surface level, or -99 where there is none. `flood` lifts it when it has been raining. */
  natural(x, z) { const w = this.water[this.idx(x, z)]; return w < -50 ? -99 : this.ebb?.list.length ? w + (this.flood || 0) - this.ebb.at(x, z) : w + (this.flood || 0); }
  /** The same, with whatever is running over the land counted in. */
  /** Where a blade has parted the water there is none, for as long as it stands. */
  dry(x, z) { for (const q of this.rifts) { const dx = q.b.x - q.a.x, dz = q.b.z - q.a.z, L = Math.hypot(dx, dz), px = x - q.a.x, pz = z - q.a.z, u = (px * dx + pz * dz) / L; if (u < 0 || u > L) continue; if (Math.abs(px * dz - pz * dx) / L < q.w * q.k * smooth(0, 6, u) * smooth(0, 6, L - u) - 0.4) return true; } return false; }
  waterLevel(x, z) { if (this.rifts && this.dry(x, z)) return -99; const n = this.natural(x, z), p = this.pool ? this.pool.level(x, z) : -99; return p > n ? p : n; }
  depth(x, z) { const w = this.waterLevel(x, z); return w < -50 ? -1 : w - this.sampleRaw(x, z); }
  normal(x, z, out = V3()) { const e = 1.2; return out.set(this.sampleRaw(x - e, z) - this.sampleRaw(x + e, z), 2 * e, this.sampleRaw(x, z - e) - this.sampleRaw(x, z + e)).normalize(); }
  slope(x, z) { return this.normal(x, z, this._n ||= V3()).y; }
  /** Metres to the nearest trail, and to the middle of the nearest stream (or the edge of the nearest lake). */
  pathDist(x, z) { return this.path[this.idx(x, z)] / 6.375; }
  /** The nearest water within sixty metres, found by following the banks: [x, z] or null. */
  nearWater(x, z) {
    let d = this.bank(x, z); if (d > 62) return null; for (let i = 0; i < 14 && this.depth(x, z) < 0.1; i++) { const s = Math.max(1.6, d * 0.8); let bx = 0, bz = 0, b = 1e9; for (let k = 0; k < 10; k++) { const X = x + Math.cos(k * 0.6283) * s, Z = z + Math.sin(k * 0.6283) * s, q = this.bank(X, Z) - (this.depth(X, Z) > 0.1 ? 9 : 0); if (q < b) { b = q; bx = X; bz = Z; } } x = bx; z = bz; d = this.bank(x, z); }
    return this.depth(x, z) > 0.1 ? [x, z] : null;
  }
  bank(x, z) { return this.riv[this.idx(x, z)] / 4; }
  /** One of the four countries' shares of a place; 4 asks how much of it is open golden plain. */
  land(x, z, k) {
    const gx = clamp((x + EDGE) / (CELL * 4), 0, BN - 1.001), gz = clamp((z + EDGE) / (CELL * 4), 0, BN - 1.001), ix = gx | 0, iz = gz | 0, fx = gx - ix, fz = gz - iz, m = BN * BN, L = this.lands, i = iz * BN + ix, one = q => { const o = q * m + i; return (lerp(lerp(L[o], L[o + 1], fx), lerp(L[o + BN], L[o + BN + 1], fx), fz)) / 255; };
    return k === 4 ? one(3) : k === 3 ? Math.max(0, 1 - one(0) - one(1) - one(2)) : one(k);
  }
  biome(x, z) { const a = this.land(x, z, 0), b = this.land(x, z, 1), c = this.land(x, z, 2); return [a, b, c, Math.max(0, 1 - a - b - c)]; }
  biomeId(x, z) { if (Math.hypot(x - SPRINGS.x, z - SPRINGS.z) < SPRINGS.r + 14) return 3; const b = this.biome(x, z); return b.indexOf(Math.max(...b)); }
  /** How far a place belongs to one of the smaller landscapes inside each country, 0 to 1. */
  zone(x, z) {
    const s = coast(x, z), d = Math.hypot(x - SPRINGS.x, z - SPRINGS.z), f = Math.hypot(x - CASCADE.x - 24, z - CASCADE.z - 26);
    return { coast: smooth(-70, -20, s), sea: smooth(-14, 6, s), plain: this.land(x, z, 1) * this.land(x, z, 4), springs: smooth(SPRINGS.r + 16, SPRINGS.r - 14, d), falls: smooth(90, 34, f) };
  }
  flowAt(x, z, out) { if (this.pool && this.pool.level(x, z) > -50) return this.pool.velAt(x, z, out); const i = this.idx(x, z); return out.set((this.flow[i] - 128) / 32, 0, (this.flow[N * N + i] - 128) / 32); }
  /** March a ray against the height field. Used for aiming and the camera. */
  raycast(o, d, max = 400) {
    let t = 0, py = 0;
    for (let i = 0; i < 260 && t < max; i++) {
      const y = o.y + d.y * t - this.sampleRaw(o.x + d.x * t, o.z + d.z * t);
      if (y < 0) { const pt = t - py; let a = Math.max(0, pt), b = t; for (let k = 0; k < 7; k++) { const m = (a + b) / 2; if (o.y + d.y * m < this.sampleRaw(o.x + d.x * m, o.z + d.z * m)) b = m; else a = m; } return b; }
      py = clamp(y * 0.45, 0.25, 9); t += py; if (d.y > 0 && o.y + d.y * t > 380) return -1;
    }
    return -1;
  }
}

// The picture of the land: squares of 50 m near the eye, then of 100, 200 and 400 m. The land is mirrored beyond its edge, so that no edge is ever seen.
/** Up to how many metres away the land is drawn finer than it is stored. */
const R0D = q => (q.paint > 1 ? 60 : q.paint ? 34 : 0);
const BASE = 50, TW = LAND / BASE, R0 = 32, RW = 128, FROM = EDGE + R0 * BASE, MOST = 420;
export class TerrainMesh {
  constructor(R, terrain) {
    this.R = R; this.T = terrain; const h = terrain.h, C = BASE / CELL, lo = this.lo = new Float32Array(TW * TW), hi = this.hi = new Float32Array(TW * TW); this.open = new Map(); this.b = new THREE.Box3();
    for (let z = 0; z < TW; z++) for (let x = 0; x < TW; x++) { let l = 1e9, m = -1e9; for (let j = 0; j <= C; j += 2) for (let i = 0; i <= C; i += 2) { const y = h[(z * C + j) * N + x * C + i]; if (y < l) l = y; if (y > m) m = y; } lo[z * TW + x] = l - 3; hi[z * TW + x] = m + 2; }
    // the same for every larger square, and for the mirrored land beyond the edge
    const at = i => { i = i < 0 ? -1 - i : i; return i >= TW ? 2 * TW - 1 - i : i; }; this.levels = []; for (let l = 0; l < 4; l++) { const k = 1 << l, w = RW / k, a = new Float32Array(w * w * 2); for (let z = 0; z < w; z++) for (let x = 0; x < w; x++) { let p = 1e9, q = -1e9; if (!l) { const i = at(z - R0) * TW + at(x - R0); p = lo[i]; q = hi[i]; } else { const b = this.levels[l - 1], W = w * 2; for (const i of [0, 1, W, W + 1]) { const o = ((z * 2) * W + x * 2 + i) * 2; p = Math.min(p, b[o]); q = Math.max(q, b[o + 1]); } } a[(z * w + x) * 2] = p; a[(z * w + x) * 2 + 1] = q; } this.levels.push(a); }
    const surf = R.surface({
      name: 'terrain', attrs: 'in vec4 aTile;',
      vary: 'V vec3 vLocal; V float vDug;', uni: 'uniform float uFine2,uFar2;', uniforms: { uFine2: this.fine = { value: 60 }, uFar2: { value: R.qname === 'ultra' ? 320 : R.qname === 'high' ? 240 : 180 } },
      vert: /* glsl */`
        vec2 xz=aTile.xy+position.xz*aTile.w; vec4 l=landAt(xz); vDug=mod(aTile.z,2.); wnor=vec3(0,1,0); vLocal=position; float dist=distance(xz,uCam.xz); vec3 out3=vec3(0);
        if(aTile.z>1.5){ // close by, the land is drawn finer than it is stored: rounded between its points, and broken faces stand out of the rock
          float f=smoothstep(uFine2,uFine2*.6,dist); if(f>0.){ l.r+=roundAt(xz)*f; vec2 q=textureLod(tNormal,wuv(xz),0.).rg*2.-1.; vec3 n=vec3(q.x,sqrt(max(.0001,1.-dot(q,q))),q.y); float cl=smoothstep(.80,.64,n.y);
            if(cl>.01){ vec3 p=vec3(xz.x,l.r,xz.y); vec2 fc=facesAt(p); out3=n*cl*f*max(0.,fc.x*.55+fc.y*.22-.32)*.8; } } }
        wpos=vec3(xz.x,l.r-position.y*(1.5+dist*.02),xz.y)+out3;`,
      frag: /* glsl */`
        vec4 land=landAt(vW.xz); land.ba=nearAt(vW.xz); vec3 n=norAt(vW.xz); vec4 bi=bioAt(vW.xz);
        if(vDug>.5&&inBox(vW.xz)){ vec2 u=vW.xz/WORLD+.5; const float e=1./2048.; vec2 dg=vec2(texture(tDig,u+vec2(e,0)).r-texture(tDig,u-vec2(e,0)).r,texture(tDig,u+vec2(0,e)).r-texture(tDig,u-vec2(0,e)).r)/.78125; n=normalize(vec3(n.x-dg.x*n.y,n.y,n.z-dg.y*n.y)); }
        float dist=distance(vW,uCam), det=smoothstep(uFar2,15.,dist);
        Ground g=groundAt(vW,n,land,bi,stateAt(vW.xz),.35+.65*det);
        // from afar a meadow is its flowers: the same drifts that stand there in full close by; and the wind runs over the grass in bands of light
        { float fk=smoothstep(34.,75.,dist)*g.grass; if(fk>.01&&g.snow<.5){ vec2 q=vW.xz; float k=vnoise(q*.10+20.), f2=vnoise(q*.16+50.), f3=vnoise(q*.021+7.), sp=texture(tStroke,q*.34).r*.6+texture(tStroke,q.yx*.09+.4).r*.4;
          vec3 fc=mix(f2<.5?S(255.,206.,54.):S(250.,244.,226.),f3<.5?S(226.,58.,46.):S(136.,104.,214.),smoothstep(.10,.16,abs(f3-.5))); fc=mix(fc,mix(S(255.,196.,72.),S(248.,122.,62.),f2),bi.y); fc=mix(fc,f2<.42?S(255.,214.,90.):f2<.58?S(250.,240.,250.):S(170.,120.,224.),bi.z*.8);
          float on=smoothstep(.47,.66,k+.35*(sp-.5))*smoothstep(.40,.60,sp)*(.45+.55*smoothstep(.35,.7,vnoise(q*.03+3.)))*mix(1.,.55,bi.y); g.c=mix(g.c,fc*(.8+.4*sp),on*fk*.62);
          g.c=mix(g.c,g.c*vec3(.60,.86,.62)+S(30.,44.,16.),bi.y*smoothstep(.46,.70,vnoise(q*.013+11.)+.3*(sp-.5))*.62*fk); // green hollows in the gold
          float gu=vnoise(q*.035-uWindOff*.05)*.65+vnoise(q*.11-uWindOff*.12)*.35; g.c*=1.+(gu-.5)*.34*fk; } }
        float cl=smoothstep(.80,.6,n.y); N=n;
        { vec3 px=dFdx(vW), py=dFdy(vW), r1=cross(py,N), r2=cross(N,px); float d=dot(px,r1); vec3 k=sign(d)*(dFdx(g.h)*r1+dFdy(g.h)*r2)*g.bump*cl*smoothstep(uFar2*2.3,60.,dist); float kl=length(k); k*=min(1.,1.5*abs(d)/max(kl,1e-6)); N=normalize(abs(d)*N-k); }
        // the materials that lie here, each let through where it stands higher than its neighbour
        // from the air the eye would find the repeat of the tiles, so there they are laid out fourteen times as large, and a little bent
        vec2 uv=vW.xz*.5, dx=dFdx(uv), dy=dFdy(uv); { float hi=smoothstep(110.,250.,dist)*smoothstep(.12,.40,(uCam.y-vW.y)/dist); if(hi>0.&&fract(ign(gl_FragCoord.xy)+.61803*mod(uFrame,32.))<hi){ uv=uv*.072+(vec2(vnoise(vW.xz*.017),vnoise(vW.zx*.017+17.))-.5)*.8; dx*=.072; dy*=.072; } } float nr=1.; Mt m=Mt(vec3(1),.5,vec2(0),.9,1.);
        if(g.rock<.98){ vec2 u2=vec2(uv.x*.809+uv.y*.588,uv.y*.809-uv.x*.588)*.62; vec2 ex=vec2(dx.x*.809+dx.y*.588,dx.y*.809-dx.x*.588)*.62, ey=vec2(dy.x*.809+dy.y*.588,dy.y*.809-dy.x*.588)*.62;
          m=matG(L_TURF,uv,dx,dy); if(bi.y>.4) m.c=mix(vec3(dot(m.c,vec3(.33))),m.c,.4);
          if(g.m.x>.02) m=over(m,matG(L_LITTER,u2*1.5,ex*1.5,ey*1.5),g.m.x);
          if(g.m.y>.02) m=over(m,matG(L_SOIL,uv,dx,dy),g.m.y);
          if(g.m.w>.02) m=over(m,matG(L_SAND,u2*.7,ex*.7,ey*.7),g.m.w);
          if(g.m.z>.02) m=over(m,matG(L_PEBBLES,uv,dx,dy),g.m.z);
          if(g.snow>.02) m=over(m,matG(L_SNOW,u2*.8,ex*.8,ey*.8),g.snow);
          m.n*=mix(1.25,.34,g.snow)*g.bump; vec3 T=normalize(vec3(n.y,-n.x,0.));
          if(g.snow>.05&&dist<140.){ // the wind has laid the snow in long soft waves, and combed them finer on their backs
            vec2 q=mat2(.94,.34,-.34,.94)*vW.xz; const float e=.11; vec2 w1=vec2(.34,1.05), w2=vec2(1.1,3.9); float b0=vnoise(q*.21)*1.7; vec2 o1=vec2(b0,-b0); float h0=vnoise(q*w1+o1), hx=vnoise((q+vec2(e,0.))*w1+o1), hz=vnoise((q+vec2(0.,e))*w1+o1), rk=smoothstep(.45,.75,h0)*smoothstep(70.,14.,dist); float r0=vnoise(q*w2+o1*2.), rx=vnoise((q+vec2(e,0.))*w2+o1*2.), rz=vnoise((q+vec2(0.,e))*w2+o1*2.);
            vec2 gd=(vec2(hx,hz)-h0)*.17/e+(vec2(rx,rz)-r0)*.030/e*rk; gd=gd*mat2(.94,.34,-.34,.94); m.n-=vec2(gd.x,-gd.y)*g.snow*smoothstep(140.,60.,dist)*g.bump; m.c*=mix(1.,.93+.14*h0,g.snow); m.r=mix(m.r,.62,g.snow*.6); } N=normalize(N+(T*m.n.x+cross(T,n)*m.n.y)*(1.-g.rock)); }
        if(g.rock>.02){ float sd=bi.y; vec3 Nr=N; bool st=vnoise(vW.xz*1.7+vW.yy*vec2(1.3,-.9))<smoothstep(.3,.7,sd); Mt k=side3(st?L_SANDSTONE:L_GRANITE,vW+vec3(0.,vnoise(vW.xz*.05)*3.,0.),n,.13,1.35,Nr);
          if(dist<60.){ Mt q=side3(L_GRANITE,vW,n,.55,.75*smoothstep(60.,25.,dist),Nr); k.c*=mix(vec3(1),q.c,.55*smoothstep(60.,25.,dist)); k.ao*=mix(1.,q.ao,.6*smoothstep(60.,25.,dist)); }
          if(g.snow>.02){ float ks=smoothstep(.25,.75,g.snow+(.5-k.h)*.5); k.c=mix(k.c,vec3(1),ks); k.r=mix(k.r,.6,ks); k.ao=mix(k.ao,1.,ks); Nr=normalize(mix(Nr,n,ks*.8)); }
          N=normalize(mix(N,Nr,g.rock)); float t=g.rock; m=Mt(mix(m.c,k.c,t),k.h,k.n,mix(m.r,k.r,t),mix(m.ao,k.ao,t)); }
        albedo=g.c*m.c; gloss=max((1.-m.r)*.75,g.gloss*(.75+.35*(1.-m.h))); emis=g.emis; ao=m.ao*m.ao*.65+.35;
        if(g.snow>.5){ float gl=h21(floor(vW.xz*90.)); gloss=max(gloss,step(.985,gl)*smoothstep(26.,4.,dist)*.85); } // frost that glints
        `,
    });
    this.lods = [32, 16, 64].map(seg => {
      const g = new THREE.InstancedBufferGeometry(), pos = [], idx = [];
      const v = (x, z, s) => { pos.push(x / seg, s, z / seg); return pos.length / 3 - 1; };
      for (let z = 0; z <= seg; z++) for (let x = 0; x <= seg; x++) v(x, z, 0);
      for (let z = 0; z < seg; z++) for (let x = 0; x < seg; x++) { const a = z * (seg + 1) + x, b = a + 1, c = a + seg + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
      const skirt = (f) => { for (let k = 0; k < seg; k++) { const [x0, z0] = f(k), [x1, z1] = f(k + 1), a = v(x0, z0, 0), b = v(x1, z1, 0), c = v(x0, z0, 1), d = v(x1, z1, 1); idx.push(a, b, c, b, d, c, a, c, b, b, c, d); } };
      skirt(k => [k, 0]); skirt(k => [k, seg]); skirt(k => [0, k]); skirt(k => [seg, k]);
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
      g.setAttribute('aTile', new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4).setUsage(THREE.DynamicDrawUsage));
      return g;
    });
    // for each of the two near maps: whole squares, quarters of opened squares, and quarters that were dug
    this.sh = [0, 1, 2, 0, 1, 0].map(l => this.lods[l]).map(g => { // skylines must agree between shadow maps, so all are cast from fine tiles
      const c = new THREE.InstancedBufferGeometry(); c.index = g.index; c.setAttribute('position', g.attributes.position); c.setAttribute('aTile', new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4).setUsage(THREE.DynamicDrawUsage)); c.instanceCount = 0; return c; });
    this.lods.forEach(g => R.add(g, surf, { shadow: false, order: 9 })); // the dearest shader of all goes last, so whatever grass and trees hide is never worked out
    this.sh.forEach((g, i) => R.add(g, surf, { main: false, cascades: [i / 3 | 0] })); // the farthest map leaves the hills to R.lee
  }
  /** The stored land has changed between these points: how low and how high does each square reach now? */
  resized(x0, z0, x1, z1) {
    const h = this.T.h, C = BASE / CELL, L = this.levels, X0 = Math.floor(x0 / C), Z0 = Math.floor(z0 / C), X1 = Math.min(TW - 1, Math.floor(x1 / C)), Z1 = Math.min(TW - 1, Math.floor(z1 / C));
    for (let z = Z0; z <= Z1; z++) for (let x = X0; x <= X1; x++) { let l = 1e9, m = -1e9; for (let j = 0; j <= C; j += 2) for (let i = 0; i <= C; i += 2) { const y = h[(z * C + j) * N + x * C + i]; if (y < l) l = y; if (y > m) m = y; } this.lo[z * TW + x] = l - 3; this.hi[z * TW + x] = m + 2; const o = ((z + R0) * RW + x + R0) * 2; L[0][o] = l - 3; L[0][o + 1] = m + 2; }
    for (let k = 1; k < 4; k++) { const w = RW >> k, W = w * 2, b = L[k - 1], a = L[k]; for (let z = (Z0 + R0) >> k; z <= (Z1 + R0) >> k; z++) for (let x = (X0 + R0) >> k; x <= (X1 + R0) >> k; x++) { let p = 1e9, q = -1e9; for (const i of [0, 1, W, W + 1]) { const o = ((z * 2) * W + x * 2 + i) * 2; p = Math.min(p, b[o]); q = Math.max(q, b[o + 1]); } a[(z * w + x) * 2] = p; a[(z * w + x) * 2 + 1] = q; } }
  }
  /** A 25 m square was opened down to `lo` metres: draw it finer from now on. A tile is four of these, and only those that were opened need it. */
  dug(x, z, lo) { const k = (z >> 1) * TW + (x >> 1), t = this.open.get(k) || [0, 0, 0]; t[0] = Math.min(t[0], lo); t[1] = 6; t[2] |= 1 << (z & 1) * 2 + (x & 1); this.open.set(k, t); }
  box(x, z, s, a, i) { const b = this.b; b.min.set(x, a[i], z); b.max.set(x + s, a[i + 1], z + s); return b; }
  update(cam, frustum) {
    this.fine.value = Math.max(1, R0D(this.R.q)); const n = this.n = [0, 0, 0], L = this.levels, put = (l, x, z, dug, s) => { const a = this.lods[l].attributes.aTile.array, o = n[l] * 4; if (n[l] >= MOST) return; a[o] = x; a[o + 1] = z; a[o + 2] = dug; a[o + 3] = s; n[l]++; };
    const bent = this.R.bend?.on ? this.R.bend : null, visit = (l, x, z) => {
      const s = BASE << l, w = RW >> l, i = (z * w + x) * 2, X = x * s - FROM, Z = z * s - FROM, b = this.box(X, Z, s, L[l], i), t = l ? null : this.open.get((z - R0) * TW + x - R0); if (t) { b.min.y += t[0]; b.max.y += t[1]; } if (!frustum.intersectsBox(b) || this.R.veil.hides(X + s / 2, b.max.y, Z + s / 2, s * 0.71)) return;
      if (bent && s < bent.W && !this.R.bentIn(b.getCenter(_bc), s * 0.71 + (b.max.y - b.min.y) / 2)) return;
      const d = Math.max(Math.abs(cam.x - X - s / 2), Math.abs(cam.z - Z - s / 2)) - s / 2; if (l && d < s * 2.1) { x *= 2; z *= 2; visit(l - 1, x, z); visit(l - 1, x + 1, z); visit(l - 1, x, z + 1); visit(l - 1, x + 1, z + 1); return; }
      const near = R0D(this.R.q); if (t && d < 130) {
        // a scar is a few hand's breadths wide: only the quarter it is in is drawn that fine, and only close by
        const h = s / 2; for (let q = 0; q < 4; q++) { const u = X + (q & 1) * h, v = Z + (q >> 1) * h, e = Math.max(Math.abs(cam.x - u - h / 2), Math.abs(cam.z - v - h / 2)) - h / 2; b.min.x = u; b.min.z = v; b.max.x = u + h; b.max.z = v + h; if (!frustum.intersectsBox(b)) continue; const g = t[2] >> q & 1, f = e < near * 0.95; put(g ? e < 26 ? 2 : 0 : f ? 0 : 1, u, v, (f ? 2 : 0) + g, h); } return;
      }
      if (!l && d < near * 0.95) { put(2, X, Z, 2, s); return; }
      if (l) put(d < (near ? 1500 : s * 3.4) ? 0 : 1, X, Z, 0, s); else put(t ? 0 : d < (L[0][i + 1] - L[0][i] > 19 ? 210 : 70) ? 0 : 1, X, Z, t ? 1 : 0, s);
    };
    // nearest first, so that hills hide what is behind them before it is worked out
    const w = RW >> 3, S = BASE << 3; if (!this.roots) { this.roots = []; for (let z = 0; z < w; z++) for (let x = 0; x < w; x++) this.roots.push([x, z, 0]); } for (const r of this.roots) r[2] = Math.hypot(r[0] * S - FROM + S / 2 - cam.x, r[1] * S - FROM + S / 2 - cam.z); this.roots.sort((a, b) => a[2] - b[2]); for (const r of this.roots) visit(3, r[0], r[1]);
    this.lods.forEach((g, l) => { g.instanceCount = n[l]; g.attributes.aTile.needsUpdate = true; });
  }
  updateShadow(c, R) {
    if (c > 1) return; const G = this.sh.slice(c * 3, c * 3 + 3), A = G.map(g => g.attributes.aTile), q = R.lift ? R.cascades[c].at : R.cam.position, x0 = Math.floor((q.x + EDGE) / BASE), z0 = Math.floor((q.z + EDGE) / BASE), D = R.lift ? 9 : c ? 6 : 3, n = [0, 0, 0], put = (i, x, z, g, s) => { if (n[i] < MOST) A[i].array.set([x, z, g, s], n[i]++ * 4); };
    for (let z = Math.max(0, z0 - D); z <= Math.min(TW - 1, z0 + D); z++) for (let x = Math.max(0, x0 - D); x <= Math.min(TW - 1, x0 + D); x++) { const k = z * TW + x, t = this.open.get(k), X = x * BASE - EDGE, Z = z * BASE - EDGE, B = this.b; B.min.set(X, this.lo[k] + (t ? t[0] : 0), Z); B.max.set(X + BASE, this.hi[k] + (t ? t[1] : 0), Z + BASE); if (!R.castsBox(B)) continue; if (!t) { put(0, X, Z, 0, BASE); continue; } const h = BASE / 2; for (let k = 0; k < 4; k++) { const g = t[2] >> k & 1, u = X + (k & 1) * h, v = Z + (k >> 1) * h, near = !c && Math.max(Math.abs(q.x - u - h / 2), Math.abs(q.z - v - h / 2)) < 40; put(g && (c || near) ? 2 : 1, u, v, g, h); } }
    G.forEach((g, i) => { g.instanceCount = n[i]; A[i].needsUpdate = true; });
  }
}
