// What hangs and flies between the wearer and the land when they are high up: torn wisps of cloud, and a skein of cranes.
import * as THREE from 'three';
import { V3, TAU, clamp } from '../core/util.js';

const CELL = 300, MOST = 12, BIRDS = 13;
const hash = (x, z, k) => { let h = Math.imul(x * 374761393 + z * 668265263 + k * 982451653 | 0, 1274126177); h ^= h >>> 13; h = Math.imul(h, 1103515245); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
export class Aloft {
  constructor(R, terrain) {
    this.R = R; this.T = terrain; this.k = 0; this.home = null;
    // wisps
    const g = this.g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4).setUsage(THREE.DynamicDrawUsage); this.b = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute('iA', this.a); g.setAttribute('iB', this.b); g.instanceCount = 0;
    this.wisps = R.addFx(g, R.fx({
      name: 'wisps', attrs: 'in vec4 iA,iB;', vuni: 'uniform vec3 uKeyDir;', vary: 'V vec2 vQ; flat V vec4 vB; V vec2 vS;', fns: 'float puff(vec2 q,vec4 b){ vec2 p=q*vec2(2.3,1.7)+b.x*37.+vec2(uTime*.012,0.); float n=vnoise(p)*.55+vnoise(p*2.3+7.)*.28+vnoise(p*5.1+3.)*.17; return (n-.5)*1.9+.24-.86*dot(q,q); }',
      vert: /* glsl */`
        vec3 c=iA.xyz, f=normalize(c-uCam), s=normalize(cross(f,abs(f.y)>.98?vec3(0,0,1):vec3(0,1,0))), u=cross(s,f); vQ=position.xy; vB=iB; float a=iB.x*1.2-.6; s=s*cos(a)+u*sin(a); u=cross(s,f);
        wpos=c+(s*position.x*1.5+u*position.y)*iA.w; vS=vec2(dot(uKeyDir,s),dot(uKeyDir,u));`,
      frag: /* glsl */`
        float d=puff(vQ,vB); if(d<=0.) discard; float a=smoothstep(0.,.55,d)*.66*vB.w*smoothstep(26.,120.,vZ)*smoothstep(0.,26.,sz-vZ); if(a<.004) discard;
        float lit=sat(.55+(d-puff(vQ+vS*.16,vB))*2.6); vec3 c=uAmbSky*1.15+uKeyCol*(.10+.30*lit)*mix(1.,.3,uStorm); c=mix(c,vec3(dot(c,vec3(.3,.55,.15))),.55)*1.05; vec4 f=fogAt(vW); c=mix(c,f.rgb,f.a*.7); o=vec4(c,1.)*a;`,
    }), { order: 6 }); this.wisps.visible = false;
    // cranes: a body and two wings of two joints each
    const pos = [], idx = [], quad = (...p) => { const o = pos.length / 3; for (const q of p) pos.push(...q); idx.push(o, o + 1, o + 2, o, o + 2, o + 3); };
    quad([0, 0, 0.95], [0.09, 0, 0.1], [0, 0, -0.62], [-0.09, 0, 0.1]); for (const s of [-1, 1]) { quad([0, 0, 0.26], [s * 0.55, 0, 0.32], [s * 0.55, 0, -0.06], [0, 0, -0.2]); quad([s * 0.55, 0, 0.32], [s * 1.25, 0, 0.12], [s * 1.18, 0, -0.06], [s * 0.55, 0, -0.06]); }
    const q = new THREE.InstancedBufferGeometry(), at = []; q.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); q.setIndex(idx); for (let i = 0; i < BIRDS; i++) { const k = i + 1 >> 1, s = i % 2 ? 1 : -1; at.push(s * k * 2.7 * (s > 0 ? 1 : 0.92) + hash(i, 1, 1) * 0.7, hash(i, 2, 1) * 1.4, -k * 2.5 - hash(i, 3, 1) * 0.8, hash(i, 4, 1)); }
    q.setAttribute('iA', new THREE.InstancedBufferAttribute(new Float32Array(at), 4)); q.instanceCount = BIRDS; this.u = { uFlock: { value: new THREE.Vector4() }, uBeat: { value: new THREE.Vector4() } };
    this.birds = R.addFx(q, R.fx({
      name: 'cranes', attrs: 'in vec4 iA;', vary: 'V vec3 vC; V float vA;', vuni: 'uniform vec4 uFlock,uBeat;', uniforms: this.u,
      vert: /* glsl */`
        float t=uBeat.x*(5.2+iA.w*.7)+iA.w*6.28-iA.z*.35, glide=smoothstep(.55,.8,vnoise(vec2(uBeat.x*.23+iA.w*3.,iA.w*9.))), up=sin(t)*mix(.62,.06,glide)+.14, w=abs(position.x); vec3 p=position; p.y+=up*min(w,.55)+(up*.5+cos(t)*mix(.5,.03,glide))*max(w-.55,0.); p*=1.15;
        p+=iA.xyz+vec3(sin(uBeat.x*.5+iA.w*20.)*.5,sin(uBeat.x*.7+iA.w*31.)*.4,sin(uBeat.x*.4+iA.w*11.)*.6); float c=cos(uFlock.w), s=sin(uFlock.w); wpos=uFlock.xyz+vec3(p.x*c+p.z*s,p.y+uBeat.z*p.x,-p.x*s+p.z*c);
        vC=mix(vec3(.92,.93,.90),vec3(.07,.07,.09),smoothstep(.88,1.02,w))*(.8+.2*cos(t)*step(.1,w)); vA=uBeat.y;`,
      frag: 'vec3 c=vC*(uAmbSky*.8+uKeyCol*.34); vec4 f=fogAt(vW); o=vec4(mix(c,f.rgb,f.a),1.)*vA*smoothstep(3.,9.,vZ);',
    }), { order: 5 }); this.birds.visible = false; this.p = V3();
  }
  update(cam, t, dt) {
    const T = this.T, up = cam.y - T.height(cam.x, cam.z), k = this.k += (clamp((up - 80) / 90) - this.k) * Math.min(1, dt * 1.5), on = k > 0.01; this.wisps.visible = on; this.birds.visible = on; if (!on) { this.home = null; return; }
    const dx = t * 2.2, X = Math.floor((cam.x - dx) / CELL), Z = Math.floor(cam.z / CELL); let n = 0;
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const a = X + i, b = Z + j, h = hash(a, b, 1); if (h < 0.42 || n >= MOST) continue; const x = (a + 0.15 + 0.7 * hash(a, b, 2)) * CELL + dx, z = (b + 0.15 + 0.7 * hash(a, b, 3)) * CELL, r = 34 + 46 * hash(a, b, 4), y = Math.max(T.height(x, z), 0) + 70 + r * 0.6 + 60 * hash(a, b, 5), d = Math.hypot(x - cam.x, z - cam.z); if (!this.R.sees(x, y, z, r * 1.8)) continue;
      this.a.array.set([x, y, z, r], n * 4); this.b.array.set([hash(a, b, 6), 0, 0, k * clamp((CELL * 1.9 - d) / 160)], n++ * 4); }
    this.g.instanceCount = n; this.wisps.visible = n > 0; this.a.needsUpdate = this.b.needsUpdate = true;
    const o = this.home ||= cam.clone(); o.lerp(cam, Math.min(1, dt * 0.35)); const w = t * 0.085, r = 78, x = o.x + Math.cos(w) * r, z = o.z + Math.sin(w) * r, floor = Math.max(T.height(x, z), 0) + 34, y = Math.max(floor, o.y - 62 + Math.sin(t * 0.11) * 9);
    this.u.uFlock.value.set(x, y, z, Math.atan2(-Math.sin(w), Math.cos(w))); this.u.uBeat.value.set(t % 7200, k, 0.16, 0);
  }
}
