/**
 * MANNI // DRIVE PROTOCOL
 * Blue Dimension / DJ Jesse Jay
 *
 * Deterministic audio-authority state machine.
 *
 * Boundary:
 *   MANNI holds audio authority. Audio BPM, gain, DSP routing, playback
 *   transport and network state are all in scope.
 *   MANNI never holds lighting authority. No DMX in any form is exposed,
 *   including DMX carried over IP (Art-Net, sACN/E1.31) or over serial
 *   (USB-DMX adapters). Lighting stays on the visual side of the booth, so
 *   a fault in one path can never take the other down with it.
 *
 * Counterpart to FAULI // CHILL PROTOCOL, which holds visual state and no
 * audio authority. The two never cross.
 */
(() => {
  'use strict';

  const STATES = Object.freeze({ IDLE: 'idle', DRIVE: 'drive' });

  const LIMITS = Object.freeze({
    bpmMin: 60,
    bpmMax: 200,
    gainMin: 0,
    gainMax: 1
  });

  const IDLE_STATE = Object.freeze({
    audioBpm: null,
    gain: 0,
    dsp: 'BYPASS',
    playback: 'STOPPED',
    transport: 'IDLE',
    signal: '97.5 MHz',
    headroom: 'NOMINAL',
    control: 'ACTIVE',
    network: 'NOMINAL',
    mode: 'IDLE'
  });

  const DRIVE_STATE = Object.freeze({
    audioBpm: 128,
    gain: 0.8,
    dsp: 'ACTIVE',
    playback: 'RUNNING',
    transport: 'DRIVE',
    signal: '97.5 MHz',
    headroom: 'MANAGED',
    control: 'ACTIVE',
    network: 'NOMINAL',
    mode: 'DRIVE'
  });

  let state = STATES.IDLE;
  let overrides = Object.freeze({});

  function base(nextState = state) {
    return nextState === STATES.DRIVE ? DRIVE_STATE : IDLE_STATE;
  }

  function snapshot(nextState = state) {
    return Object.freeze({ ...base(nextState), ...overrides });
  }

  function clamp(value, min, max) {
    if (typeof value !== 'number' || Number.isNaN(value)) return null;
    return Math.min(max, Math.max(min, value));
  }

  function render(nextState = state) {
    const current = snapshot(nextState);
    const root = document.documentElement;

    root.dataset.manniState = nextState;
    root.style.setProperty('--manni-audio-rate', nextState === STATES.DRIVE ? '1' : '0');

    const hud = document.getElementById('manni-hud');
    if (!hud) return current;

    const fields = {
      audioBpm: current.audioBpm === null ? '—' : current.audioBpm,
      gain: current.gain.toFixed(2),
      dsp: current.dsp,
      playback: current.playback,
      transport: current.transport,
      signal: current.signal,
      headroom: current.headroom,
      control: current.control,
      network: current.network
    };

    Object.entries(fields).forEach(([key, value]) => {
      const node = hud.querySelector(`[data-manni="${key}"]`);
      if (node) node.textContent = value;
    });

    hud.dataset.state = nextState;
    return current;
  }

  function emit(current) {
    window.dispatchEvent(new CustomEvent('manni:statechange', {
      detail: {
        state,
        snapshot: current
      }
    }));
  }

  function transition(nextState) {
    if (!Object.values(STATES).includes(nextState) || nextState === state) {
      return snapshot();
    }

    state = nextState;
    overrides = Object.freeze({});
    const current = render(state);
    emit(current);
    return current;
  }

  function setBpm(value) {
    const next = clamp(value, LIMITS.bpmMin, LIMITS.bpmMax);
    if (next === null) return snapshot();

    overrides = Object.freeze({ ...overrides, audioBpm: next });
    const current = render(state);
    emit(current);
    return current;
  }

  function setGain(value) {
    const next = clamp(value, LIMITS.gainMin, LIMITS.gainMax);
    if (next === null) return snapshot();

    overrides = Object.freeze({ ...overrides, gain: next });
    const current = render(state);
    emit(current);
    return current;
  }

  function mountHud() {
    if (document.getElementById('manni-hud')) return;

    const hud = document.createElement('section');
    hud.id = 'manni-hud';
    hud.setAttribute('aria-label', 'MANNI Drive Protocol Status');
    hud.innerHTML = `
      <header>MANNI // DRIVE PROTOCOL</header>
      <dl>
        <div><dt>AUDIO BPM</dt><dd data-manni="audioBpm"></dd></div>
        <div><dt>GAIN</dt><dd data-manni="gain"></dd></div>
        <div><dt>DSP</dt><dd data-manni="dsp"></dd></div>
        <div><dt>PLAYBACK</dt><dd data-manni="playback"></dd></div>
        <div><dt>TRANSPORT</dt><dd data-manni="transport"></dd></div>
        <div><dt>SIGNAL</dt><dd data-manni="signal"></dd></div>
        <div><dt>HEADROOM</dt><dd data-manni="headroom"></dd></div>
        <div><dt>CONTROL</dt><dd data-manni="control"></dd></div>
        <div><dt>NETWORK</dt><dd data-manni="network"></dd></div>
      </dl>
      <footer>MANNI // AUDIO AUTHORITY<br><span>Sound is mine. Light is not.</span></footer>
    `;

    document.body.appendChild(hud);
    render();
  }

  function injectStyles() {
    if (document.getElementById('manni-styles')) return;

    const style = document.createElement('style');
    style.id = 'manni-styles';
    style.textContent = `
      #manni-hud{position:fixed;left:18px;bottom:18px;z-index:900;width:min(310px,calc(100vw - 36px));padding:16px;border:1px solid rgba(255,183,3,.42);border-radius:12px;background:rgba(5,11,24,.88);backdrop-filter:blur(12px);color:#fff4d9;font:600 10px/1.35 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.08em;box-shadow:0 0 24px rgba(255,183,3,.12)}
      #manni-hud header{margin-bottom:12px;color:#ffb703;font-size:12px;font-weight:800;letter-spacing:.14em}
      #manni-hud dl{display:grid;gap:6px;margin:0}
      #manni-hud dl div{display:flex;justify-content:space-between;gap:14px;border-bottom:1px solid rgba(255,255,255,.07);padding-bottom:4px}
      #manni-hud dt{opacity:.7}
      #manni-hud dd{margin:0;color:#ffb703;font-weight:800;text-align:right}
      #manni-hud footer{margin-top:13px;color:#ffb703;font-size:9px;line-height:1.55}
      #manni-hud footer span{color:#a7b6c7;letter-spacing:.03em}
      @media (max-width:640px){#manni-hud{left:10px;bottom:10px;width:min(280px,calc(100vw - 20px));padding:12px}}
    `;
    document.head.appendChild(style);
  }

  function mount() {
    injectStyles();
    mountHud();
    render(STATES.IDLE);
  }

  // Public API is intentionally audio-authority-only. Nothing here reaches
  // lighting; see scripts/check-manni-boundary.sh for the enforced surface.
  window.MANNI = Object.freeze({
    STATES,
    LIMITS,
    getState: () => state,
    getSnapshot: () => snapshot(),
    setState: transition,
    setBpm,
    setGain,
    render
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount, { once: true });
  } else {
    mount();
  }
})();
