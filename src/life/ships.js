// Ships under sail between the islands, and the smacks that fish nearer in. Each is one body afloat on the same water as
// everything else, with a hand on the tiller: it goes where its course lies while it can, and where wind, wave or magus send it when it can't.
import * as THREE from 'three';
import { V3, clamp, rand, rng, wrapAngle, TAU } from '../core/util.js';
import { PT } from '../render/particles.js';
import { coast } from '../world/shape.js';
import { Hands } from './hands.js';

const fw = V3(), up = V3(), _p = V3(), _e = new THREE.Euler(), FLEET = { ship: [5, 4.4, 5.5, 70, [420, 1300, 280, 1300], 7.4], smack: [7, 3.1, 2.6, 26, [330, 780, 215, 640], 4] }; // how many, how fast, how deep, how far off the shore, where, and to the bow
export class Ships {
  constructor(sim) {
    this.S = sim; this.list = []; const R = this.r = rng(77); for (const [kind, [n, speed, deep, off, at, bow]] of Object.entries(FLEET)) for (let i = 0; i < n; i++) { const s = { kind, speed: speed * (0.85 + R() * 0.3), deep, off, at, bow, to: null, gone: 0, seed: R() }; const p = this.spot(s); if (!p) continue; s.to = this.next(s, p) || p; s.yaw = Math.atan2(s.to.x - p.x, s.to.z - p.z); this.launch(s, p); this.list.push(s); }
    this.hands = new Hands(this);
    // the wake: foam laid on the water behind each of them
    const g = this.g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); this.a = new THREE.InstancedBufferAttribute(new Float32Array(this.list.length * 4), 4).setUsage(THREE.DynamicDrawUsage); this.b = new THREE.InstancedBufferAttribute(new Float32Array(this.list.length * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute('iA', this.a); g.setAttribute('iB', this.b); g.instanceCount = 0;
    this.wake = sim.R.addFx(g, sim.R.fx({
      name: 'wake', attrs: 'in vec4 iA,iB;', vary: 'V vec2 vQ; flat V vec4 vB;', 
      vert: /* glsl */`float t=position.y, w=mix(.75,3.3,sqrt(t))*iB.y, l=t*iB.x; vec2 f=vec2(sin(iA.w),cos(iA.w)); vQ=vec2(position.x,t); vB=iB; wpos=iA.xyz+vec3(-f.x*l+f.y*position.x*w,.12,-f.y*l-f.x*position.x*w);`,
      frag: /* glsl */`float x=abs(vQ.x), n=vnoise(vW.xz*1.3)*.55+vnoise(vW.xz*3.7+3.)*.45, arm=smoothstep(.34,.0,abs(x-.74)), mid=smoothstep(.5,.0,x)*smoothstep(.45,.0,vQ.y); float a=max(arm*(1.-vQ.y),mid*1.1)*smoothstep(.0,.04,vQ.y)*smoothstep(1.,.55,vQ.y); a=smoothstep(.16,.62,a*(.45+n))*vB.z*smoothstep(1.,.86,x); if(a<.01) discard; vec3 c=vec3(.80,.90,.93)*(uAmbSky*.8+uKeyCol*.30); vec4 f=fogAt(vW); o=vec4(mix(c,f.rgb,f.a),1.)*a*.8;`,
    }), { order: 4 }); this.wake.visible = false;
  }
  free(s, x, z) { return coast(x, z) > s.off && this.S.terrain.depth(x, z) > s.deep; }
  spot(s) { const [x0, x1, z0, z1] = s.at; for (let i = 0; i < 90; i++) { const x = x0 + (x1 - x0) * this.r(), z = z0 + (z1 - z0) * this.r(); if (this.free(s, x, z) && this.list.every(o => Math.hypot(o.b.p.x - x, o.b.p.z - z) > 60)) return V3(x, 0, z); } return null; }
  /** Somewhere it can sail to in a straight line. */
  next(s, p) { let best = null, bd = 0; for (let k = 0; k < 14; k++) { const [x0, x1, z0, z1] = s.at, x = x0 + (x1 - x0) * rand(), z = z0 + (z1 - z0) * rand(), l = Math.hypot(x - p.x, z - p.z); if (l < 90 || l < bd || !this.free(s, x, z)) continue; const n = Math.ceil(l / 14); let ok = true; for (let i = 1; i < n && ok; i++) ok = this.free(s, p.x + (x - p.x) * i / n, p.z + (z - p.z) * i / n); if (ok && Math.abs(wrapAngle(Math.atan2(x - p.x, z - p.z) - (s.yaw ?? 0))) < (k < 9 ? 1.9 : 4)) { best = V3(x, 0, z); bd = l; } } return best; }
  launch(s, p) { const S = this.S, y = S.terrain.waterLevel(p.x, p.z) + (s.kind === 'ship' ? 0.95 : 0.5); s.b = S.props.spawn(s.kind, V3(p.x, y, p.z), { ry: s.yaw - Math.PI / 2, props: { keep: true, tint: s.seed } }); s.gone = 0; }
  foam(s, n, D, sp, wl, dt) { if (D > 1700) return n; const p = s.b.p, f = fw.set(1, 0, 0).applyQuaternion(s.b.q), A = this.a.array, B = this.b.array, m = n * 4, big = s.kind === 'ship' ? 1 : 0.55; s.foamy = (s.foamy || 0) + (clamp((sp - 0.8) / 2.5) - (s.foamy || 0)) * Math.min(1, dt * 0.8); A[m] = p.x + f.x * s.bow * 0.75; A[m + 1] = wl; A[m + 2] = p.z + f.z * s.bow * 0.75; A[m + 3] = Math.atan2(f.x, f.z); B[m] = 52 * big * (1 + clamp((D - 150) / 500)); B[m + 1] = 2.1 * big * (1 + clamp((D - 150) / 500)); B[m + 2] = s.foamy; B[m + 3] = s.seed; return n + 1; }
  /** Off the stage nothing has weight: out there it simply holds its course, and has its weight back when the stage comes to it. */
  beyond(s, dt, live) {
    const S = this.S, b = s.b, p = b.p; if (b.enabled) { b.enabled = false; b.away = true; b.rb.setEnabled(false); } if (!live) return; const h = Math.min(dt, 0.2); s.yaw ??= 0; if (!s.to || (s.look = (s.look || 0) - h) < 0) { s.look = 2; if (!s.to || Math.hypot(s.to.x - p.x, s.to.z - p.z) < 30) s.to = this.next(s, p) || s.to; }
    if (s.to) s.yaw += clamp(wrapAngle(Math.atan2(s.to.x - p.x, s.to.z - p.z) - s.yaw) * 0.4, -0.13, 0.13) * h; const x = Math.sin(s.yaw), z = Math.cos(s.yaw), a = S.clock.t * 0.7 + s.seed * 9; p.x += x * s.speed * h; p.z += z * s.speed * h; p.y = S.terrain.waterLevel(p.x, p.z) + (s.kind === 'ship' ? 0.95 : 0.5); b.q.setFromEuler(_e.set(0.055 + Math.sin(a) * 0.04, s.yaw - Math.PI / 2, Math.sin(a * 0.8) * 0.025, 'YXZ')); b.v.set(x * s.speed, 0, z * s.speed); b.draw();
    if (S.phys.under(p.x, p.z)) { b.rb.setTranslation(p, false); b.rb.setRotation(b.q, false); b.enabled = true; b.away = false; b.rb.setEnabled(true); b.setVel(b.v); }
  }
  tick(dt) {
    const S = this.S, T = S.terrain, live = S.clock.rate > 0 && dt > 0; let n = 0;
    for (const s of this.list) {
      const b = s.b; if (!b.gone && (b.away || b.enabled && !S.phys.under(b.p.x, b.p.z))) { this.beyond(s, dt, live); n = this.foam(s, n, b.p.distanceTo(S.focus), s.speed, S.terrain.waterLevel(b.p.x, b.p.z), dt); continue; } if (b.gone || !b.enabled) { if (live && !s.gone) s.gone = S.clock.t; if (live && S.clock.t - s.gone > 200) { const p = this.spot(s); if (p && p.distanceTo(S.focus) > 500) { if (!b.gone) S.phys.remove(b); s.to = null; s.yaw = rand() * TAU; this.launch(s, p); } else s.gone += 20; } continue; }
      s.gone = 0; const p = b.p, f = fw.set(1, 0, 0).applyQuaternion(b.q), u = up.set(0, 1, 0).applyQuaternion(b.q), wl = T.waterLevel(p.x, p.z), afloat = wl > -50 && p.y < wl + 3 && !b.held && !b.fixed, fit = afloat && u.y > 0.55 && b.ts > 0.3 && b.burn < 0.6, D = p.distanceTo(S.focus), v = b.v, sp = v.x * f.x + v.z * f.z;
      if (live && fit) {
        const calls = S.fields.list.length && D < 260 ? S.fields.windAt(p, _p).length() : 0, h = Math.min(dt, 0.05); s.yaw = Math.atan2(f.x, f.z); if (!s.to || (s.look = (s.look || 0) - h) < 0) { s.look = 2; if (!s.to || Math.hypot(s.to.x - p.x, s.to.z - p.z) < 30) s.to = this.next(s, p) || s.to; }
        const w = b.rb.angvel(), lv = b.rb.linvel(), t = S.clock.t + s.seed * 50, g = s.to ? wrapAngle(Math.atan2(s.to.x - p.x, s.to.z - p.z) - s.yaw) : 0, big = s.kind === 'ship' ? 1 : 1.5, turn = clamp(g * 0.4, -0.13, 0.13) * big, heel = 0.055 * big + turn * 0.4, a = S.clock.t * 0.7 * big + s.seed * 9;
        if (calls < 12) { // the keel rights it, the swell rocks it, and it leans away from the wind; a storm raised against it does as it likes
          const side = V3(-f.z, 0, f.x), roll = u.x * side.x + u.z * side.z - heel - Math.sin(a) * 0.045, pitch = f.y - Math.sin(a * 0.8 + 1) * 0.03, k = 1 - Math.exp(-h * 1.6), wx = w.x * f.x + w.z * f.z, wz = w.x * side.x + w.z * side.z, rx = wx - (roll * 0.9 + wx) * k, rz = wz - (pitch * 0.9 + wz) * k;
          b.rb.setAngvel({ x: f.x * rx + side.x * rz, y: w.y + (turn - w.y) * k, z: f.z * rx + side.z * rz }, true);
          const want = s.speed * (0.92 + 0.08 * Math.sin(t * 0.4)) * (Math.abs(g) > 1.4 ? 0.55 : 1), nv = sp + (want - sp) * (1 - Math.exp(-h * 2.2)), sl = Math.exp(-h * 1.2), hx = Math.hypot(f.x, f.z) || 1, X = f.x / hx, Z = f.z / hx; b.rb.setLinvel({ x: X * nv + (lv.x - X * sp) * sl, y: lv.y * Math.exp(-h * 0.8), z: Z * nv + (lv.z - Z * sp) * sl }, true);
        }
        if (D < 130 && sp > 1 && rand() < h * 24) { const k = rand() < 0.5 ? 1 : -1; _p.set(p.x + f.x * s.bow * 0.9 - f.z * k * 0.5, wl + 0.15, p.z + f.z * s.bow * 0.9 + f.x * k * 0.5); S.fx.emit(PT.SPLASH, _p, V3(-f.z * k * 1.6 + f.x * sp * 0.6, 1.1 + rand() * 1.3, f.x * k * 1.6 + f.z * sp * 0.6), 0.9, 0.09, 0.3); if (rand() < 0.2) S.water.splash(_p, 0.9, 0.35); }
      }
      if (afloat) n = this.foam(s, n, D, sp, wl, dt);
    }
    this.hands.tick(dt); this.g.instanceCount = n; this.wake.visible = n > 0; this.a.needsUpdate = this.b.needsUpdate = true;
  }
}
