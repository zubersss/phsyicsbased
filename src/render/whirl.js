// What a whirl carries. A tornado is only as visible as what it has picked up: leaves and twigs off the
// trees it passes, sand in the canyon, water over a lake, snow, planks, stones, embers. Each whirl has a
// load, a few numbers that say how much of each it holds; every speck below asks its own fixed lot which of
// these it is, and rides from the ground up the column and out at the top. All of it is one instanced draw
// call and nothing is worked out for a speck on the processor.
import * as THREE from 'three';
import { V3, TAU, clamp, damp, rand } from '../core/util.js';
import { TILE } from './textures.js';
import { PT } from './particles.js';

export const STUFF = ['leaf', 'twig', 'sand', 'water', 'snow', 'plank', 'stone', 'ember'];
const MAXW = 4, empty = () => Object.fromEntries(STUFF.map(k => [k, 0]));

export class Whirl {
  constructor(sim) {
    this.sim = sim; const R = sim.R; this.list = []; const n = this.max = R.qname === 'low' ? 700 : sim.mobile ? 1500 : 3200;
    const g = this.g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    const s = new Float32Array(n * 4), s2 = new Float32Array(n * 4); for (let i = 0; i < n * 4; i++) { s[i] = Math.random(); s2[i] = Math.random(); } for (let i = 0; i < n; i++) s[i * 4 + 2] = ((i >> 2) + Math.random()) / (n / 4); // lots are dealt evenly, so a load looks the same however few specks there are
    g.setAttribute('aS', new THREE.InstancedBufferAttribute(s, 4)); g.setAttribute('aR', new THREE.InstancedBufferAttribute(s2, 4)); g.instanceCount = 0;
    const v4 = () => ({ value: Array.from({ length: MAXW }, () => new THREE.Vector4()) }); this.u = { uWn: { value: 1 }, uWp: v4(), uWq: v4(), uWs: v4(), uWa: v4(), uWb: v4(), uWc: v4(), tLeaf: { value: sim.fx.atlas } };
    const mat = R.fx({
      name: 'whirl', uniforms: this.u, uni: `uniform sampler2D tLeaf; uniform int uWn; uniform vec4 uWp[${MAXW}],uWq[${MAXW}],uWs[${MAXW}],uWa[${MAXW}],uWb[${MAXW}],uWc[${MAXW}];`, attrs: 'in vec4 aS,aR;', vary: 'V vec2 vQ; V vec4 vC; flat V float vT; flat V vec4 vS;', quick: 'vT==2.||vT==4.?0.:o.a*1.4-.05',
      vert: /* glsl */`
        int w=gl_InstanceID%uWn; vec4 P=uWp[w],Q=uWq[w],S0=uWs[w],A=uWa[w],B=uWb[w],C0=uWc[w]; float R=P.w,H=Q.x,k=Q.y,mode=S0.z; vQ=position.xy; vS=aS; vT=-1.; vC=vec4(0);
        // which of the things it holds am I?
        float u=aS.z; int ty=-1; if(u<A.x) ty=0; else if(u<A.y) ty=1; else if(u<A.z) ty=2; else if(u<A.w) ty=3; else if(u<B.x) ty=4; else if(u<B.y) ty=5; else if(u<B.z) ty=6; else if(u<B.w) ty=7;
        if(ty<0||k<.01){ gl_Position=vec4(9.,9.,9.,1.); vW=vec3(0); vZ=0.; return; } vT=float(ty);
        // how high each kind is borne: stones stay low, leaves go all the way
        float top=ty==6?.30:ty==5?.62:ty==1?.72:ty==2?.80:ty==3?.72:ty==7?.95:1.; float sv=.55+.9*aS.y, c=fract(aS.x+S0.y*sv*(1.25-.35*top)), a0=aS.w*6.2832, vis=1.; vec3 p,v; float heavy=ty==5||ty==6?1.:ty==1?.5:0.;
        if(mode<.5){ // up the column
          float h=0.,r,y,in1=.24; float c1=sat(c/in1), c2=sat((c-in1)/(.86-in1)), c3=sat((c-.86)/.14); h=pow(c2,1.15)*top*(.55+.45*aR.x);
          float hh=min(h,1.), rad=R*(.13+.62*hh*hh+.20*hh+1.15*pow(hh,6.)); r=mix(R*(1.4+2.4*aR.y),rad*(.70+1.1*aR.z*aR.z)+R*.10,smoothstep(0.,1.,c1)); r+=R*(1.6+1.8*aR.y)*c3*c3+R*.10*sin(c*31.+a0);
          y=H*hh+(ty==2||ty==4?.6:.25)*(1.-c1)*(1.+2.*aR.x); y+=c3*(2.2*R*(1.-c3)-R*.4*c3)*(1.-heavy*.7); y+=R*.10*sin(c*23.+a0*3.)*c2;
          float an=a0+S0.x*(1.05-.5*hh+.5*aR.w)*(1.-.35*heavy)+5.*c1+c*9.; float tq=uTime*.8; vec2 ax=vec2(sin(tq+hh*3.4),cos(tq*.83+hh*2.7))*R*.42*hh*(1.-hh*.35)+Q.zw*hh*hh*3.;
          p=P.xyz+vec3(cos(an)*r+ax.x,y,sin(an)*r+ax.y); v=normalize(vec3(-sin(an),.25+.5*c2,cos(an))); vis=smoothstep(0.,.10,c)*smoothstep(1.,.93,c);
        } else if(mode<1.5){ // into a mouth: a disc that winds tighter and tighter
          float q=1.-c, r=R*(.95*pow(q,.75)+.02), tilt=(aR.x-.5)*(.25+.6*aR.y*aR.y); float an=a0+S0.x*(.5+.5*aR.w)+7.*pow(1.-q,2.)+2.5/(.15+q); vec3 d=vec3(cos(an),0.,sin(an)); p=P.xyz+d*r+vec3(0.,tilt*r*.9,0.); vec2 g0=landAt(p.xz).rg; float gy=max(g0.x,g0.y)+.3; p.y=max(p.y,mix(gy,p.y,smoothstep(.0,.35,c))); v=normalize(vec3(-d.z,-tilt,d.x)-d*(.35+.5*c)); vis=smoothstep(0.,.12,c)*smoothstep(1.,.96,c);
        } else if(mode<2.5){ // round a wide eye, low over the ground
          float r=R*(.12+.86*sqrt(aR.x)), an=a0+S0.x*(.35+.5*aR.w)*(1.2-.6*r/R); p=P.xyz+vec3(cos(an)*r,0.,sin(an)*r); vec2 g0=landAt(p.xz).rg; float gy=max(g0.x,g0.y); p.y=gy+.4+(ty==0?16.:9.)*aR.y*aR.y*(.3+sin(c*6.2832+a0)*.5+.5)+2.*sin(an*3.+a0); v=normalize(vec3(-sin(an),.12,cos(an))); vis=smoothstep(1.,.92,r/R);
        } else { // weightless: up off the ground, and hanging there
          float r=R*.94*sqrt(aR.x); p=P.xyz+vec3(cos(a0)*r,0.,sin(a0)*r); vec2 g0=landAt(p.xz).rg; float gy=max(g0.x,g0.y), hv=(1.5+10.*aR.y*aR.y)*(1.-exp(-S0.y*30.*sv)); p.y=gy+hv+.35*sin(uTime*.7*sv+a0*5.); p.xz+=vec2(sin(uTime*.31*sv+a0*7.),cos(uTime*.27*sv+a0*3.))*.8; v=vec3(sin(a0),.4,cos(a0)); vis=smoothstep(0.,.5,hv); }
        { float gy=landLow(p.xz).x+.15; p.y=max(p.y,gy); }
        float big=pow(max(R,3.)/8.,.45), s=.15; vec3 X=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]), Y=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]); vec4 col=vec4(1);
        float an=uTime*(3.+9.*aR.w)*(mode>2.5?.12:1.)*(1.-.5*heavy)+a0; vec3 ax3=normalize(vec3(sin(aR.w*91.),cos(aR.w*47.)*.8,sin(aR.w*23.)+.1)), Tx=normalize(cross(ax3,vec3(.31,.2,.9))), Ty=cross(ax3,Tx); vec3 T1=Tx*cos(an)+Ty*sin(an), T2=ax3;
        if(ty==0){ s=(.08+.14*aR.z*aR.z)*big; X=T1; Y=normalize(T2+T1*.2); float hu=clamp(C0.x+(aR.y-.5)*C0.y,0.,1.); vec3 lc=hu<.25?mix(S(96.,140.,46.),S(214.,196.,66.),hu*4.):hu<.6?mix(S(240.,196.,60.),S(236.,130.,40.),(hu-.25)*2.86):mix(S(226.,96.,34.),S(176.,48.,30.),(hu-.6)*2.5); col=vec4(lc,1.); }
        else if(ty==1){ s=(.4+.8*aR.z*aR.z)*big*.6*(mode>2.5?.45:1.); X=T1; Y=normalize(cross(T1,p-uCam)); col=vec4(mix(S(86.,62.,48.),S(132.,100.,76.),aR.y),1.); }
        else if(ty==2){ s=(.35+.9*aR.z)*big*1.5; Y=v; X=normalize(cross(v,p-uCam)); Y*=2.6; col=vec4(mix(S(214.,150.,96.),S(236.,190.,134.),aR.y),.20+.16*aR.w); }
        else if(ty==3){ float dr=step(.35,aR.y); s=mix(.75*big,(.03+.05*aR.z)*big,dr); if(dr>.5){ Y=normalize(v+vec3(0.,-.3,0.)); X=normalize(cross(Y,p-uCam)); Y*=5.; } col=vec4(vec3(.80,.94,1.),mix(.16,.75,dr)); }
        else if(ty==4){ float fl=step(.4,aR.y); s=mix(1.1*big,(.035+.04*aR.z)*big,fl); col=vec4(.92,.96,1.,mix(.18,.9,fl)); }
        else if(ty==5){ s=(.22+.62*aR.z*aR.z)*mix(1.,big,.5); X=T1; Y=T2*(.12+.16*aR.y); col=vec4(mix(S(96.,74.,58.),S(158.,128.,100.),aR.w),1.); if(aR.x>.80) { s*=.55; col.rgb=mix(S(128.,72.,56.),S(108.,84.,76.),aR.y); Y=T2*.7; } }
        else if(ty==6){ s=(.10+.30*aR.z*aR.z)*big; X=T1; Y=normalize(T2+Ty*.3); col=vec4(mix(S(112.,100.,96.),S(176.,150.,130.),aR.y),1.); }
        else { s=(.03+.03*aR.z)*big; Y=v; X=normalize(cross(v,p-uCam)); Y*=3.; col=vec4(mix(vec3(9.,3.6,.8),vec3(6.,1.2,.2),aR.y)*(.5+.5*sin(uTime*17.+a0*9.)),0.); }
        s*=smoothstep(0.,1.,k)*vis; float d=distance(p,uCam); s*=(1.+max(0.,d-40.)*.006)*smoothstep(.8,4.,d); // what is far off would otherwise be thinner than a point of the picture
        if(ty!=7){ vec3 q; int cc=cascadeOf(p,q,.485,1); float sh=cc>=0?shTap(cc,vec3(q.xy,q.z-.002)):1.; float fc=ty==0||ty==1||ty==5||ty==6?.55+.75*sat(abs(dot(normalize(cross(X,Y)),uKeyDir))):1.; col.rgb*=uAmbSky*.9+uKeyCol*.42*sh*fc+uFlash*.6; }
        vec4 f=fogAt(p); col.rgb=mix(col.rgb,f.rgb*step(.01,col.a),f.a); vC=col; vC.a*=ty==2||ty==4||ty==3?smoothstep(.6,3.5,d)*vis:1.; wpos=p+X*position.x*s+Y*position.y*s;`,
      frag: /* glsl */`
        if(vT<-.5) discard; int ty=int(vT+.5); float r=length(vQ); vec4 c=vC;
        if(ty==0){ vec2 u=(vec2(${TILE.LEAF % 4}.,${TILE.LEAF >> 2}.)+.5+vQ*.46)/4.; vec4 t=texture(tLeaf,u); if(t.a<.4) discard; o=vec4(c.rgb*(.5+t.r*.7),1.)*smoothstep(.3,1.,vZ); }
        else if(ty==1){ float x=vQ.x, st=.055*(1.1-.6*abs(x)); float y=vQ.y-.10*sin(x*3.+vS.w*20.); float m=step(abs(y),st); for(int i=0;i<4;i++){ float fi=float(i), x0=-.7+fi*.42+.2*fract(vS.w*7.*fi), sd=fract(vS.x*13.*(fi+1.))>.5?1.:-1.; float t=(x-x0); m=max(m,step(0.,t)*step(t,.42)*step(abs(y-sd*t*.95),st*.6*(1.-t*1.6))); } if(m<.5) discard; o=vec4(c.rgb*(.8+.4*step(0.,y)),1.)*smoothstep(.4,1.4,vZ); }
        else if(ty==2||ty==4&&c.a<.5||ty==3&&c.a<.3){ float n1=vnoise(vQ*vec2(2.2,1.3)+vS.x*50.), n2=vnoise(vQ*4.6+vS.y*31.); float m=smoothstep(1.,.1,r+(n1-.5)*.9+(n2-.5)*.4); o=vec4(c.rgb*(.8+.35*n1),1.)*c.a*m*sat((sz-vZ)*.7); }
        else if(ty==3){ float m=smoothstep(1.,.2,r); o=vec4(c.rgb*(1.+1.5*smoothstep(.5,.0,r)),1.)*c.a*m*smoothstep(.3,1.,vZ); }
        else if(ty==4){ o=vec4(c.rgb,1.)*c.a*smoothstep(1.,.3,r)*smoothstep(.3,1.,vZ); }
        else if(ty==5){ if(abs(vQ.x)>.97||abs(vQ.y)>.95) discard; float gr=vnoise(vec2(vQ.x*2.+vS.w*30.,vQ.y*7.)); o=vec4(c.rgb*(.65+.6*gr),1.)*smoothstep(.4,1.4,vZ); }
        else if(ty==6){ float an=atan(vQ.y,vQ.x); if(r>.66+.26*sin(floor(an*1.2+vS.x*6.)*2.7+vS.x*50.)) discard; o=vec4(c.rgb*(.7+.5*step(0.,vQ.x*sin(vS.w*30.)+vQ.y*cos(vS.w*30.)+.1)),1.)*smoothstep(.4,1.4,vZ); }
        else o=c*(exp(-r*r*4.)-.018);`,
    });
    mat.vertexShader = mat.vertexShader.replace('V vec3 vW; V float vZ;', `${R.fxVertexExtras}\nV vec3 vW; V float vZ;`); this.mesh = R.addFx(g, mat, { order: 23 });
  }
  /** Let field f carry things. mode: 0 up a column, 1 into a mouth, 2 round a wide eye, 3 weightless. */
  open(f, mode = 0, o = {}) { const W = { f, mode, load: empty(), spin: 0, lift: 0, k: 0, hue: 0.45, wide: 0.95, lean: V3(), r: null, h: null, rate: 1, ...o }; f.whirl = W; this.list.push(W); if (this.list.length > MAXW) this.list.shift(); return W; }
  /** Something is picked up. Amounts are shares of a full load; a whirl that is full takes no more. */
  take(W, what, a, hue) { if (!W) return; const L = W.load; if (what === 'leaf' && hue !== undefined && a > 0) { const t = a / (L.leaf + a + 1e-4); W.hue += (hue - W.hue) * t; } L[what] = Math.min(1, L[what] + a); }
  sum(W) { let s = 0; for (const k of STUFF) s += W.load[k]; return s; }
  /** The colour of the air that carries all this. */
  tint(W, out) { const L = W.load, C = { leaf: [0.46, 0.40, 0.33], twig: [0.42, 0.38, 0.34], sand: [0.90, 0.64, 0.42], water: [0.66, 0.80, 0.86], snow: [0.90, 0.95, 1.0], plank: [0.47, 0.42, 0.38], stone: [0.50, 0.47, 0.45], ember: [1, 0.36, 0.06] }; let s = 0.18; out.set(0.58, 0.56, 0.52).multiplyScalar(s); for (const k of STUFF) { const w = L[k] * (k === 'leaf' || k === 'twig' ? 0.35 : 1); out.x += C[k][0] * w; out.y += C[k][1] * w; out.z += C[k][2] * w; s += w; } return out.multiplyScalar(1 / s); }
  tick(dt, rate) {
    const u = this.u; let n = 0, most = 0; this.list = this.list.filter(W => !W.f.dead); for (const W of this.list) {
      const f = W.f, h = dt * rate * this.sim.fields.timeAt(f.p), R = W.r ?? f.r, H = W.h ?? (f.param > 5 ? f.param : R); W.spin += h * W.rate * 11 / Math.sqrt(Math.max(1.5, R)) * (0.55 + f.s * 0.008); W.lift += h * W.rate * 0.16 * (0.6 + f.s * 0.006); W.k = damp(W.k, f.k, 6, dt);
      if (n >= MAXW) continue; const s = this.sum(W), c = s > 1 ? 1 / s : 1; most = Math.max(most, Math.min(1, s)); let a = 0; const cum = STUFF.map(k => a += W.load[k] * c); u.uWp.value[n].set(f.p.x, f.p.y, f.p.z, R); u.uWq.value[n].set(H, W.k, W.lean.x, W.lean.z); u.uWs.value[n].set(W.spin, W.lift, W.mode, 0); u.uWa.value[n].set(cum[0], cum[1], cum[2], cum[3]); u.uWb.value[n].set(cum[4], cum[5], cum[6], cum[7]); u.uWc.value[n].set(W.hue, W.wide, 0, 0); n++;
    }
    u.uWn.value = Math.max(1, n); const on = n > 0 && most > 0.003; this.mesh.visible = on; this.g.instanceCount = on ? Math.min(this.max, Math.ceil(this.max * Math.min(1, most * 1.02 + 0.01) / 4) * 4) : 0;
  }
  /** Where along the column speck number i would be: for letting things go in the right place. */
  spot(W, out, v) { const f = W.f, R = W.r ?? f.r, H = W.h ?? f.param, h = rand() ** 0.8, a = rand() * TAU, r = R * (0.2 + 0.6 * h + 0.9 * h ** 4) * (0.8 + rand() * 0.6); out.set(f.p.x + Math.cos(a) * r + W.lean.x * h * h * 3, f.p.y + 0.5 + H * h, f.p.z + Math.sin(a) * r + W.lean.z * h * h * 3); if (v) v.set(-Math.sin(a), 0, Math.cos(a)); return h; }
  /** The wind drops, and all of it comes down where it happens to be. */
  drop(W, dt) {
    const S = this.sim, L = W.load, p = V3(), v = V3(), m = S.mobile ? 0.55 : 1, big = Math.sqrt((W.r ?? W.f.r) / 8), let1 = (k, n) => { let c = L[k] * n * m * dt; c = (c | 0) + (rand() < c % 1 ? 1 : 0); return c; }, go = (sp, up) => { this.spot(W, p, v); v.multiplyScalar(sp * (0.6 + rand() * 0.8)); v.y = up * (rand() - 0.3); };
    for (let i = let1('leaf', 420); i > 0; i--) { go(9, 4); S.fx.emit(PT.LEAF, p, v, 7 + rand() * 5, 0.13 + rand() * 0.1, clamp(W.hue + (rand() - 0.5) * W.wide)); }
    for (let i = let1('sand', 90); i > 0; i--) { go(7, 1); S.fx.emit(PT.DUST, p, v, 3.4, 1.2 * big + rand(), 0.7); } for (let i = let1('snow', 200); i > 0; i--) { go(6, 1); S.fx.emit(PT.SNOW, p, v, 6, 0.05); }
    for (let i = let1('water', 320); i > 0; i--) { go(6, 1); S.fx.emit(PT.SPLASH, p, v, 3, 0.07 * big); } for (let i = let1('stone', 90); i > 0; i--) { go(12, 5); S.fx.emit(PT.CHIP, p, v, 4, 0.10 + rand() * 0.16, 0.2); } for (let i = let1('twig', 70); i > 0; i--) { go(9, 4); S.fx.emit(PT.CHIP, p, v, 4, 0.12, 0.5); } for (let i = let1('ember', 120); i > 0; i--) { go(9, 6); S.fx.emit(PT.EMBER, p, v, 3, 0.04); }
    if (L.twig > 0.08 && rand() < dt * 5 * L.twig) { go(6, 2); S.props.spawn('bough', p, { v }); } if (L.plank > 0.05 && rand() < dt * 8 * L.plank) { go(8, 2); S.props.spawn('plank', p, { v }); }
  }
}
