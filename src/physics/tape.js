// Memory without a limit. The last seconds are kept in full; older samples thin out in proportion to
// their age, so an hour of history costs barely more than a minute of it.
const FINE = 18;
export class Tape {
  constructor() { this.s = []; this.next = null; this.still = 0; this.cap = 320; this.o = []; }
  clear() { this.s.length = 0; this.next = null; this.still = 0; }
  /** Remember the values v at time t. Something at rest adds nothing. */
  push(t, v) {
    const s = this.s, L = s[s.length - 1]; this.next = null;
    if (L) { let same = true; for (let i = 0; i < v.length; i++) if (L[i + 1] !== v[i]) { same = false; break; } if (same) { this.still = t; return; } if (this.still > L[0] + 0.15) { const end = L.slice(); end[0] = this.still; s.push(end); } }
    this.still = 0;
    // Rigid bodies record eight values. Store their sample in one allocation.
    s.push(v.length === 8 ? [t, v[0], v[1], v[2], v[3], v[4], v[5], v[6], v[7]] : [t, ...v]);
    if (s.length > this.cap) this.thin(t);
  }
  thin(now) {
    const s = this.s;
    let count = 1;
    for (let i = 1; i < s.length; i++) {
      const e = s[i], age = now - e[0];
      if (age < FINE || e[0] - s[count - 1][0] >= (age - FINE) * 0.03 + 0.1) s[count++] = e;
    }
    s.length = count; this.cap = count + 240;
  }
  /** The values at time t, blended between samples; everything later is forgotten. */
  back(t) {
    const s = this.s; this.still = 0; while (s.length > 1 && s[s.length - 1][0] > t) this.next = s.pop(); const a = s[s.length - 1]; if (!a) return null; const b = this.next, o = this.o, n = a.length - 1;
    const k = b && b[0] > a[0] && t > a[0] ? Math.min(1, (t - a[0]) / (b[0] - a[0])) : 0; for (let i = 0; i < n; i++) o[i] = k ? a[i + 1] + (b[i + 1] - a[i + 1]) * k : a[i + 1]; return o;
  }
}
