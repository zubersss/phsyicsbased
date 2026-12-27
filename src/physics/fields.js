// Force fields: the heart of the game.
//
// Every power is expressed as a handful of analytic fields. The same maths runs twice: here on the
// CPU (rigid bodies, creatures, cloth, clouds, fire) and in GLSL (grass, trees, particles, rain,
// water), so a tornado that lifts a cart also bends the grass under it and drags the rain sideways.
import * as THREE from 'three';
import { clamp, smooth, V3, noise2 } from '../core/util.js';

export const F = { JET: 1, GUST: 2, VORTEX: 3, WELL: 4, LIFT: 5, TIME: 6, BLAST: 7, CRUSH: 8, DOME: 9 };
/** How many extra g a weight of w really presses with. Past ten it grows slowly, or nothing would hold together. */
export const press = w => w <= 1 ? 0 : w < 10 ? w - 1 : 9 + 7.5 * Math.log10(w / 10);
export const MAX_FIELDS = 10;

const q = V3(), t0v = V3();

export class Fields {
  constructor(clock) {
    this.clock = clock;
    this.list = [];
    this.airFields = []; this.gravityFields = []; this.timeFields = []; this.hazards = [];
    this.wind = V3(2.2, 0, 1.1);          // prevailing wind, m/s
    this.windTarget = V3(2.2, 0, 1.1);
    this.windOff = new THREE.Vector2();   // integral of the wind, so gust fronts travel smoothly
    const v4 = () => Array.from({ length: MAX_FIELDS }, () => new THREE.Vector4());
    this.uniforms = {
      uFn: { value: 0 }, uFp: { value: v4() }, uFd: { value: v4() }, uFi: { value: v4() },
      uWind: { value: this.wind }, uWindOff: { value: this.windOff },
    };
  }
  /** A field's type stays fixed. Keep live references in casting order so each body
   *  samples only the fields that can affect the quantity it asks for. */
  group() {
    const air = this.airFields, gravity = this.gravityFields, time = this.timeFields, hazards = this.hazards;
    air.length = gravity.length = time.length = hazards.length = 0;
    for (const f of this.list) {
      const t = f.type;
      if (t === F.TIME) time.push(f);
      else if (t !== F.WELL && t !== F.LIFT) air.push(f);
      if (t === F.WELL || t === F.LIFT || t === F.CRUSH) gravity.push(f);
      if (t === F.VORTEX || t === F.WELL || t === F.BLAST || t === F.DOME || t === F.LIFT) hazards.push(f);
    }
  }
  /** type, centre, radius, strength; dir/param/life/onStep/onEnd are optional. */
  add(type, p, r, s, o = {}) {
    const f = { type, p: p.clone(), r, s, d: (o.d || V3(0, 1, 0)).clone(), param: o.param || 0, life: o.life ?? Infinity, age: 0, t0: this.clock.v, k: 0, fadeIn: o.fadeIn ?? 0.15, fadeOut: o.fadeOut ?? 0.4, dead: false, ...o.extra };
    if (this.list.length >= MAX_FIELDS) { const i = this.list.findIndex(g => g.type === F.GUST || g.type === F.BLAST); this.list.splice(Math.max(0, i), 1); }
    this.list.push(f); this.group();
    return f;
  }
  end(f) { if (f) f.life = Math.min(f.life, f.age + f.fadeOut); }
  update(dt) {
    this.wind.lerp(this.windTarget, 1 - Math.exp(-dt * 0.8));
    this.windOff.x += this.wind.x * dt * this.clock.rate; this.windOff.y += this.wind.z * dt * this.clock.rate;
    const real = dt, held = this.list.some(f => f.type === F.TIME); // a wind, a tornado, a black hole or a blast that time has been stopped round waits like everything else
    for (const f of this.list) {
      dt = held && f.type !== F.TIME ? real * this.timeAt(f.p) : real; f.age += dt;
      f.k = clamp(f.age / f.fadeIn) * (f.life === Infinity ? 1 : clamp((f.life - f.age) / f.fadeOut));
      if (f.type === F.GUST) { f.p.addScaledVector(f.d, dt * (f.speed || 26)); f.param = Math.min(f.age * (f.speed || 26), 42 + f.r * 2); } // param: how far the air it has set moving trails behind
      if (dt < real * 0.3) { f.saved = (f.saved || 0) + dt; if (f.saved > real * 0.6) { f.onStep?.(f, f.saved); f.saved = 0; } } else f.onStep?.(f, dt);
      if (f.age >= f.life) { f.dead = true; f.onEnd?.(f); }
    }
    this.list = this.list.filter(f => !f.dead); this.group();
    const u = this.uniforms; u.uFn.value = Math.min(MAX_FIELDS, this.list.length);
    for (let i = 0; i < u.uFn.value; i++) {
      const f = this.list[i];
      u.uFp.value[i].set(f.p.x, f.p.y, f.p.z, f.r);
      u.uFd.value[i].set(f.d.x, f.d.y, f.d.z, f.type === F.TIME ? f.k : f.s * f.k);
      u.uFi.value[i].set(f.type, f.age, f.type === F.TIME ? f.s : f.param, f.t0);
    }
  }
  /** Air velocity at p. */
  windAt(p, out, base = 1, calm = false) {
    const g = noise2((p.x - this.windOff.x) * 0.045, (p.z - this.windOff.y) * 0.045) * 0.5 + 0.5;
    out.copy(this.wind).multiplyScalar(base * (0.35 + 1.3 * g * g));
    for (const f of this.airFields) {
      if (calm && f.type === F.DOME) continue;
      q.copy(p).sub(f.p); const s = f.s * f.k, R = f.r;
      if (f.type === F.JET) {
        const a = q.dot(f.d); if (a < -1 || a > R) continue;
        const r2 = q.addScaledVector(f.d, -a).lengthSq(), w = 1.2 + Math.max(a, 0) * (f.param || 0.22);
        out.addScaledVector(f.d, s * Math.exp(-r2 / (w * w)) * smooth(-1, 1, a) * smooth(R, R * 0.5, a));
      } else if (f.type === F.GUST) {
        const l2 = q.lengthSq(), a = -q.dot(f.d); let e = Math.exp(-2 * l2 / (R * R));
        if (a > 0 && a < f.param) e = Math.max(e, Math.exp(-1.7 * (l2 - a * a) / (R * R)) * smooth(1, 0.45, a / f.param) * (0.17 + 0.09 * Math.sin(a * 0.42 - f.age * 11)));
        out.addScaledVector(f.d, s * e);
      } else if (f.type === F.VORTEX) {
        if (Math.abs(q.x) > R * 4 || Math.abs(q.z) > R * 4) continue;
        const r = Math.hypot(q.x, q.z); if (r > R * 4) continue;
        const h = clamp(q.y / Math.max(f.param, 1)), c = R * (0.22 + 0.78 * h), over = Math.max(r - c, 0) / (R * 0.9), e = s * Math.exp(-over * over) * smooth(1.25, 0.9, q.y / Math.max(f.param, 1)), inv = 1 / Math.max(r, 0.4);
        out.x += e * (-q.z * inv - q.x * inv * 0.42); out.z += e * (q.x * inv - q.z * inv * 0.42);
        out.y += e * 0.75 * Math.exp(-(r * r) / (c * c * 1.6));
      } else if (f.type === F.BLAST) {
        const r = Math.max(q.length(), 0.3), sh = (r - f.age * f.param) / 3;
        if (r < R * 2) out.addScaledVector(q, s * Math.exp(-sh * sh) / (r * (1 + r * 0.09)));
      } else if (f.type === F.CRUSH) {
        if (!(q.y < f.param) || Math.abs(q.x) >= R || Math.abs(q.z) >= R) continue;
        const r = Math.hypot(q.x, q.z); if (r < R) out.y -= s * smooth(R, R * 0.6, r);
      } else if (f.type === F.DOME) {
        const r = q.length(); if (r > R) continue; const e = s * smooth(R, R * 0.86, r) * (0.72 + 0.5 * noise2(p.x * 0.05 - f.age * 1.7 * f.d.x, p.z * 0.05 - f.age * 1.7 * f.d.z));
        if (f.param) { const inv = 1 / Math.max(Math.hypot(q.x, q.z), 1); out.x += e * (-q.z * inv - q.x * inv * 0.3); out.z += e * (q.x * inv - q.z * inv * 0.3); out.y += e * 0.12; } else out.addScaledVector(f.d, e);
      }
    }
    return out;
  }
  /** Extra acceleration at p (gravity wells, weightless zones). Returns how much normal gravity remains. */
  accelAt(p, out, wearer = false) {
    out.set(0, 0, 0); let g = 1;
    for (const f of this.gravityFields) {
      if (wearer && f.type === F.LIFT && f.param > 1) continue;
      if (f.type === F.WELL) {
        q.copy(f.p).sub(p); const r = q.length(); if (r > f.r) continue;
        const w = f.s * f.k * smooth(f.r, f.r * 0.5, r) / (0.35 + r * 0.09); if (wearer) { out.addScaledVector(q.multiplyScalar(1 / Math.max(r, 0.5)), Math.min(5, w * 0.05)); continue; }
        out.addScaledVector(q.multiplyScalar(1 / Math.max(r, 0.5)), w * smooth(0, 1.2, r));
        g = Math.min(g, 1 - 0.92 * smooth(f.r, f.r * 0.45, r) * f.k);
      } else if (f.type === F.LIFT) {
        q.copy(p).sub(f.p); const r = q.length(); if (r > f.r) continue;
        const k = f.k * smooth(f.r, f.r * 0.86, r), w = f.param; if (w > 1) out.y -= k * 9.81 * press(w); else { g *= 1 - k * (1 - w); out.y += k * 2.6 * (1 - w) ** 3 * clamp((f.p.y + Math.min(f.r * 0.3, 15) - p.y) * 0.4, -1, 1); }
      } else if (f.type === F.CRUSH) {
        const x = p.x - f.p.x, z = p.z - f.p.z;
        if (Math.abs(x) >= f.r || Math.abs(z) >= f.r) continue;
        const r = Math.hypot(x, z); if (r < f.r) out.y -= f.s * f.k * smooth(f.r, f.r * 0.6, r);
      }
    }
    return g;
  }
  /** Local rate of time at p: 1 is normal, 0 is stasis. */
  timeAt(p) {
    let s = 1;
    for (const f of this.timeFields) {
      const r = p.distanceTo(f.p); if (r < f.r) s *= 1 + (f.s - 1) * f.k * smooth(f.r, f.r * 0.96, r);
    }
    return s;
  }
  /** Strongest violent wind at p, ignoring the weather. Creatures use it to decide when to panic. */
  dangerAt(p) {
    let m = 0;
    for (const f of this.hazards) {
      if (f.type === F.VORTEX) { m = Math.max(m, f.k * smooth(f.r * 7, f.r * 2, Math.hypot(p.x - f.p.x, p.z - f.p.z))); continue; }
      const r = p.distanceTo(f.p);
      if (f.type === F.WELL) m = Math.max(m, f.k * smooth(f.r * 1.6, f.r * 0.8, r));
      else if (f.type === F.BLAST) m = Math.max(m, f.k * smooth(f.r * 2.4, f.r, r));
      else if (f.type === F.DOME || f.type === F.LIFT && f.param > 2) m = Math.max(m, f.k * smooth(f.r * 1.25, f.r, r));
    }
    return m;
  }
  sourceOfDanger(p) {
    let best = null, d = 1e9;
    for (const f of this.hazards) if (f.type !== F.LIFT || f.param > 2) { const r = p.distanceTo(f.p); if (r < d) { d = r; best = f; } }
    return best && t0v.copy(best.p);
  }
}

export const FIELDS_GLSL = /* glsl */`
#define NF ${MAX_FIELDS}
uniform int uFn;
uniform vec4 uFp[NF], uFd[NF], uFi[NF];
uniform vec3 uWind;
uniform vec2 uWindOff;
vec3 windAt(vec3 p){
  float g=vnoise((p.xz-uWindOff)*.045);
  vec3 w=uWind*(.35+1.3*g*g);
  for(int i=0;i<uFn;i++){
    int t=int(uFi[i].x+.5); if(t==4||t==5||t==6) continue;
    vec3 q=p-uFp[i].xyz, d=uFd[i].xyz; float R=uFp[i].w, s=uFd[i].w, P=uFi[i].z;
    if(t==1){ float a=dot(q,d); q-=d*a; float k=1.2+max(a,0.)*(P>0.?P:.22); w+=d*(s*exp(-dot(q,q)/(k*k))*smoothstep(-1.,1.,a)*smoothstep(R,R*.5,a)); }
    else if(t==2){ float l2=dot(q,q), a=-dot(q,d), e=exp(-2.*l2/(R*R)); if(a>0.&&a<P) e=max(e,exp(-1.7*(l2-a*a)/(R*R))*smoothstep(1.,.45,a/P)*(.17+.09*sin(a*.42-uFi[i].y*11.))); w+=d*(s*e); }
    else if(t==3){ float r=length(q.xz), h=clamp(q.y/max(P,1.),0.,1.), c=R*(.22+.78*h), o=max(r-c,0.)/(R*.9);
      float e=s*exp(-o*o)*smoothstep(1.25,.9,q.y/max(P,1.)), iv=1./max(r,.4);
      w.xz+=e*(vec2(-q.z,q.x)*iv-q.xz*iv*.42); w.y+=e*.75*exp(-r*r/(c*c*1.6)); }
    else if(t==7){ float r=max(length(q),.3), sh=(r-uFi[i].y*P)/3.; w+=q*(s*exp(-sh*sh)/(r*(1.+r*.09)))*step(r,R*2.); }
    else if(t==8) w.y-=s*smoothstep(R,R*.6,length(q.xz))*step(q.y,P);
    else if(t==9){ float r=length(q); if(r<R){ float e=s*smoothstep(R,R*.86,r)*(.47+.5*vnoise(p.xz*.05-uFi[i].y*1.7*d.xz)); if(P>.5){ float iv=1./max(length(q.xz),1.); w.xz+=e*(vec2(-q.z,q.x)*iv-q.xz*iv*.3); w.y+=e*.12; } else w+=d*e; } }
  }
  return w;
}
vec4 accelAt(vec3 p){ // xyz extra acceleration, w remaining share of normal gravity
  vec4 o=vec4(0,0,0,1);
  for(int i=0;i<uFn;i++){
    int t=int(uFi[i].x+.5); float R=uFp[i].w, s=uFd[i].w; vec3 q=uFp[i].xyz-p; float r=length(q);
    if(t==4&&r<R){ o.xyz+=q/max(r,.5)*(s*smoothstep(R,R*.5,r)/(.35+r*.09)*smoothstep(0.,1.2,r)); o.w=min(o.w,1.-.92*smoothstep(R,R*.45,r)); }
    else if(t==5&&r<R){ float k=s*smoothstep(R,R*.86,r), w=uFi[i].z; if(w>1.) o.y-=k*9.81*(w<10.?w-1.:9.+3.257*log(w*.1)); else { float l=1.-w; o.w*=1.-k*l; o.y+=k*2.6*l*l*l*clamp((uFp[i].y+min(R*.3,15.)-p.y)*.4,-1.,1.); } }
    else if(t==8) o.y-=s*smoothstep(R,R*.6,length(q.xz));
  }
  return o;
}
// Local clock: inside a stasis bubble time crawls from the moment the bubble opened.
float timeAt(vec3 p){
  float T=uTime;
  for(int i=0;i<uFn;i++) if(uFi[i].x>5.5&&uFi[i].x<6.5){
    float k=uFd[i].w*smoothstep(uFp[i].w,uFp[i].w*.96,distance(p,uFp[i].xyz));
    T=mix(T,uFi[i].w+(T-uFi[i].w)*uFi[i].z,k);
  }
  return T;
}
float timeRateAt(vec3 p){
  float s=1.;
  for(int i=0;i<uFn;i++) if(uFi[i].x>5.5&&uFi[i].x<6.5) s*=mix(1.,uFi[i].z,uFd[i].w*smoothstep(uFp[i].w,uFp[i].w*.96,distance(p,uFp[i].xyz)));
  return s;
}
`;
