// Guard für visuals/hello-world-tetsuo: muss unter der strikten Site-CSP laufen
// (style-src/script-src 'self', kein eval, keine Fremd-Origins).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const DIR = "visuals/hello-world-tetsuo";
const read = (f) => readFileSync(join(DIR, f), "utf8");

test("alle Seiten und Assets vorhanden", () => {
  for (const f of ["index.html", "hello-world.css", "hello-world.js"]) {
    assert.ok(statSync(join(DIR, f)).size > 0, f);
  }
});

test("HTML ohne Inline-Styles, Inline-Scripts, Event-Handler oder Fremd-URLs", () => {
  const html = read("index.html");
  assert.doesNotMatch(html, /\sstyle="/i, "style-Attribut");
  assert.doesNotMatch(html, /<style[\s>]/i, "<style>-Block");
  assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)[^>]*>/i, "Inline-Script");
  assert.doesNotMatch(html, /\son[a-z]+="/i, "Inline-Event-Handler");
  assert.doesNotMatch(html, /\ssrc="(https?:)?\/\//i, "Fremd-src");
  assert.doesNotMatch(html, /<link[^>]+rel="stylesheet"[^>]+href="(https?:)?\/\//i, "Fremd-Stylesheet");
  assert.match(html, /<link rel="stylesheet" href="hello-world\.css">/);
  assert.match(html, /<script src="hello-world\.js"><\/script>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/djjessejay\.ch\/visuals\/hello-world-tetsuo\/">/);
});

test("JS und CSS ohne eval, Netzwerk, Fremd-Origins oder CDN", () => {
  const js = read("hello-world.js");
  assert.doesNotMatch(js, /\beval\s*\(|new\s+Function|innerHTML|fetch\s*\(|XMLHttpRequest|WebSocket/);
  assert.doesNotMatch(js, /(https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}/i, "absolute URL im JS");
  const css = read("hello-world.css");
  assert.doesNotMatch(css, /url\(\s*["']?(https?:)?\/\//i);
  assert.doesNotMatch(css, /@import/i);
});

test("jede im JS referenzierte Element-ID existiert im HTML", () => {
  const html = read("index.html");
  const js = read("hello-world.js");
  const ids = new Set([...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]));
  const refs = new Set([...js.matchAll(/(?:\$|getElementById)\(['"]([^'"]+)['"]\)/g)].map((m) => m[1]));
  assert.ok(refs.size > 20, `zu wenige Referenzen gefunden: ${refs.size}`);
  for (const id of refs) assert.ok(ids.has(id), `fehlende ID im HTML: ${id}`);
});

test("Cue-Timeline ist monoton und liegt im Zeitfenster der Sendung", () => {
  const js = read("hello-world.js");
  const block = /const cues=\[([\s\S]*?)\];/.exec(js)[1];
  const cues = [...block.matchAll(/\[(\d+),(\d+),'/g)].map((m) => [Number(m[1]), Number(m[2])]);
  assert.ok(cues.length >= 40, `nur ${cues.length} Cues gefunden`);
  const duration = Number(/const duration=(\d+)/.exec(js)[1]);
  let previous = -1;
  for (const [time, chapter] of cues) {
    assert.ok(time >= previous, `Cue nicht monoton bei ${time}`);
    assert.ok(time <= duration, `Cue ${time} ausserhalb von ${duration}s`);
    assert.ok(chapter >= 0 && chapter <= 7, `Kapitelindex ${chapter} ausserhalb 0..7`);
    previous = time;
  }
});
