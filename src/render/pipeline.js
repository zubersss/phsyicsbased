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
import { Veil } from './veil.js';
import { V3, clamp } from '../core/util.js';

/** `scale` is the share of output pixels traced each frame; `out` caps the output in megapixels. */
export const QUALITY = {
  low: { scale: 0.5, out: 1.1, shadow: 1024, gi: 0, giSteps: 0, vol: 8, clouds: 12, cloudRes: 0.4, paint: 0, grass: 0.4, bloom: 4, cascades: 2, particles: 128, water: 8, ssr: 0, contact: 0 },
  phone: { scale: 0.74, out: 2.6, shadow: 2048, gi: 1, giSteps: 7, vol: 14, clouds: 18, cloudRes: 0.5, paint: 1, grass: 1, bloom: 5, cascades: 3, particles: 192, water: 11, ssr: 1, contact: 6 },
  medium: { scale: 0.67, out: 2.4, shadow: 1536, gi: 1, giSteps: 7, vol: 14, clouds: 18, cloudRes: 0.5, paint: 1, grass: 0.8, bloom: 5, cascades: 3, particles: 192, water: 14, ssr: 1, contact: 6 },
  high: { scale: 0.72, out: 2.8, shadow: 2048, gi: 1, giSteps: 9, vol: 14, clouds: 34, cloudRes: 0.5, paint: 2, grass: 1, bloom: 6, cascades: 3, particles: 224, water: 16, ssr: 1, contact: 8 },
  ultra: { scale: 0.8, out: 4.2, shadow: 2048, gi: 1, giSteps: 12, vol: 18, clouds: 44, cloudRes: 0.5, paint: 3, grass: 1.1, bloom: 6, cascades: 3, particles: 256, water: 20, ssr: 1, contact: 9 },
};
/** A phone's screen is small: past this many pixels nobody can see the difference, and everybody can feel the heat. */
const HAND = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches, tier = (n, fine) => HAND && (n === 'ultra' || n === 'high') ? { ...QUALITY[n], out: fine ? 3.3 : 2.6, scale: n === 'ultra' ? 0.84 : 0.8 } : QUALITY[n];
const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
const JIT = Array.from({ length: 16 }, (_, i) => [halton(i + 1, 2) - 0.5, halton(i + 1, 3) - 0.5]);
const HF = THREE.HalfFloatType, NEAR = 0.12, FAR = 3600;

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

const WIDE = [[16, 54, 190], [16, 110, 300], [16, 170, 440]]; // half the width of the three shadow maps: on the ground, over the treetops, high up
/** What is seen through a globe or a rope of water over the sea is the sea, not the sand at the bottom of it: these are drawn before the water's surface is. */
const SEEN = `vec3 underSea(vec3 c,vec3 w){ float d=-4.-w.y; return d>.05?mix(c*vec3(.35,.75,.8),S(14.,74.,104.)*(uAmbSky*1.1+uKeyCol*.22),1.-exp(-d*.5)):c; }`;
export class Renderer {
  constructor(canvas, shared, qualityName) {
    THREE.ColorManagement.enabled = false;
    const gl = this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, stencil: false, depth: false, powerPreference: 'high-performance' });
    gl.outputColorSpace = THREE.LinearSRGBColorSpace; gl.autoClear = false; gl.info.autoReset = false; gl.debug.checkShaderErrors = shared.debug;
    // `flat` values belong to the last corner of a triangle in WebGL and to the first in Apple's Metal. Left alone, every such draw has its mesh rewritten,
    // in the middle of the pass. All corners agree here, so either will do; where the browser gives no choice, they are blended, which comes to the same.
    { const c = gl.getContext(), x = c.getExtension('WEBGL_provoking_vertex'), i = c.getExtension('WEBGL_debug_renderer_info'); x?.provokingVertexWEBGL(x.FIRST_VERTEX_CONVENTION_WEBGL); this.smooth = !x && /Apple/.test(String(c.getParameter(i ? i.UNMASKED_RENDERER_WEBGL : c.RENDERER))); }
    this.cam = new THREE.PerspectiveCamera(58, 1, NEAR, FAR); this.veil = new Veil();
    this.scene = new THREE.Scene(); this.fxScene = new THREE.Scene(); this.shScenes = [0, 1, 2].map(() => new THREE.Scene());
    for (const s of [this.scene, this.fxScene, ...this.shScenes]) s.matrixWorldAutoUpdate = false;
    this.fine = !!shared.fine; this.qname = qualityName; this.q = tier(qualityName, this.fine); this.dyn = 1; this.gpuMs = 0; this.paintAmount = 0;
    this.frame = 0; this.frustum = new THREE.Frustum(); this.pm = new THREE.Matrix4();
    const m4 = () => new THREE.Matrix4();
    this.u = Object.assign(shared.uniforms, {
      uCam: { value: V3() },
      uIVP: { value: m4() }, tDig: { value: null }, uDug: { value: 0 }, uBox: { value: new THREE.Vector4(-399, -399, 399, 399) }, uVP: { value: m4() }, uPVP: { value: m4() }, uPNJ: { value: m4() }, uStir: { value: 0 }, uRes: { value: new THREE.Vector2() }, uFrame: { value: 0 }, uMip: { value: new THREE.Vector2(0, 1) },
      tSh0: { value: null }, tSh1: { value: null }, tSh2: { value: null }, tLee: { value: null }, tGrove: { value: null }, uShM: { value: [m4(), m4(), m4()] }, uShR: { value: new THREE.Vector4(1, 1, 1, 1) },
      uLn: { value: 0 }, uLp: { value: Array.from({ length: 24 }, () => new THREE.Vector4()) }, uLc: { value: Array.from({ length: 24 }, () => new THREE.Vector4()) },
      uLens: { value: [0, 1, 2].map(() => new THREE.Vector4()) }, uPoolP: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) }, uPoolC: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) },
      tScene: { value: null }, tLin: { value: null }, tEnv: { value: null }, uSH: { value: Array.from({ length: 9 }, () => V3()) },
    });
    this.lights = [];
    this.fsScene = new THREE.Scene(); this.fsCam = new THREE.Camera();
    const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.fsMesh = new THREE.Mesh(tri); this.fsMesh.frustumCulled = false; this.fsScene.add(this.fsMesh);
    this.black = this.solid([0, 0, 0, 1]); this.prev = new THREE.Matrix4(); this.prevNJ = this.u.uPNJ.value; this.nj = new THREE.Matrix4();
    this.cascades = WIDE[0].map(r => ({ r, cam: new THREE.OrthographicCamera(-r, r, r, -r, 1, 700), centre: V3() }));
    this.onShadow = null; this.casters = new Set(); this.racks = []; this._cs = { L: V3(), u: [], r: 0, lean: 0 };
    this.env = this.target(128, 128, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); this.expo = [0, 1].map(() => this.target(1, 1, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }));
    this.buildPasses(); this.buildShadows();
  }
  solid(c) { const t = new THREE.DataTexture(new Uint8Array(c.map(v => v * 255)), 1, 1); t.needsUpdate = true; return t; }

  // ---- material factories ----------------------------------------------------------------------
  /** Opaque surface: writes the G-buffer, plus a matching depth-only variant for shadows. */
  surface({ name, attrs = '', uni = '', vary = '', fns = '', vert, was = '', alpha = '', alphaS = alpha, frag, uniforms = {}, side = THREE.FrontSide, flip = false, shadowSide }) {
    if (this.smooth) vary = vary.replace(/\bflat V\b/g, 'V'); // see the constructor
    // `was` works out `wold`, where this point stood in the last picture; without it the point is taken to belong to the still world
    this.uses(uniforms); const u = { ...this.u, ...uniforms, ...(this.rigid && { uRig: this.rigid }) }; if (was === 'drift') { attrs += ' in vec4 iM,iW;'; was = 'wold=wpos-iM.xyz-cross(iW.xyz,wpos-vec3(iA.w,iB.w,iC.w));'; } if (was) vary += '\n#ifndef SHADOW\nV vec3 vMo;\n#endif\n';
    const make = (name, u, attrs, first) => {
    const vs = `#define V out\n${COMMON}\n${/groundAt/.test(vert) ? GROUND : ''}\n${uni}\n${attrs}\nV vec3 vW; V vec3 vN;\n${vary}\n${fns}\nvoid main(){ vec3 wpos=position,wnor=vec3(0,1,0);\n${first}\n${vert}\n${was ? `#ifndef SHADOW\nvec3 wold=wpos; ${was} vMo=(wold-wpos)*uStir;\n#endif\n` : ''}vW=wpos; vN=wnor; gl_Position=projectionMatrix*viewMatrix*vec4(seenAt(wpos),1.); }`;
    const head = `#define V in\n#ifdef SHADOW\n#define LEAFT 0.\n#else\n#define LEAFT mod(uFrame,16.)*.61803\n#endif\n${COMMON}\n${OCT}\n${uni}\nV vec3 vW; V vec3 vN;\n${vary}\n`;
    const main = new THREE.ShaderMaterial({ name, glslVersion: THREE.GLSL3, uniforms: u, vertexShader: vs, side, fragmentShader: `${head}${GROUND}\n${MATS}\n${fns}\nlayout(location=0) out vec4 oA; layout(location=1) out vec4 oB; layout(location=2) out vec4 oC;\nvoid main(){ vec3 albedo=vec3(.5),N=normalize(vN); float gloss=.08,emis=0.,trans=0.,ao=1.,metal=0.;\n${alpha}\n${flip ? 'if(!gl_FrontFacing) N=-N;' : ''}\n${frag}\n oA=vec4(sqrt(clamp(albedo*ao,0.,1.)),metal>.02?.5+.5*metal:clamp(trans,0.,.98)*.5); oB=vec4(octE(normalize(N)),gloss,emis); ${was ? 'vec4 q0=uPNJ*vec4(vW,1.), q1=q0+uPNJ*vec4(vMo,0.); oC=vec4(q1.w>.05&&q0.w>.05?(q1.xy/q1.w-q0.xy/q0.w)*.5:vec2(0),0.,1.);' : 'oC=vec4(0);'} }` });
    const shadow = new THREE.ShaderMaterial({ name: name + '-shadow', glslVersion: THREE.GLSL3, uniforms: u, defines: { SHADOW: 1 }, vertexShader: vs, side: shadowSide ?? side, fragmentShader: `${head}${fns}\nout vec4 oA;\nvoid main(){\n${alphaS}\n oA=vec4(1.); }` });
    return { main, shadow }; };
    // The same for a heap (heap.js): where a thing stands is not handed over with it but looked up in a table.
    const out = make(name, u, attrs, ''); out.pooled = rows => make(name + '-heap', { ...u, tRows: rows }, attrs.replace(/in vec4 i[A-Z](,i[A-Z])*;/g, '') + ' in float aSlot; uniform highp sampler2D tRows; vec4 iA,iB,iC,iT,iM,iW;', '{ int sl=int(aSlot+.5); iA=texelFetch(tRows,ivec2(0,sl),0); iB=texelFetch(tRows,ivec2(1,sl),0); iC=texelFetch(tRows,ivec2(2,sl),0); iT=texelFetch(tRows,ivec2(3,sl),0);\n#ifndef SHADOW\n iM=texelFetch(tRows,ivec2(4,sl),0); iW=texelFetch(tRows,ivec2(5,sl),0);\n#endif\n}'); 
    // And for a rack (rack.js): the shape says where in the table its places begin, and which of them this is counts on from there.
    out.racked = (table, per, lines) => { const q = make(name + '-rack', { ...u, tRack: table }, attrs.replace(/in vec4 i[A-Z](,i[A-Z])*;/g, '') + ' in float aSlot; uniform highp sampler2D tRack; vec4 iA,iB,iC,iT,iM,iW;', `{ int k=int(texelFetch(tRack,ivec2(int(aSlot+.5),${lines}),0).r+.5)+gl_InstanceID; ivec2 q=ivec2((k&255)*${per},k>>8); iA=texelFetch(tRack,q,0); iB=texelFetch(tRack,q+ivec2(1,0),0); iC=texelFetch(tRack,q+ivec2(2,0),0); iT=texelFetch(tRack,q+ivec2(3,0),0);${per > 4 ? '\n#ifndef SHADOW\n iM=texelFetch(tRack,q+ivec2(4,0),0); iW=texelFetch(tRack,q+ivec2(5,0),0);\n#endif\n' : ''} }`); return q; };
    return out;
  }
  /** Forward effect drawn over the lit scene. Depth-tests by hand so shaders can also read depth. */
  fx({ name, attrs = '', uni = '', vuni = '', vary = '', fns = '', ffns = '', vert, frag, uniforms = {}, blend = 'premul', side = THREE.DoubleSide, defines = {}, soft = true, quick = '0.' }) { // quick: how much of what is drawn here is small and fast, so that the gathering of frames takes it at once instead of averaging it away
    if (this.smooth) vary = vary.replace(/\bflat V\b/g, 'V'); this.uses(uniforms); const pre = blend === 'none' ? { blending: THREE.NoBlending } : { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: blend === 'add' ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation };
    return new THREE.ShaderMaterial({
      name, glslVersion: THREE.GLSL3, uniforms: { ...this.u, ...uniforms }, depthTest: false, depthWrite: false, transparent: true, side, defines, ...pre,
      vertexShader: `#define V out\n${COMMON}\n${uni}\n${vuni}\n${attrs}\nV vec3 vW; V float vZ;\n${vary}\n${fns}\nvoid main(){ vec3 wpos=position;\n${vert}\nvW=wpos; gl_Position=projectionMatrix*viewMatrix*vec4(seenAt(wpos),1.); vZ=gl_Position.w; }`,
      fragmentShader: `#define V in\n${COMMON}\n${ATMOS}\n${SHADOWS}\n${VIEW}\nuniform sampler2D tScene,tLin;\n${SEEN}\n${uni}\nV vec3 vW; V float vZ;\n${vary}\n${fns}\n${ffns}\nlayout(location=0) out vec4 o; layout(location=1) out vec4 oQ;\nvoid main(){ vec2 suv=gl_FragCoord.xy/uRes; float sz=texture(tLin,suv).r; oQ=vec4(0); ${soft ? 'if(vZ>sz) discard;' : ''} o=vec4(0);\n${frag}\n{ float qk=sat(${quick}); oQ=vec4(qk,0.,0.,max(o.a,qk)); } }`,
    });
  }
  pass(name, frag, uniforms = {}, defines = {}) {
    (this.vital ||= new Set()).add(name);
    return new THREE.ShaderMaterial({ name, glslVersion: THREE.GLSL3, uniforms: { ...this.u, ...uniforms }, defines, depthTest: false, depthWrite: false, blending: THREE.NoBlending, vertexShader: FSV, fragmentShader: frag });
  }
  /** Hand every shader to the graphics driver at once: it works on several side by side, and the page stays alive while it does. */
  async ready(tell) {
    const gl = this.gl, c = gl.getContext(), all = new THREE.Scene(), x = c.getExtension('KHR_parallel_shader_compile'); for (const k in this) if (k[0] === 'p' && this[k]?.isShaderMaterial) all.add(new THREE.Mesh(this.fsMesh.geometry, this[k])); for (const m of this.later || []) all.add(new THREE.Mesh(this.fsMesh.geometry, m));
    for (const [S, cam] of [[this.scene, this.cam], [this.fxScene, this.cam], ...this.shScenes.map((q, i) => [q, this.cascades[i].cam]), [all, this.fsCam]]) { gl.compile(S, cam); await new Promise(r => setTimeout(r)); }
    if (!x) return; const P = gl.info.programs, t0 = performance.now(); for (let n = 0; performance.now() - t0 < 25000;) { n = P.filter(p => c.getProgramParameter(p.program, x.COMPLETION_STATUS_KHR)).length; tell?.(n / P.length); if (n >= P.length) break; await new Promise(r => setTimeout(r, 30)); }
  }
  /** Draw everything once, the sleeping effects too, so that no power has to wait for its shader the first time it is used. */
  rehearse() {
    const was = []; for (const S of [this.scene, this.fxScene, ...this.shScenes]) for (const m of S.children) { const g = m.geometry; if (!g) continue; was.push([m, m.visible, g, g.instanceCount, g.drawRange.count]); m.visible = true; if (g.instanceCount === 0) g.instanceCount = 1; if (g.drawRange.count === 0) g.drawRange.count = 3; }
    try { this.render(); } finally { for (const [m, v, g, n, d] of was) { m.visible = v; if (n !== undefined) g.instanceCount = n; g.drawRange.count = d; } }
  }
  /** One picture from its first command to its last pixel, in milliseconds: ask for a pixel and wait for it. */
  weigh() {
    const g = this.gl.getContext(), px = this.dot ||= new Uint8Array(4), wait = () => { this.gl.setRenderTarget(this.black1 ||= this.target(1, 1, { type: THREE.UnsignedByteType })); g.clearBufferfv(g.COLOR, 0, [0, 0, 0, 1]); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px); };
    wait(); const t = performance.now(); this.render(); wait(); return performance.now() - t;
  }
  /** Shaders the graphics chip would not take. Without a full-screen one there is no picture at all. */
  refused() { const c = this.gl.getContext(); if (c.isContextLost()) return ['context lost']; return this.gl.info.programs.filter(p => p.program && !c.getProgramParameter(p.program, c.LINK_STATUS)).map(p => p.name); }
  /** What each shader asks for: textures, attributes, uniform rows. Every phone gives a shader sixteen textures and few give it more. */
  needs() {
    const c = this.gl.getContext(), S = new Set([c.SAMPLER_2D, c.SAMPLER_3D, c.SAMPLER_CUBE, c.SAMPLER_2D_SHADOW, c.SAMPLER_2D_ARRAY, c.SAMPLER_2D_ARRAY_SHADOW, c.INT_SAMPLER_2D, c.UNSIGNED_INT_SAMPLER_2D]);
    return this.gl.info.programs.map(({ name, program: p }) => { let tex = 0, rows = 0; for (let i = c.getProgramParameter(p, c.ACTIVE_UNIFORMS) - 1; i >= 0; i--) { const u = c.getActiveUniform(p, i); if (S.has(u.type)) tex += u.size; else rows += u.size * (u.type === c.FLOAT_MAT4 ? 4 : u.type === c.FLOAT_MAT3 ? 3 : 1); } return { name, tex, rows, attrs: c.getProgramParameter(p, c.ACTIVE_ATTRIBUTES) }; });
  }
  /** Add geometry to the world. Returns { main, shadows } meshes sharing one world matrix. */
  add(geom, surf, { shadow = true, main = true, cascades = [0, 1, 2], matrix, order = 0 } = {}) {
    const out = { main: null, shadows: [] }, mk = (mat, scene) => {
      const m = new THREE.Mesh(geom, mat); m.frustumCulled = false; m.matrixAutoUpdate = false; m.matrixWorldAutoUpdate = false;
      if (matrix) m.matrixWorld = matrix; m.renderOrder = order; scene.add(m); return m;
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
  /** Queue a point light for this frame. `air` is how much of it the mist catches. */
  /** While space is bent, blocks of land are gathered generously; each thing in them is then asked for where it is really seen. q is moved there. */
  bentIn(q, r) {
    const B = this.bend, w = this.eye; B.out(q, q); const c = Math.max(0, B.cc - 1) * r, d = B.d; r += 1; for (let i = 0; i < 24; i += 4) if (w[i] * q.x + w[i + 1] * q.y + w[i + 2] * q.z + w[i + 3] < -r - c * Math.abs(w[i] * d.x + w[i + 2] * d.z)) return false; return true; // drawn out, a thing is longer only along the way
  }
  light(p, radius, r, g, b, air = 1) { if (this.bend?.on) { const k = this.bend.dim(p); r *= k; g *= k; b *= k; p = this.bend.out(p); } this.lights.push({ x: p.x, y: p.y, z: p.z, radius, r, g, b, air, d: 0 }); }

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
    v.g = this.target(w, h, { count: 3, depthBuffer: true, depthTexture: dt, minFilter: N, magFilter: N }); v.g.textures[0].type = THREE.UnsignedByteType; v.g.textures[2].format = THREE.RGFormat; v.depth = dt;
    v.lit = [0, 1].map(() => { const t = this.target(w, h, { count: 2 }); t.textures[1].format = THREE.RedFormat; t.textures[1].type = THREE.FloatType; t.textures[1].minFilter = t.textures[1].magFilter = N; return t; });
    v.scene = this.target(w, h, { count: 2 }); { const t = v.scene.textures[1]; t.format = THREE.RedFormat; t.type = THREE.UnsignedByteType; t.minFilter = t.magFilter = THREE.NearestFilter; } const hw = w >> 1, hh = h >> 1;
    v.gi = [0, 1].map(() => this.target(hw, hh)); v.giB = [0, 1].map(() => this.target(hw, hh)); v.vol = [0, 1, 2, 3].map(() => this.target(w >> 2, h >> 2));
    v.ldr = this.target(w, h, { type: THREE.UnsignedByteType }); v.move = [0, 1].map(() => this.target(w, h, { minFilter: N, magFilter: N }));
    v.bloom = []; for (let i = 0, a = hw, b = hh; i < this.q.bloom; i++) { v.bloom.push([this.target(a, b), this.target(a, b)]); a >>= 1; b >>= 1; if (a < 4 || b < 4) break; }
    const cw = Math.max(2, Math.ceil(w * this.q.cloudRes / 2) * 2), ch = Math.max(2, Math.ceil(h * this.q.cloudRes / 2) * 2); v.cloud = [0, 1].map(() => this.target(cw, ch)); v.cloudQ = this.target(cw / 2, ch / 2); return v;
  }
  disposeView(v) { for (const x of [v.g, v.scene, v.ldr, ...v.move, ...v.cloud, v.cloudQ, ...v.lit, ...v.gi, ...v.giB, ...v.vol, ...v.bloom.flat()]) x?.dispose(); v.depth.dispose(); }
  /** The picture is built at (ow, oh), the screen's own pixels as far as the quality tier allows. */
  resize(w, h, dpr) {
    this.css = [w, h, dpr]; const k = Math.min(dpr, Math.sqrt(this.q.out * 1e6 / (w * h))), ow = Math.max(16, Math.round(w * k)), oh = Math.max(16, Math.round(h * k));
    if (this.ow !== ow || this.oh !== oh) { this.ow = ow; this.oh = oh; this.gl.setPixelRatio(1); this.gl.setSize(ow, oh, false); this.hist?.forEach(t => t.dispose()); this.painted?.dispose(); this.hist = [0, 1].map(() => this.target(ow, oh)); this.painted = this.target(ow, oh, { type: THREE.UnsignedByteType }); this.reset = 3; }
    const s = this.q.scale * this.dyn, rw = Math.max(16, Math.round(ow * s / 2) * 2), rh = Math.max(16, Math.round(oh * s / 2) * 2);
    { const b = Math.max(-1.1, Math.log2(Math.max(0.35, s)) - 0.3); this.u.uMip.value.set(b, 2 ** b); } // drawn small, shown large: textures must be as sharp as the picture they end up in
    if (this.view && this.view.w === rw && this.view.h === rh) return;
    if (this.view) this.disposeView(this.view); this.view = this.makeView(rw, rh, ow, oh); this.fresh = 2; this.fineTo = Math.max(20, Math.min(46, rw * 0.032));
    this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
  }
  setQuality(name) { this.qname = name; this.q = tier(name, this.fine); this.dyn = 1; this.buildPasses(); this.buildShadows(); if (this.view) { this.disposeView(this.view); this.view = null; this.ow = 0; } if (this.css) this.resize(...this.css); }

  // ---- full-screen passes ----------------------------------------------------------------------
  buildPasses() {
    const q = this.q, H = `${COMMON}${OCT}${VIEW}\nin vec2 uv0;\n`, U = (...n) => Object.fromEntries(n.map(k => [k, { value: null }]));
    this.pGI = this.pass('gi', `${H}
      uniform sampler2D tA,tB,tD,tPrev,tPrevZ,tHist,tOwn; uniform float uReset; out vec4 o;
      void main(){
        float d=texture(tD,uv0).r; if(d>=1.){o=vec4(0,0,0,1);return;}
        float z=linZ(d); if(z>240.){o=vec4(0,0,0,1);return;} vec3 P=worldAt(uv0,d), Nn=octD(texture(tB,uv0).xy); float far=smoothstep(140.,240.,z);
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
        vec4 cur=mix(vec4(sum,float(RAYS)-occ)/float(RAYS),vec4(0,0,0,1),far);
        vec4 pc=uPVP*vec4(P,1.); vec2 pu=pc.xy/pc.w*.5+.5+texture(tOwn,uv0).xy; float k=.09;
        if(uReset>.5||any(greaterThan(abs(pu-.5),vec2(.5)))||abs(texture(tPrevZ,pu).r-pc.w)>.05*pc.w+.12) k=1.;
        vec4 h=texture(tHist,pu); if(k>.9&&uReset<.5){ // just come into sight: what lies around it on the same ground knows the light better than one ray does
          vec4 s=vec4(0); float w=0.; for(int i=0;i<4;i++){ vec2 u=pu+(vec2(i&1,i>>1)-.5)*26./uRes; if(all(lessThan(abs(u-.5),vec2(.5)))&&abs(texture(tPrevZ,u).r-pc.w)<.05*pc.w+.12){ s+=texture(tHist,u); w+=1.; } } if(w>0.){ h=s/w; k=.3; } }
        o=mix(h,cur,k); if(bad(o)) o=vec4(0,0,0,1);
      }`, U('tA', 'tB', 'tD', 'tPrev', 'tPrevZ', 'tHist', 'tOwn', 'uReset'), { RAYS: Math.max(1, q.gi), STEPS: Math.max(1, q.giSteps) });
    this.pBlur = this.pass('gi-blur', `${H} uniform sampler2D tI,tB,tD; uniform vec2 uDir; out vec4 o;
      void main(){ float d=texture(tD,uv0).r; float z=linZ(d); if(d>=1.||z>240.){o=vec4(0,0,0,1);return;} vec3 n=octD(texture(tB,uv0).xy); vec4 s=vec4(0); float w=0.;
        for(int i=-3;i<=3;i++){ vec2 u=uv0+uDir*float(i); float dz=linZ(texture(tD,u).r); float k=exp(-float(i*i)*.12)*exp(-abs(dz-z)/(z*.03+.05))*pow(max(dot(n,octD(texture(tB,u).xy)),0.),6.)+1e-5; s+=texture(tI,u)*k; w+=k; } o=s/w; }`, U('tI', 'tB', 'tD', 'uDir'));
    this.pBlur.uniforms.uDir.value = new THREE.Vector2();

    // Clouds: a simulated weather map gives the shapes, a 3D noise gives the edges, the ray march gives the light.
    // The shade of the hills over the whole land: a march toward the sun through a small copy of the heights, a few rows of it at a time.
    this.pLow = this.pass('low', `${COMMON} in vec2 uv0; out vec4 o; void main(){ float h=-1e3; for(int y=0;y<2;y++) for(int x=0;x<2;x++) h=max(h,landAt((uv0+(vec2(x,y)-.5)/2048.-.5)*LAND).r); o=vec4(h,0,0,1); }`);
    this.low ||= this.target(1024, 1024, { format: THREE.RedFormat }); this.low.texture.wrapS = this.low.texture.wrapT = THREE.MirroredRepeatWrapping; this.lowOld = true;
    this.pLee = this.pass('lee', `${COMMON} uniform vec3 uKeyDir; uniform sampler2D tLow; in vec2 uv0; out vec4 o; void main(){ vec2 xz=(uv0-.5)*LAND, d=uKeyDir.xz; float l=max(length(d),1e-3), k=uKeyDir.y/l, H=-1e3, T=0.; d/=l;
      for(int i=0;i<64;i++){ float f=float(i), t=5.+f*3.2+f*f*.29; if(t*k>390.) break; float y=textureLod(tLow,(xz+d*t)/LAND+.5,0.).r-t*k; if(y>H){H=y;T=t;} } o=vec4(H,T,0,1); }`, { tLow: { value: this.low.texture } });
    this.lee ||= this.target(1024, 1024, { format: THREE.RGFormat }); this.lee.texture.wrapS = this.lee.texture.wrapT = THREE.MirroredRepeatWrapping; this.lee.scissorTest = true; this.u.tLee.value = this.lee.texture; this.leeDir = V3(); this.leeAt = 0;
    // One pixel in four is marched each frame, in turn; the pass after this one carries the others over from where they were.
    this.pCloud = this.pass('clouds', `${H}${ATMOS}
      uniform sampler2D tCloudMap,tD; uniform sampler3D tVol; uniform vec3 uCloud; uniform float uCloudT; uniform vec2 uOff,uCS; out vec4 o;
      uniform float uAurora,uTower; uniform vec2 uCloudW;
      // curtains of light, marched upward from their hem: green below, violet where they thin out
      vec3 aurora(vec3 d,float j){ vec3 c=vec3(0); if(uAurora<.01||uStorm>.95||d.y<.06) return c; const mat2 M=mat2(.8,.6,-.6,.8);
        for(int i=0;i<16;i++){ float f=(float(i)+j)/16.; vec2 p=M*(d.xz/(d.y+.10)*(.9+f*.55)), w=vec2(vnoise(p*.9+uTime*.021),vnoise(p*.9+37.-uTime*.017))-.5; vec2 q=p+w*1.7;
          float b=abs(vnoise(vec2(q.x*1.15+uTime*.012,q.y*.42+3.))-.5), fold=smoothstep(.085,.0,b), ray=.45+.55*vnoise(vec2(q.y*9.+w.x*14.,uTime*.25)), a=fold*ray*exp(-f*2.6)*smoothstep(0.,.10,f+.03)*smoothstep(.38,.62,vnoise(p*.55+11.));
          c+=a*mix(vec3(.06,.95,.50),vec3(.50,.16,.95),smoothstep(.15,.85,f)); }
        return c*smoothstep(.06,.26,d.y)*uAurora*(1.-uStorm)*.34; }
      float roll(vec2 x){ return smoothstep(.3,.72,textureLod(tVol,vec3(x*.0021+uCloudT*.0011,.31),0.).r*.7+textureLod(tVol,vec3(x*.0066-uCloudT*.0017,.77),0.).r*.3); }
      float pouch(vec2 x){ return smoothstep(.34,.70,textureLod(tVol,vec3(x*.0105+uCloudT*.0009,.53),0.).r); } // the bags that hang from the belly of a storm
      float belly(vec2 x){ x+=(vec2(textureLod(tVol,vec3(x*.0031,.11),0.).r,textureLod(tVol,vec3(x*.0031,.63),0.).r)-.5)*95.; return roll(x)*.45+pouch(x)*.38+textureLod(tVol,vec3(x*.026,.21),0.).r*.24; }
      // a thunderhead: towers of cauliflower that boil up out of the deck where the air is charged, and at the ceiling of
      // the weather spread out into an anvil, smooth above, ragged and drawn downwind at its edge
      float tower(vec3 p,float fine){
        float H=p.y-uCloud.y-30., u=H/(uTower*860.); if(H<0.||u>1.) return 0.; vec2 dn=uCloudW; float anv=smoothstep(.68,.84,u);
        vec3 q=p*.00115+vec3(uCloudT*.0002,-uCloudT*.0011,0.); vec3 w=vec3(textureLod(tVol,q,0.).r,textureLod(tVol,q+.37,0.).r,0.)-.5; vec2 at=p.xz+w.xy*mix(170.,60.,anv)-dn*anv*(90.+300.*(u-.68));
        float c=textureLod(tCloudMap,at/uCloud.x+.5,0.).g; if(c<.07) return 0.; float th=mix(mix(.32,.66,smoothstep(.06,.66,u)),.22,anv), n=textureLod(tVol,p*.0034+vec3(0,-uCloudT*.0015,0),0.).r, b=textureLod(tVol,p*.0098+vec3(.2,-uCloudT*.003,.6),0.).r;
        float g=textureLod(tVol,p*.0019+vec3(.5,-uCloudT*.0009,.1),0.).r, x=(c-th)*2.1-(1.-g)*mix(.95,.16,anv)-(1.-n)*mix(.80,.34,anv)-(1.-b)*.36+mix(.88,.42,anv); x-=smoothstep(.93,1.,u)*2.+smoothstep(.80,.70,u)*anv*.8; if(x<=-.04) return 0.; if(fine>.5) x-=(.62-textureLod(tVol,p*.031,0.).r)*.30*(1.-smoothstep(0.,.5,x));
        return x<=0.?0.:smoothstep(0.,mix(.10,.5,anv),x)*mix(1.5,.75,anv); }
      float deck(vec3 p,float fine,vec4 m){ float ch=m.g;
        float h=(p.y-uCloud.y)/(uCloud.z-uCloud.y); if(h<0.||h>1.) return 0.; if(ch>.08){ h-=ch*(.30*roll(p.xz)+.16*(1.-pouch(p.xz))); if(h<0.) return 0.; } // a storm hangs in rolls and rags
        float cov=m.r; if(cov<.06) return 0.;
        float prof=smoothstep(0.,.10,h)*smoothstep(1.,.30+.35*ch,h/max(.24,min(1.,cov*1.3))), top=cov*1.42*prof; if(top<.02) return 0.;
        vec3 q=p*.0040+vec3(uCloudT*.0006,0,uCloudT*.0004); float n=textureLod(tVol,q,0.).r, b=textureLod(tVol,q*2.9+.4,0.).r, x=top-(1.-n*.62-b*.30)*(1.02-ch*.38); x-=smoothstep(.30,.0,h)*(1.-n)*.62*(1.-ch); // the underside is as uneven as the top
        if(x<=-.06) return 0.; if(fine>.5) x-=(.64-textureLod(tVol,q*8.7,0.).r)*.44*(1.-smoothstep(.0,.42,x)); // the finest curls only gnaw at the rim
        return x<=0.?0.:smoothstep(0.,.13,x)*(.45+x*1.5);
      }
      float dens(vec3 p,float fine,out float ch){ vec4 m=textureLod(tCloudMap,p.xz/uCloud.x+.5,0.); ch=m.g; float s=p.y<uCloud.z?deck(p,fine,m):0.; if(uTower>.02) s=max(s,tower(p,fine)); return s; }
      void main(){
        vec2 uv=(floor(gl_FragCoord.xy)*2.+uOff+.5)/uCS, e=1.6/uCS; if(max(max(texture(tD,uv).r,max(texture(tD,uv+e).r,texture(tD,uv-e).r)),max(texture(tD,uv+vec2(e.x,-e.y)).r,texture(tD,uv+vec2(-e.x,e.y)).r))<1.){o=vec4(0,0,0,1);return;}
        vec3 d=normalize(worldAt(uv,1.)-uCam); if(d.y<.015){o=vec4(0,0,0,1);return;}
        float jt=ign(gl_FragCoord.xy+5.588*mod(floor(uFrame*.25),32.)); vec3 au=aurora(d,jt); float t0=(uCloud.y-uCam.y)/d.y,t1=(uCloud.z-uCam.y)/d.y; if(t0>4600.||t1<0.){o=vec4(au,1);return;} float tb=t0; t0=max(t0,0.); t1=min(t1,t0+900.); float tk=t1, more=0.; if(uTower>.02){ t1=min((uCloud.z+uTower*760.-uCam.y)/d.y,t0+3800.); more=1.; }
        float sa=(tk-t0)/float(CSTEPS), sb=max(sa,min(74.,(t1-tk)/float(CSTEPS))), st=sa, ds=st, t=t0+st*jt; int gap=0, most=CSTEPS+6+int(more)*CSTEPS*2; float T=1.; vec3 L=vec3(0); float mt=0.,mw=0.;
        float mu=dot(d,uKeyDir), fw=max(mu,0.), ph=.44+.75*pow(fw,5.)+1.35*pow(fw,26.);
        for(int i=0;i<most&&t<t1;i++){ if(t>tk&&st<sb){ if(ds==st) ds=sb; st=sb; } vec3 p=uCam+d*t; float ch; float s=dens(p,1.,ch);
          if(s>.002){ gap=0; if(ds==st&&st>9.){ ds=max(st*.3,6.); t+=ds-st; continue; } // long strides through clear air; where a cloud begins, one stride back and on in short steps
            float hi=smoothstep(60.,260.,p.y-uCloud.y), k=1.+hi*3.2, a=exp(-s*ds*mix(.052,.034,hi)), c2, sh=dens(p+uKeyDir*7.*k,1.,c2)*11.+dens(p+uKeyDir*26.*k,0.,c2)*27.+dens(p+uKeyDir*84.*k,0.,c2)*78.; sh*=1.+hi*.8; ch*=1.-hi;
            // light that has bounced inside the cloud: each bounce sees a thinner cloud and forgets where the sun was
            float li=exp(-sh*.050)*ph*1.15+exp(-sh*.015)*.46+exp(-sh*.0042)*.24; li*=1.-.35*exp(-s*3.)*(1.-fw);
            float h=(p.y-uCloud.y)/(uCloud.z-uCloud.y);
            vec3 am=mix(uAmbSky*.52+uSkyHor*.10,uSkyTop*.50+uSkyMid*.62,smoothstep(-.04,.55,h)); am*=.72+.42*exp(-sh*.022); if(ch>.08){ vec2 lw=normalize(uKeyDir.xz+1e-3); float b0=belly(p.xz), b1=belly(p.xz+lw*22.), w=sat(ch*1.4); am=mix(am,dot(am,vec3(.3,.5,.2))*vec3(.97,.98,1.08),w*.85); am*=mix(1.,clamp(.12+.52*b0*b0+(b0-b1)*1.15,.07,1.),w); } // heavy grey, not blue; each bag is lit from the side the light is on
            vec3 kc=uKeyCol*mix(1.,1./(1.-.72*uStorm),hi), c=mix(kc,vec3(dot(kc,vec3(.3,.6,.1))),.38)*li*.64*(1.-ch*.75)+am*mix(1.05,.62,hi); c+=uFlash*vec3(.55,.6,1.)*exp(-length(p.xz-(uCam.xz+uFlashDir.xz*260.))*.006)*2.4;
            c+=vec3(.42,.5,.56)*sat(ch-.55)*.03;
            L+=T*(1.-a)*c; mt+=t*T*(1.-a); mw+=T*(1.-a); T*=a; if(T<.02){T=0.;break;} }
          else if(ds<st&&++gap>2) ds=st;
          t+=ds; }
        if(mw>0.){ float dist=mt/mw, f=1.-exp(-pow(dist*mix(.00056,.00030,uTower),1.6)); L=mix(L,skyGrad(d)*(1.-T),f); }
        // rain hangs under it in grey curtains, and a storm that is still far off is known by them
        if(uTower>.02&&tb>260.){ float od=0., e=min(tb,3400.), dt=(e-220.)/10., az=atan(d.x,d.z)+dot(uCloudW,vec2(d.z,-d.x))*d.y*.3; for(int i=0;i<10;i++){ vec3 p=uCam+d*(220.+dt*(float(i)+.5)); vec2 x=p.xz+(uCloud.y-p.y)*uCloudW*.22; float r=smoothstep(.42,.85,textureLod(tCloudMap,x/uCloud.x+.5,0.).g); if(r>0.) od+=r*dt; } od*=.35+1.3*smoothstep(.36,.70,textureLod(tVol,vec3(az*2.4,uCloudT*.006,.3),0.).r*.65+textureLod(tVol,vec3(az*7.1,uCloudT*.011,.8),0.).r*.35); // streaked by where one looks, not by where a step falls: nothing to flicker
          float R=exp(-od*.0024*uTower*smoothstep(.015,.075,d.y)); vec3 rc=mix(uAmbSky*.62,uSkyHor*.34,.45)+uFlash*vec3(.3,.34,.5)*.5; L=L*R+rc*(1.-R); T*=R; }
        o=vec4(L+au*T,T); if(bad(o)) o=vec4(0,0,0,1);
      }`, { ...U('tD'), uOff: { value: new THREE.Vector2() }, uCS: { value: new THREE.Vector2() } }, { CSTEPS: q.clouds });
    this.pCloudR = this.pass('cloud-gather', `${H}
      uniform sampler2D tI,tHist; uniform vec3 uCloud; uniform vec2 uOff; uniform float uReset,uFlash; out vec4 o;
      void main(){
        vec3 d=normalize(worldAt(uv0,1.)-uCam); if(d.y<.005){o=vec4(0,0,0,1);return;} ivec2 px=ivec2(gl_FragCoord.xy), q=px/2, mx=textureSize(tI,0)-1; vec4 up=texture(tI,((gl_FragCoord.xy-.5-uOff)*.5+.5)/vec2(textureSize(tI,0))), lo=up, hi=up, av=vec4(0);
        for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec4 c=texelFetch(tI,clamp(q+ivec2(x,y),ivec2(0),mx),0); lo=min(lo,c); hi=max(hi,c); av+=c; }
        { vec4 k=hi-lo; up=mix(up,av/9.,smoothstep(.34,.10,max(max(k.r,k.g),max(k.b,k.a)))); } // where a cloud is soft its steps are smoothed away; a hard rim stays as it is
        float t=(mix(uCloud.y,uCloud.z,.3)-uCam.y)/d.y; t=t>0.?clamp(t,40.,3000.):600.; vec4 pc=uPVP*vec4(uCam+d*t,1.); vec2 pu=pc.xy/pc.w*.5+.5;
        if(uReset>.5||pc.w<.1||any(greaterThan(abs(pu-.5),vec2(.5)))){o=up;return;}
        vec4 h=clamp(texture(tHist,pu),lo-.03,hi+.03); bool own=px-q*2==ivec2(uOff); o=mix(h,up,uFlash>.05?.7:own?.22:.03); }`, { ...U('tI', 'tHist'), uOff: { value: new THREE.Vector2() }, uReset: { value: 0 } });

    this.pLight = this.pass('lighting', `${H}${ATMOS}${SHADOWS}
      uniform sampler2D tA,tB,tD,tGI,tCl; uniform float uGI;
      ${PBR} uniform vec4 uHero; uniform int uLn; uniform vec4 uLp[24],uLc[24],uPoolP[4],uPoolC[4]; uniform float uFlood; uniform int uKn; uniform vec4 uKp[3],uKo[3],uKm[3];
      layout(location=0) out vec4 o; layout(location=1) out vec4 oz;
      float stars(vec3 d){ vec3 q=d*190.; vec3 i=floor(q); float h=h31(i); vec3 c=fract(q)-.5; float tw=.65+.35*sin(uTime*2.+h*90.); return step(.9925,h)*smoothstep(.42,.0,length(c))*(.35+h*.0+fract(h*917.)*1.4)*tw; }
      // the last few centimetres of shadow that the shadow maps are too coarse to hold
      float contact(vec3 P,vec3 n,float z,float j){
        #if CONTACT
        if(z<80.){ float len=.14+z*.022; vec3 q=P+n*(.008+z*.0011); vec4 a=uVP*vec4(q,1.), b=uVP*vec4(q+uKeyDir*len,1.);
          for(int i=0;i<CONTACT;i++){ float s=(float(i)+j)/float(CONTACT); vec4 c=mix(a,b,s*s*.9+s*.1); vec2 u=c.xy/c.w*.5+.5; if(any(greaterThan(abs(u-.5),vec2(.5)))) break; float d=c.w-linZ(texture(tD,u).r); if(d>.0025*z+.006&&d<len*.9+.08){ float tl=texture(tA,u).a, thin=step(.1,tl)*step(tl,.5)*smoothstep(.0025*z+.01,.0045*z+.06,d); // a blade is no wall: what passes well behind it stays in the light
            if(thin<.9) return mix(mix(smoothstep(.2,1.,s)*.5,1.,thin),1.,smoothstep(55.,80.,z)); } } }
        #endif
        return 1.; }
      void main(){
        float d=texture(tD,uv0).r, z=linZ(d); vec3 P=worldAt(uv0,d), v=P-uCam; vec3 rd=normalize(v);
        if(d>=1.){
          vec3 c=skyGrad(rd); float mu=dot(rd,uSunDir);
          if(uNight>.01) c+=uNight*(1.-uStorm)*stars(rd)*vec3(.85,.92,1.)*smoothstep(0.,.2,rd.y);
          // the big flat sun
          float disc=smoothstep(.99885,.99905,mu); c=mix(c,uSunCol*2.6+vec3(.9,.75,.35),disc*(1.-uStorm*.9)*step(-.12,uSunDir.y));
          float hz=max(mu,0.); c+=mix(uSunCol,vec3(dot(uSunCol,vec3(.35,.5,.15))),.45)*(pow(hz,1100.)*1.3+pow(hz,170.)*.42+pow(hz,24.)*.13)*(1.-disc)*(1.-uStorm)*step(-.12,uSunDir.y); // the air itself shines round the sun, softly: anything with an edge here shows as stripes in every gap of the clouds
          vec3 md=-uSunDir; md=normalize(vec3(md.x,abs(md.y)*.8+.12,md.z)); float mm=dot(rd,md); c+=uNight*(smoothstep(.99955,.99965,mm)*vec3(1.5,1.6,1.7)*(.75+.25*vnoise(rd.xy*160.))+pow(max(mm,0.),220.)*vec3(.10,.13,.2));
          vec4 cl=texture(tCl,uv0); c=c*cl.a+cl.rgb;
          c=mix(c,skyGrad(normalize(vec3(rd.x,.03,rd.z))),smoothstep(.05,-.02,rd.y));
          o=vec4(c,1); oz=vec4(${FAR.toFixed(1)}); return;
        }
        vec4 A=texture(tA,uv0), B=texture(tB,uv0); vec3 al=A.rgb*A.rgb, Nn=octD(B.xy); float me=sat(A.a*2.-1.), tr=A.a>.5?0.:A.a*2., gl=sat(B.z), em=B.w, ro=clamp(1.-gl,.07,1.);
        float jt=.5+(ign(gl_FragCoord.xy+5.588*mod(uFrame,16.))-.5)*.55;
        float nl=dot(Nn,uKeyDir), li=mix(max(nl,0.),sat(nl*.55+.45)*sat(nl*.55+.45)*1.1,tr);
        float sh=li>.001||tr>.0?sunShadow(P+uKeyDir*tr*.12,Nn):0.; if(sh>.02) sh*=mix(contact(P,Nn,z,jt),1.,tr*.35); sh*=cloudShade(P);
        vec3 sun=uKeyCol*sh, V=-rd; float nv=max(dot(V,Nn),.03); vec3 F0=mix(vec3(.04),al,me), df=al*(1.-me);
        vec3 c=df*sun*li; float back=pow(max(dot(rd,uKeyDir),0.),4.)*tr; c+=al*(al+.12)*sun*(back*3.4+.30*tr*sat(-nl))*vec3(1.2,1.08,.62); // light through leaves, ears and cloth
        c+=ggx(Nn,V,uKeyDir,ro,F0)*sun*3.14159;
        vec4 gi=uGI>.5?texture(tGI,uv0):vec4(0,0,0,.92); float occ=mix(1.,gi.a,.95); vec4 pb=probeAt(P,Nn,normalize(reflect(rd,Nn)+vec3(0,.15,0))); float so=sat(pow(nv+occ,exp2(-8.*ro-1.))-1.+occ)*pb.a;
        vec3 mo=max(vec3(occ),((al*2.04-.33)*occ*occ+(al*-4.8+.64)*occ+(al*2.76+.69))*occ); // pale things bounce light inside their own creases
        float lw=smoothstep(.10,.55,tr); { float w=lw*.62; pb.rgb=mix(pb.rgb,dot(pb.rgb,vec3(.3,.5,.2))*vec3(1.10,1.02,.80),w); } // inside a crown the light has been through leaves, and is no longer blue
        c+=df*(pb.rgb*mo*1.05+gi.rgb*1.5);
        c+=(envAt(reflect(rd,Nn),ro)*so+gi.rgb*.6*(1.-so))*envBrdf(F0,ro,nv)*(1.-.72*lw);
        c+=tr*al*pow(1.-nv,3.)*pb.rgb*occ*.45; // fuzz and leaf edges catch the sky
        // whoever the picture is about is never lost in it: a little light from behind and above draws his outline, more of it where he stands in the dark
        { vec3 q=P-uHero.xyz; float in1=smoothstep(1.35,1.0,length(q.xz))*smoothstep(2.7,2.3,q.y)*smoothstep(.02,.2,q.y)*step(tr,.12)*uHero.w; if(in1>0.) in1*=smoothstep(.05,.16,P.y-min(landLow(P.xz).x,uHero.y+.35*length(q.xz))); if(in1>0.){ float dim=1.-smoothstep(.05,.7,sh*dot(uKeyCol,vec3(.33))); float ed=pow(1.-nv,2.6)*(.45+.55*sat(Nn.y+.35)); c+=in1*(ed*(uAmbSky*.30+uSkyHor*.15+vec3(.006,.008,.011))*(.35+.65*dim)*occ+al*(pb.rgb+vec3(.02,.024,.03))*.45*dim*occ); } }
        c+=al*uFlash*vec3(.7,.75,1.15)*1.5*max(0.,dot(Nn,uFlashDir)*.6+.4);
        float wl=landLow(P.xz).g+uFlood; if(uEbn>0) wl-=ebbAt(P.xz);
        for(int i=0;i<uLn;i++){ vec3 l=uLp[i].xyz-P; float r2=dot(l,l), R=uLp[i].w; if(r2>R*R) continue; float r=sqrt(r2); l/=r; float at=sat(1.-r/R); at=at*at/(.35+r2*.12); c+=uLc[i].rgb*at*(df*(max(dot(Nn,l)*.85+.15,0.)+tr*.4)*mix(1.,occ,.6)+ggx(Nn,V,l,max(ro,.16),F0)*2.2*max(dot(Nn,l),0.)); }
        // where a power reaches, its light lies on whatever is there, brightest towards the rim and drifting like light under water
        for(int i=0;i<4;i++){ vec4 q=uPoolP[i]; if(q.w<=0.) break; float r=distance(P,q.xyz)/q.w; if(r>=1.) continue; float m=1.-abs(vnoise(P.xz*.16+uTime*.23)-vnoise(P.zx*.16+9.-uTime*.19))*2.6; float hi=smoothstep(40.,260.,distance(P,uCam)); r+=.10*hi*(vnoise(P.xz*.045+uTime*.12)+.5*vnoise(P.xz*.13-uTime*.2)-.75); c+=(al*mix(1.,1.25,hi)+.035+.03*hi)*uPoolC[i].rgb*smoothstep(1.,mix(.93,.80,hi),r)*(.26+mix(1.15,2.8,hi)*pow(max(r,0.),mix(7.,6.,hi)))*(.45+1.3*sat(m)*sat(m))*(dot(uKeyCol,vec3(.36))+uAmbSky.g+.12); }
        // light rippling on the river bed
        if(P.y<wl-.02&&wl>-50.&&uFd2.w<.5){ float dp=wl-P.y; vec2 q=P.xz*.9+uKeyDir.xz*dp; float ca=1.-abs(vnoise(q*1.6+uTime*.55)-vnoise(q*1.6+7.-uTime*.45))*3.; c+=al*sun*pow(sat(ca),4.)*1.2*exp(-dp*.5); c*=mix(vec3(1),vec3(.42,.74,.72),sat(dp*.55)); }
        c+=al*em;
        // where a blade has just passed: a thread of light on everything it went through, there at once, however long the pieces take to notice
        for(int i=0;i<uKn;i++){ float h=abs(dot(P,uKp[i].xyz)-uKp[i].w), w=.010+z*.0011; if(h>w*9.) continue; vec3 q=P-uKo[i].xyz; float r=length(q), t=uKo[i].w; if(r>uKm[i].w||r>t*1100.||dot(q,uKm[i].xyz)<r*.42) continue; float e=t-r/1100.; c+=(mix(vec3(1.7,.9,3.2),vec3(2.8,2.6,3.4),exp(-e*9.))*smoothstep(w,w*.35,h)+vec3(.42,.16,.85)*exp(-h/w*.7)*.5)*exp(-e*2.1)*smoothstep(1.35,.9,e)*1.6; }
        vec4 f=fogAt(P); c=mix(c,f.rgb,f.a);
        if(bad(c)) c=vec3(0);
        o=vec4(min(c,vec3(60.)),1); oz=vec4(z);
      }`, { ...U('tA', 'tB', 'tD', 'tGI', 'tCl'), uGI: { value: 1 }, uHero: { value: this.hero = new THREE.Vector4() }, uKn: { value: 0 }, uKp: { value: [0, 1, 2].map(() => new THREE.Vector4()) }, uKo: { value: [0, 1, 2].map(() => new THREE.Vector4()) }, uKm: { value: [0, 1, 2].map(() => new THREE.Vector4()) } }, { CONTACT: q.contact });
    // The sky as a light source: a small octahedral HDR map, blurred by its own mip chain for rough surfaces.
    this.pEnv = this.pass('env', `${H}${ATMOS} uniform sampler2D tCloudMap; uniform vec3 uCloud; out vec4 o; void main(){ vec3 d=octD(uv0*2.-1.); vec3 g=uAmbGnd*(.55+uKeyCol*.32*max(uKeyDir.y,0.)); vec3 c=skyGrad(vec3(d.x,max(d.y,.0),d.z)); if(d.y>.03){ vec2 q=uCam.xz+d.xz*min((uCloud.y-uCam.y)/d.y,2400.); float k=texture(tCloudMap,q/uCloud.x+.5).r; float cv=smoothstep(.36,.72,k)*smoothstep(.03,.22,d.y); vec3 lit=uKeyCol*(.20+.34*pow(max(dot(d,uKeyDir),0.),3.))+uAmbSky*.7; c=mix(c,lit*(1.-.45*smoothstep(.6,.95,k)),cv*.85); } c+=uSunCol*pow(max(dot(d,uSunDir),0.),220.)*3.*(1.-uStorm); o=vec4(mix(g,c,smoothstep(-.10,.05,d.y)),1.); }`, {});

    // God rays: march the view ray through the shadow cascades and the cloud layer.
    this.pVol = this.pass('volumetrics', `${H}${ATMOS}${SHADOWS}
      uniform sampler2D tLn,tHist; uniform float uMist,uReset,uQuick; out vec4 o; uniform int uLn; uniform vec4 uLp[24],uLc[24];
      void main(){
        float z=texture(tLn,uv0).r; vec3 d=worldAt(uv0,.5)-uCam; d=normalize(d); vec4 c0=uVP*vec4(uCam+d,1.); float len=min(z/max(c0.w,.05),150.);
        float st=len/float(VSTEPS), t=st*ign(gl_FragCoord.xy+5.588*mod(uFrame,32.)); float mu=dot(d,uKeyDir), g=.5, ph=(1.-g*g)/pow(1.+g*g-2.*g*mu,1.5)*.068+.034; vec3 L=vec3(0); float a=0., tr=1.; // lit air also hides the lit air behind it
        for(int i=0;i<VSTEPS;i++){ vec3 p=uCam+d*t, q; float s=1.; int c=cascadeOf(p,q,.485,1); if(c>=0){ s=shTap(c,vec3(q.xy,q.z-.001)); if(c==2){ q=abs(q-.5); s=mix(s,1.,smoothstep(.34,.47,max(q.x,max(q.y,q.z)))); } } if(c!=1) s*=lee(p); /* the map ends softly, or its rim is drawn across the sky */ s*=cloudShade(p);
          float n=.55+.9*vnoise3(vec3(p.x*.09-uWindOff.x*.05,p.y*.14,p.z*.09-uWindOff.y*.05)); float de=uMist*n*exp(-max(p.y-uFogP.y,0.)*.028);
          a+=s*tr*de*st; tr*=exp(-de*st*.85); t+=st; }
        L=uKeyCol*a*ph;
        for(int i=0;i<uLn;i++){ vec3 q=uLp[i].xyz-uCam; float b=dot(q,d), h=sqrt(max(dot(q,q)-b*b,.02)); float x0=atan(-b/h), x1=atan((len-b)/h); L+=uLc[i].rgb*uLc[i].a*(x1-x0)/h*uMist*.55*smoothstep(uLp[i].w,uLp[i].w*.2,h); }
        o=vec4(L,z); vec4 pc=uPVP*vec4(uCam+d*len*.6,1.); vec2 pu=pc.xy/pc.w*.5+.5; if(uReset<.5&&all(lessThan(abs(pu-.5),vec2(.5)))){ vec4 h=texture(tHist,pu); if(abs(h.a-z)<z*.25+.6) o.rgb=mix(h.rgb,L,mix(.12,.6,uQuick)); }
      }`, { ...U('tLn', 'tHist'), uMist: { value: 0.02 }, uReset: { value: 0 }, uQuick: { value: 0 } }, { VSTEPS: q.vol });
    this.pVolBlur = this.pass('vol-blur', `${H} uniform sampler2D tI; uniform vec2 uDir; out vec4 o;
      void main(){ vec4 c=texture(tI,uv0); vec3 s=vec3(0); float w=0.; for(int i=-2;i<=2;i++){ vec4 t=texture(tI,uv0+uDir*float(i)); float k=exp(-float(i*i)*.28)*exp(-abs(t.a-c.a)/(c.a*.12+.3)); s+=t.rgb*k; w+=k; } o=vec4(s/w,c.a); }`, U('tI', 'uDir')); this.pVolBlur.uniforms.uDir.value = new THREE.Vector2();
    this.pExp = this.pass('exposure', `${H} uniform sampler2D tI,tOld; uniform float uK; out vec4 o; void main(){ float s=0.,w=0.; for(int y=0;y<9;y++)for(int x=0;x<13;x++){ vec2 u=(vec2(x,y)+.5+(h22(vec2(x,y)+mod(uFrame,64.))-.5)*.8)/vec2(13.,9.); float k=1.3-length(u-vec2(.5,.45)); vec3 c=texture(tI,u).rgb; s+=log2(clamp(dot(c,vec3(.25,.65,.10)),.004,12.))*k; w+=k; } float e=s/w; float old=texelFetch(tOld,ivec2(0),0).r; o=vec4(uK>.99||bad(old)?e:mix(old,e,uK)); }`, { ...U('tI', 'tOld'), uK: { value: 1 } });
    this.pCopy = this.pass('copy', `${H} uniform sampler2D tI; layout(location=0) out vec4 o; layout(location=1) out vec4 oQ; void main(){ o=texture(tI,uv0); oQ=vec4(0); }`, U('tI'));
    this.pDown = this.pass('bloom-down', `${H} uniform sampler2D tI; uniform vec2 uPx; uniform float uFirst; out vec4 o;
      // the glow travels in rgb; how bright each neighbourhood is, in stops, rides along in alpha
      vec4 s(vec2 k){ vec4 t=texture(tI,uv0+k*uPx); vec3 c=t.rgb; if(uFirst>.5){ t.a=log2(clamp(dot(c,vec3(.25,.65,.10)),.004,12.)); float l=max(c.r,max(c.g,c.b)); c*=smoothstep(.85,2.6,l); c=c/(1.+l*.06);} return vec4(c,t.a); }
      void main(){ o=s(vec2(0))*.25+(s(vec2(-1,-1))+s(vec2(1,-1))+s(vec2(-1,1))+s(vec2(1,1)))*.125+(s(vec2(-2,0))+s(vec2(2,0))+s(vec2(0,-2))+s(vec2(0,2)))*.0625; }`, { ...U('tI'), uPx: { value: new THREE.Vector2() }, uFirst: { value: 0 } });
    this.pUp = this.pass('bloom-up', `${H} uniform sampler2D tI,tHi; uniform vec2 uPx; out vec4 o;
      void main(){ vec4 c=vec4(0), h=texture(tHi,uv0); for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++){ float w=(x==0?2.:1.)*(y==0?2.:1.)/16.; c+=texture(tI,uv0+vec2(x,y)*uPx)*w; } o=vec4(h.rgb+c.rgb*.82,mix(h.a,c.a,.86)); }`, { ...U('tI', 'tHi'), uPx: { value: new THREE.Vector2() } });

    // Everything optical that happens in the lens: gravity bends light here, time drains colour, then the grade.
    this.pComp = this.pass('composite', `${H}${ATMOS}
      uniform sampler2D tI,tVo,tBl,tLn,tEx,tQk; uniform vec4 uLens[3]; uniform float uLensZ[3]; uniform float uAsp,uRew,uStasis,uHurt,uExpo; uniform vec4 uGrade; uniform vec3 uTintS,uTintH; uniform vec4 uWave,uSlit,uSlit2; out vec4 o;
      // AgX: bright, saturated light rolls off to white the way film does instead of clipping to a flat hue
      vec3 agx(vec3 v){ v=mat3(.842479062253094,.0423282422610123,.0423756549057051,.0784335999999992,.878468636469772,.0784336,.0792237451477643,.0791661274605434,.879142973793104)*max(v,1e-6); v=clamp((log2(v)+12.47393)/16.5,0.,1.); vec3 x2=v*v,x4=x2*x2; v=15.5*x4*x2-40.14*x4*v+31.96*x4-6.868*x2*v+.4298*x2+.1191*v-.00232; return v; }
      vec3 agxOut(vec3 v){ v=mat3(1.19687900512017,-.0528968517574562,-.0529716355144438,-.0980208811401368,1.15190312990417,-.0980434501171241,-.0990297440797205,-.0989611768448433,1.15107367264116)*v; return pow(max(v,0.),vec3(2.2)); }
      // The eye settles on the whole view, then a little on each part of it: deep shade opens up, the sky keeps its colour, and edges stay as crisp as they were.
      vec3 tone(vec3 x,float la){ float ev=texelFetch(tEx,ivec2(0),0).r; x*=uExpo*exp2(clamp((-1.92-ev)*.70,-1.5,1.7)+clamp((ev-la)*.22,-.12,.8)); vec3 v=agx(x); float l=dot(v,vec3(.2126,.7152,.0722)); v=pow(max(v,0.),vec3(1.28))*1.03; l=dot(v,vec3(.2126,.7152,.0722)); v=l+(v-l)*mix(.96,1.18,smoothstep(.02,.30,l)); return agxOut(v); }
      // the fog is worked out small; each pixel takes it from the neighbours that are as far away as it is
      vec3 mist(vec2 uv){ float z=texture(tLn,uv).r; ivec2 s=textureSize(tVo,0); vec2 p=uv*vec2(s)-.5, i=floor(p), f=p-i; vec3 c=vec3(0); float w=0.; for(int k=0;k<4;k++){ vec2 g=vec2(k&1,k>>1); vec4 t=texelFetch(tVo,clamp(ivec2(i+g),ivec2(0),s-1),0); vec2 b=mix(1.-f,f,g); float q=(b.x*b.y+.002)/(.03+abs(t.a-z)/(z+.1)); c+=t.rgb*q; w+=q; } return c/w; }
      // A black hole as it would be seen: the disc of burning gas lies nearly edge on, and the light of its far side is bent over the top of the shadow and under it. p: in radii of the shadow.
      vec4 well(vec2 p,float t){ p=mat2(.968,.249,-.249,.968)*p; float r=length(p), cs=cos(t*1.5), sn=sin(t*1.5); mat2 M=mat2(cs,sn,-sn,cs); vec2 d=vec2(p.x,p.y/.20); float rho=length(d); vec2 w=M*(d/max(rho,1e-3)), u=M*(p/max(r,1e-3)); float side=1.-.55*p.x/max(r,.4);
        float n=vnoise(vec2(rho*5.,0.)+w*1.4+7.)*.55+vnoise(vec2(rho*13.,3.)+w*3.1+31.)*.45; float a=smoothstep(1.30,1.75,rho)*smoothstep(5.2,2.0,rho+n*1.1)*(p.y<0.?1.:smoothstep(1.,1.05,r)), h=exp(-max(rho-1.5,0.)*.80);
        vec3 c=mix(vec3(1.,.20,.07),vec3(1.15,.68,.34),h)*(.22+1.6*n*n)*(.4+2.6*h)*side*a;
        float up=smoothstep(-.5,.6,p.y/max(r,1e-3)), R1=mix(1.30,2.25,up), n2=vnoise(vec2(r*8.,0.)+u*1.3+13.)*.6+vnoise(vec2(r*19.,5.)+u*2.7+3.)*.4, b=smoothstep(1.03,1.12,r)*smoothstep(R1,mix(1.08,R1,.35),r)*(1.-a*.9); float h2=exp(-max(r-1.1,0.)*1.9);
        c+=mix(vec3(1.,.22,.09),vec3(1.15,.66,.34),h2)*(.25+1.4*n2*n2)*(.3+2.0*h2)*side*b; c+=vec3(1.1,.85,.7)*exp(-pow((r-1.035)/.022,2.))*2.6*(1.-a*.8)*side; c+=vec3(.42,.16,.55)*.55*exp(-max(r-1.,0.)*1.1)*step(1.,r);
        return vec4(c,sat(a*(.35+n)+b*(.35+n2)*.8)*.85); }
      void main(){
        vec2 uv=uv0; float dark=1.; vec4 ring=vec4(0);
        for(int i=0;i<3;i++) if(uLens[i].z>0.){ vec2 q=(uv0-uLens[i].xy)*vec2(uAsp,1.); float r=length(q), R=uLens[i].z; float zc=texture(tLn,uv0).r; 
          float b=R*R*2.6/max(r,R*.35); vec2 k=q/max(r,1e-4)*b*smoothstep(R*9.,R*2.,r); uv-=k/vec2(uAsp,1.)*uLens[i].w; float on=uLens[i].w*smoothstep(uLensZ[i]*.94,uLensZ[i],zc); dark*=mix(1.,smoothstep(R*.96,R*1.03,r),on); if(r<R*6.5&&on>0.){ vec4 g=well(q/R,uTime)*on; ring=vec4(ring.rgb+g.rgb,max(ring.a,g.a)); } }
        if(uWave.z>0.){ vec2 q=(uv0-uWave.xy)*vec2(uAsp,1.); float r=length(q); float w=exp(-pow((r-uWave.z)/.05,2.)); uv-=q/max(r,1e-3)*w*uWave.w/vec2(uAsp,1.); }
        float cut=0.; if(uSlit2.z>0.){ vec2 q=(uv0-uSlit.xy)*vec2(uAsp,1.); float s=dot(q,vec2(-uSlit.w,uSlit.z)), t=abs(dot(q,uSlit.zw))/uSlit2.x; uv+=uSlit.zw/vec2(uAsp,1.)*uSlit2.y*sign(s)*smoothstep(1.25,.9,t); cut=(exp(-abs(s)*900.)*2.2+exp(-abs(s)*130.)*.5)*smoothstep(1.02,.8,t)*uSlit2.z; } // a blade has passed: for a blink the two sides of the picture do not quite meet
        vec2 cc=uv0-.5; float ca=.0006+.0022*uRew+.003*uHurt; vec3 c;
        c.r=texture(tI,uv+cc*ca).r; c.g=texture(tI,uv).g; c.b=texture(tI,uv-cc*ca).b;
        c+=mist(uv); vec4 bl=texture(tBl,uv); c+=bl.rgb*.085;
        c*=dark*(1.-ring.a); c+=ring.rgb*exp2(clamp((texelFetch(tEx,ivec2(0),0).r+1.92)*.70,-1.7,1.5))*1.15+cut*vec3(1.5,1.1,2.3);
        vec4 sp=uVP*vec4(uCam+uSunDir*900.,1.); vec2 su=sp.xy/sp.w*.5+.5; // the sun in the lens
        if(sp.w>0.&&uSunDir.y>-.05&&all(lessThan(abs(su-.5),vec2(.75)))){ float vis=0.; for(int i=0;i<6;i++){ vec2 k=clamp(su+vec2(cos(float(i)*1.05),sin(float(i)*1.05))*vec2(.009/uAsp,.009)*float(1+(i&1)),.002,.998); vis+=step(1500.,texture(tLn,k).r)*sat(texture(tI,k).g*.7-.35); } vis=vis/6.*(1.-uStorm)*(1.-uNight)*smoothstep(.75,.4,max(abs(su.x-.5),abs(su.y-.5)));
          if(vis>.002){ vec2 q=(uv0-su)*vec2(uAsp,1.), ax=(vec2(.5)-su)*vec2(uAsp,1.); float r=length(q); vec3 fl=uSunCol*(.30*exp(-r*2.6)+.16*exp(-r*r*60.)+.10*exp(-abs(q.y)*70.)*exp(-abs(q.x)*2.2));
            float hr=length(q)-.52; fl+=vec3(exp(-pow((hr+.018)*46.,2.)),exp(-pow(hr*46.,2.)),exp(-pow((hr-.018)*46.,2.)))*.022*smoothstep(-.2,1.,dot(q,ax)/max(r*length(ax),1e-3));
            for(int i=0;i<4;i++){ float t=float[4](.55,1.22,1.6,2.15)[i], R=float[4](.028,.05,.095,.17)[i]; float d=length(q-ax*t*1.)/R; fl+=vec3[4](vec3(.5,.9,.6),vec3(1.,.7,.35),vec3(.35,.7,.8),vec3(.8,.5,.9))[i]*smoothstep(1.,.86,d)*(.35+.65*smoothstep(.2,1.,d))*.030; }
            c+=fl*vis; } }
        c=tone(c,bl.a);
        float l=dot(c,vec3(.27,.62,.11));
        c=mix(vec3(l),c,uGrade.x*(1.-.32*uRew-.34*uStasis)); c=mix(c,c*c*(3.-2.*c),uGrade.y*.35);
        c=mix(c*uTintS*2.,c,smoothstep(0.,.5,l)); c=mix(c,c*uTintH*1.0,smoothstep(.45,1.,l));
        c=mix(c,c*vec3(1.16,1.,.74)+vec3(l)*vec3(.22,.13,-.02),uRew*.8); c+=vec3(.30,.17,.045)*uRew*smoothstep(.10,.42,dot(cc,cc))*(.55+.45*l); c+=uHurt*vec3(.25,-.02,-.02)*dot(cc,cc)*2.;
        float vg=1.-dot(cc,cc)*(.46-.12*uRew); c*=vg;
        o=vec4(pow(sat3(c),vec3(1./2.2)),texture(tQk,uv).r);
      }`.replace('void main(){\n        vec2 uv=uv0;', 'vec3 sat3(vec3 c){return clamp(c,0.,1.);}\n      void main(){\n        vec2 uv=uv0;'), {
      ...U('tI', 'tVo', 'tBl', 'tLn', 'tEx', 'tQk'), uLensZ: { value: [0, 0, 0] }, uAsp: { value: 1 }, uRew: { value: 0 }, uStasis: { value: 0 }, uHurt: { value: 0 }, uExpo: { value: 1 }, uGrade: { value: new THREE.Vector4(1.12, 0.25, 0, 0) }, uTintS: { value: V3(0.5, 0.5, 0.5) }, uTintH: { value: V3(1, 1, 1) }, uWave: { value: new THREE.Vector4() }, uSlit: { value: new THREE.Vector4() }, uSlit2: { value: new THREE.Vector4() } });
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
        o=vec4(mix(texture(tI,uv0).rgb,s/max(w,1e-9),uAmt*mix(.85,.22,smoothstep(8.,70.,z))),1); }`, { ...U('tI', 'tLn'), uAmt: { value: 1 } }, { RAD: R }) : null;
    // Temporal super-resolution. The scene is drawn small and nudged by part of a pixel each frame; this gathers
    // those samples into a full-size picture that follows the world as the camera moves.
    // First, at the small size: where each pixel was a frame ago, and how many frames of memory it may believe (none if it was out of sight).
    this.pMove = this.pass('motion', `${H} uniform sampler2D tD,tPrevZ,tOwn,tWas; uniform vec2 uJit; uniform float uReset; out vec4 o;
      void main(){
        ivec2 c=ivec2(gl_FragCoord.xy), mx=ivec2(uRes)-1, zc=c; float zd=texelFetch(tD,c,0).r; const ivec2 X[4]=ivec2[4](ivec2(1,0),ivec2(-1,0),ivec2(0,1),ivec2(0,-1)); for(int i=0;i<4;i++){ ivec2 k=clamp(c+X[i],ivec2(0),mx); float z=texelFetch(tD,k,0).r; if(z<zd){zd=z;zc=k;} }
        vec3 P=worldAt(uv0,zd); vec4 pc=uPNJ*vec4(P,1.); vec2 pu=pc.xy/pc.w*.5+.5+(zd<1.?texelFetch(tOwn,zc,0).xy:vec2(0)); float go=zd<1.?length(texelFetch(tOwn,zc,0).xy*uRes):0.; bool off=uReset>.5||pc.w<.05||any(greaterThan(abs(pu-.5),vec2(.5))); float n=64.; if(!off&&zd<1.&&texture(tPrevZ,pu).r<pc.w*.95-.05) n=0.; // something moved out of the way
        if(!off&&uStir>.5&&go<.35&&texelFetch(tWas,clamp(ivec2(pu*uRes),ivec2(0),mx),0).w>2.) n=0.; // nor is the rim it dragged along with it any part of what lay behind
        o=vec4(pu-(gl_FragCoord.xy-uJit)/uRes,off?-1.:n,go); }`, { ...U('tD', 'tPrevZ', 'tOwn', 'tWas'), uJit: { value: new THREE.Vector2() }, uReset: { value: 0 } });
    this.pTaa = this.pass('taa', `${COMMON} in vec2 uv0; uniform sampler2D tI,tHist,tM; uniform vec2 uIn,uJit,uRes; out vec4 o;
      vec3 Y(vec3 c){return vec3(dot(c,vec3(.25,.5,.25)),c.r-c.b,-.5*c.r+c.g-.5*c.b);} vec3 iY(vec3 c){float t=c.x-c.z*.5;float b=t-c.y*.5;return vec3(b+c.y,c.z+t,b);}
      const ivec2 T9[9]=ivec2[9](ivec2(0),ivec2(1,0),ivec2(-1,0),ivec2(0,1),ivec2(0,-1),ivec2(1,1),ivec2(-1,1),ivec2(1,-1),ivec2(-1,-1));
      vec4 hist(vec2 uv){ vec2 p=uv*uRes, c=floor(p-.5)+.5, f=p-c; if(min(abs(f.x-.5),abs(f.y-.5))>.49) return texelFetch(tHist,ivec2(p),0); vec2 w0=f*(-.5+f*(1.-.5*f)), w1=1.+f*f*(-2.5+1.5*f), w2=f*(.5+f*(2.-1.5*f)), w3=f*f*(-.5+.5*f), w12=w1+w2; vec2 a=(c-1.)/uRes, b=(c+w2/w12)/uRes, d=(c+2.)/uRes; vec4 m=texture(tHist,b);
        vec4 s=vec4(texture(tHist,vec2(b.x,a.y)).rgb,1.)*w12.x*w0.y+vec4(texture(tHist,vec2(a.x,b.y)).rgb,1.)*w0.x*w12.y+vec4(m.rgb,1.)*w12.x*w12.y+vec4(texture(tHist,vec2(d.x,b.y)).rgb,1.)*w3.x*w12.y+vec4(texture(tHist,vec2(b.x,d.y)).rgb,1.)*w12.x*w3.y; return vec4(max(s.rgb/s.a,0.),m.a); }
      void main(){
        vec2 q=uv0*uIn+uJit; ivec2 mx=ivec2(uIn)-1, c=clamp(ivec2(floor(q)),ivec2(0),mx); vec4 mv=texelFetch(tM,c,0); vec2 pu=uv0+mv.xy; bool off=mv.z<0.||any(greaterThan(abs(pu-.5),vec2(.5))); vec4 hh=off?vec4(0):hist(pu); float n=off?0.:min(hh.a*64.,mv.z);
        // with little to remember, take this frame's samples more broadly: a touch softer, but smooth, where it used to be steps and grain
        float ripe=sat(n*.125), broad=mix(1.0,2.29,ripe); vec3 sum=vec3(0),m1=vec3(0),m2=vec3(0); float w=0.,wm=0.,cl=9.,qk=0.; const int N=9;
        for(int j=0;j<N;j++){ ivec2 i=c+T9[j]; vec4 s4=texelFetch(tI,clamp(i,ivec2(0),mx),0); vec3 s=Y(s4.rgb); vec2 d=vec2(i)+.5-q; float dd=dot(d,d), k=exp(-broad*dd), g=exp(-.6*dd); qk=max(qk,s4.a*k); sum+=s*k; w+=k; cl=min(cl,dd); m1+=s*g; m2+=s*s*g; wm+=g; }
        vec3 cur=sum/w; float near=mix(1.,exp(-2.29*cl),ripe); m1/=wm; vec3 e=max(sqrt(max(m2/wm-m1*m1,0.))*mix(2.5,1.5,sat(length(mv.xy*uRes)*.6)),vec3(.004)), h=off?cur:Y(hh.rgb), k=clamp(h,m1-e,m1+e);
        float still=1.-sat(length(mv.xy*uRes)*.6), clip=sat(length(h-k)*mix(6.,3.,still)); n=mix(n,min(n,mix(4.,10.,still)),clip); float move=sat(length(mv.xy*uRes)*.12);
        // qk: small quick things, such as leaves, sparks, spray and threads of light, are taken as they are
        float al=mix(near*.16+.012,near*.22+.03,move); al=max(al,near/(n+1.)); al=max(al,qk*.72); if(n<.5) al=1.; vec3 r=mix(k,cur,clamp(al,0.,1.)); if(bad(r)) r=cur;
        o=vec4(max(iY(r),0.),min(n+1.,63.)/64.); }`, { ...U('tI', 'tHist', 'tM'), uIn: { value: new THREE.Vector2() }, uJit: { value: new THREE.Vector2() } });
    this.pFinal = this.pass('final', `${H} uniform sampler2D tI; uniform float uAmt,uSharp; out vec4 o; vec4 T4(ivec2 k){return texelFetch(tI,clamp(ivec2(gl_FragCoord.xy)+k,ivec2(0),ivec2(uRes)-1),0);} vec3 T(ivec2 k){return T4(k).rgb;}
      void main(){
        vec4 m4=T4(ivec2(0)); vec3 m=m4.rgb,a=T(ivec2(0,-1)),b=T(ivec2(-1,0)),c=T(ivec2(1,0)),d=T(ivec2(0,1)); vec3 lo=min(m,min(min(a,b),min(c,d))),hi=max(m,max(max(a,b),max(c,d)));
        float ripe=smoothstep(.02,.14,m4.a); if(ripe<1.){ vec3 e=T(ivec2(1,1))+T(ivec2(-1,1))+T(ivec2(1,-1))+T(ivec2(-1,-1)); m=mix((m*2.+(a+b+c+d)*1.5+e)/12.,m,ripe); } // what has only just come into sight is a little soft for a moment, never speckled
        vec3 am=sqrt(clamp(min(lo,1.-hi)/max(hi,1e-3),0.,1.)); vec3 w=-am*mix(.10,.23,uSharp)*mix(.3,1.,smoothstep(.03,.2,m4.a)); vec3 col=clamp((m+(a+b+c+d)*w)/(1.+4.*w),0.,1.); { int R=max(3,int(uRes.y/150.)); vec3 e=(T(ivec2(R,R))+T(ivec2(-R,R))+T(ivec2(R,-R))+T(ivec2(-R,-R)))*.25; float l=dot(m,vec3(.3,.6,.1)), g=dot(e,vec3(.3,.6,.1)); col=clamp(col*(1.+clamp((l-g)*.42,-.07,.07)*uSharp),0.,1.); } // a little relief: what is lighter than its surroundings, lighter still
        if(uAmt>.01){ vec2 px=gl_FragCoord.xy*900./uRes.y; vec2 s=texture(tStroke,px/680.).gb-.5; col*=1.+(s.x+s.y)*.035*uAmt; } o=vec4(col+(ign(gl_FragCoord.xy)-.5)*.004,1); }`, { ...U('tI'), uAmt: { value: 1 }, uSharp: { value: 0.9 } });
  }
  uses(uniforms) { (this.sets ||= new Set([this.u])).add(uniforms); }
  /** A phone's chip paints in tiles. Anything handed over half-way through makes it put the whole picture aside and fetch it
   *  back, an iPhone's above all, so the tables that changed (bones, brooks, floods) go before a pass begins, never during one. */
  send() {
    if (!this.moving || this.frame - this.sentAt > 50) { this.sentAt = this.frame; this.moving = new Set(); for (const S of this.sets) for (const k in S) { const t = S[k]?.value; if (t?.isDataTexture || t?.isDataArrayTexture) this.moving.add(t); } }
    const sent = this.sent ||= new WeakMap(); for (const t of this.moving) if (t.version > (sent.get(t) || 0)) { this.gl.initTexture(t); sent.set(t, t.version); }
  }
  /** Draw a scene into a fresh target. The clearing waits until every buffer has been handed over, or the chip would do it twice. */
  begin(scene, cam, target) { const gl = this.gl; this.send(); gl.setRenderTarget(target); gl.autoClear = true; gl.autoClearStencil = false; gl.render(scene, cam); gl.autoClear = false; }
  /** Say that what a target holds is not wanted: a phone's chip then neither loads it before drawing nor writes it back after. */
  forget(n = 1) { const g = this.glx ||= this.gl.getContext(), A = this.att ||= [1, 2, 3, 4].map(k => [0, 1, 2, 3].slice(0, k).map(i => g.COLOR_ATTACHMENT0 + i)); g.invalidateFramebuffer(g.FRAMEBUFFER, A[n - 1]); }
  fs(mat, target) { this.fsMesh.material = mat; this.gl.setRenderTarget(target); if (target && !target.scissorTest) this.forget(target.textures.length); this.gl.render(this.fsScene, this.fsCam); }

  /** Read part of a picture back without waiting for it: the graphics chip copies it aside, and it is fetched when that is done. */
  fetch(t, x, y, w, h, out) {
    const g = this.gl.getContext(), b = g.createBuffer(), was = this.gl.getRenderTarget(); this.gl.setRenderTarget(t); g.bindBuffer(g.PIXEL_PACK_BUFFER, b); g.bufferData(g.PIXEL_PACK_BUFFER, out.byteLength, g.STREAM_READ); g.readPixels(x, y, w, h, g.RGBA, g.UNSIGNED_BYTE, 0); g.bindBuffer(g.PIXEL_PACK_BUFFER, null); this.gl.setRenderTarget(was); const f = g.fenceSync(g.SYNC_GPU_COMMANDS_COMPLETE, 0); g.flush();
    return new Promise(done => { const poll = () => { if (g.clientWaitSync(f, 0, 0) === g.TIMEOUT_EXPIRED) { setTimeout(poll, 6); return; } g.deleteSync(f); g.bindBuffer(g.PIXEL_PACK_BUFFER, b); g.getBufferSubData(g.PIXEL_PACK_BUFFER, 0, out); g.bindBuffer(g.PIXEL_PACK_BUFFER, null); g.deleteBuffer(b); done(); }; setTimeout(poll, 6); });
  }
  // ---- frame -----------------------------------------------------------------------------------
  /** The land itself has changed: the shade of the hills is worked out anew, over the next few pictures. */
  reshade() { this.lowOld = true; this.leeDir.set(0, 0, 0); this.leeSoon = 6; }
  updateShadows(force) {
    const L = this.u.uKeyDir.value; if (this.lowOld) { this.lowOld = false; this.fs(this.pLow, this.low); }
    if (this.leeAt === 0 && (force || this.frame % 180 === 0 || this.leeDir.distanceToSquared(L) > 4e-6)) { const e = this.leeDir.distanceTo(L); this.leeN = this.leeSoon ? 8 : force || e > 0.05 ? 1 : e > 0.012 ? 4 : 32; this.leeSoon = 0; this.leeDir.copy(L); this.leeAt = this.leeN; }
    if (this.leeAt > 0) { const n = 1024 / this.leeN; this.lee.scissor.set(0, --this.leeAt * n, 1024, n); this.pLee.uniforms.uKeyDir.value = this.leeDir; this.fs(this.pLee, this.lee); }
    const up = Math.abs(L.y) > 0.98 ? V3(1, 0, 0) : V3(0, 1, 0), fwd = this.cam.getWorldDirection(V3()); fwd.y *= 0.4;
    const S = this.q.shadow, bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    // From high up nothing is near: the finest map rests, and the two wide ones are laid out over the land that is looked at.
    const eye = this.cam.position, gy = this.ground?.(eye.x, eye.z) ?? eye.y, H = eye.y - gy, was = this.lift || 0, lift = this.lift = H > (was > 1 ? 105 : 125) ? 2 : H > (was > 0 ? 38 : 48) ? 1 : 0;
    if (lift !== was) this.cascades.forEach((c, i) => { c.r = WIDE[lift][i]; const k = c.cam; k.left = k.bottom = -c.r; k.right = k.top = c.r; c.dirty = true; });
    this.cascades.forEach((c, i) => {
      if (lift && !i) { this.u.uShM.value[0].makeScale(0, 0, 0).setPosition(9, 9, 9); return; }
      if (i >= this.q.cascades) { this.u.uShM.value[i].makeScale(0, 0, 0).setPosition(9, 9, 9); return; }
      const late = this.strained; if (!force && !c.dirty && (this.frame + [0, 3, 5][i]) % (late ? [2, 6, 12] : [1, 4, 8])[i]) return; // the two wide maps take turns, never in the same frame
      c.dirty = false;
      const lc = c.cam, centre = this.focus.clone(); if (lift) { const f = this.cam.getWorldDirection(V3()), l = Math.hypot(f.x, f.z) || 1, D = Math.min(H * l / Math.max(-f.y, 0.1), H * 1.1 + c.r * 0.35); centre.set(eye.x + f.x / l * D, gy, eye.z + f.z / l * D); centre.y = this.ground(centre.x, centre.z); } else centre.addScaledVector(fwd, c.r * 0.55);
      lc.matrixWorldAutoUpdate = true; // three leaves the world matrix alone while this is off
      lc.position.copy(centre).addScaledVector(L, 330); lc.up.copy(up); lc.lookAt(centre); lc.updateMatrixWorld();
      // snap to whole texels so shadows do not crawl
      const inv = lc.matrixWorldInverse.copy(lc.matrixWorld).invert(), p = centre.clone().applyMatrix4(inv), tx = 2 * c.r / S;
      const dx = p.x - Math.round(p.x / tx) * tx, dy = p.y - Math.round(p.y / tx) * tx, r = V3().setFromMatrixColumn(lc.matrixWorld, 0), u = V3().setFromMatrixColumn(lc.matrixWorld, 1);
      const o = V3(0, 0, 0).applyMatrix4(inv); const sx = o.x - Math.round(o.x / tx) * tx, sy = o.y - Math.round(o.y / tx) * tx;
      lc.position.addScaledVector(r, sx).addScaledVector(u, sy); lc.updateMatrixWorld(); lc.matrixWorldInverse.copy(lc.matrixWorld).invert(); lc.updateProjectionMatrix();
      this.u.uShM.value[i].copy(bias).multiply(lc.projectionMatrix).multiply(lc.matrixWorldInverse); this.u.uShR.value.setComponent(i, tx);
      (c.at ||= V3()).copy(centre); this._cs.c = i; this._cs.m = lc.matrixWorldInverse.elements; this._cs.r = c.r; this._cs.L.copy(L); this._cs.lean = (late ? [0.18, 0.3, 0.45] : [0.1, 0.22, 0.36])[i]; this._cs.tx = tx; this.onShadow?.(i, centre, c.r); for (const r of this.racks) r.begin(i + 1); for (const s of this.casters) s.cast(i, this); for (const r of this.racks) r.end(i + 1);
      lc.matrixWorldAutoUpdate = false; this.begin(this.shScenes[i], lc, c.rt); this.forget();
    });
  }
  /** Could a ball at this place throw a shadow, into the cascade being drawn, that the eye would see? The ball is swept
   *  along the light and tested against the view, which is widened a little for cascades that are not redrawn every frame. */
  casts(x, y, z, r, crown = false) {
    const q = this._cs, m = q.m; if (q.c && !(crown && q.c === 1) && !(this.lift && q.c === 1)) { const p = this.cascades[q.c - 1], k = p.cam.matrixWorldInverse.elements, e = p.r * 0.83 - (q.c > 1 ? 17 : 3) - r; if (Math.abs(k[0] * x + k[4] * y + k[8] * z + k[12]) < e && Math.abs(k[1] * x + k[5] * y + k[9] * z + k[13]) < e) return false; } // the finer map has it, shadow and all
    const u = m[0] * x + m[4] * y + m[8] * z + m[12]; if (u > q.r + r || u < -q.r - r || r < q.tx * 3) return false; const v = m[1] * x + m[5] * y + m[9] * z + m[13]; if (v > q.r + r || v < -q.r - r) return false;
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
    const c = this.cam.position, a = x - c.x, b = y - c.y, d = z - c.z; return a * a + b * b + d * d < r * r * 360000 && !this.veil.hides(x, y + r, z, r);
  }
  /** Time one picture from the outside: from its first command until the graphics chip says that it is done. */
  stopwatch() {
    if (this.sw) return; const g = this.gl.getContext(), t0 = this.t0, f = this.sw = g.fenceSync(g.SYNC_GPU_COMMANDS_COMPLETE, 0); if (!f) return; g.flush();
    const poll = () => { const s = g.clientWaitSync(f, 0, 0), ms = performance.now() - t0; if (s === g.TIMEOUT_EXPIRED && ms < 500) { setTimeout(poll, 2); return; } g.deleteSync(f); this.sw = null; this.gpuMs = this.gpuMs ? this.gpuMs * 0.7 + ms * 0.3 : ms; }; setTimeout(poll, 2);
  }
  setCam(cam, w, h) {
    const u = this.u; if (cam === this.cam) { cam.matrixWorldAutoUpdate = true; cam.updateMatrixWorld(true); } cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    u.uCam.value.setFromMatrixPosition(cam.matrixWorld); u.uVP.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); u.uIVP.value.copy(u.uVP.value).invert(); u.uRes.value.set(w, h); this.frustum.setFromProjectionMatrix(u.uVP.value); if (this.bend?.on) { const m = this.bend.reach(), w = this.eye ||= new Float64Array(24); this.frustum.planes.forEach((p, i) => { w[i * 4] = p.normal.x; w[i * 4 + 1] = p.normal.y; w[i * 4 + 2] = p.normal.z; w[i * 4 + 3] = p.constant; p.constant += m; }); } this.veil.off = !!this.bend?.on;
    cam.matrixWorldAutoUpdate = false;
  }
  geometryPass(v, cam) { this.begin(this.scene, cam, v.g); }
  lightingPass(v, giTex, dst) {
    const c = this.pCloud.uniforms, g = this.pCloudR.uniforms, ca = v.cloud[this.frame & 1], [ox, oy] = [[0, 0], [1, 1], [1, 0], [0, 1]][this.frame & 3]; c.tD.value = v.depth; c.uOff.value.set(ox, oy); c.uCS.value.set(ca.width, ca.height); this.fs(this.pCloud, v.cloudQ);
    g.tI.value = v.cloudQ.texture; g.tHist.value = v.cloud[(this.frame + 1) & 1].texture; g.uOff.value.set(ox, oy); g.uReset.value = this.reset > 0 || this.fresh > 0 ? 1 : 0; this.fs(this.pCloudR, ca);
    const l = this.pLight.uniforms; l.tA.value = v.g.textures[0]; l.tB.value = v.g.textures[1]; l.tD.value = v.depth; l.tCl.value = ca.texture; l.tGI.value = giTex || this.black; l.uGI.value = giTex ? 1 : 0;
    this.fs(this.pLight, dst);
  }
  forwardPass(v, cam, lit) {
    let c = this.under; if (!c) { c = this.under = new THREE.Mesh(this.fsMesh.geometry); c.frustumCulled = c.matrixAutoUpdate = c.matrixWorldAutoUpdate = false; this.fxScene.add(c); } // the lit picture lies under the effects, in the same pass; being opaque, it is drawn first
    c.material = this.pCopy; this.pCopy.uniforms.tI.value = lit.textures[0];
    this.u.tScene.value = lit.textures[0]; this.u.tLin.value = lit.textures[1];
    this.send(); this.gl.setRenderTarget(v.scene); this.forget(2); this.gl.render(this.fxScene, cam);
  }
  render() {
    this.t0 = performance.now(); const v = this.view, u = this.u, cam = this.cam, gl = this.gl; gl.info.reset(); this.frame++; u.uFrame.value = this.frame; u.uStir.value = this.stir ? 1 : 0; this.stir = false;
    cam.matrixWorldAutoUpdate = true; cam.updateMatrixWorld(true); const cp = V3().setFromMatrixPosition(cam.matrixWorld);
    // the nearest lights win the 24 slots
    for (const l of this.lights) l.d = Math.hypot(l.x - cp.x, l.y - cp.y, l.z - cp.z) - l.radius * 1.5;
    this.lights.sort((a, b) => a.d - b.d); u.uLn.value = Math.min(24, this.lights.length);
    for (let i = 0; i < u.uLn.value; i++) { const l = this.lights[i]; u.uLp.value[i].set(l.x, l.y, l.z, l.radius); u.uLc.value[i].set(l.r, l.g, l.b, l.air); } this.lights.length = 0;
    cam.matrixWorldInverse.copy(cam.matrixWorld).invert(); const at = this.prof; at?.gpu('Shadows'); this.updateShadows(this.reset > 0);
    // nudge the projection by part of a pixel so successive frames see between each other's samples
    const J = JIT[this.frame % (this.q.scale * this.dyn < 0.75 ? 16 : 8)]; this.setCam(cam, v.w, v.h); this.nj.copy(u.uVP.value); this.onView?.(cam); cam.projectionMatrix.elements[8] -= J[0] * 2 / v.w; cam.projectionMatrix.elements[9] -= J[1] * 2 / v.h; this.setCam(cam, v.w, v.h);
    const cur = v.lit[this.frame & 1], prv = v.lit[(this.frame + 1) & 1]; u.uPVP.value.copy(this.prev);
    at?.gpu('Scene'); this.geometryPass(v, cam);
    let gi = null;
    if (this.q.gi) {
      at?.gpu('Bounce light'); const g = this.pGI.uniforms, a = v.gi[this.frame & 1], b = v.gi[(this.frame + 1) & 1];
      g.tB.value = v.g.textures[1]; g.tD.value = v.depth; g.tOwn.value = v.g.textures[2]; g.tPrev.value = prv.textures[0]; g.tPrevZ.value = prv.textures[1]; g.tHist.value = b.texture; g.uReset.value = this.reset > 0 || this.fresh > 0 ? 1 : 0; this.fs(this.pGI, a);
      const bl = this.pBlur.uniforms; bl.tB.value = v.g.textures[1]; bl.tD.value = v.depth;
      bl.tI.value = a.texture; bl.uDir.value.set(2 / v.w * 1.5, 0); this.fs(this.pBlur, v.giB[0]); bl.tI.value = v.giB[0].texture; bl.uDir.value.set(0, 2 / v.h * 1.5); this.fs(this.pBlur, v.giB[1]); gi = v.giB[1].texture;
    }
    at?.gpu('Sky and clouds'); if (this.frame % 4 === 0 || this.reset > 0) this.fs(this.pEnv, this.env); u.tEnv.value = this.env.texture; this.lightingPass(v, gi, cur); at?.gpu('Water and magic'); this.forwardPass(v, cam, cur); at?.gpu('Fog');
    const vo = this.pVol.uniforms; vo.tLn.value = cur.textures[1]; const va = v.vol[this.frame & 1]; vo.tHist.value = v.vol[(this.frame + 1) & 1].texture; vo.uReset.value = this.reset > 0 || this.fresh > 0 ? 1 : 0; vo.uQuick.value = this.quick = Math.max(0, (this.quick || 0) - 0.06); this.fs(this.pVol, va);
    const vb = this.pVolBlur.uniforms; vb.tI.value = va.texture; vb.uDir.value.set(4 / v.w, 0); this.fs(this.pVolBlur, v.vol[2]); vb.tI.value = v.vol[2].texture; vb.uDir.value.set(0, 4 / v.h); this.fs(this.pVolBlur, v.vol[3]);
    at?.gpu('Glow and colour');
    const dn = this.pDown.uniforms, up = this.pUp.uniforms, bl = v.bloom; let src = v.scene.texture;
    bl.forEach(([t], i) => { dn.tI.value = src; dn.uFirst.value = i ? 0 : 1; dn.uPx.value.set(1 / t.width, 1 / t.height); this.fs(this.pDown, t); src = t.texture; });
    for (let i = bl.length - 2; i >= 0; i--) { up.tI.value = src; up.tHi.value = bl[i][0].texture; up.uPx.value.set(1 / bl[i + 1][0].width, 1 / bl[i + 1][0].height); this.fs(this.pUp, bl[i][1]); src = bl[i][1].texture; }
    const c = this.pComp.uniforms; c.tI.value = v.scene.textures[0]; c.tQk.value = v.scene.textures[1]; c.tVo.value = v.vol[3].texture; c.tBl.value = src; { const e = this.expo, i = this.frame & 1, x = this.pExp.uniforms; x.tI.value = v.scene.texture; x.tOld.value = e[1 - i].texture; x.uK.value = this.reset > 1 ? 1 : 0.035; this.fs(this.pExp, e[i]); c.tEx.value = e[i].texture; } c.tLn.value = cur.textures[1]; c.uAsp.value = v.w / v.h; this.fs(this.pComp, v.ldr);
    at?.gpu('Sharpening'); // gather into the full-size picture
    const t = this.pTaa.uniforms, m = this.pMove.uniforms, ho = this.hist[this.frame & 1];
    m.tOwn.value = v.g.textures[2]; m.tD.value = v.depth; m.tPrevZ.value = this.fresh > 0 ? cur.textures[1] : prv.textures[1]; m.uJit.value.set(J[0], J[1]); m.uReset.value = this.reset > 0 ? 1 : 0; const mo = v.move[this.frame & 1]; m.tWas.value = v.move[(this.frame + 1) & 1].texture; this.fs(this.pMove, mo);
    u.uRes.value.set(this.ow, this.oh); t.tI.value = v.ldr.texture; t.tHist.value = this.hist[(this.frame + 1) & 1].texture; t.tM.value = mo.texture; t.uIn.value.set(v.w, v.h); t.uJit.value.set(J[0], J[1]); this.fs(this.pTaa, ho); let last = ho;
    if (this.pPaint && this.paintAmount > 0.01) { const p = this.pPaint.uniforms; p.tI.value = last.texture; p.tLn.value = cur.textures[1]; p.uAmt.value = this.paintAmount; this.fs(this.pPaint, this.painted); last = this.painted; }
    this.pFinal.uniforms.tI.value = last.texture; this.pFinal.uniforms.uAmt.value = this.paintAmount; this.fs(this.pFinal, null); at?.gpu(null);
    this.prev.copy(u.uVP.value); this.prevNJ.copy(this.nj); cam.projectionMatrix.elements[8] += J[0] * 2 / v.w; cam.projectionMatrix.elements[9] += J[1] * 2 / v.h; cam.matrixWorldAutoUpdate = true; if (this.reset > 0) this.reset--; if (this.fresh > 0) this.fresh--;
  }
}
