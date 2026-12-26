// Guard für visuals/blue-dimension-21600: muss unter der strikten Site-CSP laufen
// (style-src/script-src 'self', kein eval, keine Fremd-Origins).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const DIR = "visuals/blue-dimension-21600";
const read = (f) => readFileSync(join(DIR, f), "utf8");

test("alle Seiten und Assets vorhanden", () => {
  for (const f of ["index.html", "blue-dimension-21600.css", "blue-dimension-21600.js"]) {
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
  assert.match(html, /<link rel="stylesheet" href="blue-dimension-21600\.css">/);
  assert.match(html, /<script src="blue-dimension-21600\.js"><\/script>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/djjessejay\.ch\/visuals\/blue-dimension-21600\/">/);
});

test("JS und CSS ohne eval, Netzwerk oder Fremd-Origins", () => {
  const js = read("blue-dimension-21600.js");
  assert.doesNotMatch(js, /\beval\s*\(|new\s+Function|innerHTML|fetch\s*\(|XMLHttpRequest|WebSocket/);
  assert.doesNotMatch(js, /(https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}/i, "absolute URL im JS");
  const css = read("blue-dimension-21600.css");
  assert.doesNotMatch(css, /url\(\s*["']?(https?:)?\/\//i);
  assert.doesNotMatch(css, /@import/i);
});

test("Audio-Pipeline nutzt nur lokale Datei, kein Mikrofon", () => {
  const js = read("blue-dimension-21600.js");
  assert.match(js, /URL\.createObjectURL/);
  assert.doesNotMatch(js, /getUserMedia|mediaDevices/);
});
