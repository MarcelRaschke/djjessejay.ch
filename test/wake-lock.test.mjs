import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createWakeLockGuard, WAKE_STATES } from '../js/jj80/wake-lock.mjs';

// Attrappe für WakeLockSentinel: EventTarget mit release() und Freigabe durch das System.
function sentinelMock() {
  const t = new EventTarget();
  t.released = false;
  t.releaseCalls = 0;
  t.release = async () => {
    t.releaseCalls++;
    if (!t.released) { t.released = true; t.dispatchEvent(new Event('release')); }
  };
  t.systemRelease = () => { t.released = true; t.dispatchEvent(new Event('release')); };
  return t;
}

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function setup({ secure = true, hidden = false, requestImpl } = {}) {
  const calls = [];
  const statuses = [];
  const sentinels = [];
  const nav = {
    wakeLock: {
      request: requestImpl || (async (type) => {
        calls.push(type);
        const s = sentinelMock();
        sentinels.push(s);
        return s;
      }),
    },
  };
  const doc = { hidden };
  const guard = createWakeLockGuard({
    nav, isSecureContext: secure, doc,
    onStatus: (s) => statuses.push(s),
  });
  return { guard, nav, doc, calls, statuses, sentinels };
}

const last = (arr) => arr[arr.length - 1];

test('start fordert den Bildschirm-Lock an und meldet aktiv', async () => {
  const { guard, calls, statuses, sentinels } = setup();
  assert.equal(await guard.start(), true);
  assert.deepEqual(calls, ['screen']);
  assert.equal(guard.isHeld(), true);
  assert.equal(last(statuses).state, WAKE_STATES.ACTIVE);
  assert.equal(sentinels[0].released, false);
});

test('stop gibt die Sperre frei und fordert danach nichts mehr an', async () => {
  const { guard, calls, statuses, sentinels } = setup();
  await guard.start();
  assert.equal(guard.stop(), true);
  assert.equal(guard.isHeld(), false);
  assert.equal(guard.isWanted(), false);
  assert.equal(sentinels[0].releaseCalls, 1);
  assert.equal(last(statuses).state, WAKE_STATES.STOPPED);
  // Nach stop bleibt der Zustand still: kein erneutes Anfordern bei Sichtbarkeit.
  await guard.onVisible();
  assert.deepEqual(calls, ['screen']);
});

test('stop ohne gehaltene Sperre ist folgenlos', () => {
  const { guard, statuses } = setup();
  assert.equal(guard.stop(), false);
  assert.equal(statuses.length, 0);
});

test('fehlende API: klare Meldung, kein Fehler, keine Anforderung', async () => {
  const statuses = [];
  const guard = createWakeLockGuard({
    nav: {}, isSecureContext: true, doc: { hidden: false },
    onStatus: (s) => statuses.push(s),
  });
  assert.equal(guard.probe(), false);
  assert.equal(statuses[0].state, WAKE_STATES.UNAVAILABLE);
  assert.match(statuses[0].text, /nicht verfügbar/);
  assert.equal(await guard.start(), false);
  assert.equal(guard.isHeld(), false);
  assert.equal(last(statuses).state, WAKE_STATES.UNAVAILABLE);
});

test('unsichere Herkunft (kein HTTPS): Meldung nennt den Grund', () => {
  const { guard, statuses } = setup({ secure: false });
  assert.equal(guard.probe(), false);
  assert.match(statuses[0].text, /HTTPS/);
});

test('abgelehnte Anforderung wird gemeldet, ohne zu werfen', async () => {
  const err = Object.assign(new Error('denied'), { name: 'NotAllowedError' });
  const { guard, statuses } = setup({ requestImpl: async () => { throw err; } });
  assert.equal(await guard.start(), false);
  assert.equal(guard.isHeld(), false);
  assert.equal(last(statuses).state, WAKE_STATES.UNAVAILABLE);
  assert.match(last(statuses).text, /NotAllowedError/);
});

test('Stop während laufender Anforderung gibt die späte Sperre sofort frei', async () => {
  const d = deferred();
  const late = sentinelMock();
  const { guard } = setup({ requestImpl: () => d.promise });
  const pending = guard.start();
  guard.stop();
  d.resolve(late);
  assert.equal(await pending, false);
  assert.equal(guard.isHeld(), false);
  assert.equal(late.releaseCalls, 1);
});

test('Freigabe durch den Browser wird gemeldet und Zustand bereinigt', async () => {
  const { guard, statuses, sentinels } = setup();
  await guard.start();
  sentinels[0].systemRelease();
  assert.equal(guard.isHeld(), false);
  assert.equal(guard.isWanted(), true);
  assert.equal(last(statuses).state, WAKE_STATES.RELEASED);
});

test('Browser-Freigabe nach stop ist keine zweite Meldung', async () => {
  const { guard, statuses, sentinels } = setup();
  await guard.start();
  guard.stop();
  const count = statuses.length;
  sentinels[0].systemRelease();
  assert.equal(statuses.length, count);
});

test('Tab verdeckt: keine Anforderung; sichtbar wieder: Anforderung, weil Messung noch läuft', async () => {
  const { guard, doc, calls, statuses } = setup({ hidden: true });
  assert.equal(await guard.start(), false);
  assert.equal(last(statuses).state, WAKE_STATES.WAITING);
  assert.deepEqual(calls, []);
  doc.hidden = false;
  assert.equal(await guard.onVisible(), true);
  assert.deepEqual(calls, ['screen']);
});

test('onVisible ohne laufende Messung tut nichts', async () => {
  const { guard, calls } = setup();
  assert.equal(await guard.onVisible(), false);
  assert.deepEqual(calls, []);
});

test('onVisible mit noch gehaltener Sperre fordert nicht erneut an', async () => {
  const { guard, calls } = setup();
  await guard.start();
  assert.equal(await guard.onVisible(), true);
  assert.deepEqual(calls, ['screen']);
});

test('probe meldet Bereitschaft, ohne eine Sperre anzufordern', () => {
  const { guard, calls, statuses } = setup();
  assert.equal(guard.probe(), true);
  assert.equal(statuses[0].state, WAKE_STATES.IDLE);
  assert.deepEqual(calls, []);
});

test('Anbindung in ivdj-supreme.html: Modul, Start, Stopp, Sichtbarkeit und Statuszeile', () => {
  const html = readFileSync(new URL('../ivdj-supreme.html', import.meta.url), 'utf8');
  assert.match(html, /import\('\.\/js\/jj80\/wake-lock\.mjs'\)/);
  assert.match(html, /id="diagWake"/);
  assert.match(html, /wakeGuard\.start\(\)/);
  const stop = html.split('function stopDiag(reason) {')[1].split('\n  }')[0];
  assert.match(stop, /wakeGuard\.stop\(\)/);
  assert.match(html, /visibilitychange', function \(\) \{ if \(!document\.hidden && wakeGuard\) \{ wakeGuard\.onVisible\(\)/);
  // Die bestehende Regel bleibt: Tab verdeckt beendet die Messung.
  assert.match(html, /visibilitychange', function \(\) \{ if \(document\.hidden\) \{ stopDiag\('tab-hidden'\)/);
});

test('Wake-Lock-Modul enthält keine Netzwerkaufrufe', () => {
  const src = readFileSync(new URL('../js/jj80/wake-lock.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /https?:\/\/|\bfetch\(|\beval\(/);
});

// Führt die echten Diagnose-Handler aus. Nur der dynamische Import und die
// Browser-/Audio-APIs werden kontrolliert, damit die Laderace reproduzierbar ist.
function delayedPageImport() {
  const html = readFileSync(new URL('../ivdj-supreme.html', import.meta.url), 'utf8');
  const start = html.indexOf('  var diag = null,');
  const end = html.indexOf('  // Playhead / time refresh.', start);
  assert.ok(start >= 0 && end > start);
  const src = html.slice(start, end);
  const importExpr = "import('./js/jj80/wake-lock.mjs')";
  assert.ok(src.includes(importExpr));
  const pending = deferred();
  const { nav, calls, sentinels, doc } = setup();
  const elements = new Map();
  function element(id) {
    if (!elements.has(id)) {
      elements.set(id, Object.assign(new EventTarget(), { textContent: '',
        value: id === 'diagMaster' ? '1' : id === 'diagFollower' ? '2' : '' }));
    }
    return elements.get(id);
  }
  const report = { master: 1, follower: 2, elapsedMs: 0, validSamples: 1,
    samples: 1, phaseP95Ms: null, gapCount: 0 };
  runInNewContext(src.replace(importExpr, 'loadWakeLock()'), {
    $: element,
    loadWakeLock: () => pending.promise,
    navigator: nav,
    window: Object.assign(new EventTarget(), { isSecureContext: true }),
    document: Object.assign(new EventTarget(), doc),
    localStorage: { getItem: () => null, setItem() {} },
    performance: { now: () => 0 },
    ctx: Object.assign(new EventTarget(), { state: 'running', currentTime: 0 }),
    decks: [{ snapshot: () => ({}) }, { snapshot: () => ({}) }],
    phaseTools: { phaseDifference: () => ({}), phaseMonitor: () => ({
      sample: () => true, report: () => report, stop() {},
    }) },
    setInterval: () => 1,
    clearInterval() {},
  });
  return {
    calls, sentinels,
    status: () => element('diagWake').textContent,
    start: () => element('diagStart').dispatchEvent(new Event('click')),
    stop: () => element('diagStop').dispatchEvent(new Event('click')),
    finishImport: async () => {
      pending.resolve({ createWakeLockGuard });
      await new Promise(setImmediate);
    },
  };
}

test('bereits laufende Messung aktiviert Wake-Lock nach verzögertem Import', async () => {
  const page = delayedPageImport();
  page.start();
  assert.match(page.status(), /noch geladen/);
  assert.deepEqual(page.calls, []);
  await page.finishImport();
  assert.deepEqual(page.calls, ['screen']);
  assert.match(page.status(), /Wake-Lock aktiv/);
  page.stop();
  assert.equal(page.sentinels[0].releaseCalls, 1);
});

test('vor Importende gestoppte Messung fordert keine verspätete Sperre an', async () => {
  const page = delayedPageImport();
  page.start();
  page.stop();
  await page.finishImport();
  assert.deepEqual(page.calls, []);
  assert.match(page.status(), /Wake-Lock bereit/);
});
