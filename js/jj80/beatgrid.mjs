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

// Only use measured, reasonably confident beat grids. This is beat-phase
// alignment (not downbeat/bar detection or hardware-output synchronization).
export function phaseDifference(master, follower) {
  const valid = d => d && d.playing && Number.isFinite(d.position) &&
    Number.isFinite(d.rate) && d.rate > 0 &&
    Number.isFinite(d.grid?.bpm) && d.grid.bpm > 0 &&
    Number.isFinite(d.grid.firstBeatSec) &&
    Number.isFinite(d.grid.confidence) && d.grid.confidence >= 0.35;
  if (!valid(master) || !valid(follower) || master.id === follower.id) return null;
  const mb = master.grid.bpm * master.rate, fb = follower.grid.bpm * follower.rate;
  const beat = d => (d.position - d.grid.firstBeatSec) * d.grid.bpm / 60;
  const diff = beat(master) - beat(follower);
  const correctionBeats = ((diff + 0.5) % 1 + 1) % 1 - 0.5;
  return { correctionBeats, errorMs: correctionBeats * 60000 / fb, bpmDelta: mb - fb };
}

// One explicit correction; never silently move outside a loop or the track.
export function phaseAlignment(master, follower) {
  const d = phaseDifference(master, follower);
  if (!d) return { ok: false, reason: 'grid' };
  if (Math.abs(d.bpmDelta) > 0.05) return { ok: false, reason: 'tempo' };
  const position = follower.position + d.correctionBeats * 60 / follower.grid.bpm;
  const min = follower.looping ? follower.loopStart : 0;
  const max = follower.looping ? follower.loopEnd : follower.duration;
  if (!Number.isFinite(min) || !Number.isFinite(max) || min < 0 || max <= min ||
      position < min || position >= max) return { ok: false, reason: 'bounds' };
  return { ok: true, position, ...d };
}

// Bounded, opt-in observational diagnostics. A missing sample or clock gap is
// evidence of an interrupted test, not zero drift. Wall-clock and audio-clock
// measurements are separate. Does not measure physical soundcard output.
export function phaseMonitor({ master, follower, started, durationMs = 1800000 }) {
  if (![master, follower].every(n => Number.isInteger(n) && n >= 1 && n <= 4) ||
      master === follower || !Number.isFinite(started) ||
      !Number.isFinite(durationMs) || durationMs <= 0 || durationMs > 1800000) {
    throw new RangeError('invalid diagnostic configuration');
  }
  const errors = [];
  let last = started, elapsed = 0, missing = 0, gaps = 0, maxGapMs = 0;
  let samples = 0, bpmDeltaMax = 0, audioStart = null, audioEnd = null;
  let ended = false, finished = false, interrupted = false;
  let invalidAudioClock = 0, invalidWallClock = 0, audioWallStart = null;
  let maxAudioDriftMs = 0;
  // Tight enough for short diagnostic fixtures; cap at the original 2 s
  // tolerance for the 30-minute browser measurement (not hardware latency).
  const clockToleranceMs = Math.min(2000, durationMs * 0.05);
  return {
    sample(now, difference, audioTime) {
      if (ended) return false;
      if (!Number.isFinite(now) || now < last || (samples > 0 && now === last)) {
        invalidWallClock++;
        ended = true;
        return false;
      }
      const gap = now - last;
      if (gap > 2000) gaps++;
      maxGapMs = Math.max(maxGapMs, gap);
      last = now;
      elapsed = Math.min(now - started, durationMs);
      samples++;
      if (!Number.isFinite(audioTime) || audioTime < 0 ||
          (audioEnd !== null && (audioTime < audioEnd || (gap >= 100 && audioTime === audioEnd)))) {
        invalidAudioClock++;
      } else {
        if (audioStart === null) {
          audioStart = audioTime;
          audioWallStart = now;
        }
        audioEnd = audioTime;
        const drift = Math.abs((audioEnd - audioStart) * 1000 - (now - audioWallStart));
        if (!Number.isFinite(drift)) invalidAudioClock++;
        else {
          maxAudioDriftMs = Math.max(maxAudioDriftMs, drift);
          if (drift > clockToleranceMs) invalidAudioClock++;
        }
      }
      if (difference && Number.isFinite(difference.errorMs) && Number.isFinite(difference.bpmDelta)) {
        if (errors.length < 7201) errors.push(Math.abs(difference.errorMs));
        else missing++;
        bpmDeltaMax = Math.max(bpmDeltaMax, Math.abs(difference.bpmDelta));
      } else missing++;
      if (now - started >= durationMs || samples >= 7201) {
        finished = now - started >= durationMs;
        ended = true;
      }
      return !ended;
    },
    stop(reason) { if (!finished && reason) interrupted = true; ended = true; },
    report() {
      const sorted = errors.slice().sort((a,b) => a-b);
      return {
        schema: 'ivdj.phase-diagnostics/1', master, follower,
        requestedMs: durationMs, elapsedMs: elapsed, samples, validSamples: errors.length,
        missingSamples: missing, gapCount: gaps, maxGapMs,
        phaseP95Ms: sorted.length ? sorted[Math.ceil(sorted.length * .95)-1] : null,
        phaseMaxMs: sorted.length ? sorted.at(-1) : null,
        tempoDeltaMaxBpm: errors.length ? bpmDeltaMax : null,
        audioClockSeconds: audioStart !== null ? audioEnd - audioStart : null,
        clockValidation: 'monotonic-audio-wall/1', invalidAudioClock, invalidWallClock,
        maxAudioDriftMs, clockToleranceMs, interrupted,
        complete: finished && !interrupted && !missing && !gaps &&
          !invalidAudioClock && !invalidWallClock && audioStart !== null &&
          audioEnd > audioStart &&
          (audioEnd - audioStart) * 1000 >= durationMs - clockToleranceMs &&
          Math.abs((audioEnd - audioStart) * 1000 - (last - started)) <= clockToleranceMs,
        ended, scope: 'beat-grid-and-browser-clock', physicalAudioVerified: false
      };
    }
  };
}
