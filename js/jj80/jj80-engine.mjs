// JJ-80 Engine für iVDJ. Keine Abhängigkeiten. Der Host liefert AudioContext, Ziel und Deck-Position.
import {BANK,INIT,INDEX,PARAMS,isOption,clampParam,mergeParams,toIPR,parseIPR} from './jj80-params.mjs';
export * from './jj80-params.mjs';
export const PATTERNS=['off','up','updown','random','chord'],MODES=['whole','dual','split'];
const loaded=new WeakMap();
const pick=(list,v,what)=>{const i=typeof v==='number'?v:list.indexOf(v);if(!(i in list))throw new RangeError(`${what}: ${v}`);return i};

/** Rechnet eine Deck-Position in Beats um. rate = Tempofaktor des Pitchfaders */
export const deckBeat=({positionSec,firstBeatSec=0,trackBpm,rate=1,playing=true})=>({bpm:trackBpm*rate,beat:(positionSec-firstBeatSec)*trackBpm/60,playing});

export class JJ80 extends EventTarget{
 static async create(ctx,{destination=null,workletUrl=new URL('./jj80-dsp.mjs',import.meta.url),gain=.6}={}){
  if(!ctx.audioWorklet)throw new Error('JJ-80 braucht AudioWorklet, also HTTPS oder localhost.');
  if(!loaded.has(ctx))loaded.set(ctx,ctx.audioWorklet.addModule(workletUrl).catch(e=>{loaded.delete(ctx);throw e}));
  await loaded.get(ctx);return new JJ80(ctx,destination,gain)}
 constructor(ctx,destination,gain){super();this.ctx=ctx;this.part=0;this.tune=0;this.past=[];this.patches=[BANK[1][1].slice(),INIT.slice()];this.names=[BANK[1][0],'Init'];
  this.settings={mode:0,uni:0,arp:0,latch:0,bpm:122};this.node=new AudioWorkletNode(ctx,'jj80',{numberOfInputs:0,outputChannelCount:[2]});
  this.output=ctx.createGain();this.output.gain.value=gain;this.node.connect(this.output);if(destination)this.output.connect(destination);this.#post('all',...this.patches)}
 #post(...m){if(this.node)this.node.port.postMessage(m)}
 #emit(type,detail){this.dispatchEvent(new CustomEvent(type,{detail}))}
 #set(k,v){this.settings[k]=v;this.#post('set',k,v);this.#emit('settings',{...this.settings})}
 connect(n){this.output.connect(n);return n}
 disconnect(){this.output.disconnect()}
 setGain(v,sec=.02){this.output.gain.setTargetAtTime(Math.max(0,v),this.ctx.currentTime,sec)}
 // --- Spiel ---
 noteOn(n,velocity=.85){this.#post('on',n,velocity)}
 noteOff(n){this.#post('off',n)}
 /** Ersetzt die gehaltenen Noten, z. B. aus der Tonart des Decks */
 hold(notes){if(!this.settings.latch)this.#set('latch',1);this.#post('chord',[...notes])}
 panic(){if(this.settings.latch)this.#set('latch',0);this.#post('panic')}
 setPattern(p){this.#set('arp',pick(PATTERNS,p,'Muster'))}
 setMode(m){this.#set('mode',pick(MODES,m,'Modus'))}
 setUnison(on){this.#set('uni',on?1:0)}
 /** Verstimmung in Halbtönen gegen A=440, z. B. für gepitchte Decks */
 setTune(st){st=Number.isFinite(st)?Math.max(-12,Math.min(12,st)):0;if(st!==this.tune){this.tune=st;this.#post('set','tune',st)}}
 setPart(p){this.part=p?1:0;this.#post('set','part',this.part);this.#emit('patch',{part:this.part})}
 // --- Takt ---
 /** Deck-Phase setzen. beat = Beatposition zum Zeitpunkt time (ctx.currentTime) */
 sync({bpm,beat,playing=true,time=this.ctx.currentTime}){if(!(bpm>0)||!Number.isFinite(beat))return;this.settings.bpm=bpm;this.#post('sync',{bpm,beat,playing,time})}
 freeRun(bpm=this.settings.bpm){this.unbindDeck();this.#set('bpm',bpm);this.#post('free')}
 /** read() liefert {bpm,beat,playing[,time]} oder null. Läuft bis unbindDeck() */
 bindDeck(read,intervalMs=50){this.unbindDeck();const f=()=>{const s=read();if(s)this.sync(s)};f();this.timer=setInterval(f,intervalMs);return()=>this.unbindDeck()}
 unbindDeck(){clearInterval(this.timer);this.timer=0}
 // --- Klang ---
 get patch(){return this.patches[this.part].slice()}
 setParam(key,value,part=this.part){const i=typeof key==='number'?key:INDEX[key];if(!(i in PARAMS))throw new RangeError(`Parameter: ${key}`);
  const v=clampParam(i,value);if(v===null)return;this.#cancelMorph(part);this.#param(part,i,v)}
 #param(part,i,v){this.patches[part][i]=v;this.#post('p',part,i,v);this.#emit('param',{part,index:i,key:PARAMS[i][0],value:v})}
 #m=[0,0];#cancelMorph(p){clearInterval(this.#m[p]);this.#m[p]=0}
 loadPatch(values,{name='Patch',morph=0,part=this.part}={}){if(values.length!==48)throw new RangeError('Ein Patch hat 48 Werte.');
  this.#cancelMorph(part);const to=Array.from(values,(v,i)=>clampParam(i,v)??INIT[i]),from=this.patches[part].slice(),t0=this.ctx.currentTime;if(!this.undoing)this.past=[...this.past.slice(-29),{part,name:this.names[part],patch:from}];this.names[part]=name;
  const step=()=>{const x=morph>0?Math.min(1,(this.ctx.currentTime-t0)/morph):1;to.forEach((b,i)=>{const a=from[i];if(a===b)return;
    const v=isOption(i)||i===15||i===19?(x>=.5?b:a):Math.round(a+(b-a)*x);if(v!==this.patches[part][i])this.#param(part,i,v)});if(x>=1)this.#cancelMorph(part)};
  step();if(morph>0)this.#m[part]=setInterval(step,40);this.#emit('patch',{part,name})}
 /** Nimmt den letzten Klangwechsel zurück */
 undo(){const l=this.past.pop();if(!l)return false;this.undoing=true;try{this.loadPatch(l.patch,{name:l.name,part:l.part})}finally{this.undoing=false}return true}
 loadPreset(name,o={}){const b=BANK.find(x=>x[0]===name);if(!b)throw new RangeError(`Klang: ${name}`);this.loadPatch(b[1],{name,...o});this.setPattern(b[2])}
 /** ask({request,patch,bpm}) => Promise<{name,why,params}>. Prompt, Anbieter und Schlüssel bleiben beim Host. */
 async design(request,ask,{morph=2,part=this.part}={}){const r=await ask({request,patch:this.patches[part].slice(),bpm:this.settings.bpm});
  const {patch,changed}=mergeParams(this.patches[part],r?.params);if(!changed)throw new Error('Keine nutzbare Änderung erhalten.');
  const name=String(r.name||'Klang').slice(0,28);this.loadPatch(patch,{name,morph,part});return{name,why:String(r.why||'').slice(0,400),changed}}
 // --- SysEx, Zustand ---
 toSysex(channel=1,part=this.part){return this.patches[part].map((v,i)=>toIPR(part,i,v,channel))}
 fromSysex(bytes){const l=parseIPR(Array.from(bytes));l.forEach(({part,index,value})=>this.setParam(index,value,part));return l.length}
 getState(){return{v:1,part:this.part,patches:this.patches.map(p=>p.slice()),names:this.names.slice(),settings:{...this.settings}}}
 setState(s){if(s?.v!==1)throw new Error('Unbekanntes Format.');s.patches.forEach((p,i)=>this.loadPatch(p,{name:s.names[i],part:i}));for(const k of['mode','uni','arp'])this.#set(k,s.settings[k]|0);this.setPart(s.part)}
 dispose(){this.unbindDeck();this.#cancelMorph(0);this.#cancelMorph(1);this.#post('dispose');this.node?.disconnect();this.output.disconnect();this.node=null}
}
