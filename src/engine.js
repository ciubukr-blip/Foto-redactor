// GPU image pipeline (WebGL2, half-float). Everything is non-destructive: an "edit" object describes the result.
'use strict';
const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler3D;
uniform sampler2D T; uniform vec2 sz; uniform vec2 org; uniform float s; uniform vec2 full; uniform mat3 A; uniform vec2 asp;
out vec4 O;
vec2 uv(){return gl_FragCoord.xy/sz;}
vec2 outPx(){return org+gl_FragCoord.xy/s;}          // position in the finished picture, full-res pixels
vec2 imgUv(){return (A*vec3(outPx(),1.)).xy;}        // position in the original picture, 0..1
float lum(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
vec3 toLin(vec3 c){c=max(c,0.);return mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(.04045,c));}
vec3 toEnc(vec3 c){c=max(c,0.);return mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c));}
float lf(float t){return t>.008856?pow(t,1./3.):7.787*t+16./116.;} float li(float t){return t>.2069?t*t*t:(t-16./116.)/7.787;}
vec3 lab(vec3 c){vec3 l=toLin(c);float x=lf(dot(l,vec3(.4124,.3576,.1805))/.9505),y=lf(dot(l,vec3(.2126,.7152,.0722))),z=lf(dot(l,vec3(.0193,.1192,.9505))/1.089);return vec3(1.16*y-.16,5.*(x-y),2.*(y-z));}
vec3 unlab(vec3 q){float y=(q.x+.16)/1.16,x=y+q.y/5.,z=y-q.z/2.;vec3 X=vec3(li(x)*.9505,li(y),li(z)*1.089);return toEnc(vec3(dot(X,vec3(3.2406,-1.5372,-.4986)),dot(X,vec3(-.9689,1.8758,.0415)),dot(X,vec3(.0557,-.2040,1.0570))));}
vec3 satu(vec3 c,float k){float l=lum(c);return l+(c-l)*k;}
vec3 contrast(vec3 c,float k){ // smooth, keeps black and white in place
  vec3 x=clamp(c,0.,1.);vec3 S=x*x*(3.-2.*x);vec3 F=x+(x-S)*1.;return k>=0.?mix(c,S+(S-x)*.35*k,k):mix(c,mix(F,vec3(.5),.35),-k);}
vec3 hueRot(vec3 c,float a){vec3 q=lab(c);float C=cos(a),S=sin(a);return unlab(vec3(q.x,q.y*C-q.z*S,q.y*S+q.z*C));}
`;
const FS = {
  down: `void main(){vec2 p=gl_FragCoord.xy*2.;vec2 e=vec2(textureSize(T,0));O=vec4(texture(T,p/e).rgb,1.);}`,
  copy: `void main(){O=texture(T,uv());}`,
  develop: `
uniform vec3 wb; uniform float expo,vig,dist,caR,caB,hiP,shP,briP,mid; uniform sampler2D G; uniform mat3 M; uniform vec2 vg; uniform sampler2D C; uniform sampler3D L; uniform int raw;
uniform int nSpot; uniform vec4 spot[48]; uniform vec2 spotO[48];
vec3 at(vec2 u,float k){return textureLod(T,u,0.).rgb;}
float curve(float v,int ch){float p=clamp((log2(max(v,1e-9))+13.)/16.*95.,0.,95.);int i=min(int(p),94);float f=p-float(i);return mix(texelFetch(C,ivec2(i,0),0).r,texelFetch(C,ivec2(i+1,0),0).r,f);}
vec2 warp(vec2 u,float k){vec2 d=(u-.5)*asp;float r=dot(d,d)*4./dot(asp,asp);return .5+(u-.5)*(1.+dist*r)*k/(1.+max(dist,0.));}
vec3 src(vec2 u){vec3 c=at(warp(u,1.),0.);if(caR!=0.)c.r=at(warp(u,1.+caR),0.).r;if(caB!=0.)c.b=at(warp(u,1.+caB),0.).b;return c;}
vec3 ring(vec2 c,float r){vec3 a=vec3(0.);for(int i=0;i<12;i++){float t=float(i)*.5236;a+=src(c+vec2(cos(t),sin(t))*r/asp);}return a/12.+1e-4;}
void main(){vec2 u=imgUv();vec3 c=src(u);
 for(int i=0;i<nSpot;i++){vec2 d=(u-spot[i].xy)*asp;float q=length(d)/spot[i].z;if(q<1.){vec3 k=ring(spot[i].xy,spot[i].z*1.05)/ring(spot[i].xy+spotO[i],spot[i].z*1.05);
   c=mix(c,src(u+spotO[i])*clamp(k,.2,5.),(1.-smoothstep(.65,1.,q))*spot[i].w);}}
 vec2 d=(u-.5)*asp;float r2=dot(d,d)*4./dot(asp,asp);
 vec3 g=mix(wb,vec3(max(wb.r,max(wb.g,wb.b))),smoothstep(.7,1.,min(c.r,min(c.g,c.b)))); // blown highlights stay neutral
 c*=g*expo*exp2(vig*1.2*r2); // 50 = the usual correction of Capture NX 2
 float l=max(c.g*.6+c.r*.3+c.b*.1,1e-6);
 if(hiP>0.||shP>0.){ // on sensor data: move whole areas up or down in stops, leaving the detail inside them alone
  vec2 ab=texture(G,warp(u,1.)).rg;vec3 o=at(warp(u,1.),0.);float b=ab.x*log2(max(o.g*.6+o.r*.3+o.b*.1,6e-5))+ab.y+log2(expo)-mid; // stops above mid-tone
  float d=clamp(log2(l)-mid-b,-2.,2.),up=max(b-.9,0.),dn=max(-b-.25,0.),wh=smoothstep(.6,2.2,b); // d: detail inside the area
  c*=exp2(-hiP*.42*up*up/(up+.5)+hiP*.55*d*wh+shP*.62*min(dn*dn/(dn+.7),3.6)+shP*.18*d*smoothstep(-.5,-3.,b));}
 if(briP!=0.){float e=log2(max(c.g*.6+c.r*.3+c.b*.1,1e-6))-mid;c*=exp2(briP*1.5*(1.-smoothstep(-.5,3.2,e)));} // mid-tones move, white stays
 if(raw==1){c=M*c*(1.+vg.x*r2+vg.y*r2*r2);vec3 e=vec3(curve(c.r,0),curve(c.g,1),curve(c.b,2));float n=float(textureSize(L,0).x);c=texture(L,(e*(n-1.)+.5)/n).rgb;}
 else c=min(toEnc(c),1.);
 O=vec4(c,1.);}`,
  tone: `uniform float con,bri,sat,hue;void main(){vec3 c=texture(T,uv()).rgb;if(bri!=0.)c=pow(max(c,0.),vec3(exp2(-bri)));if(con!=0.)c=contrast(c,con);if(hue!=0.)c=hueRot(c,hue);if(sat!=0.)c=satu(c,1.+sat);O=vec4(clamp(c,0.,1.),1.);}`,
  gaussM: `uniform vec2 dir;uniform float sig;void main(){vec2 p=1./sz;vec3 a=vec3(0.);float w=0.;int n=int(min(ceil(sig*3.),60.));for(int i=-n;i<=n;i++){float x=float(i);float g=exp(-x*x/(2.*sig*sig));vec2 u=uv()+dir*x*p;a+=g*texture(T,1.-abs(1.-mod(u,2.))).rgb;w+=g;}O=vec4(a/w,1.);}`, // mirrored at the borders
  zone: `void main(){vec3 c=clamp(texture(T,uv()).rgb,0.,1.);O=vec4(vec3(max(c.r,max(c.g,c.b))),1.);}`,
  quick: `uniform sampler2D B,Q;uniform vec3 ws,wh;uniform float satK,dk,qcon;vec3 q(float y,float b,float o){return texture(Q,vec2((clamp(b,0.,1.)*16.+.5)/17.,(clamp(y,0.,1.)*32.+.5+o)/66.)).rgb;}
float dark(float y){return y<.2?mix(.19,.15,y/.2):y<.3?mix(.15,.095,(y-.2)/.1):y<.4?mix(.095,.05,(y-.3)/.1):y<.5?mix(.05,.02,(y-.4)/.1):y<.6?mix(.02,0.,(y-.5)/.1):0.;}
void main(){vec3 c=clamp(texture(T,uv()).rgb,0.,1.);float y=dot(c,vec3(.299,.587,.114)),b=ws+wh==vec3(0.)?0.:texture(B,outPx()/full).r,z=y;z+=dot(q(z,b,0.),ws);z+=dot(q(z,b,33.),wh);float r=min(3.,(z+.004)/(y+.004)),k=(1.+(satK-1.)*(satK>1.?1.-smoothstep(.62,1.,y):1.))*pow(max(r,0.),r>1.?.4:1.)*(1.-dark(y)*dk);c=clamp(z+(c-y)*k,0.,1.);if(qcon>0.)c=max(.1*c,min(1.-.1*(1.-c),.5+(c-.5)*exp2(qcon)));O=vec4(c,1.);}`,
  curves: `uniform sampler2D C;float g(float v,int k){float p=clamp(v,0.,1.)*1023.;int i=min(int(p),1022);return mix(texelFetch(C,ivec2(i,0),0)[k],texelFetch(C,ivec2(i+1,0),0)[k],p-float(i));}
 void main(){vec3 c=texture(T,uv()).rgb;c=vec3(g(c.r,0),g(c.g,1),g(c.b,2));float l=lum(c),m=g(l,3);if(abs(m-l)>1e-4)c=l>1e-4?mix(c*m/l,c+m-l,smoothstep(.4,1.,m)):vec3(m);O=vec4(clamp(c,0.,1.),1.);}`,
  dlight: `uniform sampler2D B;uniform float sh,hi,sat;void main(){vec3 c=texture(T,uv()).rgb;float l=texture(B,outPx()/full).r;
 float g=exp2(-sh*1.5*(1.-smoothstep(0.,.65,l))+hi*1.3*smoothstep(.45,1.,l));float y=max(lum(c),1e-4),n=pow(y,g);vec3 k=c*(n/y);c=mix(k,c+n-y,.35);O=vec4(clamp(satu(c,1.+sat),0.,1.),1.);}`,
  lumOnly: `void main(){O=vec4(vec3(lum(texture(T,uv()).rgb)),1.);}`,
  gauss: `uniform vec2 dir;uniform float sig;void main(){vec2 p=1./sz;vec3 a=vec3(0.);float w=0.;int n=int(min(ceil(sig*2.5),60.));for(int i=-n;i<=n;i++){float x=float(i);float g=exp(-x*x/(2.*sig*sig));a+=g*texture(T,uv()+dir*x*p).rgb;w+=g;}O=vec4(a/w,1.);}`,
  camsharp: `uniform sampler2D B;uniform float amt,thr;float df(vec2 u){return lum(texture(T,u).rgb)-lum(texture(B,u).rgb);}
void main(){vec2 u=uv(),p=1./sz;float a=0.;for(int y=-1;y<2;y++)for(int x=-1;x<2;x++)a+=abs(df(u+vec2(x,y)*p));O=vec4(clamp(texture(T,u).rgb+df(u)*amt*smoothstep(thr*.5,thr+1e-4,a/9.),0.,1.),1.);}`, // judged on 3x3 pixels, so single noisy pixels do not stand out
  usm: `uniform sampler2D B;uniform float amt,thr;void main(){vec3 c=texture(T,uv()).rgb;float d=lum(c)-lum(texture(B,uv()).rgb);d*=smoothstep(thr*.5,thr+1e-4,abs(d));O=vec4(clamp(c+d*amt,0.,1.),1.);}`,
  highpass: `uniform sampler2D B;void main(){O=vec4(clamp(texture(T,uv()).rgb-texture(B,uv()).rgb+.5,0.,1.),1.);}`,
  nr: `uniform float stp,sl,sc;vec3 y(vec3 c){float l=lum(c);return vec3(l,c.r-l,c.b-l);}
 void main(){vec3 q=y(texture(T,uv()).rgb);vec2 aL=vec2(0.);vec3 aC=vec3(0.);float k[3];k[0]=.375;k[1]=.25;k[2]=.0625;
 for(int j=-2;j<=2;j++)for(int i=-2;i<=2;i++){vec3 p=y(texture(T,uv()+vec2(i,j)*stp/sz).rgb);float w=k[abs(i)]*k[abs(j)];float dl=p.x-q.x;vec2 dc=p.yz-q.yz;
  if(sl>0.){float a=w*exp(-dl*dl/(2.*sl*sl));aL+=vec2(p.x*a,a);}float b=w*exp(-dl*dl/(.02+sc*sc)-dot(dc,dc)/(2.*sc*sc+1e-6));aC+=vec3(p.yz*b,b);}
 float l=sl>0.?aL.x/aL.y:q.x;vec2 c=sc>0.?aC.xy/aC.z:q.yz;float r=l+c.x,b=l+c.y;O=vec4(r,(l-.2126*r-.0722*b)/.7152,b,1.);}`,
  hsl: `uniform vec3 band[8];uniform vec3 all;void main(){vec3 q=lab(texture(T,uv()).rgb);float C=length(q.yz),h=atan(q.z,q.y)/6.28318;h=fract(h);
 float c[8];c[0]=.095;c[1]=.17;c[2]=.27;c[3]=.38;c[4]=.55;c[5]=.76;c[6]=.86;c[7]=.965;vec3 a=vec3(0.);
 for(int i=0;i<8;i++){float d=0.;float lo=i>0?c[i-1]:c[7]-1.,hi=i<7?c[i+1]:c[0]+1.;float x=h;if(x-c[i]>.5)x-=1.;if(c[i]-x>.5)x+=1.;d=x<c[i]?1.-(c[i]-x)/(c[i]-lo):1.-(x-c[i])/(hi-c[i]);a+=band[i]*smoothstep(0.,1.,clamp(d,0.,1.));}
 float m=smoothstep(.01,.12,C);a=a*m+all;float t=(h+a.x*.12)*6.28318,K=C*max(0.,1.+a.y);O=vec4(clamp(unlab(vec3(q.x*(1.+a.z*.5),cos(t)*K,sin(t)*K)),0.,1.),1.);}`,
  balance: `uniform float bri,con;uniform vec3 rgb;void main(){vec3 c=texture(T,uv()).rgb;c=pow(max(c,0.),exp2(-(rgb*.8+bri)));O=vec4(clamp(contrast(c,con),0.,1.),1.);}`,
  boost: `uniform float amt,skin;void main(){vec3 c=texture(T,uv()).rgb;vec3 q=lab(c);float C=length(q.yz),h=atan(q.z,q.y);float sk=exp(-pow((h-.9)/.45,2.))*skin;float k=1.+amt*(1.-smoothstep(.1,.9,C))*(1.-sk*.85);O=vec4(clamp(unlab(vec3(q.x,q.yz*k)),0.,1.),1.);}`,
  satwarm: `uniform float sat,warm;void main(){vec3 c=satu(texture(T,uv()).rgb,1.+sat);vec3 q=lab(c);q.z+=warm*.18*smoothstep(0.,.3,q.x);q.y+=warm*.05;O=vec4(clamp(unlab(q),0.,1.),1.);}`,
  gain: `uniform vec3 lo,hi,gm;void main(){vec3 c=texture(T,uv()).rgb;O=vec4(pow(clamp((c-lo)/max(hi-lo,.02),0.,1.),gm),1.);}`,
  effect: `uniform int mode;uniform vec3 rgb;uniform float con;void main(){vec3 c=texture(T,uv()).rgb;vec3 w=vec3(.3,.59,.11)*(1.+rgb);if(mode==4){O=vec4(clamp(pow(c,exp2(-rgb)),0.,1.),1.);return;}float l=clamp(dot(c,w),0.,1.);l=contrast(vec3(l),con).x;
 vec3 t=mode==1?vec3(.80,1.,1.38):mode==2?vec3(1.5,1.,.66):vec3(1.);O=vec4(pow(vec3(l),t),1.);}`,
  bw: `uniform float hue,str,bri,con;void main(){vec3 c=texture(T,uv()).rgb;vec3 q=lab(c);float C=length(q.yz),h=atan(q.z,q.y);float l=lum(c)+C*str*.6*cos(h-hue);l=pow(clamp(l,0.,1.),exp2(-bri));O=vec4(clamp(contrast(vec3(l),con),0.,1.),1.);}`,
  crange: `uniform float hue,con,bri;void main(){vec3 q=lab(texture(T,uv()).rgb);float C=length(q.yz),h=atan(q.z,q.y);q.x=clamp(q.x*exp2(bri)+C*con*cos(h-hue)*.8,0.,1.);O=vec4(clamp(unlab(q),0.,1.),1.);}`,
  colorize: `uniform vec3 col;uniform float amt;void main(){vec3 c=texture(T,uv()).rgb;vec3 q=lab(c),k=lab(col);O=vec4(clamp(mix(c,unlab(vec3(q.x,k.yz*smoothstep(0.,.25,q.x)*(1.-smoothstep(.85,1.,q.x)))),amt),0.,1.),1.);}`,
  grain: `uniform float amt,size,colr;float h(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
 float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y)-.5;}
 void main(){vec3 c=texture(T,uv()).rgb;vec2 p=outPx()/size;float v=n(p)+n(p*2.03+7.)*.6;vec3 g=mix(vec3(v),vec3(v,n(p+91.)*1.6,n(p+177.)*1.6),colr);float l=lum(c);O=vec4(clamp(c+g*amt*(.35+l*(1.-l)*2.6)*min(1.,s*2.),0.,1.),1.);}`,
  points: `uniform int n,show;uniform vec4 P[32];uniform vec3 ref[32],bcs[32],rgb[32];uniform vec2 hw[32];
 vec3 near(){vec2 p=1.5/sz;vec2 u=uv();return (texture(T,u).rgb*2.+texture(T,u+vec2(p.x,0)).rgb+texture(T,u-vec2(p.x,0)).rgb+texture(T,u+vec2(0,p.y)).rgb+texture(T,u-vec2(0,p.y)).rgb)/6.;}
 void main(){vec3 c=texture(T,uv()).rgb,k=lab(near());vec2 u=imgUv();float W=0.,Z=0.;vec3 b=vec3(0.),r=vec3(0.);vec2 h=vec2(0.);
 for(int i=0;i<n;i++){vec2 d=(u-P[i].xy)*asp;float q=length(d)/P[i].z;vec3 e=k-ref[i];float D=dot(e*vec3(.8,1.6,1.6),e*vec3(.8,1.6,1.6));float w=exp(-q*q*q*2.)*exp(-D/.055);
  float v=w*w;W+=v;Z=max(Z,w);b+=v*bcs[i];r+=v*rgb[i];h+=v*hw[i];if(show==i){}}
 float t=Z/max(W,1e-6);b*=t;r*=t;h*=t;if(show>=0){float a=0.;vec2 d=(u-P[show].xy)*asp;float q=length(d)/P[show].z;vec3 e=(k-ref[show])*vec3(.8,1.6,1.6);float w=exp(-q*q*q*2.)*exp(-dot(e,e)/.055);O=vec4(vec3(W>1e-6?w*w*t:0.),1.);return;}
 c=pow(max(c,0.),exp2(-(r*1.2+b.x*1.6)));vec3 rf=vec3(.5);c=contrast(c,clamp(b.y,-1.,1.));c=satu(c,1.+b.z);if(h.x!=0.)c=hueRot(c,h.x*3.14159);if(h.y!=0.){vec3 q=lab(c);q.z+=h.y*.2;q.y+=h.y*.05;c=unlab(q);}O=vec4(clamp(c,0.,1.),1.);}`,
  redeye: `uniform int n;uniform vec4 P[32];void main(){vec3 c=texture(T,uv()).rgb;vec2 u=imgUv();for(int i=0;i<n;i++){float q=length((u-P[i].xy)*asp)/P[i].z;float m=(1.-smoothstep(.75,1.,q))*smoothstep(.06,.2,c.r-max(c.g,c.b));c=mix(c,vec3((c.g+c.b)*.5*(1.-P[i].w*.6)),m);}O=vec4(c,1.);}`,
  mask: `uniform sampler2D K;uniform int n,paint;uniform vec4 P[32];uniform vec3 ref[32];uniform float base;void main(){vec2 u=imgUv();float m=paint==1?texture(K,u).r:base;if(n>0){vec3 k=lab(texture(T,uv()).rgb);float W=0.,Z=0.,a=0.;for(int i=0;i<n;i++){float q=length((u-P[i].xy)*asp)/P[i].z;vec3 e=(k-ref[i])*vec3(.8,1.6,1.6);float w=exp(-q*q*q*2.)*exp(-dot(e,e)/.055);float v=w*w;W+=v;a+=v*P[i].w;Z=max(Z,w);}m=mix(m,a/max(W,1e-6),Z);}O=vec4(vec3(m),1.);}`,
  blend: `uniform sampler2D F,K;uniform float op;uniform int mode;
 vec3 sl(vec3 a,vec3 b){return mix(2.*a*b+a*a*(1.-2.*b),sqrt(a)*(2.*b-1.)+2.*a*(1.-b),step(.5,b));}
 void main(){vec3 a=texture(T,uv()).rgb,b=texture(F,uv()).rgb,r=b;
 if(mode==1)r=a*b;else if(mode==2)r=1.-(1.-a)*(1.-b);else if(mode==3)r=mix(2.*a*b,1.-2.*(1.-a)*(1.-b),step(.5,a));else if(mode==4)r=sl(a,b);else if(mode==5)r=max(a,b);else if(mode==6)r=min(a,b);
 else if(mode==7){vec3 p=lab(a),q=lab(b);r=unlab(vec3(q.x,p.yz));}else if(mode==8){vec3 p=lab(a),q=lab(b);r=unlab(vec3(p.x,q.yz));}
 O=vec4(mix(a,clamp(r,0.,1.),op*texture(K,uv()).r),1.);}`,
  final: `uniform sampler2D K;uniform int show;uniform int clip;uniform vec2 dt;uniform vec2 off;uniform vec2 dsz;uniform float fy;
 void main(){vec2 p=gl_FragCoord.xy-off;vec2 u=p/dsz;if(fy>0.)u.y=1.-u.y;vec3 c=texture(T,u).rgb;
 if(show>0){float m=texture(K,u).r;c=show==1?mix(c,vec3(.95,.1,.1),m*.6):vec3(m);}
 if(clip==1)c=vec3(step(.998,c.r),step(.998,c.g),step(.998,c.b));if(clip==2)c=vec3(step(.004,c.r),step(.004,c.g),step(.004,c.b));
 if(dt.y>0.){float l=lum(c);c=l<dt.x?vec3(0.):l>dt.y?vec3(1.):vec3(.5);}O=vec4(c,1.);}`,
};
const BLENDS = ['Normal', 'Multiply', 'Screen', 'Overlay', 'Soft Light', 'Lighten', 'Darken', 'Luminosity', 'Color'];
const rad = d => d * Math.PI / 180, cl = (x, a, b) => Math.min(b, Math.max(a, x));

// ---------- edits ----------
const newCurve = () => ({ pts: [[0, 0], [1, 1]], b: 0, w: 255, g: 1, ob: 0, ow: 255 });
const newEdit = (rot = 0) => ({
  cam: { on: true, look: 'camera', wb: { mode: 'recorded', t: 0, tint: 0 }, sharp: 0, con: 0, bri: 0, sat: 0, hue: 0, adl: 0 },
  qf: { on: true, curve: newCurve(), exp: 0, con: 0, hi: 0, sh: 0, sat: 0 },
  lens: { on: true, nrL: 0, nrC: 0, caR: 0, caB: 0, dist: 0, vig: 0 },
  geo: { rot, fh: false, fv: false, angle: 0, crop: [0, 0, 1, 1] }, steps: [],
});
const curveFn = c => { // monotone cubic through the points, with levels in/out
  const p = c.pts.slice().sort((a, b) => a[0] - b[0]), n = p.length, d = [], m = [];
  for (let i = 0; i < n - 1; i++) d.push((p[i + 1][1] - p[i][1]) / Math.max(1e-5, p[i + 1][0] - p[i][0]));
  for (let i = 0; i < n; i++) m.push(i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2);
  for (let i = 0; i < n - 1; i++) { if (d[i] === 0) { m[i] = m[i + 1] = 0; continue; } const a = m[i] / d[i], b = m[i + 1] / d[i], h = Math.hypot(a, b); if (h > 3) { m[i] = 3 * a / h * d[i]; m[i + 1] = 3 * b / h * d[i]; } }
  const f = x => { if (x <= p[0][0]) return p[0][1]; if (x >= p[n - 1][0]) return p[n - 1][1]; let i = 0; while (x > p[i + 1][0]) i++; const h = p[i + 1][0] - p[i][0], t = (x - p[i][0]) / h, t2 = t * t, t3 = t2 * t; return (2 * t3 - 3 * t2 + 1) * p[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * p[i + 1][1] + (t3 - t2) * h * m[i + 1]; };
  return x => { const v = cl((x * 255 - c.b) / Math.max(1, c.w - c.b), 0, 1) ** (1 / c.g); return cl(f(v), 0, 1) * (c.ow - c.ob) / 255 + c.ob / 255; };
};
const plainCurve = c => c.b === 0 && c.w === 255 && c.g === 1 && c.ob === 0 && c.ow === 255 && c.pts.length === 2 && c.pts[0][0] === 0 && c.pts[0][1] === 0 && c.pts[1][0] === 1 && c.pts[1][1] === 1;

// ---------- geometry ----------
const frameSize = (im, g) => g.rot % 2 ? [im.h, im.w] : [im.w, im.h];
const outSize = (im, g) => { const [w, h] = frameSize(im, g); return [Math.max(1, Math.round(w * g.crop[2])), Math.max(1, Math.round(h * g.crop[3]))]; };
const straightZoom = (w, h, a) => { const c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a)); return Math.max((w * c + h * s) / w, (w * s + h * c) / h); };
function outToUv(im, g, x, y) { // finished-picture pixel -> original 0..1
  const [w, h] = frameSize(im, g), a = rad(g.angle), z = straightZoom(w, h, a);
  const px = x + g.crop[0] * w - w / 2, py = y + g.crop[1] * h - h / 2;
  let X = (px * Math.cos(a) + py * Math.sin(a)) / z, Y = (-px * Math.sin(a) + py * Math.cos(a)) / z;
  if (g.fh) X = -X; if (g.fv) Y = -Y;
  for (let i = 0; i < g.rot; i++) [X, Y] = [Y, -X];
  return [X / im.w + .5, Y / im.h + .5];
}
function uvToOut(im, g, u, v) {
  let X = (u - .5) * im.w, Y = (v - .5) * im.h; for (let i = 0; i < g.rot; i++) [X, Y] = [-Y, X];
  if (g.fh) X = -X; if (g.fv) Y = -Y;
  const [w, h] = frameSize(im, g), a = rad(g.angle), z = straightZoom(w, h, a);
  return [(X * Math.cos(a) - Y * Math.sin(a)) * z + w / 2 - g.crop[0] * w, (X * Math.sin(a) + Y * Math.cos(a)) * z + h / 2 - g.crop[1] * h];
}

// ---------- white balance ----------
const XYZ2RGB = [3.2406, -1.5372, -.4986, -.9689, 1.8758, .0415, .0557, -.204, 1.057];
const whiteMul = (camXyz, T, tint) => {
  const m = 1000 / T; let x = T < 4000 ? -.2661239 * m ** 3 - .2343589 * m * m + .8776956 * m + .17991 : -3.0258469 * m ** 3 + 2.1070379 * m * m + .2226347 * m + .24039;
  let y = T < 2222 ? -1.1063814 * x ** 3 - 1.3481102 * x * x + 2.18555832 * x - .20219683 : T < 4000 ? -.9549476 * x ** 3 - 1.37418593 * x * x + 2.09137015 * x - .16748867 : 3.081758 * x ** 3 - 5.8733867 * x * x + 3.75112997 * x - .37001483;
  const X = [x / y, 1, (1 - x - y) / y], c = [0, 1, 2].map(k => camXyz[k * 3] * X[0] + camXyz[k * 3 + 1] * X[1] + camXyz[k * 3 + 2] * X[2]);
  const t = 2 ** (tint / 100); return [c[1] / c[0] * t, 1, c[1] / c[2] * t];
};
function estimateWb(camXyz, mul) { // colour temperature the camera used
  let best = [5500, 0, 1e9]; const r = mul[0] / mul[1], b = mul[2] / mul[1];
  for (let m = 60; m < 500; m += 1) { const T = 1e6 / m, q = whiteMul(camXyz, T, 0), e = Math.abs(Math.log2(r / b) - Math.log2(q[0] / q[2])); if (e < best[2]) best = [T, 50 * (Math.log2(r / q[0]) + Math.log2(b / q[2])), e]; }
  return { t: Math.round(best[0]), tint: Math.round(best[1]) };
}
// Capture NX 2 names the same light of a D700 a little differently: measured pairs in mired (NX 2, colour model here)
const NXK = [[166.7, 176], [210.9, 220], [285.7, 289]], bend = (v, a, b) => { const i = v < NXK[1][a] ? 0 : 1, p = NXK[i], q = NXK[i + 1]; return v <= NXK[0][a] ? v + NXK[0][b] - NXK[0][a] : v >= NXK[2][a] ? v + NXK[2][b] - NXK[2][a] : p[b] + (v - p[a]) / (q[a] - p[a]) * (q[b] - p[b]); };
const nxToModel = T => 1e6 / bend(1e6 / T, 0, 1), modelToNx = T => 1e6 / bend(1e6 / T, 1, 0), shownWb = im => { const w = im.wbR || im.wb0; return im.d700 ? { t: Math.round(modelToNx(w.t)), tint: w.tint } : w; };
const wbGain = (im, wb) => {
  if (wb.mode === 'recorded') { if (!im.wbR) return [1, 1, 1]; wb = im.wbR; } // the file was decoded with a white balance set in Capture NX 2 if (wb.mode === 'gray') return wb.gain || [1, 1, 1];
  if (wb.mode === 'auto') { const s = im.small; let a = [0, 0, 0], n = 0; for (let i = 0; i < s.w * s.h; i++) { const c = [s.d[i * 4], s.d[i * 4 + 1], s.d[i * 4 + 2]], M = Math.max(...c); if (M > .9 || M < .01) continue; for (let k = 0; k < 3; k++) a[k] += c[k]; n++; } return n ? [cl(a[1] / a[0], .4, 2.5), 1, cl(a[1] / a[2], .4, 2.5)] : [1, 1, 1]; }
  const p = whiteMul(im.camXyz, wb.k === 2 && im.d700 ? nxToModel(wb.t) : wb.t, wb.tint), q = whiteMul(im.camXyz, im.wb0.t, im.wb0.tint); return [p[0] / q[0], 1, p[2] / q[2]];
};

// ---------- enhancements: [key, label, min, max, step, default] ----------
const P = (k, l, a, b, s, d) => ({ k, l, a, b, s, d });
const ENH = {
  levels: { l: 'Levels & Curves', cat: 'Light', init: () => ({ ch: 'rgb', c: { rgb: newCurve(), r: newCurve(), g: newCurve(), b: newCurve(), l: newCurve() } }), run: (e, t, p) => e.curves(t, p.c) },
  conbri: { l: 'Contrast / Brightness', cat: 'Light', p: [P('con', 'Contrast', -100, 100, 1, 0), P('bri', 'Brightness', -100, 100, 1, 0)], run: (e, t, p) => e.pass('tone', t, { con: p.con / 100, bri: p.bri / 100, sat: 0, hue: 0 }) },
  autolev: { l: 'Auto Levels', cat: 'Light', p: [P('con', 'Correct contrast', 0, 100, 1, 100), P('cast', 'Correct color cast', 0, 100, 1, 50)], run: (e, t, p, id) => { const s = e.stat(id, t); return e.pass('gain', t, autoGain(s, p)); } },
  dlight: { l: 'D-Lighting', cat: 'Light', p: [P('sh', 'Shadow Adjustment', 0, 100, 1, 50), P('hi', 'Highlight Adjustment', 0, 100, 1, 0), P('sat', 'Color Boost', -50, 100, 1, 10)], run: (e, t, p, id) => e.pass('dlight', t, { B: e.blurMap(id, t), sh: p.sh / 100, hi: p.hi / 100, sat: p.sat / 100 }) },
  lch: { l: 'LCH', cat: 'Color', init: () => ({ band: 'all', v: Array.from({ length: 9 }, () => [0, 0, 0]) }), run: (e, t, p) => e.pass('hsl', t, { band: p.v.slice(1).flat().map(x => x / 100), all: p.v[0].map(x => x / 100) }) },
  colbal: { l: 'Color Balance', cat: 'Color', p: [P('bri', 'Brightness', -100, 100, 1, 0), P('con', 'Contrast', -100, 100, 1, 0), P('r', 'Red', -100, 100, 1, 0), P('g', 'Green', -100, 100, 1, 0), P('b', 'Blue', -100, 100, 1, 0)], run: (e, t, p) => e.pass('balance', t, { bri: p.bri / 100, con: p.con / 100, rgb: [p.r / 100, p.g / 100, p.b / 100] }) },
  boost: { l: 'Color Booster', cat: 'Color', p: [P('amt', 'Intensity', 0, 100, 1, 30), P('skin', 'Protect skin tones', 0, 100, 1, 70)], run: (e, t, p) => e.pass('boost', t, { amt: p.amt / 60, skin: p.skin / 100 }) },
  satwarm: { l: 'Saturation / Warmth', cat: 'Color', p: [P('sat', 'Saturation', -100, 100, 1, 0), P('warm', 'Warmth', -100, 100, 1, 0)], run: (e, t, p) => e.pass('satwarm', t, { sat: p.sat / 100, warm: p.warm / 100 }) },
  gauss: { l: 'Gaussian Blur', cat: 'Focus', p: [P('r', 'Radius', 0, 60, .5, 8)], pad: p => p.r * 2.6, run: (e, t, p) => e.blur(t, p.r) },
  highpass: { l: 'High Pass', cat: 'Focus', blend: 3, p: [P('r', 'Radius', .5, 60, .5, 5)], pad: p => p.r * 2.6, run: (e, t, p) => e.pass('highpass', t, { B: e.blur(t, p.r) }) },
  usm: { l: 'Unsharp Mask', cat: 'Focus', p: [P('amt', 'Intensity', 0, 300, 1, 60), P('r', 'Radius', .3, 50, .1, 1.2), P('thr', 'Threshold', 0, 50, 1, 2)], pad: p => p.r * 2.6, run: (e, t, p) => p.amt ? e.pass('usm', t, { B: e.blur(t, p.r), amt: p.amt / 100, thr: p.thr / 255 }) : t },
  nr: { l: 'Noise Reduction', cat: 'Focus', p: [P('l', 'Luminance', 0, 100, 1, 30), P('c', 'Color noise', 0, 100, 1, 50)], pad: () => 34, run: (e, t, p) => e.nr(t, p.l, p.c) },
  effect: { l: 'Photo Effects', cat: 'Filter', sel: ['mode', 'Effect', ['Black & White', 'Cyanotype', 'Sepia', 'Tinted neutral', 'Enhance photo'], 0], p: [P('r', 'Red', -100, 100, 1, 0), P('g', 'Green', -100, 100, 1, 0), P('b', 'Blue', -100, 100, 1, 0), P('con', 'Contrast', -100, 100, 1, 0)], run: (e, t, p) => e.pass('effect', t, { mode: +p.mode, rgb: [p.r / 100, p.g / 100, p.b / 100], con: p.con / 100 }) },
  grain: { l: 'Add Grain / Noise', cat: 'Filter', p: [P('amt', 'Grain', 0, 100, 1, 25), P('size', 'Size', 1, 12, .1, 2), P('colr', 'Color', 0, 100, 1, 0)], run: (e, t, p) => e.pass('grain', t, { amt: p.amt / 200, size: p.size, colr: p.colr / 100 }) },
  crange: { l: 'Contrast: Color Range', cat: 'Filter', p: [P('hue', 'Hue', 0, 360, 1, 40), P('con', 'Contrast', 0, 100, 1, 40), P('bri', 'Brightness', -100, 100, 1, 0)], run: (e, t, p) => e.pass('crange', t, { hue: rad(p.hue), con: p.con / 100, bri: p.bri / 100 }) },
  colorize: { l: 'Colorize', cat: 'Filter', color: ['col', '#c98a3a'], p: [P('amt', 'Intensity', 0, 100, 1, 60)], run: (e, t, p) => e.pass('colorize', t, { col: [1, 3, 5].map(i => parseInt(p.col.substr(i, 2), 16) / 255), amt: p.amt / 100 }) },
  bw: { l: 'Black and White Conversion', cat: 'Filter', p: [P('hue', 'Color filter hue', 0, 360, 1, 40), P('str', 'Filter strength', 0, 100, 1, 30), P('bri', 'Brightness', -100, 100, 1, 0), P('con', 'Contrast', -100, 100, 1, 10)], run: (e, t, p) => e.pass('bw', t, { hue: rad(p.hue), str: p.str / 100, bri: p.bri / 100, con: p.con / 100 }) },
  colorcp: { l: 'Color Control Point', cat: 'cp', init: () => ({ pts: [] }), run: (e, t, p, id) => p.pts.length ? e.pass('points', t, e.pointU(p.pts, e.refs(id, t, p.pts))) : t },
  levelcp: { l: 'Black / White / Neutral Point', cat: 'cp', init: () => ({ pts: [] }), run: (e, t, p, id) => p.pts.length ? e.pass('gain', t, pointGain(p.pts, e.refs(id, t, p.pts))) : t },
  redeye: { l: 'Red-Eye Control Point', cat: 'cp', init: () => ({ pts: [] }), run: (e, t, p) => p.pts.length ? e.pass('redeye', t, { n: p.pts.length, P: p.pts.flatMap(q => [q.x, q.y, q.size, 1]) }) : t },
  retouch: { l: 'Auto Retouch Brush', cat: 'cp', init: () => ({ spots: [] }), run: (e, t) => t },
};
const newEnh = k => { const E = ENH[k], p = E.init ? E.init() : {}; (E.p || []).forEach(q => p[q.k] = q.d); if (E.sel) p[E.sel[0]] = E.sel[3]; if (E.color) p[E.color[0]] = E.color[1]; return { type: k, on: true, p }; };
let _id = 0; const newStep = k => ({ id: Date.now().toString(36) + (_id++), on: true, enh: [newEnh(k)], op: 100, blend: ENH[k].blend || 0, sel: { base: 100, pts: [], layers: [], feather: 0 } });
function autoGain(s, p) { const a = p.con / 100, c = p.cast / 100, L = s.lo.reduce((x, y) => Math.min(x, y)), H = s.hi.reduce((x, y) => Math.max(x, y)); const f = (v, m) => (v * c + m * (1 - c)); return { lo: s.lo.map(v => f(v, L) * a), hi: s.hi.map(v => 1 - (1 - f(v, H)) * a), gm: [1, 1, 1] }; }
function pointGain(pts, refs) {
  let lo = [0, 0, 0], hi = [1, 1, 1], gm = [1, 1, 1];
  pts.forEach((q, i) => { if (q.kind === 'black') lo = refs[i].map(v => Math.min(.6, v)); if (q.kind === 'white') hi = refs[i].map(v => Math.max(.3, v)); });
  const n = pts.map((q, i) => q.kind === 'neutral' ? refs[i] : null).filter(Boolean);
  if (n.length) { const g = [0, 0, 0]; n.forEach(r => { const v = r.map((x, k) => cl((x - lo[k]) / Math.max(.02, hi[k] - lo[k]), .02, .98)), m = v[0] * .3 + v[1] * .59 + v[2] * .11; v.forEach((x, k) => g[k] += Math.log(m) / Math.log(x) / n.length); }); gm = g.map(x => cl(x, .3, 3)); }
  return { lo, hi, gm };
}

// sensor level (log2) that the current camera curve turns into a mid-tone
const midStop = im => { if (!im.P) return Math.log2(.18); return im.P.mid ??= Match.midStop(im.P.curve); };

class Engine {
  constructor(canvas) {
    const gl = this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    if (!gl) throw Error('WebGL2 is not available on this computer');
    if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) throw Error('Half-float rendering is not available');
    this.canvas = canvas; this.prog = {}; this.pool = []; this.live = []; this.masks = new Map(); this.max = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    gl.bindVertexArray(gl.createVertexArray()); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.disable(gl.BLEND);
  }
  program(n) {
    if (this.prog[n]) return this.prog[n]; const gl = this.gl, p = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, '#version 300 es\nvoid main(){gl_Position=vec4(vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.),0.,1.);}'], [gl.FRAGMENT_SHADER, HEAD + FS[n]]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw Error(n + ': ' + gl.getShaderInfoLog(h)); gl.attachShader(p, h); }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(n + ': ' + gl.getProgramInfoLog(p));
    const u = {}; for (let i = 0, k = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < k; i++) { const a = gl.getActiveUniform(p, i), nm = a.name.replace('[0]', ''); u[nm] = { l: gl.getUniformLocation(p, a.name), t: a.type }; }
    return this.prog[n] = { p, u };
  }
  tex(w, h, fmt = 'f') { // pooled render target
    const i = this.pool.findIndex(t => t.w === w && t.h === h && t.fmt === fmt); let t;
    if (i >= 0) t = this.pool.splice(i, 1)[0]; else {
      const gl = this.gl; t = { w, h, fmt, t: gl.createTexture(), f: gl.createFramebuffer() }; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t.t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, fmt === 'f' ? gl.RGBA16F : gl.RGBA8, w, h); this.filt(gl.LINEAR); gl.bindFramebuffer(gl.FRAMEBUFFER, t.f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.t, 0);
    }
    this.live.push(t); return t;
  }
  filt(f) { const gl = this.gl; for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, f], [gl.TEXTURE_MAG_FILTER, f], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); }
  keep(t) { this.live = this.live.filter(x => x !== t); return t; }
  kill(t) { if (!t) return; this.gl.deleteTexture(t.t); if (t.f) this.gl.deleteFramebuffer(t.f); }
  recycle(except = []) { for (const t of this.live) if (!except.includes(t)) this.pool.push(t); this.live = this.live.filter(t => except.includes(t)); while (this.pool.length > 14) this.kill(this.pool.shift()); }
  draw(n, u, target, vp) {
    const gl = this.gl, { p, u: U } = this.program(n); gl.useProgram(p); let unit = 0;
    const all = { ...this.reg, ...u };
    for (const k in U) {
      const v = all[k], { l, t } = U[k]; if (v === undefined) continue;
      if (t === gl.SAMPLER_2D || t === gl.SAMPLER_3D) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(t === gl.SAMPLER_3D ? gl.TEXTURE_3D : gl.TEXTURE_2D, v.t); gl.uniform1i(l, unit++); }
      else if (t === gl.INT) gl.uniform1i(l, v); else if (t === gl.FLOAT) gl.uniform1f(l, v); else if (t === gl.FLOAT_VEC2) gl.uniform2fv(l, v); else if (t === gl.FLOAT_VEC3) gl.uniform3fv(l, v); else if (t === gl.FLOAT_VEC4) gl.uniform4fv(l, v); else if (t === gl.FLOAT_MAT3) gl.uniformMatrix3fv(l, true, v);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.f : null); gl.viewport(...(vp || [0, 0, target.w, target.h])); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  pass(n, t, u) { const o = this.tex(t.w, t.h); this.draw(n, { T: t, sz: [t.w, t.h], ...u }, o); return o; }

  // ---- loading ----
  upload(src) { // {w,h,half:Uint16Array RGB} or {w,h,bitmap}
    const gl = this.gl; if (Math.max(src.w, src.h) > this.max) throw Error(`Image is larger than this graphics card supports (${this.max} px)`);
    const t = { w: src.w, h: src.h, t: gl.createTexture() }; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t.t);
    if (src.half) { gl.pixelStorei(gl.UNPACK_ALIGNMENT, 2); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB16F, src.w, src.h, 0, gl.RGB, gl.HALF_FLOAT, src.half); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); }
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, src.bitmap);
    this.filt(gl.LINEAR); const im = { w: src.w, h: src.h, lv: [t], raw: !!src.half };
    while (Math.max(t.w, t.h) >> im.lv.length > 400) { const a = im.lv[im.lv.length - 1], b = this.tex(Math.ceil(a.w / 2), Math.ceil(a.h / 2)); this.draw('down', { T: a, sz: [b.w, b.h] }, b); im.lv.push(this.keep(b)); }
    const q = im.lv[im.lv.length - 1], d = new Float32Array(q.w * q.h * 4); if (!q.f) { q.f = gl.createFramebuffer(); const c = this.tex(q.w, q.h); this.draw('copy', { T: q, sz: [q.w, q.h] }, c); this.read(c, d); } else this.read(q, d);
    im.small = { w: q.w, h: q.h, d }; const e = gl.getError(); if (e) { this.free(im); throw Error('Not enough graphics memory (GL ' + e + ')'); } this.recycle(); return im;
  }
  read(t, d) { const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, t.f); gl.readPixels(0, 0, t.w, t.h, gl.RGBA, d instanceof Float32Array ? gl.FLOAT : gl.UNSIGNED_BYTE, d); return d; }
  setProfile(im, P) {
    const gl = this.gl; if (im.curve) { this.kill(im.curve); this.kill(im.lut); }
    im.P = P; im.curve = this.data(P.curve, 1); im.lut = { t: gl.createTexture() }; gl.bindTexture(gl.TEXTURE_3D, im.lut.t);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA16F, P.size, P.size, P.size, 0, gl.RGBA, gl.FLOAT, P.lut);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_3D, k, v);
  }
  areas(im) { // edge-aware map of light and dark areas, as a texture
    if (im.area) return im.area; const { w, h } = im.small, out = Match.areas(im.small);
    const gl = this.gl, t = { t: gl.createTexture() }; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t.t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.FLOAT, out); this.filt(gl.LINEAR); return im.area = t;
  }
  data(a, ch) { const gl = this.gl, t = { t: gl.createTexture() }; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t.t); gl.texImage2D(gl.TEXTURE_2D, 0, ch === 1 ? gl.R32F : gl.RGBA32F, a.length / ch, 1, 0, ch === 1 ? gl.RED : gl.RGBA, gl.FLOAT, a); this.filt(gl.NEAREST); return t; }
  free(im) { if (!im) return; im.lv.forEach(t => this.kill(t)); this.kill(im.curve); this.kill(im.lut); this.kill(im.area); im.area = null; im.lv = []; }

  // ---- helpers used by enhancements ----
  curves(t, c) {
    const key = JSON.stringify(c); this.cc ||= new Map(); let x = this.cc.get(key);
    if (!x) { const m = curveFn(c.rgb), f = ['r', 'g', 'b', 'l'].map(k => c[k] && !plainCurve(c[k]) ? curveFn(c[k]) : v => v), a = new Float32Array(4096); for (let i = 0; i < 1024; i++) { const v = i / 1023; for (let k = 0; k < 4; k++) a[i * 4 + k] = k < 3 ? f[k](m(v)) : f[3](v); } x = this.data(a, 4); this.cc.set(key, x); if (this.cc.size > 24) { const k = this.cc.keys().next().value; this.kill(this.cc.get(k)); this.cc.delete(k); } }
    return this.pass('curves', t, { C: x });
  }
  blur(t, r) { // radius in full-resolution pixels
    let sig = r * this.reg.s; if (sig < .15) return t; let a = t, k = 1; while (sig / k > 12) k *= 2;
    if (k > 1) { a = this.tex(Math.ceil(t.w / k), Math.ceil(t.h / k)); this.draw('copy', { T: t, sz: [a.w, a.h] }, a); sig /= k; }
    return this.pass('gauss', this.pass('gauss', a, { dir: [1, 0], sig }), { dir: [0, 1], sig });
  }
  nr(t, l, c) { const s = this.reg.s; for (let st = 1; st <= 8; st *= 2) { const p = st * s; if (p < .6 || (!l && !c)) continue; t = this.pass('nr', t, { stp: p, sl: l / 100 * .12 / Math.sqrt(st), sc: c / 100 * .22 }); } return t; }
  blurMap(id, t) { if (!this.proxy) return this.aux.get(id + 'map') || t; let m = this.tex(160, Math.max(8, Math.round(160 * t.h / t.w))); this.draw('lumOnly', { T: this.blur(t, 6 / this.reg.s), sz: [m.w, m.h] }, m); for (const d of [[1, 0], [0, 1]]) m = this.pass('gauss', m, { dir: d, sig: 7 }); this.aux.set(id + 'map', this.keep(m)); return m; }
  zoneMap(t) { // brightness of the surroundings for Quick Fix, always taken from the whole picture
    if (!this.proxy) return this.aux.get('quickmap') || t; const k = 160 / Math.max(t.w, t.h); let m = this.tex(Math.max(8, Math.round(t.w * k)), Math.max(8, Math.round(t.h * k))); this.draw('copy', { T: this.blur(this.pass('zone', t, {}), .5 / k / this.reg.s), sz: [m.w, m.h] }, m);
    const sig = QuickFix.RADIUS * Math.max(this.im.w, this.im.h) / Math.max(...this.reg.full) * 160; for (const d of [[1, 0], [0, 1]]) for (let i = 0, n = Math.ceil((sig / 19) ** 2); i < n; i++) m = this.pass('gaussM', m, { dir: d, sig: sig / Math.sqrt(n) }); this.aux.set('quickmap', this.keep(m)); return m;
  }
  stat(id, t) { if (this.proxy) { const d = this.read(t, new Float32Array(t.w * t.h * 4)), h = [0, 1, 2].map(() => new Uint32Array(256)), n = t.w * t.h; for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) h[k][cl(d[i * 4 + k] * 255 | 0, 0, 255)]++; const q = (a, f) => { let c = 0, i = 0; while (i < 255 && (c += a[i]) < n * f) i++; return i / 255; }; this.aux.set(id + 'st', { lo: h.map(a => q(a, .003)), hi: h.map(a => q(a, .997)) }); } return this.aux.get(id + 'st'); }
  refs(id, t, pts) { // colour under each control point, from the step's own input
    if (this.proxy) { const gl = this.gl, d = new Float32Array(4 * 9); gl.bindFramebuffer(gl.FRAMEBUFFER, t.f); this.aux.set(id + 'ref', pts.map(q => { const o = uvToOut(this.im, this.edit.geo, q.x, q.y), X = cl(Math.round(o[0] * this.reg.s) - 1, 0, t.w - 3), Y = cl(Math.round(o[1] * this.reg.s) - 1, 0, t.h - 3); gl.readPixels(X, Y, 3, 3, gl.RGBA, gl.FLOAT, d); return [0, 1, 2].map(k => { let v = 0; for (let i = 0; i < 9; i++) v += d[i * 4 + k]; return v / 9; }); })); }
    return this.aux.get(id + 'ref') || pts.map(() => [.5, .5, .5]);
  }
  pointU(pts, refs) { const L = refs.flatMap(r => jsLab(r)), z = q => q.protect ? 0 : 1; return { n: pts.length, show: -1, P: pts.flatMap(q => [q.x, q.y, q.size, 1]), ref: L, bcs: pts.flatMap(q => [q.B * z(q), q.C * z(q), q.S * z(q)].map(v => v / 100)), rgb: pts.flatMap(q => [q.R * z(q), q.G * z(q), q.Bl * z(q)].map(v => v / 100)), hw: pts.flatMap(q => [q.H * z(q) / 180, q.W * z(q) / 100]) }; }
  maskTex(step) { // painted selection, stored in original-image coordinates
    const S = step.sel; if (!S.layers.length) return null; const key = JSON.stringify([S.base, S.feather, S.layers]); let m = this.masks.get(step.id); if (m && m.key === key && m.im === this.im) return m;
    const k = 1536 / Math.max(this.im.w, this.im.h), w = Math.round(this.im.w * k), h = Math.round(this.im.h * k), L = Math.max(w, h), c = new OffscreenCanvas(w, h), x = c.getContext('2d');
    x.fillStyle = `rgb(${Array(3).fill(Math.round(S.base * 2.55))})`; x.fillRect(0, 0, w, h); x.lineCap = x.lineJoin = 'round';
    for (const l of S.layers) {
      const col = l.add ? '255,255,255' : '0,0,0'; x.globalAlpha = (l.op ?? 100) / 100; x.fillStyle = x.strokeStyle = `rgb(${col})`; x.filter = 'none'; const p = l.pts.map(q => [q[0] * w, q[1] * h]);
      if (l.k === 'brush') { const r = l.size * L; const b = r * (1 - l.hard / 100) * .6; if (b > .4) x.filter = `blur(${b}px)`; x.lineWidth = Math.max(1, 2 * r - b); x.beginPath(); p.forEach((q, i) => i ? x.lineTo(...q) : x.moveTo(...q)); if (p.length === 1) x.lineTo(p[0][0] + .01, p[0][1]); x.stroke(); }
      if (l.k === 'poly') { x.beginPath(); p.forEach((q, i) => i ? x.lineTo(...q) : x.moveTo(...q)); x.closePath(); x.fill(); }
      if (l.k === 'fill') x.fillRect(0, 0, w, h);
      if (l.k === 'linear' || l.k === 'radial') { const [a, b] = p, g = l.k === 'linear' ? x.createLinearGradient(...a, ...b) : x.createRadialGradient(...a, 0, ...a, Math.max(1, Math.hypot(b[0] - a[0], b[1] - a[1]))); g.addColorStop(0, `rgba(${col},1)`); g.addColorStop(1, `rgba(${col},0)`); x.fillStyle = g; x.fillRect(0, 0, w, h); }
    }
    let out = c; if (S.feather > 0) { out = new OffscreenCanvas(w, h); const y = out.getContext('2d'); y.filter = `blur(${S.feather / 100 * L * .06}px)`; y.drawImage(c, 0, 0); }
    if (m) this.kill(m); const gl = this.gl; m = { t: gl.createTexture(), key, im: this.im }; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, m.t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, out); this.filt(gl.LINEAR); this.masks.set(step.id, m); return m;
  }

  // ---- the pipeline, for one region of the finished picture ----
  run(x, y, w, h, s) {
    const { im, edit: E } = this, g = E.geo, full = outSize(im, g), W = Math.max(1, Math.round(w * s)), H = Math.max(1, Math.round(h * s));
    const o = outToUv(im, g, 0, 0), a = outToUv(im, g, 1000, 0), b = outToUv(im, g, 0, 1000), L = Math.max(im.w, im.h);
    this.reg = { org: [x, y], s, full, asp: [im.w / L, im.h / L], A: [(a[0] - o[0]) / 1000, (b[0] - o[0]) / 1000, o[0], (a[1] - o[1]) / 1000, (b[1] - o[1]) / 1000, o[1], 0, 0, 1] };
    const src = im.lv[cl(Math.floor(Math.log2(1 / s) + .01), 0, im.lv.length - 1)], cam = E.cam.on ? E.cam : newEdit().cam, q = E.qf.on ? E.qf : newEdit().qf, l = E.lens.on ? E.lens : newEdit().lens;
    const spots = E.steps.filter(t => t.on).flatMap(t => t.enh.filter(e => e.on && e.type === 'retouch').flatMap(e => e.p.spots)).slice(-48);
    let t = this.tex(W, H); const N = cam.look === 'camera' ? null : im.neutral;
    this.draw('develop', { T: src, sz: [W, H], wb: wbGain(im, cam.wb), expo: 2 ** q.exp, vig: l.vig / 100, dist: l.dist / 400, caR: l.caR / 20000, caB: l.caB / 20000, hiP: cam.adl / 250, shP: cam.adl / 160, briP: cam.bri / 100, mid: midStop(im), G: cam.adl ? this.areas(im) : src, raw: im.raw ? 1 : 0, M: im.P ? im.P.M : [1, 0, 0, 0, 1, 0, 0, 0, 1], vg: im.P ? im.P.vg : [0, 0], C: im.curve || src, L: im.lut || this.nul3(), nSpot: spots.length, spot: spots.length ? spots.flatMap(p => [p.x, p.y, p.r, 1]) : undefined, spotO: spots.length ? spots.flatMap(p => [p.dx, p.dy]) : undefined }, t);
    if (l.nrL || l.nrC) t = this.nr(t, l.nrL, l.nrC);
    const own = im.raw && im.sharp && cam.look === 'camera' ? im.sharp.amt * (1 + Math.min(0, cam.sharp) / 100) : 0; if (own > .02) t = this.pass('camsharp', t, { B: this.blur(t, im.sharp.r), amt: own, thr: im.sharp.thr || .008 }); // the camera's own sharpening, as found in its JPEG
    if (cam.con || cam.sat || cam.hue) t = this.pass('tone', t, { con: cam.con / 100, bri: 0, sat: cam.sat / 100, hue: rad(cam.hue) });
    if (cam.sharp > 0) t = this.pass('usm', t, { B: this.blur(t, 1), amt: cam.sharp / 60, thr: .004 });
    if (q.hi || q.sh || q.sat || q.con > 0) { const z = q.hi || q.sh, wt = QuickFix.weights(q.sh / 100, q.hi / 100); if (!this.qt) { const x = QuickFix.texture(), gl = this.gl; this.qt = { t: gl.createTexture() }; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.qt.t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, x.w, x.h, 0, gl.RGBA, gl.FLOAT, x.d); this.filt(gl.LINEAR); }
      t = this.pass('quick', t, { B: z ? this.zoneMap(t) : t, Q: this.qt, ws: wt.slice(0, 3), wh: wt.slice(3, 6), dk: wt[6], qcon: Math.max(0, q.con / 100), satK: QuickFix.satK(q.sat / 100) }); }
    if (q.con < 0) t = this.pass('tone', t, { con: q.con / 100, bri: 0, sat: 0, hue: 0 });
    if (!plainCurve(q.curve)) t = this.curves(t, { rgb: q.curve });
    this.shown = null;
    for (const st of E.steps) {
      if (!st.on) continue; const inp = t; let r = t;
      st.enh.forEach((e, i) => { if (e.on) r = ENH[e.type].run(this, r, e.p, st.id + i); });
      const S = st.sel, painted = this.maskTex(st), sel = painted || S.pts.length || S.base < 100, view = this.showStep === st.id;
      let K = null; if (sel || view) { const rf = S.pts.length ? this.refs(st.id + 'sel', inp, S.pts).flatMap(jsLab) : undefined; K = this.pass('mask', inp, { K: painted || inp, paint: painted ? 1 : 0, n: S.pts.length, base: S.base / 100, ref: rf, P: S.pts.length ? S.pts.flatMap(p => [p.x, p.y, p.size, p.op / 100]) : undefined }); }
      if (view) { const c = st.enh.findIndex(e => e.type === 'colorcp'); this.shown = K; if (c >= 0 && this.showPoint >= 0 && this.showPoint < st.enh[c].p.pts.length) { const u = this.pointU(st.enh[c].p.pts, this.refs(st.id + c, inp, st.enh[c].p.pts)); this.shown = this.pass('points', inp, { ...u, show: this.showPoint }); } }
      if (r !== inp && (sel || st.op < 100 || st.blend)) { if (!K) { K = this.tex(4, 4); this.draw('mask', { T: inp, K: inp, sz: [4, 4], n: 0, paint: 0, base: 1 }, K); } r = this.pass('blend', inp, { F: r, K, op: st.op / 100, mode: st.blend }); }
      t = r;
    }
    return t;
  }
  nul3() { if (!this.n3) { const gl = this.gl; this.n3 = { t: gl.createTexture() }; gl.bindTexture(gl.TEXTURE_3D, this.n3.t); gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, 1, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); } return this.n3; }
  pad(E) { let p = 8; if (E.lens.nrL || E.lens.nrC) p += 34; for (const s of E.steps) if (s.on) for (const e of s.enh) if (e.on && ENH[e.type].pad) p += ENH[e.type].pad(e.p); return Math.ceil(p); }
  // small full-frame render: histogram, control-point colours, local-light maps
  measure(im, edit) {
    this.im = im; this.edit = edit; this.aux ||= new Map(); for (const [k, v] of this.aux) if (k.endsWith('map')) this.pool.push(v); this.aux.clear();
    const [w, h] = outSize(im, edit.geo), s = Math.min(1, 640 / Math.max(w, h)); this.proxy = true; const t = this.run(0, 0, w, h, s); this.proxy = false;
    const o = this.tex(t.w, t.h, 'b'); this.draw('final', { T: t, sz: [o.w, o.h], show: 0, clip: 0, dt: [0, 0], off: [0, 0], dsz: [o.w, o.h], fy: 0 }, o); const d = this.read(o, new Uint8Array(o.w * o.h * 4)); this.recycle(); return { d, w: o.w, h: o.h };
  }
  // draw to the visible canvas. view: {z: canvas px per picture px, x,y: picture position of canvas centre}
  view(im, edit, v, opt = {}) {
    const gl = this.gl, C = this.canvas; this.im = im; this.edit = edit; this.showStep = opt.showStep; this.showPoint = opt.showPoint ?? -1;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, C.width, C.height); const b = opt.bg ?? .42; gl.clearColor(b, b, b, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    const [w, h] = outSize(im, edit.geo), s = Math.min(1, v.z), p = this.pad(edit), X = C.width / 2 - v.x * v.z, Y = C.height / 2 - v.y * v.z;
    const x0 = Math.max(0, Math.floor(-X / v.z) - p), y0 = Math.max(0, Math.floor(-Y / v.z) - p), x1 = Math.min(w, Math.ceil((C.width - X) / v.z) + p), y1 = Math.min(h, Math.ceil((C.height - Y) / v.z) + p); if (x1 <= x0 || y1 <= y0) return;
    const t = this.run(x0, y0, x1 - x0, y1 - y0, s), dx = X + x0 * v.z, dy = Y + y0 * v.z, dw = (x1 - x0) * v.z, dh = (y1 - y0) * v.z;
    if (v.z > 1.99) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t.t); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); }
    gl.enable(gl.SCISSOR_TEST); const sx = Math.max(0, Math.round(dx)), sy = Math.max(0, Math.round(C.height - dy - dh)); gl.scissor(sx, sy, Math.max(0, Math.min(C.width, Math.round(dx + dw)) - sx), Math.max(0, Math.min(C.height, Math.round(C.height - dy)) - sy));
    this.draw('final', { T: t, K: this.shown || t, show: this.shown ? (opt.maskMode || 2) : 0, clip: opt.clip || 0, dt: opt.dt || [0, 0], off: [dx, C.height - dy - dh], dsz: [dw, dh], fy: 1 }, null, [0, 0, C.width, C.height]); gl.disable(gl.SCISSOR_TEST);
    if (v.z > 1.99) gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); this.recycle();
  }
  // full quality export in tiles. deep=true -> Uint16 RGB, otherwise RGBA8
  async export(im, edit, scale, deep, progress) {
    this.showStep = null; this.measure(im, edit); const [w, h] = outSize(im, edit.geo), W = Math.max(1, Math.round(w * scale)), H = Math.max(1, Math.round(h * scale)), s = scale, pad = Math.ceil(this.pad(edit) * s), TS = 1536;
    const out = deep ? new Uint16Array(W * H * 3) : new Uint8ClampedArray(W * H * 4); let n = 0; const tot = Math.ceil(W / TS) * Math.ceil(H / TS);
    for (let ty = 0; ty < H; ty += TS) for (let tx = 0; tx < W; tx += TS) {
      const ax = Math.max(0, tx - pad), ay = Math.max(0, ty - pad), bx = Math.min(W, tx + TS + pad), by = Math.min(H, ty + TS + pad), tw = bx - ax, th = by - ay, cw = Math.min(TS, W - tx), ch = Math.min(TS, H - ty);
      this.im = im; this.edit = edit; const t = this.run(ax / s, ay / s, tw / s, th / s, s), gl = this.gl;
      if (deep) { const d = this.read(t, new Float32Array(t.w * t.h * 4)); for (let y = 0; y < ch; y++) for (let x = 0, i = ((y + ty - ay) * t.w + tx - ax) * 4, o = ((y + ty) * W + tx) * 3; x < cw; x++, i += 4, o += 3) for (let k = 0; k < 3; k++) out[o + k] = cl(d[i + k], 0, 1) * 65535 + .5; }
      else { const o = this.tex(t.w, t.h, 'b'); this.draw('final', { T: t, show: 0, clip: 0, dt: [0, 0], off: [0, 0], dsz: [o.w, o.h], fy: 0 }, o); const d = this.read(o, new Uint8Array(o.w * o.h * 4)); for (let y = 0; y < ch; y++) out.set(d.subarray(((y + ty - ay) * o.w + tx - ax) * 4, ((y + ty - ay) * o.w + tx - ax + cw) * 4), ((y + ty) * W + tx) * 4); }
      this.recycle(); const e = gl.getError(); if (e) throw Error('Graphics error ' + e + ' during export'); progress?.(++n / tot); await new Promise(r => setTimeout(r));
    }
    return { d: out, w: W, h: H };
  }
}
const jsLab = c => { const l = c.map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4), f = t => t > .008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116, x = f((.4124 * l[0] + .3576 * l[1] + .1805 * l[2]) / .9505), y = f(.2126 * l[0] + .7152 * l[1] + .0722 * l[2]), z = f((.0193 * l[0] + .1192 * l[1] + .9505 * l[2]) / 1.089); return [1.16 * y - .16, 5 * (x - y), 2 * (y - z)]; };
