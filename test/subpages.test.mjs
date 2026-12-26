// Guards für Impressum, Booking und Visual Lab (visuals/wellen, visuals/signalmatrix):
// strikte Site-CSP (kein Inline-Code, keine Fremd-Origins), kein Netzwerkzugriff
// in Booking- und Visualizer-Skript, Pflichtangaben im Impressum, Verlinkung.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';

const root = resolve(import.meta.dirname, '..');
const read = (f) => readFileSync(resolve(root, f), 'utf8');
// Code ohne Kommentare, damit erklärende Kommentare ("ohne innerHTML") nicht anschlagen.
const code = (f) => read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const require = createRequire(import.meta.url);
const { isPublicFile } = require('../lib/public-site.js');

const PAGES = ['impressum.html', 'booking.html', 'visuals/wellen/index.html', 'visuals/signalmatrix/index.html',
  'visuals/blue-dimension-21600/index.html', 'visuals/hello-world-tetsuo/index.html', 'visuals/djjessejay-binary/index.html'];
const SCRIPTS = ['js/booking-mail.js', 'visuals/wellen/wellen.js', 'visuals/signalmatrix/signalmatrix.js',
  'visuals/blue-dimension-21600/blue-dimension-21600.js', 'visuals/hello-world-tetsuo/hello-world.js', 'visuals/djjessejay-binary/binary.js'];
const STYLES = ['css/subpage.css', 'visuals/wellen/wellen.css', 'visuals/signalmatrix/signalmatrix.css',
  'visuals/blue-dimension-21600/blue-dimension-21600.css', 'visuals/hello-world-tetsuo/hello-world.css', 'visuals/djjessejay-binary/binary.css'];

test('alle neuen Dateien existieren und sind öffentlich', () => {
  for (const f of [...PAGES, ...SCRIPTS, ...STYLES]) {
    assert.ok(existsSync(resolve(root, f)), `fehlt: ${f}`);
    assert.equal(isPublicFile(f), true, `nicht in der Allowlist: ${f}`);
  }
});

test('Seiten ohne Inline-Styles, Inline-Scripts, Event-Handler, iframes oder Fremd-Ressourcen', () => {
  for (const f of PAGES) {
    const html = read(f);
    assert.doesNotMatch(html, /\sstyle="/i, `${f}: style-Attribut`);
    assert.doesNotMatch(html, /<style[\s>]/i, `${f}: <style>-Block`);
    assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)[^>]*>/i, `${f}: Inline-Script`);
    assert.doesNotMatch(html, /\son[a-z]+="/i, `${f}: Inline-Event-Handler`);
    assert.doesNotMatch(html, /<iframe\b/i, `${f}: iframe`);
    assert.doesNotMatch(html, /\s(src)="(https?:)?\/\//i, `${f}: Fremd-src`);
    assert.doesNotMatch(html, /<link[^>]+rel="stylesheet"[^>]+href="(https?:)?\/\//i, `${f}: Fremd-Stylesheet`);
    assert.match(html, /<html lang="de">/, `${f}: Sprache`);
    assert.match(html, /<link rel="canonical" href="https:\/\/djjessejay\.ch\//, `${f}: canonical`);
  }
});

test('Skripte ohne eval, innerHTML oder Netzwerkzugriff', () => {
  for (const f of SCRIPTS) {
    const js = code(f);
    assert.doesNotMatch(js, /\beval\s*\(|new\s+Function|innerHTML|outerHTML|document\.write/, `${f}: unsichere DOM-API`);
    assert.doesNotMatch(js, /fetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource/, `${f}: Netzwerkzugriff`);
    assert.doesNotMatch(js, /localStorage|sessionStorage|indexedDB|document\.cookie/, `${f}: Speicherung`);
  }
});

test('Stylesheets ohne Fremd-Origins und @import', () => {
  for (const f of STYLES) {
    const css = code(f);
    assert.doesNotMatch(css, /url\(\s*["']?(https?:)?\/\//i, f);
    assert.doesNotMatch(css, /@import/i, f);
  }
});

test('Visualizer nutzt nur lokale Datei und kein Mikrofon', () => {
  for (const [jsFile, htmlFile] of [
    ['visuals/wellen/wellen.js', 'visuals/wellen/index.html'],
    ['visuals/signalmatrix/signalmatrix.js', 'visuals/signalmatrix/index.html']
  ]) {
    const js = code(jsFile);
    assert.match(js, /URL\.createObjectURL/, jsFile);
    assert.match(js, /URL\.revokeObjectURL/, jsFile);
    assert.doesNotMatch(js, /getUserMedia|mediaDevices/, jsFile);
    assert.match(js, /prefers-reduced-motion/, jsFile);
    const html = read(htmlFile);
    assert.match(html, /<input[^>]+type="file"[^>]+accept="audio\/\*"/, htmlFile);
  }
});

test('Booking-Formular sendet nur per mailto an die Booking-Adresse', () => {
  const js = read('js/booking-mail.js');
  assert.match(js, /var TO = 'info@djjessejay\.ch';/);
  assert.match(js, /'mailto:' \+ TO/);
  assert.match(js, /encodeURIComponent/);
  const html = read('booking.html');
  assert.match(html, /<form[^>]+id="booking-form"[^>]+hidden/, 'Formular ohne JS verborgen');
  assert.doesNotMatch(html, /<form[^>]+action=/i, 'Formular darf keine Action haben');
  assert.match(html, /href="mailto:info@djjessejay\.ch/, 'mailto-Fallback ohne JS');
});

test('Impressum enthält die Pflichtangaben nach UWG', () => {
  const html = read('impressum.html');
  for (const s of ['Michael Fellner', 'Wallisellenstrasse 12', '8600 Dübendorf', 'Schweiz', 'info@djjessejay.ch', 'Art. 3 Abs. 1 lit. s']) {
    assert.ok(html.includes(s), `fehlt: ${s}`);
  }
  for (const id of ['anbieter', 'kontakt', 'haftung', 'urheberrecht', 'datenschutz']) {
    assert.match(html, new RegExp(`id="${id}"`), `Abschnitt #${id} fehlt`);
  }
});

test('Startseite, Datenschutz und 404 verlinken die neuen Seiten', () => {
  const index = read('index.html');
  assert.match(index, /href="impressum\.html"/);
  assert.match(index, /href="booking\.html"/);
  assert.match(index, /href="visuals\/wellen\/"/);
  const policy = read('datenschutz.html');
  for (const id of ['booking-formular', 'visualizer']) {
    assert.match(policy, new RegExp(`id="${id}"`), `Datenschutz #${id} fehlt`);
  }
  assert.match(policy, /href="impressum\.html"/);
  assert.match(read('404.html'), /href="\/booking\.html"/);
});

test('Radio-Angabe 2001 bleibt als historische Eigenangabe gekennzeichnet', () => {
  const index = read('index.html');
  assert.match(index, /SEIT 2001[\s\S]{0,400}Historische Eigenangabe/);
  // Kein aktueller Sendeplan ohne Primärquelle (CLAUDE.md, Current-radio caution).
  assert.doesNotMatch(index, /00:00\s*[–-]\s*06:00/);
});
