
/**
 * moe-namespace.js — Erweiterung des iVDJ-Gateway-Relays (bridge.js) um den
 * Namensraum moe des Gateway-Protokolls v1 (docs/protocol-v1.md,
 * Schemata: docs/protocol-v1/schemas/).
 *
 * Einbindung in das bestehende bridge.js (Node.js, ws):
 *
 *   const { registerMoeNamespace } = require("./moe-namespace.js");
 *   const moe = registerMoeNamespace({
 *     gateway,                 // bestehendes Relay: { broadcast(msg), sendTo(clientId, msg), onClientMessage(handler), onClientClose(handler) }
 *     engineUrl: process.env.MOE_DJ_URL || "ws://localhost:8000/ws/console",
 *     validator: null,         // optional: ajv-Validator gegen die Schemata; null = strukturelle Minimalpruefung
 *     logger: console
 *   });
 *
 * Konfiguration: MOE_DJ_URL (Engine-WebSocket), IVDJ_BRIDGE_HOST bleibt unberuehrt.
 * Das Modul beruehrt die bestehenden ivdj_*-Routes nicht; es erweitert das Relay
 * um hello/welcome (sys), moe-Kommandoweiterleitung, Telemetrie-Fan-out und die
 * Ableitung von viz_params fuer Hydra.
 *
 * Protokollregeln umgesetzt: Envelope v=1, req_id-Korrelation, Monotonic Clock im
 * Hot-Path (performance.now()/1000, keine Wanduhr), Reconnect mit exponentiellem
 * Backoff (1/2/4/8... max 30 s), Heartbeat 10 s, Rate-Limit 100 cmd/s pro Client
 * mit 1 s Cooldown, additive Feldtoleranz.
 */

"use strict";

const PROTOCOL_VERSION = 1;
const TELEMETRY_INTERVAL_MS = 1000 / 30; // 30 Hz, Toleranz +/-10 Prozent
const HEARTBEAT_MS = 10000;
const CMD_RATE_LIMIT_PER_S = 100;
const CMD_COOLDOWN_MS = 1000;
const ACK_TIMEOUT_MS = 100;
const BACKOFF_STEPS_MS = [1000, 2000, 4000, 8000, 16000, 30000];

const DEFAULT_EXPERT = "eq_balanced";

function monotonicNow() {
  return performance.now() / 1000;
}

function envelope(type, ns, extra) {
  return Object.assign({ v: PROTOCOL_VERSION, ns, type }, extra || {});
}

function sysError(code, message, reqId) {
  return envelope("error", "sys", {
    req_id: reqId || undefined,
    data: { code, message }
  });
}

/**
 * Strukturelle Minimalpruefung, wenn kein ajv-Validator injiziert wurde.
 * Deckt den Envelope und (in Anlehnung an moe/command.schema.json) alle
 * moe:cmd-Constraints ab, die das Gateway selbst durchsetzen muss.
 */
const MOE_CMDS = ["load", "play", "pause", "stop", "seek", "set_pitch", "set_crossfader", "transition", "hush"];

function validDeck(value) {
  return Number.isInteger(value) && value >= 1 && value <= 4;
}

function structuralValidate(msg) {
  if (!msg || typeof msg !== "object") return "message is not an object";
  if (msg.v !== PROTOCOL_VERSION) return "unsupported protocol version";
  if (typeof msg.ns !== "string" || typeof msg.type !== "string") return "ns and type required";
  if (msg.ns === "moe" && msg.type === "cmd") return validateCommandShape(msg);
  return null;
}

/** Prueft ein moe:cmd gegen die Regeln aus moe/command.schema.json. */
function validateCommandShape(msg) {
  if (typeof msg.req_id !== "string" || msg.req_id.length === 0) return "cmd requires req_id";
  if (!MOE_CMDS.includes(msg.cmd)) return `unknown cmd: ${msg.cmd}`;
  const data = msg.data;
  if (!data || typeof data !== "object" || Array.isArray(data)) return "cmd requires object data";
  const keys = Object.keys(data);
  switch (msg.cmd) {
    case "load":
      if (!validDeck(data.deck) || typeof data.path !== "string" || data.path.length === 0) return "load requires deck 1-4 and non-empty path";
      break;
    case "play":
    case "pause":
    case "stop":
      if (!validDeck(data.deck)) return `${msg.cmd} requires deck 1-4`;
      if (msg.cmd === "play" && keys.includes("quantized") && typeof data.quantized !== "boolean") return "play quantized must be boolean";
      break;
    case "seek":
      if (!validDeck(data.deck) || typeof data.position !== "number" || data.position < 0) return "seek requires deck 1-4 and position >= 0";
      break;
    case "set_pitch":
      if (!validDeck(data.deck) || typeof data.pitch !== "number" || data.pitch < -15 || data.pitch > 15) return "set_pitch requires deck 1-4 and pitch in [-15, 15]";
      break;
    case "set_crossfader":
      if ((data.group !== "A" && data.group !== "B") || !Number.isInteger(data.value) || data.value < 0 || data.value > 100) return "set_crossfader requires group A|B and integer value 0-100";
      break;
    case "transition":
      if (!validDeck(data.from) || !validDeck(data.to)) return "transition requires from/to in 1-4";
      if (![4, 8, 16].includes(data.bars)) return "transition requires bars 4, 8 or 16";
      break;
    case "hush":
      break;
  }
  // additionalProperties: false aus dem Schema
  const allowed = {
    load: ["deck", "path"],
    play: ["deck", "quantized"],
    pause: ["deck"],
    stop: ["deck"],
    seek: ["deck", "position"],
    set_pitch: ["deck", "pitch"],
    set_crossfader: ["group", "value"],
    transition: ["from", "to", "bars"],
    hush: []
  }[msg.cmd];
  for (const k of keys) {
    if (!allowed.includes(k)) return `additional property not allowed: ${k}`;
  }
  return null;
}

class MoeEngineLink {
  constructor(url, handlers, logger) {
    this.url = url;
    this.handlers = handlers; // { onTelemetry, onEvent, onEngineStatus, onRaw }
    this.logger = logger || console;
    this.ws = null;
    this.connected = false;
    this.backoffIndex = 0;
    this.lastTelemetry = null;
    this.closedByUs = false;
    this.heartbeatTimer = null;
    this.retryTimer = null;
    this.connect();
  }

  connect() {
    let WebSocketImpl;
    try {
      WebSocketImpl = require("ws");
    } catch (e) {
      this.logger.error("[moe-ns] ws package not available:", e.message);
      return;
    }
    const ws = new WebSocketImpl(this.url);
    this.ws = ws;
    ws.on("open", () => {
      this.connected = true;
      this.backoffIndex = 0;
      this.startHeartbeat();
      this.handlers.onEngineStatus(true);
    });
    ws.on("message", (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch (e) {
        this.logger.warn("[moe-ns] non-JSON frame from engine");
        return;
      }
      if (this.handlers.onRaw) this.handlers.onRaw(msg);
      if (msg.ns === "moe" && msg.type === "telemetry") {
        this.lastTelemetry = msg;
        this.handlers.onTelemetry(msg);
      } else if (msg.ns === "moe" && msg.type === "event") {
        this.handlers.onEvent(msg);
      }
    });
    ws.on("close", () => {
      this.connected = false;
      this.stopHeartbeat();
      this.handlers.onEngineStatus(false);
      if (!this.closedByUs) this.scheduleReconnect();
    });
    ws.on("error", (err) => {
      this.logger.warn("[moe-ns] engine socket error:", err.message);
    });
  }

  scheduleReconnect() {
    const delay = BACKOFF_STEPS_MS[Math.min(this.backoffIndex, BACKOFF_STEPS_MS.length - 1)];
    this.backoffIndex += 1;
    this.logger.info(`[moe-ns] engine reconnect in ${delay} ms`);
    this.retryTimer = setTimeout(() => this.connect(), delay);
  }

  startHeartbeat() {
    this.heartbeatTimer = setInterval(() => {
      this.sendRaw(envelope("ping", "sys", { t: monotonicNow() }));
    }, HEARTBEAT_MS);
  }

  stopHeartbeat() {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = null;
  }

  sendRaw(msg) {
    if (this.ws && this.connected) {
      try {
        this.ws.send(JSON.stringify(msg));
        return true;
      } catch (e) {
        this.logger.warn("[moe-ns] engine send failed:", e.message);
        return false;
      }
    }
    return false;
  }

  /** Leitet ein validiertes moe:cmd an die Engine weiter. */
  sendCommand(clientMsg) {
    if (!this.sendRaw(clientMsg)) {
      return sysError("ENGINE_OFFLINE", "moe-dj engine not connected", clientMsg.req_id);
    }
    return null; // ack kommt von der Engine und wird per req_id zurueckkorreliert
  }

  /** Letzte bekannte Telemetrie nach Reconnect (Abschnitt 8 der Spezifikation). */
  lastKnownTelemetry() {
    return this.lastTelemetry;
  }

  close() {
    this.closedByUs = true;
    this.stopHeartbeat();
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.ws) this.ws.close();
  }
}

/** Ableitung der viz_params aus moe-Telemetrie (Spezifikation Abschnitt 5). */
function deriveVizParams(telemetry) {
  const gate = (telemetry.data && telemetry.data.gate) || { experts: [], weights: [] };
  const experts = gate.experts || [];
  const weights = gate.weights || [];
  let filterWash = 0;
  let gateEnergy = 0;
  for (let i = 0; i < experts.length; i++) {
    const w = weights[i] || 0;
    if (experts[i] === DEFAULT_EXPERT) continue;
    gateEnergy += w;
    if (experts[i] === "highpass_wash") filterWash = w;
  }
  const anyDeck = telemetry.data && telemetry.data.decks ? telemetry.data.decks["1"] : null;
  return envelope("viz_params", "ivdj", {
    t: telemetry.t,
    data: {
      gate_energy: Math.min(1, Math.max(0, gateEnergy)),
      filter_wash: Math.min(1, Math.max(0, filterWash)),
      vocal_clash: Math.min(1, Math.max(0, gate.vocal_clash || 0)),
      mood: (telemetry.data && telemetry.data.transition && telemetry.data.transition.active)
        ? "transition"
        : "steady",
      bpm: anyDeck ? anyDeck.bpm : 0
    }
  });
}

class ClientRateLimiter {
  constructor() {
    this.counters = new Map(); // clientId -> { windowStart, count, blockedUntil }
  }

  allow(clientId) {
    const now = Date.now();
    let c = this.counters.get(clientId);
    if (!c) {
      c = { windowStart: now, count: 0, blockedUntil: 0 };
      this.counters.set(clientId, c);
    }
    if (c.blockedUntil > now) return false;
    if (now - c.windowStart >= 1000) {
      c.windowStart = now;
      c.count = 0;
    }
    c.count += 1;
    if (c.count > CMD_RATE_LIMIT_PER_S) {
      c.blockedUntil = now + CMD_COOLDOWN_MS;
      return false;
    }
    return true;
  }

  forget(clientId) {
    this.counters.delete(clientId);
  }
}

/**
 * Registriert den moe-Namensraum am bestehenden Relay.
 * Erwartet vom Relay: onClientMessage(handler), broadcast(msg, filter?),
 * sendTo(clientId, msg), onClientClose(handler).
 */
function registerMoeNamespace({ gateway, engineUrl, validator, logger }) {
  const log = logger || console;
  const validate = validator
    ? (msg) => validator.validate(msg) || validator.errorsText()
    : structuralValidate;

  const clients = new Map(); // clientId -> { hello: bool, proto: number }
  const rateLimiter = new ClientRateLimiter();

  const engine = new MoeEngineLink(engineUrl || "ws://localhost:8000/ws/console", {
    onEngineStatus: (connected) => {
      gateway.broadcast(sysError("ENGINE_OFFLINE", connected ? "moe-dj engine connected" : "moe-dj engine disconnected"));
    },
    onTelemetry: (msg) => {
      gateway.broadcast(msg, (clientId) => {
        const c = clients.get(clientId);
        return c && c.hello;
      });
      const viz = deriveVizParams(msg);
      gateway.broadcast(viz, (clientId) => {
        const c = clients.get(clientId);
        return c && c.hello;
      });
    },
    onEvent: (msg) => {
      gateway.broadcast(msg, (clientId) => {
        const c = clients.get(clientId);
        return c && c.hello;
      });
    }
  }, log);

  function handleSys(clientId, msg) {
    if (msg.type === "hello") {
      const offered = Array.isArray(msg.data && msg.data.proto) ? msg.data.proto : [];
      const shared = offered.includes(PROTOCOL_VERSION);
      if (!shared) {
        gateway.sendTo(clientId, sysError("VERSION_MISMATCH", "no shared protocol version", msg.req_id));
        return;
      }
      clients.set(clientId, { hello: true, proto: PROTOCOL_VERSION });
      gateway.sendTo(clientId, envelope("welcome", "sys", {
        data: {
          proto: PROTOCOL_VERSION,
          engine: { name: "moe-dj", version: "1.0.0", connected: engine.connected }
        }
      }));
      const last = engine.lastKnownTelemetry();
      if (last) gateway.sendTo(clientId, last);
      return;
    }
    if (msg.type === "ping") {
      gateway.sendTo(clientId, envelope("pong", "sys", { t: msg.t }));
      return;
    }
    gateway.sendTo(clientId, sysError("UNKNOWN_MESSAGE", `unknown sys type: ${msg.type}`, msg.req_id));
  }

  function handleMoe(clientId, msg) {
    const client = clients.get(clientId);
    if (!client || !client.hello) {
      gateway.sendTo(clientId, sysError("INVALID_PAYLOAD", "handshake required before moe messages", msg.req_id));
      return;
    }
    if (msg.type !== "cmd") {
      // ack/telemetry/event kommen von der Engine; ein Client sendet sie nicht.
      gateway.sendTo(clientId, sysError("UNKNOWN_MESSAGE", `unexpected moe type from client: ${msg.type}`, msg.req_id));
      return;
    }
    const validationError = validate(msg);
    if (validationError) {
      gateway.sendTo(clientId, sysError("INVALID_PAYLOAD", validationError, msg.req_id));
      return;
    }
    if (!rateLimiter.allow(clientId)) {
      gateway.sendTo(clientId, sysError("RATE_LIMITED", "command rate exceeded (100/s), cooling down 1 s", msg.req_id));
      return;
    }
    const err = engine.sendCommand(msg);
    if (err) gateway.sendTo(clientId, err);
  }

  gateway.onClientMessage((clientId, msg) => {
    const validationError = validate(msg);
    if (validationError && !(msg && msg.type === "hello")) {
      gateway.sendTo(clientId, sysError("INVALID_PAYLOAD", validationError, msg && msg.req_id));
      return;
    }
    if (msg.ns === "sys") return handleSys(clientId, msg);
    if (msg.ns === "moe") return handleMoe(clientId, msg);
    // ns ivdj: unveraendert an die bestehende ivdj-Verarbeitung des Relays
  });

  if (gateway.onClientClose) {
    gateway.onClientClose((clientId) => {
      clients.delete(clientId);
      rateLimiter.forget(clientId);
    });
  }

  return {
    engine,
    clientCount: () => clients.size,
    shutdown: () => engine.close()
  };
}

module.exports = { registerMoeNamespace, deriveVizParams, PROTOCOL_VERSION };
