// Verdigris renderer: a deferred pipeline on WebGL2.
//
//  shadow cascades -> G-buffer -> ray-traced screen-space GI + AO -> sun, sky and 24 point lights
//  -> ray-marched clouds -> water with ray-traced reflections -> particles and magic
//  -> ray-marched volumetric light -> bloom -> lensing and grading
//  -> eye adaptation and film curve -> temporal super-resolution up to the screen's own pixels -> sharpening
//  Materials are metal/roughness; the sky itself, drawn into a small HDR map, is what lights and reflects in them.
import * as THREE from 'three';
import { COMMON, GROUND, ATMOS, SHADOWS, PBR } from './glsl.js';
import { MATS } from './materials.js';
import { V3, clamp } from '../core/util.js';

/** `scale` is the share of output pixels traced each frame; `out` caps the output in megapixels. */
export const QUALITY = {
  low: { scale: 0.5, out: 1.1, shadow: 1024, gi: 0, giSteps: 0, vol: 8, clouds: 12, cloudRes: 0.4, paint: 0, grass: 0.4, bloom: 4, shTaps: 4, cascades: 2, particles: 128, water: 8, ssr: 0, contact: 0 },
  phone: { scale: 0.67, out: 2.4, shadow: 2048, gi: 1, giSteps: 7, vol: 14, clouds: 18, cloudRes: 0.5, paint: 1, grass: 1, bloom: 5, shTaps: 7, cascades: 3, particles: 192, water: 11, ssr: 1, contact: 6 },
  medium: { scale: 0.67, out: 2.4, shadow: 1536, gi: 1, giSteps: 7, vol: 14, clouds: 18, cloudRes: 0.5, paint: 1, grass: 0.8, bloom: 5, shTaps: 6, cascades: 3, particles: 192, water: 14, ssr: 1, contact: 6 },
  high: { scale: 0.8, out: 3.2, shadow: 2048, gi: 2, giSteps: 9, vol: 20, clouds: 26, cloudRes: 0.5, paint: 2, grass: 1.15, bloom: 6, shTaps: 9, cascades: 3, particles: 256, water: 22, ssr: 1, contact: 8 },
  ultra: { scale: 1, out: 4.2, shadow: 3072, gi: 4, giSteps: 12, vol: 32, clouds: 40, cloudRes: 0.66, paint: 3, grass: 1.6, bloom: 6, shTaps: 14, cascades: 3, particles: 384, water: 32, ssr: 1, contact: 12 },
};
const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
const JIT = Array.from({ length: 16 }, (_, i) => [halton(i + 1, 2) - 0.5, halton(i + 1, 3) - 0.5]);
const HF = THREE.HalfFloatType, NEAR = 0.12, FAR = 2600;

const FSV = 'out vec2 uv0; void main(){ uv0=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }';
const OCT = /* glsl */`
vec2 octE(vec3 n){n/=abs(n.x)+abs(n.y)+abs(n.z);vec2 e=n.z>=0.?n.xy:(1.-abs(n.yx))*vec2(n.x>=0.?1.:-1.,n.y>=0.?1.:-1.);return e;}
vec3 octD(vec2 e){vec3 n=vec3(e,1.-abs(e.x)-abs(e.y));float t=max(-n.z,0.);n.x+=n.x>=0.?-t:t;n.y+=n.y>=0.?-t:t;return normalize(n);}
`;
const VIEW = /* glsl */`
uniform mat4 uIVP,uVP,uPVP; uniform vec2 uRes; uniform float uFrame;
float linZ(float d){return ${(NEAR * FAR).toFixed(5)}/(${FAR.toFixed(1)}-d*${(FAR - NEAR).toFixed(4)});}
vec3 worldAt(vec2 uv,float d){vec4 p=uIVP*vec4(uv*2.-1.,d*2.-1.,1.);return p.xyz/p.w;}
`;

export class Renderer {
  constructor(canvas, shared, qualityName) {
    THREE.ColorManagement.enabled = false;
    const gl = this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, stencil: false, depth: false, powerPreference: 'high-performance' });
    gl.outputColorSpace = THREE.LinearSRGBColorSpace; gl.autoClear = false; gl.info.autoReset = false; gl.debug.checkShaderErrors = shared.debug;
    this.cam = new THREE.PerspectiveCamera(58, 1, NEAR, FAR);
    this.scene = new THREE.Scene(); this.fxScene = new THREE.Scene(); this.shScenes = [0, 1, 2].map(() => new THREE.Scene());
    for (const s of [this.scene, this.fxScene, ...this.shScenes]) s.matrixWorldAutoUpdate = false;
    this.qname = qualityName; this.q = QUALITY[qualityName]; this.dyn = 1; this.gpuMs = 0; this.paintAmount = 0;
    this.frame = 0; this.frustum = new THREE.Frustum(); this.pm = new THREE.Matrix4();
    const m4 = () => new THREE.Matrix4();
    this.u = Object.assign(shared.uniforms, {
      uCam: { value: V3() },
      uIVP: { value: m4() }, tDig: { value: null }, uDug: { value: 0 }, uVP: { value: m4() }, uPVP: { value: m4() }, uRes: { value: new THREE.Vector2() }, uFrame: { value: 0 },
      tSh0: { value: null }, tSh1: { value: null }, tSh2: { value: null }, uShM: { value: [m4(), m4(), m4()] }, uShR: { value: new THREE.Vector4(1, 1, 1, 1) },
      uLn: { value: 0 }, uLp: { value: Array.from({ length: 24 }, () => new THREE.Vector4()) }, uLc: { value: Array.from({ length: 24 }, () => new THREE.Vector4()) },
      uLens: { value: [0, 1, 2].map(() => new THREE.Vector4()) },
      tScene: { value: null }, tLin: { value: null }, tEnv: { value: null }, uSH: { value: Array.from({ length: 9 }, () => V3()) },
    });
    this.lights = [];
    this.fsScene = new THREE.Scene(); this.fsCam = new THREE.Camera();
    const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.fsMesh = new THREE.Mesh(tri); this.fsMesh.frustumCulled = false; this.fsScene.add(this.fsMesh);
    this.black = this.solid([0, 0, 0, 1]); this.prev = new THREE.Matrix4(); this.prevNJ = new THREE.Matrix4(); this.nj = new THREE.Matrix4(); this.actor = { p: V3(0, -999, 0), was: V3(0, -999, 0) };
    this.cascades = [16, 52, 165].map(r => ({ r, cam: new THREE.OrthographicCamera(-r, r, r, -r, 1, 700), centre: V3() }));
    this.onShadow = null; this.casters = new Set(); this._cs = { L: V3(), u: [], r: 0, lean: 0 };
    this.env = this.target(128, 128, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); this.expo = [0, 1].map(() => this.target(1, 1, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }));
    this.buildPasses(); this.buildShadows();
  }
  solid(c) { const t = new THREE.DataTexture(new Uint8Array(c.map(v => v * 255)), 1, 1); t.needsUpdate = true; return t; }

  // ---- material factories ----------------------------------------------------------------------
  /** Opaque surface: writes the G-buffer, plus a matching depth-only variant for shadows. */
  surface({ name, attrs = '', uni = '', vary = '', fns = '', vert, alpha = '', frag, uniforms = {}, side = THREE.FrontSide, flip = false, shadowSide }) {
    const u = { ...this.u, ...uniforms };
    const vs = `#define V out\n${COMMON}\n${/groundAt/.test(vert) ? GROUND : ''}\n${uni}\n${attrs}\nV vec3 vW; V vec3 vN;\n${vary}\n${fns}\nvoid main(){ vec3 wpos=position,wnor=vec3(0,1,0);\n${vert}\nvW=wpos; vN=wnor; gl_Position=projectionMatrix*viewMatrix*vec4(wpos,1.); }`;
    const head = `#define V in\n#ifdef SHADOW\n#define LEAFT 0.\n#else\n#define LEAFT mod(uFrame,16.)*.61803\n#endif\n${COMMON}\n${OCT}\n${uni}\nV vec3 vW; V vec3 vN;\n${vary}\n`;
    const main = new THREE.ShaderMaterial({ name, glslVersion: THREE.GLSL3, uniforms: u, vertexShader: vs, side, fragmentShader: `${head}${GROUND}\n${MATS}\n${fns}\nlayout(location=0) out vec4 oA; layout(location=1) out vec4 oB;\nvoid main(){ vec3 albedo=vec3(.5),N=normalize(vN); float gloss=.08,emis=0.,trans=0.,ao=1.,metal=0.;\n${alpha}\n${flip ? 'if(!gl_FrontFacing) N=-N;' : ''}\n${frag}\n oA=vec4(sqrt(clamp(albedo*ao,0.,1.)),metal>.02?.5+.5*metal:clamp(trans,0.,.98)*.5); oB=vec4(octE(normalize(N)),gloss,emis); }` });
    const shadow = new THREE.ShaderMaterial({ name: name + '-shadow', glslVersion: THREE.GLSL3, uniforms: u, defines: { SHADOW: 1 }, vertexShader: vs, side: shadowSide ?? side, fragmentShader: `${head}${fns}\nout vec4 oA;\nvoid main(){\n${alpha}\n oA=vec4(1.); }` });
    return { main, shadow };
  }
  /** Forward effect drawn over the lit scene. Depth-tests by hand so shaders can also read depth. */
  fx({ name, attrs = '', uni = '', vuni = '', vary = '', fns = '', vert, frag, uniforms = {}, blend = 'premul', side = THREE.DoubleSide, defines = {}, soft = true }) {
    const pre = blend === 'none' ? { blending: THREE.NoBlending } : { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: blend === 'add' ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation };
    return new THREE.ShaderMaterial({
      name, glslVersion: THREE.GLSL3, uniforms: { ...this.u, ...uniforms }, depthTest: false, depthWrite: false, transparent: true, side, defines, ...pre,
      vertexShader: `#define V out\n${COMMON}\n${uni}\n${vuni}\n${attrs}\nV vec3 vW; V float vZ;\n${vary}\n${fns}\nvoid main(){ vec3 wpos=position;\n${vert}\nvW=wpos; gl_Position=projectionMatrix*viewMatrix*vec4(wpos,1.); vZ=gl_Position.w; }`,
      fragmentShader: `#define V in\n${COMMON}\n${ATMOS}\n${SHADOWS}\n${VIEW}\nuniform sampler2D tScene,tLin;\n${uni}\nV vec3 vW; V float vZ;\n${vary}\n${fns}\nout vec4 o;\nvoid main(){ vec2 suv=gl_FragCoord.xy/uRes; float sz=texture(tLin,suv).r; ${soft ? 'if(vZ>sz) discard;' : ''} o=vec4(0);\n${frag}\n}`,
    });
  }
  pass(name, frag, uniforms = {}, defines = {}) {
    return new THREE.ShaderMaterial({ name, glslVersion: THREE.GLSL3, uniforms: { ...this.u, ...uniforms }, defines, depthTest: false, depthWrite: false, blending: THREE.NoBlending, vertexShader: FSV, fragmentShader: frag });
  }
  /** Add geometry to the world. Returns { main, shadows } meshes sharing one world matrix. */
  add(geom, surf, { shadow = true, main = true, cascades = [0, 1, 2], matrix, parent } = {}) {
    const out = { main: null, shadows: [] }, mk = (mat, scene) => {
      const m = new THREE.Mesh(geom, mat); m.frustumCulled = false; m.matrixAutoUpdate = false; m.matrixWorldAutoUpdate = false;
      if (matrix) m.matrixWorld = matrix; scene.add(m); return m;
    };
    if (main) out.main = mk(surf.main, this.scene);
    if (shadow) for (const c of cascades) out.shadows.push(mk(surf.shadow, this.shScenes[c]));
    out.visible = v => { if (out.main) out.main.visible = v; out.shadows.forEach(s => s.visible = v); };
    out.remove = () => { out.main?.removeFromParent(); out.shadows.forEach(s => s.removeFromParent()); };
    return out;
  }
  addFx(geom, mat, { order = 0, matrix } = {}) {
    const m = new THREE.Mesh(geom, mat); m.frustumCulled = false; m.matrixAutoUpdate = false; m.matrixWorldAutoUpdate = false; m.renderOrder = order; if (matrix) m.matrixWorld = matrix; this.fxScene.add(m); return m;
  }
  /** Queue a point light for this frame. */
  light(p, radius, r, g, b, shadowless = 0) { this.lights.push({ x: p.x, y: p.y, z: p.z, radius, r, g, b, d: 0 }); }

  /** Extra declarations for effects that light themselves in the vertex shader. */
  get fxVertexExtras() { return `${ATMOS}\n${SHADOWS}`; }

  // ---- targets ---------------------------------------------------------------------------------
  buildShadows() {
    this.cascades.forEach((c, i) => {
      c.rt?.dispose(); const s = this.q.shadow, dt = new THREE.DepthTexture(s, s, THREE.UnsignedIntType); dt.compareFunction = THREE.LessEqualCompare; dt.minFilter = dt.magFilter = THREE.LinearFilter;
      c.rt = new THREE.WebGLRenderTarget(s, s, { format: THREE.RedFormat, type: THREE.UnsignedByteType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthTexture: dt }); c.dirty = true;
      this.u['tSh' + i].value = dt; this.gl.setRenderTarget(c.rt); this.gl.clear(true, true, false); // unused cascades still need a real depth texture
    });
  }
  target(w, h, o = {}) { return new THREE.WebGLRenderTarget(Math.max(1, w | 0), Math.max(1, h | 0), { type: HF, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false, ...o }); }
  makeView(w, h, ow, oh) {
    const v = { w, h, ow, oh }, N = THREE.NearestFilter;
    const dt = new THREE.DepthTexture(w, h, THREE.UnsignedIntType); dt.minFilter = dt.magFilter = N;
    v.g = this.target(w, h, { count: 2, depthBuffer: true, depthTexture: dt, minFilter: N, magFilter: N }); v.g.textures[0].type = THREE.UnsignedByteType; v.depth = dt;
    v.lit = [0, 1].map(() => { const t = this.target(w, h, { count: 2 }); t.textures[1].format = THREE.RedFormat; t.textures[1].type = THREE.FloatType; t.textures[1].minFilter = t.textures[1].magFilter = N; return t; });
    v.scene = this.target(w, h); const hw = w >> 1, hh = h >> 1;
    v.gi = [0, 1].map(() => this.target(hw, hh)); v.giB = [0, 1].map(() => this.target(hw, hh)); v.vol = [0, 1].map(() => this.target(hw, hh));
    v.ldr = this.target(w, h, { type: THREE.UnsignedByteType });
    v.bloom = []; for (let i = 0, a = hw, b = hh; i < this.q.bloom; i++) { v.bloom.push([this.target(a, b), this.target(a, b)]); a >>= 1; b >>= 1; if (a < 4 || b < 4) break; }
    v.cloud = [0, 1].map(() => this.target(w * this.q.cloudRes, h * this.q.cloudRes)); return v;
  }
  disposeView(v) { for (const x of [v.g, v.scene, v.ldr, ...v.cloud, ...v.lit, ...v.gi, ...v.giB, ...v.vol, ...v.bloom.flat()]) x?.dispose(); v.depth.dispose(); }
  /** The picture is built at (ow, oh), the screen's own pixels as far as the quality tier allows. */
  resize(w, h, dpr) {
    this.css = [w, h, dpr]; const k = Math.min(dpr, Math.sqrt(this.q.out * 1e6 / (w * h))), ow = Math.max(16, Math.round(w * k)), oh = Math.max(16, Math.round(h * k));
    if (this.ow !== ow || this.oh !== oh) { this.ow = ow; this.oh = oh; this.gl.setPixelRatio(1); this.gl.setSize(ow, oh, false); this.hist?.forEach(t => t.dispose()); this.painted?.dispose(); this.hist = [0, 1].map(() => this.target(ow, oh)); this.painted = this.target(ow, oh, { type: THREE.UnsignedByteType }); this.reset = 3; }
    const s = this.q.scale * this.dyn, rw = Math.max(16, Math.round(ow * s / 2) * 2), rh = Math.max(16, Math.round(oh * s / 2) * 2);
    if (this.view && this.view.w === rw && this.view.h === rh) return;
    if (this.view) this.disposeView(this.view); this.view = this.makeView(rw, rh, ow, oh); this.fresh = 2;
    this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
  }
  setQuality(name) { this.qname = name; this.q = QUALITY[name]; this.dyn = 1; this.buildPasses(); this.buildShadows(); if (this.view) { this.disposeView(this.view); this.view = null; this.ow = 0; } if (this.css) this.resize(...this.css); }

  // ---- full-screen passes ----------------------------------------------------------------------
  buildPasses() {
    const q = this.q, H = `${COMMON}${OCT}${VIEW}\nin vec2 uv0;\n`, U = (...n) => Object.fromEntries(n.map(k => [k, { value: null }]));
    this.pGI = this.pass('gi', `${H}
      uniform sampler2D tA,tB,tD,tPrev,tPrevZ,tHist; uniform float uReset; out vec4 o;
      void main(){
        float d=texture(tD,uv0).r; if(d>=1.){o=vec4(0,0,0,1);return;}
        vec3 P=worldAt(uv0,d), Nn=octD(texture(tB,uv0).xy); float z=linZ(d);
        float a=ign(gl_FragCoord.xy+5.588238*mod(uFrame,64.)), b=ign(gl_FragCoord.yx*1.37+31.7+3.2*mod(uFrame,64.));
        vec3 t=normalize(abs(Nn.y)<.9?cross(Nn,vec3(0,1,0)):cross(Nn,vec3(1,0,0))), bt=cross(Nn,t);
        vec3 sum=vec3(0); float occ=0.; float reach=min(2.5+z*.16,14.);
        for(int r=0;r<RAYS;r++){
          float u=fract(a+float(r)*.61803), v=fract(b+float(r)*.7548), ph=6.28318*u, sr=sqrt(v);
          vec3 dir=normalize(t*cos(ph)*sr+bt*sin(ph)*sr+Nn*sqrt(1.-v*.96));
          for(int i=0;i<STEPS;i++){
            float s=(float(i)+fract(a+b+float(r)*.37))/float(STEPS); s=(.012*z+.05)+s*s*reach;
            vec4 c=uVP*vec4(P+dir*s,1.); vec2 uv=c.xy/c.w*.5+.5; if(c.w<.1||any(greaterThan(abs(uv-.5),vec2(.5)))) break;
            float dz=c.w-linZ(texture(tD,uv).r);
            if(dz>.012*z+.02&&dz<.35+s*.9){
              float fall=1.-s/(reach*1.35); occ+=fall;
              if(dot(octD(texture(tB,uv).xy),dir)<.15){ vec4 pc=uPVP*vec4(P+dir*s,1.); vec2 pu=pc.xy/pc.w*.5+.5; sum+=min(texture(tPrev,pu).rgb,vec3(6.))*fall; }
              break;
            }
          }
        }
        vec4 cur=vec4(sum,float(RAYS)-occ)/float(RAYS);
        vec4 pc=uPVP*vec4(P,1.); vec2 pu=pc.xy/pc.w*.5+.5; float k=.09;
        if(uReset>.5||any(greaterThan(abs(pu-.5),vec2(.5)))||abs(texture(tPrevZ,pu).r-pc.w)>.05*pc.w+.12) k=1.;
        o=mix(texture(tHist,pu),cur,k); if(any(isnan(o))) o=vec4(0,0,0,1);
      }`, U('tA', 'tB', 'tD', 'tPrev', 'tPrevZ', 'tHist', 'uReset'), { RAYS: Math.max(1, q.gi), STEPS: Math.max(1, q.giSteps) });
    this.pBlur = this.pass('gi-blur', `${H} uniform sampler2D tI,tB,tD; uniform vec2 uDir; out vec4 o;
      void main(){ float d=texture(tD,uv0).r; if(d>=1.){o=vec4(0,0,0,1);return;} float z=linZ(d); vec3 n=octD(texture(tB,uv0).xy); vec4 s=vec4(0); float w=0.;
        for(int i=-3;i<=3;i++){ vec2 u=uv0+uDir*float(i); float dz=linZ(texture(tD,u).r); float k=exp(-float(i*i)*.12)*exp(-abs(dz-z)/(z*.03+.05))*pow(max(dot(n,octD(texture(tB,u).xy)),0.),6.)+1e-5; s+=texture(tI,u)*k; w+=k; } o=s/w; }`, U('tI', 'tB', 'tD', 'uDir'));
    this.pBlur.uniforms.uDir.value = new THREE.Vector2();

    // Clouds: a simulated weather map gives the shapes, a 3D noise gives the edges, the ray march gives the light.
    this.pCloud = this.pass('clouds', `${H}${ATMOS}
      uniform sampler2D tCloudMap,tD,tHist; uniform sampler3D tVol; uniform vec3 uCloud; uniform float uCloudT,uReset; out vec4 o;
      float dens(vec3 p,out float ch){
        vec4 m=texture(tCloudMap,p.xz/uCloud.x+.5); ch=m.g; float h=(p.y-uCloud.y)/(uCloud.z-uCloud.y); if(h<0.||h>1.) return 0.;
        float cov=m.r; if(cov<.06) return 0.;
        vec3 q=p*.0042+vec3(uCloudT*.0006,0,uCloudT*.0004); float n=texture(tVol,q).r*.62+texture(tVol,q*3.1+.4).r*.27+texture(tVol,q*8.3).r*.11;
        float prof=smoothstep(0.,.10,h)*smoothstep(1.,.35+.3*ch,h/max(.22,min(1.,cov*1.25)));
        return max(0.,cov*1.38*prof-(1.-n)*(.92-ch*.35))*2.6;
      }
      void main(){
        if(texture(tD,uv0).r<1.){o=vec4(0,0,0,1);return;}
        vec3 d=normalize(worldAt(uv0,1.)-uCam); if(d.y<.015){o=vec4(0,0,0,1);return;}
        float t0=(uCloud.y-uCam.y)/d.y,t1=(uCloud.z-uCam.y)/d.y; if(t0>3200.||t1<0.){o=vec4(0,0,0,1);return;} t0=max(t0,0.); t1=min(t1,t0+900.);
        float st=(t1-t0)/float(CSTEPS), t=t0+st*ign(gl_FragCoord.xy+5.588*mod(uFrame,32.)); float T=1.; vec3 L=vec3(0); float mt=0.,mw=0.;
        float mu=dot(d,uKeyDir), ph=.55+.9*pow(max(mu,0.),4.)+1.6*pow(max(mu,0.),24.);
        for(int i=0;i<CSTEPS;i++){ vec3 p=uCam+d*t; float ch; float s=dens(p,ch);
          if(s>.002){ float e=exp(-s*st*.016), sh=0.,c2; for(int k=1;k<=3;k++) sh+=dens(p+uKeyDir*float(k*k)*13.,c2)*float(2*k-1)*13.;
            float li=exp(-sh*.013)*(1.-.6*exp(-s*3.)); li=mix(li,floor(li*3.5+.5)/3.5,.55);
            float h=(p.y-uCloud.y)/(uCloud.z-uCloud.y);
            vec3 am=mix(uAmbSky*.55+uSkyHor*.18,uSkyTop*.4+uSkyMid*.55,h); am*=mix(1.,.32,sat(ch*1.2));
            vec3 c=uKeyCol*li*ph*.34*(1.-ch*.75)+am; c+=uFlash*vec3(.55,.6,1.)*exp(-length(p.xz-(uCam.xz+uFlashDir.xz*260.))*.006)*2.4;
            c+=vec3(.25,.75,.5)*sat(ch-.55)*.05;
            L+=T*(1.-e)*c; mt+=t*T*(1.-e); mw+=T*(1.-e); T*=e; if(T<.02) break; }
          t+=st; }
        if(mw>0.){ float dist=mt/mw, f=1.-exp(-pow(dist*.00062,1.6)); L=mix(L,skyGrad(d)*(1.-T),f); }
        o=vec4(L,T); vec4 pc=uPVP*vec4(uCam+d*(mw>0.?mt/mw:t0+200.),1.); vec2 pu=pc.xy/pc.w*.5+.5; if(uReset<.5&&all(lessThan(abs(pu-.5),vec2(.5)))){ vec4 h=texture(tHist,pu); o=mix(h,o,uFlash>.05?.6:.16); }
      }`, { ...U('tD', 'tHist'), uReset: { value: 0 } }, { CSTEPS: q.clouds });

    this.pLight = this.pass('lighting', `${H}${ATMOS}${SHADOWS}
      uniform sampler2D tA,tB,tD,tGI,tCl; uniform float uGI;
      ${PBR} uniform int uLn; uniform vec4 uLp[24],uLc[24]; uniform float uFlood;
      layout(location=0) out vec4 o; layout(location=1) out vec4 oz;
      float stars(vec3 d){ vec3 q=d*190.; vec3 i=floor(q); float h=h31(i); vec3 c=fract(q)-.5; float tw=.65+.35*sin(uTime*2.+h*90.); return step(.9925,h)*smoothstep(.42,.0,length(c))*(.35+h*.0+fract(h*917.)*1.4)*tw; }
      vec3 aurora(vec3 d){ vec3 c=vec3(0); if(d.y<.05) return c; for(int i=0;i<7;i++){ float h=.9+float(i)*.12; vec2 p=d.xz/(d.y+.12)*h; float n=vnoise(p*1.1+vec2(uTime*.02,0)); float b=vnoise(vec2(p.x*2.2+n*3.-uTime*.03,p.y*.7+n*2.)); b=smoothstep(.06,.0,abs(b-.5))*vnoise(p*7.+uTime*.1); c+=b*mix(vec3(.05,.9,.55),vec3(.45,.2,.95),float(i)/7.)*(1.-float(i)/8.); } return c*smoothstep(.05,.3,d.y)*.5; }
      uniform float uAurora;
      // the last few centimetres of shadow that the shadow maps are too coarse to hold
      float contact(vec3 P,vec3 n,float z,float j){
        #if CONTACT
        if(z<80.){ float len=.14+z*.022; vec3 q=P+n*(.008+z*.0011); vec4 a=uVP*vec4(q,1.), b=uVP*vec4(q+uKeyDir*len,1.);
          for(int i=0;i<CONTACT;i++){ float s=(float(i)+j)/float(CONTACT); vec4 c=mix(a,b,s*s*.9+s*.1); vec2 u=c.xy/c.w*.5+.5; if(any(greaterThan(abs(u-.5),vec2(.5)))) break; float d=c.w-linZ(texture(tD,u).r); if(d>.0025*z+.006&&d<len*.9+.08) return mix(smoothstep(.2,1.,s)*.5,1.,smoothstep(55.,80.,z)); } }
        #endif
        return 1.; }
      void main(){
        float d=texture(tD,uv0).r, z=linZ(d); vec3 P=worldAt(uv0,d), v=P-uCam; vec3 rd=normalize(v);
        if(d>=1.){
          vec3 c=skyGrad(rd); float mu=dot(rd,uSunDir);
          c+=uNight*(1.-uStorm)*stars(rd)*vec3(.85,.92,1.)*smoothstep(0.,.2,rd.y);
          // the big flat sun and its painted rays
          float disc=smoothstep(.99885,.99905,mu); c=mix(c,uSunCol*1.25+vec3(.9,.75,.25),disc*(1.-uStorm*.9)*step(-.12,uSunDir.y));
          vec3 rx=normalize(cross(uSunDir,vec3(.01,1,0))), ry=cross(rx,uSunDir); float an=atan(dot(rd,ry),dot(rd,rx));
          float ray=vnoise(vec2(an*7.,2.))*.6+vnoise(vec2(an*19.,7.))*.4; ray=smoothstep(.48,.62,ray); c+=uSunCol*ray*.026*smoothstep(-.4,.85,mu)*smoothstep(.02,.4,rd.y)*(1.-uStorm);
          vec3 md=-uSunDir; md=normalize(vec3(md.x,abs(md.y)*.8+.12,md.z)); float mm=dot(rd,md); c+=uNight*(smoothstep(.99955,.99965,mm)*vec3(1.5,1.6,1.7)*(.75+.25*vnoise(rd.xy*160.))+pow(max(mm,0.),220.)*vec3(.10,.13,.2));
          c+=aurora(rd)*uAurora*(1.-uStorm);
          vec4 cl=texture(tCl,uv0); c=c*cl.a+cl.rgb;
          c=mix(c,skyGrad(normalize(vec3(rd.x,.03,rd.z))),smoothstep(.05,-.02,rd.y));
          o=vec4(c,1); oz=vec4(${FAR.toFixed(1)}); return;
        }
        vec4 A=texture(tA,uv0), B=texture(tB,uv0); vec3 al=A.rgb*A.rgb, Nn=octD(B.xy); float me=sat(A.a*2.-1.), tr=A.a>.5?0.:A.a*2., gl=sat(B.z), em=B.w, ro=clamp(1.-gl,.07,1.);
        float rot=ign(gl_FragCoord.xy+5.588*mod(uFrame,16.))*6.2832;
        float nl=dot(Nn,uKeyDir), li=mix(max(nl,0.),sat(nl*.55+.45)*sat(nl*.55+.45)*1.1,tr);
        float sh=li>.001||tr>.0?sunShadow(P+uKeyDir*tr*.12,Nn,rot,SHTAPS):0.; if(sh>.02) sh*=mix(contact(P,Nn,z,fract(rot*.159+.5)),1.,tr*.35); sh*=cloudShade(P);
        vec3 sun=uKeyCol*sh, V=-rd; float nv=max(dot(V,Nn),.03); vec3 F0=mix(vec3(.04),al,me), df=al*(1.-me);
        vec3 c=df*sun*li; float back=pow(max(dot(rd,uKeyDir),0.),4.)*tr; c+=al*(al+.12)*sun*(back*3.4+.30*tr*sat(-nl))*vec3(1.2,1.08,.62); // light through leaves, ears and cloth
        c+=ggx(Nn,V,uKeyDir,ro,F0)*sun*3.14159;
        vec4 gi=uGI>.5?texture(tGI,uv0):vec4(0,0,0,.92); float occ=mix(1.,gi.a,.95); vec4 pb=probeAt(P,Nn,normalize(reflect(rd,Nn)+vec3(0,.15,0))); float so=sat(pow(nv+occ,exp2(-8.*ro-1.))-1.+occ)*pb.a;
        vec3 mo=max(vec3(occ),((al*2.04-.33)*occ*occ+(al*-4.8+.64)*occ+(al*2.76+.69))*occ); // pale things bounce light inside their own creases
        c+=df*(pb.rgb*mo*1.05+gi.rgb*1.5);
        c+=(envAt(reflect(rd,Nn),ro)*so+gi.rgb*.6*(1.-so))*envBrdf(F0,ro,nv);
        c+=tr*al*pow(1.-nv,3.)*pb.rgb*occ*.7; // fuzz and leaf edges catch the sky
        c+=al*uFlash*vec3(.7,.75,1.15)*1.5*max(0.,dot(Nn,uFlashDir)*.6+.4);
        float wl=landAt(P.xz).g+uFlood;
        for(int i=0;i<uLn;i++){ vec3 l=uLp[i].xyz-P; float r2=dot(l,l), R=uLp[i].w; if(r2>R*R) continue; float r=sqrt(r2); l/=r; float at=sat(1.-r/R); at=at*at/(.35+r2*.12); c+=uLc[i].rgb*at*(df*(max(dot(Nn,l)*.85+.15,0.)+tr*.4)*mix(1.,occ,.6)+ggx(Nn,V,l,max(ro,.16),F0)*2.2*max(dot(Nn,l),0.)); }
        // light rippling on the river bed
        if(P.y<wl-.02&&wl>-50.){ float dp=wl-P.y; vec2 q=P.xz*.9+uKeyDir.xz*dp; float ca=1.-abs(vnoise(q*1.6+uTime*.55)-vnoise(q*1.6+7.-uTime*.45))*3.; c+=al*sun*pow(sat(ca),4.)*1.2*exp(-dp*.5); c*=mix(vec3(1),vec3(.42,.74,.72),sat(dp*.55)); }
        c+=al*em;
        vec4 f=fogAt(P); c=mix(c,f.rgb,f.a);
        if(any(isnan(c))||any(isinf(c))) c=vec3(0);
        o=vec4(min(c,vec3(60.)),1); oz=vec4(z);
      }`, { ...U('tA', 'tB', 'tD', 'tGI', 'tCl'), uGI: { value: 1 } }, { SHTAPS: q.shTaps, CONTACT: q.contact });
    // The sky as a light source: a small octahedral HDR map, blurred by its own mip chain for rough surfaces.
    this.pEnv = this.pass('env', `${H}${ATMOS} uniform sampler2D tCloudMap; uniform vec3 uCloud; out vec4 o; void main(){ vec3 d=octD(uv0*2.-1.); vec3 g=uAmbGnd*(.55+uKeyCol*.32*max(uKeyDir.y,0.)); vec3 c=skyGrad(vec3(d.x,max(d.y,.0),d.z)); if(d.y>.03){ vec2 q=uCam.xz+d.xz*min((uCloud.y-uCam.y)/d.y,2400.); float k=texture(tCloudMap,q/uCloud.x+.5).r; float cv=smoothstep(.36,.72,k)*smoothstep(.03,.22,d.y); vec3 lit=uKeyCol*(.20+.34*pow(max(dot(d,uKeyDir),0.),3.))+uAmbSky*.7; c=mix(c,lit*(1.-.45*smoothstep(.6,.95,k)),cv*.85); } c+=uSunCol*pow(max(dot(d,uSunDir),0.),220.)*3.*(1.-uStorm); o=vec4(mix(g,c,smoothstep(-.10,.05,d.y)),1.); }`, {});

    // God rays: march the view ray through the shadow cascades and the cloud layer.
    this.pVol = this.pass('volumetrics', `${H}${ATMOS}${SHADOWS}
      uniform sampler2D tLn; uniform float uMist; out vec4 o; uniform int uLn; uniform vec4 uLp[24],uLc[24];
      void main(){
        float z=texture(tLn,uv0).r; vec3 d=worldAt(uv0,.5)-uCam; d=normalize(d); vec4 c0=uVP*vec4(uCam+d,1.); float len=min(z/max(c0.w,.05),150.);
        float st=len/float(VSTEPS), t=st*ign(gl_FragCoord.xy+5.588*mod(uFrame,32.)); float mu=dot(d,uKeyDir), g=.58, ph=(1.-g*g)/pow(1.+g*g-2.*g*mu,1.5)*.078+.034; vec3 L=vec3(0); float a=0.;
        for(int i=0;i<VSTEPS;i++){ vec3 p=uCam+d*t, q; float s=1.; int c=cascadeOf(p,q,.485); if(c>=0) s=shTap(c,vec3(q.xy,q.z-.001)); s*=cloudShade(p);
          float n=.55+.9*vnoise3(vec3(p.x*.09-uWindOff.x*.05,p.y*.14,p.z*.09-uWindOff.y*.05)); float de=uMist*n*exp(-max(p.y-uFogP.y,0.)*.028);
          a+=s*de*st; t+=st; }
        L=uKeyCol*a*ph;
        for(int i=0;i<uLn;i++){ vec3 q=uLp[i].xyz-uCam; float b=dot(q,d), h=sqrt(max(dot(q,q)-b*b,.02)); float x0=atan(-b/h), x1=atan((len-b)/h); L+=uLc[i].rgb*(x1-x0)/h*uMist*.55*smoothstep(uLp[i].w,uLp[i].w*.2,h); }
        o=vec4(L,z);
      }`, { ...U('tLn'), uMist: { value: 0.02 } }, { VSTEPS: q.vol });
    this.pVolBlur = this.pass('vol-blur', `${H} uniform sampler2D tI; uniform vec2 uDir; out vec4 o;
      void main(){ vec4 c=texture(tI,uv0); vec3 s=vec3(0); float w=0.; for(int i=-4;i<=4;i++){ vec4 t=texture(tI,uv0+uDir*float(i)); float k=exp(-float(i*i)*.1)*exp(-abs(t.a-c.a)/(c.a*.12+.3)); s+=t.rgb*k; w+=k; } o=vec4(s/w,c.a); }`, U('tI', 'uDir')); this.pVolBlur.uniforms.uDir.value = new THREE.Vector2();
    this.pExp = this.pass('exposure', `${H} uniform sampler2D tI,tOld; uniform float uK; out vec4 o; void main(){ float s=0.,w=0.; for(int y=0;y<9;y++)for(int x=0;x<13;x++){ vec2 u=(vec2(x,y)+.5+(h22(vec2(x,y)+mod(uFrame,64.))-.5)*.8)/vec2(13.,9.); float k=1.3-length(u-vec2(.5,.45)); vec3 c=texture(tI,u).rgb; s+=log2(clamp(dot(c,vec3(.25,.65,.10)),.004,12.))*k; w+=k; } float e=s/w; float old=texelFetch(tOld,ivec2(0),0).r; o=vec4(uK>.99||isnan(old)?e:mix(old,e,uK)); }`, { ...U('tI', 'tOld'), uK: { value: 1 } });
    this.pCopy = this.pass('copy', `${H} uniform sampler2D tI; out vec4 o; void main(){ o=texture(tI,uv0); }`, U('tI'));
    this.pDown = this.pass('bloom-down', `${H} uniform sampler2D tI; uniform vec2 uPx; uniform float uFirst; out vec4 o;
      vec3 s(vec2 k){ vec3 c=texture(tI,uv0+k*uPx).rgb; if(uFirst>.5){ float l=max(c.r,max(c.g,c.b)); c*=smoothstep(.85,2.6,l); c=c/(1.+l*.06);} return c; }
      void main(){ o=vec4(s(vec2(0))*.25+(s(vec2(-1,-1))+s(vec2(1,-1))+s(vec2(-1,1))+s(vec2(1,1)))*.125+(s(vec2(-2,0))+s(vec2(2,0))+s(vec2(0,-2))+s(vec2(0,2)))*.0625,1); }`, { ...U('tI'), uPx: { value: new THREE.Vector2() }, uFirst: { value: 0 } });
    this.pUp = this.pass('bloom-up', `${H} uniform sampler2D tI,tHi; uniform vec2 uPx; out vec4 o;
      void main(){ vec3 c=vec3(0); for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++){ float w=(x==0?2.:1.)*(y==0?2.:1.)/16.; c+=texture(tI,uv0+vec2(x,y)*uPx).rgb*w; } o=vec4(texture(tHi,uv0).rgb+c*.82,1); }`, { ...U('tI', 'tHi'), uPx: { value: new THREE.Vector2() } });

    // Everything optical that happens in the lens: gravity bends light here, time drains colour, then the grade.
    this.pComp = this.pass('composite', `${H}${ATMOS}
      uniform sampler2D tI,tVo,tBl,tLn,tEx; uniform vec4 uLens[3]; uniform float uAsp,uRew,uStasis,uHurt,uExpo; uniform vec4 uGrade; uniform vec3 uTintS,uTintH; uniform vec4 uWave; out vec4 o;
      // AgX: bright, saturated light rolls off to white the way film does instead of clipping to a flat hue
      vec3 agx(vec3 v){ v=mat3(.842479062253094,.0423282422610123,.0423756549057051,.0784335999999992,.878468636469772,.0784336,.0792237451477643,.0791661274605434,.879142973793104)*max(v,1e-6); v=clamp((log2(v)+12.47393)/16.5,0.,1.); vec3 x2=v*v,x4=x2*x2; v=15.5*x4*x2-40.14*x4*v+31.96*x4-6.868*x2*v+.4298*x2+.1191*v-.00232; return v; }
      vec3 agxOut(vec3 v){ v=mat3(1.19687900512017,-.0528968517574562,-.0529716355144438,-.0980208811401368,1.15190312990417,-.0980434501171241,-.0990297440797205,-.0989611768448433,1.15107367264116)*v; return pow(max(v,0.),vec3(2.2)); }
      vec3 tone(vec3 x){ float ev=texelFetch(tEx,ivec2(0),0).r; x*=uExpo*exp2(clamp((-2.05-ev)*.62,-1.5,1.35)); vec3 v=agx(x); float l=dot(v,vec3(.2126,.7152,.0722)); v=pow(max(v,0.),vec3(1.28))*1.02; l=dot(v,vec3(.2126,.7152,.0722)); v=l+(v-l)*1.30; return agxOut(v); }
      void main(){
        vec2 uv=uv0; float dark=1.; float ring=0.;
        for(int i=0;i<3;i++) if(uLens[i].z>0.){ vec2 q=(uv0-uLens[i].xy)*vec2(uAsp,1.); float r=length(q), R=uLens[i].z; float zc=texture(tLn,uv0).r; 
          float b=R*R*2.6/max(r,R*.35); vec2 k=q/max(r,1e-4)*b*smoothstep(R*9.,R*2.,r); uv-=k/vec2(uAsp,1.)*uLens[i].w; dark*=mix(1.,smoothstep(R*.94,R*1.06,r),uLens[i].w); ring+=uLens[i].w*(exp(-pow((r-R*1.18)/(R*.09),2.))*1.6+exp(-pow((r-R*1.5)/(R*.4),2.))*.25); }
        if(uWave.z>0.){ vec2 q=(uv0-uWave.xy)*vec2(uAsp,1.); float r=length(q); float w=exp(-pow((r-uWave.z)/.05,2.)); uv-=q/max(r,1e-3)*w*uWave.w/vec2(uAsp,1.); }
        vec2 cc=uv0-.5; float ca=.0006+.004*uRew+.003*uHurt; vec3 c;
        c.r=texture(tI,uv+cc*ca).r; c.g=texture(tI,uv).g; c.b=texture(tI,uv-cc*ca).b;
        c+=texture(tVo,uv).rgb; c+=texture(tBl,uv).rgb*.075;
        c*=dark; c+=ring*vec3(.75,.55,1.25)*dark;
        vec4 sp=uVP*vec4(uCam+uSunDir*900.,1.); vec2 su=sp.xy/sp.w*.5+.5; // the sun in the lens
        if(sp.w>0.&&uSunDir.y>-.05&&all(lessThan(abs(su-.5),vec2(.75)))){ float vis=0.; for(int i=0;i<6;i++){ vec2 k=clamp(su+vec2(cos(float(i)*1.05),sin(float(i)*1.05))*vec2(.009/uAsp,.009)*float(1+(i&1)),.002,.998); vis+=step(1500.,texture(tLn,k).r)*sat(texture(tI,k).g*.7-.35); } vis=vis/6.*(1.-uStorm)*(1.-uNight)*smoothstep(.75,.4,max(abs(su.x-.5),abs(su.y-.5)));
          if(vis>.002){ vec2 q=(uv0-su)*vec2(uAsp,1.), ax=(vec2(.5)-su)*vec2(uAsp,1.); float r=length(q); vec3 fl=uSunCol*(.30*exp(-r*2.6)+.16*exp(-r*r*60.)+.10*exp(-abs(q.y)*70.)*exp(-abs(q.x)*2.2));
            float hr=length(q)-.52; fl+=vec3(exp(-pow((hr+.018)*46.,2.)),exp(-pow(hr*46.,2.)),exp(-pow((hr-.018)*46.,2.)))*.022*smoothstep(-.2,1.,dot(q,ax)/max(r*length(ax),1e-3));
            for(int i=0;i<4;i++){ float t=float[4](.55,1.22,1.6,2.15)[i], R=float[4](.028,.05,.095,.17)[i]; float d=length(q-ax*t*1.)/R; fl+=vec3[4](vec3(.5,.9,.6),vec3(1.,.7,.35),vec3(.35,.7,.8),vec3(.8,.5,.9))[i]*smoothstep(1.,.86,d)*(.35+.65*smoothstep(.2,1.,d))*.030; }
            c+=fl*vis; } }
        c=tone(c);
        float l=dot(c,vec3(.27,.62,.11));
        c=mix(vec3(l),c,uGrade.x*(1.-.55*uRew-.5*uStasis)); c=mix(c,c*c*(3.-2.*c),uGrade.y*.35);
        c=mix(c*uTintS*2.,c,smoothstep(0.,.5,l)); c=mix(c,c*uTintH*1.0,smoothstep(.45,1.,l));
        c=mix(c,vec3(l)*vec3(1.12,.98,.72)+.02,uRew*.55); c+=uHurt*vec3(.25,-.02,-.02)*dot(cc,cc)*2.;
        float vg=1.-dot(cc,cc)*(.62+.5*uRew); c*=vg;
        o=vec4(pow(sat3(c),vec3(1./2.2)),1.);
      }`.replace('void main(){\n        vec2 uv=uv0;', 'vec3 sat3(vec3 c){return clamp(c,0.,1.);}\n      void main(){\n        vec2 uv=uv0;'), {
      ...U('tI', 'tVo', 'tBl', 'tLn', 'tEx'), uAsp: { value: 1 }, uRew: { value: 0 }, uStasis: { value: 0 }, uHurt: { value: 0 }, uExpo: { value: 1 }, uGrade: { value: new THREE.Vector4(1.12, 0.25, 0, 0) }, uTintS: { value: V3(0.5, 0.5, 0.5) }, uTintH: { value: V3(1, 1, 1) }, uWave: { value: new THREE.Vector4() } });
    // Oil paint: an edge-following Kuwahara filter. Each quadrant is a candidate brush stroke; the calmest wins.
    const R = [0, 2, 3, 4][q.paint];
    this.pPaint = R ? this.pass('paint', `${H} uniform sampler2D tI,tLn; uniform float uAmt; out vec4 o; float L(vec2 k){return dot(texture(tI,uv0+k/uRes).rgb,vec3(.3,.6,.1));}
      void main(){
        float gx=L(vec2(2,-2))+2.*L(vec2(2,0))+L(vec2(2,2))-L(vec2(-2,-2))-2.*L(vec2(-2,0))-L(vec2(-2,2)), gy=L(vec2(-2,2))+2.*L(vec2(0,2))+L(vec2(2,2))-L(vec2(-2,-2))-2.*L(vec2(0,-2))-L(vec2(2,-2));
        vec2 t=vec2(-gy,gx); float m=length(t); t=m>.02?t/m:vec2(.8,.6); float an=sat(m*2.5); vec2 nn=vec2(-t.y,t.x);
        float z=texture(tLn,uv0).r, sc=mix(.6,1.1,smoothstep(3.,30.,z))*uRes.y/900.; vec2 A=t*(1.+.9*an)*sc/uRes, Bv=nn*(1.-.35*an)*sc/uRes;
        vec3 mu[4]; vec3 sq[4]; float n=0.; for(int k=0;k<4;k++){mu[k]=vec3(0);sq[k]=vec3(0);}
        for(int j=0;j<=RAD;j++)for(int i=0;i<=RAD;i++){ vec2 a=A*float(i),b=Bv*float(j); float w=exp(-float(i*i+j*j)/float(RAD*RAD+1)); n+=w;
          vec3 c=texture(tI,uv0+a+b).rgb; mu[0]+=c*w; sq[0]+=c*c*w; c=texture(tI,uv0-a+b).rgb; mu[1]+=c*w; sq[1]+=c*c*w; c=texture(tI,uv0-a-b).rgb; mu[2]+=c*w; sq[2]+=c*c*w; c=texture(tI,uv0+a-b).rgb; mu[3]+=c*w; sq[3]+=c*c*w; }
        vec3 s=vec3(0); float w=0.; for(int k=0;k<4;k++){ vec3 e=mu[k]/n, v=abs(sq[k]/n-e*e); float q=1./(1.+pow(1500.*(v.r+v.g+v.b),4.)); s+=e*q; w+=q; }
        o=vec4(mix(texture(tI,uv0).rgb,s/max(w,1e-9),uAmt),1); }`, { ...U('tI', 'tLn'), uAmt: { value: 1 } }, { RAD: R }) : null;
    // Temporal super-resolution. The scene is drawn small and nudged by part of a pixel each frame; this gathers
    // those samples into a full-size picture that follows the world as the camera moves.
    this.pTaa = this.pass('taa', `${H} uniform sampler2D tI,tHist,tD,tPrevZ; uniform mat4 uPNJ; uniform vec2 uIn,uJit; uniform float uReset; uniform vec4 uActor; uniform vec3 uActorD; out vec4 o;
      vec3 Y(vec3 c){return vec3(dot(c,vec3(.25,.5,.25)),c.r-c.b,-.5*c.r+c.g-.5*c.b);} vec3 iY(vec3 c){float t=c.x-c.z*.5;float b=t-c.y*.5;return vec3(b+c.y,c.z+t,b);}
      vec3 hist(vec2 uv){ vec2 p=uv*uRes, c=floor(p-.5)+.5, f=p-c; vec2 w0=f*(-.5+f*(1.-.5*f)), w1=1.+f*f*(-2.5+1.5*f), w2=f*(.5+f*(2.-1.5*f)), w3=f*f*(-.5+.5*f), w12=w1+w2; vec2 a=(c-1.)/uRes, b=(c+w2/w12)/uRes, d=(c+2.)/uRes;
        vec4 s=vec4(texture(tHist,vec2(b.x,a.y)).rgb,1.)*w12.x*w0.y+vec4(texture(tHist,vec2(a.x,b.y)).rgb,1.)*w0.x*w12.y+vec4(texture(tHist,b).rgb,1.)*w12.x*w12.y+vec4(texture(tHist,vec2(d.x,b.y)).rgb,1.)*w3.x*w12.y+vec4(texture(tHist,vec2(b.x,d.y)).rgb,1.)*w12.x*w3.y; return max(s.rgb/s.a,0.); }
      void main(){
        vec2 q=uv0*uIn+uJit; ivec2 c=ivec2(floor(q)), mx=ivec2(uIn)-1; vec3 m1=vec3(0),m2=vec3(0),sum=vec3(0),lo=vec3(9),hi=vec3(-9); float w=0.,near=0.,zd=2.; ivec2 zc=c;
        for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ ivec2 i=clamp(c+ivec2(x,y),ivec2(0),mx); vec3 s=Y(texelFetch(tI,i,0).rgb); vec2 d=vec2(c+ivec2(x,y))+.5-q; float k=exp(-2.29*dot(d,d)); sum+=s*k; w+=k; near=max(near,k); m1+=s; m2+=s*s; if(x==0||y==0){lo=min(lo,s);hi=max(hi,s);} float z=texelFetch(tD,i,0).r; if(z<zd){zd=z;zc=i;} }
        vec3 cur=sum/w; m1/=9.; vec3 sd=sqrt(max(m2/9.-m1*m1,0.));
        vec3 P=worldAt(q/uIn,zd); vec3 a=P-uActor.xyz; if(zd<1.&&dot(a,a)<1.9&&P.y>uActor.w) P-=uActorD;
        vec4 pc=uPNJ*vec4(P,1.); vec2 pu=pc.xy/pc.w*.5+.5; bool off=uReset>.5||pc.w<.05||any(greaterThan(abs(pu-.5),vec2(.5))); vec4 hr=texture(tHist,pu); float n=off?0.:hr.a*64.;
        if(!off&&zd<1.){ float pz=texture(tPrevZ,pu).r; if(pz<pc.w*.93-.1) n=min(n,2.); } // something moved out of the way
        vec3 h=off?cur:Y(hist(pu)); vec3 e=max(sd*1.15,vec3(.004)); lo=min(lo,m1-e*.35); hi=max(hi,m1+e*.35); lo=max(lo,m1-e*1.6); hi=min(hi,m1+e*1.6);
        vec3 k=clamp(h,lo,hi); float clip=sat(length(h-k)*7.); n=mix(n,min(n,5.),clip); float move=sat(length((pu-uv0)*uRes)*.12);
        float al=mix(near*.16+.012,near*.22+.03,move); al=max(al,near/(n+1.)); if(n<.5) al=1.; vec3 r=mix(k,cur,clamp(al,0.,1.)); if(any(isnan(r))) r=cur;
        o=vec4(max(iY(r),0.),min(n+1.,63.)/64.); }`, { ...U('tI', 'tHist', 'tD', 'tPrevZ'), uPNJ: { value: this.prevNJ }, uIn: { value: new THREE.Vector2() }, uJit: { value: new THREE.Vector2() }, uReset: { value: 0 }, uActor: { value: new THREE.Vector4() }, uActorD: { value: V3() } });
    this.pFinal = this.pass('final', `${H} uniform sampler2D tI; uniform float uAmt,uSharp; out vec4 o; vec3 T(ivec2 k){return texelFetch(tI,clamp(ivec2(gl_FragCoord.xy)+k,ivec2(0),ivec2(uRes)-1),0).rgb;}
      void main(){
        vec3 m=T(ivec2(0)),a=T(ivec2(0,-1)),b=T(ivec2(-1,0)),c=T(ivec2(1,0)),d=T(ivec2(0,1)); vec3 lo=min(m,min(min(a,b),min(c,d))),hi=max(m,max(max(a,b),max(c,d)));
        vec3 am=sqrt(clamp(min(lo,1.-hi)/max(hi,1e-3),0.,1.)); vec3 w=-am*mix(.10,.2,uSharp); vec3 col=clamp((m+(a+b+c+d)*w)/(1.+4.*w),0.,1.);
        vec2 px=gl_FragCoord.xy*900./uRes.y; vec2 s=texture(tStroke,px/680.).gb-.5; col*=1.+(s.x+s.y)*.035*uAmt; float gr=fract(ign(gl_FragCoord.xy+mod(uFrame,61.)*3.17)+.5*ign(gl_FragCoord.yx*1.7+mod(uFrame,37.)))-.5; col+=gr*(.016*(1.-dot(col,vec3(.33)))+.004); o=vec4(col,1); }`, { ...U('tI'), uAmt: { value: 1 }, uSharp: { value: 0.75 } });
  }
  fs(mat, target) { this.fsMesh.material = mat; this.gl.setRenderTarget(target); this.gl.render(this.fsScene, this.fsCam); }

  // ---- frame -----------------------------------------------------------------------------------
  updateShadows(force) {
    const L = this.u.uKeyDir.value, up = Math.abs(L.y) > 0.98 ? V3(1, 0, 0) : V3(0, 1, 0), fwd = this.cam.getWorldDirection(V3()); fwd.y *= 0.4;
    const S = this.q.shadow, bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    this.cascades.forEach((c, i) => {
      if (i >= this.q.cascades) { this.u.uShM.value[i].makeScale(0, 0, 0).setPosition(9, 9, 9); return; }
      const every = [1, 2, 4][i]; if (!force && !c.dirty && (this.frame + i) % every) return; c.dirty = false;
      const lc = c.cam, centre = this.focus.clone().addScaledVector(fwd, c.r * 0.55);
      lc.matrixWorldAutoUpdate = true; // three leaves the world matrix alone while this is off
      lc.position.copy(centre).addScaledVector(L, 330); lc.up.copy(up); lc.lookAt(centre); lc.updateMatrixWorld();
      // snap to whole texels so shadows do not crawl
      const inv = lc.matrixWorldInverse.copy(lc.matrixWorld).invert(), p = centre.clone().applyMatrix4(inv), tx = 2 * c.r / S;
      const dx = p.x - Math.round(p.x / tx) * tx, dy = p.y - Math.round(p.y / tx) * tx, r = V3().setFromMatrixColumn(lc.matrixWorld, 0), u = V3().setFromMatrixColumn(lc.matrixWorld, 1);
      const o = V3(0, 0, 0).applyMatrix4(inv); const sx = o.x - Math.round(o.x / tx) * tx, sy = o.y - Math.round(o.y / tx) * tx;
      lc.position.addScaledVector(r, sx).addScaledVector(u, sy); lc.updateMatrixWorld(); lc.matrixWorldInverse.copy(lc.matrixWorld).invert(); lc.updateProjectionMatrix();
      this.u.uShM.value[i].copy(bias).multiply(lc.projectionMatrix).multiply(lc.matrixWorldInverse); this.u.uShR.value.setComponent(i, tx);
      this._cs.c = i; this._cs.m = lc.matrixWorldInverse.elements; this._cs.r = c.r; this._cs.L.copy(L); this._cs.lean = [0.1, 0.18, 0.3][i]; this._cs.tx = tx; this.onShadow?.(i, centre, c.r); for (const s of this.casters) s.cast(i, this);
      this.gl.setRenderTarget(c.rt); this.gl.clear(true, true, false); lc.matrixWorldAutoUpdate = false; this.gl.render(this.shScenes[i], lc);
    });
  }
  /** Could a ball at this place throw a shadow, into the cascade being drawn, that the eye would see? The ball is swept
   *  along the light and tested against the view, which is widened a little for cascades that are not redrawn every frame. */
  casts(x, y, z, r) {
    const q = this._cs, m = q.m, u = m[0] * x + m[4] * y + m[8] * z + m[12]; if (u > q.r + r || u < -q.r - r || r < q.tx * 3) return false; const v = m[1] * x + m[5] * y + m[9] * z + m[13]; if (v > q.r + r || v < -q.r - r) return false;
    if (this.reset > 0) return true; const c = this.cam.position, w = r + 3 + q.lean * Math.hypot(x - c.x, y - c.y, z - c.z), P = this.frustum.planes, L = q.L, S = 240;
    for (let i = 0; i < 4; i++) { const n = P[i].normal, d = n.x * x + n.y * y + n.z * z + P[i].constant; if (d < -w && d - (n.x * L.x + n.y * L.y + n.z * L.z) * S < -w) return false; }
    return true;
  }
  /** The same for a box, which hugs a hillside better. A hill far up the light can still shade what is close by. */
  castsBox(b) {
    const q = this._cs, m = q.m, x = (b.min.x + b.max.x) / 2, y = (b.min.y + b.max.y) / 2, z = (b.min.z + b.max.z) / 2, X = b.max.x - x, Y = b.max.y - y, Z = b.max.z - z;
    for (let k = 0; k < 2; k++) if (Math.abs(m[k] * x + m[4 + k] * y + m[8 + k] * z + m[12 + k]) > q.r + Math.abs(m[k]) * X + Math.abs(m[4 + k]) * Y + Math.abs(m[8 + k]) * Z) return false;
    const d = m[2] * x + m[6] * y + m[10] * z + m[14], e = Math.abs(m[2]) * X + Math.abs(m[6]) * Y + Math.abs(m[10]) * Z; if (d - e > 0 || d + e < -700) return false; if (this.reset > 0) return true;
    const c = this.cam.position, w = 3 + q.lean * Math.hypot(x - c.x, y - c.y, z - c.z), P = this.frustum.planes, L = q.L; for (let i = 0; i < 4; i++) { const n = P[i].normal, a = n.x * x + n.y * y + n.z * z + P[i].constant, r = w + Math.abs(n.x) * X + Math.abs(n.y) * Y + Math.abs(n.z) * Z; if (a < -r && a - (n.x * L.x + n.y * L.y + n.z * L.z) * 330 < -r) return false; }
    return true;
  }
  /** Is any of this ball in the picture, and is it bigger than a dot? */
  sees(x, y, z, r) {
    const P = this.frustum.planes; for (let i = 0; i < 6; i++) { const n = P[i].normal; if (n.x * x + n.y * y + n.z * z + P[i].constant < -r) return false; }
    const c = this.cam.position, a = x - c.x, b = y - c.y, d = z - c.z; return a * a + b * b + d * d < r * r * 360000;
  }
  /** Time one picture from the outside: from its first command until the graphics chip says that it is done. */
  stopwatch() {
    if (this.sw) return; const g = this.gl.getContext(), t0 = this.t0, f = this.sw = g.fenceSync(g.SYNC_GPU_COMMANDS_COMPLETE, 0); if (!f) return; g.flush();
    const poll = () => { const s = g.clientWaitSync(f, 0, 0), ms = performance.now() - t0; if (s === g.TIMEOUT_EXPIRED && ms < 500) { setTimeout(poll, 2); return; } g.deleteSync(f); this.sw = null; this.gpuMs = this.gpuMs ? this.gpuMs * 0.7 + ms * 0.3 : ms; }; setTimeout(poll, 2);
  }
  setCam(cam, w, h) {
    const u = this.u; if (cam === this.cam) { cam.matrixWorldAutoUpdate = true; cam.updateMatrixWorld(true); } cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    u.uCam.value.setFromMatrixPosition(cam.matrixWorld); u.uVP.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); u.uIVP.value.copy(u.uVP.value).invert(); u.uRes.value.set(w, h); this.frustum.setFromProjectionMatrix(u.uVP.value);
    cam.matrixWorldAutoUpdate = false;
  }
  geometryPass(v, cam) { this.gl.setRenderTarget(v.g); this.gl.clear(true, true, false); this.gl.render(this.scene, cam); }
  lightingPass(v, giTex, dst) {
    const c = this.pCloud.uniforms, ca = v.cloud[this.frame & 1]; c.tD.value = v.depth; c.tHist.value = v.cloud[(this.frame + 1) & 1].texture; c.uReset.value = this.reset > 0 || this.fresh > 0 ? 1 : 0; this.fs(this.pCloud, ca);
    const l = this.pLight.uniforms; l.tA.value = v.g.textures[0]; l.tB.value = v.g.textures[1]; l.tD.value = v.depth; l.tCl.value = ca.texture; l.tGI.value = giTex || this.black; l.uGI.value = giTex ? 1 : 0;
    this.fs(this.pLight, dst);
  }
  forwardPass(v, cam, lit) {
    this.pCopy.uniforms.tI.value = lit.textures[0]; this.fs(this.pCopy, v.scene);
    this.u.tScene.value = lit.textures[0]; this.u.tLin.value = lit.textures[1];
    this.gl.setRenderTarget(v.scene); this.gl.render(this.fxScene, cam);
  }
  render() {
    this.t0 = performance.now(); const v = this.view, u = this.u, cam = this.cam, gl = this.gl; gl.info.reset(); this.frame++; u.uFrame.value = this.frame;
    cam.matrixWorldAutoUpdate = true; cam.updateMatrixWorld(true); const cp = V3().setFromMatrixPosition(cam.matrixWorld);
    // the nearest lights win the 24 slots
    for (const l of this.lights) l.d = Math.hypot(l.x - cp.x, l.y - cp.y, l.z - cp.z) - l.radius * 1.5;
    this.lights.sort((a, b) => a.d - b.d); u.uLn.value = Math.min(24, this.lights.length);
    for (let i = 0; i < u.uLn.value; i++) { const l = this.lights[i]; u.uLp.value[i].set(l.x, l.y, l.z, l.radius); u.uLc.value[i].set(l.r, l.g, l.b, 0); } this.lights.length = 0;
    cam.matrixWorldInverse.copy(cam.matrixWorld).invert(); const at = this.prof; at?.gpu('Shadows'); this.updateShadows(this.reset > 0);
    // nudge the projection by part of a pixel so successive frames see between each other's samples
    const J = JIT[this.frame % (this.q.scale * this.dyn < 0.75 ? 16 : 8)]; this.setCam(cam, v.w, v.h); this.nj.copy(u.uVP.value); this.onView?.(cam); cam.projectionMatrix.elements[8] -= J[0] * 2 / v.w; cam.projectionMatrix.elements[9] -= J[1] * 2 / v.h; this.setCam(cam, v.w, v.h);
    const cur = v.lit[this.frame & 1], prv = v.lit[(this.frame + 1) & 1]; u.uPVP.value.copy(this.prev);
    at?.gpu('Scene'); this.geometryPass(v, cam);
    let gi = null;
    if (this.q.gi) {
      at?.gpu('Bounce light'); const g = this.pGI.uniforms, a = v.gi[this.frame & 1], b = v.gi[(this.frame + 1) & 1];
      g.tB.value = v.g.textures[1]; g.tD.value = v.depth; g.tPrev.value = prv.textures[0]; g.tPrevZ.value = prv.textures[1]; g.tHist.value = b.texture; g.uReset.value = this.reset > 0 || this.fresh > 0 ? 1 : 0; this.fs(this.pGI, a);
      const bl = this.pBlur.uniforms; bl.tB.value = v.g.textures[1]; bl.tD.value = v.depth;
      bl.tI.value = a.texture; bl.uDir.value.set(2 / v.w * 1.5, 0); this.fs(this.pBlur, v.giB[0]); bl.tI.value = v.giB[0].texture; bl.uDir.value.set(0, 2 / v.h * 1.5); this.fs(this.pBlur, v.giB[1]); gi = v.giB[1].texture;
    }
    at?.gpu('Sky and clouds'); if (this.frame % 4 === 0 || this.reset > 0) this.fs(this.pEnv, this.env); u.tEnv.value = this.env.texture; this.lightingPass(v, gi, cur); at?.gpu('Water and magic'); this.forwardPass(v, cam, cur); at?.gpu('Fog');
    const vo = this.pVol.uniforms; vo.tLn.value = cur.textures[1]; this.fs(this.pVol, v.vol[0]);
    const vb = this.pVolBlur.uniforms; vb.tI.value = v.vol[0].texture; vb.uDir.value.set(2 / v.w, 0); this.fs(this.pVolBlur, v.vol[1]); vb.tI.value = v.vol[1].texture; vb.uDir.value.set(0, 2 / v.h); this.fs(this.pVolBlur, v.vol[0]);
    at?.gpu('Glow and colour');
    const dn = this.pDown.uniforms, up = this.pUp.uniforms, bl = v.bloom; let src = v.scene.texture;
    bl.forEach(([t], i) => { dn.tI.value = src; dn.uFirst.value = i ? 0 : 1; dn.uPx.value.set(1 / t.width, 1 / t.height); this.fs(this.pDown, t); src = t.texture; });
    for (let i = bl.length - 2; i >= 0; i--) { up.tI.value = src; up.tHi.value = bl[i][0].texture; up.uPx.value.set(1 / bl[i + 1][0].width, 1 / bl[i + 1][0].height); this.fs(this.pUp, bl[i][1]); src = bl[i][1].texture; }
    const c = this.pComp.uniforms; c.tI.value = v.scene.texture; c.tVo.value = v.vol[0].texture; c.tBl.value = src; { const e = this.expo, i = this.frame & 1, x = this.pExp.uniforms; x.tI.value = v.scene.texture; x.tOld.value = e[1 - i].texture; x.uK.value = this.reset > 1 ? 1 : 0.035; this.fs(this.pExp, e[i]); c.tEx.value = e[i].texture; } c.tLn.value = cur.textures[1]; c.uAsp.value = v.w / v.h; this.fs(this.pComp, v.ldr);
    at?.gpu('Sharpening'); // gather into the full-size picture
    const t = this.pTaa.uniforms, A = this.actor, ho = this.hist[this.frame & 1]; u.uRes.value.set(this.ow, this.oh); t.tI.value = v.ldr.texture; t.tHist.value = this.hist[(this.frame + 1) & 1].texture; t.tD.value = v.depth; t.tPrevZ.value = this.fresh > 0 ? cur.textures[1] : prv.textures[1]; t.uIn.value.set(v.w, v.h); t.uJit.value.set(J[0], J[1]); t.uReset.value = this.reset > 0 ? 1 : 0;
    t.uActorD.value.subVectors(A.p, A.was); t.uActor.value.set(A.p.x, A.p.y + 1, A.p.z, A.p.y + 0.08); A.was.copy(A.p); this.fs(this.pTaa, ho); let last = ho;
    if (this.pPaint && this.paintAmount > 0.01) { const p = this.pPaint.uniforms; p.tI.value = last.texture; p.tLn.value = cur.textures[1]; p.uAmt.value = this.paintAmount; this.fs(this.pPaint, this.painted); last = this.painted; }
    this.pFinal.uniforms.tI.value = last.texture; this.pFinal.uniforms.uAmt.value = this.paintAmount; this.fs(this.pFinal, null); at?.gpu(null);
    this.prev.copy(u.uVP.value); this.prevNJ.copy(this.nj); cam.projectionMatrix.elements[8] += J[0] * 2 / v.w; cam.projectionMatrix.elements[9] += J[1] * 2 / v.h; cam.matrixWorldAutoUpdate = true; if (this.reset > 0) this.reset--; if (this.fresh > 0) this.fresh--;
  }
}
