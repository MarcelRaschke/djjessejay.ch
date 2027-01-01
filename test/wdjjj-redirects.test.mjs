import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Permanent redirects for renamed public files: answered at the edge, before
// cache and origin, with the Worker's own security headers.
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const OLD = 'https://djjessejay.ch/assets/j-main-seal.svg';
const NEW_PATH = '/assets/J%D5%90-main.svg';
let worker, dir;
const realFetch = globalThis.fetch;
const realCaches = globalThis.caches;
let upstream = [];
let cacheReads = 0;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'wdjjj-redirects-'));
  const file = join(dir, 'wdjjj.mjs');
  writeFileSync(file, readFileSync(join(root, 'infra/cloudflare/wdjjj.js'), 'utf8'));
  worker = (await import(pathToFileURL(file).href)).default;
  globalThis.fetch = async (u) => {
    upstream.push(String(u));
    return new Response('<svg/>', { status: 200, headers: { 'content-type': 'image/svg+xml' } });
  };
  globalThis.caches = { default: { match: async () => { cacheReads++; return undefined; }, put: async () => {} } };
});
after(() => {
  globalThis.fetch = realFetch;
  globalThis.caches = realCaches;
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => { upstream = []; cacheReads = 0; });

const call = (url, init) => worker.fetch(new Request(url, init), {}, { waitUntil() {} });

test('the old seal URL answers 301 to the renamed file without touching cache or origin', async () => {
  const res = await call(OLD);
  assert.equal(res.status, 301);
  assert.equal(res.headers.get('location'), `https://djjessejay.ch${NEW_PATH}`);
  assert.equal(res.headers.get('cache-control'), 'public, max-age=86400');
  assert.equal(upstream.length, 0, 'redirect must not contact the origin');
  assert.equal(cacheReads, 0, 'redirect must not read the cache');
});

test('the redirect carries the Worker security headers', async () => {
  const res = await call(OLD);
  assert.equal(res.headers.get('x-proxy'), 'wdjjj');
  assert.match(res.headers.get('content-security-policy') || '', /default-src 'self'/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
});

test('the query string is kept', async () => {
  const res = await call(`${OLD}?v=2`);
  assert.equal(res.headers.get('location'), `https://djjessejay.ch${NEW_PATH}?v=2`);
});

test('HEAD is redirected like GET', async () => {
  const res = await call(OLD, { method: 'HEAD' });
  assert.equal(res.status, 301);
});

test('other methods on the old URL still get 405', async () => {
  const res = await call(OLD, { method: 'POST', body: 'x' });
  assert.equal(res.status, 405);
});

test('the new name, in encoded and raw form, goes to the origin unchanged', async () => {
  for (const u of [`https://djjessejay.ch${NEW_PATH}`, 'https://djjessejay.ch/assets/JՐ-main.svg']) {
    upstream = [];
    const res = await call(u);
    assert.equal(res.status, 200);
    assert.deepEqual(upstream, [`https://marcelraschke.github.io/djjessejay.ch${NEW_PATH}`]);
  }
});

test('only the exact old path is redirected', async () => {
  for (const p of ['/assets/j-main-seal.svg.bak', '/assets/J-MAIN-SEAL.svg', '/j-main-seal.svg']) {
    const res = await call(`https://djjessejay.ch${p}`);
    assert.notEqual(res.status, 301, p);
  }
});
