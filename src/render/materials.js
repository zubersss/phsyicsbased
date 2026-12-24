// Tiling PBR materials, photo-scanned (tools/blender/scan.py) or modelled and baked in Blender (tile.py), held in two texture arrays:
//   tMatA  rgb colour relative to the material's mean, a height
//   tMatB  rg normal, b roughness, a ambient occlusion
import * as THREE from 'three';

export const LAYERS = ['turf', 'litter', 'soil', 'pebbles', 'granite', 'sandstone', 'sand', 'snow', 'redwood', 'oak', 'aspen', 'pinebark', 'shingles', 'masonry', 'plaster', 'thatch', 'weave', 'leather', 'metal', 'timber'];
const N = 512, W = 5, L = LAYERS.length;
export const MAT = Object.fromEntries(LAYERS.map((n, i) => [n, i]));

export const image = async src => { const i = new Image(); i.decoding = 'async'; i.src = new URL(src, document.baseURI).href; await i.decode(); return i; };
/** The three sheets become two arrays. Rows are flipped so that v points up, as it did in Blender. */
export async function loadMaterials() {
  const A = new Uint8Array(N * N * 4 * L), B = new Uint8Array(N * N * 4 * L); A.fill(128); B.fill(128); let ok = true;
  try {
    const [col, nor, hgt] = await Promise.all(['assets/mat-colour.jpg', 'assets/mat-normal.jpg', 'assets/mat-height.jpg'].map(image));
    const c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d', { willReadFrequently: true }), grab = (im, x, y) => { g.drawImage(im, x * N, y * N, N, N, 0, 0, N, N); return g.getImageData(0, 0, N, N).data; };
    for (let i = 0; i < L; i++) {
      const x = i % W, y = i / W | 0, a = grab(col, x, y), b = grab(nor, x, y), h = grab(hgt, x, y), r = grab(hgt, x + W, y); let o = i * N * N * 4;
      for (let j = N - 1; j >= 0; j--) for (let k = 0, s = j * N * 4; k < N; k++, s += 4, o += 4) { A[o] = a[s]; A[o + 1] = a[s + 1]; A[o + 2] = a[s + 2]; A[o + 3] = h[s]; B[o] = b[s]; B[o + 1] = b[s + 1]; B[o + 2] = r[s]; B[o + 3] = b[s + 2]; }
      if (i % 4 === 3) await new Promise(q => setTimeout(q));
    }
  } catch (e) { ok = false; console.warn('Materials could not be loaded; plain colours are used instead.', e); }
  const tex = d => { const t = new THREE.DataArrayTexture(d, N, N, L); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; t.onUpdate = () => { t.image.data = null; }; return t; };
  return { tMatA: { value: tex(A) }, tMatB: { value: tex(B) }, ok };
}

/** The light baked in Cycles: eight layers, four of sky visibility and four of bounced colour. */
export async function loadLight() {
  try {
    const [a, b] = await Promise.all(['assets/light-a.png', 'assets/light-b.png'].map(image)), G = b.width / 2, d = new Uint8Array(G * G * 4 * 8), c = document.createElement('canvas'); c.width = c.height = G;
    const g = c.getContext('2d', { willReadFrequently: true }), grab = (im, x, y) => { g.drawImage(im, x * G, y * G, G, G, 0, 0, G, G); return g.getImageData(0, 0, G, G).data; };
    for (let l = 0; l < 4; l++) { const x = l & 1, y = l >> 1, v = grab(a, x, y), o = grab(b, x, y), k = grab(a, x + 2, y), n = G * G * 4; for (let i = 0; i < n; i++) { d[l * n + i] = (i & 3) === 3 ? o[i - 3] : v[i]; d[(l + 4) * n + i] = k[i]; } }
    const t = new THREE.DataArrayTexture(d, G, G, 8); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return { tLight: { value: t }, uBaked: { value: 1 } };
  } catch (e) { console.warn('The baked light could not be loaded; open sky is used instead.', e); const t = new THREE.DataArrayTexture(new Uint8Array(32).fill(128), 1, 1, 8); t.needsUpdate = true; return { tLight: { value: t }, uBaked: { value: 0 } }; }
}

export const MATS = /* glsl */`
precision highp sampler2DArray; uniform sampler2DArray tMatA,tMatB; uniform float uFrame; uniform vec2 uMip;
${LAYERS.map((n, i) => `#define L_${n.toUpperCase()} ${i}.`).join('\n')}
struct Mt{vec3 c;float h;vec2 n;float r;float ao;};
Mt mtOf(vec4 a,vec4 b){ vec3 c=a.rgb*2.; return Mt(c*c*(.8+.2*c),a.a,b.rg*2.-1.,b.b,b.a); }
Mt matU(float l,vec2 uv){ return mtOf(texture(tMatA,vec3(uv,l),uMip.x),texture(tMatB,vec3(uv,l),uMip.x)); }
Mt matG(float l,vec2 uv,vec2 dx,vec2 dy){ dx*=uMip.y; dy*=uMip.y; return mtOf(textureGrad(tMatA,vec3(uv,l),dx,dy),textureGrad(tMatB,vec3(uv,l),dx,dy)); }
/** Lay one material over another: where they meet, whatever stands higher shows. */
Mt over(Mt a,Mt b,float t){ float k=smoothstep(.25,.75,t+(b.h-a.h)*t*(1.-t)*3.2); return Mt(mix(a.c,b.c,k),mix(a.h,b.h,k),mix(a.n,b.n,k),mix(a.r,b.r,k),mix(a.ao,b.ao,k)); }
/** Tilt a normal by a tangent-space slope, with the tangent frame taken from how uv runs across the screen. */
vec3 bump(vec3 n,vec3 p,vec2 dx,vec2 dy,vec2 s){ vec3 p1=dFdx(p),p2=dFdy(p),a=cross(p2,n),b=cross(n,p1),T=a*dx.x+b*dy.x,B=a*dx.y+b*dy.y; float m=max(dot(T,T),dot(B,B)); if(m<1e-20) return n; float k=inversesqrt(m); return normalize((T*s.x+B*s.y)*k+n*sqrt(max(1.-min(dot(s,s),.95),.05))); }
/** Three-way projection that picks one side per pixel. Where two sides meet, the border wanders like a vein in the stone itself, so it holds still when the eye moves.
 *  Beds run level through a rock, so they show on its flanks and never on top. */
Mt side3(float l,vec3 p,vec3 ln,float s,float k,inout vec3 n){ vec3 w=abs(ln); w*=w; w*=w; w*=w; w/=w.x+w.y+w.z; float r=vnoise(p.xy*5.3+p.zz*vec2(3.1,-4.7)); vec3 px=dFdx(p)*s,py=dFdy(p)*s; vec2 uv=p.xy*s,dx=px.xy,dy=py.xy; if(r<w.x){ uv=p.zy*s; dx=px.zy; dy=py.zy; } else if(r<w.x+w.y){ uv=p.xz*s; dx=px.xz; dy=py.xz; if(l==L_SANDSTONE) l=L_GRANITE; } Mt m=matG(l,uv,dx,dy); n=bump(n,vW,dx,dy,m.n*k); return m; }
`;
