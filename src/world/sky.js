// Sun, sky and weather. Clouds live on a simulated map that wind pushes, storms charge and blades cut;
// everything else (shadows, rain, god rays, how villagers feel) reads from that same map.
import * as THREE from 'three';
import { clamp, lerp, smooth, damp, lin, V3, fbm, TAU } from '../core/util.js';
import { volumeNoise } from '../render/textures.js';

// top, mid, horizon, sun, fog near, fog far, ambient sky, ambient ground; then density, base, falloff, max; grade
const P = (a, f, g) => ({ c: a.map(h => lin(h)), f, g });
const PAL = [
  { // Amberwood: lavender haze behind orange canopies
    day: P(['#4f8fc8', '#a8cbd8', '#f4e2b4', '#ffcf8c', '#8b84b4', '#c9bfda', '#8d92cc', '#6a5a34'], [0.0066, 16, 0.010, 0.93], [1.08, 0.36]),
    dusk: P(['#4a4f8c', '#d08a86', '#ffc874', '#ffb45c', '#84689c', '#eab08c', '#8a80c0', '#6e5230'], [0.0066, 16, 0.010, 0.95], [1.1, 0.38]),
  },
  { // Emberstone: teal sky, cream light, orange rock
    day: P(['#2b7096', '#97cbc6', '#fbeeb8', '#ffd08c', '#7aa8a8', '#efe2ac', '#78a8b4', '#8c5a34'], [0.0032, 14, 0.012, 0.9], [1.0, 0.36]),
    dusk: P(['#2a5f78', '#e0a078', '#ffd070', '#ffbd78', '#94788c', '#eeb48a', '#7a8cb4', '#805040'], [0.0036, 14, 0.012, 0.92], [1.02, 0.38]),
  },
  { // Mossmere: teal fog with peach light coming through it
    day: P(['#3f8a94', '#93c4b0', '#f6e2ae', '#ffdc9c', '#5c8c80', '#c6dcb8', '#7aa8a6', '#4e5c34'], [0.0078, 5, 0.016, 0.94], [1.12, 0.37]),
    dusk: P(['#2f6070', '#c49a7c', '#ffcd86', '#ffba70', '#4c7c7c', '#eab486', '#7494a2', '#5c5a3a'], [0.0082, 5, 0.015, 0.95], [1.14, 0.4]),
  },
  { // Moonveil: thin blue air
    day: P(['#2468a8', '#84bcdc', '#e6f2f6', '#fff0d2', '#86a8cc', '#dfecf4', '#9ab4d6', '#96a2b8'], [0.0046, 36, 0.010, 0.92], [1.08, 0.3]),
    dusk: P(['#343c80', '#a87cb8', '#ffc4b4', '#ffba94', '#7472b8', '#f0b4c0', '#8488d0', '#7c78a8'], [0.0050, 36, 0.010, 0.94], [1.12, 0.32]),
  },
];
const NIGHT = P(['#070d28', '#14254e', '#2c4c78', '#8fb4ff', '#142040', '#2a4570', '#3c5a9c', '#1a2238'], [0.0050, 14, 0.012, 0.92], [1.05, 0.3]);
const STORM = ['#2c3844', '#465460', '#6c7a80', '#93a4b4', '#465462', '#66757e', '#5c6c80', '#33383a'].map(h => lin(h));
const N = 128, SIZE = 2600; export const CLOUD_BASE = 320, CLOUD_TOP = 465;

export class Sky {
  constructor(shared, fields, clock) {
    this.u = shared.uniforms; this.fields = fields; this.clock = clock; this.hour = 16.4; this.dayLen = 720; this.cover = 0.46; this.scrub = 0;
    const n = N * N; this.d = new Float32Array(n); this.ch = new Float32Array(n); this.cut = new Float32Array(n); this.b = [new Float32Array(n), new Float32Array(n), new Float32Array(n)]; this.base = new Float32Array(n);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const wrap = (X, Y) => fbm(X * 0.062, Y * 0.062, 4) * 0.5 + 0.5, u = x / N, v = y / N; this.base[y * N + x] = lerp(lerp(wrap(x, y), wrap(x - N, y), smooth(0.75, 1, u)), lerp(wrap(x, y - N), wrap(x - N, y - N), smooth(0.75, 1, u)), smooth(0.75, 1, v)); }
    this.off = [0, 0]; this.data = new Uint8Array(n * 4); const t = this.tex = new THREE.DataTexture(this.data, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter;
    this.flash = 0; this.flashDir = V3(0, 1, 0); this.rain = 0; this.storm = 0; this.strikeT = 3; this.w = [1, 0, 0, 0]; this.day = 1; this.night = 0; this.cur = P(PAL[0].day.c.map(() => '#000000'), [0, 0, 0, 0], [1, 0]);
    const v = () => ({ value: V3() }); Object.assign(this.u, { uSunDir: v(), uSunCol: v(), uKeyDir: v(), uKeyCol: v(), uSkyTop: v(), uSkyMid: v(), uSkyHor: v(), uFogA: v(), uFogB: v(), uAmbSky: v(), uAmbGnd: v(), uFogP: { value: new THREE.Vector4() }, uNight: { value: 0 }, uVale: { value: 0 }, uStorm: { value: 0 }, uFlash: { value: 0 }, uFlashDir: { value: this.flashDir }, uAurora: { value: 0 }, tCloudMap: { value: t }, uCloud: { value: V3(SIZE, CLOUD_BASE, CLOUD_TOP) }, uCloudT: { value: 0 }, uTower: { value: 0 }, uCloudW: { value: new THREE.Vector2(0.7, 0.71) }, tVol: { value: volumeNoise() }, uFlood: { value: 0 } });
    for (let i = 0; i < n; i++) this.d[i] = this.target(i); this.upload();
  }
  target(i) { const x = i % N, y = i / N | 0, q = this.base[((y - Math.round(this.off[1]) % N + N * 4) % N) * N + (x - Math.round(this.off[0]) % N + N * 4) % N]; return smooth(1 - this.cover - 0.13, 1 - this.cover + 0.22, q) * 0.86; }
  ci(x, z) { const a = (((x / SIZE + 0.5) * N | 0) % N + N) % N, b = (((z / SIZE + 0.5) * N | 0) % N + N) % N; return b * N + a; }
  /** Rain intensity falling on a point. */
  rainAt(x, z) { const i = this.ci(x, z); return smooth(0.32, 0.8, this.ch[i]) * clamp(this.d[i] * 1.4); }
  coverAt(x, z) { return this.d[this.ci(x, z)]; }
  disc(x, z, r, fn) { const c = SIZE / N, k = Math.ceil(r / c); for (let j = -k; j <= k; j++) for (let i = -k; i <= k; i++) { const d = Math.hypot(i, j) * c; if (d < r) fn(this.ci(x + i * c, z + j * c), 1 - d / r, i, j); } }
  /** Feed a storm: thicker, darker, charged. */
  charge(x, z, r, a) { this.disc(x, z, r, (i, f) => { this.ch[i] = Math.min(1.15, this.ch[i] + a * f); this.d[i] = Math.min(1.1, this.d[i] + a * f * 1.3); this.cut[i] *= 1 - f * 0.5; }); }
  /** Open the sky. */
  clear(x, z, r, a) { this.disc(x, z, r, (i, f) => { const k = Math.min(1, a * f * 2.2); this.cut[i] = Math.max(this.cut[i], k); this.d[i] *= 1 - k; this.ch[i] *= 1 - k; }); }
  /** Split the clouds along a line, folding the cut material into two banks. */
  slice(x, z, dx, dz, len, w) {
    const c = SIZE / N, seen = new Set(), W = Math.max(w, c * 1.5); // never narrower than the map can draw: cells are asked how far they lie from the line, so a slanting cut has clean edges
    for (let t = -len; t <= len; t += c * 0.7) for (let s = -W * 2.4; s <= W * 2.4; s += c * 0.7) { const i = this.ci(x + dx * t - dz * s, z + dz * t + dx * s); if (seen.has(i)) continue; seen.add(i); let X = ((i % N) + 0.5) * c - SIZE / 2 - x, Z = ((i / N | 0) + 0.5) * c - SIZE / 2 - z; X -= Math.round(X / SIZE) * SIZE; Z -= Math.round(Z / SIZE) * SIZE; const T = X * dx + Z * dz, a = Math.abs(Z * dx - X * dz) / W, e = 1 - smooth(len * 0.72, len, Math.abs(T)), q = e * (1 - smooth(0.55, 1.35, a)); if (q > 0.01) { this.cut[i] = Math.max(this.cut[i], 1.6 * q); this.d[i] *= 1 - q; this.ch[i] *= 1 - q; } else if (a < 2.3) this.d[i] = Math.min(1, this.d[i] + 0.08 * e); }
  }
  /** Where a ray meets the cloud deck. */
  aim(o, d) { if (d.y < 0.03) return null; const t = Math.min(1100, (this.deck + 40 - o.y) / d.y); return V3(o.x + d.x * t, this.deck + 20, o.z + d.z * t); }
  strikeFlash(dir, k = 1) { this.flash = Math.min(1, Math.max(this.flash, k)); this.flashDir.copy(dir).normalize(); }

  tick(dt, sim) {
    const cdt = dt * this.clock.rate; this.hour = (this.hour + cdt * 24 / this.dayLen + this.scrub * dt + 48) % 24; this.u.uCloudT.value += cdt * (1 + Math.abs(this.scrub) * 90);
    // --- cloud map: advect, relax toward the weather, decay charge
    this.acc = (this.acc || 0) + dt; if (this.job) this.job(Math.ceil(N * dt / 0.075)); else if (this.acc > 0.075) {
      const h = this.acc * clamp(this.clock.rate, -30, 30) * (1 + Math.abs(this.scrub) * 40) * (this.scrub < 0 ? -1 : 1), H = Math.abs(h); this.acc = 0; const c = SIZE / N, W = this.fields.wind, gx = W.x * 1.7 / c * h, gz = W.z * 1.7 / c * h, [A, B, C] = this.b, F = this.fields.list.filter(f => f.type === 3 || f.type === 4 || f.type === 6);
      this.off[0] += gx; this.off[1] += gz; const rel = Math.min(1, 0.05 * H), dec = Math.exp(-0.0085 * H), heal = Math.exp(-0.03 * H), sc = this.cut, sh = this.ch, sd = this.d, base = this.base, ox = N * 4 - Math.round(this.off[0]) % N, oz = N * 4 - Math.round(this.off[1]) % N, t0 = 1 - this.cover - 0.13, t1 = 1 - this.cover + 0.22; let row = 0;
      // a few rows of it a picture, so that no one picture has to wait for the whole sky
      this.job = rows => {
        for (const y1 = Math.min(N, row + rows); row < y1; row++) for (let x = 0, y = row; x < N; x++) {
          const i = y * N + x; let vx = gx, vz = gz;
          for (const f of F) { let px = (x + 0.5) * c - SIZE / 2 - f.p.x, pz = (y + 0.5) * c - SIZE / 2 - f.p.z; const r = Math.hypot(px, pz); if (r > 420) continue; const e = Math.exp(-r * r / 30000) * f.k; if (f.type === 6) { vx *= 1 - e; vz *= 1 - e; } else if (f.type === 3) { const s = e * 34 * h / c / Math.max(r, 20); vx += (-pz - px * 0.35) * s; vz += (px - pz * 0.35) * s; } else if (f.p.y > 60) { const s = e * 60 * h / c / Math.max(r, 20); vx -= px * s; vz -= pz * s; } }
          const sx = x - vx + N, sz = y - vz + N, ix = Math.floor(sx), iz = Math.floor(sz), fx = sx - ix, fz = sz - iz, a = (iz % N) * N, b2 = ((iz + 1) % N) * N, p = ix % N, q = (ix + 1) % N, i0 = a + p, i1 = a + q, i2 = b2 + p, i3 = b2 + q, w0 = (1 - fx) * (1 - fz), w1 = fx * (1 - fz), w2 = (1 - fx) * fz, w3 = fx * fz;
          const cut = (sc[i0] * w0 + sc[i1] * w1 + sc[i2] * w2 + sc[i3] * w3) * heal, ch = (sh[i0] * w0 + sh[i1] * w1 + sh[i2] * w2 + sh[i3] * w3) * dec; C[i] = cut; B[i] = ch; const tg = Math.max(smooth(t0, t1, base[(y + oz) % N * N + (x + ox) % N]) * 0.86, Math.min(1, ch * 1.5)) * (1 - clamp(cut)); A[i] = lerp(sd[i0] * w0 + sd[i1] * w1 + sd[i2] * w2 + sd[i3] * w3, tg, rel + (tg < 0.1 && cut > 0.4 ? 0.1 : 0));
        }
        if (row < N) return; this.job = null; for (const [now, old, next] of [[sd, this.copy[0], A], [sh, this.copy[1], B], [sc, this.copy[2], C]]) for (let i = 0; i < N * N; i++) { const e = now[i] - old[i]; if (e) next[i] = clamp(next[i] + e, 0, 4); } // what a power did to the clouds meanwhile is not lost
        this.b = [this.d, this.ch, this.cut]; this.d = A; this.ch = B; this.cut = C; this.upload();
      };
      this.copy ||= [0, 1, 2].map(() => new Float32Array(N * N)); this.copy[0].set(sd); this.copy[1].set(sh); this.copy[2].set(sc); if (H > 0.4) this.job(N); // when time runs, all at once
    }
    { let m = 0; const H = this.ch, u = this.u; for (let i = (this.scan = ((this.scan || 0) + 7) % 16); i < H.length; i += 16) if (H[i] > m) m = H[i]; this.peak = Math.max(m, (this.peak || 0) * Math.exp(-dt * 2)); const up = smooth(0.3, 0.95, this.peak); u.uTower.value = damp(u.uTower.value, up, up > u.uTower.value ? 0.35 : 0.12, dt * Math.min(6, Math.abs(this.clock.rate))); const w = this.fields.wind, l = Math.hypot(w.x, w.z); if (l > 0.5) u.uCloudW.value.set(damp(u.uCloudW.value.x, w.x / l, 0.1, dt), damp(u.uCloudW.value.y, w.z / l, 0.1, dt)).normalize(); } // how high the towers of a storm have grown
    // --- storm behaviour near the player
    const pl = sim.focus; this.storm = damp(this.storm, smooth(0.2, 0.75, this.ch[this.ci(pl.x, pl.z)]), 0.7, dt); this.rain = damp(this.rain, this.rainAt(pl.x, pl.z), 1, dt);
    this.fields.windTarget.set(this.windBase.x, 0, this.windBase.z).multiplyScalar(1 + this.storm * 2.6); this.strikeT -= dt * Math.min(6, this.clock.rate);
    if (this.strikeT < 0) { this.strikeT = 1.2 + Math.random() * 5; for (let k = 0; k < 14; k++) { const a = Math.random() * TAU, r = 30 + Math.random() * 190, x = pl.x + Math.cos(a) * r, z = pl.z + Math.sin(a) * r; if (this.ch[this.ci(x, z)] > 0.62 && Math.random() < 0.55) { sim.lightningFromSky(x, z); break; } } }
    this.flash *= Math.exp(-dt * 13); this.tired = (this.tired || 0) + (this.flash - (this.tired || 0)) * (1 - Math.exp(-dt * 3)); if (this.flash > 0.12 && this.flash < 0.6 && Math.random() < dt * 5) this.flash *= 1.6;
    this.u.uFlood.value = sim.terrain.flood = damp(sim.terrain.flood || 0, 0.55 * this.rain, 0.05, dt);
  }
  /** Project the sky, its clouds and the sunlit ground onto nine spherical harmonics: the ambient light of the whole world. */
  harmonics(R) {
    if (!this.dirs) { const n = 160; this.dirs = Array.from({ length: n }, (_, i) => { const y = 1 - (i + 0.5) / n * 2, r = Math.sqrt(1 - y * y), a = i * 2.39996323; return [Math.cos(a) * r, y, Math.sin(a) * r]; }); this.shA = Array.from({ length: 9 }, () => [0, 0, 0]); }
    const u = this.u, T = u.uSkyTop.value, M = u.uSkyMid.value, H = u.uSkyHor.value, S = u.uSunCol.value, sd = u.uSunDir.value, K = u.uKeyCol.value, A = u.uAmbSky.value, G = u.uAmbGnd.value, st = this.storm, cov = smooth(0.25, 0.75, this.cover) * 0.55 + st * 0.4, C = this.shA, up = Math.max(0, u.uKeyDir.value.y); for (const c of C) c.fill(0);
    for (const [x, y, z] of this.dirs) {
      const h = Math.max(y, 0), a = smooth(0, 0.23, h), b = smooth(0.12, 0.72, h), s = Math.max(0, x * sd.x + h * sd.y + z * sd.z), g = Math.pow(s, 5) * (1 - smooth(0, 0.6, h) * 0.6) * 0.10 * (1 - st * 0.8), k = smooth(-0.1, 0.05, y), cl = cov * smooth(0.03, 0.22, h), B = [1, y, z, x, x * y, y * z, 3 * z * z - 1, x * z, x * x - y * y];
      for (let i = 0; i < 3; i++) { const e = 'xyz'[i]; let q = lerp(lerp(lerp(H[e], M[e], a), T[e], b) + S[e] * g, K[e] * 0.26 + A[e] * 0.7, cl); q = lerp(G[e] * (0.55 + K[e] * 0.62 * up), q, k); for (let j = 0; j < 9; j++) C[j][i] += q * B[j]; }
    }
    // cosine-convolved, divided by pi so that a white wall under a white sky reads one
    const n = this.dirs.length, W = [1, 2, 2, 2, 3.75, 3.75, 0.3125, 3.75, 0.9375], eyes = 1 + 1.1 * u.uNight.value + 0.5 * (this.dusk || 0); C.forEach((c, j) => { const w = W[j] / n * eyes; /* at night the shade is lit beyond what the sky gives, the way eyes grow used to the dark */ u.uSH.value[j].set(c[0] * w, c[1] * w, c[2] * w); });
  }
  windBase = V3(2.2, 0, 1.1); deck = CLOUD_BASE; _h = V3();
  upload() { for (let i = 0, o = 0; i < N * N; i++, o += 4) { this.data[o] = clamp(this.d[i]) * 255; this.data[o + 1] = clamp(this.ch[i]) * 255; this.data[o + 2] = clamp(this.cut[i]) * 255; this.data[o + 3] = 255; } this.tex.needsUpdate = true; }

  /** Blend palettes by where the camera is, what time it is and what the weather is doing. */
  look(biome, dt, R) {
    const u = this.u, k = dt > 0 ? 1 - Math.exp(-dt * 1.1) : 1; for (let i = 0; i < 4; i++) this.w[i] = lerp(this.w[i], biome[i], k);
    const a = (this.hour - 6.4) / 12.9 * Math.PI, el = Math.sin(a) * 0.80, az = Math.cos(a), sd = u.uSunDir.value.set(az * 0.9, el, 0.42 - 0.2 * Math.sin(a)).normalize(); sd.y = Math.max(sd.y, -0.8);
    const e = sd.y, dayK = smooth(0.14, 0.52, e), night = smooth(0.02, -0.2, e), st = this.storm; this.day = smooth(-0.05, 0.12, e); this.night = night; this.dusk = (1 - smooth(0.05, 0.3, e)) * (1 - night) * (1 - st);
    const o = this.cur; for (let i = 0; i < 8; i++) { const c = o.c[i].set(0, 0, 0); for (let b = 0; b < 4; b++) { const p = PAL[b]; c.addScaledVector(p.dusk.c[i], this.w[b] * (1 - dayK)).addScaledVector(p.day.c[i], this.w[b] * dayK); } c.lerp(NIGHT.c[i], night); }
    for (let i = 0; i < 4; i++) { let v = 0; for (let b = 0; b < 4; b++) v += this.w[b] * lerp(PAL[b].dusk.f[i], PAL[b].day.f[i], dayK); o.f[i] = lerp(v, NIGHT.f[i], night * (i === 1 ? 0 : 1)); } for (let i = 0; i < 2; i++) { let v = 0; for (let b = 0; b < 4; b++) v += this.w[b] * lerp(PAL[b].dusk.g[i], PAL[b].day.g[i], dayK); o.g[i] = lerp(v, NIGHT.g[i], night); }
    const sk = st * 0.86, dim = lerp(1, 0.13, night); for (const i of [0, 1, 2, 4, 5, 6, 7]) o.c[i].lerp(this._t ? this._t.copy(STORM[i]).multiplyScalar(dim) : (this._t = V3().copy(STORM[i])).multiplyScalar(dim), sk);
    u.uSkyTop.value.copy(o.c[0]).multiplyScalar(1.0); u.uSkyMid.value.copy(o.c[1]).multiplyScalar(0.92); { const q = u.uSkyHor.value.copy(o.c[2]), l = (q.x + q.y + q.z) / 3; q.lerp(this._h.set(l * 0.98, l, l * 1.06), 0.38).multiplyScalar(1.24); } u.uFogA.value.copy(o.c[4]).multiplyScalar(0.6); u.uFogB.value.copy(o.c[5]).multiplyScalar(0.7); u.uAmbSky.value.copy(o.c[6]).multiplyScalar(lerp(0.80, 0.82, night)); u.uAmbGnd.value.copy(o.c[7]).multiplyScalar(0.55);
    // from high up the air is clear, and what haze there is has the colour of the sky
    const H = this.high = smooth(90, 290, R.cam.position.y) * dayK * (1 - st) * (1 - night); if (H > 0) { u.uFogA.value.lerp(this._a ||= lin('#6f9fd6').multiplyScalar(0.62), H * 0.75); u.uFogB.value.lerp(this._b ||= lin('#c4dcf4').multiplyScalar(0.80), H * 0.8); u.uSkyHor.value.lerp(this._c ||= lin('#bcdaf6').multiplyScalar(1.75), H * 0.9); u.uSkyMid.value.lerp(this._d ||= lin('#4f9ae6').multiplyScalar(1.05), H * 0.85); u.uSkyTop.value.lerp(this._e ||= lin('#1f62bc'), H * 0.7); }
    // whoever climbs never bumps into the clouds: they draw up ahead of them
    { const x = R.cam.position.y - 200, up = Math.max(0, 0.5 * (x + Math.sqrt(x * x + 3600)) - 4.6); this.deck = CLOUD_BASE + up; u.uCloud.value.set(SIZE, this.deck, CLOUD_TOP + up); }
    { const h = this.hour, low = Math.max(Math.exp(-(((h - 6.6) / 2.4) ** 2)), 0.62 * Math.exp(-(((h - 19) / 2) ** 2))); u.uVale.value = clamp(0.34 + 0.66 * low + st * 0.2); } u.uFogP.value.set(o.f[0] * 0.25 * (1 + st * 2.6) * (1 - 0.34 * H), o.f[1], o.f[2], Math.min(0.97, o.f[3] + st * 0.03));
    const sun = u.uSunCol.value.copy(o.c[3]).lerp(this._s ||= lin('#fff0da'), (this.high || 0) * 0.6).multiplyScalar(smooth(-0.07, 0.10, e) * lerp(2.7, 3.1, dayK)); u.uKeyDir.value.copy(sd); u.uKeyCol.value.copy(sun);
    if (e < -0.03) { u.uKeyDir.value.set(-sd.x, Math.abs(sd.y) * 0.8 + 0.12, -sd.z).normalize(); u.uKeyCol.value.copy(NIGHT.c[3]).multiplyScalar(0.62 * smooth(-0.03, -0.16, e)); } else u.uKeyDir.value.y = Math.max(u.uKeyDir.value.y, 0.075), u.uKeyDir.value.normalize();
    u.uKeyCol.value.multiplyScalar(1 - st * 0.72); u.uNight.value = night; u.uStorm.value = st; u.uFlash.value = this.flash * 0.62 * (1 - 0.75 * Math.min(1, this.tired || 0)); // the eye gets used to it when one stroke follows the other
    u.uAurora.value = night * (0.25 + this.w[3] * 0.9);
    R.pVol.uniforms.uMist.value = lerp(0.0045 + this.w[0] * 0.0025 + this.w[2] * 0.0075, 0.013, 1 - dayK) * (1 + st * 0.6); const c = R.pComp.uniforms; c.uGrade.value.set(o.g[0], o.g[1], 0, 0); c.uExpo.value = lerp(1 - 0.17 * this.w[3], 1.4, night) * (1 + 0.10 * H); R.pFinal.uniforms.uSharp.value = 1 + 0.15 * H;
    this.harmonics(R);
    c.uTintS.value.copy(u.uAmbSky.value).multiplyScalar(1 / Math.max(0.001, u.uAmbSky.value.x + u.uAmbSky.value.y + u.uAmbSky.value.z)).multiplyScalar(1.5).lerp(V3(0.5, 0.5, 0.5), 0.5); c.uTintH.value.set(1.03, 1, 0.95);
  }
}
