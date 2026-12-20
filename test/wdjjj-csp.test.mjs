import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { isPublicFile } = require('../lib/public-site.js');

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const realFetch = globalThis.fetch;
const realCaches = globalThis.caches;
let worker, dir;

const ctx = () => ({ waitUntil() {} });

const html = '<!doctype html><html lang="de"><head><title>t</title></head><body></body></html>';

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'wdjjj-csp-'));
  const file = join(dir, 'wdjjj.mjs');
  writeFileSync(file, readFileSync(join(root, 'infra/cloudflare/wdjjj.js'), 'utf8'));
  worker = (await import(pathToFileURL(file).href)).default;
  globalThis.caches = { default: { match: async () => undefined, put: async () => {} } };
});

after(() => {
  globalThis.fetch = realFetch;
  globalThis.caches = realCaches;
  rmSync(dir, { recursive: true, force: true });
});

async function edgeDirectives() {
  globalThis.fetch = async () => new Response(html, {
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8' },
  });
  const res = await worker.fetch(new Request('https://djjessejay.ch/'), {}, ctx());
  const csp = res.headers.get('content-security-policy');
  assert.ok(csp, 'edge response must carry a Content-Security-Policy header');
  const map = new Map();
  for (const part of csp.split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const [name, ...values] = trimmed.split(/\s+/);
    map.set(name.toLowerCase(), values.join(' '));
  }
  return map;
}

function publicFiles() {
  const found = [];
  const walk = (absolute) => {
    for (const entry of readdirSync(absolute, { withFileTypes: true })) {
      if (entry.name === '.git' || entry.name === 'node_modules') continue;
      const path = join(absolute, entry.name);
      const rel = relative(root, path).split(sep).join('/');
      if (entry.isDirectory()) walk(path);
      else if (/\.(html|js)$/.test(entry.name) && isPublicFile(rel)) found.push(rel);
    }
  };
  walk(root);
  return found;
}

test('edge CSP keeps the hardening directives', async () => {
  const directives = await edgeDirectives();
  assert.equal(directives.get('default-src'), "'self'");
  assert.equal(directives.get('base-uri'), "'self'");
  assert.equal(directives.get('object-src'), "'none'");
  assert.equal(directives.get('frame-ancestors'), "'self'");
  assert.equal(directives.get('form-action'), "'self'");
  assert.ok(directives.get('upgrade-insecure-requests') !== undefined, 'upgrade-insecure-requests must stay in the policy');
});

test('edge CSP blocks inline event handler attributes', async () => {
  const directives = await edgeDirectives();
  assert.equal(directives.get('script-src-attr'), "'none'");
});

test('edge CSP script-src and style-src stay pinned', async () => {
  const directives = await edgeDirectives();
  assert.deepEqual(directives.get('script-src').split(' '), [
    "'self'",
    "'unsafe-inline'",
    'https://challenges.cloudflare.com',
  ]);
  assert.deepEqual(directives.get('style-src').split(' '), ["'self'", "'unsafe-inline'"]);
});

test('edge response drops the upstream CORS header', async () => {
  globalThis.fetch = async () => new Response(html, {
    status: 200,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'access-control-allow-origin': '*',
    },
  });
  const res = await worker.fetch(new Request('https://djjessejay.ch/'), {}, ctx());
  assert.equal(res.headers.get('access-control-allow-origin'), null);
});

test('edge CSP keeps images and media on the site origin', async () => {
  const directives = await edgeDirectives();
  assert.deepEqual(directives.get('img-src').split(' '), ["'self'", 'data:', 'blob:']);
  assert.deepEqual(directives.get('media-src').split(' '), ["'self'", 'blob:']);
});

test('edge CSP is applied to generated error pages', async () => {
  globalThis.fetch = async () => { throw new Error('origin unreachable'); };
  const res = await worker.fetch(new Request('https://djjessejay.ch/kontakt/'), {}, ctx());
  assert.equal(res.status, 504);
  const csp = res.headers.get('content-security-policy');
  assert.match(csp, /script-src-attr 'none'/);
  assert.match(csp, /default-src 'self'/);
});

test('public site ships no inline handlers or javascript: URLs', () => {
  const files = publicFiles();
  assert.ok(files.length > 20, `expected the public allowlist to expose files, got ${files.length}`);

  const patterns = [
    ['inline handler attribute', /<[a-zA-Z][^>]*\son[a-z]+\s*=/i],
    ['javascript: URL', /(?:href|src|action|formaction|xlink:href)\s*=\s*["']?\s*javascript:/i],
    ['handler built into markup', /["'`]\s*on[a-z]+\s*=/i],
  ];

  for (const rel of files) {
    const source = readFileSync(join(root, rel), 'utf8');
    for (const [label, pattern] of patterns) {
      const match = source.match(pattern);
      assert.equal(match, null, `${rel}: ${label} found (${match && match[0]}) — it would be blocked by script-src-attr 'none'`);
    }
  }
});
