// The body: every row is a stream of light around the mass, every column a direction.
// Nothing is ray-marched; each pixel finds its answer in the light table with one lookup per image.
import { ANGLES, EDGE, FAR, IMPACTS, SPAN } from './geometry.js';

const f = (value) => (Number.isInteger(value) ? value + '.' : String(value));

export const EMBERS = 8;

export const VERTEX = `#version 300 es
in vec2 p; void main(){ gl_Position = vec4(p,0.,1.); }`;

export const SCENE = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D uLight_, uCell, uMore;
uniform vec2 uC;
uniform float uS, uInc, uRoll, uRin, uRout, uRows, uCols, uT, uDay, uClose, uSpin, uH, uReveal, uSeal, uRim;
uniform vec4 uRays[16];
uniform vec3 uEmber[${EMBERS}]; uniform int uEmbers;
out vec4 o;
const float PI=3.14159265, TAU=6.2831853, EDGE=${EDGE.toFixed(8)}, FAR=${f(FAR)}, SPAN=${SPAN.toFixed(8)}, UNIT=.486;

float reach(float b, float phi){
  float t = b<EDGE ? .5*(1.-sqrt((EDGE-b)/EDGE)) : .5*(1.+sqrt((min(b,FAR)-EDGE)/(FAR-EDGE)));
  vec2 q = clamp(vec2(t*${f(IMPACTS - 1)}, phi/SPAN*${f(ANGLES - 1)}), vec2(0.), vec2(${IMPACTS - 1.001},${ANGLES - 1.001}));
  ivec2 i = ivec2(q); vec2 w = fract(q);
  float a=texelFetch(uLight_,i,0).r, c=texelFetch(uLight_,i+ivec2(1,0),0).r,
        d=texelFetch(uLight_,i+ivec2(0,1),0).r, e=texelFetch(uLight_,i+ivec2(1,1),0).r;
  return mix(mix(a,c,w.x),mix(d,e,w.x),w.y);
}
float h1(float n){ return fract(sin(n*127.1)*43758.5453); }
float n1(float x){ float i=floor(x), w=fract(x); w=w*w*(3.-2.*w); return mix(h1(i),h1(i+1.),w); }
float n2(vec2 x){ vec2 i=floor(x), w=fract(x); w=w*w*(3.-2.*w); float n=i.x+i.y*57.;
  return mix(mix(h1(n),h1(n+1.),w.x),mix(h1(n+57.),h1(n+58.),w.x),w.y); }
float gs(float d, float s){ d/=s; return exp(-d*d); }

// Colour of hot matter: deep red, then orange, then white.
vec3 hot(float x){ return vec3(1.,.21,.030)*min(x,1.2)*1.15 + vec3(.55,.42,.10)*smoothstep(.45,1.6,x)*1.1 + vec3(.4,.55,.60)*smoothstep(1.1,2.8,x)*1.3; }

// One point of the disc. rgb: light at night, remaining light by day. a: how much it covers what is behind.
vec4 disk(float r, float g, float fr, vec2 pl){
  float per = (uRout-uRin)/uRows, rho = (uRout-r)/per, fw = max(fr/per,1e-4), thin = min(1.,UNIT/per);
  float edge = smoothstep(-fw-.02,0.,rho)*smoothstep(uRows+fw+.02,uRows,rho);
  edge *= smoothstep(-.02,.10,uReveal*1.12-rho/uRows);
  if(edge<=0.) return vec4(0.);
  float psi = atan(pl.y,pl.x), az = mod(psi-uSpin,TAU)/TAU*uCols;
  float row = clamp(floor(rho),0.,uRows-1.), y = rho-row-.5, col = min(floor(az),uCols-1.), fx = az-col;
  ivec2 id = ivec2(int(row),int(col));
  vec4 c = texelFetch(uCell,id,0), m = texelFetch(uMore,id,0);     // width, heat, mint, light | dim
  float gone = max(0.,c.g), warm = max(0.,-c.g), stay = 1.-m.r;
  float arc = r*TAU/uCols, dn = min(fx,1.-fx)*arc;
  float env = mix(smoothstep(min(.10,arc*.03),min(2.6,arc*.42),dn),1.,uClose);   // streams narrow where columns meet
  float w = mix(.035,mix(c.r,.30,uClose),env)*(1.-gone)*thin*(1.-m.r*.75);
  float om = uT*7./pow(r,1.5);
  float flow = n1(mod(psi/TAU*9.+om+row*2.7,9.)+row*11.)*.65+n1(mod(psi/TAU*31.+om*2.+row*5.1,31.)+row*37.)*.35;
  float body = clamp((w-abs(y))/(fw*.75)+.5,0.,1.);
  float sh = 1.-.55*pow(clamp(abs(y)/max(w,.01),0.,1.),2.);
  float cw = .034*thin, core = gs(y,max(cw,fw*.55))*min(1.,cw/max(fw*.55,1e-4)*1.15);
  float fib = 0.;
  for(int j=0;j<2;j++){ float fj=float(j)*2.-1.; float off=fj*w*(.52+.16*sin(psi*3.+row*1.7+fj+om*3.));
    fib+=gs(y-off,max(.026*thin,fw*.55))*min(1.,.03*thin/max(fw*.55,1e-4)); }
  fib *= smoothstep(.10,.22,w/thin);
  float far = smoothstep(.45,1.3,fw), keep = 1.-gone;
  float em = mix(mix(.42,1.5,pow(smoothstep(uRout,uRin,r),1.3)),1.05,uClose);
  float dop = mix(pow(g,2.8),1.1,uClose);
  float zi = clamp(rho/uRows,0.,1.), ph = psi+uT*.05;
  float par = pow(.5+.5*cos(ph-2.35+zi*.25),4.)+pow(.5+.5*cos(ph+.80-zi*.3),7.)*.7;
  float shine = (.20+1.35*pow(zi,2.4))*(.55+1.15*par), cls = mix(1.,shine,uClose);
  vec3 mint = uDay>.5 ? vec3(.015,.40,.27) : vec3(.26,1.,.66);
  vec4 res;
  if(uDay<.5){
    float L = body*sh*(.075+.20*flow*flow) + (core*(.42+.75*flow) + fib*(.10+.42*flow*flow))*keep;
    L = mix(L,.10+.32*w,far)*em*dop*cls + uClose*body*sh*.30*cls;
    vec3 tint = mix(vec3(1.,.86,.70),vec3(.80,.90,1.),mix(smoothstep(.62,1.12,g),.35+.65*zi,uClose));
    vec3 lit = tint*L;
    float Lg = (body*sh*.26 + core*.9 + fib*.3)*mix(1.,dop,.55)*mix(1.,em,.4)*mix(1.,.7+.6*shine,uClose);
    lit = mix(lit, mint*Lg, c.b*(1.-far*.6));
    lit = mix(lit, hot(.55+warm)*(body*sh*.42+core*1.1+fib*.5)*mix(1.,dop,.35), min(1.,warm*1.4));
    lit = lit*(1.+c.a*.9) + c.a*(body*sh*.34+core*.9+fib*.4)*vec3(.92,.97,1.);
    res = vec4(lit*mix(1.,.16,m.r),1.);
  } else {
    float dk = mix(.40,1.,smoothstep(.60,1.20,g))*mix(.82,1.08,smoothstep(uRout,uRin,r));
    float D = body*(.10+.20*flow)*mix(sh,1.,.4) + (core*(.42+.42*flow) + fib*(.10+.30*flow))*keep;
    D = mix(D,.12+.40*w,far)*dk;
    float q = clamp(par,0.,1.);
    D = D*mix(1.18,(.45+1.35*pow(zi,1.6))*(1.25-.75*q),uClose) + uClose*body*.42*pow(zi,2.)*(1.-.8*q);
    float k = clamp(y/max(w,.03),-1.,1.)*body*(1.-far);            // the two sides of a stream refract differently
    vec3 ink = exp(-D*2.1*(vec3(.93,.86,.80)+k*vec3(-.34,.02,.40)));
    ink = mix(ink, mix(vec3(1.),mint,clamp(body*.30+core*.85+fib*.3,0.,1.)), c.b*(1.-far*.6));
    ink = mix(ink, mix(vec3(1.),vec3(.86,.20,.02),clamp(body*.45+core*.95+fib*.4,0.,1.)), min(1.,warm*1.4));
    ink *= mix(vec3(1.),vec3(.05,.07,.08),c.a*clamp(body*.42+core*.6,0.,1.));
    res = vec4(mix(ink,vec3(1.),m.r*.82),1.);
  }
  res.a = edge*mix(1.,.55,m.r); return res;
}

// Open personal data: hot matter torn out of its stream. x: glow, y: halo.
vec2 ember(float r, vec2 pl, float fr){
  vec2 e = vec2(0.);
  float per=(uRout-uRin)/uRows, rho=(uRout-r)/per, psi=atan(pl.y,pl.x), fw=fr/UNIT, st=per/UNIT;
  float az = mod(psi-uSpin,TAU)/TAU*uCols;
  for(int i=0;i<uEmbers;i++){
    float d=uEmber[i].x, k=uEmber[i].y, heat=uEmber[i].z;
    float y = (rho-(d+.5))*st; if(abs(y)>9.) continue;
    float dx = az-(k+.5); dx -= uCols*floor(dx/uCols+.5);
    float reach_ = max(.5*TAU/uCols*r, 2.2), L = dx*TAU/uCols*r, t = L/reach_;
    if(abs(t)>1.25) continue;
    float env = smoothstep(-1.02,-.35,t)*smoothstep(1.02,.62,t);        // long tail, short head
    float sw = heat*env*(.5+.9*smoothstep(-.6,.5,t));
    float tt=uT*.22, turb = .62*sin(L*.46-tt*1.3)+.34*sin(L*.93+1.7+tt)+.07*sin(L*1.6-tt*1.7);
    float glow=0.;
    for(int j=0;j<13;j++){
      float fj=float(j), hj=h1(fj*3.1+1.), side=(fj-6.)/6.;
      float off = sw*(side*(.95+.18*sin(L*.8+fj)) + turb*(.30+.35*hj) + .13*sin(L*(.6+.4*hj)+fj*2.4-tt*2.));
      float kn = n2(vec2(L*(.55+.6*hj)-uT*(.35+.3*hj), fj*7.3)); kn = .10+2.3*kn*kn*kn;
      float s = mix(.050,.022,abs(side)), ss=max(s,fw*.55);
      glow += kn*(1.-.72*abs(side))*gs(y-off,ss)*min(1.,s/ss*1.1);
    }
    float mass = gs(y-turb*sw*.42,.16+sw*.55);
    e.x += heat*env*(glow*1.10 + mass*.30*(.35+1.1*n2(vec2(L*.6-uT*.3,y*1.6))));
    e.y += heat*exp(-y*y/7.)*smoothstep(-1.2,-.1,t)*smoothstep(1.25,.45,t);
  }
  return e*smoothstep(0.,.2,uReveal*1.12-rho/uRows);
}

// The corona is the fingerprint of the finished file: 64 rays for the 64 digits of its SHA-256.
float corona(float b, float al, float pw){
  float a = fract(.25-al/TAU)*64.; int i = min(63,int(a));
  float v = uRays[i>>2][i&3];
  float off = (fract(a)-.5)*TAU/64.*b, len = (.16+1.30*v)*uSeal;
  float t = (b-uRim-.40)/max(len,1e-3), w = .034, ww = max(w,pw*.62);
  return gs(off,ww)*min(1.,w/ww*1.15)*smoothstep(-.02,.05,t)*smoothstep(1.02,.72,t)*(1.-.45*clamp(t,0.,1.))*smoothstep(0.,.35,uSeal);
}

void main(){
  vec2 q = (vec2(gl_FragCoord.x,uH-gl_FragCoord.y)-uC)/uS; q.y=-q.y;
  float cr=cos(uRoll), sr=sin(uRoll); q = mat2(cr,-sr,sr,cr)*q;
  float b = length(q), al = atan(q.y,q.x), ci=cos(uInc), si=sin(uInc), ca=q.x/max(b,1e-5), sa=q.y/max(b,1e-5);
  float phi0 = atan(ci,-sa*si), pw = 1./uS;
  vec3 col = vec3(0.), ink = vec3(1.); float T = 1., T0 = 1.;
  for(int n=0;n<3;n++){
    float ph = phi0+float(n)*PI, u = reach(b,ph);
    if(u>.5||u<.012) break;
    float r = 1./u;
    // Finite differences, so lines stay clean where the angle jumps.
    float rb = 1./max(reach(b+.6*pw,ph),.01), dphi = .6*pw/max(b,.05);
    float ra = 1./max(reach(b,atan(ci,-sin(al+dphi)*si)+float(n)*PI),.01);
    float fr = max(length(vec2(rb-r,ra-r))/.6,1e-4);
    vec2 pl = vec2(sin(ph)*ca, sin(ph)*sa*ci-cos(ph)*si); pl/=max(length(pl),1e-5);
    if(r<uRout+5. && r>uRin-2.5){
      float g = clamp(sqrt(max(1.-3./r,.02))/max(1.+pow(r,-1.5)*b*ca*si,.3),.25,1.42);   // gravity and motion (Luminet 1979)
      vec4 d = disk(r,g,fr,pl); vec2 e = ember(r,pl,fr);
      float dim = n==0?1.:(n==1?.50:.22);
      if(uDay<.5){
        float back = n==0?1.:smoothstep(0.,pw*2.5,b-EDGE);
        col += T*dim*back*(d.rgb*d.a*(1.-clamp(e.x*.9+e.y*.35,0.,.95))+hot(e.x)*mix(1.,g,.3)*step(1e-3,e.x)+vec3(1.,.17,.03)*e.y*.085);
        T *= 1.-clamp(d.a*.985+e.x*.5,0.,1.);
      } else {
        vec3 k = mix(vec3(1.),d.rgb,d.a*dim);
        k = mix(k,vec3(1.),clamp(e.x*1.2+e.y*.5,0.,1.));
        float ex=clamp(e.x,0.,2.);
        k *= mix(vec3(1.),mix(vec3(1.,.40,.10),vec3(.84,.13,.0),smoothstep(.35,1.6,ex)),clamp(ex*1.7,0.,1.));
        k *= mix(vec3(1.),vec3(1.,.80,.68),e.y*.55);
        ink *= mix(vec3(1.),k,T);
        T *= 1.-clamp(d.a*.97+e.x*.5,0.,1.);
      }
    }
    if(n==0) T0=T;
  }
  float dc = b-EDGE;
  float ring = exp(-pow(dc/(pw*1.1+.010),2.))*.50;          // light that circled the mass before it escaped
  float veil = dc>0. ? exp(-dc*4.2)*.045 : exp(dc*14.)*.03;
  float ray = uSeal>.001 && b>uRim ? corona(b,al,pw) : 0.;
  if(uDay<.5){
    float gg = 1./(1.+.275*ca*si);
    col += T0*(ring+veil)*vec3(1.,.965,.92)*gg*gg + T0*ray*vec3(.96,.98,1.)*1.05;
    o = vec4(col, smoothstep(pw,-pw,dc)*T0);
  } else {
    float k = smoothstep(pw,-pw,dc), bb = clamp(b/EDGE,0.,1.);
    float dif = dot(vec3(q/EDGE,sqrt(max(0.,1.-bb*bb))),normalize(vec3(-.45,.62,.64)));
    float sh = .04+mix(.27,.17,uClose)*pow(bb,mix(6.,9.,uClose))+mix(.085,.03,uClose)*smoothstep(.85,-.45,dif);
    ink *= 1.-k*T0*sh*vec3(1.,.88,.79);
    ink *= 1.-T0*ring*vec3(.95,.95,.92);
    ink *= 1.-T*(dc>0.?exp(-dc*1.4)*.07:0.);
    ink *= 1.-T0*ray*vec3(.90,.86,.83);
    o = vec4(ink,0.);
  }
}`;

export const BLUR = `#version 300 es
precision highp float; uniform sampler2D uTex; uniform vec2 uD; uniform float uThr; out vec4 o;
void main(){
  vec2 t = 1./vec2(textureSize(uTex,0)); vec4 s=vec4(0.);
  if(uThr>0.){
    for(int i=0;i<4;i++) for(int j=0;j<4;j++) s+=texture(uTex,(gl_FragCoord.xy*4.+vec2(float(i),float(j))-1.5)*t);
    s/=16.; if(uThr<1.5) s.rgb=max(s.rgb-.42,0.); o=vec4(s.rgb,1.); return;
  }
  vec2 dir = uD.x>0.?vec2(t.x,0.):vec2(0.,t.y); float W=0.;
  for(int i=-14;i<=14;i++){ float x=float(i), w=exp(-x*x/72.)+.35*exp(-x*x/9.); s+=w*texture(uTex,gl_FragCoord.xy*t+dir*x); W+=w; }
  o=s/W;
}`;

export const COMPOSE = `#version 300 es
precision highp float; uniform sampler2D uTex, uBloom; uniform float uDay, uShow; uniform vec3 uBg; uniform vec2 uSize; out vec4 o;
float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
vec3 toS(vec3 c){ return mix(c*12.92,1.055*pow(max(c,0.),vec3(1./2.4))-.055,step(.0031308,c)); }
void main(){
  vec2 uv = gl_FragCoord.xy/uSize; vec4 s = texture(uTex,uv); vec3 bl = texture(uBloom,uv).rgb, c;
  if(uDay<.5){
    c = 1.-exp(-(s.rgb+bl*.55)*1.55);
    vec3 bg = uBg*(1.-s.a*.85);
    c = toS(bg*(1.-clamp(max(c.r,max(c.g,c.b)),0.,1.))+c);
  } else c = toS(uBg)*s.rgb*mix(vec3(1.),clamp(bl,0.,1.),.10);
  c = mix(toS(uBg),c,uShow);
  o = vec4(c+(h(gl_FragCoord.xy)-.5)/255.,1.);
}`;
