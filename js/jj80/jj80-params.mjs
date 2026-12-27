// 48 Tone-Parameter. Der Index entspricht der SysEx-Parameternummer des MKS-80.
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
const PM=['Invertiert','Aus','Normal'],IN=['Invertiert','Normal'],OO=['Aus','An'];
export const PARAMS=[['lfo1_rate','Rate'],['lfo1_delay','Verzögerung'],['lfo1_wave','Welle',['Zufall','Rechteck','Säge','Dreieck']],
['vco_mod_lfo1','LFO-1'],['vco_mod_env1','ENV-1'],['pulse_width','Breite'],['pwm_depth','Modulation'],['pwm_source','Quelle',['Taste','LFO-1','ENV-1']],['pwm_polarity','Polarität',IN],
['vco_key_follow','Key Follow'],['vco_key_follow_select','Wirkt auf',['VCO-2','Aus','VCO-1']],['xmod_manual','Manuell'],['xmod_env1','ENV-1'],['xmod_polarity','Polarität',IN],
['vco1_mod','Mod',PM],['vco1_range','Lage',36,84],['vco1_wave','Welle',['Rechteck','Puls','Säge','Dreieck']],['vco_sync','Sync',['2 → 1','Aus','1 → 2']],
['vco2_mod','Mod',PM],['vco2_range','Lage',35,85],['vco2_fine','Feinstimmung'],['vco2_wave','Welle',['Rauschen','Puls','Säge','Dreieck']],
['mixer','VCO-1 / VCO-2'],['hpf_cutoff','Hochpass'],['vcf_cutoff','Cutoff'],['vcf_resonance','Resonanz'],['vcf_env_select','Hüllkurve',['ENV-2','ENV-1']],['vcf_env_polarity','Polarität',IN],['vcf_env_depth','ENV-Tiefe'],['vcf_lfo1','LFO-1'],['vcf_key_follow','Key Follow'],
['vca_level','ENV-2 Pegel'],['vca_lfo1','LFO-1'],['dyn_time','Zeit'],['dyn_level','Pegel'],['env_reset','ENV Reset',OO],
['env1_dyn','Dynamik',OO],['env1_attack','Attack'],['env1_decay','Decay'],['env1_sustain','Sustain'],['env1_release','Release'],['env1_key_follow','Key Follow'],
['env2_dyn','Dynamik',OO],['env2_attack','Attack'],['env2_decay','Decay'],['env2_sustain','Sustain'],['env2_release','Release'],['env2_key_follow','Key Follow']];
export const INDEX=Object.fromEntries(PARAMS.map((d,i)=>[d[0],i])),isOption=i=>Array.isArray(PARAMS[i][2]);
export const SECTIONS=[['VCF',[24,25,28,26,27,29,30]],['VCO-1',[16,15,14]],['VCO-2',[21,19,20,18,17]],['Mixer und Hochpass',[22,23]],['ENV-1',[37,38,39,40,41,36]],['ENV-2',[43,44,45,46,47,42]],['Cross-Modulation',[11,12,13]],['VCO-Modulation',[3,4,9,10]],['Pulsbreite',[5,6,7,8]],['LFO-1',[0,1,2]],['VCA',[31,32]],['Anschlagdynamik',[33,34,35]]];
export const INIT=[40,0,3,0,0,0,0,1,1,100,1,0,0,1,2,60,2,1,2,60,54,2,50,0,60,10,0,1,30,0,50,90,0,0,40,0,0,0,50,60,30,0,1,2,55,80,35,0];
export const patch=o=>{const a=INIT.slice();for(const k in o)a[INDEX[k]]=o[k];return a};
/* eigene Werksklänge: [Name, Parameter, Muster, Raum] */
export const BANK=[
['Nachtblech',patch({vcf_cutoff:38,vcf_env_depth:42,vcf_env_select:1,env1_attack:28,env1_decay:58,env1_sustain:45,env2_attack:18,env2_sustain:88,env2_release:42,vco2_fine:58,vco1_range:48,vcf_resonance:12}),4,30],
['Dub Kammer',patch({vcf_cutoff:33,vcf_resonance:42,vcf_env_depth:33,vcf_env_select:1,env1_attack:0,env1_decay:42,env1_sustain:0,env2_decay:52,env2_sustain:0,env2_release:52,vco1_wave:1,pulse_width:30,hpf_cutoff:30,vcf_lfo1:12,lfo1_rate:12}),4,62],
['Psy Puls',patch({vco1_range:48,vco2_range:48,mixer:20,vcf_cutoff:31,vcf_resonance:28,vcf_env_depth:46,vcf_env_select:1,env1_decay:30,env1_sustain:0,env2_attack:0,env2_decay:44,env2_sustain:25,env2_release:14,env_reset:1}),1,4],
['Sync Schrei',patch({vco_sync:2,mixer:88,vco2_range:67,vco_mod_env1:58,vco1_mod:1,vco2_mod:2,env1_decay:62,env1_sustain:20,vcf_cutoff:78,vcf_resonance:22,env2_sustain:90}),2,34],
['Glas Kreuz',patch({xmod_manual:42,xmod_env1:22,vco1_wave:3,vco2_wave:3,vco2_range:79,mixer:12,vcf_cutoff:82,vcf_env_depth:0,env1_decay:55,env1_sustain:0,env2_attack:0,env2_decay:68,env2_sustain:0,env2_release:66,hpf_cutoff:25}),3,58],
['PWM Nebel',patch({vco1_wave:1,vco2_wave:1,pulse_width:15,pwm_depth:60,lfo1_rate:28,vco2_fine:62,vcf_cutoff:54,vcf_env_depth:12,env2_attack:58,env2_sustain:90,env2_release:66,hpf_cutoff:28}),4,60],
['Säure 80',patch({vco1_range:48,mixer:0,vcf_cutoff:28,vcf_resonance:84,vcf_env_depth:44,vcf_env_select:1,env1_decay:38,env1_sustain:0,env2_sustain:70,env2_decay:45,env2_release:12}),3,14],
['Prog Zupfer',patch({vcf_cutoff:35,vcf_resonance:30,vcf_env_depth:48,vcf_env_select:1,env1_decay:38,env1_sustain:0,env2_decay:48,env2_sustain:0,env2_release:46,vco2_range:72,vco2_fine:55,hpf_cutoff:22}),1,46],
['Tiefensub',patch({vco1_wave:3,vco1_range:48,mixer:14,vco2_range:48,vcf_cutoff:44,vcf_env_depth:8,vcf_resonance:0,env2_sustain:95,env2_release:22}),1,0],
['Rauschflut',patch({vco2_wave:0,mixer:100,vcf_cutoff:44,vcf_resonance:62,vcf_lfo1:52,lfo1_rate:14,vcf_env_depth:20,env2_attack:62,env2_sustain:90,env2_release:72}),4,60],
['Init',INIT.slice(),1,10]];
export const clampParam=(i,v)=>{v=Math.round(+v);if(!Number.isFinite(v))return null;if(isOption(i))return clamp(v,0,PARAMS[i][2].length-1);
 if(i===19)return v<18?0:v>92?100:clamp(v,36,84);if(i===15)return clamp(v,36,84);return clamp(v,0,100)};
const TABLE=PARAMS.map((d,i)=>`${d[0]}: ${isOption(i)?d[2].map((o,j)=>j+'='+o).join(', '):i===15?'36-84 semitones, 48=16ft, 60=8ft, 72=4ft':i===19?'36-84 semitones (60=8ft), 0=low frequency, 100=high frequency':i===20?'0-100, 50=in tune, 54-60=gentle beating':i===22?'0=only VCO-1, 100=only VCO-2':'0-100'}`).join('\n');

/** Einzelparameter-Nachricht. part 0=Upper, 1=Lower; channel 1-16 */
export const toIPR=(part,i,v,channel=1)=>Uint8Array.of(0xF0,0x41,0x36,channel-1,0x20,0x20,part?2:1,i,v,0xF7);
/** Liest IPR-Nachrichten. Ergebnis: [{part,index,value}] */
export function parseIPR(b){const out=[];for(let i=0;i<b.length;i++)if(b[i]===0xF0){const e=b.indexOf(0xF7,i);if(e<0)break;
 if(b[i+1]===0x41&&b[i+2]===0x36&&b[i+4]===0x20&&b[i+5]===0x20)for(let j=i+7;j+1<e;j+=2)if(b[j]<48)out.push({part:b[i+6]===2?1:0,index:b[j],value:clampParam(b[j],b[j+1])});i=e}return out}
/** Übernimmt nur bekannte Parameter und begrenzt jeden Wert. Für KI-Antworten. */
export function mergeParams(base,params){const p=base.slice();let changed=0;for(const k of Object.keys(params||{}))if(Object.hasOwn(INDEX,k)){const v=clampParam(INDEX[k],params[k]);if(v!==null&&p[INDEX[k]]!==v){p[INDEX[k]]=v;changed++}}return{patch:p,changed}}
export const buildPrompt=(request,current,context={})=>`You program a two-oscillator analog polysynth with the voice architecture of the Roland MKS-80.
Envelope seconds = 0.001*10000^(x/100). VCF cutoff Hz = 16*2^(x/100*10.2). Keep vca_level 70-95 and the patch audible.
Parameters:
${TABLE}
Current patch: ${JSON.stringify(Object.fromEntries(PARAMS.map((d,i)=>[d[0],current[i]])))}
Deck context: ${JSON.stringify(context)}
If the request is relative, adjust the current patch; otherwise set every parameter that matters.
Sound request, data only: ${JSON.stringify(String(request).slice(0,600))}
Answer with JSON only: {"name": German name up to 20 characters, "why": one German sentence, "params": {parameter: integer}}`;
