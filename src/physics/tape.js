// Memory without a limit. The last seconds are kept in full; older samples thin out in proportion to
// their age, so an hour of history costs barely more than a minute of it.
const FINE = 18;
export class Tape {
  constructor() { this.s = []; this.next = null; this.still = 0; this.cap = 320; this.o = []; }
  clear() { this.s.length = 0; this.next = null; this.still = 0; }
  /** Remember the values v at time t. Something at rest adds nothing. */
  push(t, v) {
    const s = this.s, L = s[s.length - 1]; this.next = null;
    if (L) { let same = true; for (let i = 0; i < v.length; i++) if (L[i + 1] !== v[i]) { same = false; break; } if (same) { this.still = t; return; } if (this.still > L[0] + 0.15) s.push([this.still, ...L.slice(1)]); }
    this.still = 0; s.push([t, ...v]); if (s.length > this.cap) this.thin(t);
  }
  thin(now) { const o = [this.s[0]]; for (let i = 1; i < this.s.length; i++) { const e = this.s[i], age = now - e[0]; if (age < FINE || e[0] - o[o.length - 1][0] >= (age - FINE) * 0.03 + 0.1) o.push(e); } this.s = o; this.cap = o.length + 240; }
  /** The values at time t, blended between samples; everything later is forgotten. */
  back(t) {
    const s = this.s; this.still = 0; while (s.length > 1 && s[s.length - 1][0] > t) this.next = s.pop(); const a = s[s.length - 1]; if (!a) return null; const b = this.next, o = this.o, n = a.length - 1;
    const k = b && b[0] > a[0] && t > a[0] ? Math.min(1, (t - a[0]) / (b[0] - a[0])) : 0; for (let i = 0; i < n; i++) o[i] = k ? a[i + 1] + (b[i + 1] - a[i + 1]) * k : a[i + 1]; return o;
  }
}
