// Tonart eines Tracks aus dem Chroma-Profil (Krumhansl-Kessler). Reine Funktion.
const MAJ=[6.35,2.23,3.48,2.33,4.38,4.09,2.52,5.19,2.39,3.66,2.29,2.88],MIN=[6.33,2.68,3.52,5.38,2.60,3.53,2.54,4.75,3.98,2.69,3.34,3.17];
export const NOTE_NAMES=['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','H'];
function fft(re,im){const n=re.length;for(let i=1,j=0;i<n;i++){let b=n>>1;for(;j&b;b>>=1)j^=b;j^=b;if(i<j){[re[i],re[j]]=[re[j],re[i]];[im[i],im[j]]=[im[j],im[i]]}}
 for(let l=2;l<=n;l<<=1){const a=-2*Math.PI/l,cr=Math.cos(a),ci=Math.sin(a);for(let i=0;i<n;i+=l){let wr=1,wi=0;for(let k=0;k<l/2;k++){const p=i+k,q=p+l/2,xr=re[q]*wr-im[q]*wi,xi=re[q]*wi+im[q]*wr;re[q]=re[p]-xr;im[q]=im[p]-xi;re[p]+=xr;im[p]+=xi;const t=wr*cr-wi*ci;wi=wr*ci+wi*cr;wr=t}}}}
function corr(a,b,s){let ma=0,mb=0;for(let i=0;i<12;i++){ma+=a[i];mb+=b[i]}ma/=12;mb/=12;let x=0,y=0,z=0;for(let i=0;i<12;i++){const p=a[(i+s)%12]-ma,q=b[i]-mb;x+=p*q;y+=p*p;z+=q*q}return y&&z?x/Math.sqrt(y*z):0}
/** @returns {{root:number,minor:boolean,score:number,margin:number}|null} root: 0=C */
export function detectKey(data,rate,maxSec=120){
 const dec=Math.max(1,Math.round(rate/11025)),sr=rate/dec,N=8192,len=Math.min(data.length,Math.floor(maxSec*rate)),off=Math.floor((data.length-len)/2),blocks=Math.floor(len/dec/N);if(!blocks)return null;
 const win=Float64Array.from({length:N},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/N)),chroma=new Float64Array(12),bins=[];
 for(let b=1;b<N/2;b++){const f=b*sr/N;if(f<100||f>1600)continue;
  // Jede Spitze stimmt auch für ihre möglichen Grundtöne (f/2 bis f/5), sonst gewinnt der dritte Oberton, also die Quinte
  const v=[];for(let h=1;h<6;h++){const m=69+12*Math.log2(f/h/440),r=Math.round(m);if(Math.abs(m-r)<.35)v.push([((r%12)+12)%12,.6**(h-1)])}if(v.length)bins.push([b,v])}
 for(let k=0;k<blocks;k++){const re=new Float64Array(N),im=new Float64Array(N);for(let i=0,p=off+k*N*dec;i<N;i++){let s=0;for(let j=0;j<dec;j++)s+=data[p++];re[i]=s/dec*win[i]}
  fft(re,im);const c=new Float64Array(12);let sum=0;for(const[b,votes]of bins){const v=Math.hypot(re[b],im[b]);
   if(v>Math.hypot(re[b-1],im[b-1])&&v>=Math.hypot(re[b+1],im[b+1])){for(const[pc,w]of votes)c[pc]+=v*w;sum+=v}} // nur spektrale Spitzen, damit Kick und Rauschen wenig zählen
  if(sum>.5)for(let i=0;i<12;i++)chroma[i]+=c[i]/sum}
 if(!chroma.some(v=>v>0))return null;
 // Kleiner Vorteil für Moll: bei Gleichstand mit der Paralleltonart ist Clubmusik meist Moll
 const r=[];for(let s=0;s<12;s++)r.push([corr(chroma,MAJ,s),s,false],[corr(chroma,MIN,s)+.03,s,true]);r.sort((a,b)=>b[0]-a[0]);
 return r[0][0]>0?{root:r[0][1],minor:r[0][2],score:r[0][0],margin:r[0][0]-r[1][0]}:null}
