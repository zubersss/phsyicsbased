// A village at night, seen from the air. The lamps that light the walls are few and only burn near the wearer, so
// from high up every window, street lamp and ship's lantern is a small warm glow of its own, with some of it on the
// grass around. Up close they give way to the real ones.
import * as THREE from 'three';
import { smooth, clamp } from '../core/util.js';

const MOST = 150;
export class Hearths {
  constructor(sim) {
    this.S = sim; const g = this.g = new THREE.InstancedBufferGeometry(), dyn = n => { const a = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); return a; };
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); this.a = dyn('iA'); this.b = dyn('iB'); g.instanceCount = 0;
    this.m = sim.R.addFx(g, sim.R.fx({
      name: 'hearths', soft: false, blend: 'add', attrs: 'in vec4 iA,iB;', vary: 'V vec2 vQ; flat V vec4 vC;',
      vert: /* glsl */`
        float d=distance(iA.xyz,uCam), far=smoothstep(45.,130.,d), s=max(iA.w,d*.0085); vQ=position.xy; vec3 X=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]), Y=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]);
        float fl=.86+.14*sin(uTime*(2.+3.*iB.w)+iB.w*90.)*sin(uTime*1.7+iB.w*40.); vC=vec4(iB.rgb*far*fl,d); wpos=iA.xyz+(X*position.x+Y*position.y)*s;`,
      frag: 'if(vZ>sz+7.) discard; float r2=dot(vQ,vQ); if(r2>1.) discard; float e=1.-r2; o=vec4(vC.rgb*(1.-.8*fogAt(vW).a)*(e*e*e*.13+exp(-r2*60.)*2.),0.);',
    }), { order: 21 }); this.m.visible = false;
  }
  tick() {
    const S = this.S, v = S.village, c = S.R.cam.position, k = smooth(0.12, 0.6, S.sky.night), on = k > 0.01 && c.y - S.terrain.height(c.x, c.z) > 25; this.m.visible = on; if (!on) return;
    let n = 0; const put = (x, y, z, s, r, g, b, w) => { if (n >= MOST || Math.abs(x - c.x) > 1500 || Math.abs(z - c.z) > 1500) return; this.a.setXYZW(n, x, y, z, s); this.b.setXYZW(n, r * k, g * k, b * k, w); n++; };
    const late = S.sky.hour > 22.5 || S.sky.hour < 5 ? 0.35 : 1; // most people are asleep by then, and leave one candle
    v.houses.forEach((h, i) => { if (h.fell || h.x === undefined) return; const y = h.inside ? h.inside.y : S.terrain.height(h.x, h.z), sn = Math.sin(h.ry || 0), cs = Math.cos(h.ry || 0); for (let j = 0; j < 4; j++) { const w = (i * 0.37 + j * 0.618) % 1, u = (i * 0.71 + j * 0.29) % 1; if (w > late * 0.8 && j !== i % 4) continue; const e = 0.35 + 0.65 * u, a = (j & 1 ? 3.9 : -3.9) * (0.5 + 0.5 * w), b = (j & 2 ? 2.9 : -2.9) * (0.35 + 0.65 * u); put(h.x + a * cs + b * sn, y + 1.6, h.z - a * sn + b * cs, 3 + 4 * u, 1.35 * e, (0.56 + 0.16 * w) * e, (0.16 + 0.12 * w) * e, w); } });
    for (const l of v.sites.lamps) { if (!l.lit || !l.fixed) continue; const q = l.p || l; put(q.x, (q.y ?? S.terrain.height(q.x, q.z)) + 2.4, q.z, 6.5, 1.6, 0.86, 0.38, (q.x * 0.13 + q.z * 0.07) % 1); }
    if (S.ships) for (const s of S.ships.list) if (!s.gone) { const p = s.b ? s.b.p : s.at; if (p) put(p.x, clamp(p.y, -4, 4) + 5, p.z, 7, 1.7, 0.80, 0.30, s.seed % 1); }
    this.g.instanceCount = n; this.a.needsUpdate = this.b.needsUpdate = true;
  }
}
