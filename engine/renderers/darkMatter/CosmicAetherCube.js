import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';
import { createRandom, disposeRenderable, setPosition } from './math.js';

const COLOR_BLUE = [0.18, 0.62, 1.0];
const COLOR_GREEN = [0.16, 0.95, 0.62];
const COLOR_PINK = [1.0, 0.34, 0.82];
const COLOR_WHITE = [0.9, 0.95, 1.0];
// Six faces: opposite faces share a theme.
const FACE_COLOR = {
  right: COLOR_BLUE, left: COLOR_BLUE,
  top: COLOR_GREEN, bottom: COLOR_GREEN,
  front: COLOR_PINK, back: COLOR_PINK,
};
const PALETTE = [COLOR_BLUE, COLOR_GREEN, COLOR_PINK, COLOR_WHITE];

const NOISE_GLSL = `
float hash13(vec3 p){p=fract(p*0.1031);p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}
float vnoise(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);
return mix(mix(mix(hash13(i),hash13(i+vec3(1.,0.,0.)),f.x),mix(hash13(i+vec3(0.,1.,0.)),hash13(i+vec3(1.,1.,0.)),f.x),f.y),
mix(mix(hash13(i+vec3(0.,0.,1.)),hash13(i+vec3(1.,0.,1.)),f.x),mix(hash13(i+vec3(0.,1.,1.)),hash13(i+vec3(1.,1.,1.)),f.x),f.y),f.z);}
float fbm(vec3 p){float v=0.0;float a=0.6;for(int i=0;i<3;i++){v+=vnoise(p)*a;p=p*2.13+7.7;a*=0.5;}return v;}
vec3 curl(vec3 p,float t){
  // 廉价 swirl（0 次 vnoise）：对流/涡旋外观，成本极低
  return normalize(vec3(
    sin(p.y*2.1+t*0.7)+p.z*0.5,
    cos(p.x*1.7-t*0.5)+p.z*0.3,
    sin(p.z*2.6+t*0.4)+p.x*0.4
  )+vec3(0.001));
}`;

const NEBULA_VERTEX = `
uniform vec3 uCamObj;
varying vec3 vObjPos;
varying vec3 vRayDir;
varying mat3 vModelRot;
void main(){
  vObjPos=position;
  vRayDir=position-uCamObj;
  vModelRot=mat3(modelMatrix);
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
}`;

const NEBULA_FRAGMENT = `
uniform float uTime,uBreath,uSurge,uOpacity,uMotion,uSteps,uHalf;
uniform vec3 uCamObj;
varying vec3 vObjPos;
varying vec3 vRayDir;
varying mat3 vModelRot;
${NOISE_GLSL}
vec2 boxIntersect(vec3 ro,vec3 rd,vec3 ext){
  vec3 inv=1.0/rd;
  vec3 t0=(-ext-ro)*inv;
  vec3 t1=(ext-ro)*inv;
  vec3 tmin=min(t0,t1);
  vec3 tmax=max(t0,t1);
  float tn=max(max(tmin.x,tmin.y),tmin.z);
  float tf=min(min(tmax.x,tmax.y),tmax.z);
  return vec2(tn,tf);
}
vec3 faceColor(vec3 p){
  // 按世界方向着色：颜色跟随面的世界朝向（cube 旋转时面颜色跟着走）
  vec3 pw=vModelRot*p;
  float r=max(length(pw),0.0001);
  vec3 d=pw/r;
  vec3 w=pow(abs(d),vec3(5.0));
  float s=max(w.x+w.y+w.z,0.0001);
  vec3 cx=vec3(0.16,0.60,1.10);
  vec3 cy=vec3(0.10,0.95,0.62);
  vec3 cz=vec3(1.10,0.32,0.88);
  return (w.x*cx+w.y*cy+w.z*cz)/s;
}
void main(){
  vec3 rd=normalize(vRayDir);
  vec2 hit=boxIntersect(uCamObj,rd,vec3(uHalf));
  float tn=max(hit.x,0.0);
  float tf=hit.y;
  if(tf<=tn){discard;}
  float stepLen=(tf-tn)/uSteps;
  vec3 acc=vec3(0.0);
  float trans=1.0;
  float t=tn+stepLen*0.5;
  float flowT=uTime*0.32*uMotion;
  for(int i=0;i<32;i++){
    if(float(i)>=uSteps)break;
    vec3 p=uCamObj+rd*t;
    float r=length(p);
    vec3 cp=curl(p*1.4+vec3(flowT*0.6,0.0,-flowT*0.3),flowT);
    // 旋转采样坐标（搅拌涡旋感）
    float ang=flowT*0.5;
    float cA=cos(ang),sA=sin(ang);
    vec3 rp=vec3(p.x*cA-p.y*sA,p.x*sA+p.y*cA,p.z);
    // 大尺度云团漂移：整体缓慢移动，云团进出于边界
    float bigCloud=fbm(p*1.6+vec3(flowT*1.1,-flowT*0.8,flowT*0.6));
    // 主密度：旋转 + 多向流动
    float dens=fbm(rp*3.1+cp*0.35+vec3(flowT*1.4,-flowT*1.1,flowT*0.7));
    // 细丝：反向更快流动
    float strands=abs(fbm(p*6.2+vec3(-flowT*1.7,flowT*1.2,-flowT*0.8))-0.42);
    dens=dens*0.45+strands*0.90+bigCloud*0.40;
    float ionPatch=smoothstep(0.42,0.75,dens);
    vec3 baseCol=faceColor(p);
    baseCol*=0.55+ionPatch*0.95;
    float bubble=pow(max(0.0,strands-0.38),2.0)*1.6;
    baseCol+=vec3(0.25,0.35,0.55)*bubble*(0.6+0.4*uBreath);
    baseCol=clamp(baseCol,vec3(0.0),vec3(1.9));
    float core=exp(-(r/uHalf)*(r/uHalf)*14.0);
    vec3 coreCol=mix(vec3(0.42,1.0,1.15),vec3(0.85,1.0,1.05),core);
    baseCol=mix(baseCol,coreCol*1.5,clamp(core*1.6,0.0,1.0)*0.55);
    // 动态阈值：云边界随大云团起伏，云团自由进出
    float thresh=0.12+bigCloud*0.18;
    dens=smoothstep(thresh,thresh+0.50,dens)*(0.6+0.4*uBreath);
    // 径向分布随大云团起伏（非固定边界）
    float radial=0.60+0.75*(1.0-clamp(r/uHalf,0.0,1.0));
    radial*=0.7+0.6*bigCloud;
    dens*=radial;
    // 柔和体积微光（缓慢流动，非闪烁星点）
    float glimmer=0.5+0.5*sin(flowT*1.3+vnoise(p*5.0)*6.2831);
    vec3 emit=baseCol*dens*5.5*(0.82+0.18*glimmer);
    acc+=trans*emit*stepLen*3.0;
    acc+=coreCol*core*(5.5+uSurge*2.8)*stepLen*1.1;
    trans*=exp(-(dens*5.6+core*1.0)*stepLen);
    if(trans<0.02)break;
    t+=stepLen;
  }
  // 色度保持压缩：压亮度保色相，防过曝白化
  float l=dot(acc,vec3(0.299,0.587,0.114));
  float nl=l/(1.0+l*0.25);
  acc*=nl/max(l,0.0001);
  float alpha=(1.0-trans)*uOpacity;
  if(alpha<0.01)discard;
  gl_FragColor=vec4(acc*uOpacity,alpha);
}`;

const SHELL_VERTEX = `
uniform float uTime;
uniform vec3 uCamObj;
varying vec3 vObjPos;
varying vec3 vObjNormal;
varying vec3 vView;
void main(){
  // 浮动呼吸：面沿法线起伏（各面独立相位，此起彼伏）
  float wave=sin(uTime*0.9+position.x*7.0+position.y*6.0+position.z*5.0)*0.026;
  wave+=sin(uTime*0.6-position.x*5.0+position.z*8.0+position.y*4.0)*0.016;
  vec3 p=position+normal*wave;
  // 整体呼吸缩放
  float breathe=1.0+0.035*sin(uTime*0.85);
  p*=breathe;
  vObjPos=p;
  vObjNormal=normal;
  vec4 mv=modelViewMatrix*vec4(p,1.0);
  vView=normalize(-mv.xyz);
  gl_Position=projectionMatrix*mv;
}`;

const SHELL_FRAGMENT = `
uniform float uTime,uOpacity,uBreath,uSurge,uSideSign,uHalf;
uniform vec3 uCamObj;
varying vec3 vObjPos;
varying vec3 vObjNormal;
varying vec3 vView;
vec3 filmIris(float d,float phase){
  vec3 a=vec3(0.5,0.5,0.5),b=vec3(0.5,0.5,0.5),c=vec3(1.0,1.0,1.0),e=vec3(0.00,0.33,0.67);
  return a+b*cos(6.28318*(c*d+e+phase));
}
void main(){
  vec3 V=normalize(vObjPos-uCamObj);
  vec3 N=normalize(vObjNormal)*uSideSign;
  float fres=pow(1.0-abs(dot(N,V)),2.4);
  vec3 q=abs(vObjPos)/uHalf;
  vec3 d=1.0-q;
  float m2=max(max(min(d.x,d.y),min(d.y,d.z)),min(d.x,d.z));
  float edge=1.0-smoothstep(0.012,0.085,m2);
  float viewAngle=1.0-abs(dot(N,V));
  float film=0.5+0.5*cos((viewAngle*8.0+0.02*fres*5.0)*50.0-uTime*0.7);
  vec3 filmCol=filmIris(film*0.35+uTime*0.03,0.0);
  vec3 glassTint=mix(vec3(0.05,0.09,0.20),vec3(0.18,0.13,0.32),fres);
  glassTint+=fres*vec3(0.35,0.65,0.95)*0.7;
  glassTint=mix(glassTint,filmCol*0.55,0.30*fres+0.12);
  vec3 color=mix(glassTint,vec3(0.04,0.05,0.10),edge*0.45);
  color+=edge*vec3(0.35,0.65,1.0)*(0.25+0.6*uSurge+0.35*uBreath);
  color+=fres*vec3(0.18,0.28,0.50)*uBreath*0.4;
  // Face center ~0.36, edge ~0.95，叠加呼吸明暗
  float alpha=(0.36+fres*0.17+edge*0.32)*(0.88+0.12*sin(uTime*0.9))*uOpacity;
  if(uSideSign<0.0)alpha*=0.55;
  if(alpha<0.008)discard;
  gl_FragColor=vec4(color*uOpacity,alpha);
}`;

const EDGE_VERTEX = `
uniform float uTime,uOpacity,uBreath,uSurge;
uniform vec3 uOmega;
attribute vec3 aColorA;
attribute vec3 aColorB;
attribute float aEdgeIndex;
varying vec3 vColor;
varying float vAlong;
void main(){
  vAlong=position.y+0.5;
  vColor=mix(aColorA,aColorB,abs(sin(vAlong*3.14159)));
  vec3 p=position;
  float wave=sin(vAlong*9.0+uTime*2.1+aEdgeIndex*3.7)*0.04;
  wave+=sin(vAlong*17.0-uTime*3.3+aEdgeIndex*5.1)*0.02;
  p.x+=wave;
  p.z+=cos(vAlong*11.0+uTime*1.7+aEdgeIndex*2.3)*0.03;
  // Centrifugal jelly wobble.
  vec3 center=vec3(0.0,position.y,0.0);
  vec3 centrif=cross(uOmega,center);
  p+=centrif*0.015;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.0);
}`;

const EDGE_FRAGMENT = `
uniform float uTime,uOpacity,uBreath,uSurge;
varying vec3 vColor;
varying float vAlong;
void main(){
  float pulse=0.85+0.15*sin(uTime*1.6+vAlong*7.0)+0.10*uSurge;
  float tw=0.7+0.3*sin(uTime*(1.2+sin(vAlong*13.0)));
  vec3 col=vColor*pulse*(0.9+0.6*uBreath+0.8*uSurge)+vec3(1.0)*0.15*tw;
  float alpha=(0.55+0.35*tw)*uOpacity;
  if(alpha<0.01)discard;
  gl_FragColor=vec4(col*uOpacity,alpha);
}`;

const JET_VERTEX = `
uniform float uTime,uMotion,uPhase;
uniform vec3 uOmega;
attribute vec3 aFaceColor;
attribute float aEdgeIndex;
varying vec2 vUv;
varying vec3 vColor;
varying float vDist;
void main(){
  vUv=uv;
  vColor=aFaceColor;
  vDist=uv.y*5.0;
  vec3 p=position;
  // 喇叭口：横向随距离扩张，形成扇形喷射
  float horn=1.0+uv.y*uv.y*0.4;
  p.x*=horn;
  // 近端舌状起伏：沿边方向高频细丝抖动，近端明显
  p.y+=sin(position.x*14.0+uTime*3.0*uMotion+uPhase*6.0)*0.05*exp(-uv.y*3.0);
  // 中段风摆：极光帘式横向摆动
  p.x+=sin(uv.y*5.0-uTime*2.0*uMotion+uPhase*9.0)*0.10*uv.y;
  p.z+=cos(uv.y*4.0-uTime*1.6*uMotion+uPhase*11.0)*0.08*uv.y;
  // 离心甩出：向切向弯曲
  vec3 edgeC=vec3(position.x,0.0,position.z);
  vec3 fling=cross(uOmega,edgeC);
  p+=fling*uv.y*uv.y*0.35;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.0);
}`;

const JET_FRAGMENT = `
uniform float uTime,uOpacity,uBreath,uSurge,uPhase,uMotion;
uniform vec3 uDarkColor;
varying vec2 vUv;
varying vec3 vColor;
varying float vDist;
void main(){
  float along=vUv.y;
  float across=vUv.x*2.0-1.0;
  float d=vDist;
  // 三段连续遮罩（无跳变）
  float nearM=exp(-d*2.2);
  float midM=smoothstep(0.5,1.2,d)*(1.0-smoothstep(2.0,3.2,d));
  float farM=smoothstep(1.9,2.8,d)*exp(-max(0.0,d-3.0)*0.55);
  // 宽度随距离扩张（束状→帘→弥散）
  float width=0.28+0.85*smoothstep(0.0,2.8,d);
  float body=exp(-(across*across)/(width*width*0.5));
  // 细丝频率：近端多股，远端合并
  float strandFreq=mix(30.0,9.0,smoothstep(0.0,2.2,d));
  float strand=0.55+0.45*sin(across*strandFreq+d*9.0-uTime*7.0*uMotion+uPhase*20.0);
  strand*=0.6+0.4*sin(d*14.0-uTime*5.0*uMotion+uPhase*33.0);
  // 中段帘：低频褶皱 + 分叉合并
  float fold=0.7+0.3*sin(d*6.0-uTime*3.5*uMotion+across*4.0+uPhase*12.0);
  float branch=0.6+0.4*sin(d*3.0+uTime*2.0*uMotion+across*8.0+uPhase*7.0);
  float intensity=nearM*(0.55+0.75*strand)*1.6+midM*fold*branch*1.3+farM*body*0.9;
  intensity*=body*(0.8+0.4*uBreath+0.9*uSurge);
  // 平滑闪烁（无断层）
  float flicker=0.8+0.2*sin(uTime*(2.2+uPhase)+d*5.0);
  intensity*=flicker;
  // 颜色向外渐变
  vec3 jetCol=mix(vColor,uDarkColor,smoothstep(0.5,3.5,d));
  vec3 col=jetCol*intensity;
  float alpha=intensity*uOpacity;
  if(alpha<0.01)discard;
  gl_FragColor=vec4(col*uOpacity,alpha);
}`;

const STAR_VERTEX = `
attribute float aSize,aPhase,aFace;
attribute vec3 aColor;
uniform float uTime,uPixelRatio,uViewportH,uMotion,uNovaIndex,uNovaStrength,uOpacity;
varying vec3 vColor;
varying float vTw;
void main(){
  vec3 p=position;
  p+=0.04*vec3(sin(uTime*0.5*uMotion+aPhase*9.0),cos(uTime*0.42*uMotion+aPhase*7.0),sin(uTime*0.36*uMotion+aPhase*5.0));
  vec4 mv=modelViewMatrix*vec4(p,1.0);
  float tw=0.72+0.28*sin(uTime*(1.2+aPhase)+aPhase*31.0);
  float novaBoost=1.0;
  if(abs(aFace-uNovaIndex)<0.5) novaBoost=1.0+uNovaStrength*12.0;
  vTw=tw*novaBoost;
  float px=aSize*novaBoost*tw*projectionMatrix[1][1]*uViewportH*0.5/max(0.1,-mv.z);
  gl_PointSize=clamp(px,1.0,48.0*uPixelRatio);
  gl_Position=projectionMatrix*mv;
  vColor=aColor;
}`;

const STAR_FRAGMENT = `
uniform float uOpacity;
varying vec3 vColor;
varying float vTw;
void main(){
  vec2 c=gl_PointCoord-0.5;
  float d=length(c);
  float a=smoothstep(0.5,0.08,d);
  float core=smoothstep(0.16,0.0,d);
  float alpha=(a*0.5+core*0.9)*vTw*uOpacity;
  if(alpha<0.01)discard;
  gl_FragColor=vec4((vColor*a+vec3(1.0)*core*0.6)*uOpacity,alpha);
}`;

const EYE_VERTEX = `
uniform float uTime,uOpacity,uBreath,uSurge,uBlink;
uniform vec3 uCamObj;
attribute float aPhase;
varying vec2 vUv;
varying float vBlink;
varying float vPhase;
void main(){
  vUv=uv;
  vBlink=uBlink;
  vPhase=aPhase;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
}`;

const EYE_FRAGMENT = `
uniform float uTime,uOpacity,uMotion,uSurge;
varying vec2 vUv;
varying float vBlink;
varying float vPhase;
void main(){
  vec2 c=vUv-0.5;
  float r=length(c);
  float angle=atan(c.y,c.x);
  // Spiral arms.
  float spiral=sin(angle*3.0+r*18.0-uTime*2.5*uMotion-vPhase*5.0);
  float arm=smoothstep(0.2,0.7,spiral)*(1.0-smoothstep(0.36,0.46,r));
  // Dark center (event horizon).
  float dark=1.0-smoothstep(0.06,0.16,r);
  // Doppler beaming: one side blue-bright, other red-dark.
  float beam=0.5+0.5*cos(angle-uTime*3.0*uMotion-vPhase*4.0);
  vec3 blueSide=vec3(0.35,0.75,1.0)*(0.6+0.4*beam);
  vec3 redSide=vec3(0.65,0.20,0.25)*(0.6-0.4*beam);
  vec3 col=mix(redSide,blueSide,beam);
  col+=vec3(0.9,0.95,1.0)*arm*0.9;
  col=mix(col,vec3(0.01,0.02,0.04),dark*0.92);
  float glow=exp(-r*r*3.0);
  float alpha=glow*(0.55+0.25*arm+0.20*uSurge)*vBlink*uOpacity;
  if(alpha<0.01)discard;
  gl_FragColor=vec4(col*uOpacity,alpha);
}`;

const MIST_VERTEX = `
attribute float aSize,aAlpha;
attribute vec3 aColor;
uniform float uPixelRatio,uViewportH;
varying vec3 vColor;
varying float vAlpha;
void main(){
  vec4 mv=modelViewMatrix*vec4(position,1.0);
  float px=aSize*projectionMatrix[1][1]*uViewportH*0.5/max(0.1,-mv.z);
  gl_PointSize=clamp(px,1.0,64.0*uPixelRatio);
  gl_Position=projectionMatrix*mv;
  vColor=aColor;
  vAlpha=aAlpha;
}`;

const MIST_FRAGMENT = `
uniform float uOpacity;
varying vec3 vColor;
varying float vAlpha;
void main(){
  vec2 c=gl_PointCoord-0.5;
  float d=length(c);
  float a=smoothstep(0.5,0.05,d);
  a*=a;
  float alpha=a*vAlpha*uOpacity;
  if(alpha<0.008)discard;
  gl_FragColor=vec4(vColor*alpha,alpha);
}`;

const STREAK_VERTEX = `
attribute vec3 aStart,aEnd,aColor;
attribute float aSide,aAlong,aAlpha;
uniform float uPixelRatio;
uniform vec2 uViewport;
varying vec3 vColor;
varying float vAcross,vAlong,vAlpha;
void main(){
  vec4 va=modelViewMatrix*vec4(aStart,1.0);
  vec4 vb=modelViewMatrix*vec4(aEnd,1.0);
  vec4 ca=projectionMatrix*va;
  vec4 cb=projectionMatrix*vb;
  vec2 d=(cb.xy/cb.w-ca.xy/ca.w)*uViewport;
  vec2 n=normalize(vec2(-d.y,d.x)+vec2(0.0001,0.0));
  vec4 clip=mix(ca,cb,aAlong);
  float width=(1.6+3.2*aAlpha)*uPixelRatio;
  clip.xy+=n*aSide*width*2.0/uViewport*clip.w;
  gl_Position=clip;
  vColor=aColor;vAcross=aSide;vAlong=aAlong;vAlpha=aAlpha;
}`;

const STREAK_FRAGMENT = `
uniform float uOpacity;
varying vec3 vColor;
varying float vAcross,vAlong,vAlpha;
void main(){
  float edge=1.0-smoothstep(0.4,1.0,abs(vAcross));
  float fade=sin(3.14159265*vAlong);
  float alpha=edge*fade*vAlpha*uOpacity;
  if(alpha<0.012)discard;
  gl_FragColor=vec4(vColor*alpha,alpha);
}`;

const HALO_VERTEX = `
varying vec2 vUv;
void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`;

const HALO_FRAGMENT = `
uniform float uOpacity,uBreath,uSurge;
varying vec2 vUv;
void main(){
  vec2 c=vUv-0.5;
  float r=length(c)*2.0;
  float glow=exp(-r*r*3.4);
  vec3 col=mix(vec3(0.22,0.5,1.0),vec3(0.85,0.3,0.8),0.32+0.25*sin(r*5.0));
  col=mix(col,vec3(0.2,0.9,0.6),0.18);
  float a=glow*(0.05+0.04*uBreath+0.10*uSurge)*uOpacity;
  if(a<0.01)discard;
  gl_FragColor=vec4(col*a,a);
}`;

// 电弧根部光晕（柔和光球，替代折线闪电根部）
const ARC_GLOW_FRAGMENT = `
uniform float uOpacity,uTime;
uniform vec3 uColor;
varying vec2 vUv;
void main(){
  vec2 c=vUv-0.5;
  float r=length(c)*2.0;
  float glow=exp(-r*r*2.6)*(0.55+0.45*sin(uTime*3.0-r*6.0));
  vec3 col=uColor*glow+vec3(1.0)*pow(glow,3.0)*0.4;
  float a=glow*uOpacity;
  if(a<0.01)discard;
  gl_FragColor=vec4(col,a);
}`;

// ===== 中心奇点：核心光晕（暖白→金黄→橙红渐变 + 光子环 + 3 层球壳可复用）=====
const CORE_GLOW_FRAGMENT = `
uniform float uOpacity,uPulse,uTime,uTint,uCore;
uniform vec3 uColor;
varying vec2 vUv;
float hash21(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
float vnoise2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);
  return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x),mix(hash21(i+vec2(0,1)),hash21(i+vec2(1,1)),f.x),f.y);}
float fbm2(vec2 p){float v=0.0;float a=0.55;for(int i=0;i<4;i++){v+=vnoise2(p)*a;p=p*2.1+3.7;a*=0.5;}return v;}
void main(){
  vec2 c=vUv-0.5;
  float r=length(c)*2.0;
  float ang=atan(c.y,c.x)+uTime*0.30;
  float rr=r+0.16*fbm2(vec2(cos(ang),sin(ang))*2.0+uTime*0.20);
  float smA=fbm2(vec2(cos(ang),sin(ang))*3.0+vec2(uTime*0.16,0.0));
  float smB=fbm2(vec2(cos(ang+2.1),sin(ang+2.1))*3.5-vec2(0.0,uTime*0.12));
  // 暖色本体：内暖白 → 金黄 → 橙红（按 r 渐变，蓝青仅点缀）
  vec3 hot=vec3(1.0,0.98,0.92);
  vec3 golden=vec3(1.0,0.84,0.32);
  vec3 orange=vec3(1.0,0.48,0.12);
  vec3 body=mix(hot,golden,smoothstep(0.0,0.55,r));
  body=mix(body,orange,smoothstep(0.55,1.15,r));
  vec3 teal=vec3(0.35,0.62,1.0);
  vec3 smoke=mix(body,teal,smA*0.08+smB*0.05);
  float glow=exp(-rr*rr*2.0);
  // 光子球：中心略暗，r≈0.13 处环形爆发最亮
  float disc=exp(-r*r*26.0);
  float phRing=exp(-pow(r-0.13,2.0)*140.0);
  vec3 col=smoke*glow*0.55;
  col+=uColor*(disc*0.26+phRing*1.0)*0.34;
  col+=hot*exp(-r*r*20.0)*0.26;
  float a=(glow*0.6+phRing)*uOpacity*uPulse;
  if(a<0.01)discard;
  gl_FragColor=vec4(col*uOpacity,a);
}`;

// ===== 中心奇点：星芒（4 主芒 + 8 次芒，缓慢旋转）=====
const STARBURST_VERTEX = `
varying vec2 vUv;
void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`;

const STARBURST_FRAGMENT = `
uniform float uOpacity,uRot;
varying vec2 vUv;
void main(){
  vec2 c=(vUv-0.5)*2.0;
  float r=length(c);
  if(r<0.02)discard;
  float a=atan(c.y,c.x)+uRot;
  float m4=pow(abs(cos(a*4.0)),26.0);
  float m8=pow(abs(cos(a*8.0)),80.0);
  float spike=(m4*1.0+m8*0.30)*max(0.0,1.0-r*0.85);
  spike=pow(spike,1.3);
  float alpha=spike*uOpacity;
  if(alpha<0.01)discard;
  gl_FragColor=vec4(vec3(1.0,0.96,0.86)*alpha,alpha);
}`;

// ===== 中心奇点：喷流轴（双向锥形淡青蓝光柱）=====
const CORE_JET_VERTEX = `
varying vec3 vLocal;
void main(){vLocal=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`;

const CORE_JET_FRAGMENT = `
uniform float uOpacity,uHalf;
varying vec3 vLocal;
void main(){
  float y=abs(vLocal.y);
  float a=uOpacity*max(0.0,1.0-y/uHalf);
  if(a<0.008)discard;
  vec3 col=mix(vec3(0.45,0.75,1.0),vec3(0.25,0.5,0.9),y/uHalf);
  gl_FragColor=vec4(col*a,a);
}`;

// ===== 菱形晶体：发光边线 shader（1-2px 锐利发光线 + 能量流动）=====
const CRYSTAL_EDGE_VERTEX = `
uniform float uTime;
attribute float aEdge;
varying vec3 vPos;
varying float vEdge;
void main(){
  vPos=position;
  vEdge=aEdge;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
}`;

const CRYSTAL_EDGE_FRAGMENT = `
uniform float uOpacity,uPulse,uTime;
uniform vec3 uColor;
varying vec3 vPos;
varying float vEdge;
void main(){
  // 能量沿边线流动 + 脉动
  float flow=0.5+0.5*sin(vPos.x*3.0+vPos.y*4.0+uTime*2.2+vEdge);
  vec3 col=uColor*(1.35+flow*0.6);
  col+=vec3(1.0)*pow(flow,6.0)*0.6;
  float a=(0.55+0.3*flow)*uOpacity*uPulse;
  if(a<0.01)discard;
  gl_FragColor=vec4(col*uOpacity,a);
}`;

// ===== 菱形晶体：宝石棱柱几何（对角线比 1:1.4，带倒角斜面）=====
function createRhombicPrism() {
  // 单位菱形棱柱：长对角沿 X、短对角沿 Y、厚度沿 Z；a:b:T = 1 : 0.714 : 0.30
  const a = 1.0, b = 0.714, T = 0.30, bev = 0.13, inScale = 0.80;
  const zF = T / 2, zB = -T / 2;
  const zFi = zF - bev, zBi = zB + bev;
  // 大菱形（外）顶点
  const big = [
    [ a, 0, 0], [0,  b, 0], [-a, 0, 0], [0, -b, 0],
  ];
  // 小菱形（内，倒角后）顶点
  const small = big.map(([x, y]) => [x * inScale, y * inScale, 0]);
  const P = [];
  const idx = (x, y, z) => { P.push(x, y, z); return P.length / 3 - 1; };
  // 顶点布局：0-3 前大(顺时针看 z 正), 4-7 前小, 8-11 后大, 12-15 后小
  const F = big.map(([x, y]) => idx(x, y, zF));
  const Fi = small.map(([x, y]) => idx(x, y, zFi));
  const B = big.map(([x, y]) => idx(x, y, zB));
  const Bi = small.map(([x, y]) => idx(x, y, zBi));
  const tris = [];
  const quad = (p0, p1, p2, p3) => { tris.push(p0, p1, p2, p0, p2, p3); };
  // 主面（前/后小菱形）
  quad(Fi[0], Fi[1], Fi[2], Fi[3]);
  quad(Bi[0], Bi[3], Bi[2], Bi[1]);
  // 前斜面（大边 → 小边，倒角）
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    quad(F[i], F[j], Fi[j], Fi[i]);
  }
  // 后斜面
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    quad(B[i], Bi[i], Bi[j], B[j]);
  }
  // 侧壁（前小边 → 后小边，棱柱厚度）
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    quad(Fi[i], Fi[j], Bi[j], Bi[i]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setIndex(tris);
  geo.computeVertexNormals();
  // 边线索引（发光线：大菱形 4 边 + 小菱形 4 边 + 侧壁 4 边）
  const edgePos = [];
  const edgeIdxAttr = [];
  const addEdge = (p0, p1, eid) => {
    edgePos.push(...P.slice(p0 * 3, p0 * 3 + 3), ...P.slice(p1 * 3, p1 * 3 + 3));
    edgeIdxAttr.push(eid, eid);
  };
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    addEdge(F[i], F[j], i);      // 前大边
    addEdge(B[i], B[j], i);      // 后大边
    addEdge(Fi[i], Fi[j], i + 4); // 前小边
    addEdge(Bi[i], Bi[j], i + 4); // 后小边
    addEdge(F[i], Fi[i], i + 8); // 倒角斜边
    addEdge(B[i], Bi[i], i + 8);
  }
  const edgeGeo = new THREE.BufferGeometry();
  edgeGeo.setAttribute('position', new THREE.Float32BufferAttribute(edgePos, 3));
  edgeGeo.setAttribute('aEdge', new THREE.Float32BufferAttribute(edgeIdxAttr, 1));
  return { geo, edgeGeo };
}

export function createCosmicAetherCube(options = {}) {
  // 只读收集子树中的所有 mesh/line（不修改树，避免遍历中 removeFromParent 导致 children 越界）
  const collectRenderables = (root, { meshesOnly = false } = {}) => {
    const found = [];
    root.traverse((o) => {
      if (!o) return;
      if (meshesOnly ? o.isMesh : (o.isMesh || o.isLine)) found.push(o);
    });
    return found;
  };
  const random = createRandom(options.seed ?? 77123);
  const mobile = Boolean(options.mobile);
  const motionScale = options.reducedMotion ? 0.3 : 1;
  const size = options.size ?? 1.05;
  // 展开选择态整体规模：核心体放大 1.5x，展开半径适中——选择界面应"靠近放大"铺满画面
  const bloomScale = 1.5;
  const home = new THREE.Vector3(...(options.position ?? [0, 1.0, -11]));
  // 漂移幅度：尽量小（魔方是展开入口，必须稳定可见可点击）
  const driftAmp = (options.reducedMotion ? 0.08 : 0.14) * (options.driftScale ?? 1);
  const W1 = 0.33, W2 = 0.26, W3 = 0.21;
  const P1 = 0.7, P2 = 2.3, P3 = 4.1;

  const object3D = new THREE.Group();
  object3D.name = 'cosmicAetherCube';
  setPosition(object3D, options.position, [0, 1.0, -11]);
  const spinner = new THREE.Group();
  const trailAnchor = new THREE.Group();
  object3D.add(spinner, trailAnchor);

  const sharedUniforms = {
    uTime: { value: 0 },
    uBreath: { value: 0.5 },
    uSurge: { value: 0 },
    uOpacity: { value: 0 },
    uMotion: { value: motionScale },
  };

  const camObj = new THREE.Vector3();
  const invMatrix = new THREE.Matrix4();
  function syncCameraObject(camera) {
    invMatrix.copy(spinner.matrixWorld).invert();
    camObj.copy(camera.position).applyMatrix4(invMatrix);
  }

  const nebulaUniforms = {
    ...sharedUniforms,
    uCamObj: { value: camObj },
    uSteps: { value: mobile ? 18 : 26 },
    uHalf: { value: size * 0.95 },
  };
  const nebula = new THREE.Mesh(
    new THREE.BoxGeometry(size * 1.9, size * 1.9, size * 1.9),
    new THREE.ShaderMaterial({
      uniforms: nebulaUniforms,
      vertexShader: NEBULA_VERTEX,
      fragmentShader: NEBULA_FRAGMENT,
      transparent: true,
      depthWrite: false,
    }),
  );
  nebula.renderOrder = 3;

  function shellMaterial(sideSign) {
    return new THREE.ShaderMaterial({
      uniforms: {
        uTime: sharedUniforms.uTime,
        uBreath: sharedUniforms.uBreath,
        uSurge: sharedUniforms.uSurge,
        uOpacity: sharedUniforms.uOpacity,
        uCamObj: { value: camObj },
        uSideSign: { value: sideSign },
        uHalf: { value: size * 1.07 },
      },
      vertexShader: SHELL_VERTEX,
      fragmentShader: SHELL_FRAGMENT,
      transparent: true,
      depthWrite: false,
      side: sideSign > 0 ? THREE.FrontSide : THREE.BackSide,
    });
  }
  const shellGeo = new THREE.BoxGeometry(size * 2.14, size * 2.14, size * 2.14);
  const shellBack = new THREE.Mesh(shellGeo, shellMaterial(-1));
  shellBack.renderOrder = 2;
  const shellFront = new THREE.Mesh(shellGeo, shellMaterial(1));
  shellFront.renderOrder = 4;
  spinner.add(nebula, shellBack, shellFront);

  // ---- helpers for face/color mapping ----
  const faceNames = ['right','left','top','bottom','front','back'];
  const faceNormals = [
    new THREE.Vector3(1,0,0), new THREE.Vector3(-1,0,0),
    new THREE.Vector3(0,1,0), new THREE.Vector3(0,-1,0),
    new THREE.Vector3(0,0,1), new THREE.Vector3(0,0,-1),
  ];
  const faceIndexByNormal = (nx,ny,nz) => {
    if(nx>0.5)return 0; if(nx<-0.5)return 1;
    if(ny>0.5)return 2; if(ny<-0.5)return 3;
    if(nz>0.5)return 4; return 5;
  };
  const faceColorVec = (name) => new THREE.Color(...FACE_COLOR[name]);
  const cornerSigns = [[-1,-1,-1],[1,-1,-1],[1,1,-1],[-1,1,-1],[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]];
  const cornerColors = cornerSigns.map(([sx,sy,sz]) => {
    const c = new THREE.Color(0,0,0);
    c.r=(FACE_COLOR[sx>0?'right':'left'][0]+FACE_COLOR[sy>0?'top':'bottom'][0]+FACE_COLOR[sz>0?'front':'back'][0])/3;
    c.g=(FACE_COLOR[sx>0?'right':'left'][1]+FACE_COLOR[sy>0?'top':'bottom'][1]+FACE_COLOR[sz>0?'front':'back'][1])/3;
    c.b=(FACE_COLOR[sx>0?'right':'left'][2]+FACE_COLOR[sy>0?'top':'bottom'][2]+FACE_COLOR[sz>0?'front':'back'][2])/3;
    return c;
  });
  const edgeHalf = size * 1.07;
  const corners = cornerSigns.map(([sx,sy,sz]) => new THREE.Vector3(sx*edgeHalf, sy*edgeHalf, sz*edgeHalf));
  const edgeDefs = [
    [0,1],[1,2],[2,3],[3,0],
    [4,5],[5,6],[6,7],[7,4],
    [0,4],[1,5],[2,6],[3,7],
  ];
  // 喷流发射源：12 条边的几何数据（local 系）
  const edgeData = edgeDefs.map(([ai,bi]) => {
    const a=corners[ai], b=corners[bi];
    const dir=new THREE.Vector3().subVectors(b,a).normalize();
    const [fa,fb]=edgeAdjacentFaces(ai,bi);
    const nA=faceNormals[faceNames.indexOf(fa)];
    const nB=faceNormals[faceNames.indexOf(fb)];
    const outNormal=new THREE.Vector3().addVectors(nA,nB).normalize();
    return { a:a.clone(), dir, len:a.distanceTo(b), outNormal, colA:faceColorVec(fa), colB:faceColorVec(fb) };
  });
  function edgeAdjacentFaces(ai, bi) {
    const a = corners[ai], b = corners[bi];
    const dx=Math.abs(a.x-b.x), dy=Math.abs(a.y-b.y), dz=Math.abs(a.z-b.z);
    const sx=Math.sign(a.x+b.x)||1, sy=Math.sign(a.y+b.y)||1, sz=Math.sign(a.z+b.z)||1;
    if(dx>dy && dx>dz) return [sy>0?'top':'bottom', sz>0?'front':'back'];
    if(dy>dx && dy>dz) return [sx>0?'right':'left', sz>0?'front':'back'];
    return [sx>0?'right':'left', sy>0?'top':'bottom'];
  }

  // ---- 12 edge filaments (elastic energy strings) ----
  const omegaUniform = { value: new THREE.Vector3() };
  const edgeMaterials = [];
  const edgeGroup = new THREE.Group();
  const edgeSegments = 24;
  edgeDefs.forEach(([ai,bi], idx) => {
    const a=corners[ai], b=corners[bi];
    const dir=new THREE.Vector3().subVectors(b,a).normalize();
    const mid=new THREE.Vector3().addVectors(a,b).multiplyScalar(0.5);
    const len=a.distanceTo(b);
    const [fa,fb]=edgeAdjacentFaces(ai,bi);
    const ca=faceColorVec(fa), cb=faceColorVec(fb);
    const pos=[]; const colA=[]; const colB=[]; const eidx=[];
    for(let i=0;i<=edgeSegments;i++){
      const t=i/edgeSegments;
      pos.push(0, t-0.5, 0);
      colA.push(ca.r,ca.g,ca.b); colB.push(cb.r,cb.g,cb.b); eidx.push(idx, idx);
    }
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos,3));
    geo.setAttribute('aColorA', new THREE.Float32BufferAttribute(colA,3));
    geo.setAttribute('aColorB', new THREE.Float32BufferAttribute(colB,3));
    geo.setAttribute('aEdgeIndex', new THREE.Float32BufferAttribute(eidx,1));
    const mat=new THREE.ShaderMaterial({
      uniforms:{uTime:sharedUniforms.uTime,uOpacity:sharedUniforms.uOpacity,uBreath:sharedUniforms.uBreath,uSurge:sharedUniforms.uSurge,uOmega:omegaUniform},
      vertexShader:EDGE_VERTEX, fragmentShader:EDGE_FRAGMENT,
      transparent:true, depthWrite:false, blending:THREE.AdditiveBlending,
    });
    edgeMaterials.push(mat);
    const line=new THREE.Line(geo,mat);
    line.position.copy(mid);
    line.scale.set(len, len, len);
    const q=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0), dir);
    line.quaternion.copy(q);
    line.renderOrder=5;
    edgeGroup.add(line);
  });
  spinner.add(edgeGroup);

  // ---- 8 vertex nodes (pulsating energy spheres) ----
  const nodeGroup = new THREE.Group();
  const nodeMeshes = [];
  corners.forEach((c, i) => {
    const geo=new THREE.SphereGeometry(size*0.09, 12, 10);
    const col=cornerColors[i];
    const mat=new THREE.MeshBasicMaterial({color:col, transparent:true, opacity:0.85, blending:THREE.AdditiveBlending, depthWrite:false});
    const mesh=new THREE.Mesh(geo,mat);
    mesh.position.copy(c);
    mesh.renderOrder=6;
    nodeGroup.add(mesh);
    nodeMeshes.push(mesh);
  });
  spinner.add(nodeGroup);

  // ---- 24 face-edge jets (tongue/curtain/fog) ----
  const jetGroup = new THREE.Group();
  const jetMaterials = [];
  const jetDarkColors = {
    right:new THREE.Color(0.12,0.05,0.35), left:new THREE.Color(0.12,0.05,0.35),
    top:new THREE.Color(0.05,0.25,0.18), bottom:new THREE.Color(0.05,0.25,0.18),
    front:new THREE.Color(0.35,0.05,0.18), back:new THREE.Color(0.35,0.05,0.18),
  };
  const faceEdges = [
    [1,9,5,10],   // right
    [3,8,7,11],   // left
    [2,10,6,11],  // top
    [0,8,4,9],    // bottom
    [5,6,7,4],    // front
    [1,2,3,0],    // back
  ];
  const jetGeoBase = new THREE.PlaneGeometry(1, size*5.0, 16, 40);
  jetGeoBase.translate(0, size*2.5, 0);
  faceEdges.forEach((edgeIndices, faceIdx) => {
    const fname=faceNames[faceIdx];
    const fcol=faceColorVec(fname);
    const normal=faceNormals[faceIdx].clone();
    edgeIndices.forEach((ei, j) => {
      const [ai,bi]=edgeDefs[ei];
      const a=corners[ai], b=corners[bi];
      const mid=new THREE.Vector3().addVectors(a,b).multiplyScalar(0.5);
      const edgeDir=new THREE.Vector3().subVectors(b,a).normalize();
      const mat=new THREE.ShaderMaterial({
        uniforms:{
          uTime:sharedUniforms.uTime,uOpacity:sharedUniforms.uOpacity,uBreath:sharedUniforms.uBreath,
          uSurge:sharedUniforms.uSurge,uMotion:sharedUniforms.uMotion,uPhase:{value:random()*10},
          uOmega:omegaUniform, uDarkColor:{value:jetDarkColors[fname]},
        },
        vertexShader:JET_VERTEX, fragmentShader:JET_FRAGMENT,
        transparent:true, depthWrite:false, side:THREE.DoubleSide, blending:THREE.AdditiveBlending,
      });
      jetMaterials.push(mat);
      const mesh=new THREE.Mesh(jetGeoBase,mat);
      mesh.position.copy(mid).addScaledVector(normal, size*0.06);
      const q=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0), normal);
      const curX=new THREE.Vector3(1,0,0).applyQuaternion(q);
      const twist=new THREE.Quaternion().setFromUnitVectors(curX, edgeDir);
      mesh.quaternion.premultiply(twist);
      mesh.scale.set(a.distanceTo(b)*0.95, 1, 1);
      mesh.renderOrder=6;
      jetGroup.add(mesh);
    });
  });
  // 喷流已停用（jetGroup 不加入 spinner）；如需恢复，取消下一行注释
  // spinner.add(jetGroup);

  const halo = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.ShaderMaterial({
      uniforms: {
        uOpacity: sharedUniforms.uOpacity,
        uBreath: sharedUniforms.uBreath,
        uSurge: sharedUniforms.uSurge,
      },
      vertexShader: HALO_VERTEX,
      fragmentShader: HALO_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  halo.scale.setScalar(size * 5.0);
  halo.renderOrder = 1;
  object3D.add(halo);

  // ---- Star system ----
  function starColorForFace(faceIdx) {
    if(faceIdx<=1) return [0.82,0.92,1.0]; // blue-white
    if(faceIdx<=3) return [0.65,1.0,0.72]; // green-cyan
    return [1.0,0.82,0.38]; // golden-pink
  }
  function nearestFaceIndex(p) {
    const ax=Math.abs(p.x), ay=Math.abs(p.y), az=Math.abs(p.z);
    if(ax>=ay && ax>=az) return p.x>0?0:1;
    if(ay>=ax && ay>=az) return p.y>0?2:3;
    return p.z>0?4:5;
  }
  const internalStarCount = mobile ? 80 : 140;
  const starPos = new Float32Array(internalStarCount*3);
  const starCol = new Float32Array(internalStarCount*3);
  const starSize = new Float32Array(internalStarCount);
  const starPhase = new Float32Array(internalStarCount);
  const starFace = new Float32Array(internalStarCount);
  const halfN = size * 0.90;
  for(let i=0;i<internalStarCount;i++){
    const p = new THREE.Vector3((random()*2-1)*halfN, (random()*2-1)*halfN, (random()*2-1)*halfN);
    const fi = nearestFaceIndex(p);
    const c = starColorForFace(fi);
    const tint = 0.7+random()*0.3;
    starPos[i*3]=p.x; starPos[i*3+1]=p.y; starPos[i*3+2]=p.z;
    starCol[i*3]=c[0]*tint; starCol[i*3+1]=c[1]*tint; starCol[i*3+2]=c[2]*tint;
    starSize[i]=0.015+random()*0.035;
    starPhase[i]=random()*10;
    starFace[i]=fi;
  }
  // Surface edge stars.
  const edgeStarCount = edgeDefs.length * 4;
  const sEdgePos = new Float32Array(edgeStarCount*3);
  const sEdgeCol = new Float32Array(edgeStarCount*3);
  const sEdgeSize = new Float32Array(edgeStarCount);
  const sEdgePhase = new Float32Array(edgeStarCount);
  const sEdgeFace = new Float32Array(edgeStarCount);
  let sIdx=0;
  edgeDefs.forEach(([ai,bi]) => {
    const a=corners[ai], b=corners[bi];
    const [fa,fb]=edgeAdjacentFaces(ai,bi);
    const fia=faceNames.indexOf(fa), fib=faceNames.indexOf(fb);
    const nA=faceNormals[fia], nB=faceNormals[fib];
    for(let k=0;k<4;k++){
      const t=(k+0.5)/4;
      const p=new THREE.Vector3().lerpVectors(a,b,t);
      p.addScaledVector(nA, size*0.04).addScaledVector(nB, size*0.04);
      const fi=random()<0.5?fia:fib;
      const c=starColorForFace(fi);
      sEdgePos[sIdx*3]=p.x; sEdgePos[sIdx*3+1]=p.y; sEdgePos[sIdx*3+2]=p.z;
      sEdgeCol[sIdx*3]=c[0]; sEdgeCol[sIdx*3+1]=c[1]; sEdgeCol[sIdx*3+2]=c[2];
      sEdgeSize[sIdx]=0.018+random()*0.03;
      sEdgePhase[sIdx]=random()*10;
      sEdgeFace[sIdx]=fi;
      sIdx++;
    }
  });
  // Surface node stars.
  const nodeStarCount = corners.length * 8;
  const sNodePos = new Float32Array(nodeStarCount*3);
  const sNodeCol = new Float32Array(nodeStarCount*3);
  const sNodeSize = new Float32Array(nodeStarCount);
  const sNodePhase = new Float32Array(nodeStarCount);
  const sNodeFace = new Float32Array(nodeStarCount);
  sIdx=0;
  corners.forEach((c, ci) => {
    const [sx,sy,sz]=cornerSigns[ci];
    const faces=[sx>0?0:1, sy>0?2:3, sz>0?4:5];
    for(let k=0;k<8;k++){
      const off=new THREE.Vector3(random()-0.5, random()-0.5, random()-0.5).normalize().multiplyScalar(size*0.08);
      const p=c.clone().add(off);
      const fi=faces[Math.floor(random()*3)];
      const c0=starColorForFace(fi);
      const tint=0.8+random()*0.4;
      sNodePos[sIdx*3]=p.x; sNodePos[sIdx*3+1]=p.y; sNodePos[sIdx*3+2]=p.z;
      sNodeCol[sIdx*3]=c0[0]*tint; sNodeCol[sIdx*3+1]=c0[1]*tint; sNodeCol[sIdx*3+2]=c0[2]*tint;
      sNodeSize[sIdx]=0.02+random()*0.04;
      sNodePhase[sIdx]=random()*10;
      sNodeFace[sIdx]=fi;
      sIdx++;
    }
  });
  function buildStarGeo(pos,col,siz,pha,fac){
    const g=new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos,3));
    g.setAttribute('aColor', new THREE.BufferAttribute(col,3));
    g.setAttribute('aSize', new THREE.BufferAttribute(siz,1));
    g.setAttribute('aPhase', new THREE.BufferAttribute(pha,1));
    g.setAttribute('aFace', new THREE.BufferAttribute(fac,1));
    return g;
  }
  const starUniforms = {
    uTime: sharedUniforms.uTime,
    uOpacity: sharedUniforms.uOpacity,
    uMotion: sharedUniforms.uMotion,
    uPixelRatio: { value: options.pixelRatio ?? 1 },
    uViewportH: { value: options.viewportHeight ?? 900 },
    uNovaIndex: { value: -1 },
    uNovaStrength: { value: 0 },
  };
  const starMaterial = new THREE.ShaderMaterial({
    uniforms: starUniforms,
    vertexShader: STAR_VERTEX,
    fragmentShader: STAR_FRAGMENT,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const internalStars = new THREE.Points(buildStarGeo(starPos,starCol,starSize,starPhase,starFace), starMaterial);
  internalStars.renderOrder=8;
  const edgeStars = new THREE.Points(buildStarGeo(sEdgePos,sEdgeCol,sEdgeSize,sEdgePhase,sEdgeFace), starMaterial);
  edgeStars.renderOrder=8;
  const nodeStars = new THREE.Points(buildStarGeo(sNodePos,sNodeCol,sNodeSize,sNodePhase,sNodeFace), starMaterial);
  nodeStars.renderOrder=8;
  spinner.add(internalStars, edgeStars, nodeStars);

  // ---- Perception organs: 4 corner vortex eyes ----
  const eyeGroup = new THREE.Group();
  const eyeMeshes = [];
  const blinkUniform = { value: 1 };
  const eyeCornerIdx = [0, 3, 5, 6];
  const eyeGeo = new THREE.PlaneGeometry(size*0.32, size*0.32, 1, 1);
  eyeCornerIdx.forEach((ci, i) => {
    const c = corners[ci];
    const normal = c.clone().normalize();
    const mat = new THREE.ShaderMaterial({
      uniforms:{
        uTime: sharedUniforms.uTime, uOpacity: sharedUniforms.uOpacity,
        uMotion: sharedUniforms.uMotion, uSurge: sharedUniforms.uSurge,
        uBlink: blinkUniform,
      },
      vertexShader: EYE_VERTEX, fragmentShader: EYE_FRAGMENT,
      transparent:true, depthWrite:false, side:THREE.DoubleSide, blending:THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(eyeGeo, mat);
    mesh.position.copy(c).addScaledVector(normal, size*0.08);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0,0,1), normal);
    mesh.userData.baseNormal = normal.clone();
    mesh.userData.phaseOffset = random()*10;
    mesh.renderOrder = 9;
    eyeGroup.add(mesh);
    eyeMeshes.push(mesh);
  });
  spinner.add(eyeGroup);

  const mistCount = mobile ? 80 : 130;
  const mistState = {
    pos: new Float32Array(mistCount * 3),
    vel: new Float32Array(mistCount * 3),
    age: new Float32Array(mistCount).fill(1e9),
    life: new Float32Array(mistCount).fill(1),
    baseSize: new Float32Array(mistCount),
    head: 0,
    spawnAcc: 0,
    burstAcc: 0,
  };
  const mistGeo = new THREE.BufferGeometry();
  const mistPositions = new Float32Array(mistCount * 3);
  const mistColors = new Float32Array(mistCount * 3);
  const mistSizes = new Float32Array(mistCount);
  const mistAlphas = new Float32Array(mistCount);
  mistGeo.setAttribute('position', new THREE.BufferAttribute(mistPositions, 3).setUsage(THREE.DynamicDrawUsage));
  mistGeo.setAttribute('aColor', new THREE.BufferAttribute(mistColors, 3));
  mistGeo.setAttribute('aSize', new THREE.BufferAttribute(mistSizes, 1).setUsage(THREE.DynamicDrawUsage));
  mistGeo.setAttribute('aAlpha', new THREE.BufferAttribute(mistAlphas, 1).setUsage(THREE.DynamicDrawUsage));
  const mistUniforms = {
    uOpacity: sharedUniforms.uOpacity,
    uPixelRatio: { value: options.pixelRatio ?? 1 },
    uViewportH: { value: options.viewportHeight ?? 900 },
  };
  const mist = new THREE.Points(
    mistGeo,
    new THREE.ShaderMaterial({
      uniforms: mistUniforms,
      vertexShader: MIST_VERTEX,
      fragmentShader: MIST_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  mist.renderOrder = 7;
  mist.frustumCulled = false;
  trailAnchor.add(mist);

  const streakCount = mobile ? 120 : 200;
  const streakState = {
    headPos: new Float32Array(streakCount * 3),
    vel: new Float32Array(streakCount * 3),
    len: new Float32Array(streakCount),
    age: new Float32Array(streakCount).fill(1e9),
    life: new Float32Array(streakCount).fill(1),
    head: 0,
    spawnAcc: 0,
  };
  const streakGeo = new THREE.BufferGeometry();
  const vCount = streakCount * 4;
  const streakStarts = new Float32Array(vCount * 3);
  const streakEnds = new Float32Array(vCount * 3);
  const streakColors = new Float32Array(vCount * 3);
  const streakSides = new Float32Array(vCount);
  const streakAlongs = new Float32Array(vCount);
  const streakAlphas = new Float32Array(vCount);
  const streakIndices = new Uint16Array(streakCount * 6);
  for (let i = 0; i < streakCount; i++) {
    const o = i * 4;
    streakSides[o] = -1; streakSides[o + 1] = 1; streakSides[o + 2] = -1; streakSides[o + 3] = 1;
    streakAlongs[o] = 0; streakAlongs[o + 1] = 0; streakAlongs[o + 2] = 1; streakAlongs[o + 3] = 1;
    const b = i * 6;
    streakIndices[b] = o; streakIndices[b + 1] = o + 1; streakIndices[b + 2] = o + 2;
    streakIndices[b + 3] = o + 2; streakIndices[b + 4] = o + 1; streakIndices[b + 5] = o + 3;
  }
  streakGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vCount * 3), 3));
  streakGeo.setAttribute('aStart', new THREE.BufferAttribute(streakStarts, 3).setUsage(THREE.DynamicDrawUsage));
  streakGeo.setAttribute('aEnd', new THREE.BufferAttribute(streakEnds, 3).setUsage(THREE.DynamicDrawUsage));
  streakGeo.setAttribute('aColor', new THREE.BufferAttribute(streakColors, 3));
  streakGeo.setAttribute('aSide', new THREE.BufferAttribute(streakSides, 1));
  streakGeo.setAttribute('aAlong', new THREE.BufferAttribute(streakAlongs, 1));
  streakGeo.setAttribute('aAlpha', new THREE.BufferAttribute(streakAlphas, 1).setUsage(THREE.DynamicDrawUsage));
  streakGeo.setIndex(new THREE.BufferAttribute(streakIndices, 1));
  const streakUniforms = {
    uOpacity: sharedUniforms.uOpacity,
    uPixelRatio: { value: options.pixelRatio ?? 1 },
    uViewport: { value: new THREE.Vector2(options.viewportWidth ?? 1600, options.viewportHeight ?? 900) },
  };
  const streaks = new THREE.Mesh(
    streakGeo,
    new THREE.ShaderMaterial({
      uniforms: streakUniforms,
      vertexShader: STREAK_VERTEX,
      fragmentShader: STREAK_FRAGMENT,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  streaks.renderOrder = 6;
  streaks.frustumCulled = false;
  trailAnchor.add(streaks);

  const hitMesh = new THREE.Mesh(
    new THREE.SphereGeometry(Math.max(1.5, size * 1.75), 12, 10),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
  );
  hitMesh.material.colorWrite = false;
  hitMesh.userData.cosmicAetherCube = true;
  object3D.add(hitMesh);

  const tmpVec = new THREE.Vector3();
  const tmpVel = new THREE.Vector3();
  const tmpOmega = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();
  const tmpEuler = new THREE.Euler();
  let time = 0;
  let opacity = 0;
  let opacityTarget = 1;
  let hiddenNotified = false;
  let hiddenCallback = null;
  let surge = 0;
  let surgeAt = 4 + random() * 4;
  let surgePhase = -1;
  const nova = { index: -1, strength: 0, age: 1e9, life: 0 };

  // ================= 能量放射展开选择系统（参考图：中心光核 + 5 分支能量流 + 菱形晶体）====
  const BRANCH_DIRS = [
    new THREE.Vector3(0.35, 0.72, -0.60).normalize(),   // 绿
    new THREE.Vector3(-0.55, 0.62, 0.55).normalize(),   // 蓝青
    new THREE.Vector3(0.68, -0.28, 0.68).normalize(),   // 紫
    new THREE.Vector3(-0.62, -0.62, -0.48).normalize(), // 橙黄
    new THREE.Vector3(0.10, -0.80, 0.58).normalize(),   // 粉红
  ];
  const BRANCH_COLORS = [0x44ccff, 0x55ff88, 0xaa77ff, 0xff5599, 0xffaa44];
  // 规格配色：上-蓝青、左-翠绿、右-深紫、下左-玫红、下右-金黄（主色 70%，次色在边缘/高光）
  const BRANCH_TINTS = [
    [0.27, 0.80, 1.0], [0.33, 1.0, 0.53], [0.67, 0.47, 1.0], [1.0, 0.33, 0.60], [1.0, 0.67, 0.27],
  ];
  const BRANCH_LABELS = ['童年', '离别', '转折', '碎裂与重组', '执念'];
  // 分支晶体自由翻滚角速度（rad/s，各轴周期 9-20s，各面错相避免同步旋转）
  const BRANCH_TUMBLE = [
    [Math.PI * 2 / 16, Math.PI * 2 / 11, Math.PI * 2 / 20],
    [Math.PI * 2 / 13, Math.PI * 2 / 17, Math.PI * 2 / 9],
    [Math.PI * 2 / 18, Math.PI * 2 / 12, Math.PI * 2 / 15],
    [Math.PI * 2 / 11, Math.PI * 2 / 19, Math.PI * 2 / 14],
    [Math.PI * 2 / 15, Math.PI * 2 / 10, Math.PI * 2 / 17],
  ];
  // 每条分支的电弧风格（差异化：火花/分叉/磁流/渐变/液流）
  const BRANCH_STYLES = [
    { kind: 'spark',    color: 0x44ccff, tint: [0.27, 0.80, 1.0], fork: 1, amp: 0.14, flow: 0.02 },
    { kind: 'fork',     color: 0x55ff88, tint: [0.33, 1.0, 0.53], fork: 2, amp: 0.20, flow: 0.02 },
    { kind: 'plasma',   color: 0xaa77ff, tint: [0.67, 0.47, 1.0], fork: 1, amp: 0.24, flow: 0.05 },
    { kind: 'gradient', color: 0xff5599, tint: [1.0, 0.33, 0.60], fork: 0, amp: 0.28, flow: 0.04 },
    { kind: 'liquid',   color: 0xffaa44, tint: [1.0, 0.67, 0.27], fork: 0, amp: 0.30, flow: 0.08 },
  ];
  const bloomGroup = new THREE.Group();
  const bloomFaces = [];
  const bloomFilaments = [];
  const bloomCracks = [];
  let bloomCore = null;
  let bloomCoreGlow = null;
  let bloomGlowLayers = [];
  let bloomRays = null;
  let bloomJets = [];
  let bloomArcParticles = null;
  let bloomArcData = [];
  let bloomArcGeo = null;
  let bloomBranchBolts = [];
  let bloomCoreData = [];
  let bloomActive = false;
  let bloomProgress = 0;
  let bloomState = 'IDLE';   // IDLE | OPENING | STABLE | CLOSING
  let bloomRing = 0;
  let bloomPhase = 0;
  let bloomTick = 0;
  let bloomPick = null;
  let bloomHover = -1;
  let bloomBoost = 0;        // 蓄力亮度 0→1
  let bloomShake = 0;        // 开裂震动
  let bloomOpacity = 0;      // 花瓣自身透明度（独立于主魔方淡出）
  let bloomFlyIndex = -1;    // 选中飞入的面
  let bloomFlyT = 0;
  let bloomFlyCam = null;    // 飞入方向
  let bloomSwallowT = 0;     // 黑洞吸入进度
  let bloomSwallowDone = false;
  let bloomSwallowFallback = null;
  const bloomTunnelLines = []; // 跃迁隧道四条延伸线
  const jsSmooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

  function driftPos(tau, out) {
    out.set(
      home.x + Math.sin(tau * W1 + P1) * driftAmp,
      home.y + Math.sin(tau * W2 + P2) * driftAmp * 0.7,
      home.z + Math.sin(tau * W3 + P3) * driftAmp * 0.6,
    );
    return out;
  }

  function driftVel(tau, out) {
    out.set(
      Math.cos(tau * W1 + P1) * driftAmp * W1,
      Math.cos(tau * W2 + P2) * driftAmp * 0.7 * W2,
      Math.cos(tau * W3 + P3) * driftAmp * 0.6 * W3,
    );
    return out.multiplyScalar(motionScale);
  }

  function spawnMist(center, vel, omega, burst) {
    const i = mistState.head;
    mistState.head = (i + 1) % mistCount;
    const i3 = i * 3;
    const speed = vel.length();
    let dx, dy, dz;
    const velNorm = speed > 0.02 ? vel.clone().normalize() : null;
    if (velNorm && random() < 0.75) {
      dx = -velNorm.x + (random() - 0.5) * 1.0;
      dy = -velNorm.y + (random() - 0.5) * 1.0;
      dz = -velNorm.z + (random() - 0.5) * 1.0;
    } else {
      dx = random() - 0.5; dy = random() - 0.5; dz = random() - 0.5;
    }
    const dl = Math.max(0.001, Math.hypot(dx, dy, dz));
    dx /= dl; dy /= dl; dz /= dl;
    const r = size * (0.72 + random() * 0.55);
    mistState.pos[i3] = center.x + dx * r;
    mistState.pos[i3 + 1] = center.y + dy * r;
    mistState.pos[i3 + 2] = center.z + dz * r;
    const tx = omega.y * dz - omega.z * dy;
    const ty = omega.z * dx - omega.x * dz;
    const tz = omega.x * dy - omega.y * dx;
    const inherit = 0.8 + random() * 0.4;
    mistState.vel[i3] = vel.x * inherit + tx * 0.35 + (random() - 0.5) * 0.14;
    mistState.vel[i3 + 1] = vel.y * inherit + ty * 0.35 + (random() - 0.5) * 0.14;
    mistState.vel[i3 + 2] = vel.z * inherit + tz * 0.35 + (random() - 0.5) * 0.14;
    mistState.age[i] = 0;
    mistState.life[i] = (burst ? 1.0 : 1.7) + random() * 1.6;
    mistState.baseSize[i] = (burst ? 0.34 : 0.44) + random() * 0.8;
    const c = PALETTE[Math.floor(random() * PALETTE.length)];
    const tint = 0.6 + random() * 0.4;
    mistColors[i3] = c[0] * tint;
    mistColors[i3 + 1] = c[1] * tint;
    mistColors[i3 + 2] = c[2] * tint;
    mistGeo.attributes.aColor.needsUpdate = true;
  }

  function spawnEdgeJet() {
    const i = streakState.head;
    streakState.head = (i + 1) % streakCount;
    const i3 = i * 3;
    const ed = edgeData[Math.floor(random() * edgeData.length)];
    const t = random();
    // 边上随机点（local）→ 世界（跟随 spinner 旋转）
    const local = ed.a.clone().addScaledVector(ed.dir, t * ed.len);
    const world = local.applyMatrix4(spinner.matrixWorld);
    // 世界外法线
    const outW = ed.outNormal.clone().applyQuaternion(spinner.quaternion).normalize();
    // 方向：外法线 + 锥形扰动 + 离心切向（旋转甩出）
    let dx = outW.x + (random() - 0.5) * 0.85;
    let dy = outW.y + (random() - 0.5) * 0.85;
    let dz = outW.z + (random() - 0.5) * 0.85;
    const rel = local.clone().cross(tmpOmega);
    dx += rel.x * 0.3; dy += rel.y * 0.3; dz += rel.z * 0.3;
    const dl = Math.max(0.001, Math.hypot(dx, dy, dz));
    const speed = 0.7 + random() * 0.9;
    streakState.headPos[i3] = world.x;
    streakState.headPos[i3 + 1] = world.y;
    streakState.headPos[i3 + 2] = world.z;
    streakState.vel[i3] = (dx / dl) * speed;
    streakState.vel[i3 + 1] = (dy / dl) * speed;
    streakState.vel[i3 + 2] = (dz / dl) * speed;
    streakState.len[i] = 0.6 + random() * 0.6;
    streakState.age[i] = 0;
    streakState.life[i] = 1.6 + random() * 1.4;
    // 颜色：沿边渐变（colA↔colB）
    const col = new THREE.Color().lerpColors(ed.colA, ed.colB, t);
    const tint = 0.85 + random() * 0.3;
    const o = i * 4 * 3;
    for (let v = 0; v < 4; v++) {
      streakColors[o + v * 3] = col.r * tint;
      streakColors[o + v * 3 + 1] = col.g * tint;
      streakColors[o + v * 3 + 2] = col.b * tint;
    }
    streakGeo.attributes.aColor.needsUpdate = true;
  }

  function updateParticles(dt, center, vel, omega) {
    const drag = Math.exp(-1.7 * dt);
    for (let i = 0; i < mistCount; i++) {
      const i3 = i * 3;
      if (mistState.age[i] >= mistState.life[i]) {
        mistAlphas[i] = 0;
        continue;
      }
      mistState.age[i] += dt;
      mistState.vel[i3] *= drag;
      mistState.vel[i3 + 1] *= drag;
      mistState.vel[i3 + 2] *= drag;
      mistState.pos[i3] += mistState.vel[i3] * dt;
      mistState.pos[i3 + 1] += mistState.vel[i3 + 1] * dt;
      mistState.pos[i3 + 2] += mistState.vel[i3 + 2] * dt;
      const lifeT = mistState.age[i] / mistState.life[i];
      const fadeIn = Math.min(1, mistState.age[i] / 0.18);
      const fadeOut = lifeT > 0.55 ? 1 - (lifeT - 0.55) / 0.45 : 1;
      mistPositions[i3] = mistState.pos[i3];
      mistPositions[i3 + 1] = mistState.pos[i3 + 1];
      mistPositions[i3 + 2] = mistState.pos[i3 + 2];
      mistSizes[i] = mistState.baseSize[i] * (1 + mistState.age[i] * 0.55);
      mistAlphas[i] = fadeIn * fadeOut * 0.22;
    }
    mistGeo.attributes.position.needsUpdate = true;
    mistGeo.attributes.aSize.needsUpdate = true;
    mistGeo.attributes.aAlpha.needsUpdate = true;

    for (let i = 0; i < streakCount; i++) {
      const i3 = i * 3;
      const o = i * 4;
      if (streakState.age[i] >= streakState.life[i]) {
        for (let v = 0; v < 4; v++) streakAlphas[o + v] = 0;
        continue;
      }
      streakState.age[i] += dt;
      // 速度衰减：前部快、后部慢 → 拖尾拉伸感
      const sDrag = Math.exp(-0.45 * dt);
      streakState.vel[i3] *= sDrag;
      streakState.vel[i3 + 1] *= sDrag;
      streakState.vel[i3 + 2] *= sDrag;
      streakState.headPos[i3] += streakState.vel[i3] * dt;
      streakState.headPos[i3 + 1] += streakState.vel[i3 + 1] * dt;
      streakState.headPos[i3 + 2] += streakState.vel[i3 + 2] * dt;
      const lifeT = streakState.age[i] / streakState.life[i];
      const fade = Math.sin(Math.PI * Math.min(1, lifeT));
      tmpVel.set(streakState.vel[i3], streakState.vel[i3 + 1], streakState.vel[i3 + 2]);
      const sl = Math.max(0.02, tmpVel.length());
      const tailLen = streakState.len[i] * (1 - lifeT * 0.35);
      const sx = streakState.headPos[i3] - (tmpVel.x / sl) * tailLen;
      const sy = streakState.headPos[i3 + 1] - (tmpVel.y / sl) * tailLen;
      const sz = streakState.headPos[i3 + 2] - (tmpVel.z / sl) * tailLen;
      for (let v = 0; v < 4; v++) {
        streakStarts[(o + v) * 3] = sx;
        streakStarts[(o + v) * 3 + 1] = sy;
        streakStarts[(o + v) * 3 + 2] = sz;
        streakEnds[(o + v) * 3] = streakState.headPos[i3];
        streakEnds[(o + v) * 3 + 1] = streakState.headPos[i3 + 1];
        streakEnds[(o + v) * 3 + 2] = streakState.headPos[i3 + 2];
        streakAlphas[o + v] = fade * 0.5;
      }
    }
    streakGeo.attributes.aStart.needsUpdate = true;
    streakGeo.attributes.aEnd.needsUpdate = true;
    streakGeo.attributes.aAlpha.needsUpdate = true;
  }
  // ================= 花朵展开：六面花瓣选择系统 =================
  // 蓄力阶段：立方体收缩增亮（0-0.10）
  // 开裂阶段：金色裂纹蔓延（0.10-0.24）
  // 分离阶段：六面沿法线弹射 + 能量丝拉伸（0.24-0.44）
  // 翻转阶段：绕中心轴 180°，背面显示选项（0.44-0.61）
  // 定位阶段：重组为垂直环形，能量丝闭环（0.61-0.88）
  // 稳定阶段：自转 + 独立脉动（0.88-1.00 及以后）
  const BLOOM_PROGRESS = {
    CHARGE_END: 0.10, CRACK_END: 0.24, SEPARATE_END: 0.44, FLIP_END: 0.61, POSITION_END: 0.88,
  };
  const FACE_NORMALS = [
    new THREE.Vector3(1,0,0), new THREE.Vector3(-1,0,0),
    new THREE.Vector3(0,1,0), new THREE.Vector3(0,-1,0),
    new THREE.Vector3(0,0,1), new THREE.Vector3(0,0,-1),
  ];
  const FACE_SIDE = [
    new THREE.Vector3(0,1,0), new THREE.Vector3(0,1,0),
    new THREE.Vector3(0,0,1), new THREE.Vector3(0,0,-1),
    new THREE.Vector3(1,0,0), new THREE.Vector3(1,0,0),
  ];

  // ---- 能量流 shader（扭曲流动的发光流体）----
  const BRANCH_FLOW_VERTEX = `
  uniform float uTime,uGrow;
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vView;
  void main(){
    vUv=uv;
    vec4 mv=modelViewMatrix*vec4(position,1.0);
    vNormal=normalize(normalMatrix*normal);
    vView=normalize(-mv.xyz);
    gl_Position=projectionMatrix*mv;
  }`;

  const BRANCH_FLOW_FRAGMENT = `
  uniform float uTime,uGrow,uOpacity,uHover,uSelected;
  uniform vec3 uColor;
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vView;
  ${NOISE_GLSL}
  void main(){
    // 生长遮罩：从中心向外长出
    if (vUv.y > uGrow) discard;
    float growEdge = smoothstep(uGrow-0.06, uGrow, vUv.y);
    // 管径 profile：根部粗 → 中部细 → 末端微粗（插头效果）
    float taper = 1.0 - 0.70 * smoothstep(0.0, 0.62, vUv.y) + 0.38 * smoothstep(0.72, 1.0, vUv.y);
    // 能量色渐变：中心暖金/白 → 面主色（有明确输送方向感）
    vec3 warm = vec3(1.0, 0.86, 0.58);
    vec3 grad = mix(warm, uColor, smoothstep(0.04, 0.82, vUv.y));
    // 双频流动条纹（粒子流脉动感）
    float flow1 = fract(vUv.y * 9.0 - uTime * 2.6);
    float band1 = pow(smoothstep(0.0, 0.5, flow1) * (1.0 - smoothstep(0.5, 1.0, flow1)), 2.0);
    float flow2 = fract(vUv.y * 21.0 + uTime * 3.1);
    float band2 = pow(smoothstep(0.0, 0.5, flow2) * (1.0 - smoothstep(0.5, 1.0, flow2)), 2.0);
    float band = band1 * 0.75 + band2 * 0.45;
    // 管周向核心亮白（霓虹管：核心亮 → 边缘彩色）
    float core = exp(-abs(vUv.x - 0.5) * 7.0);
    // 能量噪点（管表面粒子感）
    float en = fbm(vec3(vUv.x * 4.0, vUv.y * 9.0, uTime * 0.6));
    // 边缘发光（法线视角）
    float rim = pow(1.0 - abs(dot(normalize(vNormal), normalize(vView))), 2.2);
    vec3 col = mix(vec3(1.0, 0.97, 0.9), grad, smoothstep(0.15, 0.9, core)) * (0.5 + 1.1 * core) * (0.55 + 0.55 * band) * taper;
    col += grad * en * 0.35;
    col += vec3(1.0) * rim * 0.5;
    col += grad * growEdge * 1.2;
    col *= 1.0 + uHover * 0.3 + uSelected * 0.5;
    float alpha = (0.34 + 0.5 * core) * (0.45 + 0.55 * band) * mix(0.85, 0.35, vUv.y) * uOpacity;
    if (alpha < 0.008) discard;
    gl_FragColor = vec4(col * uOpacity, alpha);
  }`;

  // ---- 晶体 shader（菱形，内部星云纹理 + 发光）----
  const BRANCH_CRYSTAL_VERTEX = `
  uniform float uTime,uPulse;
  varying vec3 vLocal;
  varying vec3 vNormal;
  varying vec3 vView;
  void main(){
    vLocal=position;
    vec3 p=position*uPulse;
    vec4 mv=modelViewMatrix*vec4(p,1.0);
    vNormal=normalize(normalMatrix*normal);
    vView=normalize(-mv.xyz);
    gl_Position=projectionMatrix*mv;
  }`;

  const BRANCH_CRYSTAL_FRAGMENT = `
  uniform float uTime,uOpacity,uHover,uSelected;
  uniform vec3 uColor;
  varying vec3 vLocal;
  varying vec3 vNormal;
  varying vec3 vView;
  float hash31(vec3 p){p=fract(p*0.1031);p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}
  float vnoise3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);
    return mix(mix(mix(hash31(i),hash31(i+vec3(1,0,0)),f.x),mix(hash31(i+vec3(0,1,0)),hash31(i+vec3(1,1,0)),f.x),f.y),
      mix(mix(hash31(i+vec3(0,0,1)),hash31(i+vec3(1,0,1)),f.x),mix(hash31(i+vec3(0,1,1)),hash31(i+vec3(1,1,1)),f.x),f.y),f.z);}
  void main(){
    // 内部星云（局部坐标噪声，缓慢流动）
    float n = vnoise3(vLocal * 3.2 + vec3(0.0, uTime * 0.18, uTime * 0.07));
    n += 0.5 * vnoise3(vLocal * 7.0 + vec3(uTime * 0.1, 0.0, 0.0));
    vec3 col = uColor * (0.25 + 1.6 * n);
    // 白色内部亮点
    float star = pow(vnoise3(vLocal * 14.0 + vec3(0.0, uTime * 0.3, 0.0)), 8.0);
    col += vec3(1.0) * star * 1.0;
    // 边缘发光（钻石切面）
    float rim = pow(1.0 - abs(dot(normalize(vNormal), normalize(vView))), 2.0);
    col += vec3(1.0) * rim * 0.8;
    col += uColor * rim * 0.9;
    // 悬停/选中增亮
    col *= 1.0 + uHover * 0.5 + uSelected * 0.8;
    float alpha = (0.60 + 0.45 * n) * uOpacity;
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(col * uOpacity, alpha);
  }`;

  // ---- 晶体玻璃 shader（顶点扰动 + 边缘色散 + 内部散射）----
  const CRYSTAL_GLASS_VERTEX = `
  uniform float uTime,uPulse;
  varying vec3 vLocal;
  varying vec3 vNormal;
  varying vec3 vView;
  ${NOISE_GLSL}
  void main(){
    vLocal=position;
    // 表面能量扰动凹凸
    float n=vnoise(normal*3.0+vec3(0.0,uTime*0.5,0.0));
    n+=0.4*vnoise(normal*6.0-vec3(uTime*0.3,0.0,0.0));
    vec3 p=position+normal*n*0.06*uPulse;
    vec4 mv=modelViewMatrix*vec4(p,1.0);
    vNormal=normalize(normalMatrix*normal);
    vView=normalize(-mv.xyz);
    gl_Position=projectionMatrix*mv;
  }`;

  const CRYSTAL_GLASS_FRAGMENT = `
  uniform float uTime,uOpacity,uHover;
  uniform vec3 uColor;
  varying vec3 vLocal;
  varying vec3 vNormal;
  varying vec3 vView;
  ${NOISE_GLSL}
  void main(){
    vec3 N=normalize(vNormal);
    vec3 V=normalize(vView);
    float ndv=abs(dot(N,V));
    // 半透明玻璃基底 + 内部散射（玻璃质感为主，中心不过曝）
    float inner=exp(-length(vLocal)*4.0);
    vec3 col=uColor*0.09;
    col+=uColor*inner*0.18;
    // 面光源能量核（小范围微亮，避免 2D 发光片感）
    float core=exp(-length(vLocal.xy)*6.5);
    col+=uColor*core*0.14;
    col+=vec3(1.0)*pow(core,2.0)*0.03;
    // 内部折射纹（能量流动）
    float rn=fbm(vLocal*3.0+vec3(0.0,uTime*0.4,0.0));
    col+=uColor*(0.18+0.28*rn)*inner;
    // 边缘色散（RGB 分离，像玻璃折射边）+ 菲涅尔边缘光
    float rim=pow(1.0-ndv,2.5);
    col.r+=rim*0.55;
    col.g+=rim*0.34;
    col.b+=rim*0.46;
    col+=uColor*rim*0.5;
    // 表面高光（玻璃菲涅尔：正面透亮、仅边缘强反射）
    float spec=pow(ndv,16.0);
    col+=vec3(1.0)*spec*0.22;
    // 扰动亮斑（能量光点）
    float spark=pow(vnoise(vLocal*8.0+vec3(uTime*0.6,0.0,0.0)),6.0);
    col+=vec3(1.0)*spark*0.35;
    // 悬停增亮
    col*=1.0+uHover*0.45;
    float alpha=(0.42+0.45*inner+rim*0.38)*uOpacity;
    if(alpha<0.01) discard;
    gl_FragColor=vec4(col*uOpacity,alpha);
  }`;

  function createBloomLabel(opt) {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 180;
    const ctx = c.getContext('2d');
    ctx.clearRect(0,0,512,180);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    // 半透明深色底框（提高文字对比度）
    ctx.fillStyle = 'rgba(6,10,26,0.55)';
    const rr = 24;
    ctx.beginPath();
    ctx.moveTo(rr, 12);
    ctx.lineTo(512-rr, 12);
    ctx.quadraticCurveTo(500, 12, 500, 34);
    ctx.lineTo(500, 180-34);
    ctx.quadraticCurveTo(500, 180-12, 512-rr, 180-12);
    ctx.lineTo(rr, 180-12);
    ctx.quadraticCurveTo(12, 180-12, 12, 180-34);
    ctx.lineTo(12, 34);
    ctx.quadraticCurveTo(12, 12, rr, 12);
    ctx.fill();
    // 章节主标题（72px 粗白字 + 深色描边 + 辉光）
    ctx.font = 'bold 72px "Noto Serif SC", serif';
    ctx.lineWidth = 10;
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.strokeText(opt, 256, 68);
    ctx.shadowColor = 'rgba(255,255,255,0.95)'; ctx.shadowBlur = 20;
    ctx.fillStyle = 'rgba(255,255,255,1)';
    ctx.fillText(opt, 256, 68);
    // 副标题
    ctx.shadowBlur = 8;
    ctx.font = 'bold 32px "Noto Serif SC", serif';
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(0,0,0,0.8)';
    ctx.strokeText('· 宇宙回忆录 ·', 256, 140);
    ctx.fillStyle = 'rgba(190,215,255,0.95)';
    ctx.fillText('· 宇宙回忆录 ·', 256, 140);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  // ---- 方块内部星云 shader（5 种宇宙景观）----
  const BRANCH_NEBULA_VERTEX = `
  uniform float uTime;
  varying vec3 vLocal;
  varying vec3 vNormal;
  varying vec3 vView;
  void main(){
    vLocal=position;
    vec4 mv=modelViewMatrix*vec4(position,1.0);
    vNormal=normalize(normalMatrix*normal);
    vView=normalize(-mv.xyz);
    gl_Position=projectionMatrix*mv;
  }`;

  const BRANCH_NEBULA_FRAGMENT = `
  uniform float uTime,uOpacity,uType;
  varying vec3 vLocal;
  varying vec3 vNormal;
  varying vec3 vView;
  float hash31(vec3 p){p=fract(p*0.1031);p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}
  float vnoise3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);
    return mix(mix(mix(hash31(i),hash31(i+vec3(1,0,0)),f.x),mix(hash31(i+vec3(0,1,0)),hash31(i+vec3(1,1,0)),f.x),f.y),
      mix(mix(hash31(i+vec3(0,0,1)),hash31(i+vec3(1,0,1)),f.x),mix(hash31(i+vec3(0,1,1)),hash31(i+vec3(1,1,1)),f.x),f.y),f.z);}
  float fbm3(vec3 p){float v=0.0;float a=0.55;for(int i=0;i<4;i++){v+=vnoise3(p)*a;p=p*2.1+4.7;a*=0.5;}return v;}
  void main(){
    vec3 p=vLocal*1.6;
    float n=fbm3(p+vec3(0.0,uTime*0.12,0.0));
    // 亮结（恒星形成区）+ 暗带（尘埃 lane）——全局定义，各分支可用
    float knots=pow(vnoise3(p*4.5+vec3(0.0,uTime*0.15,0.0)),9.0);
    float lane=fbm3(p*1.7-vec3(uTime*0.05,0.0,0.0));
    vec3 col=vec3(0.1,0.2,0.45);
    if(uType<0.5){
      // 0 超新星爆发：暗核 + 粉蓝星尘 + 橙缘 + 细小白芯
      float d=length(vLocal);
      float burst=exp(-d*d*6.0);
      vec3 dusty=fbm3(p*1.4+vec3(uTime*0.15,0.0,0.0))*vec3(1.0,0.55,0.75);
      col=mix(vec3(0.2,0.3,0.5),vec3(1.0,0.5,0.85),dusty)*(0.5+0.5*n);
      col+=vec3(1.0,0.95,0.8)*burst*0.3;
      col+=vec3(1.0,0.5,0.15)*smoothstep(0.25,0.5,d)*0.5;
    } else if(uType<1.5){
      // 1 蓝色漩涡星系核心
      float ang=atan(vLocal.y,vLocal.x);
      float spiral=0.5+0.5*sin(ang*3.0+length(vLocal.xy)*8.0-uTime*0.6);
      col=vec3(0.2,0.5,1.0)*spiral+vec3(0.7,0.9,1.0)*exp(-length(vLocal.xy)*4.0)*0.6;
      col+=vec3(1.0)*exp(-length(vLocal.xy)*6.0)*0.25;
    } else if(uType<2.5){
      // 2 三色星云碰撞（蓝中 + 绿缘 + 粉点）
      float g=fbm3(p*1.2+vec3(0.0,0.0,uTime*0.1));
      float pk=pow(vnoise3(p*4.0+vec3(0.0,uTime*0.2,0.0)),4.0);
      col=mix(vec3(0.1,0.2,0.55),vec3(0.2,0.8,0.5),smoothstep(0.4,0.8,g));
      col+=vec3(1.0,0.5,0.85)*pk*1.2;
    } else if(uType<3.5){
      // 3 恒星诞生区：暗核（星云主体）+ 粉白蓝纹理 + 亮结
      float d=length(vLocal);
      col=vec3(0.3,0.45,0.8)*(0.4+0.6*n);
      col+=vec3(0.9,0.6,0.75)*knots*1.2;
      col+=vec3(1.0,0.95,0.9)*exp(-d*d*5.0)*0.22;
    } else {
      // 4 螺旋星系：极坐标螺旋臂（中心暗核）
      vec2 q=vLocal.xy*1.4;
      float r=length(q);
      float ang=atan(q.y,q.x)+r*7.0-uTime*0.5;
      float arm=0.5+0.5*cos(ang*2.0);
      float core=exp(-r*3.0);
      col=mix(vec3(0.05,0.3,0.35),vec3(0.3,0.9,0.7),arm*smoothstep(0.0,0.8,r));
      col+=vec3(1.0,0.95,0.9)*core*0.3;
      col+=vec3(0.4,0.8,1.0)*arm*core*0.5;
    }
    // 暗带尘埃 lane + 公共亮结点缀 + 星云整体增益
    col+=vec3(1.0,0.95,0.9)*knots*0.8;
    col*=1.0-smoothstep(0.58,0.66,lane)*0.38;
    col*=1.25; // 星云整体增益（透过玻璃清晰可见）
    // 边缘辉光
    float rim=pow(1.0-abs(dot(normalize(vNormal),normalize(vView))),2.0);
    col+=vec3(0.6,0.8,1.0)*rim*0.3;
    float alpha=(0.62+0.1*n)*uOpacity;
    if(alpha<0.01) discard;
    gl_FragColor=vec4(col*uOpacity,alpha);
  }`;

  // 平滑电磁弧路径（多频正弦叠加，连续流动变形——非锯齿折线）
  const ARC_SEGS = 12;
  function generateBolt(from, to, segments, amp, out, phase, seed) {
    const dir = new THREE.Vector3().subVectors(to, from);
    const len = dir.length();
    if (len < 0.001) { out.fill(0); return; }
    const d = dir.clone().normalize();
    const ref = Math.abs(d.y) < 0.9 ? new THREE.Vector3(0,1,0) : new THREE.Vector3(1,0,0);
    const p1 = new THREE.Vector3().crossVectors(d, ref).normalize();
    const p2 = new THREE.Vector3().crossVectors(d, p1).normalize();
    const ampA = amp * len * 0.35;
    const ampB = amp * len * 0.22;
    for (let s = 0; s <= segments; s++) {
      const t = s / segments;
      const baseX = from.x + dir.x * t;
      const baseY = from.y + dir.y * t;
      const baseZ = from.z + dir.z * t;
      const env = Math.sin(Math.PI * t);  // 两端收敛包络
      const o1 = Math.sin(t * 21.0 + phase * 1.35 + seed) * ampA * env;
      const o2 = Math.sin(t * 36.0 - phase * 0.9 + seed * 1.7) * ampB * env;
      out[s*3] = baseX + p1.x * o1 + p2.x * o2;
      out[s*3+1] = baseY + p1.y * o1 + p2.y * o2;
      out[s*3+2] = baseZ + p1.z * o1 + p2.z * o2;
    }
  }

  // 预分配管状几何（固定拓扑，每帧只更新顶点）
  function createTubeGeo(tubularSeg, radialSeg) {
    const vCount = (tubularSeg + 1) * (radialSeg + 1);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vCount * 3), 3).setUsage(THREE.DynamicDrawUsage));
    const uvs = new Float32Array(vCount * 2);
    for (let j = 0; j <= tubularSeg; j++) {
      for (let i = 0; i <= radialSeg; i++) {
        const o = (j * (radialSeg + 1) + i) * 2;
        uvs[o] = i / radialSeg;
        uvs[o + 1] = j / tubularSeg;
      }
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    const indices = [];
    for (let j = 0; j < tubularSeg; j++) {
      for (let i = 0; i <= radialSeg; i++) {
        const a = j * (radialSeg + 1) + i;
        const b = a + radialSeg + 1;
        const a2 = (i === radialSeg) ? j * (radialSeg + 1) : a + 1;
        const b2 = (i === radialSeg) ? (j + 1) * (radialSeg + 1) : b + 1;
        indices.push(a, b, a2, a2, b, b2);
      }
    }
    geo.setIndex(indices);
    return geo;
  }

  // 填充管顶点（Frenet 环沿曲线）
  const _tubeTmp = {
    pts: [],
    n1: new THREE.Vector3(),
    n2: new THREE.Vector3(),
    tan: new THREE.Vector3(),
    up: new THREE.Vector3(0, 1, 0),
    up2: new THREE.Vector3(1, 0, 0),
    off: new THREE.Vector3(),
  };
  // 晶体 billboard 朝向临时量
  const _bloomCamDir = new THREE.Vector3();
  const _bloomBoxPos = new THREE.Vector3();
  const _bloomZAxis = new THREE.Vector3(0, 0, 1);
  // 3D 体自旋临时量（STABLE 后从朝向相机过渡到自由翻滚）
  const _bloomCamQ = new THREE.Quaternion();
  const _bloomSpinQ = new THREE.Quaternion();
  const _bloomEuler = new THREE.Euler();
  function updateTube(geo, curve, tubularSeg, radialSeg, radius) {
    const pos = geo.attributes.position.array;
    const pts = _tubeTmp.pts;
    pts.length = 0;
    for (let j = 0; j <= tubularSeg; j++) {
      const v = new THREE.Vector3();
      curve.getPoint(j / tubularSeg, v);
      pts.push(v);
    }
    for (let j = 0; j <= tubularSeg; j++) {
      const p = pts[j];
      const pNext = pts[Math.min(j + 1, tubularSeg)];
      const t = _tubeTmp.tan.subVectors(pNext, p);
      if (t.lengthSq() < 1e-8) t.set(0, 0, 1);
      t.normalize();
      const up = Math.abs(t.y) > 0.92 ? _tubeTmp.up2 : _tubeTmp.up;
      const n1 = _tubeTmp.n1.crossVectors(up, t);
      if (n1.lengthSq() < 1e-8) n1.set(1, 0, 0);
      n1.normalize();
      const n2 = _tubeTmp.n2.crossVectors(t, n1).normalize();
      for (let i = 0; i <= radialSeg; i++) {
        const a = (i / radialSeg) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        const off = _tubeTmp.off.set(n1.x * ca + n2.x * sa, n1.y * ca + n2.y * sa, n1.z * ca + n2.z * sa).multiplyScalar(radius);
        const o = (j * (radialSeg + 1) + i) * 3;
        pos[o] = p.x + off.x; pos[o + 1] = p.y + off.y; pos[o + 2] = p.z + off.z;
      }
    }
    geo.attributes.position.needsUpdate = true;
    geo.computeVertexNormals();
  }

  function createBloomFaces() {
    const labels = BRANCH_LABELS.map(createBloomLabel);
    // 展开半径：相机 5.0 时视野半径 2.33，取 1.83（83%）保证晶体铺满画面且全入画
    const tipDist = size * 8.3;
    bloomBranchBolts = [];
    BRANCH_DIRS.forEach((dir, i) => {
      const g = new THREE.Group();
      const tip = dir.clone().multiplyScalar(tipDist);
      const style = BRANCH_STYLES[i];
      // 电弧路径数据（仅供弧管/粒子流取用；锯齿折线闪电已由光晕 + 粒子流替代）
      const bolts = [];
      const boltCount = 1;
      for (let k = 0; k < boltCount; k++) {
        const pos = new Float32Array((ARC_SEGS + 1) * 3);
        bolts.push({
          positions: pos, seed: random() * 100,
          isCore: true, isFork: false,
          amp: style.amp * 1.6,
          freq: 11,
        });
      }
      // 电弧起点光晕（根部柔和光球，替代折线根部）
      const arcGlowMat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: sharedUniforms.uTime, uOpacity: { value: 0 },
          uColor: { value: new THREE.Color(style.color) },
        },
        vertexShader: HALO_VERTEX,
        fragmentShader: ARC_GLOW_FRAGMENT,
        transparent: true, depthWrite: false,
        blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      });
      const arcGlow = new THREE.Mesh(new THREE.PlaneGeometry(size * 0.5 * bloomScale, size * 0.5 * bloomScale), arcGlowMat);
      arcGlow.renderOrder = 2;
      arcGlow.visible = false;
      g.add(arcGlow);
      // 等离子主弧管（动态 TubeGeometry，根部粗末端细）
      const plasmaMat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 }, uGrow: { value: 0 }, uOpacity: { value: 0 },
          uHover: { value: 0 }, uSelected: { value: 0 },
          uColor: { value: new THREE.Color(style.color) },
        },
        vertexShader: BRANCH_FLOW_VERTEX,
        fragmentShader: BRANCH_FLOW_FRAGMENT,
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      });
      const plasmaTube = new THREE.Mesh(createTubeGeo(14, 5), plasmaMat);
      plasmaTube.renderOrder = 2;
      g.add(plasmaTube);
      // 分叉细管 ×2
      const forkTubes = [];
      for (let k = 0; k < 2; k++) {
        const fm = new THREE.ShaderMaterial({
          uniforms: {
            uTime: { value: 0 }, uGrow: { value: 0 }, uOpacity: { value: 0 },
            uHover: { value: 0 }, uSelected: { value: 0 },
            uColor: { value: new THREE.Color(style.color).multiplyScalar(0.85) },
          },
          vertexShader: BRANCH_FLOW_VERTEX,
          fragmentShader: BRANCH_FLOW_FRAGMENT,
          transparent: true, depthWrite: false, side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
        });
        const ft = new THREE.Mesh(createTubeGeo(7, 4), fm);
        ft.renderOrder = 2;
        g.add(ft);
        forkTubes.push(ft);
      }
      // 火花粒子流（沿电弧路径双向流动 + 到达端爆发）
      const sparkCount = 44;
      const sparkPos = new Float32Array(sparkCount * 3);
      const sparkCol = new Float32Array(sparkCount * 3);
      const sparkSize = new Float32Array(sparkCount);
      const sparkPhase = new Float32Array(sparkCount);
      const sparkData = [];
      for (let s = 0; s < sparkCount; s++) {
        sparkData.push({
          t: random(), off: (random() - 0.5) * 0.5, phase: random() * 10,
          speed: 0.35 + random() * 0.55, size: 0.03 + random() * 0.05,
          dir: s % 3 === 0 ? -1 : 1, burst: 0, white: random() < 0.18,
        });
        sparkCol[s*3] = style.tint[0]; sparkCol[s*3+1] = style.tint[1]; sparkCol[s*3+2] = style.tint[2];
        sparkSize[s] = sparkData[s].size;
        sparkPhase[s] = sparkData[s].phase;
      }
      const sparkGeo = new THREE.BufferGeometry();
      sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3).setUsage(THREE.DynamicDrawUsage));
      sparkGeo.setAttribute('aColor', new THREE.BufferAttribute(sparkCol, 3).setUsage(THREE.DynamicDrawUsage));
      sparkGeo.setAttribute('aSize', new THREE.BufferAttribute(sparkSize, 1).setUsage(THREE.DynamicDrawUsage));
      sparkGeo.setAttribute('aPhase', new THREE.BufferAttribute(sparkPhase, 1));
      const sparkMat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: sharedUniforms.uTime, uOpacity: { value: 0 }, uMotion: { value: 1 },
          uPixelRatio: { value: options.pixelRatio ?? 1 },
          uViewportH: { value: options.viewportHeight ?? 900 },
        },
        vertexShader: STAR_VERTEX, fragmentShader: STAR_FRAGMENT,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      });
      const sparks = new THREE.Points(sparkGeo, sparkMat);
      sparks.renderOrder = 3;
      sparks.frustumCulled = false;
      g.add(sparks);
      // 菱形晶体（宝石棱柱：1:1.4 对角线 + 倒角斜面 + 玻璃散射）
      const boxSize = size * 1.4 * bloomScale;
      const rhombic = createRhombicPrism();
      const crystalGeo = rhombic.geo;
      const boxMat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 }, uOpacity: { value: 0 }, uHover: { value: 0 }, uPulse: { value: 1 },
          uColor: { value: new THREE.Color(style.color) },
        },
        vertexShader: CRYSTAL_GLASS_VERTEX,
        fragmentShader: CRYSTAL_GLASS_FRAGMENT,
        transparent: true, depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const box = new THREE.Mesh(crystalGeo, boxMat);
      box.scale.setScalar(boxSize);
      box.renderOrder = 4;
      g.add(box);
      // 发光边线（1-2px 锐利、高饱和、能量流动）
      const edgeMat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 }, uOpacity: { value: 0 }, uPulse: { value: 1 },
          uColor: { value: new THREE.Color(style.color).multiplyScalar(1.5) },
        },
        vertexShader: CRYSTAL_EDGE_VERTEX, fragmentShader: CRYSTAL_EDGE_FRAGMENT,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      });
      const boxEdges = new THREE.LineSegments(rhombic.edgeGeo, edgeMat);
      boxEdges.scale.setScalar(boxSize);
      boxEdges.renderOrder = 5;
      box.add(boxEdges);
      // 表面光尘（附着晶体表面的微星点，随面一起运动）
      const dustCount = 26;
      const dustPos = new Float32Array(dustCount * 3);
      const dustCol = new Float32Array(dustCount * 3);
      const dustSize = new Float32Array(dustCount);
      const dustPhase = new Float32Array(dustCount);
      const bi = [0.80 * 1.0, 0.80 * 0.714]; // 小菱形半轴
      for (let s = 0; s < dustCount; s++) {
        // 菱形面内均匀采样（|u|+|v|<=1 缩放）
        let u = random() * 2 - 1, v = random() * 2 - 1;
        const sc = 1 / (Math.abs(u) + Math.abs(v));
        u *= sc * 0.92; v *= sc * 0.92;
        const side = s % 2 === 0 ? 1 : -1;
        dustPos[s*3] = u * bi[0];
        dustPos[s*3+1] = v * bi[1];
        dustPos[s*3+2] = side * 0.035;
        const tint = style.tint;
        const white = random() < 0.25;
        dustCol[s*3] = white ? 1.0 : tint[0];
        dustCol[s*3+1] = white ? 1.0 : tint[1];
        dustCol[s*3+2] = white ? 1.0 : tint[2];
        dustSize[s] = 0.014 + random() * 0.022;
        dustPhase[s] = random() * 10;
      }
      const dustGeo = new THREE.BufferGeometry();
      dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
      dustGeo.setAttribute('aColor', new THREE.Float32BufferAttribute(dustCol, 3));
      dustGeo.setAttribute('aSize', new THREE.Float32BufferAttribute(dustSize, 1));
      dustGeo.setAttribute('aPhase', new THREE.Float32BufferAttribute(dustPhase, 1));
      const dustMat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: sharedUniforms.uTime, uOpacity: { value: 0 }, uMotion: { value: 1 },
          uPixelRatio: { value: options.pixelRatio ?? 1 },
          uViewportH: { value: options.viewportHeight ?? 900 },
        },
        vertexShader: STAR_VERTEX, fragmentShader: STAR_FRAGMENT,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      });
      const surfaceDust = new THREE.Points(dustGeo, dustMat);
      surfaceDust.scale.setScalar(boxSize);
      surfaceDust.renderOrder = 6;
      box.add(surfaceDust);
      // 连接光爆点（电弧与晶体面连接处的能量汇聚点：小星芒 + 光球，位于晶体朝向核心一侧）
      const connMat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 }, uOpacity: { value: 0 }, uHover: { value: 0 },
          uColor: { value: new THREE.Color(style.color) },
        },
        vertexShader: HALO_VERTEX,
        fragmentShader: `
          uniform float uTime,uOpacity,uHover;
          uniform vec3 uColor;
          varying vec2 vUv;
          void main(){
            vec2 c=vUv-0.5;
            float r=length(c)*2.0;
            float glow=exp(-r*r*6.0);
            float a=atan(c.y,c.x);
            float spike=pow(abs(cos(a*6.0)),60.0)*(1.0-r)*0.6;
            vec3 col=uColor*glow+vec3(1.0,0.97,0.92)*(glow*0.5+spike*0.7);
            float alpha=(glow*0.8+spike)*(0.5+0.5*sin(uTime*7.0))*(0.6+0.4*uHover)*uOpacity*0.8;
            if(alpha<0.01)discard;
            gl_FragColor=vec4(col*uOpacity,alpha);
          }`,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      });
      const connGlow = new THREE.Mesh(new THREE.PlaneGeometry(size * 0.75 * bloomScale, size * 0.75 * bloomScale), connMat);
      connGlow.renderOrder = 7;
      connGlow.lookAt(0, 0, 1);
      g.add(connGlow);
      // 环粒子流（绕晶体旋转的能量粒子环）
      const ringCount = 16;
      const ringPos = new Float32Array(ringCount * 3);
      const ringCol = new Float32Array(ringCount * 3);
      const ringSize = new Float32Array(ringCount);
      const ringPhase = new Float32Array(ringCount);
      const ringData = [];
      for (let s = 0; s < ringCount; s++) {
        ringData.push({ theta: random() * Math.PI * 2, speed: 0.5 + random() * 0.9, phase: random() * 10, white: random() < 0.4 });
        const t = style.tint;
        ringCol[s*3] = ringData[s].white ? 1.0 : t[0];
        ringCol[s*3+1] = ringData[s].white ? 1.0 : t[1];
        ringCol[s*3+2] = ringData[s].white ? 1.0 : t[2];
        ringSize[s] = 0.03 + random() * 0.04;
        ringPhase[s] = ringData[s].phase;
      }
      const ringGeo = new THREE.BufferGeometry();
      ringGeo.setAttribute('position', new THREE.BufferAttribute(ringPos, 3).setUsage(THREE.DynamicDrawUsage));
      ringGeo.setAttribute('aColor', new THREE.Float32BufferAttribute(ringCol, 3));
      ringGeo.setAttribute('aSize', new THREE.Float32BufferAttribute(ringSize, 1));
      ringGeo.setAttribute('aPhase', new THREE.Float32BufferAttribute(ringPhase, 1));
      const ringMat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: sharedUniforms.uTime, uOpacity: { value: 0 }, uMotion: { value: 1 },
          uPixelRatio: { value: options.pixelRatio ?? 1 },
          uViewportH: { value: options.viewportHeight ?? 900 },
        },
        vertexShader: STAR_VERTEX, fragmentShader: STAR_FRAGMENT,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      });
      const ring = new THREE.Points(ringGeo, ringMat);
      ring.renderOrder = 6;
      ring.frustumCulled = false;
      g.add(ring);
      // 内部星云（椭球贴合菱形内部，丝状 + 亮结 + 暗带，透过玻璃可见）
      const nebulaMat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 }, uOpacity: { value: 0 }, uType: { value: i },
        },
        vertexShader: BRANCH_NEBULA_VERTEX,
        fragmentShader: BRANCH_NEBULA_FRAGMENT,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      });
      const nebulaGeo = new THREE.SphereGeometry(1, 20, 16);
      nebulaGeo.scale(0.88, 0.63, 0.13);
      const nebula = new THREE.Mesh(nebulaGeo, nebulaMat);
      nebula.scale.setScalar(boxSize);
      nebula.renderOrder = 3;
      g.add(nebula);
      // 选项文字（章节名称，晶体前方）
      const labelMat = new THREE.MeshBasicMaterial({
        color: 0xdddddd, map: labels[i], transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide,
      });
      const label = new THREE.Mesh(new THREE.PlaneGeometry(boxSize * 2.3, boxSize * 0.75), labelMat);
      label.position.set(0, boxSize * 1.7, 0);
      label.visible = false;
      g.add(label);
      // 命中体（晶体）
      const hit = new THREE.Mesh(
        new THREE.SphereGeometry(boxSize * 1.4, 12, 10),
        new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
      );
      hit.material.colorWrite = false;
      hit.userData.bloomFace = true;
      hit.userData.faceIndex = i;
      hit.userData.chapterIndex = i;
      g.add(hit);
      box.position.set(0, 0, 0);
      label.position.set(0, boxSize * 1.7, 0);
      g.position.set(0, 0, 0);
      bloomGroup.add(g);
      bloomFaces.push({
        group: g, bolts, plasmaTube, forkTubes, sparks, sparkData, sparkGeo, sparkMat, box, boxEdges, surfaceDust, nebula, label, hit, connGlow, ring, ringGeo, ringData, arcGlow,
        opt: { color: style.color, tint: style.tint, label: BRANCH_LABELS[i] },
        style, dir: dir.clone(), tip: tip.clone(), tipDist, boxSize,
        phase: random() * 10,
      });
      bloomBranchBolts.push(bolts);
    });
    // 吸积盘：水平椭圆盘粒子（XZ 平面，内炽白→外橙红 + 4 条对数螺旋旋臂）+ 少量盘外弥散
    const coreCount = 140;
    const coreGeo = new THREE.BufferGeometry();
    const corePos = new Float32Array(coreCount * 3);
    const coreCol = new Float32Array(coreCount * 3);
    const coreSize = new Float32Array(coreCount);
    const corePhase = new Float32Array(coreCount);
    const coreData = [];
    const discOuter = size * 1.55 * bloomScale;
    const discInner = size * 0.45 * bloomScale;
    const discColor = (t) => {
      // 内炽白 → 金黄 → 橙红
      if (t < 0.45) {
        const k = t / 0.45;
        return [1.0 - 0.1 * k, 0.98 - 0.14 * k, 0.92 - 0.58 * k];
      }
      const k = (t - 0.45) / 0.55;
      return [1.0, 0.84 - 0.49 * k, 0.34 - 0.24 * k];
    };
    for (let i = 0; i < coreCount; i++) {
      const inDisc = i < 120; // 盘内 120 + 盘外晕 20
      const r = inDisc
        ? discInner + Math.pow(random(), 0.75) * (discOuter - discInner)
        : discOuter * (1.0 + random() * 0.6);
      const arm = Math.floor(random() * 4);
      const armOff = arm * Math.PI / 2;
      // 对数螺旋旋臂：theta = base + 0.55*ln(r/discInner)
      const theta = armOff + 0.55 * Math.log(Math.max(r, discInner) / discInner) + random() * 0.22;
      const flap = inDisc ? (random() - 0.5) * 0.14 : (random() - 0.5) * 0.8; // 盘面薄 / 盘外弥散
      const tint = BRANCH_TINTS[i % 5];
      const white = inDisc && random() < 0.08;
      const discT = Math.min(1, Math.max(0, (r - discInner) / (discOuter - discInner)));
      const dc = inDisc ? discColor(discT) : [0.4, 0.6, 1.0];
      corePos[i*3] = r * Math.cos(theta);
      corePos[i*3+1] = r * flap;
      corePos[i*3+2] = r * Math.sin(theta);
      coreCol[i*3] = white ? 1.0 : (inDisc ? dc[0] : dc[0] * 0.7 + tint[0] * 0.3);
      coreCol[i*3+1] = white ? 1.0 : (inDisc ? dc[1] : dc[1] * 0.7 + tint[1] * 0.3);
      coreCol[i*3+2] = white ? 1.0 : (inDisc ? dc[2] : dc[2] * 0.7 + tint[2] * 0.3);
      coreSize[i] = 0.018 + random() * 0.03;
      corePhase[i] = random() * 10;
      coreData.push({ r, theta, phase: corePhase[i], amp: size * 0.10 * (0.4 + random() * 0.6), flap, speed: 0.25 + random() * 0.5 });
    }
    coreGeo.setAttribute('position', new THREE.BufferAttribute(corePos, 3).setUsage(THREE.DynamicDrawUsage));
    coreGeo.setAttribute('aColor', new THREE.BufferAttribute(coreCol, 3));
    coreGeo.setAttribute('aSize', new THREE.BufferAttribute(coreSize, 1));
    coreGeo.setAttribute('aPhase', new THREE.BufferAttribute(corePhase, 1));
    const coreUniforms = {
      uTime: sharedUniforms.uTime, uOpacity: { value: 0 }, uMotion: { value: 1 },
      uPixelRatio: { value: options.pixelRatio ?? 1 },
      uViewportH: { value: options.viewportHeight ?? 900 },
    };
    const coreNebula = new THREE.Points(coreGeo, new THREE.ShaderMaterial({
      uniforms: coreUniforms, vertexShader: STAR_VERTEX, fragmentShader: STAR_FRAGMENT,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    coreNebula.renderOrder = 4;
    coreNebula.frustumCulled = false;
    bloomGroup.add(coreNebula);
    // 中心能量烟雾光晕（3 层同心球壳：金黄 / 橙红 / 淡紫 + 光子环，替代单层白光晕）
    const glowLayers = [];
    const glowLayerDefs = [
      { color: 0xffffff, size: size * 2.7 * bloomScale,  tint: 0.18, core: 1, base: 0.20, pulse: 1.0, phase: 0.0 }, // 主层金黄
      { color: 0xff8a3c, size: size * 5.2 * bloomScale,  tint: 1.0,  core: 0, base: 0.13, pulse: 0.8, phase: 1.7 }, // 橙红
      { color: 0x9a88ff, size: size * 9.0 * bloomScale,  tint: 1.0,  core: 0, base: 0.09, pulse: 0.6, phase: 3.1 }, // 淡紫
    ];
    const glowUniforms = [];
    glowLayerDefs.forEach((def, li) => {
      if (mobile && li > 0) return; // 移动端只保留主层
      const uniforms = {
        uOpacity: { value: 0 }, uPulse: { value: 1 }, uTime: { value: 0 },
        uColor: { value: new THREE.Color(def.color) },
        uTint: { value: def.tint }, uCore: { value: def.core },
      };
      glowUniforms.push(uniforms);
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(def.size, def.size), new THREE.ShaderMaterial({
        uniforms, vertexShader: HALO_VERTEX, fragmentShader: CORE_GLOW_FRAGMENT,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      }));
      mesh.renderOrder = 1;
      mesh.userData.base = def.base;
      mesh.userData.pulse = def.pulse;
      mesh.userData.phase = def.phase;
      bloomGroup.add(mesh);
      glowLayers.push(mesh);
    });
    // 星芒：4 主芒 + 8 次芒（淡白金色，缓慢旋转）
    let starburst = null;
    if (!mobile) {
      const sbMat = new THREE.ShaderMaterial({
        uniforms: { uOpacity: { value: 0 }, uRot: { value: 0 } },
        vertexShader: STARBURST_VERTEX, fragmentShader: STARBURST_FRAGMENT,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      });
      starburst = new THREE.Mesh(new THREE.PlaneGeometry(size * 12.0 * bloomScale, size * 12.0 * bloomScale), sbMat);
      starburst.renderOrder = 0;
      bloomGroup.add(starburst);
    }
    // 喷流轴：双向锥形淡青蓝光柱（盘面法线方向）
    const jets = [];
    if (!mobile) {
      const jetH = size * 4.6 * bloomScale;
      const jetMat = new THREE.ShaderMaterial({
        uniforms: { uOpacity: { value: 0 }, uHalf: { value: jetH / 2 } },
        vertexShader: CORE_JET_VERTEX, fragmentShader: CORE_JET_FRAGMENT,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      });
      const jetGeo = new THREE.ConeGeometry(size * 0.28 * bloomScale, jetH, 10, 1, true);
      const jetUp = new THREE.Mesh(jetGeo, jetMat);
      jetUp.position.y = jetH / 2;
      jetUp.renderOrder = 1;
      const jetDown = new THREE.Mesh(jetGeo, jetMat.clone());
      jetDown.rotation.x = Math.PI;
      jetDown.position.y = -jetH / 2;
      jetDown.renderOrder = 1;
      bloomGroup.add(jetUp, jetDown);
      jets.push(jetUp, jetDown);
    }
    // 粒子类不规则电弧（核心周围环绕：沿不规则轨道流动 + 随机跳跃 + 闪烁）
    const arcCount = 72;
    const arcPos = new Float32Array(arcCount * 3);
    const arcCol = new Float32Array(arcCount * 3);
    const arcSize = new Float32Array(arcCount);
    const arcPhase = new Float32Array(arcCount);
    const arcData = [];
    const arcTints = [BRANCH_TINTS[0], BRANCH_TINTS[1], BRANCH_TINTS[2], BRANCH_TINTS[4], [1.0, 0.85, 0.5]];
    for (let s = 0; s < arcCount; s++) {
      const t0 = arcTints[s % arcTints.length];
      const white = random() < 0.25;
      arcData.push({
        theta: random() * Math.PI * 2,
        rBase: (0.62 + random() * 0.75) * (size * 1.05 * bloomScale),
        speed: (0.4 + random() * 0.8) * (random() < 0.5 ? 1 : -1),
        wob: random() * 0.5 + 0.15,
        wobF: 1.5 + random() * 2.5,
        phase: random() * 10,
        yAmp: (0.15 + random() * 0.3) * (size * 1.05 * bloomScale),
        yF: 1.2 + random() * 2.0,
        flicker: 0.4 + random() * 0.6,
      });
      arcCol[s*3] = white ? 1.0 : t0[0];
      arcCol[s*3+1] = white ? 1.0 : t0[1];
      arcCol[s*3+2] = white ? 1.0 : t0[2];
      arcSize[s] = 0.05 + random() * 0.07;
      arcPhase[s] = arcData[s].phase;
    }
    const arcGeo = new THREE.BufferGeometry();
    arcGeo.setAttribute('position', new THREE.BufferAttribute(arcPos, 3).setUsage(THREE.DynamicDrawUsage));
    arcGeo.setAttribute('aColor', new THREE.Float32BufferAttribute(arcCol, 3));
    arcGeo.setAttribute('aSize', new THREE.Float32BufferAttribute(arcSize, 1));
    arcGeo.setAttribute('aPhase', new THREE.Float32BufferAttribute(arcPhase, 1));
    const arcMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: sharedUniforms.uTime, uOpacity: { value: 0 }, uMotion: { value: 1 },
        uPixelRatio: { value: options.pixelRatio ?? 1 },
        uViewportH: { value: options.viewportHeight ?? 900 },
      },
      vertexShader: STAR_VERTEX, fragmentShader: STAR_FRAGMENT,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const arcParticles = new THREE.Points(arcGeo, arcMat);
    arcParticles.renderOrder = 2;
    arcParticles.frustumCulled = false;
    bloomGroup.add(arcParticles);
    object3D.add(bloomGroup);
    bloomGroup.visible = false;
    bloomCore = coreNebula;
    bloomCoreGlow = glowLayers[0] || null;
    bloomGlowLayers = glowLayers;
    bloomRays = starburst;
    bloomJets = jets;
    bloomArcParticles = arcParticles;
    bloomArcData = arcData;
    bloomArcGeo = arcGeo;
    bloomCoreData = coreData;
  }
  createBloomFaces();
  // ---- 花朵能量粒子（裂纹飞溅 + 环绕光点）----
  const bloomPCount = 170;
  const bloomPData = [];
  const bloomPPos = new Float32Array(bloomPCount * 3);
  const bloomPCol = new Float32Array(bloomPCount * 3);
  const bloomPSize = new Float32Array(bloomPCount);
  const bloomPAlpha = new Float32Array(bloomPCount);
  const bloomPG = new THREE.BufferGeometry();
  bloomPG.setAttribute('position', new THREE.BufferAttribute(bloomPPos, 3).setUsage(THREE.DynamicDrawUsage));
  bloomPG.setAttribute('aColor', new THREE.BufferAttribute(bloomPCol, 3));
  bloomPG.setAttribute('aSize', new THREE.BufferAttribute(bloomPSize, 1).setUsage(THREE.DynamicDrawUsage));
  bloomPG.setAttribute('aAlpha', new THREE.BufferAttribute(bloomPAlpha, 1).setUsage(THREE.DynamicDrawUsage));
  const bloomPUniforms = {
    uOpacity: { value: 0 },
    uPixelRatio: { value: options.pixelRatio ?? 1 },
    uViewportH: { value: options.viewportHeight ?? 900 },
  };
  const bloomParticles = new THREE.Points(bloomPG, new THREE.ShaderMaterial({
    uniforms: bloomPUniforms, vertexShader: MIST_VERTEX, fragmentShader: MIST_FRAGMENT,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  bloomParticles.renderOrder = 10;
  bloomParticles.frustumCulled = false;
  bloomParticles.visible = false;
  object3D.add(bloomParticles);
  for (let i = 0; i < bloomPCount; i++) {
    const tint = BRANCH_TINTS[i % 5];
    bloomPData.push({
      r: size * 2.3 * (0.25 + random() * 0.85),
      theta: random() * Math.PI * 2,
      speed: (0.12 + random() * 0.5) * (random() < 0.5 ? 1 : -1),
      yAmp: size * (0.15 + random() * 1.2),
      ySpeed: 0.3 + random() * 0.9,
      phase: random() * 10,
      size: 0.025 + random() * 0.05,
      tint,
    });
    bloomPCol[i*3] = tint[0]; bloomPCol[i*3+1] = tint[1]; bloomPCol[i*3+2] = tint[2];
    bloomPSize[i] = bloomPData[i].size;
  }

  // ---- 中心氛围微尘（细碎光点漂浮，Bloom 后成光斑）----
  const bloomDustCount = 220;
  const bloomDustData = [];
  const bloomDustPos = new Float32Array(bloomDustCount * 3);
  const bloomDustCol = new Float32Array(bloomDustCount * 3);
  const bloomDustSize = new Float32Array(bloomDustCount);
  const bloomDustAlpha = new Float32Array(bloomDustCount);
  const bloomDustG = new THREE.BufferGeometry();
  bloomDustG.setAttribute('position', new THREE.BufferAttribute(bloomDustPos, 3).setUsage(THREE.DynamicDrawUsage));
  bloomDustG.setAttribute('aColor', new THREE.BufferAttribute(bloomDustCol, 3));
  bloomDustG.setAttribute('aSize', new THREE.BufferAttribute(bloomDustSize, 1).setUsage(THREE.DynamicDrawUsage));
  bloomDustG.setAttribute('aAlpha', new THREE.BufferAttribute(bloomDustAlpha, 1).setUsage(THREE.DynamicDrawUsage));
  const bloomDustUniforms = {
    uOpacity: { value: 0 },
    uPixelRatio: { value: options.pixelRatio ?? 1 },
    uViewportH: { value: options.viewportHeight ?? 900 },
  };
  const bloomDust = new THREE.Points(bloomDustG, new THREE.ShaderMaterial({
    uniforms: bloomDustUniforms, vertexShader: MIST_VERTEX, fragmentShader: MIST_FRAGMENT,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  bloomDust.renderOrder = 9;
  bloomDust.frustumCulled = false;
  bloomDust.visible = false;
  object3D.add(bloomDust);
  for (let i = 0; i < bloomDustCount; i++) {
    const r = size * (0.6 + random() * 4.4);
    const theta = random() * Math.PI * 2;
    const phi = Math.acos(2 * random() - 1);
    const tint = BRANCH_TINTS[i % 5];
    const white = random() < 0.18;
    bloomDustData.push({
      r, theta, phi,
      speed: 0.2 + random() * 0.6,
      phase: random() * 10,
      size: 0.012 + random() * 0.03,
      tint,
      white,
    });
    bloomDustCol[i*3] = white ? 1.0 : tint[0];
    bloomDustCol[i*3+1] = white ? 1.0 : tint[1];
    bloomDustCol[i*3+2] = white ? 1.0 : tint[2];
    bloomDustSize[i] = bloomDustData[i].size;
  }

  function updateBloomDust(dt, P) {
    const k = jsSmooth(BLOOM_PROGRESS.CHARGE_END, BLOOM_PROGRESS.POSITION_END, P);
    bloomDustUniforms.uOpacity.value = k * bloomOpacity * 0.8;
    if (k <= 0) { bloomDust.visible = false; return; }
    bloomDust.visible = true;
    for (let i = 0; i < bloomDustCount; i++) {
      const d = bloomDustData[i];
      d.theta += d.speed * dt * 0.12;
      d.phi += Math.sin(bloomPhase * 0.3 + d.phase) * dt * 0.05;
      const rr = d.r * (1 + 0.08 * Math.sin(bloomPhase * 0.4 + d.phase));
      bloomDustPos[i*3] = rr * Math.sin(d.phi) * Math.cos(d.theta);
      bloomDustPos[i*3+1] = rr * Math.sin(d.phi) * Math.sin(d.theta);
      bloomDustPos[i*3+2] = rr * Math.cos(d.phi);
      bloomDustAlpha[i] = (0.2 + 0.5 * Math.abs(Math.sin(bloomPhase * (1.2 + d.phase * 0.2) + d.phase))) * k;
    }
    bloomDustG.attributes.position.needsUpdate = true;
    bloomDustG.attributes.aAlpha.needsUpdate = true;
  }

  function updateBloomParticles(dt, P) {
    const k = jsSmooth(BLOOM_PROGRESS.POSITION_END, 1.0, P);
    bloomPUniforms.uOpacity.value = k * bloomOpacity;
    if (k <= 0) { bloomParticles.visible = false; return; }
    bloomParticles.visible = true;
    for (let i = 0; i < bloomPCount; i++) {
      const d = bloomPData[i];
      d.theta += d.speed * dt * (0.6 + 0.4 * k);
      const rad = d.r * (1 + 0.06 * Math.sin(bloomPhase * 0.5 + d.phase));
      bloomPPos[i*3] = Math.sin(d.theta) * rad;
      bloomPPos[i*3+1] = Math.cos(d.theta) * rad;
      bloomPPos[i*3+2] = Math.sin(bloomPhase * d.ySpeed + d.phase) * d.yAmp;
      bloomPAlpha[i] = (0.35 + 0.4 * Math.sin(bloomPhase * (1.4 + d.phase * 0.3) + d.phase * 7.0)) * k;
    }
    bloomPG.attributes.position.needsUpdate = true;
    bloomPG.attributes.aAlpha.needsUpdate = true;
  }

  function bloomOpen(onPick) {
    if (bloomActive) return;
    bloomActive = true;
    bloomPick = onPick || null;
    bloomProgress = 0;
    bloomState = 'OPENING';
    bloomHover = -1;
    bloomOpacity = 0;
    bloomGroup.visible = true;
    // 蓄力：主魔方淡出，六面接管
    opacityTarget = 0;
  }

  function bloomClose() {
    if (!bloomActive || bloomState === 'CLOSING') return;
    bloomState = 'CLOSING';
  }

  const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
  const easeInOut = (t) => t < 0.5 ? 2*t*t : 1 - Math.pow(-2*t+2, 2)/2;

  // 白光爆发平面（跃迁完成）
  const bloomWhiteGlow = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }),
  );
  bloomWhiteGlow.renderOrder = 999;
  bloomWhiteGlow.visible = false;

  // 黑洞漩涡（跳转吸入：中心视界 + 吸积盘环，随 uStrength 扩张覆盖全屏）
  const blackholeMat = new THREE.ShaderMaterial({
    uniforms: { uOpacity: { value: 0 }, uTime: { value: 0 }, uStrength: { value: 0 } },
    vertexShader: HALO_VERTEX,
    fragmentShader: `
      uniform float uOpacity,uTime,uStrength;
      varying vec2 vUv;
      void main(){
        vec2 c=vUv-0.5;
        float r=length(c)*2.0;
        float ang=atan(c.y,c.x)+uTime*0.5;
        float h=smoothstep(uStrength*0.94+0.16, uStrength*0.94, r);
        float ring=exp(-pow(r-(0.5+0.35*(1.0-uStrength)),2.0)*40.0)*(0.5+0.5*sin(ang*4.0-uTime*3.0));
        float haloOut=exp(-r*r*1.1)*0.3;
        vec3 col=vec3(0.0);
        col+=vec3(1.0,0.72,0.35)*ring*1.3;
        col+=vec3(0.35,0.55,1.0)*ring*0.45;
        col+=vec3(0.75,0.35,0.2)*haloOut;
        float a=(h*0.99+ring*0.9+haloOut)*uOpacity;
        if(a<0.01)discard;
        gl_FragColor=vec4(col*uOpacity,a);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const blackhole = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), blackholeMat);
  blackhole.scale.setScalar(7);
  blackhole.renderOrder = 998;
  blackhole.visible = false;
  object3D.add(blackhole);

  // ---- 黑洞 DOM overlay（切章加载期间保持全屏黑洞画面，sceneMounted 后收缩展示新章）----
  function ensureBlackholeOverlay() {
    let ov = document.getElementById('m8-blackhole-overlay');
    if (!ov) {
      ov = document.createElement('div');
      ov.id = 'm8-blackhole-overlay';
      ov.style.cssText = 'position:fixed;inset:0;z-index:2147483000;pointer-events:none;opacity:0;' +
        'background:radial-gradient(circle at 50% 50%, #000 0%, #000 52%, #2b0e02 64%, #7a3c14 70%, #1c0c06 78%, #000 100%);' +
        'transition:opacity .7s ease, transform .7s ease;transform:scale(1);';
      const glow = document.createElement('div');
      glow.style.cssText = 'position:absolute;inset:0;box-shadow:inset 0 0 140px 50px rgba(255,150,60,.4);';
      ov.appendChild(glow);
      document.body.appendChild(ov);
    }
    return ov;
  }
  function showBlackholeOverlay() {
    const ov = ensureBlackholeOverlay();
    ov.style.opacity = '1';
  }
  function collapseBlackholeOverlay() {
    const ov = document.getElementById('m8-blackhole-overlay');
    if (!ov) return;
    ov.style.transform = 'scale(0.25)';
    ov.style.opacity = '0';
    setTimeout(() => { ov.remove(); }, 820);
  }
  function scheduleBlackholeCollapse() {
    if (bloomSwallowFallback) clearTimeout(bloomSwallowFallback);
    const onMounted = () => {
      window.removeEventListener('sceneMounted', onMounted);
      if (bloomSwallowFallback) clearTimeout(bloomSwallowFallback);
      collapseBlackholeOverlay();
    };
    window.addEventListener('sceneMounted', onMounted);
    bloomSwallowFallback = setTimeout(() => {
      window.removeEventListener('sceneMounted', onMounted);
      collapseBlackholeOverlay();
    }, 4000);
  }
  function clearBlackholeState() {
    if (bloomSwallowFallback) { clearTimeout(bloomSwallowFallback); bloomSwallowFallback = null; }
    const ov = document.getElementById('m8-blackhole-overlay');
    if (ov) ov.remove();
  }

  // 跃迁隧道：选中面四边向相机方向延伸的四条能量线
  function createBloomTunnel(face) {
    const color = new THREE.Color(face.opt.color);
    for (let k = 0; k < 4; k++) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3).setUsage(THREE.DynamicDrawUsage));
      const line = new THREE.Line(geo, new THREE.LineBasicMaterial({
        color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      line.frustumCulled = false;
      line.renderOrder = 100;
      object3D.add(line);
      bloomTunnelLines.push({ line, k });
    }
  }

  function updateBloomTunnel(face, camDir, flyK) {
    // 晶体棱边延伸为能量隧道
    const s = size * 0.30;
    const cornersLocal = [
      new THREE.Vector3(-s, -s, 0), new THREE.Vector3(s, -s, 0),
      new THREE.Vector3(s, s, 0), new THREE.Vector3(-s, s, 0),
    ];
    const extend = 0.5 + flyK * 3.5;
    for (const t of bloomTunnelLines) {
      const corner = face.group.localToWorld(cornersLocal[t.k]);
      const tip = corner.clone().addScaledVector(camDir, extend);
      const p = t.line.geometry.attributes.position.array;
      p[0] = corner.x; p[1] = corner.y; p[2] = corner.z;
      p[3] = tip.x; p[4] = tip.y; p[5] = tip.z;
      t.line.geometry.attributes.position.needsUpdate = true;
    }
  }

  function disposeBloomTunnel() {
    for (const t of bloomTunnelLines) {
      t.line.removeFromParent();
      t.line.geometry.dispose();
      t.line.material.dispose();
    }
    bloomTunnelLines.length = 0;
    bloomWhiteGlow.visible = false;
    bloomWhiteGlow.material.opacity = 0;
  }

  function updateBloom(dt, camera) {
    if (!bloomActive) return;
    bloomPhase += dt;
    bloomTick++;
    // 电弧/管几何低频重建（每 2 帧一次，降低 CPU 峰值防低帧率闪烁）
    const rebuildArc = (bloomTick & 1) === 0;
    // ---- 点击飞入 + 跃迁隧道 ----
    if (bloomState === 'FLY') {
      bloomFlyT += dt;
      updateBloomParticles(dt, 1);
      const flyK = jsSmooth(0.2, 0.75, bloomFlyT);
      const camDir = (camera ? camera.position.clone().sub(object3D.getWorldPosition(new THREE.Vector3())) : new THREE.Vector3(0,0,1)).normalize();
      bloomFaces.forEach((f, i) => {
        const g = f.group;
        if (i === bloomFlyIndex) {
          // 选中方块：爆发 → 飞向相机放大
          const boom = 1 + jsSmooth(0, 0.2, bloomFlyT) * 1.0;
          g.scale.setScalar(boom * (1 + flyK * 9));
          g.position.addScaledVector(camDir, flyK * 2.2);
          f.nebula.material.uniforms.uOpacity.value = Math.max(0.2, bloomOpacity * (1 - flyK * 0.4));
          f.box.material.uniforms.uOpacity.value = Math.max(0.1, bloomOpacity * (1 - flyK * 0.5));
          if (bloomTunnelLines.length === 0 && bloomFlyT > 0.05) createBloomTunnel(f);
        } else {
          // 其他方块坍缩为奇点
          g.scale.setScalar(Math.max(0.001, 1 - flyK * 0.97));
        }
      });
      // 隧道线更新：从面四角向相机方向延伸
      const flyFace = bloomFaces[bloomFlyIndex];
      updateBloomTunnel(flyFace, camDir, flyK);
      // 白光爆发
      if (bloomFlyT > 0.55) {
        bloomWhiteGlow.material.opacity = jsSmooth(0.55, 0.8, bloomFlyT) * 1.0;
      }
      if (bloomFlyT > 0.85) {
        // 进入黑洞吸入（替代直接跳转：先吸入再切章）
        bloomState = 'SWALLOW';
        bloomSwallowT = 0;
        bloomSwallowDone = false;
      }
      return;
    }
    // ---- 黑洞漩涡：吸入所有元素 → 定格 → 切章（overlay 保持画面）----
    if (bloomState === 'SWALLOW') {
      bloomSwallowT += dt;
      const dur = options.reducedMotion ? 0.4 : 1.0;
      const k = Math.min(1, bloomSwallowT / dur);
      const ease = 1 - Math.pow(1 - k, 3);
      const spin = ease * Math.PI * 5;
      // 晶体/装饰向中心螺旋收缩 + 淡出
      bloomFaces.forEach((f, i) => {
        const basePos = f.dir.clone().multiplyScalar(f.tipDist);
        const inR = basePos.length() * (1 - ease);
        const ca = Math.cos(spin + i * 2.1), sa = Math.sin(spin + i * 2.1);
        const p = _bloomBoxPos.set(
          (basePos.x * ca - basePos.y * sa) * Math.max(0.02, 1 - ease),
          (basePos.x * sa + basePos.y * ca) * Math.max(0.02, 1 - ease),
          basePos.z * Math.max(0.02, 1 - ease) * 0.6,
        );
        f.box.position.copy(p);
        f.hit.position.copy(p);
        f.nebula.position.copy(p);
        if (f.ring) f.ring.position.copy(p);
        if (f.connGlow) f.connGlow.position.copy(p);
        f.label.position.copy(p);
        f.label.visible = false;
        const fade = 1 - ease;
        f.box.material.uniforms.uOpacity.value = bloomOpacity * fade;
        f.nebula.material.uniforms.uOpacity.value = bloomOpacity * fade;
        if (f.ring) f.ring.material.uniforms.uOpacity.value = fade * 0.4;
        if (f.connGlow) f.connGlow.material.uniforms.uOpacity.value = fade * 0.3;
        if (f.arcGlow) f.arcGlow.material.uniforms.uOpacity.value = fade * 0.3;
        f.plasmaTube.material.uniforms.uOpacity.value = bloomOpacity * fade * 0.8;
        f.sparkMat.uniforms.uOpacity.value = bloomOpacity * fade * 0.5;
        f.boxEdges.material.uniforms.uOpacity.value = bloomOpacity * fade;
        f.surfaceDust.material.uniforms.uOpacity.value = fade * 0.4;
      });
      // 核心元素衰减
      if (bloomCore) bloomCore.material.uniforms.uOpacity.value = (1 - ease) * 0.4;
      if (bloomGlowLayers.length) {
        bloomGlowLayers.forEach((m) => { m.material.uniforms.uOpacity.value *= (1 - ease * 0.85); });
      }
      if (bloomRays) bloomRays.material.uniforms.uOpacity.value = (1 - ease) * 0.1;
      if (bloomJets.length) {
        bloomJets.forEach((j) => { j.material.uniforms.uOpacity.value *= (1 - ease); });
      }
      if (bloomArcParticles) bloomArcParticles.material.uniforms.uOpacity.value *= (1 - ease);
      // 黑洞贴脸 quad 扩张覆盖
      if (camera) {
        blackhole.position.copy(camera.position).addScaledVector(_bloomCamDir.copy(camera.getWorldDirection(new THREE.Vector3())), 1.2);
        blackhole.quaternion.copy(camera.quaternion);
      }
      blackhole.visible = true;
      blackhole.material.uniforms.uTime.value = bloomPhase;
      blackhole.material.uniforms.uStrength.value = ease;
      blackhole.material.uniforms.uOpacity.value = Math.min(1, ease * 1.2);
      if (k >= 1 && !bloomSwallowDone) {
        bloomSwallowDone = true;
        // 定格：DOM overlay 保持黑洞画面（纯 CSS 径向渐变，与 WebGL 末帧衔接）
        showBlackholeOverlay();
        const cb = bloomPick;
        const idx = bloomFlyIndex;
        bloomActive = false;
        bloomGroup.visible = false;
        bloomParticles.visible = false;
        bloomDust.visible = false;
        blackhole.visible = false;
        bloomPick = null;
        bloomFlyIndex = -1;
        disposeBloomTunnel();
        spinner.visible = true;
        opacityTarget = 1;
        scheduleBlackholeCollapse();
        cb?.(idx);
      }
      return;
    }
    if (bloomState === 'OPENING') {
      bloomProgress += dt / 2.6;
      bloomOpacity += dt * 1.2;
      if (bloomOpacity > 1) bloomOpacity = 1;
      if (bloomProgress >= 1) { bloomProgress = 1; bloomState = 'STABLE'; }
    } else if (bloomState === 'CLOSING') {
      bloomProgress -= dt / 1.5;
      bloomOpacity -= dt / 1.5;
      if (bloomOpacity < 0) bloomOpacity = 0;
      if (bloomProgress <= 0) {
        bloomProgress = 0; bloomState = 'IDLE'; bloomActive = false;
        bloomGroup.visible = false;
        bloomParticles.visible = false;
        bloomDust.visible = false;
        spinner.visible = true;
        opacityTarget = 1;
        bloomPick = null;
        return;
      }
    }
    const P = bloomProgress;
    updateBloomDust(dt, P);
    updateBloomParticles(dt, P);
    // 蓄力：中心核心增亮
    const chargeK = jsSmooth(0, BLOOM_PROGRESS.CHARGE_END, P);
    bloomBoost = chargeK;
    // 放射生长：能量流从中心长出（0.10→0.55）
    const growK = easeOutCubic(jsSmooth(BLOOM_PROGRESS.CHARGE_END, BLOOM_PROGRESS.POSITION_END, P));
    const stableK = jsSmooth(BLOOM_PROGRESS.POSITION_END, 1.0, P);
    // 稳定后整体缓慢旋转（周期 24s）
    if (bloomState === 'STABLE') bloomRing += dt * (Math.PI * 2 / 24);
    // 分支：差异化电弧 + 火花 + 能量方块
    bloomFaces.forEach((f, i) => {
      const hover = bloomHover === i ? 1 : 0;
      // 方块从中心沿方向滑出
      const boxPos = f.dir.clone().multiplyScalar(f.tipDist * growK);
      f.box.position.copy(boxPos);
      f.hit.position.copy(boxPos);
      // 晶体朝向：展开动画期间面向相机，稳定后切换为自由 3D 翻滚（天体式自旋，各轴周期 9-20s，bloomPhase 驱动）
      const camDir = _bloomCamDir.copy(camera.position).sub(_bloomBoxPos.setFromMatrixPosition(f.box.matrixWorld)).normalize();
      const tumbleK = jsSmooth(BLOOM_PROGRESS.POSITION_END, 1.0, P);
      _bloomCamQ.setFromUnitVectors(_bloomZAxis, camDir);
      const tsp = BRANCH_TUMBLE[i];
      _bloomEuler.set(
        bloomPhase * tsp[0] + i * 0.7,
        bloomPhase * tsp[1] + f.phase * 0.9,
        bloomPhase * tsp[2] + i * 2.1,
        'XYZ',
      );
      _bloomSpinQ.setFromEuler(_bloomEuler);
      f.box.quaternion.copy(_bloomCamQ).slerp(_bloomSpinQ, tumbleK);
      f.box.scale.setScalar(f.boxSize * (1 + hover * 0.12) * (0.5 + 0.5 * growK));
      const bu = f.box.material.uniforms;
      bu.uTime.value = bloomPhase;
      bu.uHover.value = hover;
      bu.uPulse.value = 0.8 + 0.2 * Math.sin(bloomPhase * 1.2 + f.phase);
      bu.uOpacity.value = bloomOpacity;
      // 发光边线 + 表面光尘
      if (f.boxEdges) {
        const eu = f.boxEdges.material.uniforms;
        eu.uTime.value = bloomPhase;
        eu.uPulse.value = bu.uPulse.value;
        eu.uOpacity.value = bloomOpacity;
      }
      if (f.surfaceDust) f.surfaceDust.material.uniforms.uOpacity.value = bloomOpacity;
      // 内部星云球
      f.nebula.position.copy(boxPos);
      f.nebula.quaternion.copy(f.box.quaternion);
      f.nebula.scale.setScalar(f.boxSize * (1 + hover * 0.15) * (0.5 + 0.5 * growK));
      const nu = f.nebula.material.uniforms;
      nu.uTime.value = bloomPhase;
      nu.uOpacity.value = bloomOpacity;
      // 电弧：差异化束（白芯 + 主色 + 分叉 + 液流），从核心边缘发出
      const boltFrom = boxPos.clone().setLength(Math.max(size * 0.46 * bloomScale, boxPos.length() * 0.14));
      const boltTo = boxPos;
      f.bolts.forEach((bt) => {
        if (rebuildArc) {
          generateBolt(boltFrom, boltTo, ARC_SEGS, bt.amp, bt.positions, bloomPhase * bt.freq, bt.seed + i * 13.7);
        }
      });
      // 电弧根部光晕（柔和光球，替代折线闪电；随分支位置移动，始终朝相机）
      if (f.arcGlow) {
        const ag = f.arcGlow;
        ag.visible = bloomOpacity > 0.05;
        ag.position.copy(boltFrom);
        if (camera) ag.quaternion.copy(camera.quaternion);
        ag.material.uniforms.uTime.value = bloomPhase;
        ag.material.uniforms.uOpacity.value = growK * bloomOpacity * (1 + hover * 0.4);
      }
      // 等离子主弧管：以平滑弧路径填充扭曲管（固定拓扑，低频重建）
      if (rebuildArc) {
        const coreArr = f.bolts[0].positions;
        const pathPts = [];
        for (let s = 0; s <= ARC_SEGS; s++) {
          pathPts.push(new THREE.Vector3(coreArr[s*3], coreArr[s*3+1], coreArr[s*3+2]));
        }
        const pathCurve = new THREE.CatmullRomCurve3(pathPts);
        updateTube(f.plasmaTube.geometry, pathCurve, 14, 5, size * 0.20 * (1 + hover * 0.25));
      }
      const pu = f.plasmaTube.material.uniforms;
      pu.uTime.value = bloomPhase;
      pu.uGrow.value = growK;
      pu.uHover.value = hover;
      pu.uOpacity.value = bloomOpacity * 0.6;
      // 分叉细管（低频重建）
      f.forkTubes.forEach((ft, k) => {
        if (rebuildArc) {
          const forkFrom = boxPos.clone().multiplyScalar(0.38 + k * 0.06);
          const forkTo = boxPos.clone().multiplyScalar(0.62 + k * 0.08);
          const fpts = new Float32Array((8 + 1) * 3);
          generateBolt(forkFrom, forkTo, 8, size * 0.5, fpts, bloomPhase * 6 + k, f.bolts[0].seed + k * 3.1);
          const fcurve = new THREE.CatmullRomCurve3(
            Array.from({ length: 9 }, (_, s) => new THREE.Vector3(fpts[s*3], fpts[s*3+1], fpts[s*3+2])),
          );
          updateTube(ft.geometry, fcurve, 7, 4, size * 0.10);
        }
        const fu = ft.material.uniforms;
        fu.uTime.value = bloomPhase;
        fu.uGrow.value = growK;
        fu.uOpacity.value = bloomOpacity * 0.5;
      });
      // 火花粒子流：沿电弧路径双向流动 + 到达端扩散爆发（0.3s 淡出）
      const sparkPath = f.bolts[0].positions;
      const sparkPosArr = f.sparkGeo.attributes.position.array;
      const sparkSizeArr = f.sparkGeo.attributes.aSize.array;
      const sparkColArr = f.sparkGeo.attributes.aColor.array;
      for (let s = 0; s < f.sparkData.length; s++) {
        const d = f.sparkData[s];
        d.t += dt * d.speed * d.dir * 0.14;
        if (d.t > 1) { d.t -= 1; d.burst = 0.3; d.off = (random() - 0.5) * 0.5; }
        if (d.t < 0) { d.t += 1; d.burst = 0.3; d.off = (random() - 0.5) * 0.5; }
        if (d.burst > 0) d.burst -= dt;
        // 沿主弧路径插值
        const ft = d.t * ARC_SEGS;
        const i0 = Math.min(Math.floor(ft), ARC_SEGS);
        const i1 = Math.min(i0 + 1, ARC_SEGS);
        const frac = ft - Math.floor(ft);
        const bx = sparkPath[i0*3] * (1 - frac) + sparkPath[i1*3] * frac;
        const by = sparkPath[i0*3+1] * (1 - frac) + sparkPath[i1*3+1] * frac;
        const bz = sparkPath[i0*3+2] * (1 - frac) + sparkPath[i1*3+2] * frac;
        // 爆发扩散（到达端时向外膨胀）
        const burstK = d.burst > 0 ? d.burst / 0.3 : 0;
        // 径向漂移（粒子在管内/表面浮动）
        const rad = size * (0.05 + Math.abs(d.off) * 0.12) * (1 + burstK * 2.2);
        const ang = bloomPhase * 2.5 + d.phase * 6.28;
        sparkPosArr[s*3] = bx + Math.cos(ang) * rad * (1 + burstK * 3);
        sparkPosArr[s*3+1] = by + Math.sin(ang) * rad * (1 + burstK * 3);
        sparkPosArr[s*3+2] = bz + Math.sin(ang * 1.3) * rad * 0.5 * (1 + burstK * 3);
        sparkSizeArr[s] = d.size * (1 + burstK * 2.5);
        // 爆发瞬间转白
        const bcol = d.white ? 0.85 : f.style.tint[0];
        sparkColArr[s*3] = Math.max(sparkColArr[s*3], bcol * (1 - burstK * 0.3));
      }
      f.sparkGeo.attributes.position.needsUpdate = true;
      f.sparkGeo.attributes.aSize.needsUpdate = true;
      f.sparkGeo.attributes.aColor.needsUpdate = true;
      f.sparkMat.uniforms.uOpacity.value = growK * bloomOpacity * (0.7 + 0.3 * Math.sin(bloomPhase * 4 + f.phase));
      // 连接光爆点（电弧-晶体能量汇聚，贴晶体朝向核心一侧）
      if (f.connGlow) {
        f.connGlow.position.copy(boxPos).addScaledVector(f.dir, -f.boxSize * 1.15);
        const cu = f.connGlow.material.uniforms;
        cu.uTime.value = bloomPhase;
        cu.uHover.value = hover;
        cu.uOpacity.value = growK * bloomOpacity * (0.5 + 0.5 * Math.sin(bloomPhase * 7 + f.phase)) * (1 + hover * 0.6);
      }
      // 环粒子流（绕晶体旋转）
      if (f.ring) {
        f.ring.position.copy(boxPos);
        const rarr = f.ringGeo.attributes.position.array;
        for (let s = 0; s < f.ringData.length; s++) {
          const d = f.ringData[s];
          const ang = bloomPhase * d.speed + d.theta;
          const rad = f.boxSize * 1.5 * (1 + 0.08 * Math.sin(bloomPhase * 0.7 + d.phase));
          rarr[s*3] = Math.cos(ang) * rad;
          rarr[s*3+1] = Math.sin(ang) * rad * 0.72;
          rarr[s*3+2] = Math.sin(bloomPhase * 1.1 + d.phase) * f.boxSize * 0.55;
        }
        f.ringGeo.attributes.position.needsUpdate = true;
        f.ring.material.uniforms.uOpacity.value = growK * bloomOpacity * 0.85;
      }
      // 选项文字（章节名，晶体前方悬浮，始终正对相机不旋转）
      f.label.position.copy(boxPos).addScaledVector(camDir, f.boxSize * 2.6);
      f.label.quaternion.setFromUnitVectors(_bloomZAxis, camDir);
      f.label.visible = growK > 0.6;
      f.label.material.opacity = jsSmooth(0.6, 0.95, growK) * bloomOpacity;
    });
    // 吸积盘粒子：盘面整体绕极轴旋转 + 径向微脉动 + 垂向浮沉
    if (bloomCore) {
      const posAttr = bloomCore.geometry.attributes.position;
      for (let i = 0; i < bloomCoreData.length; i++) {
        const d = bloomCoreData[i];
        const ang = d.theta + bloomPhase * d.speed;
        const rr = d.r * (1 + 0.05 * Math.sin(bloomPhase * d.speed * 2 + d.phase));
        const y = d.flap * rr * (1 + 0.15 * Math.sin(bloomPhase * 0.4 + d.phase));
        posAttr.array[i*3] = rr * Math.cos(ang);
        posAttr.array[i*3+1] = y;
        posAttr.array[i*3+2] = rr * Math.sin(ang);
      }
      posAttr.needsUpdate = true;
      bloomCore.material.uniforms.uOpacity.value = (0.28 + 0.34 * chargeK) * bloomOpacity;
    }
    // 粒子类不规则电弧（核心周围：沿不规则轨道流动 + 随机跳跃 + 闪烁）
    if (bloomArcParticles) {
      const arr = bloomArcGeo.attributes.position.array;
      for (let s = 0; s < bloomArcData.length; s++) {
        const d = bloomArcData[s];
        const ang = d.theta + bloomPhase * d.speed;
        const rr = d.rBase * (1 + d.wob * Math.sin(bloomPhase * d.wobF + d.phase));
        arr[s*3] = Math.cos(ang) * rr;
        arr[s*3+1] = Math.sin(ang) * rr * 0.55 + Math.sin(bloomPhase * d.yF + d.phase) * d.yAmp;
        arr[s*3+2] = Math.sin(ang * 2.7 + bloomPhase * 1.7 + d.phase) * d.rBase * 0.3;
      }
      bloomArcGeo.attributes.position.needsUpdate = true;
      const arcFlicker = 0.65 + 0.35 * Math.sin(bloomPhase * 5.3);
      bloomArcParticles.material.uniforms.uOpacity.value = chargeK * arcFlicker * bloomOpacity * 0.85;
    }
    // 中心光晕（3 层同心球壳：金黄 / 橙红 / 淡紫，脉动错相）
    if (bloomGlowLayers.length) {
      for (let li = 0; li < bloomGlowLayers.length; li++) {
        const m = bloomGlowLayers[li];
        const def = m.userData;
        m.material.uniforms.uPulse.value = 0.75 + 0.25 * Math.sin(bloomPhase * 1.3 * def.pulse + def.phase);
        m.material.uniforms.uTime.value = bloomPhase;
        const k = li === 0 ? (0.16 + 0.22 * chargeK) : def.base * (0.55 + 0.55 * chargeK);
        m.material.uniforms.uOpacity.value = k * bloomOpacity;
      }
    }
    // 星芒（缓慢旋转 + 随蓄力渐入，淡白金贯穿画面）
    if (bloomRays) {
      bloomRays.material.uniforms.uRot.value = bloomRing * 0.5;
      bloomRays.material.uniforms.uOpacity.value = 0.04 + 0.07 * chargeK * bloomOpacity;
    }
    // 喷流轴（极淡青蓝锥，随蓄力渐入）
    if (bloomJets.length) {
      const jk = 0.03 + 0.05 * chargeK;
      for (const j of bloomJets) j.material.uniforms.uOpacity.value = jk * bloomOpacity;
    }
    // 主魔方在蓄力阶段增亮
    sharedUniforms.uSurge.value = Math.max(surge, bloomBoost * 0.35);
  }

  function update(delta = 0, elapsed = 0, camera = null) {
    const dt = Math.min(0.05, Math.max(0, delta));
    time += dt;
    const tau = time * motionScale;

    opacity += (opacityTarget - opacity) * Math.min(1, dt * 2.8);
    if (Math.abs(opacityTarget - opacity) < 0.006) opacity = opacityTarget;
    if (opacityTarget === 0 && opacity < 0.03 && !hiddenNotified) {
      hiddenNotified = true;
      if (!bloomActive) object3D.visible = false;
      const cb = hiddenCallback;
      hiddenCallback = null;
      cb?.();
    }
    if (opacity <= 0.005 && opacityTarget === 0) {
      sharedUniforms.uOpacity.value = 0;
      if (bloomActive) updateBloom(dt, camera); // 花朵动画独立驱动，不受主魔方淡出影响
      return;
    }
    sharedUniforms.uOpacity.value = opacity;

    if (options.reducedMotion) {
      surge = 0;
    } else {
      if (surgePhase < 0 && time >= surgeAt) {
        surgePhase = 0;
      }
      if (surgePhase >= 0) {
        surgePhase += dt;
        const attack = 0.7, sustain = 1.1, release = 2.1;
        if (surgePhase < attack) {
          const k = surgePhase / attack;
          surge = k * k * (3 - 2 * k);
        } else if (surgePhase < attack + sustain) {
          surge = 1;
        } else if (surgePhase < attack + sustain + release) {
          const k = (surgePhase - attack - sustain) / release;
          surge = 1 - k * k * (3 - 2 * k);
        } else {
          surge = 0;
          surgePhase = -1;
          surgeAt = time + 6 + random() * 5;
        }
      }
    }

    const breath = 0.5 + 0.5 * Math.sin(tau * 0.85);
    sharedUniforms.uTime.value = time;
    sharedUniforms.uBreath.value = breath;
    sharedUniforms.uSurge.value = surge;

    if (!bloomActive) {
      driftPos(tau, tmpVec);
      object3D.position.copy(tmpVec);
      driftVel(tau, tmpVel);
      trailAnchor.position.copy(object3D.position).negate();
    } else {
      tmpVel.set(0, 0, 0);
    }

    const wx = (0.30 * Math.sin(0.31 * tau) + 0.16 * Math.sin(0.83 * tau + 1.7)) * motionScale;
    const wy = (0.34 * Math.sin(0.23 * tau + 0.9) + 0.18 * Math.sin(0.61 * tau + 3.1)) * motionScale;
    const wz = (0.26 * Math.sin(0.27 * tau + 2.2) + 0.14 * Math.sin(0.71 * tau + 0.4)) * motionScale;
    tmpEuler.set(wx * dt, wy * dt, wz * dt);
    tmpQuat.setFromEuler(tmpEuler);
    spinner.quaternion.premultiply(tmpQuat).normalize();
    tmpOmega.set(wx, wy, wz);
    omegaUniform.value.copy(tmpOmega);

    // Boundary pulse.
    const pulse = 1 + 0.055 * Math.sin(tau * 0.85) + 0.02 * Math.sin(tau * 1.9 + 0.6) + surge * 0.035;
    spinner.scale.setScalar(pulse * (0.92 + 0.08 * opacity));
    internalStars.rotation.y = tau * 0.02;

    // Pulsating vertex nodes.
    nodeMeshes.forEach((m, i) => {
      const s = pulse * (0.92 + 0.12 * Math.sin(tau * 1.2 + i * 0.9));
      m.scale.setScalar(s);
      m.material.opacity = opacity * (0.72 + 0.20 * Math.sin(tau * 1.5 + i * 0.8) + 0.18 * surge);
    });

    // Nova burst.
    if (nova.age < nova.life) {
      nova.age += dt;
      nova.strength = nova.age < 0.5 ? nova.age / 0.5 : Math.max(0.0, 1.0 - (nova.age - 0.5) / (nova.life - 0.5));
    } else if (!options.reducedMotion && Math.random() < dt * 0.22) {
      nova.index = Math.floor(random() * 6);
      nova.age = 0;
      nova.life = 0.5 + random() * 0.3;
      nova.strength = 1.0;
    }
    starUniforms.uNovaIndex.value = nova.index;
    starUniforms.uNovaStrength.value = nova.strength;

    object3D.updateMatrixWorld(true);

    // Vortex eyes: blink + gaze at camera.
    if (camera) {
      const invSpin = spinner.matrixWorld.clone().invert();
      const camLocal = camera.position.clone().applyMatrix4(invSpin);
      eyeMeshes.forEach((eye) => {
        const ba = (time * 0.9 + eye.userData.phaseOffset) % 4.0;
        let blink = 1.0;
        if (ba < 0.15) blink = 0.2 + 0.8 * (ba / 0.15);
        else if (ba < 0.75) blink = 1.0;
        else blink = 1.0 - 0.8 * Math.min(1.0, (ba - 0.75) / 0.15);
        eye.material.uniforms.uBlink.value = blink;
        const lookDir = camLocal.clone().sub(eye.position).normalize();
        const baseQ = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), eye.userData.baseNormal);
        const gazeQ = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), lookDir);
        eye.quaternion.copy(baseQ).slerp(gazeQ, 0.32);
      });
      syncCameraObject(camera);
      halo.quaternion.copy(camera.quaternion);
    }

    if (opacityTarget > 0) {
      mistState.spawnAcc += dt * (mobile ? 42 : 70);
      if (surge > 0.3) mistState.burstAcc += dt * 150 * surge;
      const center = object3D.position;
      while (mistState.spawnAcc >= 1) {
        mistState.spawnAcc -= 1;
        spawnMist(center, tmpVel, tmpOmega, false);
      }
      while (mistState.burstAcc >= 1) {
        mistState.burstAcc -= 1;
        spawnMist(center, tmpVel, tmpOmega, true);
      }
      streakState.spawnAcc += dt * (mobile ? 30 : 55) * (1 + surge * 1.6);
      while (streakState.spawnAcc >= 1) {
        streakState.spawnAcc -= 1;
        spawnEdgeJet();
      }
    }
    updateParticles(dt, object3D.position, tmpVel, tmpOmega);
    updateBloom(dt, camera);
  }

  return {
    object3D,
    hitMesh,
    drawCalls: 16,
    update,
    engage(onHidden = null) {
      opacityTarget = 0;
      hiddenNotified = false;
      hiddenCallback = onHidden;
    },
    restore() {
      opacityTarget = 1;
      hiddenNotified = false;
      hiddenCallback = null;
      object3D.visible = true;
    },
    isInteractive() {
      return opacityTarget === 1 && opacity > 0.6;
    },
    openChapterSelect: bloomOpen,
    closeChapterSelect: bloomClose,
    finishBlackhole() {
      collapseBlackholeOverlay();
      if (bloomSwallowFallback) { clearTimeout(bloomSwallowFallback); bloomSwallowFallback = null; }
    },
    getSelectTargets() {
      return bloomActive ? bloomFaces.map((f) => f.hit) : [];
    },
    isSelectActive() {
      return bloomActive;
    },
    isTransitioning() {
      return bloomState === 'FLY' || bloomState === 'SWALLOW' || bloomState === 'OPENING';
    },
    setBloomHover(index) {
      bloomHover = Number.isInteger(index) ? index : -1;
    },
    pickChapter(index) {
      const idx = Number(index);
      // FLY/SWALLOW 期间忽略重复点击（防止黑洞动画重复/多次切章）
      if (!bloomActive || !bloomFaces[idx] || bloomState === 'FLY' || bloomState === 'SWALLOW') return;
      bloomFlyIndex = idx;
      bloomFlyT = 0;
      bloomState = 'FLY';
      // 白光平面跟随场景（billboard 全屏由相机视角控制，用大平面覆盖）
      bloomWhiteGlow.position.copy(object3D.position);
      bloomWhiteGlow.lookAt(
        object3D.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0,0,10)),
      );
      bloomWhiteGlow.scale.setScalar(12);
      bloomWhiteGlow.visible = true;
    },
    setReducedMotion(value) {
      sharedUniforms.uMotion.value = value ? 0.3 : 1;
    },
    setViewport(width, height, pixelRatio = null) {
      starUniforms.uViewportH.value = height;
      mistUniforms.uViewportH.value = height;
      streakUniforms.uViewport.value.set(width, height);
      if (pixelRatio) {
        starUniforms.uPixelRatio.value = pixelRatio;
        mistUniforms.uPixelRatio.value = pixelRatio;
        streakUniforms.uPixelRatio.value = pixelRatio;
      }
    },
    dispose() {
      clearBlackholeState();
      disposeRenderable(nebula);
      disposeRenderable(shellBack);
      disposeRenderable(shellFront);
      if (edgeGroup) collectRenderables(edgeGroup).forEach(disposeRenderable);
      nodeMeshes.forEach(disposeRenderable);
      if (jetGroup) collectRenderables(jetGroup, { meshesOnly: true }).forEach(disposeRenderable);
      disposeRenderable(internalStars);
      disposeRenderable(edgeStars);
      disposeRenderable(nodeStars);
      eyeMeshes.forEach(disposeRenderable);
      disposeRenderable(halo);
      disposeRenderable(mist);
      disposeRenderable(streaks);
      disposeRenderable(hitMesh);
      if (bloomGroup) collectRenderables(bloomGroup).forEach(disposeRenderable);
      object3D.removeFromParent();
    },
  };
}