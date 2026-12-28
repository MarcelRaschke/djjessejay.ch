import test from 'node:test';import assert from 'node:assert/strict';
import {Synth} from '../js/jj80/jj80-dsp.mjs';import {BANK,PARAMS,INIT,INDEX,toIPR,parseIPR,mergeParams} from '../js/jj80/jj80-params.mjs';
import {detectKey} from '../js/jj80/keydetect.mjs';import {localDesign} from '../js/jj80/local-design.mjs';
import {beatGrid,phaseDifference,phaseAlignment,phaseMonitor} from '../js/jj80/beatgrid.mjs';
import {readFileSync} from 'node:fs';import {createRequire} from 'node:module';
const SR=48000;
function rig(arp=1){const s=new Synth(SR),starts=[];const o=s.start.bind(s);s.start=(n,v)=>{starts.push(s.t);o(n,v)};s.msg(['all',BANK[7][1],BANK[7][1]]);s.msg(['set','arp',arp]);s.msg(['set','latch',1]);
 const run=(sec,cb)=>{const end=s.t+sec*SR;while(s.t<end){cb?.(s.t);s.render(new Float32Array(128),new Float32Array(128))}};return{s,starts,run}}
const err=(f,bpm,off=0)=>{const st=60/bpm/4*SR,x=(f-off)/st;return Math.abs(x-Math.round(x))*st};
test('48 Parameter, alle Klänge endlich und hörbar',()=>{assert.equal(PARAMS.length,48);for(const b of BANK){assert.equal(b[1].length,48);const s=new Synth(SR);s.msg(['all',b[1],b[1]]);s.on(57,.9);const L=new Float32Array(SR);s.render(L,new Float32Array(SR));assert(L.every(Number.isFinite),b[0]);assert(Math.max(...L.map(Math.abs))>.01,b[0])}});
test('Schritte liegen auf dem Deck-Raster, höchstens 16 Samples daneben',()=>{const{s,starts,run}=rig(),off=1234;const beat=f=>(f-off)*128/60/SR;
 s.msg(['sync',{bpm:128,beat:beat(0),frame:0,playing:true}]);s.msg(['chord',[57,60,64]]);let k=0;run(8,f=>{if(k++%19===0)s.msg(['sync',{bpm:128,beat:beat(f),frame:f,playing:true}])});
 assert(starts.length>=66&&starts.length<=69,String(starts.length));assert(Math.max(...starts.map(f=>err(f,128,off)))<=16);assert.equal(new Set(starts).size,starts.length)});
test('Jitter der Positionsmeldung löst keinen Schritt doppelt aus',()=>{const{s,starts,run}=rig();s.msg(['sync',{bpm:125,beat:0,frame:0,playing:true}]);s.msg(['chord',[57]]);let k=0;
 run(10,f=>{if(k++%19===0)s.msg(['sync',{bpm:125,beat:f*125/60/SR+Math.sin(k)*.008,frame:f,playing:true}])});const g=starts.slice(1).map((f,i)=>f-starts[i]);assert(Math.min(...g)>5760*.8);assert(Math.max(...g)<5760*1.2)});
test('Pause schweigt, Fortsetzen und Rückwärtssprung rasten ein',()=>{const{s,starts,run}=rig();s.msg(['sync',{bpm:120,beat:0,frame:0,playing:true}]);s.msg(['chord',[57]]);run(2);
 s.msg(['sync',{bpm:120,beat:4,frame:s.t,playing:false}]);const n=starts.length;run(1);assert.equal(starts.length,n);
 const t=s.t;s.msg(['sync',{bpm:120,beat:4.1,frame:t,playing:true}]);run(1);assert(starts.length-n>=7);assert(err(starts[n],120,t-.1*.5*SR)<=16);
 const m=starts.length;s.msg(['sync',{bpm:120,beat:0,frame:s.t,playing:true}]);run(1);assert(starts.length-m>=7)});
test('SysEx hin und zurück für beide Parts',()=>{for(const part of[0,1]){const b=BANK[3][1].flatMap((v,i)=>[...toIPR(part,i,v,5)]),r=parseIPR(b);assert.equal(r.length,48);assert(r.every(x=>x.part===part&&x.value===BANK[3][1][x.index]))}
 assert.deepEqual([...toIPR(1,0x18,55)],[0xF0,0x41,0x36,0,0x20,0x20,2,0x18,55,0xF7])});
test('KI-Werte werden begrenzt, Unbekanntes verworfen',()=>{const{patch,changed}=mergeParams(INIT,{vcf_cutoff:999,vco_sync:9,__proto__x:1,fremd:3,mixer:'kaputt'});assert.equal(patch[INDEX.vcf_cutoff],100);assert.equal(patch[INDEX.vco_sync],2);assert.equal(patch[INDEX.mixer],INIT[INDEX.mixer]);assert.equal(changed,2)});

export function track(bpm,first,sec,sr=44100){const x=new Float32Array(sec*sr);let r=1;const rnd=()=>((r=r*16807%2147483647)/2147483647)*2-1;
 for(let b=0;;b++){const t=first+b*60/bpm;if(t>=sec)break;for(let i=0,o=Math.round(t*sr);i<sr*.2&&o+i<x.length;i++){const s=i/sr;x[o+i]+=Math.sin(2*Math.PI*(50*s+4*(1-Math.exp(-s*30))))*Math.exp(-s*18)*.8}
  for(let i=0,o=Math.round((t+30/bpm)*sr);i<sr*.05&&o+i<x.length;i++)x[o+i]+=rnd()*Math.exp(-i/sr*90)*.3}return x}
test('Beat-Raster: BPM auf 0,01 und erster Beat auf 8 ms trotz grober Schätzung',()=>{for(const[bpm,first,rough]of[[122,.137,122.4],[128,.4,127.7],[138.5,.021,139.5]]){
 const g=beatGrid(track(bpm,first,120),44100,rough),per=60/bpm;assert(Math.abs(g.bpm-bpm)<.01,`${bpm}: ${g.bpm}`);const e=((g.firstBeatSec-first)%per+1.5*per)%per-per/2;assert(Math.abs(e)<.008,`${bpm}: ${e}`)}});
test('Beat-Raster: Stille und unbekannte BPM ergeben null',()=>{assert.equal(beatGrid(new Float32Array(44100*10),44100,120),null);assert.equal(beatGrid(track(120,0,10),44100,0),null)});
test('iVDJ bindet nur eigene Dateien ein, alle sind öffentlich freigegeben',()=>{const {isPublicFile}=createRequire(import.meta.url)('../lib/public-site.js'),html=readFileSync(new URL('../ivdj-supreme.html',import.meta.url),'utf8');
 assert.match(html,/type="module" src="js\/jj80\/ivdj-adapter\.mjs"/);for(const f of['dsp','engine','panel','params'].map(x=>`jj80-${x}`).concat('beatgrid','ivdj-adapter','keydetect','local-design')){const p=`js/jj80/${f}.mjs`;assert(isPublicFile(p));assert.doesNotMatch(readFileSync(new URL('../'+p,import.meta.url),'utf8'),/https?:\/\/|\beval\(/)}});
test('iVDJ rechnet Loop, Quantisierung und Zoom-Raster in Track-Zeit',()=>{const h=readFileSync(new URL('../ivdj-supreme.html',import.meta.url),'utf8');
 for(const f of['playQuantized','setLoop','drawZoom']){const b=h.split(`Deck.prototype.${f} = function`)[1].split('\n  };')[0];assert.match(b,/this\.baseBpm/,f);assert.doesNotMatch(b,/this\.bpm\b/,f)}});
function chords(list,sr=44100,detune=0){const x=new Float32Array(sr*2*list.length);let r=7;list.forEach((ns,c)=>{for(let i=0;i<sr*2;i++){const t=i/sr;let v=0;for(const n of ns){const f=440*2**((n+detune-69)/12);for(let h=1;h<6;h++)v+=Math.sin(2*Math.PI*f*h*t)/h}const b=t%.5;x[c*sr*2+i]=v*.05+Math.sin(2*Math.PI*50*b)*Math.exp(-b*18)*.7+(((r=r*16807%2147483647)/2147483647)-.5)*.05}});return x}
test('Tonart: Moll- und Dur-Folgen in allen zwölf Lagen',()=>{const maj=[[0,4,7],[5,9,12],[7,11,14],[0,4,7]],min=[[0,3,7],[5,8,12],[7,10,14],[0,3,7]];
 for(let k=0;k<12;k++)for(const[seq,minor]of[[maj,false],[min,true]]){const d=detectKey(chords(seq.map(c=>c.map(n=>n+48+k))),44100);assert.deepEqual([d.root,d.minor],[k,minor])}});
test('Tonart: mehrdeutige Moll-Folgen landen in der Tonart selbst oder ihrer Paralleltonart',()=>{for(const seq of[[[0,3,7],[8,12,15],[3,7,10],[10,14,17]],[[0,3,7,10],[0,3,7,10]]])for(let k=0;k<12;k++){
 const d=detectKey(chords(seq.map(c=>c.map(n=>n+48+k))),44100);assert(d.minor?d.root===k:d.root===(k+3)%12,`${k}: ${d.root}${d.minor}`)}});
test('Tonart: Stille und zu kurzes Material ergeben null',()=>{assert.equal(detectKey(new Float32Array(44100*5),44100),null);assert.equal(detectKey(new Float32Array(1000),44100),null)});
test('Stimmung: tune verschiebt beide Oszillatoren um den Pitch des Decks',()=>{const per=tune=>{const s=new Synth(SR),p=INIT.slice();p[INDEX.vcf_cutoff]=100;p[INDEX.vco2_fine]=50;s.msg(['all',p,p]);s.msg(['set','tune',tune]);s.on(69,1);const L=new Float32Array(SR);s.render(L,new Float32Array(SR));
  let b=0,l0=0;for(let l=80;l<140;l++){let c=0;for(let i=SR/2;i<SR*.8;i++)c+=L[i]*L[i+l];if(c>b)b=c,l0=l}return l0};assert(Math.abs(per(0)-SR/440)<1.5);assert(Math.abs(per(12*Math.log2(1.08))-SR/475.2)<1.5)});
test('Regelwerk: Startklang, Verschiebung, klare Absage',()=>{const a=localDesign('trockener Bass',INIT);assert.equal(a.name,'Psy Puls');assert.equal(a.params.env2_release,BANK[2][1][INDEX.env2_release]-18<0?0:BANK[2][1][INDEX.env2_release]-18);
 assert.equal(localDesign('wärmer',INIT).params.vcf_cutoff,INIT[INDEX.vcf_cutoff]-14);assert.throws(()=>localDesign('xyz',INIT),/kennt keines/)});
const phaseDeck=(id,position,bpm=120,rate=1,first=.125,extra={})=>({
  id,position,rate,playing:true,duration:30,looping:false,
  grid:{bpm,firstBeatSec:first,confidence:.8},...extra
});
test('Beat-phase correction accounts for first beats and pitch without guessing downbeats',()=>{
 const master=phaseDeck(1,3.25,120,1,.125);
 const follower=phaseDeck(2,4.1,125,120/125,.2);
 const before=phaseDifference(master,follower);assert.ok(Math.abs(before.errorMs)>20);
 const result=phaseAlignment(master,follower);assert.ok(result.ok);
 assert.ok(Math.abs(result.position-follower.position)<=.24);
 const after=phaseDifference(master,{...follower,position:result.position});
 assert.ok(Math.abs(after.errorMs)<1e-8);
});
test('Phase alignment rejects wrong tempo, uncertain grid, pause and loop/track boundary',()=>{
 const master=phaseDeck(1,2.25);
 const follower=phaseDeck(2,2.625);
 assert.equal(phaseAlignment(master,{...follower,rate:1.02}).reason,'tempo');
 assert.equal(phaseAlignment(master,{...follower,playing:false}).reason,'grid');
 assert.equal(phaseAlignment(master,{...follower,grid:{...follower.grid,confidence:.1}}).reason,'grid');
 const near=phaseDeck(2,.02,120,1,.125,{looping:true,loopStart:0,loopEnd:.05});
 assert.equal(phaseAlignment(master,near).reason,'bounds');
});
test('30-minute diagnostics count missed observations and never certify hardware',()=>{
 const m=phaseMonitor({master:1,follower:2,started:0});
 for(let i=0;i<=7200;i++)m.sample(i*250,{errorMs:4,bpmDelta:0},i*.25);
 let r=m.report();assert.equal(r.complete,true);assert.equal(r.samples,7201);
 assert.equal(r.phaseP95Ms,4);assert.equal(r.physicalAudioVerified,false);
 const interrupted=phaseMonitor({master:1,follower:2,started:0,durationMs:3000});
 interrupted.sample(0,{errorMs:1,bpmDelta:0},0);
 interrupted.sample(3000,null,1);
 r=interrupted.report();assert.equal(r.complete,false);assert.equal(r.gapCount,1);assert.equal(r.missingSamples,1);
 const stopped=phaseMonitor({master:1,follower:2,started:0});stopped.sample(0,null,0);stopped.stop();
 assert.equal(stopped.report().complete,false);
 assert.throws(()=>phaseMonitor({master:1,follower:1,started:0}));
});
test('Pitch change samples position before setting rate; phase button separate from tempo',()=>{
 const h=readFileSync(new URL('../ivdj-supreme.html',import.meta.url),'utf8');
 const pitch=h.split('Deck.prototype.setPitch = function')[1].split('\n  };')[0];
 assert.ok(pitch.indexOf('this.position(at)')<pitch.indexOf('this.pitch = clamp'));
 assert.match(pitch,/if \(started\)/);
 assert.match(h,/d\.alignPhase\(masterDeck\(d\)\)/);
});

test('Phase diagnostics reject absent, reversed, frozen and mis-scaled audio clocks', () => {
 const d = {errorMs: 0,bpmDelta: 0};
 const run = times => {
   const m = phaseMonitor({master: 1,follower: 2,started: 0,durationMs: 4000});
   times.forEach((t,i) => m.sample(i*1000,d,t));
   return m.report();
 };
 assert.equal(run([10,11,12,13,14]).complete,true);
 for (const times of [[0,1,NaN,3,4],[0,1,.5,3,4],[0,1,1,3,4],
                      [0,2,4,6,8],[0,1,4.5,3,4],[0,0,0,0,0],[-1,1,2,3,4]]) {
   const r=run(times); assert.equal(r.complete,false,JSON.stringify(times)); assert(r.invalidAudioClock>0);
 }
});
test('Phase diagnostics reject invalid wall time and explicit visibility interruption', () => {
 const d={errorMs: 0,bpmDelta: 0};
 for (const time of [NaN,-1,0]) {
   const m=phaseMonitor({master:1,follower:2,started:0,durationMs:4000});
   m.sample(0,d,0); assert.equal(m.sample(time,d,0),false);
   assert.equal(m.report().complete,false); assert.equal(m.report().invalidWallClock,1);
 }
 const m=phaseMonitor({master:1,follower:2,started:0,durationMs:4000});
 m.sample(0,d,0);m.sample(1000,d,1);m.stop('tab-hidden');
 assert.equal(m.report().complete,false); assert.equal(m.report().interrupted,true);
 assert.equal(m.sample(4000,d,4),false);
});
test('Phase diagnostics do not accept a delayed initial sample or silent short clock', () => {
 const d={errorMs:0,bpmDelta:0};
 const m=phaseMonitor({master:1,follower:2,started:0,durationMs:4000});
 for (let i=1;i<=4;i++)m.sample(i*1000,d,i);
 assert.equal(m.report().complete,false);
 const short=phaseMonitor({master:1,follower:2,started:0,durationMs:500});
 short.sample(0,d,0);short.sample(500,d,0);
 assert.equal(short.report().complete,false);
});
test('Live browser stops the measurement on visibility or non-running audio context', () => {
 const html=readFileSync(new URL('../ivdj-supreme.html',import.meta.url),'utf8');
 assert.match(html,/document\.hidden \|\| ctx\.state !== 'running'\) \{ stopDiag\('browser-clock-interrupted'\)/);
 assert.match(html,/visibilitychange', function \(\) \{ if \(document\.hidden\) \{ stopDiag\('tab-hidden'\)/);
 assert.match(html,/diagReport\.clockValidation !== 'monotonic-audio-wall\/1'/);
});
