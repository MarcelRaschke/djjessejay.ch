import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { once } from 'node:events';
import http from 'node:http';
const require = createRequire(import.meta.url);
const express = require('express');
const { createClientIpResolver } = require('../honeypot/honeypot-client-ip');
const { createAlertSender } = require('../honeypot/honeypot-alerts');
const peerRequest = (peer, header) => ({ socket: { remoteAddress: peer }, headers: { 'cf-connecting-ip': header }, ip: '192.0.2.200' });

test('untrusted and missing proxy configuration ignores forged client headers', () => {
  const resolve = createClientIpResolver();
  assert.equal(resolve(peerRequest('127.0.0.1', '198.51.100.1')), '127.0.0.1');
  assert.equal(resolve(peerRequest('203.0.113.4', '198.51.100.1')), '203.0.113.4');
  assert.equal(resolve(peerRequest('::ffff:203.0.113.4', '198.51.100.1')), '203.0.113.4');
});

test('explicit proxy trust separates clients, canonicalizes IPv6 and rejects invalid/duplicate headers', () => {
  const resolve = createClientIpResolver('127.0.0.1/32,2001:db8:1::/64');
  assert.equal(resolve(peerRequest('127.0.0.1', '198.51.100.1')), '198.51.100.1');
  assert.equal(resolve(peerRequest('::ffff:127.0.0.1', '198.51.100.2')), '198.51.100.2');
  assert.equal(resolve(peerRequest('2001:db8:1::1', '2001:0db8:2:0:0:0:0:1')), '2001:db8:2::1');
  for (const header of ['bad', '198.51.100.1,198.51.100.2', ['198.51.100.1'], 'fe80::1%eth0']) {
    assert.equal(resolve(peerRequest('127.0.0.1', header)), '127.0.0.1');
  }
  assert.equal(resolve({ ...peerRequest('127.0.0.1', '198.51.100.1'), rawHeaders: ['CF-Connecting-IP', '198.51.100.1', 'cf-connecting-ip', '198.51.100.2'] }), '127.0.0.1');
  for (const value of ['0.0.0.0/0', '::/0', '127.0.0.1/33', 'hostname', '127.0.0.1,', '::ffff:0:0/96']) {
    assert.throws(() => createClientIpResolver(value));
  }
});

const alert = { type: 'scanning_behavior', message: 'Synthetic alert' };
const hit = { ip: '198.51.100.1', path: '/api/users', timestamp: new Date().toISOString() };
const alertConfig = { alerts: { enableAlerts: true, webhookUrl: 'https://example.invalid/SECRET', emailTo: '' } };
function sender(fetch, extras = {}) {
  const errors = [], warnings = [], waits = [];
  return { send: createAlertSender(alertConfig, { fetch, sleep: async ms => { waits.push(ms); },
    env: {}, logger: { error: m => errors.push(m), warn: m => warnings.push(m) }, ...extras }), errors, warnings, waits };
}
for (const [status, attempts] of [[401, 1], [429, 3], [500, 3], [204, 1]]) {
  test(`webhook status ${status} validates delivery with ${attempts} attempt(s)`, async () => {
    let calls = 0, cancelled = 0;
    const f = sender(async (_url, options) => {
      calls++; assert.equal(options.redirect, 'error'); assert.ok(options.signal);
      return { ok: status === 204, status, body: { cancel: async () => { cancelled++; } } };
    });
    const result = await f.send(alert, hit);
    assert.equal(calls, attempts); assert.equal(cancelled, attempts);
    assert.equal(result.webhook.status, status === 204 ? 'delivered' : 'failed');
    assert.ok(f.errors.every(e => !e.includes('SECRET')));
    assert.deepEqual(f.waits, attempts === 3 ? [250, 500] : []);
  });
}
test('network/timeouts retry with fresh signals, recover, and do not leak exception text', async () => {
  let calls = 0; const signals = [];
  const f = sender(async (_url, options) => {
    signals.push(options.signal);
    if (++calls < 3) throw new Error('SECRET timeout');
    return { ok: true, status: 200 };
  });
  assert.equal((await f.send(alert, hit)).webhook.status, 'delivered');
  assert.equal(new Set(signals).size, 3);
  assert.equal(f.errors.length, 2); assert.ok(f.errors.every(e => !e.includes('SECRET')));
});
test('failed webhook still attempts the independent email channel', async () => {
  let emails = 0, closed = 0;
  const send = createAlertSender({ alerts: { ...alertConfig.alerts, emailTo: 'fixture@example.invalid' } }, {
    fetch: async () => ({ ok: false, status: 401 }), env: { SMTP_HOST: 'fixture.invalid' },
    logger: { error() {}, warn() {} }, createTransport: opts => {
      assert.equal(opts.socketTimeout, 10000);
      return { sendMail: async () => { emails++; }, close: () => { closed++; } };
    }
  });
  assert.equal((await send(alert, hit)).email.status, 'delivered');
  assert.equal(emails, 1); assert.equal(closed, 1);
});
test('alert fanout has four active deliveries and no unbounded pending queue', async () => {
  const release = [];
  const f = sender(() => new Promise(resolve => release.push(() => resolve({ ok: true, status: 200 }))));
  const active = Array.from({ length: 4 }, () => f.send(alert, hit));
  for (let i = 0; i < 100; i++) assert.deepEqual(await f.send(alert, hit), { dropped: true });
  assert.equal(release.length, 4);
  release.forEach(fn => fn()); await Promise.all(active);
});

// Run actual middleware/monitor source with isolated config and synthetic I/O.
const middlewareSource = await fs.readFile(new URL('../honeypot/honeypot-middleware.js', import.meta.url), 'utf8');
const monitorSource = await fs.readFile(new URL('../honeypot/honeypot-monitor.js', import.meta.url), 'utf8');
const originalConfig = require('../honeypot/honeypot-config');
function loadModule(source, dependencies, env = {}) {
  const module = { exports: {} };
  const factory = vm.runInThisContext('(function(require, module, __dirname, process) {\n' + source + '\n})');
  factory(name => Object.hasOwn(dependencies, name) ? dependencies[name] : require(name), module, '/nonexistent-honeypot-fixture', { env });
  return module.exports;
}
function middlewareFixture() {
  const logs = [], alerts = [];
  const module = loadModule(middlewareSource, {
    './honeypot-config': { ...originalConfig, trustedProxies: '127.0.0.1', alerts: { ...originalConfig.alerts } },
    './honeypot-store': { DEFAULT_LIMITS: { maxRecordBytes: 4096 }, createLogStore: () => ({ append: e => { logs.push(e); return true; } }) },
    './honeypot-alerts': { createAlertSender: () => async (...args) => { alerts.push(args); } },
    './honeypot-client-ip': { createClientIpResolver }
  });
  let time = Date.now();
  const middleware = module.createHoneypotMiddleware({ now: () => time });
  function request(ip, url = '/api/users', query = {}) {
    const headers = { 'cf-connecting-ip': ip, 'user-agent': 'test' };
    const req = { ...peerRequest('127.0.0.1', ip), headers, path: url, method: 'GET', query, get: name => headers[name] };
    const res = { statusCode: 200, headers: {}, status(n) { this.statusCode = n; return this; }, set(k, v) { this.headers[k] = v; return this; }, json() {} };
    middleware(req, res, () => { res.statusCode = 299; });
    return res;
  }
  return { ...module, request, logs, alerts, advance: () => { time += 60000; } };
}
test('200 decoy hits log only the first 60 and return 429 before query evaluation; window resets', () => {
  const f = middlewareFixture();
  for (let i = 0; i < 60; i++) assert.equal(f.request('198.51.100.1').statusCode, 403);
  const bomb = new Proxy({}, { ownKeys() { throw new Error('query evaluated after limit'); } });
  for (let i = 60; i < 200; i++) assert.equal(f.request('198.51.100.1', '/api/users', bomb).statusCode, 429);
  assert.equal(f.logs.length, 60);
  assert.equal(f.request('198.51.100.1', '/api/health').statusCode, 299);
  f.advance(); assert.equal(f.request('198.51.100.1').statusCode, 403);
});
test('global decoy limit bounds different IPs and leaves normal routes available', () => {
  const f = middlewareFixture();
  for (let i = 0; i < 300; i++) assert.equal(f.request(`198.51.${Math.floor(i / 250)}.${i % 250 + 1}`).statusCode, 403);
  assert.equal(f.request('203.0.113.5').statusCode, 429);
  assert.equal(f.logs.length, 300);
  assert.equal(f.request('203.0.113.5', '/api/contact').statusCode, 299);
});
test('clients behind one trusted proxy have independent scanning alerts and cooldowns', () => {
  const f = middlewareFixture();
  for (let i = 0; i < 10; i++) f.request(`198.51.100.${i + 1}`, `/api/users/${i}`);
  assert.equal(f.alerts.length, 0);
  for (const ip of ['192.0.2.1', '192.0.2.2']) {
    for (let i = 0; i < 12; i++) f.request(ip, `/api/users/${i}`);
  }
  assert.equal(f.alerts.length, 2);
  assert.deepEqual(f.alerts.map(a => a[1].ip), ['192.0.2.1', '192.0.2.2']);
});
test('logging clips and redacts query data, including JSON escape expansion', () => {
  const f = middlewareFixture();
  f.request('198.51.100.1', '/api/users', { token: 'fixture-secret', q: 'x'.repeat(14000) });
  assert.equal(f.logs[0].query.token, '[REDACTED]');
  assert.equal(f.logs[0].query.q, '[REDACTED]');
  const e = f.logHit({ ...hit, method: 'GET', query: { q: '\u0000'.repeat(14000) },
    userAgent: '\u0000'.repeat(512), referer: '\u0000'.repeat(512), accept: '\u0000'.repeat(512), acceptLanguage: '\u0000'.repeat(512) });
  assert.ok(Buffer.byteLength(JSON.stringify(e) + '\n') <= 4096);
  assert.equal(e.truncated, true);
  const r = f.logHit({ ...hit, method: 'GET', query: { session: 'hidden', q: { nested: 'hidden' } }, referer: 'https://example.invalid/page?code=hidden#hidden' });
  assert.doesNotMatch(JSON.stringify(r), /hidden/);
  assert.equal(r.headers.referer, 'https://example.invalid/page');
});

async function monitorServer(t, read) {
  const { createHoneypotMonitor } = loadModule(monitorSource, { './honeypot-middleware': { getRecentHits: read } }, { HONEYPOT_MONITOR_TOKEN: 'fixture-token' });
  const app = express(); app.use('/api', createHoneypotMonitor());
  app.get('/health', (_req, res) => res.json({ ok: true }));
  app.use((err, _req, res, _next) => res.status(500).json({ error: 'storage error' }));
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  return (url, authorized = true) => fetch(`http://127.0.0.1:${server.address().port}${url}`, { headers: authorized ? { 'x-honeypot-token': 'fixture-token' } : {} });
}
// Minimal independent CSV decoder for round-trip cell boundaries (quoted CRLF included).
function parseCsv(text) {
  const rows = []; let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') { if (quoted && text[i + 1] === '"') { cell += '"'; i++; } else quoted = !quoted; }
    else if (!quoted && ch === ',') { row.push(cell); cell = ''; }
    else if (!quoted && ch === '\r' && text[i + 1] === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i++; }
    else cell += ch;
  }
  row.push(cell); rows.push(row); return rows;
}
test('CSV quotes all seven fields and neutralizes formulas without creating extra cells', async t => {
  const get = await monitorServer(t, async () => ({ truncated: true, hits: [
    { ...hit, userAgent: ' \t=1+1', path: '/api/users/a,=2+2', method: 'GET', payloadSize: 0, headers: { referer: '@SUM(1,2)\r\n"quoted"' } }
  ] }));
  const res = await get('/api/honeypot/export');
  assert.equal(res.status, 200); assert.equal(res.headers.get('x-honeypot-truncated'), 'true');
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const rows = parseCsv(await res.text());
  assert.deepEqual(rows.map(row => row.length), [7, 7]);
  assert.equal(rows[1][2], "' \t=1+1");
  assert.equal(rows[1][3], '/api/users/a,=2+2');
  assert.equal(rows[1][6], "'@SUM(1,2)\r\n\"quoted\"");
});
test('monitor auth and time validation reject bad requests before storage access', async t => {
  let calls = 0;
  const get = await monitorServer(t, async () => { calls++; return { hits: [], truncated: false }; });
  assert.equal((await get('/api/honeypot/hits', false)).status, 401);
  assert.equal((await get('/api/honeypot/export?token=wrong', false)).status, 401);
  for (const value of ['-1', '0', 'NaN', 'Infinity', '', '1&minutes=2']) assert.equal((await get('/api/honeypot/hits?minutes=' + value)).status, 400);
  assert.equal(calls, 0);
  assert.equal((await get('/api/honeypot/hits?token=fixture-token', false)).status, 200);
});
test('async monitor reports truncation, sanitized busy response and storage error', async t => {
  let mode = 'normal';
  const get = await monitorServer(t, async () => {
    if (mode === 'busy') throw Object.assign(new Error('internal fixture path'), { status: 503 });
    if (mode === 'failed') throw new Error('fixture storage error');
    return { hits: [{ ...hit, method: 'GET' }], truncated: true };
  });
  const result = await (await get('/api/honeypot/hits')).json();
  assert.equal(result.truncated, true); assert.equal(result.stats.totalHits, 1);
  mode = 'busy';
  for (const route of ['hits', 'export']) {
    const res = await get('/api/honeypot/' + route);
    assert.equal(res.status, 503); assert.equal(res.headers.get('retry-after'), '1');
    assert.doesNotMatch(await res.text(), /internal/);
  }
  mode = 'failed'; assert.equal((await get('/api/honeypot/hits')).status, 500);
  assert.equal((await get('/health')).status, 200);
});

test('ordinary HTTP requests remain available while two monitor reads are pending', async t => {
  let active = 0;
  const releases = [];
  const get = await monitorServer(t, async () => {
    if (active === 2) throw Object.assign(new Error('busy'), { status: 503 });
    active++;
    try { await new Promise(resolve => releases.push(resolve)); return { hits: [], truncated: false }; }
    finally { active--; }
  });
  const first = get('/api/honeypot/hits'), second = get('/api/honeypot/export');
  try {
    for (let i = 0; i < 100 && releases.length < 2; i++) await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(releases.length, 2);
    const third = await get('/api/honeypot/hits');
    assert.equal(third.status, 503);
    assert.equal(third.headers.get('retry-after'), '1');
    assert.equal((await get('/health')).status, 200);
  } finally { releases.forEach(resolve => resolve()); }
  assert.deepEqual((await Promise.all([first, second])).map(r => r.status), [200, 200]);
});

test('webhook times out a stalled local request and retries successfully', { timeout: 15000 }, async t => {
  let calls = 0;
  const server = http.createServer((_req, res) => {
    if (++calls === 1) return; // Leave first response stalled until the real timeout.
    res.writeHead(204); res.end();
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const errors = [];
  const send = createAlertSender({ alerts: { ...alertConfig.alerts,
    webhookUrl: 'http://127.0.0.1:' + server.address().port + '/fixture' } }, {
    env: {}, logger: { warn() {}, error: message => errors.push(message) }
  });
  const result = await send(alert, hit);
  assert.equal(result.webhook.status, 'delivered');
  assert.equal(result.webhook.attempts, 2);
  assert.equal(calls, 2);
  assert.equal(errors.length, 1);
  assert.doesNotMatch(errors[0], /127\.0\.0\.1|fixture/);
});
