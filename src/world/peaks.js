// Cutting what is as large as a hill. A pillar of rock, a knoll or a mesa that stands above the plane of a stroke is
// taken off in one solid piece, and the land under it is lowered to exactly that plane: in the stored land itself, so that
// the view from afar, the shade it throws, the solver and everyone's feet all agree about it.
// What weighs a hundred thousand tonnes is not left to the solver, which was made for crates. It has laws of its own here:
// it slides, tips over the edge, comes down, beds itself into the ground and lies still, and then costs nothing.
import * as THREE from 'three';
import { V3, clamp, lerp, rand, smooth, TAU } from '../core/util.js';
import { RAPIER, STILL } from '../physics/world.js';
import { F } from '../physics/fields.js';
import { PT } from '../render/particles.js';
import { CELL, EDGE, N } from './terrain.js';
import { EC, EN, STONE } from './earth.js';
import { ST } from './stage.js';

const NI = [-1, -1, -1, 0, 0, 1, 1, 1], NJ = [-1, 0, 1, -1, 1, -1, 0, 1], RHO = 2300, WIDE = 150, MANY = 7000, _p = V3(), _r = V3(), _n = V3(), _a = V3(), _b = V3(), _c = V3(), _v = V3(), _w = V3(), _q = new THREE.Quaternion(), UP = V3(0, 1, 0);
const X = i => i * CELL - EDGE, AT = v => Math.round((v + EDGE) / CELL), KIN = () => RAPIER.RigidBodyType.KinematicPositionBased;
/** How long a thing must be to be moved by these laws. */
export const GIANT = 13;

export class Peaks {
  constructor(blade, Soup) { this.b = blade; this.S = blade.sim; this.Soup = Soup; this.list = []; this.gone = new Map(); this.S.phys.giants = H => this.step(H); }

  // --- finding ----------------------------------------------------------------------------------------
  /** Height of the ground at a stored point, with what has been dug there. */
  h(i, j) { const S = this.S, h = S.terrain.h[j * N + i]; return S.earth.any ? h + S.earth.at(X(i), X(j)) : h; }
  /** Everything joined to a point that stands higher than `floor`, or null if there is no end to it. The points stay in the queue until they are asked for: most floods are only a question. */
  flood(i0, j0, floor, dead, wide = WIDE) {
    const S = this.S, T = S.terrain, W = this.W ||= new Uint32Array(65536), Y = this.Y ||= new Float32Array(65536), Q = this.Q0 ||= new Int32Array(MANY + 4096), g = this.gen = (this.gen || 0) + 1, L = this.left, lim = wide / CELL, a0 = ST.ox * 16 + 8, b0 = ST.oz * 16 + 8, a1 = a0 + 496, b1 = b0 + 496; let n = 0, at = 0, x0 = i0, x1 = i0, z0 = j0, z1 = j0, top = -1e9, si = i0, sj = j0, vol = 0, most = 0, open = false;
    { const y = this.h(i0, j0), k = (j0 & 255) << 8 | i0 & 255; W[k] = g; Y[k] = y; Q[n++] = j0 * N + i0; }
    while (at < n) {
      const c = Q[at++], j = c / N | 0, i = c - j * N, h = Y[(j & 255) << 8 | i & 255], f = floor(i, j); vol += h - f; if (h - f > most) most = h - f; if (h > top) { top = h; si = i; sj = j; }
      if (i < x0) x0 = i; if (i > x1) x1 = i; if (j < z0) z0 = j; if (j > z1) z1 = j; if (x1 - x0 > lim || z1 - z0 > lim || n > MANY || i < a0 || i > a1 || j < b0 || j > b1 || T.water[c] > h - 0.4) { open = true; break; }
      for (let q = 0; q < 8; q++) { const a = i + NI[q], b = j + NJ[q], k = (b & 255) << 8 | a & 255; if (W[k] === g) continue; const y = this.h(a, b); if (y <= floor(a, b) + 0.03) continue; if (dead && L[(b - b0 + 8) * 512 + a - a0 + 8]) { open = true; at = n; break; } W[k] = g; Y[k] = y; Q[n++] = b * N + a; }
    }
    if (open) { if (dead) this.mark(n, 1); return null; } return { n, x0, x1, z0, z1, top, si, sj, vol: vol * CELL * CELL, most, wide: Math.max(x1 - x0, z1 - z0) * CELL };
  }
  mark(n, v) { const L = this.left, a = ST.ox * 16, b = ST.oz * 16, Q = this.Q0; for (let q = 0; q < n; q++) { const j = Q[q] / N | 0, i = Q[q] - j * N - a, m = j - b; if (i >= 0 && m >= 0 && i < 512 && m < 512) L[m * 512 + i] = v; } }
  each(n, f) { const Q = this.Q0, Y = this.Y; for (let q = 0; q < n; q++) { const c = Q[q], j = c / N | 0, i = c - j * N; f(i, j, Y[(j & 255) << 8 | i & 255], c); } }
  /** What the plane n·p = d takes off within a stroke: a list, nearest first. Goes in steps: a stroke across broken country asks a great many questions. */
  *find(o, n, d, mid, ea, eb, reach, near) {
    const S = this.S, H = S.terrain.h, out = [], steep = n.y < 0.07, py = (i, j) => (d - n.x * X(i) - n.z * X(j)) / n.y, L = this.left ||= new Uint8Array(262144), A0 = ST.ox * 16, B0 = ST.oz * 16, seen = (i, j) => L[(j - B0) * 512 + i - A0]; L.fill(0); const asked = []; let tries = 16;
    const a = V3().crossVectors(ea, n), b = V3().crossVectors(n, eb), P = [o, ...[a, b, mid].map(e => o.clone().addScaledVector(e, reach * (e.dot(mid) > 0 ? 1 : -1)))], lo = k => Math.min(...P.map(p => p[k])), hi = k => Math.max(...P.map(p => p[k])), i0 = AT(Math.max(lo('x'), ST.x0 + 14)) | 1, i1 = AT(Math.min(hi('x'), ST.x0 + 786)), j0 = AT(Math.max(lo('z'), ST.z0 + 14)) | 1, j1 = AT(Math.min(hi('z'), ST.z0 + 786)), seeds = [];
    // where the plane meets the ground inside the stroke
    for (let j = j0; j <= j1; j += 2) { let was = 0; const z = X(j) - o.z; for (let i = i0; i <= i1; i += 2) {
      const x = X(i) - o.x; if (x * x + z * z > reach * reach) { was = 0; continue; } const y = H[j * N + i] - o.y, on = n.x * x + n.y * y + n.z * z > 0 ? 1 : -1; if (was && on !== was) { const e = x * mid.x + y * mid.y + z * mid.z; if (e > near && x * ea.x + y * ea.y + z * ea.z > -4 && x * eb.x + y * eb.y + z * eb.z > -4) seeds.push([e, on > 0 ? i : i - 2, j]); } was = on;
    } } const hl = Math.hypot(n.x, n.z), hx = n.x / (hl || 1), hz = n.z / (hl || 1), slope = steep || hl < 0.17 ? 0 : 0.2;
    seeds.sort((p, q) => p[0] - q[0]); yield;
    for (const [far, i, j] of seeds) {
      if (!tries) break; const open = seen(i, j) === 1; if (seen(i, j) && !open || asked.some(([a, b]) => Math.abs(a - i) + Math.abs(b - j) < 9)) continue; asked.push([i, j]); if (tries < 16) yield; tries--; let q = null, floor = py, foot = -1e9, base = null;
      if (!steep && !open) q = this.flood(i, j, py, true); // open country is asked only once; but there may be more than one summit in it
      if (!q) { // the plane runs out into the ground on one side: then it is what stands above the land round it, if it stands at all
        let u = i, v = j, h = this.h(i, j); // up to the top of what the plane would take: the summit itself may be on its other side
        for (let g = 0; g < 60; g++) { let b = h, U = u, W = v; for (let dv = -2; dv <= 2; dv++) for (let du = -2; du <= 2; du++) { const y = this.h(u + du, v + dv); if (y > b && (steep || y > py(u + du, v + dv))) { b = y; U = u + du; W = v + dv; } } if (b <= h) break; h = b; u = U; v = W; }
        if (seen(u, v) > 1) { if (seen(u, v) === 3) tries++; continue; } if (u < A0 + 9 || v < B0 + 9 || u > A0 + 503 || v > B0 + 503) continue; const no = () => { L[(v - B0) * 512 + u - A0] = 3; L[(j - B0) * 512 + i - A0] ||= 1; };
        const fl = F => steep ? () => F : (a, b) => Math.max(F, py(a, b)); let A = h - 90, B = h - 9, best = null; for (let g = 0; g < 7; g++) { const F = g ? (A + B) / 2 : B, r = this.flood(u, v, fl(F), false, 96); if (r) { best = r; foot = F; B = F; } else { if (!g) break; A = F; } }
        if (!best || best.top - foot < Math.max(9, best.wide * 0.4)) { no(); continue; } foot = Math.max(foot, best.top - 90) + 0.6;
        // how much of it does the plane itself cut, and how much would only be lifted off its foot? The foot goes up until the plane has the larger part
        for (let g = 0; ; g++) { floor = fl(foot); q = this.flood(u, v, floor); if (!q) break; let c = 0; if (steep) { this.each(q.n, (a, b, y) => { if (n.x * X(a) + n.y * (y + foot) / 2 + n.z * X(b) > d) c++; }); if (c < q.n * 0.04 || c > q.n * 0.96) q = null; break; } this.each(q.n, (a, b) => { if (py(a, b) < foot) c++; }); if (n.y < 0.42 || c < q.n * 0.7) break; foot += (q.top - foot) * 0.22; if (g > 3 || q.top - foot < 12) { q = null; break; } }
        // its foot is not cut level but falls the way the cut leans, so that it goes where the stroke sends it
        if (q && slope) { let m = -1e9; this.each(q.n, (a, b) => { m = Math.max(m, X(a) * hx + X(b) * hz); }); const F = foot, up = foot + slope * m; floor = (a, b) => Math.max(up - slope * (X(a) * hx + X(b) * hz), py(a, b)); base = { up, s: slope, hx, hz, n: V3(hx * slope, 1, hz * slope).normalize() }; q = this.h(q.si, q.sj) > floor(q.si, q.sj) + 2 ? this.flood(q.si, q.sj, floor) : null; void F; }
        if (!q) { no(); continue; }
      }
      { let had = 0; this.each(q.n, (a, b) => { if (seen(a, b) === 2) had++; }); if (had) { L[(j - B0) * 512 + i - A0] ||= 1; continue; } } // another way up to what this stroke has already taken
      const slight = q.most < Math.max(2, q.wide * 0.09) || q.vol < 90; this.mark(q.n, slight ? 1 : 2); if (slight) continue; const on = new Map(); this.each(q.n, (a, b, y, c) => on.set(c, y)); const P = (x, z) => (d - n.x * x - n.z * z) / n.y, B = base ? (x, z) => base.up - base.s * (x * base.hx + z * base.hz) : () => foot;
      Object.assign(q, { on, floor, foot, far, steep, n, d, base, fl: steep ? B : (x, z) => Math.max(P(x, z), B(x, z)), nor: steep ? () => UP : (x, z) => P(x, z) > B(x, z) ? n : base ? base.n : UP }); { let c = 0; for (const k of on.keys()) if (q.nor(X(k % N), X(k / N | 0)) !== n) c++; q.low = c / on.size; } out.push(q); if (out.length >= (S.mobile ? 3 : 6)) break;
    }
    return out;
  }

  // --- taking it off ----------------------------------------------------------------------------------
  /** Cut one of them. Goes in steps, one a frame, so that no single picture has to wait for all of it. */
  *cut(q, wait, eye) {
    const S = this.S, T = S.terrain, { on } = q, sub = on.size < 900 && !S.mobile || on.size < 420 ? 2 : 1, x0 = q.x0 - 1, z0 = q.z0 - 1, w = q.x1 - q.x0 + 3, l = q.z1 - q.z0 + 3, H = new Float32Array(w * l), nx = new Float32Array(w * l), nz = new Float32Array(w * l), keys = [...on.keys()];
    for (let j = 0; j < l; j++) for (let i = 0; i < w; i++) { const u = x0 + i, v = z0 + j; H[j * w + i] = on.get(v * N + u) ?? this.h(u, v); const g = v * N + u, h = T.h, a = h[g - 1] - h[g + 1], b = h[g - N] - h[g + N], r = 1 / Math.hypot(a, b, 2 * CELL); nx[j * w + i] = a * r; nz[j * w + i] = b * r; }
    // the skin as it lies, cut where it dips under the floor; and the same net again, laid flat on the floor
    // Each fully covered square contributes twelve vertices per subdivision.
    // Leave space for the extra clipped triangles along the outline.
    const capacity = 12 * sub * sub * (on.size + 2 * (w + l));
    const G = new this.Soup('clod', capacity), rim = [], round = sub > 1 && Math.hypot(X(q.si) - eye.x, X(q.sj) - eye.z) < 90, lerp4 = (A, i, j, f, g) => { const o = j * w + i; return (A[o] * (1 - f) + A[o + 1] * f) * (1 - g) + (A[o + w] * (1 - f) + A[o + w + 1] * f) * g; };
    const { fl, nor: under } = q;
    const put = (p, low) => { const o = G.add(p[0], low ? p[6] : p[1], p[2]), a = G.a; if (low) { const m = under(p[0], p[2]); a[o + 3] = -m.x; a[o + 4] = -m.y; a[o + 5] = -m.z; } else { a[o + 3] = p[3]; a[o + 4] = p[4]; a[o + 5] = p[5]; } a[o + 6] = p[0]; a[o + 7] = low ? p[6] : p[1]; a[o + 8] = p[2]; a[o + 9] = low ? 9 : 0; };
    const mix = (p, r) => { const s = p[1] - p[6], t = r[1] - r[6], u = s / (s - t), m = p.map((v, i) => v + (r[i] - v) * u); m[1] = m[6]; return m; }, tri = (a, b, c) => {
      const A = a[1] > a[6], B = b[1] > b[6], C = c[1] > c[6]; if (!A && !B && !C) return;
      if (A && B && C) {
        // Interior triangles need neither clipping nor a search for rim vertices.
        put(a, 0); put(b, 0); put(c, 0); put(a, 1); put(c, 1); put(b, 1); return;
      }
      const P = []; for (const [p, r, on, no] of [[a, b, A, B], [b, c, B, C], [c, a, C, A]]) { if (on) P.push(p); if (on !== no) { const m = on ? mix(p, r) : mix(r, p); P.push(m); m.e = 1; } }
      for (let k = 1; k + 1 < P.length; k++) { put(P[0], 0); put(P[k], 0); put(P[k + 1], 0); put(P[0], 1); put(P[k + 1], 1); put(P[k], 1); } const e = P.filter(p => p.e); if (e.length === 2) rim.push([e[0][0], e[0][1], e[0][2]], [e[1][0], e[1][1], e[1][2]]);
    }; let had = 0;
    // The nine samples in a subdivided cell belong only to this generator.
    // A rim stores copies, so the next cell can overwrite all nine.
    const grid = Array.from({ length: 9 }, () => new Array(7));
    for (let j = 0; j < l - 1; j++) { for (let i = 0; i < w - 1; i++) {
      const a = (z0 + j) * N + x0 + i; if (!on.has(a) && !on.has(a + 1) && !on.has(a + N) && !on.has(a + N + 1)) continue;
      const at = (p, f, g) => {
        const x = X(x0 + i + f), z = X(z0 + j + g);
        let y = lerp4(H, i, j, f, g);
        if (round && (f % 1 || g % 1)) y += T.round(x, z);
        const a = lerp4(nx, i, j, f, g), b = lerp4(nz, i, j, f, g);
        p[0] = x; p[1] = y; p[2] = z; p[3] = a; p[4] = Math.sqrt(Math.max(0.0001, 1 - a * a - b * b)); p[5] = b; p[6] = fl(x, z);
      };
      for (let v = 0; v < sub; v++) for (let u = 0; u < sub; u++) {
        const f = u / sub, g = v / sub, e = 1 / sub, k = v * 3 + u;
        const A = grid[k], B = grid[k + 1], C = grid[k + 3], D = grid[k + 4];
        if (!u && !v) at(A, f, g);
        if (!v) at(B, f + e, g);
        if (!u) at(C, f, g + e);
        at(D, f + e, g + e);
        tri(A, C, B); tri(B, C, D);
      }
    } if ((had += w) > (S.mobile ? 900 : 2600)) { had = 0; yield; } }
    if (G.n < 12) return null;
    // solid blocks for whatever stands or falls on it
    const solids = [], big = Math.max(w, l), k = clamp(Math.round(big * CELL / 15), 1, 4), step = big > 34 ? 3 : big > 16 ? 2 : 1; for (let v = 0; v < k; v++) for (let u = 0; u < k; u++) { const pts = [], a0 = Math.floor(u * (w - 1) / k), a1 = Math.ceil((u + 1) * (w - 1) / k), b0 = Math.floor(v * (l - 1) / k), b1 = Math.ceil((v + 1) * (l - 1) / k); let thick = 0; for (let j = b0; j <= b1; j++) for (let i = a0; i <= a1; i++) { const y = on.get((z0 + j) * N + x0 + i); if (y === undefined || (i - a0) % step && i !== a1 || (j - b0) % step && j !== b1) continue; const x = X(x0 + i), z = X(z0 + j), f = fl(x, z); thick = Math.max(thick, y - f); pts.push(V3(x, y, z), V3(x, f + 0.02, z)); } if (pts.length > 5 && thick > 0.5) solids.push({ pts, density: RHO }); }
    yield; if (!solids.length) return null; const B = this.b, vol = q.vol, slab = B.raise(G, solids, { name: 'hill', kind: 'hill', surf: 'clod', strength: 6, flammable: false, vol, float: 0.2, stone: true }); slab.home = slab.m.clone(); slab.surf = 'clod'; slab.setEnabled(false); yield; // not yet part of the world
    // the mass, where its middle is, and how hard it is to turn
    { let m = 0; const c = V3(); for (const [k, y] of on) { const x = X(k % N), z = X(k / N | 0), f = fl(x, z), t = Math.max(0.05, y - f); m += t; c.x += x * t; c.z += z * t; c.y += (y + f) / 2 * t; } c.multiplyScalar(1 / m); let xx = 0, yy = 0, zz = 0, xy = 0, xz = 0, yz = 0; for (const [k, y] of on) { const x = X(k % N) - c.x, z = X(k / N | 0) - c.z, f = fl(x + c.x, z + c.z), t = Math.max(0.05, y - f), v = (y + f) / 2 - c.y, h = t * t / 12; xx += t * (v * v + h + z * z); yy += t * (x * x + z * z); zz += t * (x * x + v * v + h); xy -= t * x * v; xz -= t * x * z; yz -= t * v * z; } const s = CELL * CELL * RHO; this.adopt(slab, { m: m * s, c: c.sub(slab.p), I: [xx, xy, xz, xy, yy, yz, xz, yz, zz].map(v => v * s) }); }
    yield;
    // and now, all in one picture: the land goes down to the cut, and the piece is a thing of its own
    if (S.clock.rate <= 0 || slab.gone || !S.stage.has(X(q.x0), X(q.z0), 4) || !S.stage.has(X(q.x1), X(q.z1), 4)) { if (!slab.gone) S.phys.remove(slab); return null; } slab.setEnabled(true); this.rest(slab); slab.draw(); const back = this.lower(q, fl), root = keys.map(k => this.gone.get(k)).find(c => c && !c.undone)?.root;
    const cut = B.keep({ made: [slab], took: [], p: slab.p.clone(), stays: true, hill: true, peak: true, root, back: () => { back(); for (const r of slab.giant.riders) this.alight(r); for (const k of keys) if (this.gone.get(k) === cut) this.gone.delete(k); } }); slab.cutBy = cut; for (const k of keys) this.gone.set(k, cut); q.slab = slab;
    slab.giant.on = q; B.seam.rim(rim, 0, 2.6); S.audio?.at('dig', this.ear(slab.p), 1); S.note('dao'); S.note('landslip'); const c = slab.p; for (let i = 0; i < rim.length; i += Math.max(2, 2 * Math.round(rim.length / 2 / 40))) S.fx.emit(PT.DUST, V3(...rim[i]), V3(rim[i][0] - c.x, 0, rim[i][2] - c.z).normalize().multiplyScalar(1.5).setY(0.4), 2.2, 0.9 + rand()); return slab;
  }
  /** Take the stored land down to the floor of the cut. What the stored points, a metre and a half apart, cannot say, the finer map of dug ground adds. Returns what puts it back. */
  lower(q, fl) {
    const S = this.S, T = S.terrain, E = S.earth, { on } = q, K = [], H = [], was = [], ox = ST.ox, oz = ST.oz, ix0 = (q.x0 - 1 - ST.ox * 16) * 4, iz0 = (q.z0 - 1 - ST.oz * 16) * 4, W = (q.x1 - q.x0 + 2) * 4, L = (q.z1 - q.z0 + 2) * 4, old = new Float32Array(W * L).fill(NaN);
    const cell = (i, j) => { const k = ((j >> 2) + ST.oz * 16) * N + (i >> 2) + ST.ox * 16; return on.has(k) || on.has(k + 1) || on.has(k + N) || on.has(k + N + 1); };
    // Four by four fine cells share the same four stored corners. Count
    // touched cells as we go, to write the rewind record directly at size.
    const active = new Uint8Array(W / 4);
    let count = 0;
    for (let j = 0; j < L; j++) {
      const v = iz0 + j;
      if (!(j & 3)) for (let i = 0; i < W; i += 4) active[i >> 2] = cell(ix0 + i, v);
      if (v < 0 || v >= EN) continue;
      for (let i = 0; i < W; i++) {
        const u = ix0 + i; if (u < 0 || u >= EN || !active[i >> 2]) continue;
        const c = v * EN + u, y = E.base(c) + E.d[c];
        old[j * W + i] = y;
        if (y === y) count++;
      }
    }
    const mine = new Float32Array(count * 3); let pos = 0;
    for (const [k] of on) { K.push(k); was.push(T.h[k]); H.push(fl(X(k % N), X(k / N | 0))); } T.reshape(K, H, S.R, S.tmesh);
    for (let j = 0; j < L; j++) for (let i = 0; i < W; i++) { const y = old[j * W + i]; if (y !== y) continue; const c = (iz0 + j) * EN + ix0 + i, f = fl((ix0 + i + 0.5) * EC + ST.x0, (iz0 + j + 0.5) * EC + ST.z0), t = Math.min(y, f); mine[pos++] = c; mine[pos++] = E.d[c]; mine[pos++] = E.f[c]; E.d[c] = t - E.base(c); E.f[c] = y - f > 0.12 ? Math.max(E.f[c], y - f > 0.7 ? STONE : 170) : E.f[c]; E.mark[c] = 0; }
    const touch = () => { E.any = true; S.R.u.uDug.value = 1; };
    touch();
    for (let k = 0; k < mine.length; k += 3) {
      const i = mine[k], t = ((i >> 11) >> 6) * (EN / 64) + ((i & (EN - 1)) >> 6);
      E.used[t] = 1; E.changedCell(i, t);
    }
    E.upload(1e9);
    return () => { T.reshape(K, was, S.R, S.tmesh); for (let k = mine.length - 3; k >= 0; k -= 3) E.past(mine[k], ox, oz, (d, f, i) => { d[i] = mine[k + 1]; f[i] = mine[k + 2]; }); touch(); };
  }

  // --- what so heavy a thing does ---------------------------------------------------------------------
  /** Give a body the laws of its size. `o` holds its mass, middle and inertia; without it they are asked of the solver. */
  adopt(b, o = null) {
    const P = b.geom.attributes.position, V = P.count, cand = [], area = []; if (!o) { const m = b.rb.mass(), c = b.rb.localCom(), i = b.rb.principalInertia(), f = b.rb.principalInertiaLocalFrame(), R = new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion(f.x, f.y, f.z, f.w))), D = new THREE.Matrix3().set(i.x, 0, 0, 0, i.y, 0, 0, 0, i.z), M = R.clone().multiply(D).multiply(R.clone().transpose()).elements; o = { m, c: V3(c.x, c.y, c.z), I: [M[0], M[3], M[6], M[1], M[4], M[7], M[2], M[5], M[8]] }; }
    // where it can touch: corners, and places spread over its faces
    const st = Math.max(1, Math.floor(V / 900)); for (let i = 0; i < V; i += st) cand.push(P.getX(i), P.getY(i), P.getZ(i)); let sum = 0; for (let t = 0; t + 2 < V; t += 3) { _a.fromBufferAttribute(P, t); _b.fromBufferAttribute(P, t + 1).sub(_a); _c.fromBufferAttribute(P, t + 2).sub(_a); sum += _b.cross(_c).length(); area.push(sum); }
    for (let k = 0, t = 0; k < 500; k++) { const s = (k + 0.5) / 500 * sum; while (area[t] < s) t++; let u = rand(), v = rand(); if (u + v > 1) { u = 1 - u; v = 1 - v; } _a.fromBufferAttribute(P, t * 3); _b.fromBufferAttribute(P, t * 3 + 1).sub(_a); _c.fromBufferAttribute(P, t * 3 + 2).sub(_a); _a.addScaledVector(_b, u).addScaledVector(_c, v); cand.push(_a.x, _a.y, _a.z); }
    const n = cand.length / 3, D = new Float32Array(n).fill(1e9), most = this.S.mobile ? 96 : 150, pts = []; let at = 0, far = 1e9, R = 0; for (let i = 0; i < n; i++) { const r = Math.hypot(cand[i * 3] - o.c.x, cand[i * 3 + 1] - o.c.y, cand[i * 3 + 2] - o.c.z); if (r > R) { R = r; at = i; } }
    while (pts.length < most * 3 && far > 0.6) { const x = cand[at * 3], y = cand[at * 3 + 1], z = cand[at * 3 + 2]; pts.push(x - o.c.x, y - o.c.y, z - o.c.z); far = 0; for (let i = 0; i < n; i++) { const e = (cand[i * 3] - x) ** 2 + (cand[i * 3 + 1] - y) ** 2 + (cand[i * 3 + 2] - z) ** 2; if (e < D[i]) D[i] = e; if (D[i] > far) { far = D[i]; at = i; } } }
    const I = o.I, det = I[0] * (I[4] * I[8] - I[5] * I[7]) - I[1] * (I[3] * I[8] - I[5] * I[6]) + I[2] * (I[3] * I[7] - I[4] * I[6]), J = [I[4] * I[8] - I[5] * I[7], I[2] * I[7] - I[1] * I[8], I[1] * I[5] - I[2] * I[4], I[5] * I[6] - I[3] * I[8], I[0] * I[8] - I[2] * I[6], I[2] * I[3] - I[0] * I[5], I[3] * I[7] - I[4] * I[6], I[1] * I[6] - I[0] * I[7], I[0] * I[4] - I[1] * I[3]].map(v => v / det * o.m); // per unit of mass
    const g = b.giant = { c: o.c.clone(), m: o.m, J, pts: Float32Array.from(pts), R, v: V3(), w: V3(), x: V3(), live: false, still: 0, age: 0, slick: 0, sink: 0.12, riders: [], hits: 0, ploughT: 0 }; for (const c of b.cols) c.setCollisionGroups(STILL); b.deep = 1e4; b.L = Math.max(b.L || 0, R * 1.6); b.strength = 6; b.fixed ||= false; this.list.push(b);
    b.setVel = v => { if (b.gone || !(v.lengthSq() < 1e9)) return; this.wake(b); g.told = true; if (b.held) { g.v.lerp(_v.copy(v).clampLength(0, 16), 0.09); g.w.multiplyScalar(0.96); } else g.v.copy(v).clampLength(0, 45); }; b.spin = k => { if (g.live) g.w.add(_v.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(k * 0.12)); }; b.teleport = (p, q, v) => { b.p.copy(p); if (q) b.q.copy(q); b.rb.setTranslation(b.p, true); b.rb.setRotation(b.q, true); g.x.copy(g.c).applyQuaternion(b.q).add(b.p); if (v) b.setVel(v); };
    b.impulse = v => { const k = v.length() / 260 * 0.16 * clamp(30 / g.R, 0.4, 2); if (!(k > 0.35)) return; this.wake(b); _v.copy(v).normalize(); g.v.addScaledVector(_v, Math.min(9, k)); _w.set(rand() - 0.5, 0, rand() - 0.5).addScaledVector(_v.cross(UP), -0.6); g.w.addScaledVector(_w, Math.min(0.5, k * 0.05)); }; b.onRelease = () => this.wake(b);
    /** What pulls at it while it lies: wind far above a storm's, no weight, a black hole. */
    b.pull = (a, left, wind) => Math.hypot(a.x, Math.max(0, a.y), a.z) + (left < 0.45 ? 9 * (1 - left) : 0) + Math.pow(wind / 46, 2) * 5 * clamp(26 / g.R, 0.35, 1.8);
    const draw = b.draw; b.draw = () => { draw.call(b); for (const r of g.riders) if (r.on) this.carry(b, r); }; return g;
  }
  /** One of them has itself been cut in two. Small pieces are the solver's again. Returns what gives the trees back. */
  halve(b, made, n, d) {
    const g = b.giant, live = !b.fixed, was = g.riders.filter(r => r.on), inv = made.map(m => m.m.clone().invert()), got = []; made.forEach((m, i) => { if (m.L < GIANT) { if (m.fixed) { m.fixed = false; m.rb.setBodyType(RAPIER.RigidBodyType.Dynamic, true); } return; } const k = this.adopt(m); if (g.on && !g.mounted) { k.on = g.on; k.part = { n: n.clone(), d, up: i === 1 }; } this.rest(m); if (live) { this.wake(m); k.v.crossVectors(g.w, _a.subVectors(k.x, g.x)).add(g.v); k.w.copy(g.w); } });
    for (const r of was) { r.on = false; const w = b.m.clone().multiply(r.m), e = w.elements, i = e[12] * n.x + e[13] * n.y + e[14] * n.z > d ? 1 : 0, m = made[i]; if (!m.giant) { if (r.o) r.o.release(); continue; } const c = { ...r, m: inv[i].clone().multiply(w), on: true }; m.giant.riders.push(c); got.push([r, c]); }
    return () => { for (const r of was) r.on = true; for (const [, c] of got) c.on = false; };
  }
  /** What colour the dust is here. */
  hue(x, z) { const b = this.S.terrain.biome(x, z); return b[3] > 0.5 ? 0.99 : b[1] > 0.5 ? 0.85 : 0.35; }
  ear(p) { const c = this.S.R.cam.position, d = c.distanceTo(p); return d > 45 ? c.clone().lerp(p, 45 / d) : p; }
  /** Lie still: as firm as the hill it came from, until something pulls hard enough. */
  rest(b, log = false) { const g = b.giant; g.live = false; g.v.set(0, 0, 0); g.w.set(0, 0, 0); g.still = 0; b.rb.setBodyType(RAPIER.RigidBodyType.Fixed, false); b.fixed = true; b.shake = 0; b.anchor = { p: b.p.clone(), q: b.q.clone() }; b.v.set(0, 0, 0); if (log) this.S.phys.log(() => { if (b.gone || !b.fixed) return; b.fixed = false; b.rb.setBodyType(KIN(), false); }); }
  wake(b) { const g = b.giant; if (g.live || b.gone || !b.enabled) return; if (b.fixed) { const at = b.anchor; b.fixed = false; this.S.phys.log(() => { b.anchor = at; b.refix(); g.live = false; }); } b.rb.setBodyType(KIN(), true); g.live = true; g.still = g.age = g.down = 0; g.hits = 0; g.sink = 0.12; g.x.copy(g.c).applyQuaternion(b.q).add(b.p); if (g.on && !g.mounted) this.mount(b); }
  /** After a cut: a level one stays where it is. A leaning one waits a moment, as if it had not noticed, and then goes. `q` is what it was cut from, if that was the land. */
  go(b, n, d, wait, q) {
    const S = this.S, lean = Math.hypot(n.x, n.z); if (lean < 0.17 || n.y < 0.07) return; const B = q?.low > 0.3 ? q.base?.n : null, m = B || n; let t = -wait;
    S.tasks.push(h => { if (b.gone || b.cutBy?.undone) return false; if (S.clock.rate <= 0 || !b.enabled) return true; if (!b.fixed) return false; t += h * S.fields.timeAt(b.p); if (t < 0) return true; this.wake(b); const g = b.giant; g.slick = 1; g.lie = q || (n.y > 0.2 ? { fl: (x, z) => (d - n.x * x - n.z * z) / n.y, nor: () => n } : null); g.from = g.x.clone(); g.v.set(m.x * m.y, m.y * m.y - 1, m.z * m.y).normalize().multiplyScalar(0.6); S.audio?.at('slip', this.ear(b.p), 1, clamp(1.6 / Math.sqrt(lean), 1.4, 3.6)); return false; });
  }

  /** What stands on it goes where it goes. */
  mount(b) {
    const S = this.S, D = S.destroy, q = b.giant.on, g = b.giant, H = b.m.clone().invert(), inn = (x, z) => q.on.has(AT(z) * N + AT(x)) && !(g.part && (g.part.n.x * x + g.part.n.y * S.terrain.height(x, z) + g.part.n.z * z > g.part.d) !== g.part.up); g.mounted = true; let room = S.mobile ? 22 : 44; const c = b.p, r = Math.hypot(q.x1 - q.x0, q.z1 - q.z0) * CELL / 2 + 3, kin = []; S.veg.near(c.x, c.z, r, t => { if (t.alive && !t.felled && inn(t.x, t.z) && t.y > q.floor(AT(t.x), AT(t.z)) - 0.5) kin.push(t); });
    for (const t of kin) { if (t.type === 'rock') { if (room-- > 0) D.dislodge(t); continue; } if (t.soft) { S.ruin_.mow(t, 0); continue; } if (room-- > 0) { const save = t.m.clone(); D.unseat(t); t.felled = true; S.veg.fallen.add(t); g.riders.push({ t, save, m: H.clone().multiply(t.m), on: true }); } else D.fell(t, V3(rand() - 0.5, 0, rand() - 0.5), 0.6, 0); }
    let built = 60; for (const o of [...S.phys.list]) if (o !== b && o.fixed && o.enabled && !o.giant && o.p.distanceToSquared(c) < r * r * 1.5 && inn(o.p.x, o.p.z) && o.p.y > q.floor(AT(o.p.x), AT(o.p.z)) - 0.5) { if (built-- > 0) g.riders.push({ o, m: H.clone().multiply(new THREE.Matrix4().compose(o.p, o.q, V3(1, 1, 1))), on: true }); else o.release(); }
    S.ruin_.every(w => { if (inn(w.p.x, w.p.z) && Math.abs(w.p.y - S.terrain.height(w.p.x, w.p.z)) > 1) w.fling?.(V3((rand() - 0.5) * 3, 3, (rand() - 0.5) * 3), 'space'); });
  }
  carry(b, r) { if (r.t) { r.t.m.copy(b.m).multiply(r.m); return; } const o = r.o; if (o.gone || !o.enabled || !o.fixed) { r.on = false; return; } _m.copy(b.m).multiply(r.m).decompose(o.p, o.q, _c); o.rb.setTranslation(o.p, false); o.rb.setRotation(o.q, false); o.anchor = { p: o.p.clone(), q: o.q.clone() }; o.draw(); }
  /** Thrown off. */
  shed(b, n) { const S = this.S, D = S.destroy, g = b.giant; for (const r of g.riders) { if (!r.on || !n--) continue; r.on = false; if (r.o) { r.o.release(); continue; } const t = r.t, q = new THREE.Quaternion(), p = V3(); t.m.decompose(p, q, _c); p.add(_a.set(0, t.H / 2, 0).applyQuaternion(q)); if (D.timber.nb > D.timber.cap) { t.gone = true; continue; } const v = _v.crossVectors(g.w, _a.subVectors(p, g.x)).add(g.v).clone(); D.trunk(t, p, q, t.H).setVel(v); D.felled.add(t); D.timber.nb++; S.phys.log(() => { if (t.body && !t.body.gone) S.phys.remove(t.body); t.body = null; r.on = true; }); } }
  /** Back where it grew. */
  alight(r) { if (r.o) { r.on = false; return; } const t = r.t, D = this.S.destroy; if (t.body && !t.body.gone) this.S.phys.remove(t.body); r.on = false; t.body = null; t.felled = false; t.gone = false; t.alive = true; t.m.copy(r.save); D.felled.delete(t); if (!t.col) D.stand(t); }

  // --- moving -----------------------------------------------------------------------------------------
  step(H) {
    if (!this.list.length) return; this.list = this.list.filter(b => !b.gone); for (const b of this.list) {
      const g = b.giant; if (!b.enabled) { g.live = false; continue; } if (b.fixed) { g.live = false; continue; } if (!g.live) { g.live = true; g.still = g.down = 0; } if (b.rb.bodyType() !== KIN()) { if (!g.told) g.v.set(0, 0, 0); g.w.set(0, 0, 0); b.rb.setBodyType(KIN(), true); g.x.copy(g.c).applyQuaternion(b.q).add(b.p); } // after time has been wound back
      g.told = false;
      const ts = this.S.fields.list.length ? Math.max(0.015, this.S.fields.timeAt(g.x)) : 1, k = H > 0.02 ? 2 : 1; b.ts = ts; for (let i = 0; i < k; i++) this.move(b, g, H / k * ts); b.p.copy(g.c).applyQuaternion(b.q).negate().add(g.x); b.rb.setNextKinematicTranslation(b.p); b.rb.setNextKinematicRotation(b.q); b.v.copy(g.v); b.dirty = true; this.wear(b, g, H * ts); }
  }
  /** One small step: what pulls at it, where it touches, and what the ground answers. */
  move(b, g, h) {
    const S = this.S, T = S.terrain, Fd = S.fields, { v, w, x, J, pts } = g, C = this.C ||= [], q = b.q; let n = 0; g.age += h;
    if (!b.held) { let left = 1; _a.set(0, 0, 0); if (Fd.list.length) { left = Fd.accelAt(x, _a); Fd.windAt(x, _w); const s = _w.length(); if (s > 20) { const k = Math.pow(s / 46, 2) * 3.2 * clamp(26 / g.R, 0.35, 1.8) / s; v.addScaledVector(_w, k * h); w.addScaledVector(_b.crossVectors(UP, _w), k * h * 0.5 / g.R); } if (left < 0.45) { w.x += (rand() - 0.5) * h * 0.02; w.z += (rand() - 0.5) * h * 0.02; v.multiplyScalar(Math.exp(-h * 0.35)); w.multiplyScalar(Math.exp(-h * 0.2)); } } v.addScaledVector(_a, h); v.y -= 9.81 * left * h; }
    w.multiplyScalar(Math.exp(-h * 0.22)); const W = w.length(); if (W > 2.2) w.multiplyScalar(2.2 / W); const sp = v.length(); if (sp > 62) v.multiplyScalar(62 / sp);
    // the way things turn: J in the frame of the world
    const e = _m.makeRotationFromQuaternion(q).elements, R = [e[0], e[4], e[8], e[1], e[5], e[9], e[2], e[6], e[10]], K = this.K ||= new Float64Array(9), Q = this.Q ||= new Float64Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) Q[i * 3 + j] = R[i * 3] * J[j] + R[i * 3 + 1] * J[3 + j] + R[i * 3 + 2] * J[6 + j]; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) K[i * 3 + j] = Q[i * 3] * R[j * 3] + Q[i * 3 + 1] * R[j * 3 + 1] + Q[i * 3 + 2] * R[j * 3 + 2];
    const touch = (rx, ry, rz, nx, ny, nz, dep, other) => { const c = C[n] ||= {}; n++; c.rx = rx; c.ry = ry; c.rz = rz; c.nx = nx; c.ny = ny; c.nz = nz; c.d = dep; c.o = other; c.cap = 1e9; c.mu = 0.55; c.j = c.jx = c.jy = c.jz = 0; const ax = ry * nz - rz * ny, ay = rz * nx - rx * nz, az = rx * ny - ry * nx; c.ax = K[0] * ax + K[1] * ay + K[2] * az; c.ay = K[3] * ax + K[4] * ay + K[5] * az; c.az = K[6] * ax + K[7] * ay + K[8] * az; c.k = 1 / (1 + ax * c.ax + ay * c.ay + az * c.az); c.f = 1 / (1 + (rx * rx + ry * ry + rz * rz) * (K[0] + K[4] + K[8]) / 3 * 0.67); };
    const stub = Math.min(7, g.R * 0.24), lie = g.slick > 0 && g.lie; // on its own cut it knows the face it lies on better than the land does
     let low = 1e9, hit = 0, hx = 0, hz = 0, hy = 0; for (let i = 0; i < pts.length; i += 3) {
      const a = pts[i], c = pts[i + 1], d = pts[i + 2], rx = R[0] * a + R[1] * c + R[2] * d, ry = R[3] * a + R[4] * c + R[5] * d, rz = R[6] * a + R[7] * c + R[8] * d, y = x.y + ry, gy = T.height(x.x + rx, x.z + rz), up = y - gy; if (up < low) low = up; if (up > 1 + Math.max(0, -v.y) * h) continue;
      T.normal(x.x + rx, x.z + rz, _n); let own = false; if (lie) { const X0 = x.x + rx, Z0 = x.z + rz; if (Math.abs(gy - lie.fl(X0, Z0)) < 0.7) { own = true; _n.copy(lie.nor(X0, Z0)); } } const dep = -up * _n.y; if (dep < -0.6) continue; touch(rx, ry, rz, _n.x, _n.y, _n.z, dep, null); C[n - 1].mu = own ? 0.02 : g.age > 16 ? 1.4 : 0.75; if (!own && _n.y < 0.62 && up > -stub) C[n - 1].cap = 0.055 * 9.81 * h; if (dep > -0.1) { const s = -((v.x + w.y * rz - w.z * ry) * _n.x + (v.y + w.z * rx - w.x * rz) * _n.y + (v.z + w.x * ry - w.y * rx) * _n.z); if (s > hit) { hit = s; hx = x.x + rx; hy = gy; hz = x.z + rz; } } if (n > 70) break;
    }
    g.low = low; if (this.list.length > 1) hit = Math.max(hit, this.meet(b, g, touch));
    const slick = g.slick > 0, sink = g.sink; if (n) for (let it = 0; it < 7; it++) for (let i = 0; i < n; i++) {
      const c = C[i], ux = v.x + w.y * c.rz - w.z * c.ry, uy = v.y + w.z * c.rx - w.x * c.rz, uz = v.z + w.x * c.ry - w.y * c.rx, un = ux * c.nx + uy * c.ny + uz * c.nz, want = c.d > sink ? Math.min((c.d - sink) * 3, 2.4) : (c.d < 0 ? c.d / h : 0); let dj = (want - un) * c.k; const j0 = c.j; c.j = Math.min(c.cap, Math.max(0, j0 + dj)); dj = c.j - j0; v.x += dj * c.nx; v.y += dj * c.ny; v.z += dj * c.nz; w.x += dj * c.ax; w.y += dj * c.ay; w.z += dj * c.az;
      if (c.j <= 0) continue; const vx = v.x + w.y * c.rz - w.z * c.ry, vy = v.y + w.z * c.rx - w.x * c.rz, vz = v.z + w.x * c.ry - w.y * c.rx, vn = vx * c.nx + vy * c.ny + vz * c.nz; let tx = c.jx - (vx - vn * c.nx) * c.f, ty = c.jy - (vy - vn * c.ny) * c.f, tz = c.jz - (vz - vn * c.nz) * c.f; const l = Math.hypot(tx, ty, tz), top = c.mu * c.j; if (l > top) { const s = top / l; tx *= s; ty *= s; tz *= s; } const dx = tx - c.jx, dy = ty - c.jy, dz = tz - c.jz; c.jx = tx; c.jy = ty; c.jz = tz; v.x += dx; v.y += dy; v.z += dz; const px = c.ry * dz - c.rz * dy, py = c.rz * dx - c.rx * dz, pz = c.rx * dy - c.ry * dx; w.x += K[0] * px + K[1] * py + K[2] * pz; w.y += K[3] * px + K[4] * py + K[5] * pz; w.z += K[6] * px + K[7] * py + K[8] * pz;
    }
    if (g.live) for (let i = 0; i < n; i++) { const c = C[i]; if (c.cap < 1e8 && c.j > c.cap * 0.95 && c.d > 0.3) { const B = g.bites ||= []; if (B.length < 24) B.push(x.x + c.rx, x.y + c.ry, x.z + c.rz); } }
    // Rock that size grinds what it touches to gravel, and that takes the swing out of it: the longer it has been down, the more.
    if (n > 1 && !slick && !b.held) { g.down = (g.down || 0) + h; const k = 0.3 + Math.min(1.5, g.down * 0.3); w.multiplyScalar(Math.exp(-h * k * 1.2)); v.multiplyScalar(Math.exp(-h * k * 0.4)); }
    x.addScaledVector(v, h); const l = w.length(); if (l > 1e-5) { _q.setFromAxisAngle(_a.copy(w).multiplyScalar(1 / l), l * h); q.premultiply(_q).normalize(); }
    if (slick) { if (g.from && x.distanceTo(g.from) > g.R * 0.75 || g.age > 9) { g.slick = 0; const a = g.age; this.S.phys.log(() => { g.slick = 1; g.age = Math.min(a, 8); g.hits = 0; }); } } if (hit > 4.5 && !(slick && g.age < 0.5)) this.slam(b, g, hx, hy, hz, hit); g.n = n;
    const lax = slick ? 0.316 : 0.316 + clamp((g.down || 0) - 5, 0, 8) * 0.15, quiet = v.lengthSq() < lax * lax && w.lengthSq() < lax * lax * 0.008 && n > 2; // wedged, after a while, is as good as lying
    g.still = quiet ? g.still + h : 0; if (quiet && g.still > 0.25) { v.multiplyScalar(0.8); w.multiplyScalar(0.8); } if (g.still > 0.6 && !b.held) { b.p.copy(g.c).applyQuaternion(q).negate().add(x); b.rb.setTranslation(b.p, false); b.rb.setRotation(b.q, false); this.rest(b, true); b.draw(); }
  }
  /** The faces of a body's solids, in its own frame: per solid its box and then a plane (normal, distance) for each face. Asking the solver for each corner instead costs a hundred times as much. */
  faces(b) {
    if (b.giant.faces) return b.giant.faces; const L = []; for (const c of b.cols) {
      const s = c.shape, v = s.vertices, F = [], box = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; if (!v) { const h = s.halfExtents; if (!h) continue; box[0] = -h.x; box[1] = -h.y; box[2] = -h.z; box[3] = h.x; box[4] = h.y; box[5] = h.z; F.push(1, 0, 0, h.x, -1, 0, 0, h.x, 0, 1, 0, h.y, 0, -1, 0, h.y, 0, 0, 1, h.z, 0, 0, -1, h.z); L.push({ F: Float32Array.from(F), box }); continue; }
      const mid = V3(); for (let i = 0; i < v.length; i += 3) for (let k = 0; k < 3; k++) { box[k] = Math.min(box[k], v[i + k]); box[k + 3] = Math.max(box[k + 3], v[i + k]); mid.setComponent(k, mid.getComponent(k) + v[i + k] * 3 / v.length); }
      const t = hull(v); for (let i = 0; i < t.length; i += 3) { _a.fromArray(v, t[i] * 3); _b.fromArray(v, t[i + 1] * 3).sub(_a); _c.fromArray(v, t[i + 2] * 3).sub(_a); _n.crossVectors(_b, _c); const l = _n.length(); if (l < 1e-4) continue; _n.multiplyScalar(1 / l); let d = _n.dot(_a); if (_n.dot(mid) > d) { _n.negate(); d = -d; } let twin = false; for (let k = 0; k < F.length && !twin; k += 4) twin = F[k] * _n.x + F[k + 1] * _n.y + F[k + 2] * _n.z > 0.998 && Math.abs(F[k + 3] - d) < 0.1; if (!twin) F.push(_n.x, _n.y, _n.z, d); } if (F.length > 12) L.push({ F: Float32Array.from(F), box });
    } return b.giant.faces = L;
  }
  /** The nearest way out for a point in a body's own frame: how deep it is, with the normal in _n; 0 if it is outside. A face that only parts one solid from the next is no way out. */
  depth(L, x, y, z) {
    for (const { F, box } of L) {
      if (x < box[0] || y < box[1] || z < box[2] || x > box[3] || y > box[4] || z > box[5]) continue; let best = 1e9, at = -1, second = 1e9, at2 = -1, out = false; for (let i = 0; i < F.length; i += 4) { const e = F[i + 3] - F[i] * x - F[i + 1] * y - F[i + 2] * z; if (e <= 0) { out = true; break; } if (e < best) { second = best; at2 = at; best = e; at = i; } else if (e < second) { second = e; at2 = i; } } if (out) continue;
      if (L.length > 1) for (let k = 0; k < 2 && at >= 0; k++) { const e = best + 0.15, u = x + F[at] * e, v = y + F[at + 1] * e, w = z + F[at + 2] * e; if (!L.some(o => o.F !== F && within(o, u, v, w))) break; best = second; at = at2; second = 1e9; at2 = -1; }
      if (at < 0) return 0; _n.set(F[at], F[at + 1], F[at + 2]); return best;
    } return 0;
  }
  /** Where two of them touch: the corners of each inside the other. */
  meet(b, g, touch) {
    let hit = 0; for (const o of this.list) {
      if (o === b || !o.enabled || o.gone) continue; const k = o.giant; if (!k.live) k.x.copy(k.c).applyQuaternion(o.q).add(o.p); if (k.x.distanceToSquared(g.x) > (k.R + g.R) ** 2) continue; let left = 26; const side = (A, a, B, B0, sg) => {
        const L = this.faces(B0), P = A.pts, r2 = B.R * B.R; _q.copy(B0.q).conjugate(); for (let i = 0; i < P.length && left; i += 3) {
          _p.set(P[i], P[i + 1], P[i + 2]).applyQuaternion(a.q).add(A.x); if (_p.distanceToSquared(B.x) > r2) continue; _r.copy(_p).applyQuaternion(_q); _c.copy(B.x).applyQuaternion(_q); const d = this.depth(L, _r.x - _c.x + B.c.x, _r.y - _c.y + B.c.y, _r.z - _c.z + B.c.z); if (d < 1e-4 || d > 6) continue;
          _n.applyQuaternion(B0.q).multiplyScalar(sg); _r.subVectors(_p, g.x); left--; touch(_r.x, _r.y, _r.z, _n.x, _n.y, _n.z, Math.min(d, 1.5), o); const s = -(_v.crossVectors(g.w, _r).add(g.v).dot(_n)); if (s > hit) hit = s * 0.6;
        }
      }; side(g, b, k, o, 1); side(k, o, g, b, -1); if (!k.live && hit > 7 && k.m < g.m * 4) { this.wake(o); k.v.copy(g.v).multiplyScalar(0.25 * Math.min(1, g.m / k.m)); }
    } return hit;
  }
  /** It comes down. The harder, the deeper it beds itself, and the further off it is felt. */
  slam(b, g, x, y, z, s) {
    const S = this.S, T = S.terrain, M = S.magic, t = S.clock.t; g.sink = Math.min(0.9, Math.max(g.sink, 0.1 + s * 0.035)); if (t < (g.next || 0)) return; g.next = t + 0.35; g.hits++; const p = V3(x, y, z), k = clamp(s / 24) * clamp(g.R / 24, 0.35, 1.4), far = p.distanceTo(S.R.cam.position), wet = T.depth(x, z) > 0.4;
    M.shake = Math.max(M.shake, Math.min(1.5, k * 1.7 * smooth(420, 30, far) + 0.1)); S.audio?.at('quake', this.ear(p), clamp(0.4 + k), clamp(k)); if (far < 200) S.ui?.buzz?.(k > 0.5 ? [60, 30, 120] : 40); if (g.hits < 9) { const r = clamp(g.R * 0.16 * (0.5 + k), 1.4, 7); if (wet) { S.splash(p, Math.min(9, r * 1.6), 6); S.globes?.burst(p, 8, 1.4, 12); } else { S.earth.crater(x, z, r, clamp(r * 0.24 * (0.5 + k), 0.25, 1.6), { lip: 0.25 }); S.earth.scar(x, z, r * 2.6); } }
    // the air under it has to go somewhere: a wall of dust rolls out from beneath, and stands for a while over the trees
    if (!wet) { const n = Math.round((S.mobile ? 36 : 64) * (0.4 + k)), big = Math.min(17, 1.5 + far * 0.13) * (0.5 + 0.6 * k), hue = this.hue(x, z), foot = []; for (let i = 0; i < g.pts.length; i += 3) { _a.set(g.pts[i], g.pts[i + 1], g.pts[i + 2]).applyQuaternion(b.q).add(g.x); if (_a.y - T.height(_a.x, _a.z) < 3 + g.R * 0.08) foot.push(_a.x, _a.z); }
      for (let i = 0; i < n; i++) { const q = foot.length ? Math.floor(rand() * foot.length / 2) * 2 : 0, X0 = foot[q] ?? x, Z0 = foot[q + 1] ?? z, u = V3(X0 - g.x.x, 0, Z0 - g.x.z).normalize(), up = rand(); S.fx.emit(PT.DUST, V3(X0 + u.x * 2, T.height(X0, Z0) + 1 + big * 0.3 + rand() * 7 * k, Z0 + u.z * 2), u.multiplyScalar((10 + 30 * k) * (0.35 + rand() * 0.65)).setY((6 + 30 * k) * up), 4 + rand() * 4.5, big * (0.5 + rand() * 0.6), 1 + (hue > 0.9 ? 0.95 : hue * rand())); } }
    S.fx.burst(PT.CHIP, p, Math.round(12 + 26 * k), { r: 2 + 3 * k, speed: 7 + 9 * k, up: 6 * k + 2, life: 2.4, size: 0.18 + 0.2 * k, hue: 0.9 });
    if (k > 0.2) { S.fields.add(F.BLAST, V3(x, y + 2, z), clamp(g.R * 2.2, 14, 70), 9 + 22 * k, { param: 46, life: 1.1, fadeIn: 0.02, fadeOut: 0.5 }); this.shed(b, 99); S.ruin_.every(c => { const d = c.p.distanceTo(p); if (d < g.R * 0.8 + 3) c.fling?.(V3().subVectors(c.p, p).setY(0).normalize().multiplyScalar(5 + 6 * k).add(V3(0, 5, 0)), 'blast'); else if (d < 140) c.scare?.(p, 3); }); S.note('landfall'); }
  }
  /** While it moves: what stands in its way goes down before it, and what stands on it holds on for as long as it can. */
  wear(b, g, h) {
    if (!g.live) return; const S = this.S, T = S.terrain, sp = g.v.length() + g.w.length() * g.R * 0.5; _a.set(0, 1, 0).applyQuaternion(b.q); if (g.riders.length && (_a.y < 0.86 || g.w.length() > 0.5) && rand() < h * 14) this.shed(b, 2); if ((g.ploughT -= h) > 0) return; g.ploughT = 0.1;
    // it never closes over the one who cut it: he is carried out of its way
    const P = S.player; if (P.p.distanceToSquared(g.x) < (g.R + 3) ** 2 && !P.fly) { const at = V3(P.p.x, P.p.y + 1, P.p.z); if (b.cols.some(c => c.containsPoint(at))) { const out = V3(P.p.x - g.x.x, 0, P.p.z - g.x.z).normalize(), to = V3(); let d = 2; for (; d < g.R * 2 + 4; d += 2) if (!b.cols.some(c => c.containsPoint(to.copy(at).addScaledVector(out, d)))) break; to.copy(P.p).addScaledVector(out, d + 1.5); to.y = Math.max(P.p.y, T.height(to.x, to.z) + 0.3); P.teleport(to); P.v.addScaledVector(out, 9); P.v.y += 5; S.fx.burst(PT.VOID, V3(to.x, to.y + 1, to.z), 30, { r: 0.6, speed: 5, life: 0.7, size: 0.05 }); S.audio?.at('slip', P.p, 0.9); } }
    // rock that stands in the way of so much weight gives: it is crushed down to where the piece passes
    if (g.bites?.length) { const B = g.bites, k = S.mobile ? 3 : 6; for (let i = 0; i < k && B.length; i++) { const j = Math.floor(rand() * B.length / 3) * 3, [x, y, z] = B.splice(j, 3), w = clamp(g.R * 0.10, 1.6, 4.5), up = T.height(x, z) - y; if (up < 0.2) continue; S.earth.bite(x, z, w, Math.min(up + 0.5, 3.2)); const o = V3(x, y + up, z), a = V3(g.v.x, 0, g.v.z).multiplyScalar(0.6); for (let q = 0; q < 5; q++) S.fx.emit(q < 3 ? PT.CHIP : PT.DUST, o.clone().add(V3((rand() - 0.5) * w, rand(), (rand() - 0.5) * w)), a.clone().add(V3((rand() - 0.5) * 7, 3 + rand() * 6, (rand() - 0.5) * 7)), 2.4, q < 3 ? 0.2 + rand() * 0.4 : 1.6 + rand() * 2); if (!i && rand() < 0.5) S.audio?.at('stone', this.ear(o), 0.8); } B.length = 0; }
    if (sp < 1) return; const at = [], e = _m.makeRotationFromQuaternion(b.q).elements; for (let i = 0; i < g.pts.length; i += 3) { const a = g.pts[i], c = g.pts[i + 1], d = g.pts[i + 2]; at.push(g.x.x + e[0] * a + e[4] * c + e[8] * d, g.x.y + e[1] * a + e[5] * c + e[9] * d, g.x.z + e[2] * a + e[6] * c + e[10] * d); }
    let k = S.mobile ? 6 : 10; const dir = V3(g.v.x, 0, g.v.z); if (dir.lengthSq() < 1) dir.set(rand() - 0.5, 0, rand() - 0.5); S.veg.near(g.x.x, g.x.z, g.R + 2, t => { if (!k || !t.alive || t.felled || t.elder) return; let near = 1e9, y = 1e9; for (let i = 0; i < at.length; i += 3) { const d = (at[i] - t.x) ** 2 + (at[i + 2] - t.z) ** 2; if (d < 42 && at[i + 1] < y) { y = at[i + 1]; near = d; } } const H = t.type === 'rock' ? t.s : t.H * 0.8; if (near > 1e8 || y > t.y + H || y < t.y - 25) return; if (t.soft) { S.ruin_.mow(t, 0); return; } k--; _b.set(t.x - g.x.x, 0, t.z - g.x.z); const mid = _b.length() < g.R * 0.55; if (t.type === 'rock') { S.destroy.dislodge(t); return; } if (mid && y < t.y + H * 0.5) this.crush(t); else S.destroy.fell(t, _b.normalize().multiplyScalar(1.2).add(dir.normalize()).normalize().clone(), Math.min(6, 1 + sp * 0.25), 0); });
    S.phys.near(g.x, g.R + 1, o => { if (o === b || o.giant || !o.fixed || o.strength > 1e6 || g.riders.some(r => r.o === o)) return; for (let i = 0; i < at.length; i += 3) if ((at[i] - o.p.x) ** 2 + (at[i + 1] - o.p.y) ** 2 + (at[i + 2] - o.p.z) ** 2 < 12) { o.release(); return; } });
    if (g.low < 0.5) for (let i = 0; i < 3; i++) { const j = Math.floor(rand() * at.length / 3) * 3, X0 = at[j], Z0 = at[j + 2], y = T.height(X0, Z0); if (at[j + 1] - y < 1.5) S.fx.emit(PT.DUST, V3(X0, y + 0.4, Z0), V3(g.v.x * 0.3 + (rand() - 0.5) * 3, 0.8 + rand() * 2, g.v.z * 0.3 + (rand() - 0.5) * 3), 3, (1.4 + rand() * 2) * clamp(g.R / 22, 0.6, 1.8), this.hue(X0, Z0)); } S.magic.shake = Math.max(S.magic.shake, Math.min(0.3, sp * 0.02 * smooth(200, 20, g.x.distanceTo(S.focus)))); if (g.low < 0.5 && (g.rumble = (g.rumble || 0) - 0.1) < 0) { g.rumble = 0.55; S.audio?.at('dig', this.ear(b.p), clamp(sp * 0.12, 0.2, 1)); }
  }
  /** Under so much stone a tree is simply gone. */
  crush(t) { const S = this.S, D = S.destroy; D.unseat(t); const save = t.m.clone(); t.felled = true; t.gone = true; t.alive = false; S.veg.fallen.add(t); S.fx.burst(PT.LEAF, V3(t.x, t.y + t.H * 0.5, t.z), 12, { r: t.H * 0.25, speed: 6, up: 3, life: 5, size: 0.16, hue: t.hue }); S.fx.burst(PT.CHIP, V3(t.x, t.y + 1, t.z), 5, { r: 0.6, speed: 5, up: 3, life: 1.6, size: 0.09 }); const back = () => { t.felled = false; t.gone = false; t.alive = true; t.m.copy(save); if (!t.col) D.stand(t); }; S.phys.log(back); D.regrow.push({ t, at: S.clock.t + 470, save }); }
}
const _m = new THREE.Matrix4(); void lerp;
const within = ({ F, box }, x, y, z) => { if (x < box[0] || y < box[1] || z < box[2] || x > box[3] || y > box[4] || z > box[5]) return false; for (let i = 0; i < F.length; i += 4) if (F[i] * x + F[i + 1] * y + F[i + 2] * z >= F[i + 3]) return false; return true; };
/** The triangles round a handful of points, one point added after another: what faces it goes, and the rim that is left is joined to it. */
export function hull(v) {
  const n = v.length / 3, X = i => v[i * 3], Y = i => v[i * 3 + 1], Z = i => v[i * 3 + 2], T = [], face = (a, b, c) => { const ux = X(b) - X(a), uy = Y(b) - Y(a), uz = Z(b) - Z(a), wx = X(c) - X(a), wy = Y(c) - Y(a), wz = Z(c) - Z(a); let x = uy * wz - uz * wy, y = uz * wx - ux * wz, z = ux * wy - uy * wx; const l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l; return { a, b, c, x, y, z, d: x * X(a) + y * Y(a) + z * Z(a) }; }, over = (f, i) => f.x * X(i) + f.y * Y(i) + f.z * Z(i) - f.d;
  // four points that span the most room
  let a = 0, b = 0, c = 0, d = 0, m = -1; for (let i = 0; i < n; i++) if (X(i) < X(a)) a = i; for (let i = 0; i < n; i++) { const e = (X(i) - X(a)) ** 2 + (Y(i) - Y(a)) ** 2 + (Z(i) - Z(a)) ** 2; if (e > m) { m = e; b = i; } } m = -1; for (let i = 0; i < n; i++) { const ux = X(b) - X(a), uy = Y(b) - Y(a), uz = Z(b) - Z(a), wx = X(i) - X(a), wy = Y(i) - Y(a), wz = Z(i) - Z(a), e = Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx); if (e > m) { m = e; c = i; } } const f0 = face(a, b, c); m = -1; for (let i = 0; i < n; i++) { const e = Math.abs(over(f0, i)); if (e > m) { m = e; d = i; } } if (m < 1e-3) return [];
  if (over(f0, d) > 0) [b, c] = [c, b]; let L = [face(a, b, c), face(a, d, b), face(b, d, c), face(c, d, a)];
  // Directed edges are unique integer pairs. Preserve insertion order as
  // opposite edges cancel, and compact the surviving faces in their old order.
  const rim = new Set(), edge = (p, q) => {
    if (!rim.delete(q * n + p)) rim.add(p * n + q);
  };
  for (let i = 0; i < n; i++) {
    if (i === a || i === b || i === c || i === d) continue;
    let kept = 0;
    for (let j = 0; j < L.length; j++) {
      const f = L[j];
      if (over(f, i) > 1e-4) { edge(f.a, f.b); edge(f.b, f.c); edge(f.c, f.a); }
      else L[kept++] = f;
    }
    if (kept === L.length) continue;
    L.length = kept;
    for (const key of rim) {
      const p = Math.floor(key / n);
      L.push(face(p, key - p * n, i));
    }
    rim.clear();
  }
  for (const f of L) T.push(f.a, f.b, f.c); return T;
}
