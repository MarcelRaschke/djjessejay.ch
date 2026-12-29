// Guards für die Motive der Startseite: alle Varianten existieren und sind öffentlich,
// KI-Kennzeichnung bleibt sichtbar und in den Dateien, Originale sind unverändert.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const require = createRequire(import.meta.url);
const { isPublicFile } = require('../lib/public-site.js');
const read = (f) => readFileSync(resolve(root, f));
const html = read('index.html').toString();
const referenced = [...new Set(html.match(/assets\/img\/[\w-]+\.(?:avif|webp|jpg)/g))];

test('jede referenzierte Variante existiert, ist öffentlich und als KI markiert', () => {
  assert.ok(referenced.length >= 40, `nur ${referenced.length} Varianten referenziert`);
  for (const f of referenced) {
    assert.ok(existsSync(resolve(root, f)), `fehlt: ${f}`);
    assert.equal(isPublicFile(f), true, f);
    assert.ok(read(f).includes('trainedAlgorithmicMedia'), `ohne IPTC-Kennzeichnung: ${f}`);
  }
});

test('jedes Motiv hat Alt-Text, Masse und eine sichtbare KI-Kennzeichnung', () => {
  const figures = html.match(/<figure class="art[\s\S]*?<\/figure>/g);
  assert.equal(figures.length, 3);
  for (const figure of figures) {
    assert.match(figure, /<img [^>]*width="\d+" height="\d+"[^>]* alt="[^"]{40,}"/);
    assert.match(figure, /<figcaption>[^<]*KI-generiert[^<]*<\/figcaption>/);
  }
});

test('die Social-Preview ist 1200x630', () => {
  const file = 'assets/img/social-1200x630.jpg';
  assert.ok(html.includes(`property="og:image" content="https://djjessejay.ch/${file}"`));
  const data = read(file);
  let i = 2;
  // JPEG-Segmente bis zum Start-of-Frame (SOF0 oder SOF2) durchlaufen.
  while (data[i + 1] !== 0xc0 && data[i + 1] !== 0xc2) i += 2 + data.readUInt16BE(i + 2);
  assert.deepEqual([data.readUInt16BE(i + 7), data.readUInt16BE(i + 5)], [1200, 630]);
});

test('die Originale entsprechen dem Manifest und werden nicht veröffentlicht', () => {
  const { sources } = JSON.parse(read('assets/img/provenance.json'));
  assert.equal(sources.length, 3);
  for (const { file, sha256, c2paPresent } of sources) {
    assert.equal(createHash('sha256').update(read(file)).digest('hex'), sha256, file);
    assert.equal(read(file).includes('c2pa'), c2paPresent, file);
    assert.equal(isPublicFile(file), false, file);
  }
});
