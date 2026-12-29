// <jj80-panel>: Bedienfeld im Shadow DOM. panel.engine = await JJ80.create(ctx); optional panel.ask = ({request,patch,bpm}) => Promise
import {PARAMS,SECTIONS,BANK,isOption} from './jj80-params.mjs';
import {PATTERNS,MODES} from './jj80-engine.mjs';
const LAB={off:'Aus',up:'Auf',updown:'Auf-Ab',random:'Zufall',chord:'Akkord',whole:'Whole',dual:'Dual',split:'Split'};
const css=`:host{--jj-bg:#1b0a26;--jj-pan:#2a1239;--jj-line:#51296a;--jj-ink:#fbeefc;--jj-hot:#ff4fa3;--jj-ice:#58e1f5;display:block;color-scheme:dark;background:var(--jj-bg);color:var(--jj-ink);font:15px/1.4 system-ui,sans-serif;padding:16px;container-type:inline-size}
*{box-sizing:border-box;min-width:0}.row{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px}select,input:not([type=range]),button{font:inherit;color:inherit;min-height:44px;border:1px solid var(--jj-line);border-radius:8px;background:var(--jj-pan);padding:0 10px}
#q{flex:1 1 200px;font-size:16px}#go{background:var(--jj-hot);color:#1b0413;font-weight:600}.g{columns:260px;column-gap:24px}section{break-inside:avoid;border-top:3px solid var(--jj-hot);padding:10px 0}
h3{font-size:16px;margin:0 0 4px}label{display:grid;grid-template-columns:104px minmax(0,1fr) 34px;gap:8px;align-items:center;min-height:44px}label.o{grid-template-columns:104px minmax(0,1fr)}
input[type=range]{width:100%;height:40px;accent-color:var(--jj-hot);touch-action:pan-y}output{color:var(--jj-ice);text-align:right}:focus-visible{outline:2px solid #ffd166}p{margin:0 0 10px;min-height:1.4em}[hidden]{display:none}`;
const sel=(id,l,items)=>`<select id="${id}" aria-label="${l}">${items.map((t,i)=>`<option value="${i}">${t}</option>`).join('')}</select>`;
export class JJ80Panel extends HTMLElement{
 #e=null;#ask=null;#off=null;
 constructor(){super();const r=this.attachShadow({mode:'open'});r.innerHTML=`<style>${css}</style>
<div class="row">${sel('bank','Klang',BANK.map(b=>b[0]))}${sel('part','Part',['Upper','Lower'])}${sel('mode','Tastatur',MODES.map(m=>LAB[m]))}${sel('arp','Muster',PATTERNS.map(p=>LAB[p]))}</div>
<form class="row" id="f" hidden><input id="q" maxlength="400" aria-label="Klang beschreiben" placeholder="Klang beschreiben"><button id="go">Klang bauen</button><button type="button" id="undo">Zurück</button></form><p id="say" role="status"></p>
<div class="g">${SECTIONS.map(([t,ps])=>`<section><h3>${t}</h3>${ps.map(i=>{const d=PARAMS[i];return isOption(i)?`<label class="o">${d[1]}${sel('p'+i,t+' '+d[1],d[2])}</label>`:`<label>${d[1]}<input type="range" id="p${i}" aria-label="${t} ${d[1]}" min="${d[2]??0}" max="${d[3]??100}"><output></output></label>`}).join('')}</section>`).join('')}</div>`;
  const $=this.$=i=>r.getElementById(i);
  PARAMS.forEach((d,i)=>$('p'+i).addEventListener('input',()=>{if(!this.#e)return;let v=+$('p'+i).value;if(i===19)v=v<36?0:v>84?100:v;this.#e.setParam(i,v)}));
  $('bank').onchange=()=>this.#e?.loadPreset(BANK[$('bank').value][0]);$('part').onchange=()=>this.#e?.setPart(+$('part').value);$('mode').onchange=()=>this.#e?.setMode(+$('mode').value);$('arp').onchange=()=>this.#e?.setPattern(+$('arp').value);
  $('undo').onclick=()=>{$('say').textContent=this.#e?.undo()?'Letzter Klang ist wieder da.':'Nichts zum Zurücknehmen.'};
  $('f').onsubmit=async ev=>{ev.preventDefault();const q=$('q').value.trim();if(!q||!this.#e)return;$('go').disabled=true;$('say').textContent='Klang wird gebaut …';
   try{const x=await this.#e.design(q,this.#ask);$('say').textContent=`${x.name}: ${x.why}`}catch(e){$('say').textContent='Das hat nicht geklappt, der Klang bleibt unverändert. '+(e?.message||'')}$('go').disabled=false}}
 set ask(f){this.#ask=f;this.$('f').hidden=!f}
 get engine(){return this.#e}
 set engine(e){this.#off?.abort();this.#e=e;if(!e)return;const s=(this.#off=new AbortController()).signal;
  e.addEventListener('param',({detail:d})=>d.part===e.part&&this.#draw(d.index,d.value),{signal:s});e.addEventListener('patch',()=>this.refresh(),{signal:s});e.addEventListener('settings',()=>this.refresh(),{signal:s});this.refresh()}
 #draw(i,v){const x=this.$('p'+i);x.value=i===19?(v===0?35:v===100?85:v):v;if(!isOption(i))x.nextElementSibling.textContent=v}
 refresh(){const e=this.#e;if(!e)return;e.patches[e.part].forEach((v,i)=>this.#draw(i,v));this.$('part').value=e.part;this.$('mode').value=e.settings.mode;this.$('arp').value=e.settings.arp;this.$('bank').value=BANK.findIndex(b=>b[0]===e.names[e.part])}
}
if(!customElements.get('jj80-panel'))customElements.define('jj80-panel',JJ80Panel);
