import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// wdjjj.js is an ES module for the Workers runtime; load a copy as .mjs for Node.
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let worker, dir;
const realFetch = globalThis.fetch;
let seen = [];
const defaultResponse = () => new Response('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json' } });
let respond = defaultResponse;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'wdjjj-'));
  const file = join(dir, 'wdjjj.mjs');
  writeFileSync(file, readFileSync(join(root, 'infra/cloudflare/wdjjj.js'), 'utf8'));
  worker = (await import(pathToFileURL(file).href)).default;
  globalThis.fetch = async (url, init) => { seen.push({ url, headers: new Headers(init.headers) }); return respond(); };
});
after(() => { globalThis.fetch = realFetch; rmSync(dir, { recursive: true, force: true }); });

const ENV = { API_ORIGIN_HOST: 'origin.djjessejay.ch', ORIGIN_ACCESS_CLIENT_ID: 'id.access', ORIGIN_ACCESS_CLIENT_SECRET: 's3cret' };

test('API requests carry the Worker service token and drop client-supplied Access headers', async () => {
  seen = [];
  const req = new Request('https://djjessejay.ch/api/health', { headers: { 'cf-access-client-id': 'evil', 'cf-access-client-secret': 'evil', 'cf-access-jwt-assertion': 'forged' } });
  const res = await worker.fetch(req, ENV, {});
  assert.equal(res.status, 200);
  assert.equal(seen.length, 1);
  assert.equal(new URL(seen[0].url).hostname, 'origin.djjessejay.ch');
  assert.equal(seen[0].headers.get('cf-access-client-id'), 'id.access');
  assert.equal(seen[0].headers.get('cf-access-client-secret'), 's3cret');
  assert.equal(seen[0].headers.get('cf-access-jwt-assertion'), null);
});

test('missing service token fails closed without contacting the origin', async () => {
  seen = [];
  for (const env of [{ API_ORIGIN_HOST: 'origin.djjessejay.ch' }, { ...ENV, ORIGIN_ACCESS_CLIENT_SECRET: '' }]) {
    const res = await worker.fetch(new Request('https://djjessejay.ch/api/health'), env, {});
    assert.equal(res.status, 502);
    assert.match(await res.text(), /credentials not configured/);
  }
  assert.equal(seen.length, 0);
});

test('missing API origin still answers 502 before the credential check', async () => {
  const res = await worker.fetch(new Request('https://djjessejay.ch/api/health'), {}, {});
  assert.equal(res.status, 502);
  assert.match(await res.text(), /API origin not configured/);
});

test('Access session cookies from the origin never reach the browser', async () => {
  const h = new Headers({ 'content-type': 'application/json' });
  h.append('set-cookie', 'CF_Authorization=eyJ.jwt; Path=/; Secure; HttpOnly');
  h.append('set-cookie', 'CF_AppSession=abc; Path=/; Secure');
  h.append('set-cookie', 'sid=1; Path=/api; Secure; HttpOnly');
  h.append('set-cookie', 'pref=dark; Path=/');
  respond = () => new Response('{}', { status: 200, headers: h });
  try {
    const res = await worker.fetch(new Request('https://djjessejay.ch/api/health'), ENV, {});
    const cookies = res.headers.getSetCookie();
    assert.deepEqual(cookies, ['sid=1; Path=/api; Secure; HttpOnly', 'pref=dark; Path=/']);
    assert.equal(cookies.some((c) => /^CF_/i.test(c)), false);
  } finally {
    respond = defaultResponse;
  }
});

test('a non-https API origin scheme is refused before the token is attached', async () => {
  seen = [];
  const res = await worker.fetch(new Request('https://djjessejay.ch/api/health'), { ...ENV, API_ORIGIN_SCHEME: 'http' }, {});
  assert.equal(res.status, 502);
  assert.match(await res.text(), /must use https/);
  assert.equal(seen.length, 0);
});

test('the service token only goes to origin.djjessejay.ch', async () => {
  for (const host of ['evil.example', 'origin.djjessejay.ch.evil.example', 'djjessejay.ch', 'www.djjessejay.ch', 'user@origin.djjessejay.ch', 'origin.djjessejay.ch/x', 'origin.djjessejay.ch:8443', '']) {
    seen = [];
    const res = await worker.fetch(new Request('https://djjessejay.ch/api/health'), { ...ENV, API_ORIGIN_HOST: host }, {});
    assert.equal(res.status, 502, host);
    assert.equal(seen.length, 0, host);
  }
  for (const host of ['api.djjessejay.ch', 'staging.origin.djjessejay.ch']) {
    seen = [];
    const res = await worker.fetch(new Request('https://djjessejay.ch/api/health'), { ...ENV, API_ORIGIN_HOST: host }, {});
    assert.equal(res.status, 502, host);
    assert.equal(seen.length, 0, host);
  }
  seen = [];
  const ok = await worker.fetch(new Request('https://djjessejay.ch/api/health'), { ...ENV, API_ORIGIN_HOST: 'Origin.DJJesseJay.ch' }, {});
  assert.equal(ok.status, 200);
  assert.equal(new URL(seen[0].url).hostname, 'origin.djjessejay.ch');
});

test('API_ORIGIN_PORT cannot redirect the token to another host', async () => {
  seen = [];
  const res = await worker.fetch(new Request('https://djjessejay.ch/api/health?x=1'), { ...ENV, API_ORIGIN_PORT: '443@attacker.example' }, {});
  assert.equal(res.status, 200);
  assert.equal(seen.length, 1);
  const u = new URL(seen[0].url);
  assert.equal(u.hostname, 'origin.djjessejay.ch');
  assert.equal(u.port, '');
  assert.equal(u.search, '?x=1');
});

// Service binding API_SERVICE -> Worker djjj-origin-api.
function serviceStub(reply = () => Response.json({ status: 'healthy' })) {
  const calls = [];
  return { calls, fetch: async (req) => { calls.push({ url: req.url, method: req.method, headers: req.headers, body: await req.text() }); return reply(); } };
}

test('with the service binding the API never leaves over the public origin', async () => {
  seen = [];
  const API_SERVICE = serviceStub();
  const headers = { accept: 'application/json', 'cf-connecting-ip': '192.0.2.1', cookie: 'sid=1', authorization: 'Bearer x', 'cf-access-client-id': 'evil', 'cf-access-jwt-assertion': 'forged', 'x-forwarded-for': '198.51.100.9' };
  const res = await worker.fetch(new Request('https://djjessejay.ch/api/health?x=1', { headers }), { ...ENV, API_SERVICE }, {});
  assert.equal(res.status, 200);
  assert.equal(seen.length, 0);
  assert.equal(API_SERVICE.calls.length, 1);
  const call = API_SERVICE.calls[0];
  assert.equal(call.url, 'https://api.internal/api/health?x=1');
  assert.equal(call.headers.get('accept'), 'application/json');
  assert.equal(call.headers.get('cf-connecting-ip'), '192.0.2.1');
  for (const name of ['cookie', 'authorization', 'cf-access-client-id', 'cf-access-client-secret', 'cf-access-jwt-assertion', 'x-forwarded-for']) assert.equal(call.headers.get(name), null, name);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(res.headers.get('x-proxy'), 'wdjjj');
  assert.match(res.headers.get('content-security-policy'), /default-src 'self'/);
});

test('POST bodies reach the API Worker, other methods are refused before it', async () => {
  const API_SERVICE = serviceStub();
  const init = { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"a":1}' };
  assert.equal((await worker.fetch(new Request('https://djjessejay.ch/api/contact', init), { API_SERVICE }, {})).status, 200);
  assert.equal(API_SERVICE.calls[0].method, 'POST');
  assert.equal(API_SERVICE.calls[0].body, '{"a":1}');
  for (const method of ['DELETE', 'PUT', 'PATCH', 'OPTIONS']) {
    const res = await worker.fetch(new Request('https://djjessejay.ch/api/health', { method }), { API_SERVICE }, {});
    assert.equal(res.status, 405, method);
    assert.equal(res.headers.get('allow'), 'GET, HEAD, POST');
  }
  assert.equal(API_SERVICE.calls.length, 1);
});

test('/kontakt serves the contact page of the API Worker, read-only', async () => {
  const API_SERVICE = serviceStub(() => new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } }));
  for (const path of ['/kontakt', '/kontakt/', '/kontakt?x=1']) {
    const res = await worker.fetch(new Request(`https://djjessejay.ch${path}`), { API_SERVICE }, {});
    assert.equal(res.status, 200, path);
    assert.equal(res.headers.get('cache-control'), 'no-store', path);
    assert.equal(API_SERVICE.calls.at(-1).url, 'https://api.internal/api/contact', path);
  }
  const post = await worker.fetch(new Request('https://djjessejay.ch/kontakt', { method: 'POST', body: 'x' }), { API_SERVICE }, {});
  assert.equal(post.status, 405);
  assert.equal(post.headers.get('allow'), 'GET, HEAD');
  assert.equal(API_SERVICE.calls.length, 3);
});

test('a failing API Worker answers 503 without details, foreign hosts get 404', async () => {
  const API_SERVICE = serviceStub(() => { throw new Error('secret detail'); });
  const res = await worker.fetch(new Request('https://djjessejay.ch/api/health'), { API_SERVICE }, {});
  assert.equal(res.status, 503);
  assert.deepEqual(await res.json(), { status: 'unavailable' });
  const before = API_SERVICE.calls.length;
  assert.equal((await worker.fetch(new Request('https://other.djjessejay.ch/api/health'), { API_SERVICE }, {})).status, 404);
  assert.equal(API_SERVICE.calls.length, before);
});

test('wrangler.toml declares the service binding the Worker relies on', () => {
  // A deploy keeps only the bindings of this file. Without the block the next
  // deploy silently removes /kontakt and the regular API path.
  const config = readFileSync(join(root, 'infra/cloudflare/wrangler.toml'), 'utf8');
  assert.match(config, /^\[\[services\]\]\nbinding = "API_SERVICE"\nservice = "djjj-origin-api"$/m);
});
