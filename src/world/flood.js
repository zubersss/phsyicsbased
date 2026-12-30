// Water that runs. A shallow-water simulation on a grid of 78 cm cells laid over the real ground, dug trenches
// included: it seeks its level, pools in hollows, pours over edges, drains into the river and fills a ditch cut
// from its bank. Only the tiles that hold water are awake, so a dry valley costs nothing.
import * as THREE from 'three';
import { V3, clamp, rand } from '../core/util.js';
import { F } from '../physics/fields.js';
import { PT } from '../render/particles.js';
import { HALF } from './terrain.js';
import { ST } from './stage.js';

const NB = [1, -1, 1024, -1024], FN = 1024, K = 32, TN = FN / K, DX = 2 * HALF / FN, G = 9.81, PAD = K + 3, VMAX = 15, _a = V3(), _w = V3(), _p = V3();
export class Flood {
  constructor(sim) {
    this.sim = sim; const R = sim.R, n = FN * FN; this.cap = sim.mobile ? 40 : 80; for (const k of ['b', 'w', 'qx', 'qz', 'k']) this[k] = new Float32Array(n); this.fz = new Uint8Array(n); this.kept = new Map(); this.on = new Map(); this.free = Array.from({ length: this.cap }, (_, i) => this.cap - 1 - i); this.dirty = new Set(); this.hist = []; this.hT = 0; this.slow = 0; this.hmax = 0; this.vmax = 0; this.volume = 0; this.odd = 0;
    const t = this.tex = new THREE.DataArrayTexture(new Float32Array(PAD * PAD * this.cap * 4), PAD, PAD, this.cap); t.format = THREE.RGBAFormat; t.type = THREE.FloatType; t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true;
    const g = this.g = new THREE.InstancedBufferGeometry(), pos = [], idx = []; for (let z = 0; z <= K; z++) for (let x = 0; x <= K; x++) { pos.push(x, 0, z); if (x < K && z < K) { const i = z * (K + 1) + x; (x + z) & 1 ? idx.push(i, i + K + 1, i + 1, i + 1, i + K + 1, i + K + 2) : idx.push(i, i + K + 1, i + K + 2, i, i + K + 2, i + 1); } } g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); this.iT = new THREE.InstancedBufferAttribute(new Float32Array(this.cap * 3), 3).setUsage(THREE.DynamicDrawUsage); g.setAttribute('iT', this.iT); g.instanceCount = 0;
    this.mesh = R.addFx(g, R.fx({
      name: 'flood', attrs: 'in vec3 iT;', uni: 'uniform highp sampler2DArray tFl;', vary: 'V vec3 vN; V vec4 vF; V float vC;', uniforms: { tFl: { value: t } },
      fns: 'float chop(vec2 p){ return vnoise(p*1.5)*.62+vnoise(p*3.9+7.)*.28+vnoise(p*9.3+3.)*.10; } float lace(vec2 p){ p+=(vec2(vnoise(p*.9),vnoise(p*.9+9.))-.5)*1.1; float a=abs(vnoise(p*1.7)-.5), b=abs(vnoise(p*3.9+5.)-.5), c=abs(vnoise(p*9.1+2.)-.5); return sat(1.-min(a*4.2,min(b*5.,c*7.+.25)))*(.7+.3*vnoise(p*21.)); }',
      vert: /* glsl */`
        ivec2 c=ivec2(position.xz+.5)+1; int L=int(iT.z+.5); vec4 f=texelFetch(tFl,ivec3(c,L),0); float e=texelFetch(tFl,ivec3(c+ivec2(1,0),L),0).x-texelFetch(tFl,ivec3(c-ivec2(1,0),L),0).x, s=texelFetch(tFl,ivec3(c+ivec2(0,1),L),0).x-texelFetch(tFl,ivec3(c-ivec2(0,1),L),0).x;
        wpos=vec3(iT.x+position.x*${DX},f.x,iT.y+position.z*${DX}); vN=normalize(vec3(-e/${(2 * DX).toFixed(5)},1.,-s/${(2 * DX).toFixed(5)})); vF=f; vC=f.x-.25*(texelFetch(tFl,ivec3(c+ivec2(1,0),L),0).x+texelFetch(tFl,ivec3(c-ivec2(1,0),L),0).x+texelFetch(tFl,ivec3(c+ivec2(0,1),L),0).x+texelFetch(tFl,ivec3(c-ivec2(0,1),L),0).x); if(f.y>.05){ float t=timeAt(wpos); wpos.y+=(vnoise(wpos.xz*.9+t*.8)-.5)*min(f.y*.16,.10); }`,
      frag: /* glsl */`
        if(vF.y<-.5) discard; vec3 v=vW-uCam; float dist=length(v); v/=dist; float t=timeAt(vW), sp=length(vF.zw), near=smoothstep(90.,12.,dist);
        // ripples and foam are carried along: two copies of the pattern, each reset while the other shows
        float a=fract(t*.55), b=fract(t*.55+.5), k=abs(a*2.-1.); vec2 p0=vW.xz-vF.zw*(a-.5)*.9, p1=vW.xz-vF.zw*(b-.5)*.9+17.3; float e=.09, h0=mix(chop(p0),chop(p1),k), hx=mix(chop(p0+vec2(e,0)),chop(p1+vec2(e,0)),k), hz=mix(chop(p0+vec2(0,e)),chop(p1+vec2(0,e)),k);
        float am=(.05+.16*smoothstep(.3,5.,sp))*near; vec3 n=normalize(normalize(vN)+vec3(h0-hx,0.,h0-hz)/e*am); if(dot(n,v)>0.) n=reflect(n,v);
        float th=max(sz-vZ,0.)*dist/max(vZ,.01); vec2 u=clamp(suv+n.xz*vec2(1.,-1.)*min(th,1.5)*.05/(1.+dist*.05),vec2(.002),vec2(.998)); float z2=texture(tLin,u).r; if(z2<vZ) u=suv; else th=max(z2-vZ,0.)*dist/max(vZ,.01); vec3 bg=texture(tScene,u).rgb;
        float sh=sunShadow(vW,n)*cloudShade(vW); vec3 li=uAmbSky*1.35+uKeyCol*sh*max(uKeyDir.y,0.)*.42+uFlash; float mud=smoothstep(.4,4.,sp)*smoothstep(3.,.3,vF.y)*.55+.12; vec3 deep=mix(S(34.,112.,116.),S(120.,100.,70.),mud)*li;
        vec3 ab=exp(-th*mix(vec3(.62,.20,.17),vec3(.85,.80,.90),mud)); vec3 c=bg*ab*mix(.80,1.,exp(-th*6.))+deep*(1.-ab);
        vec3 R=reflect(v,n); R.y=abs(R.y)+.01; float fr=.02+.98*pow(1.-max(dot(-v,n),0.),5.); c=mix(c,skyGrad(normalize(R)),fr*.9); c+=uKeyCol*sh*(pow(max(dot(R,uKeyDir),0.),500.)*10.+pow(max(dot(R,uKeyDir),0.),50.)*.35);
        float fo=smoothstep(1.4,6.5,sp)*(.30+.55*exp(-vF.y*.55))+smoothstep(.10,.0,vF.y)*.35*smoothstep(.2,1.2,sp)+smoothstep(.06,.55,vC)*.9; fo=sat(fo); float la=mix(lace(p0),lace(p1),k); la=mix(.62,la,near); fo=smoothstep(1.02-fo*.95,1.40-fo*.75,la+.12)*sat(fo*2.); c=mix(c,vec3(.93,.96,.95)*li*(1.0+.25*h0),fo*.86); vec4 fg=fogAt(vW); c=mix(c,fg.rgb,fg.a); float al=smoothstep(.0,.05,th)*smoothstep(-.02,.03,vF.y); o=vec4(c,1.)*max(al,fo*.6*step(.02,th));` }), { order: -8 }); this.mesh.visible = false; sim.terrain.pool = this;
  }

  // --- what the rest of the world asks ----------------------------------------------------------------
  cell(x, z) { const i = (x - ST.x0) / DX | 0, j = (z - ST.z0) / DX | 0; return i < K || j < K || i >= FN - K || j >= FN - K ? -1 : j * FN + i; }
  /** From a point to the middle of a cell. */
  off(i, p) { return [ST.x0 + ((i & (FN - 1)) + 0.5) * DX - p.x, ST.z0 + ((i >> 10) + 0.5) * DX - p.z]; }
  tile(i) { return ((i >> 10) >> 5) * TN + ((i & (FN - 1)) >> 5); }
  /** Surface of running water, or -99. The river answers for itself. */
  level(x, z) { if (!this.on.size) return -99; const i = this.cell(x, z); if (i < 0) return -99; const t = this.on.get(this.tile(i)); return !t || this.w[i] < 0.04 || t.nat && t.nat[(i >> 10 & 31) * K + (i & 31)] ? -99 : this.b[i] + this.w[i]; }
  velAt(x, z, o) { const i = this.cell(x, z); if (i < 0 || this.w[i] < 0.04) return o.set(0, 0, 0); const h = Math.max(this.w[i], 0.12); return o.set((this.qx[i] + this.qx[i - 1]) * 0.5 / h, 0, (this.qz[i] + this.qz[i - FN]) * 0.5 / h); }

  // --- tiles --------------------------------------------------------------------------------------------
  wake(t) {
    let q = this.on.get(t); if (q) return q; const x = t % TN, z = t / TN | 0; if (x < 1 || z < 1 || x > TN - 2 || z > TN - 2) return null; if (!this.free.length) { let best = null, bv = 60; for (const a of this.on.values()) if (a.vol < bv) { bv = a.vol; best = a; } if (!best) return null; this.sleep(best); }
    q = { t, x, z, i0: z * K * FN + x * K, slot: this.free.pop(), vol: 0, idle: 0, quiet: 0, has: true, g: 1, ax: 0, az: 0, wx: 0, wz: 0, ts: 1, cx: ST.x0 + (x + 0.5) * K * DX, cz: ST.z0 + (z + 0.5) * K * DX, fresh: 2 }; this.on.set(t, q); this.bed(q); return q;
  }
  sleep(q) { for (let z = 0; z < K; z++) { const r = q.i0 + z * FN; this.w.fill(0, r, r + K); this.qx.fill(0, r, r + K); this.qz.fill(0, r, r + K); } this.on.delete(q.t); this.free.push(q.slot); }
  /** The stage moves on: running water is lifted off and set down again where it now belongs, or kept until the wearer comes back. */
  leaving() { this.dirty.clear(); for (const q of [...this.on.values()]) { const k = { w: new Float32Array(K * K), x: new Float32Array(K * K), z: new Float32Array(K * K) }; for (let z = 0; z < K; z++) { const r = q.i0 + z * FN; k.w.set(this.w.subarray(r, r + K), z * K); k.x.set(this.qx.subarray(r, r + K), z * K); k.z.set(this.qz.subarray(r, r + K), z * K); } this.kept.set(q.z + ST.oz + 1000 * (q.x + ST.ox), k); this.sleep(q); } }
  moved() { for (const [key, k] of this.kept) { const x = Math.floor(key / 1000) - ST.ox, z = key % 1000 - ST.oz; if (x < 1 || z < 1 || x > TN - 2 || z > TN - 2) continue; const q = this.wake(z * TN + x); this.kept.delete(key); if (!q) continue; for (let j = 0; j < K; j++) { const r = q.i0 + j * FN; this.w.set(k.w.subarray(j * K, j * K + K), r); this.qx.set(k.x.subarray(j * K, j * K + K), r); this.qz.set(k.z.subarray(j * K, j * K + K), r); } } }
  /** Read the ground under a tile, and where the river already is. */
  bed(q) {
    q.read = this.sim.time;
    const T = this.sim.terrain, E = T.earth, cx = [], cw = [], nat = new Uint8Array(K * K), P = K + 1, kind = new Uint8Array(P * P); let any = 0, by = 0; for (let z = 0; z < K; z++) for (let x = 0; x < K; x++) { const i = q.i0 + z * FN + x, X = ST.x0 + ((i & (FN - 1)) + 0.5) * DX, Z = ST.z0 + ((i >> 10) + 0.5) * DX, y = T.height(X, Z), nl = T.natural(X, Z), dig = E?.any ? E.at(X, Z) : 0; this.b[i] = y; if (nl > -50 && nl > y - dig + 0.05) { if (T.isIce?.(X, Z)) this.b[i] = nl; else { cx.push(i); cw.push(nl); nat[z * K + x] = 1; any = by = kind[z * P + x] = 1; } } if (dig < -0.06 && !kind[z * P + x]) kind[z * P + x] = 2; }
    for (let k = 0; k < K * 2; k++) { const x = k < K ? K : k - K, z = k < K ? k : K, X = ST.x0 + (q.x * K + x + 0.5) * DX, Z = ST.z0 + (q.z * K + z + 0.5) * DX, nl = T.natural(X, Z), dig = E?.any ? E.at(X, Z) : 0; kind[z * P + x] = nl > -50 && nl > T.height(X, Z) - dig + 0.05 && !T.isIce?.(X, Z) ? 1 : dig < -0.06 ? 2 : 0; by |= kind[z * P + x] & 1; }
    // A river keeps to its bed: its own water runs out only where the bank was dug. What stands on the bank may run in anywhere.
    q.face = by ? new Uint8Array(K * K * 2) : null; if (by) for (let z = 0; z < K; z++) for (let x = 0; x < K; x++) for (let d = 0; d < 2; d++) { const a = kind[z * P + x], c = d ? kind[(z + 1) * P + x] : kind[z * P + x + 1]; q.face[d * K * K + z * K + x] = a === 1 ? (c === 1 ? 1 : c === 0 ? 2 : 0) : c === 1 && a === 0 ? 3 : 0; }
    q.res = Int32Array.from(cx); q.lev = Float32Array.from(cw); q.nat = any ? nat : null; for (let k = 0; k < cx.length; k++) this.w[cx[k]] = Math.max(0, cw[k] - this.b[cx[k]]);
  }
  /** Ground was dug: running water has a new bed, and a ditch cut into the river's bank fills. */
  dug(t) { this.dirty.add(t); }
  river(t) { const T = this.sim.terrain, x0 = ST.x0 + (t % TN) * K * DX, z0 = ST.z0 + (t / TN | 0) * K * DX; for (let j = 0; j <= 6; j++) for (let i = 0; i <= 6; i++) if (T.natural(x0 + i * K * DX / 6, z0 + j * K * DX / 6) > -50) return true; return false; }

  // --- putting water in, taking it out ----------------------------------------------------------------
  around(x, z, r, fn, wake) {
    const i0 = Math.max(K, Math.floor((x - r - ST.x0) / DX)), i1 = Math.min(FN - K - 1, Math.ceil((x + r - ST.x0) / DX)), j0 = Math.max(K, Math.floor((z - r - ST.z0) / DX)), j1 = Math.min(FN - K - 1, Math.ceil((z + r - ST.z0) / DX)); if (wake) for (let a = j0 >> 5; a <= j1 >> 5; a++) for (let c = i0 >> 5; c <= i1 >> 5; c++) this.wake(a * TN + c);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const d = Math.hypot(ST.x0 + (i + 0.5) * DX - x, ST.z0 + (j + 0.5) * DX - z) / r; if (d >= 1) continue; const n = j * FN + i, t = this.on.get((j >> 5) * TN + (i >> 5)); if (t) { t.quiet = 0; fn(n, 1 - d * d, t); } }
  }
  /** Add vol cubic metres round a point, already moving at (vx, vz). */
  pour(x, z, r, vol, vx = 0, vz = 0) { if (!(vol > 0)) return; r = Math.max(r, DX * 1.6, Math.sqrt(vol / 1.4)); let s = 0; this.around(x, z, r, (i, f) => { s += f; }, true); if (!s) return; const k = vol / (s * DX * DX); this.around(x, z, r, (i, f, t) => { const d = k * f; this.w[i] += d; this.qx[i] += d * vx; this.qz[i] += d * vz; t.idle = 0; }); }
  /** Take up to vol cubic metres; says how much there was. */
  take(x, z, r, vol) { if (!this.on.size) return 0; let s = 0; const nat = (i, t) => t.nat && t.nat[(i >> 10 & 31) * K + (i & 31)]; this.around(x, z, r, (i, f, t) => { if (!nat(i, t)) s += this.w[i] * f; }); s *= DX * DX; if (s < 0.01) return 0; const k = Math.min(1, vol / s); this.around(x, z, r, (i, f, t) => { if (!nat(i, t)) this.w[i] *= 1 - k * f; }); return s * k; }
  /** The front of a great wave: hold a wall of water up here, moving, and take back what it leaves behind. */
  wall(cx, cz, f, W, H, sp, h) {
    if (H < 0.05) return; const tx = f.z, tz = -f.x, ease = Math.min(1, h * 9), back = Math.exp(-h * 2.4); for (let u = -W / 2; u <= W / 2; u += DX * 0.75) { const e = Math.min(1, (W / 2 - Math.abs(u)) / (W * 0.16)), top = H * e * e * (3 - 2 * e) * (0.9 + 0.07 * Math.sin(u * 0.31 + cx * 0.17) + 0.04 * Math.sin(u * 0.83 - cz * 0.4)); for (let a = -15; a <= 8; a += DX * 0.75) { const i = this.cell(cx + f.x * a + tx * u, cz + f.z * a + tz * u); if (i < 0) continue; const t = this.on.get(this.tile(i)) || (a > -6 && this.wake(this.tile(i))); if (!t) continue; t.idle = t.quiet = 0; if (a < -7) { if (this.w[i] > 0.25) this.w[i] *= back; continue; } const y = top * (a > 2.6 ? 0 : a > 0 ? 1 - (a / 2.6) ** 1.5 : 1 - (a / 7) ** 2), n = this.w[i], cap = Math.max(y * 1.12, top * 0.22 * (1 - a / 9)); if (n > cap) this.w[i] = n + (cap - n) * Math.min(1, h * 16); if (y <= 0) continue; if (n < y) this.w[i] = n + (y - n) * ease; const q = this.w[i] * sp; if (y > 0.1) { this.qx[i] += (q * f.x - this.qx[i]) * ease; this.qz[i] += (q * f.z - this.qz[i]) * ease; } } }
    if (this.hmax < H) this.hmax = H; if (this.vmax < sp) this.vmax = sp;
  }
  /** Shove standing water away from a point. */
  part(p, r, v = 7) { if (!this.on.size) return; this.around(p.x, p.z, r + 2, (i, f) => { const dx = ST.x0 + ((i & (FN - 1)) + 0.5) * DX - p.x, dz = ST.z0 + ((i >> 10) + 0.5) * DX - p.z, l = Math.hypot(dx, dz) || 1, h = this.w[i] * v; this.qx[i] = dx / l * h; this.qz[i] = dz / l * h; }); }

  // --- the simulation -----------------------------------------------------------------------------------
  /** Water that has come to rest, with nothing but resting water or dry ground round it, needs no reckoning: it is still there, and still seen. */
  calm(t) { const at = (o) => { const q = this.on.get(t.t + o); return !q || q.quiet > 1; }; return t.quiet > 1 && at(1) && at(-1) && at(TN) && at(-TN); }
  step(h) {
    const { b, w, qx, qz, k, fz } = this, L = this.busy, r = h / DX, lull = Math.max(0, 1 - 0.9 * h); // where the surface is as good as level, what still sloshes dies down
    // Which rows hold any water at all: between two dry ones nothing flows, and most of a flood's tiles are bank.
    for (const t of this.on.values()) { let m = 0; for (let z = 0; z < K; z++) for (let i = t.i0 + z * FN, e = i + K; i < e; i++) if (w[i] >= 0.001) { m |= 1 << z; break; } t.wet = m; }
    for (const t of L) { const e = this.on.get(t.t + 1), s = this.on.get(t.t + TN); t.run = t.wet | t.wet >>> 1 | (e ? e.wet : 0) | (s && s.wet & 1 ? 1 << K - 1 : 0); }
    for (const t of L) {
      const e = this.on.has(t.t + 1), s = this.on.has(t.t + TN), g = G * t.g * r * t.ts, ax = t.ax * h * t.ts, az = t.az * h * t.ts, wx = t.wx * h, wz = t.wz * h, fr = G * 0.0011 * h, m = t.mask, B = t.face;
      for (let z = 0; z < K; z++) if (!(t.run >>> z & 1)) { const i = t.i0 + z * FN; qx.fill(0, i, i + K); qz.fill(0, i, i + K); } else for (let x = 0, i = t.i0 + z * FN; x < K; x++, i++) {
        const wi = w[i], bi = b[i], ei = bi + wi; for (let d = 0; d < 2; d++) {
          const q = d ? qz : qx, j = d ? i + FN : i + 1; if ((d ? z === K - 1 && !s : x === K - 1 && !e) || m && (fz[i] || fz[j]) || B && B[d * K * K + z * K + x] === 1) { q[i] = 0; continue; } const wj = w[j]; if (wi + wj < 0.002) { q[i] = 0; continue; } const bj = b[j], ej = bj + wj, hf = (ei > ej ? ei : ej) - (bi > bj ? bi : bj); if (hf < 0.004) { q[i] = 0; continue; }
          const c = hf < 5 ? hf : 5, n = d ? FN : 1; let v = q[i]; if (hf > 0.1) v = 0.8 * v + 0.1 * (q[i - n] + q[i + n]); /* a little of the neighbours' run: without it deep water breaks into teeth one cell wide */ v = (v + g * c * (ei - ej) + (d ? az : ax) * c + (d ? wz : wx)) / (1 + fr * (v < 0 ? -v : v) / (c * c * Math.sqrt(c))); const l = hf * VMAX; if (ei - ej < 0.012 && ej - ei < 0.012) v *= lull; if (B) { const e = B[d * K * K + z * K + x]; if (e === 2 && v > 0 || e === 3 && v < 0) v = 0; } q[i] = v > l ? l : v < -l ? -l : v;
        }
      }
    }
    // no cell may give more than it holds
    for (const t of L) for (let z = 0; z < K; z++) if (!(t.wet >>> z & 1)) { const i = t.i0 + z * FN; k.fill(0, i, i + K); } else for (let x = 0, i = t.i0 + z * FN; x < K; x++, i++) { if (w[i] <= 0) { k[i] = 0; continue; } const a = qx[i], c = qx[i - 1], d = qz[i], e = qz[i - FN], out = ((a > 0 ? a : 0) + (c < 0 ? -c : 0) + (d > 0 ? d : 0) + (e < 0 ? -e : 0)) * r; k[i] = out > w[i] ? w[i] / out : 1; }
    for (const t of L) for (let z = 0; z < K; z++) if (t.run >>> z & 1) for (let x = 0, i = t.i0 + z * FN; x < K; x++, i++) { let q = qx[i]; if (q !== 0) { q *= q > 0 ? k[i] : k[i + 1]; qx[i] = q; q *= r; w[i] -= q; w[i + 1] += q; } q = qz[i]; if (q !== 0) { q *= q > 0 ? k[i] : k[i + FN]; qz[i] = q; q *= r; w[i] -= q; w[i + FN] += q; } }
    for (const t of L) for (let n = 0; n < t.res.length; n++) { const i = t.res[n]; w[i] = Math.max(0, t.lev[n] - b[i]); }
  }
  tick(dt) {
    const S = this.sim, C = S.clock, fd = S.fields; let beds = S.mobile ? 1 : 3; const wet = t => this.on.get(t)?.has; for (const t of this.dirty) { if (!beds) break; const q = this.on.get(t); if (q && S.time - q.read < 0.5) continue; this.dirty.delete(t); if (q) { beds--; this.bed(q); if (q.has || wet(t - 1) || wet(t + 1) || wet(t - TN) || wet(t + TN)) q.idle = q.quiet = 0; } else if (wet(t - 1) || wet(t + 1) || wet(t - TN) || wet(t + TN) || this.river(t)) { beds--; const n = this.wake(t); if (n) { n.cut = 1; if (!n.nat && !n.face && !(wet(t - 1) || wet(t + 1) || wet(t - TN) || wet(t + TN))) this.sleep(n); } } }
    if (C.rate < 0) { this.rewind(C.t); this.draw(); return; } if (!this.on.size) { if (this.hist.length && this.hist[this.hist.length - 1].m.size) this.hist.push({ t: C.t, m: new Map() }); this.mesh.visible = false; return; }
    let H = Math.min(dt * Math.min(C.rate, 6), 0.16); if (this.vmax < 1.6 && this.hmax < 0.8 && this.on.size > 4 && (this.owe = (this.owe || 0) + H) < 0.05) H = 0; else { H = Math.max(H, this.owe || 0); this.owe = 0; } if (H > 0) { // a calm puddle is looked at half as often
      for (const t of this.on.values()) { t.g = 1; t.ax = t.az = 0; t.ts = 1; t.mask = false; let y = this.b[t.i0 + 16 * FN + 16]; _p.set(t.cx, y + 0.5, t.cz); if (fd.list.length) { const g = fd.accelAt(_p, _a); t.g = clamp(g, 0.02, 6); t.ax = clamp(_a.x, -40, 40); t.az = clamp(_a.z, -40, 40); } fd.windAt(_p, _w); const l = _w.length(); t.wx = _w.x * l * 0.0009; t.wz = _w.z * l * 0.0009; for (const f of fd.list) if (f.type === F.TIME && f.k > 0.3 && Math.hypot(f.p.x - t.cx, f.p.z - t.cz) < f.r + 18) this.still(t, f); if (l > 9 || t.mask || t.g !== 1 || Math.abs(t.ax) + Math.abs(t.az) > 0.05) t.quiet = 0; }
      const fastest = Math.sqrt(G * Math.max(0.5, this.hmax) * this.gmax) + this.vmax; this.busy = [...this.on.values()].filter(t => !this.calm(t)); if (S.mobile && C.rate <= 1 && this.busy.length > 6) H = Math.min(H, 0.6 * DX / fastest); /* a whole river let loose: one step a picture, and if need be it runs a little slower */ const n = clamp(Math.ceil(H * fastest / (0.6 * DX) - 1e-6), 1, 6), h = H / n; if (this.busy.length) for (let i = 0; i < n; i++) this.step(h); this.spread(); if ((this.slow += H) > 0.12) { this.soakIn(this.slow); this.slow = 0; }
      if ((this.hT += H) > 0.4) { this.hT = 0; this.remember(C.t); }
    }
    this.draw();
  }
  gmax = 1;
  still(t, f) { if (!t.mask) { t.mask = true; for (let z = 0; z < K; z++) this.fz.fill(0, t.i0 + z * FN, t.i0 + z * FN + K); } for (let z = 0; z < K; z++) for (let x = 0, i = t.i0 + z * FN; x < K; x++, i++) { const dx = ST.x0 + ((i & (FN - 1)) + 0.5) * DX - f.p.x, dz = ST.z0 + ((i >> 10) + 0.5) * DX - f.p.z, dy = this.b[i] - f.p.y; if (dx * dx + dz * dz + dy * dy < f.r * f.r) this.fz[i] = 1; } }
  /** Wake the neighbours of any tile with water at its edge. */
  spread() { const w = this.w; for (const t of [...this.on.values()]) { const o = t.i0; let W = 0, E = 0, N = 0, D = 0; for (let k = 0; k < K; k++) { W = Math.max(W, w[o + k * FN]); E = Math.max(E, w[o + k * FN + K - 1]); N = Math.max(N, w[o + k]); D = Math.max(D, w[o + (K - 1) * FN + k]); } if (t.vol < 0.5) continue; if (W > 0.012) this.wake(t.t - 1); if (E > 0.012) this.wake(t.t + 1); if (N > 0.012) this.wake(t.t - TN); if (D > 0.012) this.wake(t.t + TN); } }
  /** It seeps away, soaks the ground, puts fires out, carries off what is loose and leans on what is not. */
  soakIn(dt) {
    const S = this.sim, { w, qx, qz } = this, gr = S.ground; let hm = 0, vm = 0, V = 0, gm = 1, out = 0; for (const t of [...this.on.values()]) {
      if (t.even > 0) { t.even -= dt; if (t.quiet > 1) { V += t.vol; hm = Math.max(hm, t.big || 0); if (t.even <= 0) t.quiet = 0; continue; } t.even = 0; } // it runs, but as it ran a moment ago: what seeps away comes after, and only its picture is needed. Now and then it is asked again
      const lull = t.quiet > 1; if (lull && (t.lag = (t.lag || 0) + dt) < 0.9) { V += t.vol; hm = Math.max(hm, t.big || 0); continue; } const all = dt; if (lull) { dt = t.lag; t.lag = 0; t.seen = 0; } let vol = 0, big = 0, fast = 0, has = false; const nat = t.nat; for (let z = 0; z < K; z++) for (let x = 0, i = t.i0 + z * FN; x < K; x++, i++) { let a = w[i]; if (a <= 0) continue; has = true; if (a > 0.02) { const v = Math.max(Math.abs(qx[i]), Math.abs(qz[i])); if (v > fast * a) fast = v / a; } if (nat && nat[z * K + x]) continue; a -= dt * (a < 0.04 ? 0.008 : 0.0045 + a * 0.0012); if (a < 0.008) a = 0; w[i] = a; vol += a; if (a > big) big = a; if (a > 0.15) { const v = Math.min(VMAX, Math.max(Math.abs(qx[i]), Math.abs(qz[i])) / a); if (v > vm) vm = v; }
        if (a > 0.025 && (x & 1) && (z & 1)) { const X = ST.x0 + ((i & (FN - 1)) + 0.5) * DX, Z = ST.z0 + ((i >> 10) + 0.5) * DX, j = gr.i(X, Z); gr.wet[j] = 1; if (gr.snow[j] > 0.05) gr.snow[j] = Math.max(0, gr.snow[j] - dt * 0.8); if (gr.fire[j] > 0) { gr.fire[j] = 0; out++; if (rand() < 0.3) S.fx.emit(PT.SMOKE, V3(X, this.b[i] + a + 0.3, Z), V3((rand() - 0.5) * 2, 2 + rand() * 2, (rand() - 0.5) * 2), 3, 1.3); } }
        if (a > 0.12 && rand() < dt * 0.10) { const v = Math.hypot(qx[i], qz[i]) / a; if (v > 3) S.fx.burst(PT.SPLASH, V3(ST.x0 + ((i & (FN - 1)) + 0.5) * DX, this.b[i] + a, ST.z0 + ((i >> 10) + 0.5) * DX), 3, { r: 0.5, speed: v * 0.5, up: 1 + v * 0.25, life: 0.8, size: 0.06 }); } }
      t.vol = vol * DX * DX; t.big = big; t.has = has; if (fast > 0.07) { t.quiet = 0; this.steady(t, all); } else t.quiet += dt; V += t.vol; if (t.cut && nat && t.vol > 6) S.note('canal'); if (big > hm) hm = big; if (t.g > gm) gm = t.g; if (t.vol < 0.8 && !t.fresh) { if ((t.idle += dt) > 2.5) this.sleep(t); } else t.idle = 0; if (t.fresh && t.vol > 0.8) t.fresh = 0; else if (t.fresh && (t.idle += dt) > 3) this.sleep(t); dt = all;
    }
    if (out) { S.note('rainfire'); if (rand() < 0.4) S.audio?.at('hiss', S.player.p, 0.5); } this.hmax = hm; this.vmax = vm; this.volume = V; this.gmax = gm; if (V > 12) this.carry(dt);
  }
  /** Does a tile of running water look as it did a second ago? Twice in a row, and it is left to run by itself for a while. */
  steady(t, dt) {
    if ((t.lookT = (t.lookT || 0) + dt) < 1) return; t.lookT = 0; const { w } = this, first = !t.old, O = t.old ||= new Float32Array(K * K); let most = 0, sum = 0; for (let z = 0, c = 0; z < K; z++) for (let x = 0, i = t.i0 + z * FN; x < K; x++, i++, c++) { const a = w[i], e = Math.abs(a - O[c]); if (e > most) most = e; sum += e; O[c] = a; }
    if (first || most > 0.06 || sum > K * K * 0.004) { t.same = 0; return; } if (++t.same > 1) { t.same = 0; t.quiet = 1.01; t.even = 9 + (t.t % 7); t.seen = 0; }
  }
  carry(dt) {
    const S = this.sim, v = _w; for (const c of [...S.fauna.list, ...S.folk.list]) { if (c.gone || c.inside || c.cut || c.held || c.tumbling || c.bird && c.fly) continue; const i = this.cell(c.p.x, c.p.z); if (i < 0 || this.w[i] < 0.28) continue; this.velAt(c.p.x, c.p.z, v); const sp = v.length(); if (sp > 2.4 && rand() < dt * 4 * sp / 5) { c.fling?.(v.clone().multiplyScalar(0.75).add(V3(0, 1.2 + sp * 0.12, 0)), 'water'); S.note('swept'); } }
    for (const b of S.phys.list) { if (!b.enabled || !b.fixed) continue; const i = this.cell(b.p.x, b.p.z); if (i < 0) continue; const d = this.w[i]; if (d < 0.35 || this.b[i] + d < b.p.y - 0.4) continue; this.velAt(b.p.x, b.p.z, v); const a = 500 * v.lengthSq() * b.area * Math.min(1, d) / b.mass; if (a > b.strength * 1.4 && rand() < dt * 6) { b.release(); b.setVel(V3(v.x * 0.6, 0.6, v.z * 0.6)); } }
  }

  // --- memory, for when time runs back ------------------------------------------------------------------
  remember(t) { const m = new Map(); for (const q of this.on.values()) { if (q.vol < 0.2) continue; const a = new Uint16Array(K * K); for (let z = 0; z < K; z++) for (let x = 0; x < K; x++) a[z * K + x] = Math.min(65535, this.w[q.i0 + z * FN + x] * 400); m.set(q.t, a); } const h = this.hist; if (!m.size && !(h.length && h[h.length - 1].m.size)) return; h.push({ t, m }); if (h.length > 150) { const o = [h[0]]; for (let i = 1; i < h.length; i++) { const age = t - h[i].t; if (age < 18 || h[i].t - o[o.length - 1].t >= age * 0.05) o.push(h[i]); } this.hist = o.length > 140 ? o.filter((_, i) => i & 1 || i > 100) : o; } }
  rewind(t) {
    const h = this.hist; while (h.length && h[h.length - 1].t > t) this.nx = h.pop(); const a = h[h.length - 1], b = this.nx && this.nx.t > t ? this.nx : null, k = a && b ? clamp((t - a.t) / (b.t - a.t)) : b ? 1 : 0; if (b && !a && b.t - t > 1.5) { for (const q of [...this.on.values()]) this.sleep(q); return; }
    const all = new Set([...(a?.m.keys() || []), ...(b?.m.keys() || [])]); for (const q of [...this.on.values()]) if (!all.has(q.t)) this.sleep(q); for (const n of all) { const q = this.wake(n); if (!q) continue; q.fresh = 0; const A = a?.m.get(n), B = b?.m.get(n); let s = 0; for (let z = 0; z < K; z++) for (let x = 0; x < K; x++) { const c = z * K + x, i = q.i0 + z * FN + x; if (q.nat && q.nat[c]) continue; const u = ((A ? A[c] : 0) * (1 - k) + (B ? B[c] : 0) * k) / 400; this.w[i] = u; this.qx[i] = this.qz[i] = 0; s += u; } q.vol = s * DX * DX; }
  }

  // --- drawing --------------------------------------------------------------------------------------------
  draw() {
    const { b, w, qx, qz } = this, D = this.tex.image.data, A = this.iT.array; const S = this.sim; let n = 0, put = 0; const many = this.on.size > (S.mobile ? 3 : 14), odd = this.odd = (this.odd + 1) & 3, F0 = S.focus; for (const t of this.on.values()) {
      if (t.vol < 0.05 && !t.fresh) continue; A[n * 3] = ST.x0 + (t.x * K + 0.5) * DX; A[n * 3 + 1] = ST.z0 + (t.z * K + 0.5) * DX; A[n * 3 + 2] = t.slot; n++; if (t.seen && (many && (this.on.size > 9 && (t.cx - F0.x) ** 2 + (t.cz - F0.z) ** 2 > 3000 ? (t.t + (t.z << 1) & 3) !== odd : (t.t + t.z & 1) !== (odd & 1)) || S.clock.rate > 0 && this.calm(t))) continue; t.seen = 1; put++;
      let o = t.slot * PAD * PAD * 4; for (let z = -1; z <= K + 1; z++) for (let x = -1; x <= K + 1; x++, o += 4) {
        const i = t.i0 + z * FN + x, a = w[i], q = z >= 0 && x >= 0 && z < K && x < K ? t : this.on.get(this.tile(i)), nat = q?.nat && q.nat[(i >> 10 & 31) * K + (i & 31)]; if (a > 0.006) { let y = b[i] + a; if (a > 0.1 && !nat) { let s = 0, c = 0; for (let k = 0; k < 4; k++) { const j = i + NB[k]; if (w[j] > 0.05) { s += b[j] + w[j]; c++; } } if (c) { s = s / c - y; y += s * 0.5; } } D[o] = y - (nat ? 0.05 : 0); D[o + 1] = nat ? -1 : a; const h = a > 0.1 ? a : 0.1; D[o + 2] = (qx[i] + qx[i - 1]) * 0.5 / h; D[o + 3] = (qz[i] + qz[i - FN]) * 0.5 / h; continue; }
        // a dry cell beside water carries the surface on into the bank, so the shore is where the ground says it is
        let s = 0, c = 0; for (const j of [i - 1, i + 1, i - FN, i + FN, i - FN - 1, i - FN + 1, i + FN - 1, i + FN + 1]) if (w[j] > 0.006) { s += b[j] + w[j]; c++; } const y = this.on.has(this.tile(i)) ? b[i] : this.sim.terrain.height(ST.x0 + ((i & (FN - 1)) + 0.5) * DX, ST.z0 + ((i >> 10) + 0.5) * DX); D[o] = c ? Math.min(s / c, y - 0.03) : y - 0.5; D[o + 1] = 0; D[o + 2] = D[o + 3] = 0;
      }
      this.tex.addLayerUpdate(t.slot);
    }
    if (put) this.tex.needsUpdate = true; if (n) this.iT.needsUpdate = true; this.g.instanceCount = n; this.mesh.visible = n > 0;
  }
}
