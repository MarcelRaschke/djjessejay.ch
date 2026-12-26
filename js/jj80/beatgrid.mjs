// Beat-Raster eines Tracks: verfeinert die grobe BPM-Schätzung und findet die Lage des ersten Beats.
// Reine Funktion ohne DOM und ohne AudioContext.
const HOP=.005;
export function onsetEnvelope(data,rate,maxSec=300){
 const hop=Math.round(rate*HOP),n=Math.floor(Math.min(data.length,rate*maxSec)/hop),on=new Float32Array(n),k=1-Math.exp(-2*Math.PI*160/rate);let lp=0,prev=0;
 for(let i=0,p=0;i<n;i++){let e=0;for(let j=0;j<hop;j++,p++){lp+=(data[p]-lp)*k;e+=lp*lp}e=Math.sqrt(e/hop);on[i]=Math.max(0,e-prev);prev=e}
 return{on,step:hop/rate}}
function power(on,step,f){const w=2*Math.PI*f*step,c=Math.cos(w),s=Math.sin(w);let x=1,y=0,a=0,b=0;for(let i=0;i<on.length;i++){const v=on[i];a+=v*x;b+=v*y;const t=x*c-y*s;y=x*s+y*c;x=t}return a*a+b*b}
/** @returns {{bpm:number,firstBeatSec:number,confidence:number}|null} */
export function beatGrid(data,rate,approxBpm){
 if(!(approxBpm>0))return null;const{on,step}=onsetEnvelope(data,rate),T=on.length*step;if(T<4)return null;
 let sum=0;for(const v of on)sum+=v;if(!sum)return null;
 const score=f=>power(on,step,f)+power(on,step,2*f)+power(on,step,4*f),f0=approxBpm/60;
 let best=f0,top=-1,d=.12/T;for(let f=f0*.975;f<=f0*1.025;f+=d){const s=score(f);if(s>top){top=s;best=f}}
 for(let r=0;r<5;r++){d/=3;for(const f of[best-2*d,best-d,best+d,best+2*d]){const s=score(f);if(s>top){top=s;best=f}}}
 // Phase: Anschläge auf eine Periode falten, Maximum suchen, Schwerpunkt der Umgebung nehmen
 const B=200,h=new Float64Array(B),per=1/best;for(let i=0;i<on.length;i++)if(on[i])h[Math.floor(((i*step/per)%1)*B)%B]+=on[i];
 const near=(i,r)=>{let s=0;for(let k=-r;k<=r;k++)s+=h[(i+k+B)%B];return s};let pk=0;for(let i=1;i<B;i++)if(near(i,3)>near(pk,3))pk=i;
 let m=0,w=0;for(let k=-4;k<=4;k++){const v=h[(pk+k+B)%B];m+=v*(k+.5);w+=v}
 const phase=(((pk+m/w)/B)%1+1)%1;
 return{bpm:best*60,firstBeatSec:phase*per,confidence:near(pk,8)/sum}}
