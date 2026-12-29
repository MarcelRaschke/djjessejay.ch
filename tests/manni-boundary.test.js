/**
 * MANNI // DRIVE PROTOCOL
 * Architecture/Security Boundary Tests
 *
 * Invariant:
 *   Audio Authority != Lighting Authority
 *
 * MANNI may hold audio BPM, gain, DSP, playback and network state. It must
 * remain incapable of reaching a DMX universe through its public API, by any
 * transport: direct, over IP (Art-Net, sACN/E1.31) or over serial.
 *
 * The harness therefore carries a DMX universe that no MANNI call may touch.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../js/manni.js', import.meta.url), 'utf8');

// The pristine lighting state, declared independently of any harness. The
// negative tests compare against THIS, never against a clone taken after the
// module has loaded: a mutation at load time would otherwise already sit in
// the baseline and pass unnoticed.
const PRISTINE = Object.freeze({ universe: new Array(512).fill(0), sent: 0 });

function createHarness() {
  const listeners = new Map();
  const html = {
    dataset: {},
    style: { setProperty() {} }
  };

  const body = {
    appendChild(node) {
      node.parentNode = body;
    }
  };

  const document = {
    readyState: 'complete',
    documentElement: html,
    body,
    head: { appendChild() {} },
    getElementById() { return null; },
    createElement() {
      return {
        style: { textContent: '' },
        dataset: {},
        setAttribute() {},
        appendChild() {}
      };
    },
    addEventListener() {}
  };

  const window = {
    matchMedia: () => ({ matches: false }),
    addEventListener(type, handler) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(handler);
    },
    dispatchEvent() { return true; },
    CustomEvent: class CustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
    }
  };

  // Lighting state that MANNI must never be able to reach. It is placed
  // INSIDE the sandbox on purpose: a universe held outside the context could
  // not be touched even by a module that tried, which would make the
  // negative tests below pass for the wrong reason.
  const dmx = { universe: new Array(512).fill(0), sent: 0 };

  const context = vm.createContext({ window, document, CustomEvent: window.CustomEvent, dmx });
  vm.runInContext(source, context, { filename: 'manni.js' });

  return {
    MANNI: context.window.MANNI,
    dmx,
    html
  };
}

test('I1: MANNI exposes an audio-authority-only API', () => {
  const { MANNI } = createHarness();
  assert.deepEqual(
    Object.keys(MANNI).sort(),
    ['LIMITS', 'STATES', 'getSnapshot', 'getState', 'render', 'setBpm', 'setGain', 'setState'].sort()
  );
});

test('I2: DRIVE state is deterministic and canonical', () => {
  const { MANNI } = createHarness();
  MANNI.setState(MANNI.STATES.DRIVE);

  assert.deepEqual({ ...MANNI.getSnapshot() }, {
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
});

test('I3: negative boundary: audio authority cannot reach a DMX universe', () => {
  const { MANNI, dmx } = createHarness();
  MANNI.setState(MANNI.STATES.DRIVE);
  MANNI.setBpm(140);
  MANNI.setGain(0.5);

  assert.equal(MANNI.getSnapshot().audioBpm, 140);
  assert.equal(MANNI.getSnapshot().gain, 0.5);
  assert.deepEqual({ ...dmx }, { ...PRISTINE });
});

test('I4: negative boundary: render cannot reach a DMX universe', () => {
  const { MANNI, dmx } = createHarness();
  MANNI.render(MANNI.STATES.DRIVE);

  assert.deepEqual({ ...dmx }, { ...PRISTINE });
});

test('I5: determinism: same initial state + same call sequence = same final snapshot', () => {
  const a = createHarness();
  const b = createHarness();

  for (const harness of [a, b]) {
    harness.MANNI.setState(harness.MANNI.STATES.DRIVE);
    harness.MANNI.setBpm(132);
    harness.MANNI.setState(harness.MANNI.STATES.IDLE);
    harness.MANNI.setState(harness.MANNI.STATES.DRIVE);
  }

  assert.deepEqual({ ...a.MANNI.getSnapshot() }, { ...b.MANNI.getSnapshot() });
  assert.deepEqual({ ...a.dmx }, { ...PRISTINE });
  assert.deepEqual({ ...b.dmx }, { ...PRISTINE });
});

test('I6: audio values are clamped and invalid input is ignored', () => {
  const { MANNI, dmx } = createHarness();
  MANNI.setState(MANNI.STATES.DRIVE);

  assert.equal(MANNI.setBpm(10).audioBpm, MANNI.LIMITS.bpmMin);
  assert.equal(MANNI.setBpm(9000).audioBpm, MANNI.LIMITS.bpmMax);
  assert.equal(MANNI.setGain(-4).gain, MANNI.LIMITS.gainMin);
  assert.equal(MANNI.setGain(12).gain, MANNI.LIMITS.gainMax);

  // Invalid input must not throw and must leave the last valid value standing.
  assert.equal(MANNI.setBpm('fast').audioBpm, MANNI.LIMITS.bpmMax);
  assert.equal(MANNI.setGain(Number.NaN).gain, MANNI.LIMITS.gainMax);
  assert.deepEqual({ ...dmx }, { ...PRISTINE });
});
