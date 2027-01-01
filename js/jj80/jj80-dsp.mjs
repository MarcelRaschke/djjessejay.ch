// JJ-80 DSP. Dieselbe Datei dient als AudioWorklet-Modul und als Import (Tests, Offline-Render).
const T=x=>.001*Math.pow(10000,x/100), clamp=(x,a,b)=>x<a?a:x>b?b:x, B=16;
const blep=(p,d)=>p<d?(p/=d,p+p-p*p-1):p>1-d?(p=(p-1)/d,p*p+p+p+1):0;
export class Synth{
 constructor(sr){this.sr=sr;this.P=[new Float64Array(48),new Float64Array(48)];this.mode=0;this.part=0;this.tune=0;this.uni=0;this.arp=0;this.bpm=122;this.latch=0;this.split=60;this.t=0;
  this.lfo=[0,1].map(()=>({p:0,r:0,v:0}));this.held=[];this.down=new Set();this.offs=[];
  this.clk={t:0,beat:0,run:1,ext:0};this.step=-1;this.last=0;
  this.v=Array.from({length:8},(_,i)=>({i,n:60,ve:1,l:0,g:0,st:0,age:0,e1:0,s1:0,e2:0,s2:0,p1:i*.13%1,p2:i*.29%1,o2:0,f:[0,0,0,0],h:0,G:.1,d:((i*37%11)/10-.5)*5,det:0,pan:.5+((i%2)?1:-1)*(.06+.03*i)}))}
 msg(m){const k=m[0];
  if(k==='p')this.P[m[1]][m[2]]=m[3];else if(k==='all'){this.P[0].set(m[1]);this.P[1].set(m[2])}
  else if(k==='on')this.on(m[1],m[2]);else if(k==='off')this.off(m[1]);
  else if(k==='set'){this[m[1]]=m[2];if(m[1]==='arp'||m[1]==='mode'||m[1]==='uni'||(m[1]==='latch'&&!m[2]))this.panic(m[1]!=='latch'&&this.latch)}
  else if(k==='chord'){this.panic();this.held=m[1].slice();this.restart();if(!this.arp)this.held.forEach(n=>this.start(n,.85))}
  else if(k==='sync')this.sync(m[1]);
  else if(k==='free'){this.clk={t:this.t,beat:0,run:1,ext:0};this.step=-1}
  else if(k==='panic')this.panic()}
 /** Takt: Position in Viertelnoten an Frame f */
 pos(f){return this.clk.beat+(f-this.clk.t)*this.bpm/60/this.sr}
 restart(){if(!this.clk.ext){this.clk.t=this.t;this.clk.beat=0;this.step=-1}}
 sync({bpm,beat,frame,playing}){if(bpm>0)this.bpm=bpm;const was=this.clk;this.clk={t:frame??this.t,beat,run:playing?1:0,ext:1};
  const s=Math.floor(this.pos(this.t)*4+1e-6);
  // erster Sync, Start nach Pause oder Sprung im Track: ab dem nächsten Sechzehntel neu einrasten; Jitter von einem Schritt ignorieren
  if(!was.ext||(!was.run&&playing)||Math.abs(s-this.step)>1)this.step=Math.abs(this.pos(this.t)*4-s)<.02?s-1:s;
  if(was.run&&!playing&&this.arp){this.offs=[];this.v.forEach(v=>v.g=0)}}
 panic(keep){this.v.forEach(v=>v.g=0);this.offs=[];if(!keep)this.held=[],this.down.clear();else if(!this.arp)this.held.forEach(n=>this.start(n,.85))}
 on(n,ve){if(this.latch&&!this.down.size&&this.held.length){this.held=[];if(!this.arp)this.v.forEach(v=>v.g=0)}
  this.down.add(n);if(!this.held.length)this.restart();
  if(!this.held.includes(n))this.held.push(n);this.last=ve;if(!this.arp)this.start(n,ve)}
 off(n){this.down.delete(n);if(this.latch)return;this.held=this.held.filter(x=>x!==n);if(!this.arp)this.rel(n)}
 rel(n){for(const v of this.v)if(v.g&&v.n===n){v.g=0;v.s1=v.s2=4}}
 start(n,ve){const L=this.mode===1?[0,1]:this.mode===2?[n<this.split?1:0]:[this.part],c=this.uni?(this.mode===1?2:4):1;
  this.rel(n);
  for(const l of L)for(let k=0;k<c;k++){
   const sc=v=>(v.s2===0?0:v.g?2e12:1e12)+v.age;let v=this.v[0];for(const w of this.v)if(sc(w)<sc(v))v=w;
   if(v.s2===0||this.P[l][35]){v.e1=0;v.e2=v.s2===0?0:v.e2*.2}
   v.n=n;v.ve=ve;v.l=l;v.g=1;v.age=++this.cnt||(this.cnt=1);v.s1=v.s2=1;v.born=this.t;v.det=c>1?(k-(c-1)/2)*9:0}}
 tick(){ // Muster, Auflösung 16 Samples
  this.offs=this.offs.filter(o=>o[0]>this.t||(this.rel(o[1]),false));
  if(!this.clk.run)return;const st=Math.floor(this.pos(this.t)*4+1e-6);
  if(st<=this.step)return;this.step=st;if(!this.arp||!this.held.length)return;
  const s=60/this.bpm/4*this.sr,m=(a,n)=>((a%n)+n)%n,ve=.75+(m(st,4)===0?.2:0);let h=this.held.slice().sort((a,b)=>a-b);
  if(this.arp===4){if(m(st,8)===0)h.forEach(n=>{this.start(n,.85);this.offs.push([this.t+s*6,n])});return}
  h=h.concat(h.map(n=>n+12));if(this.arp===2&&h.length>2)h=h.concat(h.slice(1,-1).reverse());
  const n=this.arp===3?h[Math.random()*h.length|0]:h[m(st,h.length)];this.start(n,ve);this.offs.push([this.t+s*.6,n])}
 env(v,e,s,a,d,su,r){let x=v[e],q=v[s];
  if(q===1){x+=(1.2-x)*a;if(x>=1){x=1;v[s]=2}}else if(q===2)x+=(su-x)*d;else if(q===4){x-=x*r;if(x<1e-4){x=0;v[s]=0}}
  v[e]=x}
 render(L,R){const N=L.length;for(let o=0;o<N;o+=B)this.block(L,R,o,Math.min(B,N-o))}
 block(L,R,o,N){const sr=this.sr;this.tick();
  for(let l=0;l<2;l++){const p=this.P[l],f=this.lfo[l];f.p+=.08*Math.pow(300,p[0]/100)*N/sr;if(f.p>=1){f.p%=1;f.r=Math.random()*2-1}
   f.v=[f.r,f.p<.5?1:-1,1-2*f.p,1-4*Math.abs(f.p-.5)][p[2]|0]}
  for(const v of this.v){if(!v.s2&&!v.g)continue;const p=this.P[v.l],k=v.n-60;
   if(!v.g&&v.s2!==4)v.s1=v.s2=4;
   const dT=1-p[33]/100*v.ve*.85,dA=1-p[34]/100*(1-v.ve),c=(t,kf,dy)=>1-Math.exp(-1/(T(t)*Math.pow(2,-k/12*kf/100)*(dy?dT:1)*sr));
   const a1=c(p[37],p[41],p[36])*1.79,d1=c(p[38],p[41],p[36])*1.2,r1=c(p[40],p[41],0)*1.5,a2=c(p[43],p[47],p[42])*1.79,d2=c(p[44],p[47],p[42])*1.2,r2=c(p[46],p[47],0)*1.5;
   const A1=Math.min(1,a1),D1=Math.min(1,d1),R1=Math.min(1,r1),A2=Math.min(.25,a2),D2=Math.min(.25,d2),R2=Math.min(.1,r2),S1=p[39]/100,S2=p[45]/100;
   const fade=p[1]?clamp((this.t-v.born)/sr/(p[1]/100*4),0,1):1,lf=this.lfo[v.l].v*fade,ev=v.e1*(p[36]?dA:1);
   const pm=lf*Math.pow(p[3]/100,2)*12+ev*Math.pow(p[4]/100,2)*48,kf=p[9]/100,dr=v.d+v.det;
   const n1=k*(p[10]===2?kf:1)+p[15]-60+pm*(p[14]-1)+dr/100+this.tune;
   const r=p[19]===0?-60:p[19]===100?36:p[19]-60,n2=k*(p[10]===0?kf:1)+r+pm*(p[18]-1)+(p[20]-50)/100-dr/130+this.tune;
   const i1=261.626*Math.pow(2,n1/12)/sr,i2=Math.min(.45,261.626*Math.pow(2,n2/12)/sr);
   const pmod=[clamp(k/36,-1,1),lf*.5+.5,ev][p[7]|0]*(p[8]?1:-1),pw=clamp(.5+p[5]/100*.45+pmod*p[6]/100*.45,.04,.96);
   const xm=clamp(p[11]/100+ev*p[12]/100*(p[13]?1:-1),-1,1),X=xm*Math.abs(xm)*5;
   const m=p[22]/100,g1=Math.min(1,2-2*m),g2=Math.min(1,2*m),w1=p[16]|0,w2=p[21]|0,sy=p[17]|0;
   const fe=(p[26]?ev:v.e2)*(p[27]?1:-1),oc=p[24]/100*10.2+k/12*p[30]/100+fe*p[28]/100*9+lf*p[29]/100*3+v.d*.006;
   const G1=Math.tan(Math.PI*Math.min(.45,clamp(16*Math.pow(2,oc),16,20000)/sr)),dG=(G1-v.G)/N,K=p[25]/100*4.3;
   const hc=1-Math.exp(-6.283*20*Math.pow(150,p[23]/100)/sr),am=p[31]/100*(p[42]?dA:1)*Math.max(0,1-p[32]/100*(.5-lf*.5))*.42,pl=1-v.pan,pr=v.pan,f=v.f;
   for(let i=0;i<N;i++){
    this.env(v,'e1','s1',A1,D1,S1,R1);this.env(v,'e2','s2',A2,D2,S2,R2);
    const j1=clamp(i1*(1+X*v.o2),0,.45);let q1=v.p1+j1,q2=v.p2+i2;const z1=q1>=1,z2=q2>=1;if(z1)q1-=1;if(z2)q2-=1;
    if(sy===2&&z1)q2=q1/(j1||1)*i2%1;if(sy===0&&z2)q1=q2/i2*j1%1;v.p1=q1;v.p2=q2;
    let a,b,h;
    if(w1===2)a=1-2*q1+blep(q1,j1);else if(w1===3)a=1-4*Math.abs(q1-.5);else{const w=w1?pw:.5;h=q1+1-w;h-=h|0;a=(q1<w?1:-1)+blep(q1,j1)-blep(h,j1)}
    if(w2===2)b=1-2*q2+blep(q2,i2);else if(w2===3)b=1-4*Math.abs(q2-.5);else if(w2===1){h=q2+1-pw;h-=h|0;b=(q2<pw?1:-1)+blep(q2,i2)-blep(h,i2)}else b=Math.random()*2-1;
    v.o2=b;let x=(a*g1+b*g2)*.6;v.h+=(x-v.h)*hc;x-=v.h;
    const g=v.G+=dG,H=1/(1+g),G=g*H,S=((f[0]*G+f[1])*G+f[2])*G*H+f[3]*H;
    let u=Math.tanh((x*(1+K*.35)-K*S)/(1+K*G*G*G*G)),y;
    for(let s=0;s<4;s++){y=(u-f[s])*G;u=y+f[s];f[s]=u+y}
    u*=v.e2*am;L[o+i]+=u*pl;R[o+i]+=u*pr}
   if(!(Math.abs(f[3])<1e3))f.fill(0),v.h=0,v.G=.1}
  for(let i=o;i<o+N;i++){L[i]=Math.tanh(L[i]*1.7);R[i]=Math.tanh(R[i]*1.7)}
  this.t+=N}
}
if(typeof registerProcessor==='function')registerProcessor('jj80',class extends AudioWorkletProcessor{
 constructor(){super();this.s=new Synth(sampleRate);this.live=true;this.port.onmessage=({data:m})=>{
  if(m[0]==='dispose')this.live=false;
  else if(m[0]==='sync')this.s.msg(['sync',{...m[1],frame:Math.round(m[1].time*sampleRate)}]);
  else this.s.msg(m)}}
 process(_,[o]){this.s.t=currentFrame;this.s.render(o[0],o[1]||new Float32Array(o[0].length));return this.live}
});
