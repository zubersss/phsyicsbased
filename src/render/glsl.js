// GLSL shared by every shader in the game.
import { FIELDS_GLSL } from '../physics/fields.js';

export const NOISE = /* glsl */`
float h11(float p){p=fract(p*.1031);p*=p+33.33;p*=p+p;return fract(p);}
float h21(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
vec2 h22(vec2 p){vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);return fract((q.xx+q.yz)*q.zy);}
float h31(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
float vnoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float vnoise3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fbm2(vec2 p){float s=0.,a=.5;for(int i=0;i<4;i++){s+=a*vnoise(p);p=p*2.03+17.;a*=.5;}return s/.9375;}
float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
`;

export const COMMON = /* glsl */`
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler3D; precision highp sampler2DShadow;
uniform float uTime;
uniform vec3 uCam;
uniform sampler2D tHeight, tNormal, tBiome, tState, tStroke;
#define WORLD 800.
#define HN 513.
#define sat(x) clamp(x,0.,1.)
vec3 S(float r,float g,float b){return pow(vec3(r,g,b)/255.,vec3(2.2));}
${NOISE}
vec2 wuv(vec2 xz){return (xz/WORLD+.5)*((HN-1.)/HN)+.5/HN;}
// R height, G water level, B distance to path, A distance to river centre
vec4 landAt(vec2 xz){
  vec2 g=clamp((xz/WORLD+.5)*(HN-1.),0.,HN-1.002); ivec2 i=ivec2(g); vec2 f=fract(g);
  return mix(mix(texelFetch(tHeight,i,0),texelFetch(tHeight,i+ivec2(1,0),0),f.x),
             mix(texelFetch(tHeight,i+ivec2(0,1),0),texelFetch(tHeight,i+ivec2(1,1),0),f.x),f.y);
}
${FIELDS_GLSL}
`;

/** What the ground looks like. Grass samples this at its root so blades melt into the painting. */
export const GROUND = /* glsl */`
struct Ground{vec3 c;float gloss;float emis;float grass;float bump;};
Ground groundAt(vec3 p,vec3 n,vec4 land,vec4 bio,vec4 st,float detail){
  Ground g; g.gloss=0.; g.emis=0.; g.bump=1.;
  vec4 s1=texture(tStroke,p.xz*.21), s2=texture(tStroke,p.zx*.043+.3), s3=texture(tStroke,p.xz*.0097);
  float t=mix(.5,s1.r,detail), m=s2.r, M=smoothstep(.3,.7,s3.r*.6+vnoise(p.xz*.021)*.5);
  // Amberwood: moss, meadow light and fallen leaves
  vec3 fo=mix(S(40.,60.,30.),S(84.,102.,42.),t); fo=mix(fo,mix(S(92.,102.,40.),S(150.,148.,58.),t),M*.7);
  float lit=smoothstep(.62,.8,vnoise(p.xz*.13)+.25*(t-.5)); fo=mix(fo,mix(S(140.,70.,34.),S(214.,124.,48.),t),lit*.6);
  // Emberstone: rust soil under golden grass
  vec3 ca=mix(S(150.,78.,42.),S(206.,122.,66.),t); ca=mix(ca,mix(S(176.,132.,50.),S(232.,186.,86.),t),smoothstep(.35,.65,M)*.85);
  // Cinder Shore: baked soil, ash and olive scrub
  vec3 bu=mix(S(96.,50.,38.),S(160.,84.,54.),t); bu=mix(bu,mix(S(92.,84.,38.),S(150.,132.,56.),t),smoothstep(.3,.7,M)*.8); bu=mix(bu,S(66.,56.,58.),smoothstep(.6,.8,vnoise(p.xz*.05+9.))*.6);
  // Moonveil: wind-packed snow
  vec3 fr=mix(S(186.,206.,232.),S(240.,246.,252.),t*.6+M*.4);
  g.c=fo*bio.x+ca*bio.y+bu*bio.z+fr*bio.w;
  g.grass=bio.x+bio.y*.9+bio.z*.85+bio.w*.12;
  // cliffs
  float cl=smoothstep(.80,.64,n.y+(t-.5)*.1);
  float band=fract(p.y*.16+vnoise(p.xz*.03)*1.4), b2=texture(tStroke,vec2((p.x+p.z)*.035,p.y*.16)).r;
  vec3 rf=mix(S(88.,82.,88.),S(158.,146.,146.),b2);
  vec3 rc=mix(mix(S(178.,88.,50.),S(232.,142.,80.),b2),mix(S(214.,120.,70.),S(250.,192.,124.),b2),smoothstep(.25,.4,band)*smoothstep(.95,.8,band));
  vec3 rb=mix(S(92.,66.,66.),S(176.,118.,98.),b2), rw=mix(S(72.,86.,114.),S(140.,156.,184.),b2);
  g.c=mix(g.c,rf*bio.x+rc*bio.y+rb*bio.z+rw*bio.w,cl); g.grass*=1.-cl;
  // paths, with leaf litter drifting across them in the forest
  float pd=land.b+(s1.r-.5)*1.1+(m-.5)*1.4, pa=smoothstep(1.75,.9,pd);
  vec3 pc=mix(S(92.,64.,58.),S(168.,124.,98.),t); pc=mix(pc,mix(S(178.,100.,60.),S(230.,160.,104.),t),bio.y); pc=mix(pc,mix(S(168.,182.,206.),S(214.,224.,238.),t),bio.w*.8);
  float leaf=step(.56,s1.a)*bio.x; pc=mix(pc,mix(S(170.,62.,30.),S(236.,150.,54.),s1.r),leaf*smoothstep(.2,1.5,pd)*.9);
  g.c=mix(g.c,pc,pa); g.grass*=1.-smoothstep(2.1,1.2,land.b+(m-.5)*1.2);
  // shore
  float wl=land.g-land.r; float sh=smoothstep(-.9,-.1,wl);
  vec3 mud=mix(S(74.,62.,54.),S(140.,122.,104.),t); mud=mix(mud,mix(S(150.,92.,58.),S(222.,164.,108.),t),bio.y); mud=mix(mud,S(168.,186.,206.),bio.w*.7);
  g.c=mix(g.c,mud,sh); g.grass*=1.-smoothstep(-.35,-.05,wl); g.gloss=max(g.gloss,smoothstep(-.25,.05,wl)*.7);
  // living state: x burnt, y burning, z wet, w fresh snow
  float bn=smoothstep(.12,.55,st.x+(t-.5)*.35);
  g.c=mix(g.c,mix(S(24.,20.,20.),S(72.,62.,60.),t*t),bn*.94); g.grass*=1.-bn*.97;
  float em=st.y*smoothstep(.45,.85,vnoise(p.xz*3.+uTime*.7)); g.emis=em*3.; g.c=mix(g.c,S(255.,110.,30.),em);
  float pud=smoothstep(.55,.95,st.z)*smoothstep(.93,.99,n.y)*smoothstep(.5,.72,vnoise(p.xz*.34)+pa*.18);
  g.c*=1.-.42*st.z*(1.-bio.w); g.gloss=max(g.gloss,max(st.z*.35,pud)); g.bump*=1.-pud;
  float sn=smoothstep(.1,.5,st.w*(.6+.8*m))*smoothstep(.6,.8,n.y); g.c=mix(g.c,mix(S(196.,214.,238.),S(246.,250.,255.),t),sn); g.grass*=1.-sn*.8;
  return g;
}
`;

/** Sky gradient, sun and aerial perspective: the flat, graded layers the whole look rests on. */
export const ATMOS = /* glsl */`
uniform vec3 uSunDir,uSunCol,uKeyDir,uKeyCol,uSkyTop,uSkyMid,uSkyHor,uFogA,uFogB,uAmbSky,uAmbGnd;
uniform vec4 uFogP; // density, base height, height falloff, maximum
uniform float uNight,uStorm,uFlash;
uniform vec3 uFlashDir;
vec3 skyGrad(vec3 d){
  float h=max(d.y,0.), s=max(dot(d,uSunDir),0.);
  vec3 c=mix(uSkyHor,uSkyMid,smoothstep(0.,.23,h)); c=mix(c,uSkyTop,smoothstep(.12,.72,h));
  float g=pow(s,5.)*(1.-smoothstep(.0,.6,h)*.6);
  c+=uSunCol*(g*.10+pow(s,60.)*.22)*(1.-uStorm*.8);
  return c+uFlash*vec3(.45,.5,.75)*(.25+.75*pow(max(dot(d,uFlashDir),0.),3.));
}
vec4 fogAt(vec3 p){
  vec3 v=p-uCam; float d=length(v); vec3 dir=v/max(d,.001);
  float hf=exp(-max(p.y-uFogP.y,0.)*uFogP.z);
  float f=(1.-exp(-pow(d*uFogP.x,1.25)*mix(.55,1.,hf)))*uFogP.w;
  float s=pow(max(dot(dir,uSunDir),0.),5.);
  vec3 c=mix(uFogA,uFogB,smoothstep(20.,520.,d)); c=mix(c,skyGrad(normalize(vec3(dir.x,max(dir.y,.02),dir.z))),smoothstep(350.,1500.,d)*.8);
  c+=uSunCol*s*.09*(1.-uStorm);
  return vec4(c,f);
}
`;

export const SHADOWS = /* glsl */`
uniform sampler2DShadow tSh0,tSh1,tSh2;
uniform mat4 uShM[3];
uniform vec4 uShR; // texel world sizes of the three cascades, w softness
uniform sampler2D tCloudMap;
uniform vec3 uCloud; // map size, base height, top height
float shTap(int c,vec3 q){ return c==0?texture(tSh0,q):c==1?texture(tSh1,q):texture(tSh2,q); }
float cloudShade(vec3 p){
  vec3 d=uKeyDir; if(d.y<.03) return 1.;
  vec2 q=p.xz+d.xz*min((mix(uCloud.y,uCloud.z,.3)-p.y)/d.y,1500.);
  float c=texture(tCloudMap,q/uCloud.x+.5).r;
  return 1.-.82*smoothstep(.34,.72,c);
}
int cascadeOf(vec3 p,out vec3 q){
  for(int c=0;c<3;c++){ q=(uShM[c]*vec4(p,1.)).xyz; if(all(lessThan(abs(q-.5),vec3(.485)))) return c; } return -1;
}
float sunShadow(vec3 p,vec3 n,float rot,int taps){
  float nl=max(dot(n,uKeyDir),0.); vec3 q; int c=cascadeOf(p,q); if(c<0) return 1.;
  float tx=c==0?uShR.x:c==1?uShR.y:uShR.z;
  p+=n*tx*(1.2+2.2*(1.-nl)); q=(uShM[c]*vec4(p,1.)).xyz; q.z-=.0006;
  float s=0., px=(c==0?1.6:1.2)/float(textureSize(tSh0,0).x)*uShR.w;
  for(int i=0;i<taps;i++){ float r=sqrt((float(i)+.5)/float(taps)),a=float(i)*2.3999632+rot; s+=shTap(c,vec3(q.xy+vec2(cos(a),sin(a))*r*px,q.z)); }
  s/=float(taps);
  if(c==2){ vec2 e=abs(q.xy-.5); s=mix(s,1.,smoothstep(.4,.485,max(e.x,e.y))); }
  return s;
}
`;
