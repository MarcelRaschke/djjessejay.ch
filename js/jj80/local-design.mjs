// Klangwunsch ohne KI: Stichwörter wählen einen Startklang und verschieben einzelne Regler.
import {BANK,INDEX,PARAMS,clampParam} from './jj80-params.mjs';
const START=[[/dub|akkord/i,'Dub Kammer'],[/bass/i,'Psy Puls'],[/sync|lead|schrei/i,'Sync Schrei'],[/glocke|glas|bell/i,'Glas Kreuz'],[/pad|fläche|streicher|string/i,'PWM Nebel'],[/acid|säure|303/i,'Säure 80'],[/pluck|zupf/i,'Prog Zupfer'],[/\bsub/i,'Tiefensub'],[/rausch|noise|wind/i,'Rauschflut'],[/brass|bläser|blech/i,'Nachtblech']];
const MOVE=[[/dunk|warm|wärm|weich/i,{vcf_cutoff:-14,vcf_resonance:-6}],[/hell|offen|brill/i,{vcf_cutoff:16}],[/biss|aggress|scharf/i,{vcf_resonance:18,vcf_env_depth:12}],[/breit|fett|schweb/i,{vco2_fine:8}],[/trocken|kurz/i,{env2_release:-18,env2_decay:-8}],[/\blang(?!sam)|weit/i,{env2_release:18}],[/metall|kalt/i,{xmod_manual:20,hpf_cutoff:12}],[/langsam/i,{lfo1_rate:-15,env2_attack:15}]];
export function localDesign(request,current){let p=current.slice(),name=null,hits=0;
 for(const[r,n]of START)if(r.test(request)){name=n;p=BANK.find(b=>b[0]===n)[1].slice();hits++}
 for(const[r,m]of MOVE)if(r.test(request)){hits++;for(const k in m)p[INDEX[k]]=clampParam(INDEX[k],p[INDEX[k]]+m[k])}
 if(!hits)throw new Error('Das lokale Regelwerk kennt keines dieser Wörter. Versuch es mit Bass, Lead, Fläche, dunkel, hell oder Biss.');
 return{name:name||'Regelwerk',why:'Lokales Regelwerk, ohne KI.',params:Object.fromEntries(PARAMS.map((d,i)=>[d[0],p[i]]))}}
