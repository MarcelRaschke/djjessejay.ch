// Verbindet den JJ-80 mit iVDJ Supreme über window.__ivdjHost. Die Module werden erst beim Einschalten geladen.
import {beatGrid} from './beatgrid.mjs';
const $=i=>document.getElementById(i),KEY='ivdj.jj80',host=window.__ivdjHost;
const CHORDS={m7:[0,3,7,10],m9:[0,3,7,10,14],maj7:[0,4,7,11],sus4:[0,5,7,12],oct:[0]};
let jj=null,on=false,busy=false,holding=false,src=null;const grids=new WeakMap();
const load=()=>{try{return JSON.parse(localStorage.getItem(KEY))||{}}catch{return{}}};
let saveT;const save=()=>{clearTimeout(saveT);saveT=setTimeout(()=>{try{localStorage.setItem(KEY,JSON.stringify({engine:jj?.getState(),src:$('jjSrc').value,root:$('jjRoot').value,chord:$('jjChord').value,vol:$('jjVol').value}))}catch{}},400)};

function grid(deck){let g=grids.get(deck.buffer);if(!g){const r=deck.grid||beatGrid(deck.buffer.getChannelData(0),deck.buffer.sampleRate,deck.baseBpm);g={...(r||{bpm:deck.baseBpm,firstBeatSec:0,confidence:0}),nudge:0,shift:0};grids.set(deck.buffer,g)}return g}
const usable=d=>d&&d.buffer&&d.baseBpm>0;
function pick(){const v=$('jjSrc').value;if(v==='free')return null;if(v!=='auto')return host.deck(+v);
 const all=[1,2,3,4].map(host.deck),cur=src&&all[src-1];
 return(usable(cur)&&cur.playing?cur:null)||all.find(d=>usable(d)&&d.playing)||(usable(cur)?cur:null)||all.find(usable)||null}
function read(){const d=pick();if(!usable(d)){src=null;return jj?{bpm:jj.settings.bpm,beat:0,playing:false}:null}
 src=d.id;const g=grid(d);return{bpm:g.bpm*d.rate,beat:(d.position-g.firstBeatSec-g.nudge)*g.bpm/60+g.shift,playing:d.playing,time:d.time}}
function info(){const e=$('jjInfo');if(!on)return void(e.textContent='Aus.');if($('jjSrc').value==='free')return void(e.textContent=`Frei laufend, ${jj.settings.bpm.toFixed(1)} BPM.`);
 const d=src&&host.deck(src);if(!usable(d))return void(e.textContent='Wartet auf ein Deck mit Track und erkannter BPM.');
 const g=grid(d);e.textContent=`Folgt Deck ${d.id}: ${(g.bpm*d.rate).toFixed(2)} BPM, ${d.playing?'läuft':'pausiert'}, Versatz ${Math.round(g.nudge*1000)} ms.`+(g.confidence<.35?' Raster unsicher, bitte nach Gehör verschieben.':'')}
const notes=()=>CHORDS[$('jjChord').value].map(n=>n+ +$('jjRoot').value);
const hold=()=>{if(on&&jj.settings.arp){holding=true;jj.hold(notes())}};
function clock(){if(!on)return;if($('jjSrc').value==='free')jj.freeRun();else jj.bindDeck(read);info()}
async function toggle(){if(busy)return;const b=$('jjOn');
 if(on){on=false;holding=false;jj.unbindDeck();jj.panic()}
 else{busy=true;try{const a=host.audio();if(!a)return;
   if(!jj){const[{JJ80}]=await Promise.all([import('./jj80-engine.mjs'),import('./jj80-panel.mjs')]);jj=await JJ80.create(a.ctx,{destination:a.input,gain:0});
    const s=load().engine;try{if(s)jj.setState(s);else jj.loadPreset('Prog Zupfer')}catch{jj.loadPreset('Prog Zupfer')}
    const p=document.createElement('jj80-panel');for(const t of['keydown','keyup'])p.addEventListener(t,e=>e.stopPropagation());$('jjPanel').append(p);p.engine=jj;
    jj.addEventListener('param',save);jj.addEventListener('patch',save);
    jj.addEventListener('settings',()=>{save();if(!on)return;if(jj.settings.arp&&!holding)hold();else if(!jj.settings.arp&&holding){holding=false;jj.panic()}})}
   on=true;vol();clock();hold();host.status('JJ-80 eingeschaltet.','ok')}
  catch(e){host.status('JJ-80 konnte nicht starten: '+e.message,'err')}finally{busy=false}}
 b.className=on?'on':'';b.textContent=on?'JJ-80 AN':'JJ-80 AUS';b.setAttribute('aria-pressed',on);$('jjPanel').hidden=!on;info()}
const vol=()=>{$('jjVolVal').textContent=$('jjVol').value+'%';jj?.setGain(($('jjVol').value/100)**2)};
const move=f=>{const d=src&&host.deck(src);if(usable(d)){f(grid(d));info()}};

/** Noten auf MIDI-Kanal 16, solange der Synth an ist. true = verarbeitet */
window.__ivdjJj80={midi(cmd,note,vel){if(!on)return false;if(cmd===0x90&&vel>0)jj.noteOn(note,vel/127);else if(cmd===0x90||cmd===0x80)jj.noteOff(note);return true}};
if(host){const s=load();$('jjRoot').innerHTML=['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','H'].map((n,i)=>`<option value="${48+i}">${n}</option>`).join('');$('jjRoot').value='57';
 for(const[k,i]of[['src','jjSrc'],['root','jjRoot'],['chord','jjChord'],['vol','jjVol']])if(typeof s[k]==='string'&&($(i).type==='range'||[...$(i).options].some(o=>o.value===s[k])))$(i).value=s[k];
 vol();$('jjOn').onclick=toggle;$('jjVol').oninput=()=>{vol();save()};$('jjSrc').onchange=()=>{src=null;clock();save()};for(const i of['jjRoot','jjChord'])$(i).onchange=()=>{hold();save()};
 $('jjBack').onclick=()=>move(g=>g.nudge-=.005);$('jjFwd').onclick=()=>move(g=>g.nudge+=.005);$('jjBeat').onclick=()=>move(g=>g.shift=(g.shift+1)%4);setInterval(()=>on&&info(),500)}
