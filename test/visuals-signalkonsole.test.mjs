// Guard für visuals/signalkonsole: strikte Site-CSP (kein Inline-Code, keine
// Fremd-Ressourcen), kein Netzwerkzugriff im Skript, alle lokalen Assets vorhanden.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';

const root = resolve(import.meta.dirname, '..');
const DIR = 'visuals/signalkonsole';
const read = (f) => readFileSync(resolve(root, DIR, f), 'utf8');
const require = createRequire(import.meta.url);
const { isPublicFile } = require('../lib/public-site.js');

test('Seite, Skript und Stylesheet sind öffentlich auslieferbar', () => {
  for (const f of ['index.html', 'signalkonsole.js', 'signalkonsole.css']) {
    assert.ok(existsSync(resolve(root, DIR, f)), `fehlt: ${f}`);
    assert.equal(isPublicFile(`${DIR}/${f}`), true, `nicht in der Allowlist: ${f}`);
  }
});

test('HTML ohne Inline-Styles, Inline-Scripts, Event-Handler, iframes oder Fremd-Ressourcen', () => {
  const html = read('index.html');
  assert.doesNotMatch(html, /\sstyle="/i);
  assert.doesNotMatch(html, /<style[\s>]/i);
  assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)[^>]*>/i);
  assert.doesNotMatch(html, /\son[a-z]+="/i);
  assert.doesNotMatch(html, /<iframe\b/i);
  assert.doesNotMatch(html, /\ssrc="(https?:)?\/\//i);
  assert.doesNotMatch(html, /<link[^>]+rel="stylesheet"[^>]+href="(https?:)?\/\//i);
  assert.match(html, /<html lang="de">/);
  assert.match(html, /<link rel="canonical" href="https:\/\/djjessejay\.ch\/visuals\/signalkonsole\/">/);
});

test('Skript ohne eval, innerHTML oder Netzwerkzugriff, Stylesheet ohne Fremd-URLs', () => {
  const js = read('signalkonsole.js');
  assert.doesNotMatch(js, /\beval\s*\(|new\s+Function|innerHTML|outerHTML|document\.write/);
  assert.doesNotMatch(js, /fetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource/);
  assert.doesNotMatch(read('signalkonsole.css'), /url\(\s*["']?(https?:)?\/\//i);
});

test('alle referenzierten lokalen Assets liegen im Repo', () => {
  const refs = [...read('index.html').matchAll(/(?:src|href)="(assets\/[^"#?]+)"/g)].map((m) => m[1]);
  assert.ok(refs.length > 0, 'keine Asset-Verweise gefunden');
  const missing = [...new Set(refs)].filter((ref) => !existsSync(resolve(root, DIR, ref)));
  assert.deepEqual(missing, []);
});
