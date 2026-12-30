// Footprints. Where the ground takes a mark, in snow, in sand and on bare earth, whoever walks there leaves one, and
// weather and time fill it in again. Each is drawn onto whatever its small box holds, all of them in one call.
import * as THREE from 'three';
import { clamp, smooth } from '../core/util.js';

const LAST = [0, 34, 0, 95]; // how long a print stays, by country; a meadow and a moss spring back at once
export class Prints {
  constructor(sim) {
    this.sim = sim; const n = this.n = sim.mobile ? 90 : 200, src = new THREE.BoxGeometry(2, 2, 2), g = this.g = new THREE.InstancedBufferGeometry(); g.index = src.index; g.setAttribute('position', src.attributes.position); const dyn = k => { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a); return a; }; this.a = dyn('iA'); this.b = dyn('iB'); g.instanceCount = 0; this.list = [];
    this.mesh = sim.R.addFx(g, sim.R.fx({
      name: 'print', soft: false, side: THREE.BackSide, attrs: 'in vec4 iA,iB;', vary: 'flat V vec4 vA; flat V vec4 vB;', vert: 'wpos=iA.xyz+position*vec3(iB.x*1.5,.30,iB.x*1.5); vA=iA; vB=iB;',
      frag: /* glsl */`
        vec3 P=uCam+(vW-uCam)*(sz/vZ); vec2 d=P.xz-vA.xz; float cs=cos(vA.w), sn=sin(vA.w); vec2 q=vec2(d.x*sn+d.y*cs,d.x*cs-d.y*sn)/vB.x; if(max(abs(q.x),abs(q.y))>1.4||abs(P.y-landAt(P.xz).r)>.16) discard;
        float ed=(vnoise(P.xz*31.)-.5)*.22, sole=length(vec2((q.x-.34)/.62,q.y/.40)), heel=length(vec2((q.x+.60)/.36,q.y/.31)), r=min(sole,heel)+ed; float in1=smoothstep(1.06,.78,r), rim=exp(-pow((r-1.20)/.17,2.));
        vec2 kd=normalize(uKeyDir.xz+1e-4); float s=dot(normalize(d+1e-4),kd)*smoothstep(.1,.6,r), sh=sunShadow(P,vec3(0.,1.,0.))*cloudShade(P); vec3 base=vB.z>2.5?S(214.,226.,244.):vB.z>.5&&vB.z<1.5?S(196.,124.,76.):S(108.,82.,62.);
        vec3 deep=base*(uAmbSky*(.62+.2*r)+uKeyCol*.34*sh*smoothstep(.1,-.8,s)*max(uKeyDir.y,0.)), up=base*(uAmbSky*1.02+uKeyCol*sh*(.36-.26*s)*max(uKeyDir.y,.12)); float al=max(in1*.80,rim*.55)*vB.y; vec3 c=mix(up,deep,in1/(in1+rim+1e-3)); vec4 f=fogAt(P); o=vec4(mix(c,f.rgb,f.a),1.)*al;`,
    }), { order: -19 }); this.mesh.visible = false;
  }
  /** A foot comes down at p, pointing along yaw. */
  put(p, yaw, size = 0.15) {
    const S = this.sim, T = S.terrain, m = T.biomeId(p.x, p.z), snow = m === 3 || S.ground.get(S.ground.snow, p.x, p.z) > 0.4, dusty = m === 1 && T.pathDist(p.x, p.z) < 2.2 || S.earth.bare?.(p.x, p.z) > 0.3, k = snow ? 3 : dusty ? 1 : T.pathDist(p.x, p.z) < 1.3 ? 0 : -1; if (k < 0 || T.depth(p.x, p.z) > -0.05) return;
    const y = T.height(p.x, p.z); if (Math.abs(p.y - y) > 0.4) return; if (this.list.length >= this.n) this.list.shift(); this.list.push({ x: p.x, y, z: p.z, yaw, size, k, t: S.clock.t, life: snow ? LAST[3] : k ? LAST[1] : 22, a: snow ? 1 : k ? 0.75 : 0.5 });
  }
  tick() {
    const now = this.sim.clock.t, A = this.a.array, B = this.b.array, rain = this.sim.sky.rain * 3; let n = 0; if (!this.list.length) { this.mesh.visible = false; return; } this.list = this.list.filter(q => now >= q.t && now - q.t < q.life);
    for (const q of this.list) { const o = n * 4, u = (now - q.t) / q.life; A[o] = q.x; A[o + 1] = q.y; A[o + 2] = q.z; A[o + 3] = q.yaw; B[o] = q.size; B[o + 1] = q.a * smooth(1, 0.45, clamp(u * (1 + rain))); B[o + 2] = q.k; n++; } this.g.instanceCount = n; this.a.needsUpdate = this.b.needsUpdate = true; this.mesh.visible = n > 0;
  }
}
