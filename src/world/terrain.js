// The land: one continuous 800 m valley holding four painted biomes, a river that runs from the frozen
// tarn in the north to Cinder Lake in the west, and the trails that connect everything.
import * as THREE from 'three';
import { clamp, lerp, smooth, fbm, noise2, ridge, spline, V3, nextTask } from '../core/util.js';

export const WORLD = 800, N = 513, CELL = WORLD / (N - 1), HALF = WORLD / 2;
export const BIOMES = ['Amberwood', 'Emberstone Canyon', 'Cinder Shore', 'Moonveil Heights'];
const CENTRES = [[10, 175], [275, 5], [-275, 0], [0, -285]];
export const VILLAGE = { x: 12, z: 168, r: 50, y: 11 };
export const LAKE = { x: -262, z: 56, r: 74, y: 4 };
export const TARN = { x: -24, z: -312, r: 34, y: 34 };
export const ELDER = { x: -158, z: -62 };        // hill with the ancient dead oak
export const OVERLOOK = { x: 262, z: -96 };      // canyon rim viewpoint
export const OBSERVATORY = { x: 74, z: -262 };

// x, z, water level, half width
const RIVER = [[-20, -298, 34, 5], [22, -238, 31, 5], [62, -176, 26, 5], [112, -122, 20, 6], [172, -76, 15.5, 7], [206, -20, 13, 8], [186, 45, 11, 8], [132, 90, 9.2, 8], [75, 112, 8.2, 8], [20, 116, 7.4, 8], [-45, 100, 6.5, 8], [-110, 88, 5.4, 9], [-168, 72, 4.5, 11], [-225, 58, 4, 16]];
export const PATHS = {
  north: [[12, 160], [20, 134], [20, 98], [4, 60], [-14, 8], [6, -58], [-22, -128], [-52, -190], [-46, -240], [10, -262], [72, -258]],
  east: [[12, 166], [66, 156], [128, 134], [180, 104], [226, 62], [250, 10], [246, -48], [262, -92]],
  west: [[12, 170], [-44, 166], [-108, 146], [-168, 146], [-222, 146], [-250, 136]],
  elder: [[-14, 8], [-66, -10], [-112, -34], [-154, -54]],
  south: [[14, 172], [40, 212], [22, 262], [-34, 294], [-92, 262], [-88, 208], [-44, 166]],
  shore: [[-250, 136], [-318, 120], [-346, 54], [-318, -12], [-246, -36], [-154, -54]],
};

function biomeWeights(x, z, out) {
  const wx = x + 34 * noise2(x * 0.011, z * 0.011) + 12 * noise2(x * 0.04 + 5, z * 0.04), wz = z + 34 * noise2(x * 0.011 + 40, z * 0.011 - 12) + 12 * noise2(x * 0.04, z * 0.04 + 9);
  let s = 0, m = 1e9; const d = [];
  for (let i = 0; i < 4; i++) { const v = Math.hypot(wx - CENTRES[i][0], wz - CENTRES[i][1]); d.push(v); m = Math.min(m, v); }
  for (let i = 0; i < 4; i++) { out[i] = Math.exp(-(d[i] - m) / 13); s += out[i]; }
  for (let i = 0; i < 4; i++) out[i] /= s;
  return out;
}

export class Terrain {
  async build(progress) {
    const n = N * N, h = this.h = new Float32Array(n), water = this.water = new Float32Array(n).fill(-99), path = this.path = new Float32Array(n).fill(40), riv = this.riv = new Float32Array(n).fill(200);
    const bio = this.bio = new Float32Array(n * 4), flow = this.flow = new Float32Array(n * 2);
    this.riverPts = spline(RIVER, 1.6); this.paths = Object.fromEntries(Object.entries(PATHS).map(([k, v]) => [k, spline(v, 1.6)]));
    const w = [0, 0, 0, 0];
    // 1. raw relief
    for (let iz = 0; iz < N; iz++) {
      for (let ix = 0; ix < N; ix++) {
        const i = iz * N + ix, x = -HALF + ix * CELL, z = -HALF + iz * CELL;
        biomeWeights(x, z, w); bio.set(w, i * 4);
        let y = 0;
        if (w[0] > 0.01) y += w[0] * (12.5 + 11 * fbm(x * 0.0085, z * 0.0085, 4) + 1.6 * noise2(x * 0.05, z * 0.05));
        if (w[1] > 0.01) {
          const m = fbm(x * 0.0092 + 7, z * 0.0092, 4) * 0.5 + 0.5, t = smooth(0.42, 0.78, m) * 4.2, st = Math.floor(t), f = smooth(0.18, 0.62, t - st);
          y += w[1] * (14 + (st + f) * 11 + 2.4 * noise2(x * 0.045, z * 0.045));
        }
        if (w[2] > 0.01) y += w[2] * (9.5 + 9 * fbm(x * 0.01 + 3, z * 0.01, 4) + 1.2 * noise2(x * 0.06, z * 0.06));
        if (w[3] > 0.01) y += w[3] * (32 + 62 * Math.pow(ridge(x * 0.0068 + 2, z * 0.0068, 5), 2.2) + 46 * smooth(-215, -400, z) - 14);
        const e = Math.hypot(ELDER.x - x, ELDER.z - z); y += 15 * Math.exp(-(e * e) / 1500);
        // the valley is ringed by mountains
        const edge = Math.max(Math.abs(x), Math.abs(z)) + 16 * noise2(x * 0.013, z * 0.013); y += smooth(322, 402, edge) * (52 + 26 * noise2(x * 0.02, z * 0.02) + 26 * ridge(x * 0.012, z * 0.012, 3));
        h[i] = y;
      }
      if ((iz & 63) === 0) { progress?.(0.6 * iz / N); await nextTask(); }
    }
    // 2. trails, village green and lookouts
    const each = (px, pz, r, fn) => {
      const x0 = Math.max(0, Math.floor((px - r + HALF) / CELL)), x1 = Math.min(N - 1, Math.ceil((px + r + HALF) / CELL)), z0 = Math.max(0, Math.floor((pz - r + HALF) / CELL)), z1 = Math.min(N - 1, Math.ceil((pz + r + HALF) / CELL));
      for (let iz = z0; iz <= z1; iz++) for (let ix = x0; ix <= x1; ix++) { const dx = -HALF + ix * CELL - px, dz = -HALF + iz * CELL - pz; fn(iz * N + ix, Math.hypot(dx, dz), dx, dz); }
    };
    const flatten = (c, r, y, soft) => each(c.x, c.z, r + soft, (i, d) => { h[i] = lerp(y + (h[i] - y) * 0.12, h[i], smooth(r, r + soft, d)); });
    flatten(VILLAGE, VILLAGE.r, VILLAGE.y, 34); flatten(ELDER, 9, this.sampleRaw(ELDER.x, ELDER.z), 12); flatten(OVERLOOK, 9, this.sampleRaw(OVERLOOK.x, OVERLOOK.z), 14); flatten(OBSERVATORY, 14, 47, 24);
    for (const pts of Object.values(this.paths)) {
      const ys = pts.map(p => this.sampleRaw(p[0], p[1]));
      for (let k = 0; k < 6; k++) for (let i = 1; i < ys.length - 1; i++) ys[i] = (ys[i - 1] + ys[i] + ys[i + 1]) / 3;
      for (let k = 0; k < 14; k++) for (let i = 1; i < ys.length - 1; i++) ys[i] = (ys[i - 1] + ys[i] * 2 + ys[i + 1]) / 4;
      const best = new Map();
      pts.forEach((p, k) => each(p[0], p[1], 9, (i, d) => { path[i] = Math.min(path[i], d); const b = best.get(i); if (!b || d < b[0]) best.set(i, [d, ys[k]]); }));
      for (const [i, [d, y]] of best) h[i] = lerp(y - 0.12 * smooth(2.2, 0.6, d), h[i], smooth(1.6, 9, d));
    }
    each(VILLAGE.x, VILLAGE.z, 16, (i, d) => { path[i] = Math.min(path[i], Math.max(0, d - 9.5)); });
    progress?.(0.7); await nextTask();
    // 3. water carves last, so the river always runs downhill
    const rd = new Float32Array(n).fill(1e9), rl = new Float32Array(n), rw = new Float32Array(n);
    this.riverPts.forEach((p, k) => {
      const q = this.riverPts[Math.min(k + 1, this.riverPts.length - 1)], o = this.riverPts[Math.max(k - 1, 0)], l = Math.hypot(q[0] - o[0], q[1] - o[1]) || 1, drop = Math.max(0, o[2] - q[2]) / l;
      each(p[0], p[1], 46, (i, d) => { if (d < rd[i]) { rd[i] = d; rl[i] = p[2]; rw[i] = p[3]; const s = (1.1 + drop * 16) * smooth(p[3] * 1.25, 0, d); flow[i * 2] = (q[0] - o[0]) / l * s; flow[i * 2 + 1] = (q[1] - o[1]) / l * s; } });
    });
    for (let i = 0; i < n; i++) if (rd[i] < 46) {
      const x = -HALF + (i % N) * CELL, z = -HALF + ((i / N) | 0) * CELL, wob = 1 + 0.28 * noise2(x * 0.06, z * 0.06), d = rd[i] / wob, W = rw[i], bank = lerp(30, 17, bio[i * 4 + 1]);
      riv[i] = rd[i];
      const t = d / W, bed = rl[i] - 1.9 + 1.9 * clamp(t) ** 2.4;
      if (d < W) h[i] = Math.min(h[i], bed); else { const k = smooth(W, W + bank, d); h[i] = lerp(rl[i] + 0.35 + (d - W) * 0.05, Math.max(h[i], rl[i] + 0.5), k * k); }
      if (d < W + 5) water[i] = rl[i];
    }
    for (const L of [LAKE, TARN]) each(L.x, L.z, L.r * 1.9, (i, d, dx, dz) => {
      const a = Math.atan2(dz, dx), R = L.r * (1 + 0.16 * Math.sin(a * 3 + 1) + 0.09 * Math.sin(a * 5 + 2.4)), t = d / R; if (t > 1.75) return;
      if (t < 1) h[i] = Math.min(h[i], L.y - 5.5 * (1 - t * t) ** 0.8 - 0.05); else if (rd[i] > 20) h[i] = lerp(L.y + 0.25 + (d - R) * 0.06, Math.max(h[i], L.y + 0.6), smooth(1.03, 1.62, t) ** 1.4);
      if (t < 1.12) { water[i] = L.y; riv[i] = Math.min(riv[i], Math.max(0, (t - 0.8) * L.r)); flow[i * 2] *= t; flow[i * 2 + 1] *= t; }
    });
    // spread the water level a little way under the banks so the surface always meets the shore
    for (let k = 0; k < 2; k++) { const c = water.slice(); for (let i = N; i < n - N; i++) if (c[i] < -50) water[i] = Math.max(c[i - 1], c[i + 1], c[i - N], c[i + N]); }
    progress?.(0.85); await nextTask();
    this.finish(); progress?.(1);
    return this;
  }
  sampleRaw(x, z) {
    const gx = clamp((x + HALF) / CELL, 0, N - 1.001), gz = clamp((z + HALF) / CELL, 0, N - 1.001), ix = gx | 0, iz = gz | 0, fx = gx - ix, fz = gz - iz, i = iz * N + ix, h = this.h;
    return lerp(lerp(h[i], h[i + 1], fx), lerp(h[i + N], h[i + N + 1], fx), fz);
  }
  height(x, z) { return this.sampleRaw(x, z); }
  idx(x, z) { return clamp(Math.round((z + HALF) / CELL), 0, N - 1) * N + clamp(Math.round((x + HALF) / CELL), 0, N - 1); }
  /** Water surface level, or -99 where there is none. `flood` lifts it when it has been raining. */
  waterLevel(x, z) { const w = this.water[this.idx(x, z)]; return w < -50 ? -99 : w + (this.flood || 0); }
  depth(x, z) { const w = this.waterLevel(x, z); return w < -50 ? -1 : w - this.sampleRaw(x, z); }
  normal(x, z, out = V3()) { const e = 1.2; return out.set(this.sampleRaw(x - e, z) - this.sampleRaw(x + e, z), 2 * e, this.sampleRaw(x, z - e) - this.sampleRaw(x, z + e)).normalize(); }
  slope(x, z) { return this.normal(x, z, this._n ||= V3()).y; }
  pathDist(x, z) { return this.path[this.idx(x, z)]; }
  biome(x, z) { const i = this.idx(x, z) * 4, b = this.bio; return [b[i], b[i + 1], b[i + 2], b[i + 3]]; }
  biomeId(x, z) { const b = this.biome(x, z); return b.indexOf(Math.max(...b)); }
  flowAt(x, z, out) { const i = this.idx(x, z) * 2; return out.set(this.flow[i], 0, this.flow[i + 1]); }
  /** March a ray against the height field. Used for aiming and the camera. */
  raycast(o, d, max = 400) {
    let t = 0, py = 0;
    for (let i = 0; i < 260 && t < max; i++) {
      const y = o.y + d.y * t - this.sampleRaw(o.x + d.x * t, o.z + d.z * t);
      if (y < 0) { const pt = t - py; let a = Math.max(0, pt), b = t; for (let k = 0; k < 7; k++) { const m = (a + b) / 2; if (o.y + d.y * m < this.sampleRaw(o.x + d.x * m, o.z + d.z * m)) b = m; else a = m; } return b; }
      py = clamp(y * 0.45, 0.25, 9); t += py; if (d.y > 0 && y > 130) return -1;
    }
    return -1;
  }
  finish() {
    const n = N * N, d = new Float32Array(n * 4), nm = new Uint8Array(n * 4), b8 = new Uint8Array(n * 4), v = V3();
    for (let i = 0; i < n; i++) {
      d[i * 4] = this.h[i]; d[i * 4 + 1] = this.water[i]; d[i * 4 + 2] = this.path[i]; d[i * 4 + 3] = this.riv[i];
      const ix = i % N, iz = (i / N) | 0, l = this.h[iz * N + Math.max(0, ix - 1)], r = this.h[iz * N + Math.min(N - 1, ix + 1)], u = this.h[Math.max(0, iz - 1) * N + ix], w = this.h[Math.min(N - 1, iz + 1) * N + ix];
      v.set(l - r, 2 * CELL, u - w).normalize();
      nm[i * 4] = v.x * 127.5 + 127.5; nm[i * 4 + 1] = v.y * 127.5 + 127.5; nm[i * 4 + 2] = v.z * 127.5 + 127.5; nm[i * 4 + 3] = clamp((this.flow[i * 2] * 0.25 + 0.5)) * 255;
      for (let k = 0; k < 4; k++) b8[i * 4 + k] = this.bio[i * 4 + k] * 255;
    }
    const tex = (a, type, f) => { const t = new THREE.DataTexture(a, N, N, THREE.RGBAFormat, type); t.minFilter = t.magFilter = f; t.needsUpdate = true; return t; };
    this.uniforms = { tHeight: { value: tex(d, THREE.FloatType, THREE.NearestFilter) }, tNormal: { value: tex(nm, THREE.UnsignedByteType, THREE.LinearFilter) }, tBiome: { value: tex(b8, THREE.UnsignedByteType, THREE.LinearFilter) } };
  }
}

/** 16 x 16 tiles drawn as three instanced grids, one per level of detail. */
export class TerrainMesh {
  constructor(R, terrain) {
    this.R = R; this.tiles = []; const T = 16, size = WORLD / T, C = (N - 1) / T; this.size = size;
    for (let z = 0; z < T; z++) for (let x = 0; x < T; x++) {
      let lo = 1e9, hi = -1e9;
      for (let j = 0; j <= C; j += 2) for (let i = 0; i <= C; i += 2) { const y = terrain.h[(z * C + j) * N + x * C + i]; lo = Math.min(lo, y); hi = Math.max(hi, y); }
      this.tiles.push({ x: -HALF + x * size, z: -HALF + z * size, box: new THREE.Box3(V3(-HALF + x * size, lo - 3, -HALF + z * size), V3(-HALF + (x + 1) * size, hi + 2, -HALF + (z + 1) * size)) });
    }
    const surf = R.surface({
      name: 'terrain', attrs: 'in vec2 aTile;',
      vary: 'V vec3 vLocal;',
      vert: /* glsl */`
        vec2 xz=aTile+position.xz*${size.toFixed(4)}; vec4 l=landAt(xz);
        wpos=vec3(xz.x,l.r-position.y*(1.5+distance(xz,uCam.xz)*.02),xz.y); wnor=vec3(0,1,0); vLocal=position;`,
      frag: /* glsl */`
        vec4 land=landAt(vW.xz); vec3 n=normalize(texture(tNormal,wuv(vW.xz)).xyz*2.-1.);
        float dist=distance(vW,uCam), det=smoothstep(180.,15.,dist);
        Ground g=groundAt(vW,n,land,texture(tBiome,wuv(vW.xz)),texture(tState,vW.xz/WORLD+.5),.35+.65*det);
        vec3 b=texture(tStroke,vW.xz*.21).gba*2.-1.; vec3 b2=texture(tStroke,vec2((vW.x+vW.z)*.035,vW.y*.16)).gba*2.-1.;
        float cl=smoothstep(.80,.6,n.y);
        N=normalize(n+vec3(b.x,0,b.y)*.34*det*g.bump*(1.-cl)+(vec3(b2.x,b2.y,-b2.x))*.5*cl);
        albedo=g.c; gloss=g.gloss; emis=g.emis; ao=1.;`,
    });
    this.lods = [32, 16, 8].map(seg => {
      const g = new THREE.InstancedBufferGeometry(), pos = [], idx = [];
      const v = (x, z, s) => { pos.push(x / seg, s, z / seg); return pos.length / 3 - 1; };
      for (let z = 0; z <= seg; z++) for (let x = 0; x <= seg; x++) v(x, z, 0);
      for (let z = 0; z < seg; z++) for (let x = 0; x < seg; x++) { const a = z * (seg + 1) + x, b = a + 1, c = a + seg + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
      const skirt = (f) => { for (let k = 0; k < seg; k++) { const [x0, z0] = f(k), [x1, z1] = f(k + 1), a = v(x0, z0, 0), b = v(x1, z1, 0), c = v(x0, z0, 1), d = v(x1, z1, 1); idx.push(a, b, c, b, d, c, a, c, b, b, c, d); } };
      skirt(k => [k, 0]); skirt(k => [k, seg]); skirt(k => [0, k]); skirt(k => [seg, k]);
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
      g.setAttribute('aTile', new THREE.InstancedBufferAttribute(new Float32Array(T * T * 2), 2).setUsage(THREE.DynamicDrawUsage));
      return g;
    });
    this.sh = this.lods.slice(0, 3).map(g => { const c = new THREE.InstancedBufferGeometry(); c.index = g.index; c.setAttribute('position', g.attributes.position); c.setAttribute('aTile', new THREE.InstancedBufferAttribute(new Float32Array(T * T * 2), 2).setUsage(THREE.DynamicDrawUsage)); return c; });
    this.lods.forEach(g => R.add(g, surf, { shadow: false }));
    this.sh.forEach((g, c) => R.add(g, surf, { main: false, cascades: [c] }));
  }
  update(cam, frustum) {
    const n = [0, 0, 0], half = this.size / 2;
    for (const t of this.tiles) {
      if (!frustum.intersectsBox(t.box)) continue;
      const d = Math.max(Math.abs(cam.x - t.x - half), Math.abs(cam.z - t.z - half)) - half, l = d < 45 ? 0 : d < 190 ? 1 : 2;
      this.lods[l].attributes.aTile.array.set([t.x, t.z], n[l]++ * 2);
    }
    this.lods.forEach((g, l) => { g.instanceCount = n[l]; g.attributes.aTile.needsUpdate = true; });
  }
  updateShadow(c, centre, r) {
    let n = 0; const a = this.sh[c].attributes.aTile, half = this.size / 2;
    for (const t of this.tiles) if (Math.abs(centre.x - t.x - half) < half + r && Math.abs(centre.z - t.z - half) < half + r) a.array.set([t.x, t.z], n++ * 2);
    this.sh[c].instanceCount = n; a.needsUpdate = true;
  }
}
