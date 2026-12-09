// Contract-Tests: validiert die Fixtures gegen die Schemata und prueft die
// Kernfunktionen des Gateway-Moduls (moe-namespace.js) mit einer Stub-Gateway.
// Ausfuehrung: node tests/protocol-v1/run-tests.mjs (aus dem Repo-Root).

import { createValidator } from "./validate.mjs";
import { cases } from "./fixtures.mjs";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const require = createRequire(import.meta.url);
let failures = 0;
let checks = 0;

function check(ok, label, detail) {
  checks += 1;
  if (!ok) {
    failures += 1;
    console.error(`FAIL ${label}${detail ? " -- " + detail : ""}`);
  }
}

// --- Teil 1: Schema-Contract ---
for (const group of cases) {
  const validator = createValidator(resolve("docs/protocol-v1/schemas", group.schema));
  for (const msg of group.valid) {
    const ok = validator.validate(msg);
    check(ok, `valid expected: ${group.schema} ${msg.type} ${JSON.stringify(msg).slice(0, 60)}`, validator.lastErrors.join("; "));
  }
  for (const msg of group.invalid) {
    const ok = validator.validate(msg);
    check(!ok, `invalid expected: ${group.schema} ${msg.type} ${JSON.stringify(msg).slice(0, 60)}`, "message passed but must fail");
  }
}

// --- Teil 2: Gateway-Modul (Stub-Gateway, keine echte Engine) ---
const { registerMoeNamespace, deriveVizParams } = require("../../tools/ivdj-gateway/moe-namespace.js");

const sent = [];
const gateway = {
  broadcast: (m) => sent.push(["broadcast", m]),
  sendTo: (id, m) => sent.push(["sendTo", id, m]),
  onClientMessage: (h) => { gateway._msg = h; },
  onClientClose: (h) => { gateway._close = h; }
};
const quietLogger = { info() {}, warn() {}, error() {} };
const moe = registerMoeNamespace({ gateway, engineUrl: "ws://localhost:60001/none", logger: quietLogger });

// Handshake: hello fuehrt zu welcome; moe vor hello wird abgewiesen.
gateway._msg("c1", { v: 1, ns: "sys", type: "hello", data: { client: "test", proto: [1] } });
check(sent.some(([, id, m]) => id === "c1" && m.type === "welcome"), "welcome nach hello");
gateway._msg("c2", { v: 1, ns: "moe", type: "cmd", cmd: "transition", req_id: "r-1", data: { from: 1, to: 2, bars: 8 } });
check(sent.some(([, id, m]) => id === "c2" && m.type === "error" && m.data.code === "INVALID_PAYLOAD"), "moe vor hello abgewiesen");

// Kommando bei fehlender Engine fuehrt zu ENGINE_OFFLINE, nicht zu Absturz.
gateway._msg("c1", { v: 1, ns: "moe", type: "cmd", cmd: "transition", req_id: "r-2", data: { from: 1, to: 2, bars: 8 } });
check(sent.some(([, id, m]) => id === "c1" && m.type === "error" && m.data.code === "ENGINE_OFFLINE"), "ENGINE_OFFLINE ohne Engine");

// Ungueltiges Kommando (bar-Wert ausserhalb der Enum) scheitert an der Strukturpruefung.
gateway._msg("c1", { v: 1, ns: "moe", type: "cmd", cmd: "transition", req_id: "r-3", data: { from: 1, to: 2, bars: 12 } });
check(sent.some(([, id, m]) => id === "c1" && m.type === "error" && m.data.code === "INVALID_PAYLOAD"), "ungueltiger bar-Wert abgewiesen");

// Rate-Limit: 101 Kommandos in einer Sekunde fuehren zu RATE_LIMITED.
let rateLimited = false;
for (let i = 0; i < 110; i++) {
  gateway._msg("c1", { v: 1, ns: "moe", type: "cmd", cmd: "play", req_id: `rr-${i}`, data: { deck: 1 } });
  if (sent.some(([, id, m]) => id === "c1" && m.type === "error" && m.data.code === "RATE_LIMITED")) rateLimited = true;
}
check(rateLimited, "RATE_LIMITED nach Ueberschreitung von 100 cmd/s");

// viz_params-Ableitung: Standard-Experte bleibt unberuecksichtigt.
const viz = deriveVizParams({
  v: 1, ns: "moe", type: "telemetry", t: 123.4,
  data: {
    gate: { experts: ["eq_balanced", "highpass_wash"], weights: [0.72, 0.21], vocal_clash: 0.13 },
    decks: { "1": { playing: true, bpm: 124, key: "9A", position: 1, pitch: 0 } },
    transition: { active: true, progress: 0.25 }
  }
});
check(viz.ns === "ivdj" && viz.type === "viz_params", "viz_params Envelope");
check(Math.abs(viz.data.gate_energy - 0.21) < 1e-9, "gate_energy ohne Standard-Experte", String(viz.data.gate_energy));
check(Math.abs(viz.data.filter_wash - 0.21) < 1e-9, "filter_wash aus highpass_wash");
check(viz.data.bpm === 124 && viz.data.mood === "transition", "bpm und mood in viz_params");

moe.shutdown();
gateway._close && gateway._close("c1");

console.log(`\n${checks - failures}/${checks} checks bestanden`);
process.exit(failures === 0 ? 0 : 1);
