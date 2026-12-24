// Models sculpted in Blender (tools/blender): a light skinned mesh in JSON beside three baked sheets,
//   name-c.jpg  colour (square root)   name-m.jpg  roughness, metal, occlusion   name-n.jpg  normal in the axes of the bind pose
import * as THREE from 'three';
import { image } from './materials.js';

const bytes = b => { const s = atob(b), a = new Uint8Array(s.length); for (let i = 0; i < a.length; i++) a[i] = s.charCodeAt(i); return a.buffer; };
async function sheet(src, max, aniso) {
  const im = await image(src); let s = im; if (im.width > max) { s = document.createElement('canvas'); s.width = s.height = max; const g = s.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, max, max); }
  const t = new THREE.Texture(s); t.flipY = false; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = aniso; t.needsUpdate = true; return t;
}

/** Load a model. Attributes: position, uv, aB (bone, bone, share of the second), aM (material, group, slot). */
export async function loadModel(name, max = 2048, each) {
  const [j, c, m, n] = await Promise.all([fetch(new URL(`assets/${name}.json`, document.baseURI)).then(r => { if (!r.ok) throw new Error(`${name}: ${r.status}`); return r.json(); }), sheet(`assets/${name}-c.jpg`, max, 4), sheet(`assets/${name}-m.jpg`, Math.max(512, max / 2), 2), sheet(`assets/${name}-n.jpg`, max, 4)]);
  const N = j.n, raw = bytes(j.v), S = 16, V = new DataView(raw), ix = bytes(j.f); let I = j.wide ? new Uint32Array(ix) : new Uint16Array(ix); const P = [], U = [], B = [], M = [], names = Object.keys(j.bones);
  for (let i = 0; i < N; i++) { const o = i * S; for (let k = 0; k < 3; k++) P.push(j.lo[k] + V.getUint16(o + k * 2, true) / 65535 * (j.hi[k] - j.lo[k])); B.push(V.getUint8(o + 6), V.getUint8(o + 7), V.getUint8(o + 12) / 255); U.push(V.getUint16(o + 8, true) / 65535, V.getUint16(o + 10, true) / 65535); M.push(V.getUint8(o + 13), V.getUint8(o + 14), V.getUint8(o + 15)); }
  const d = { P, U, B, M, I: Array.from(I), names }; each?.(d); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(d.P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(d.U, 2)); g.setAttribute('aB', new THREE.Float32BufferAttribute(d.B, 3)); g.setAttribute('aM', new THREE.Float32BufferAttribute(d.M, 3)); g.setIndex(d.I);
  return { geom: g, bones: d.bones || j.bones, names: d.names, tex: { tCol: { value: c }, tMix: { value: m }, tNor: { value: n } } };
}

/** The look shared by everything sculpted: baked sheets, plus weave, grain and pores that only show up close. */
export function modelSurface(R, name, bones, model, { extra = '', uniforms = {}, uni = '' } = {}) {
  const nb = bones.length, was = bones.was = new Float32Array(nb * 12), s = R.surface({
    name, attrs: 'in vec3 aB; in vec2 aM;', uni: `uniform sampler2D tCol,tMix,tNor; uniform float uNight,uStorm,uGlow; uniform vec3 uGem; ${uni}`, vary: 'V vec3 vP; V vec2 vU; flat V vec2 vM; V vec3 vR0; V vec3 vR1; V vec3 vR2;', uniforms: { ...model.tex, uB: { value: bones }, uB0: { value: was }, ...uniforms },
    vert: 'mat4 m=uB[int(aB.x+.5)]; if(aB.z>0.) m=m*(1.-aB.z)+uB[int(aB.y+.5)]*aB.z; wpos=(m*vec4(position,1.)).xyz; vR0=m[0].xyz; vR1=m[1].xyz; vR2=m[2].xyz; vP=position; vU=uv; vM=aM;',
    was: 'int i0=int(aB.x+.5)*3,i1=int(aB.y+.5)*3; vec4 bp=vec4(position,1.); wold=mix(vec3(dot(uB0[i0],bp),dot(uB0[i0+1],bp),dot(uB0[i0+2],bp)),vec3(dot(uB0[i1],bp),dot(uB0[i1+1],bp),dot(uB0[i1+2],bp)),aB.z);',
    frag: /* glsl */`
      vec3 on=texture(tNor,vU,uMip.x).xyz*2.-1., mx=texture(tMix,vU,uMip.x).xyz; vec4 c0=texture(tCol,vU,uMip.x); albedo=c0.rgb*c0.rgb; mat3 rm=mat3(vR0,vR1,vR2); N=normalize(rm*on); int mt=int(vM.x+.5); float rough=mx.x, near=smoothstep(11.,4.,distance(uCam,vW)); metal=mx.y; ao=mx.z;
      if(near>0.&&(mt==4||mt==12||mt==13)){ Mt w=side3(mt==4?L_WEAVE:L_LEATHER,vP,normalize(on),mt==4?5.5:mt==12?4.:11.,near*(mt==4?.8:mt==12?.7:.3),N); albedo*=mix(vec3(1),w.c,near*(mt==13?.25:.7)); rough=mix(rough,clamp(rough+(w.r-.7)*.6,.05,1.),near*(1.-metal)); }
      if(mt==4){ albedo*=mix(vec3(1),vec3(.62,.60,.70),smoothstep(.0,.05,albedo.g-max(albedo.r,albedo.b))*(1.-metal)); float f=pow(1.-abs(dot(normalize(uCam-vW),N)),3.); albedo*=1.+f*.9*(1.-metal); trans=.10*(1.-metal); } else if(mt==13) trans=.22; else if(mt==8) trans=.25;
      gloss=1.-rough;
      if(mt==10){ metal=0.; vec3 g=uGem; albedo=g; gloss=.95; emis=1.4+uGlow*3.4; } else if(mt==11){ metal=0.; gloss=.92; if(vM.y>.5&&min(albedo.r,min(albedo.g,albedo.b))>.45) albedo=vM.y<1.5?S(255.,96.,80.):vM.y<2.5?S(255.,206.,70.):S(100.,212.,255.); emis=2.2+.8*sin(uTime*2.+vP.y*9.); }
      ${extra}
      vec4 st=texture(tState,vW.xz/WORLD+.5); albedo*=1.-.28*st.z*(1.-metal); gloss=max(gloss,st.z*.3); float sn=st.w*smoothstep(.6,.95,N.y)*.6; albedo=mix(albedo,S(232.,240.,252.),sn); metal*=1.-sn;`,
  });
  /** Keep the pose of the last picture, so that the next one can tell how each point moved. */
  bones.keep = () => { for (let i = 0, o = 0; i < nb; i++) { const e = bones[i].elements; for (let r = 0; r < 3; r++, o += 4) { was[o] = e[r]; was[o + 1] = e[r + 4]; was[o + 2] = e[r + 8]; was[o + 3] = e[r + 12]; } } };
  for (const k of ['main', 'shadow']) s[k].vertexShader = s[k].vertexShader.replace('V vec3 vW;', `uniform mat4 uB[${nb}];\n#ifndef SHADOW\nuniform vec4 uB0[${nb * 3}];\n#endif\nV vec3 vW;`); return s;
}
