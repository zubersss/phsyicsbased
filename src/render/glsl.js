// GLSL shared by every shader in the game.
import { FIELDS_GLSL } from '../physics/fields.js';
import { EBB_GLSL } from '../world/ebb.js';
import { BEND_GLSL } from '../world/bend.js';
import { SPRINGS } from '../world/places.js';
import { LAND, N } from '../world/shape.js';

export const NOISE = /* glsl */`
float h11(float p){p=fract(p*.1031);p*=p+33.33;p*=p+p;return fract(p);}
float h21(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
vec2 h22(vec2 p){vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);return fract((q.xx+q.yz)*q.zy);}
float h31(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
// value noise, read from a table: one filtered fetch instead of four hashes, which phones feel most
uniform sampler2D tNoise;
float vnoise(vec2 p){vec2 i=floor(p),f=p-i;f=f*f*(3.-2.*f);return textureLod(tNoise,(i+f+.5)/256.,0.).r;}
float vnoise3(vec3 p){vec3 i=floor(p),f=p-i;f=f*f*(3.-2.*f);vec2 q=textureLod(tNoise,(i.xy+vec2(37.,17.)*i.z+f.xy+.5)/256.,0.).rg;return mix(q.x,q.y,f.z);}
float fbm2(vec2 p){float s=0.,a=.5;for(int i=0;i<4;i++){s+=a*vnoise(p);p=p*2.03+17.;a*=.5;}return s/.9375;}
// rounded stones packed edge to edge: x tone per stone, y height, zw slope
vec4 pebbles(vec2 p){ vec2 i=floor(p),f=fract(p); float a=9.,b=9.; vec2 id=i,to=vec2(0); for(int y=-1;y<2;y++)for(int x=-1;x<2;x++){ vec2 g=vec2(x,y),o=h22(i+g)*.7+.15; vec2 d=g+o-f; float q=dot(d,d); if(q<a){b=a;a=q;id=i+g;to=d;}else if(q<b)b=q; } float e=sqrt(b)-sqrt(a); return vec4(h21(id),smoothstep(0.,.42,e),-to*smoothstep(.5,.0,e)); }
uniform mat4 uPNJ; uniform float uStir; // the last picture's view, and whether the world has moved on since
float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
`;

export const COMMON = /* glsl */`
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler3D; precision highp sampler2DShadow;
bool bad(float x){ return (floatBitsToUint(x)&0x7f800000u)==0x7f800000u; } // not a number, or without end. Asked of the bits, because a phone may assume isnan() never happens
bool bad(vec3 v){ return bad(v.x)||bad(v.y)||bad(v.z); }
bool bad(vec4 v){ return bad(v.xyz)||bad(v.w); }
uniform float uTime;
uniform vec3 uCam;
uniform highp usampler2D tHeight; uniform sampler2D tNormal, tNear, tBiome, tState, tStroke, tDig; uniform float uDug; uniform vec4 uBox; // uBox: the part of the land that can be dug
#define WORLD 800.
#define LAND ${LAND}.
#define SPR vec3(${SPRINGS.x}.,${SPRINGS.z}.,${SPRINGS.r}.)
#define HN ${N}.
#define sat(x) clamp(x,0.,1.)
vec3 S(float r,float g,float b){return pow(vec3(r,g,b)/255.,vec3(2.2));}
${NOISE}
vec2 wuv(vec2 xz){return (xz/LAND+.5)*((HN-1.)/HN)+.5/HN;}
bool inBox(vec2 xz){ return all(greaterThan(xz,uBox.xy))&&all(lessThan(xz,uBox.zw)); }
vec2 cellAt(ivec2 i){ uvec2 v=texelFetch(tHeight,i,0).rg; return vec2(float(v.x)*.01-50.,v.y==0u?-99.:float(v.y)*.01-50.); }
/** x distance to the nearest trail, y distance to the middle of the nearest stream */
vec2 nearAt(vec2 xz){ return texture(tNear,wuv(xz)).rg*vec2(40.,63.75); }
/** Height and water level alone, without what has been dug: all the lighting needs, and it has no texture to spare for more (phones allow a shader sixteen). */
vec2 landLow(vec2 xz){ vec2 u=abs(xz/LAND+.5); u=1.-abs(1.-u); vec2 g=clamp(u*(HN-1.),0.,HN-1.002); ivec2 i=ivec2(g); vec2 f=fract(g); return mix(mix(cellAt(i),cellAt(i+ivec2(1,0)),f.x),mix(cellAt(i+ivec2(0,1)),cellAt(i+ivec2(1,1)),f.x),f.y); }
// R height, G water level, B distance to path, A distance to river centre. Beyond its edge the land is mirrored.
vec4 landAt(vec2 xz){
  vec4 l=vec4(landLow(xz),textureLod(tNear,wuv(xz),0.).rg*vec2(40.,63.75));
  if(uDug>.5&&inBox(xz)) l.r+=textureLod(tDig,xz/WORLD+.5,0.).r; return l;
}
/** How far a smooth curve through the stored points stands above the flat facets between them; next to nothing where one can walk, for feet and roots keep to the facets. */
float roundAt(vec2 xz){ vec2 g=clamp((xz/LAND+.5)*(HN-1.),2.,HN-4.); ivec2 i=ivec2(g); vec2 f=g-vec2(i), w0=f*(-.5+f*(1.-.5*f)), w1=1.+f*f*(1.5*f-2.5), w2=f*(.5+f*(2.-1.5*f)), w3=f*f*(.5*f-.5); vec4 X=vec4(w0.x,w1.x,w2.x,w3.x), Y=vec4(w0.y,w1.y,w2.y,w3.y); float s=0., l=0.;
  for(int y=0;y<4;y++) for(int x=0;x<4;x++){ float h=cellAt(i+ivec2(x-1,y-1)).x; s+=h*X[x]*Y[y]; if(x>0&&x<3&&y>0&&y<3) l+=h*(x==1?1.-f.x:f.x)*(y==1?1.-f.y:f.y); } vec2 q=textureLod(tNormal,wuv(xz),0.).rg*2.-1.; float m=mix(.05,.35,smoothstep(.2,.6,length(q))); return clamp(s-l,-m,m); }
/** The broken faces and folds of a cliff, both from 0 to 1. */
vec2 facesAt(vec3 p){ float wrp=vnoise(p.xz*.05)*2.; return vec2(vnoise3(vec3(p.x*.13+p.y*.05+wrp,p.y*.075,p.z*.13-p.y*.05+wrp)),vnoise3(vec3(p.x*.31-p.y*.04,p.y*.12,p.z*.31+p.y*.03+5.))); }
vec3 norAt(vec2 xz){ vec2 q=texture(tNormal,wuv(xz)).rg*2.-1.; return vec3(q.x,sqrt(max(.0001,1.-dot(q,q))),q.y); }
float gPlain=0.;
/** Whose country it is: Amberwood, Emberstone, Mossmere, Moonveil. gPlain: how much of Emberstone is open grassland here. */
vec4 bioAt(vec2 xz){ vec4 b=textureLod(tBiome,(xz/LAND+.5)*(496./497.)+.5/497.,0.); gPlain=b.a; b.w=max(0.,1.-b.x-b.y-b.z); return b; }
vec4 stateAt(vec2 xz){ return textureLod(tState,xz/LAND+.5,0.); }
/** x metres the ground has moved, y how freshly it was opened */
vec2 digAt(vec2 xz){ return uDug>.5&&inBox(xz)?textureLod(tDig,xz/WORLD+.5,0.).rg:vec2(0); }
${FIELDS_GLSL}
${EBB_GLSL}
${BEND_GLSL}
`;

/** What the ground looks like. Grass samples this at its root so blades melt into the painting. */
export const GROUND = /* glsl */`
struct Ground{vec3 c;float gloss;float emis;float grass;float bump;float h;vec4 m;float rock;float snow;}; // m: litter, soil, pebbles, sand
Ground groundAt(vec3 p,vec3 n,vec4 land,vec4 bio,vec4 st,float detail){
  Ground g; g.gloss=0.; g.emis=0.; g.bump=1.; g.h=0.; g.m=vec4(0); g.rock=0.; g.snow=0.;
  vec4 s1=texture(tStroke,p.xz*.21), s2=texture(tStroke,p.zx*.043+.3), s3=texture(tStroke,p.xz*.0097);
  float t=mix(.5,s1.r,detail), m=s2.r, M=smoothstep(.3,.7,s3.r*.6+vnoise(p.xz*.021)*.5);
  float spr=smoothstep(SPR.z+4.,SPR.z-10.,distance(p.xz,SPR.xy)), plain=gPlain*bio.y;
  // Each country is worked out only where some of it lies.
  vec3 fo=vec3(0),ca=vec3(0),bu=vec3(0),fr=vec3(0); float lit=0.,dr=0.,rib=0.,bus=0.;
  if(bio.x>.003){ // Amberwood: moss, meadow light and fallen leaves
    fo=mix(S(40.,60.,30.),S(84.,102.,42.),t); fo=mix(fo,mix(S(92.,102.,40.),S(150.,148.,58.),t),M*.7);
    lit=smoothstep(.62,.8,vnoise(p.xz*.13)+.30*(s1.r-.5)+.34*(s2.r-.5)); fo=mix(fo,mix(S(140.,70.,34.),S(214.,124.,48.),t),lit*.6);
    float dell=smoothstep(17.,5.,land.a)*bio.x; fo=mix(fo,mix(mix(S(58.,74.,26.),S(138.,146.,50.),t),mix(S(78.,54.,38.),S(140.,102.,70.),t),smoothstep(.55,.75,m)*.7),dell*.7); }
  if(bio.y>.003){ // Emberstone: rust soil under golden grass, all gold on the plains
    ca=mix(S(150.,78.,42.),S(206.,122.,66.),t); ca=mix(ca,mix(S(158.,128.,66.),S(214.,182.,112.),t),smoothstep(mix(.35,-.2,plain),mix(.65,.35,plain),M)*.85);
    ca=mix(ca,mix(S(146.,72.,48.),S(204.,112.,72.),t),spr*.75); }
  if(bio.z>.003){ // Mossmere: black peat, moss and fern light
    bus=smoothstep(.62,.8,vnoise(p.xz*.09+9.)); bu=mix(S(38.,44.,28.),S(82.,82.,44.),t); bu=mix(bu,mix(S(48.,84.,34.),S(116.,146.,58.),t),smoothstep(.28,.62,M)*.9); bu=mix(bu,mix(S(92.,66.,40.),S(150.,112.,66.),t),bus*.55); }
  if(bio.w>.003){ // Moonveil: wind-packed snow
    dr=vnoise(vec2(p.x*.045+p.z*.11,p.z*.02-p.x*.012)+vnoise(p.xz*.03)*1.6); rib=vnoise(vec2(p.x*.16+p.z*.42,p.z*.07-p.x*.05)+dr*2.);
    fr=mix(S(150.,176.,214.),S(232.,239.,247.),sat(t*.35+M*.25+smoothstep(.25,.7,dr)*.35+smoothstep(.3,.7,rib)*.25)); }
  g.c=fo*bio.x+ca*bio.y+bu*bio.z+fr*bio.w;
  g.grass=bio.x+bio.y*(.72+.28*plain)+bio.z*.85+bio.w*.12; g.snow=bio.w;
  g.m.x=(bio.x>.003?bio.x*max(lit*.9,smoothstep(.42,.60,vnoise(p.xz*.055+3.)+.34*(s1.r-.5)+.42*(s2.r-.5))*.75*(1.-M*.6)):0.)+bio.z*bus*.7; g.m.y=bio.y*(1.-smoothstep(mix(.35,-.2,plain),mix(.65,.35,plain),M))*.9+bio.z*smoothstep(.5,.2,M)*.8;
  // cliffs
  float cl=smoothstep(.80,.64,n.y+(t-.5)*.1+(bio.w>.003?bio.w*((vnoise(p.xz*.23+n.xz*2.6)+vnoise(p.xz*.23)+vnoise(p.xz*.23-n.xz*2.6))*.23+vnoise(p.xz*.07+p.y*.05)*.31-.50)*.46:0.));
  g.h=(t-.5)*.014+(m-.5)*.012;
  if(cl>.003){
  float cu=abs(n.x)>abs(n.z)?p.z:p.x, sy=p.y+vnoise(p.xz*.028)*7.+t*.25, bed=vnoise(vec2(sy*.42,1.5)), thin=vnoise(vec2(sy*1.7,cu*.03)), b2=texture(tStroke,vec2((p.x+p.z)*.035,p.y*.16)).r*.6+.4*thin;
  // broken faces: slanted planes that catch or lose the light, never level courses of brick
  float b3=texture(tStroke,vec2(cu*.05+p.y*.034,p.y*.052-cu*.021)).r, face, fold; { vec2 fc=facesAt(p); face=fc.x; fold=fc.y; }
  float crk=smoothstep(.05,.0,abs(vnoise(vec2(cu*.34+p.y*.03,sy*.06))-.5))+.7*smoothstep(.045,.0,abs(face-.5))*step(.35,fold)+.5*smoothstep(.09,.0,abs(fract(sy*.42)-.5))*smoothstep(.45,.7,fold);
  float shade=.78+.42*smoothstep(.36,.64,face)*(.55+.45*fold);
  vec3 rf=mix(S(80.,74.,80.),S(168.,156.,150.),b3*.7+.3*fold);
  vec3 rc=mix(mix(S(150.,78.,54.),S(214.,142.,98.),b2),mix(S(202.,132.,92.),S(238.,200.,156.),b2),smoothstep(.40,.62,bed+(fold-.5)*.22)); rc=mix(rc,mix(S(112.,58.,58.),S(170.,94.,78.),b2),smoothstep(.42,.28,bed)*.85); rc*=1.-.30*smoothstep(.62,.80,vnoise(vec2(sy*1.15,9.5+cu*.012)));
  rc=mix(rc,mix(S(104.,82.,72.),S(206.,170.,130.),b3*.7+.3*fold),plain*.85);
  float ms=smoothstep(.40,.60,vnoise(p.xz*.13+p.y*.045)*.55+.45*vnoise(vec2(cu*.7,p.y*.13))+.35*(b3-.5));
  vec3 rb=mix(mix(S(70.,64.,58.),S(170.,148.,120.),b3*.65+.35*fold),mix(S(34.,58.,30.),S(104.,126.,54.),b3*.6+.4*fold),ms*.9);
  float gul=smoothstep(.52,.64,vnoise3(vec3(p.x*.15+p.y*.10,p.y*.055,p.z*.15-p.y*.06))+(n.y-.45)*.55+.28*(t-.5));
  vec3 rw=mix(mix(S(60.,72.,102.),S(146.,160.,188.),b3*.6+.4*fold),mix(S(168.,190.,222.),S(230.,237.,247.),sat(dr*.8+rib*.5-.15)),gul);
  // relief, in metres: ledges, slabs and cracks on the faces, turf and grit on the flat
  g.h=mix((t-.5)*.014+(m-.5)*.012,(face*.55+fold*.22+b3*.10+smoothstep(.36,.62,bed)*.5*bio.y+thin*.16*bio.y)*(1.-.75*gul*bio.w)-crk*.03,cl);
  g.c=mix(g.c,(rf*bio.x+rc*bio.y+rb*bio.z+rw*bio.w)*(1.-.16*sat(crk)*detail*(1.-gul*bio.w))*mix(shade,1.,bio.w*gul),cl); g.grass*=1.-cl; g.rock=cl; g.snow*=mix(1.,gul,cl);
  }
  // paths, with leaf litter drifting across them in the forest
  float pd=land.b+(s1.r-.5)*1.1+(m-.5)*1.4, pa=smoothstep(1.75,.9,pd);
  vec3 pc=mix(S(92.,64.,58.),S(168.,124.,98.),t); pc=mix(pc,mix(S(178.,100.,60.),S(230.,160.,104.),t),bio.y); pc=mix(pc,mix(S(66.,52.,38.),S(132.,104.,70.),t),bio.z); pc=mix(pc,mix(S(168.,182.,206.),S(214.,224.,238.),t),bio.w*.8);
  g.m.y=mix(g.m.y,1.,pa*(1.-bio.w*.8)); g.m.x*=1.-pa*.55; g.snow*=1.-pa*.55;
  float leaf=step(.56,s1.a)*bio.x; pc=mix(pc,mix(S(170.,62.,30.),S(236.,150.,54.),s1.r),leaf*smoothstep(.2,1.5,pd)*.9);
  if(pa>0.) g.c=mix(g.c,pc,pa); g.grass*=1.-smoothstep(2.1,1.2,land.b+(m-.5)*1.2);
  // shore
  float wl=land.g-land.r; float sh=smoothstep(-.9,-.1,wl);
  vec3 mud=mix(S(74.,62.,54.),S(140.,122.,104.),t); mud=mix(mud,mix(S(150.,92.,58.),S(222.,164.,108.),t),bio.y); mud=mix(mud,S(168.,186.,206.),bio.w*.7); mud=mix(mud,mix(S(34.,36.,28.),S(74.,70.,46.),t),bio.z);
  if(wl>-1.&&land.g>-50.){ // stones in the brook, sand in the cove, travertine round the springs
    float pbk=bio.x*(1.-smoothstep(30.,90.,distance(p,uCam)))*step(0.,land.g); if(pbk>.02){ vec4 q=pebbles(p.xz*2.7), q2=pebbles(p.xz*6.1+9.); vec3 pb=mix(S(92.,84.,84.),S(190.,172.,150.),q.x*.6+q2.x*.4); pb=mix(pb,S(176.,112.,78.),step(.78,q.x)); pb=mix(pb,S(120.,140.,146.),step(q.x,.16)); pb*=mix(.42,1.,min(q.y,.4+.6*q2.y)); mud=mix(mud,pb*(.8+.4*t),pbk*smoothstep(-.8,-.15,wl)); }
    float bch=bio.y*step(land.g,-1.); mud=mix(mud,mix(S(204.,166.,116.),S(244.,214.,164.),t),bch); sh=max(sh,bch*smoothstep(-2.6,-1.2,wl));
    vec3 tr=mix(mix(S(198.,122.,70.),S(232.,170.,106.),t),mix(S(222.,206.,176.),S(252.,244.,222.),t),smoothstep(-.75,-.2,wl+(t-.5)*.4)); tr=mix(tr,S(196.,232.,216.),smoothstep(.0,.35,wl)); mud=mix(mud,tr,spr); sh=max(sh,spr*smoothstep(-1.,-.5,wl)); }
  { float beach=bio.y*sh, brook=bio.x*sh; g.m=mix(g.m,vec4(0.,1.-max(beach,brook),brook,beach),sh); g.snow*=1.-sh; }
  g.c=mix(g.c,mud,sh); g.grass*=1.-smoothstep(-.35,-.05,wl); g.gloss=max(g.gloss,smoothstep(-.25,.05,wl)*.7);
  // opened ground: turf, subsoil with stones in it, clay, then the rock the country stands on
  { vec2 dg=digAt(p.xz); if(dg.y>.02){ float r1=vnoise(p.xz*2.3), ex=smoothstep(.16,.42,dg.y+(t-.5)*.25+(r1-.5)*.3); vec4 q=pebbles(p.xz*2.9+vec2(p.y*.9,p.y*.7)), q2=pebbles(p.xz*5.3+vec2(p.y*2.1,-p.y*1.7)+7.); float y=max(max(-dg.x,0.),9.*smoothstep(1.1,1.8,dg.y))+(vnoise(p.xz*.8+p.y*.3)-.5)*.55+(t-.5)*.3, st1=vnoise(vec2(p.y*2.6+vnoise(p.xz*.6)*1.4,3.)), k1=smoothstep(.15,.6,y), k2=smoothstep(1.6,3.1,y+st1*.7), k3=smoothstep(4.,6.2,y);
    vec3 af=mix(mix(S(44.,31.,25.),S(92.,66.,46.),t),mix(S(112.,72.,46.),S(178.,124.,80.),t),k1); af=mix(af,mix(S(150.,92.,58.),S(206.,152.,104.),st1),k2); af=mix(af,mix(S(82.,76.,80.),S(160.,150.,144.),t),k3);
    vec3 ae=mix(mix(S(142.,72.,40.),S(196.,112.,66.),t),mix(S(196.,112.,72.),S(236.,176.,122.),st1),k1); ae=mix(ae,mix(S(120.,56.,46.),S(186.,98.,72.),st1),k2);
    vec3 am=mix(mix(S(28.,26.,20.),S(66.,54.,36.),t),mix(S(78.,58.,38.),S(140.,108.,70.),t),k1); am=mix(am,mix(S(112.,96.,74.),S(168.,150.,118.),st1),k2);
    vec3 aw=mix(mix(S(206.,220.,240.),S(246.,250.,255.),t),mix(S(134.,178.,214.),S(196.,226.,244.),st1),k1); aw=mix(aw,mix(S(58.,68.,92.),S(128.,140.,164.),t),k2);
    vec3 e=af*bio.x+ae*bio.y+am*bio.z+aw*bio.w; float stn=step(.78,q.x)*(1.-bio.w*(1.-k2)); vec3 sc=mix(S(88.,78.,70.),S(164.,150.,132.),q.x*4.5-3.5); sc=mix(sc,S(206.,140.,96.),bio.y*.7); e=mix(e,sc,stn*smoothstep(.34,.62,q.y+(t-.5)*.2)*.8); e*=mix(.72,1.06,min(q.y,.3+.7*q2.y)); e*=1.-.30*smoothstep(.4,3.5,-dg.x)*(1.-bio.w*.6); e*=1.-.62*smoothstep(1.2,4.5,-dg.x)*smoothstep(80.,230.,distance(p,uCam));
    g.m=mix(g.m,vec4(0.,1.,0.,0.),ex*(1.-k3)); g.rock=max(g.rock*(1.-ex),ex*k3); g.snow=mix(g.snow,bio.w*(1.-k2),ex);
    g.c=mix(g.c,e,ex); g.h=mix(g.h,q.y*.075*(.4+stn)+q2.y*.028,ex); g.grass*=1.-smoothstep(.10,.30,dg.y); g.gloss*=1.-ex; g.bump=mix(g.bump,1.,ex); } }
  // living state: x burnt, y burning, z wet, w fresh snow
  float bn=smoothstep(.12,.55,st.x+(t-.5)*.35);
  g.c=mix(g.c,mix(S(24.,20.,20.),S(72.,62.,60.),t*t),bn*.94); g.grass*=1.-bn*.97;
  float em=0.; if(st.y>.01){ float v1=vnoise(p.xz*2.6+vnoise(p.xz*1.1)*2.), v2=vnoise(p.xz*7.3+4.); em=st.y*(smoothstep(.16,.0,abs(v1-.5))*.75+smoothstep(.10,.0,abs(v2-.5))*.5)*(.55+.75*vnoise(p.xz*1.4-uTime*.8)); g.c=mix(g.c,S(34.,26.,24.),sat(st.y*.8)); g.emis=em*2.4; g.c=mix(g.c,S(255.,92.,22.),sat(em)); } // glowing veins in what has burnt down
  float pud=smoothstep(.55,.95,st.z)*smoothstep(.93,.99,n.y)*smoothstep(.5,.72,vnoise(p.xz*.34)+pa*.18);
  g.c*=1.-.42*st.z*(1.-bio.w); g.gloss=max(g.gloss,max(st.z*.35,pud)); g.bump*=1.-pud;
  float sn=smoothstep(.1,.5,st.w*(.6+.8*m))*smoothstep(.6,.8,n.y); g.snow=max(g.snow,sn); g.c=mix(g.c,mix(S(196.,214.,238.),S(246.,250.,255.),t),sn); g.grass*=1.-sn*.8;
  return g;
}
`;

/** Sky gradient, sun and aerial perspective: the flat, graded layers the whole look rests on. */
export const ATMOS = /* glsl */`
uniform vec3 uSunDir,uSunCol,uKeyDir,uKeyCol,uSkyTop,uSkyMid,uSkyHor,uFogA,uFogB,uAmbSky,uAmbGnd;
uniform vec4 uFogP; // density, base height, height falloff, maximum
uniform float uNight,uStorm,uFlash,uVale;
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
  // the air is thick near the ground and thin above it: what counts is how much of it lies between
  float a=max(uCam.y-uFogP.y,0.)*uFogP.z, b=max(p.y-uFogP.y,0.)*uFogP.z, m=abs(b-a)<.01?exp(-a):(exp(-a)-exp(-b))/(b-a);
  float f=(1.-exp(-pow(d*uFogP.x*(.25+.75*m)*1.02,mix(1.95,1.4,uStorm))))*uFogP.w*(1.-.62*smoothstep(50.,220.,uCam.y-p.y)*smoothstep(-.02,-.42,dir.y)); // clear for the first two hundred metres, thick beyond the first thousand
  float s=pow(max(dot(dir,uSunDir),0.),5.);
  vec3 c=mix(uFogA,uFogB,smoothstep(30.,900.,d)); c=mix(c,skyGrad(normalize(vec3(dir.x,max(dir.y,.06),dir.z))),smoothstep(500.,3000.,d)*.85);
  c+=uSunCol*s*.09*(1.-uStorm);
  // from high up, the mist that lies in the low country: banks of it along the rivers and in the marsh, drifting
  float hi=smoothstep(55.,170.,uCam.y-uFogP.y)*uVale; if(hi>.01&&p.y<40.){ vec2 q=(p.xz-uWindOff*.8)*.0052; float n=vnoise(q)*.58+vnoise(q*2.6+5.)*.28+vnoise(q*6.3+vec2(uTime*.015,3.))*.14, k=smoothstep(.50,.74,n)*smoothstep(38.,7.,p.y+(n-.5)*20.)*smoothstep(-.5,3.,p.y)*hi; k*=1.-smoothstep(900.,1500.,d); c=mix(c,mix(uFogA,uAmbSky*1.1+uKeyCol*.22,.6),k/(k+f+.001)); f+=(1.-f)*k*.8; }
  return vec4(c,f);
}
`;

export const SHADOWS = /* glsl */`
uniform sampler2DShadow tSh0,tSh1,tSh2;
uniform mat4 uShM[3];
uniform sampler2D tLee; // over the whole land: how high the shade of the hills stands, and how far off the hill is
uniform sampler2D tGrove; // how thickly the land is grown over, and how high (in metres / 64)
/** The shade of woods too far off to have a shadow map: how much of the light a place gets that reaches it slantwise through the crowns. */
float woods(vec3 p){ float g=landLow(p.xz).r, h=p.y-g; vec2 q=p.xz+uKeyDir.xz*min(max(5.-h*.5,0.)/max(uKeyDir.y,.12),26.); vec2 v=textureLod(tGrove,q/LAND+.5,0.).rg; float top=v.y*64.; return 1.-.72*v.x*smoothstep(top*.95,top*.35,h); }
float lee(vec3 p){ vec2 s=texture(tLee,p.xz/LAND+.5).rg; return smoothstep(-1.,1.,(p.y-s.r)/(.15+s.g*.02)); }
uniform vec4 uShR; // texel world sizes of the three cascades, w softness
uniform sampler2D tCloudMap;
uniform vec3 uCloud; // map size, base height, top height
float shTap(int c,vec3 q){ return c==0?texture(tSh0,q):c==1?texture(tSh1,q):texture(tSh2,q); }
float cloudShade(vec3 p){
  vec3 d=uKeyDir; if(d.y<.03) return 1.;
  vec2 q=p.xz+d.xz*min((363.5-p.y)/d.y,1500.);
  float c=texture(tCloudMap,q/uCloud.x+.5).r;
  return 1.-.82*smoothstep(.34,.72,c);
}
int cascadeOf(vec3 p,out vec3 q,float lim,int c0){
  for(int c=c0;c<3;c++){ q=(uShM[c]*vec4(p,1.)).xyz; if(all(lessThan(abs(q-.5),vec3(c<2?lim:.485,c<2?lim:.485,.485)))) return c; } return -1;
}
// Four taps of the chip's own 2x2 filter, placed and weighted so that together they make a smooth 3x3 tent. No random turning: a soft
// edge that is made of noise falls apart into grain wherever something has just moved.
float tent(int c,vec3 q){
  float S=float(textureSize(tSh0,0).x); vec2 u=q.xy*S, b=floor(u+.5), t=u+.5-b; b=(b-.5)/S; vec2 w0=3.-2.*t, w1=1.+2.*t, o0=((2.-t)/w0-1.)/S, o1=(t/w1+1.)/S;
  return (w0.x*w0.y*shTap(c,vec3(b+o0,q.z))+w1.x*w0.y*shTap(c,vec3(b+vec2(o1.x,o0.y),q.z))+w0.x*w1.y*shTap(c,vec3(b+vec2(o0.x,o1.y),q.z))+w1.x*w1.y*shTap(c,vec3(b+o1,q.z)))*.0625;
}
float mapped(int c,vec3 p,vec3 n,float nl,out float e){ float tx=c==0?uShR.x:c==1?uShR.y:uShR.z; vec3 q=(uShM[c]*vec4(p+n*tx*(1.2+2.2*(1.-nl)),1.)).xyz; vec2 a=abs(q.xy-.5); e=max(a.x,a.y); if(e>.49||q.z>1.) return 1.; q.z-=c==0?.0006:.0008; return tent(c,q); }
float sunShadow(vec3 p,vec3 n){
  float nl=max(dot(n,uKeyDir),0.), e; vec3 q; int c=cascadeOf(p,q,.485,0); if(c<0) return lee(p)*woods(p);
  // The finest map leaves out what the next one shows well enough: the leaves overhead, whose shade is soft by the time it gets here. Each map fades into the next.
  if(c==0){ float s=mapped(0,p,n,nl,e); s=mix(s,1.,smoothstep(.42,.48,e)); return s>.01?min(s,mapped(1,p,n,nl,e)):s; }
  if(c==1){ float s=mapped(1,p,n,nl,e); if(e>.42){ float f; s=mix(s,mapped(2,p,n,nl,f)*lee(p),smoothstep(.42,.48,e)); } return s; }
  float s=mapped(2,p,n,nl,e); return mix(s,e>.4?woods(p):1.,smoothstep(.4,.485,e))*lee(p);
}
`;

/** Metal/roughness shading, lit by the sun, by the sky's spherical harmonics and by the sky map's reflections. */
export const PBR = /* glsl */`
uniform sampler2D tEnv; uniform vec3 uSH[9];
vec2 envUv(vec3 n){ n/=abs(n.x)+abs(n.y)+abs(n.z); vec2 e=n.z>=0.?n.xy:(1.-abs(n.yx))*vec2(n.x>=0.?1.:-1.,n.y>=0.?1.:-1.); return e*.5+.5; }
vec3 envAt(vec3 r,float ro){ return textureLod(tEnv,envUv(normalize(r)),ro*(1.7-.7*ro)*5.).rgb; }
vec3 skyLight(vec3 n){ return max(uSH[0]+uSH[1]*n.y+uSH[2]*n.z+uSH[3]*n.x+uSH[4]*(n.x*n.y)+uSH[5]*(n.y*n.z)+uSH[6]*(3.*n.z*n.z-1.)+uSH[7]*(n.x*n.z)+uSH[8]*(n.x*n.x-n.y*n.y),0.); }
precision highp sampler2DArray; uniform sampler2DArray tLight; uniform float uBaked;
// Baked in Cycles (tools/blender/light.py): four layers of probes over the land, each holding how open the sky is from
// every side and the colour of whatever hides the rest of it. The sky and the sun of the moment are applied here.
vec4 probeAt(vec3 p,vec3 n,vec3 r){
  vec3 q=p+n*1.1; vec2 u=q.xz/WORLD+.5; float h=max(q.y-landLow(q.xz).r,.55), s=h<3.2?(h-.55)/2.65:h<10.?1.+(h-3.2)/6.8:h<26.?2.+(h-10.)/16.:3.; float a=min(floor(s),2.), f=s-a;
  vec4 v=mix(texture(tLight,vec3(u,a)),texture(tLight,vec3(u,a+1.)),f); vec3 g=mix(texture(tLight,vec3(u,a+4.)).rgb,texture(tLight,vec3(u,a+5.)).rgb,f); g*=g*.625; float o=v.a*v.a, high=1.-uBaked*(1.-smoothstep(26.,60.,h))*(1.-smoothstep(300.,345.,max(abs(q.x),abs(q.z)))); vec3 d=(v.rgb-.5)*1.25; o=mix(o,.5,high); if(high>0.){ vec2 w=textureLod(tGrove,q.xz/LAND+.5,1.).rg; float u=w.x*smoothstep(w.y*60.,w.y*14.,h); vec4 b=bioAt(q.xz); o=mix(o,mix(.5,.16,u),high); d=mix(d,vec3(0.,mix(.5,.17,u),0.),high); g=mix(g,mix(vec3(.16,.15,.08)+vec3(.12,.05,.02)*b.y+vec3(.10,.13,.20)*b.w,vec3(.20,.13,.05)*b.x+vec3(.13,.14,.06)*(b.y+b.z)+vec3(.08,.10,.12)*b.w,u),high); }
  float see=clamp(o+dot(d,n),.012,1.); vec3 up=skyLight(vec3(0,1,0)), sky=skyLight(normalize(n+vec3(0,1.15,0))), lit=g*(up*min(o*2.,1.)*.9+uKeyCol*max(uKeyDir.y,0.)*smoothstep(.02,.5,o)*.62);
  return vec4(sky*see+lit*(1.-see),smoothstep(0.,.42,o+dot(d,r)));
}
vec3 ggx(vec3 n,vec3 v,vec3 l,float ro,vec3 f0){ float nl=dot(n,l); if(nl<=0.) return vec3(0); vec3 h=normalize(v+l); float a=ro*ro, a2=a*a, nh=sat(dot(n,h)), nv=max(dot(n,v),.03), q=nh*nh*(a2-1.)+1.; float D=a2/(3.14159*q*q), G=.5/mix(2.*nl*nv,nl+nv,a); float x=1.-sat(dot(v,h)); return (f0+(1.-f0)*x*x*x*x*x)*min(D*G,60.)*nl; }
vec3 envBrdf(vec3 f0,float ro,float nv){ vec4 r=ro*vec4(-1.,-.0275,-.572,.022)+vec4(1.,.0425,1.04,-.04); float a=min(r.x*r.x,exp2(-9.28*nv))*r.x+r.y; vec2 ab=vec2(-1.04,1.04)*a+r.zw; return f0*ab.x+ab.y; }
`;
