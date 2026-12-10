/* engine-mode.js - iVDJ SUPREME Engine-Modus (Phase 2)
 *
 * Schaltet die Workstation zwischen Standalone (WebAudio lokal) und Engine
 * (MoE-DJ ueber das Gateway-Protokoll v1, docs/protocol-v1.md). Im Engine-Modus
 * laufen Deck-Toggle, Crossfader, Transition und Hush als moe:cmd ueber das
 * Gateway (ws://localhost:8765, konfigurierbar ueber localStorage
 * 'ivdj.gateway.url'); die lokale WebAudio-Ausgabe bleibt als Monitor und
 * Redundanz aktiv.
 *
 * Protokollregeln: Envelope v=1, hello/welcome vor allen moe-Nachrichten,
 * req_id-Korrelation mit Ack-Timeout (1 s), Reconnect-Backoff 1..30 s,
 * Auto-Rueckfall auf Standalone bei sys:closed oder ENGINE_OFFLINE.
 *
 * Die Gateway-URL ist im Engine-Panel konfigurierbar (Dialog, persistiert in
 * localStorage 'ivdj.gateway.url', Voreinstellung ws://localhost:8765).
 */
(function () {
  'use strict';

  var PROTOCOL_VERSION = 1;
  var GATEWAY_URL_KEY = 'ivdj.gateway.url';
  var DEFAULT_GATEWAY_URL = 'ws://localhost:8765';
  var ACK_TIMEOUT_MS = 1000;
  var BACKOFF_STEPS_MS = [1000, 2000, 4000, 8000, 16000, 30000];
  var HEARTBEAT_MS = 10000;

  function $(id) { return document.getElementById(id); }

  var mode = 'standalone';           // 'standalone' | 'engine'
  var ws = null;
  var handshakeDone = false;
  var engineConnected = false;
  var reqCounter = 0;
  var pendingAcks = {};              // req_id -> timeout handle
  var backoffIndex = 0;
  var heartbeatTimer = null;
  var fallbackByServer = false;      // true, wenn der Server aktiv geschlossen hat

  function storedGatewayUrl() {
    try {
      return localStorage.getItem(GATEWAY_URL_KEY) || DEFAULT_GATEWAY_URL;
    } catch (e) {
      return DEFAULT_GATEWAY_URL;
    }
  }

  function gatewayUrl() { return storedGatewayUrl(); }

  function gatewayHostLabel() {
    var url = storedGatewayUrl();
    return url.replace(/^wss?:\/\//i, '').replace(/\/$/, '');
  }

  function statusEl() { return $('engStatus'); }

  function setEngStatus(text, cls) {
    var el = statusEl();
    if (!el) return;
    el.textContent = text;
    el.className = 'engstatus' + (cls ? ' ' + cls : '');
  }

  function updateButton() {
    var btn = $('btnEngine');
    if (btn) {
      btn.textContent = mode === 'engine' ? 'ENGINE: AN' : 'ENGINE: AUS';
      btn.className = mode === 'engine' ? 'on' : '';
    }
    var cfg = $('btnEngCfg');
    if (cfg) cfg.textContent = 'GATEWAY: ' + gatewayHostLabel();
  }

  function updateFallbackHint() {
    var el = $('engFallback');
    if (el) el.style.display = fallbackByServer ? '' : 'none';
  }

  function enterStandalone(reason) {
    mode = 'standalone';
    handshakeDone = false;
    engineConnected = false;
    closeSocket();
    clearHeartbeat();
    for (var id in pendingAcks) {
      clearTimeout(pendingAcks[id]);
      delete pendingAcks[id];
    }
    updateButton();
    if (reason) setEngStatus(reason, 'err');
  }

  function closeSocket() {
    if (ws) {
      var s = ws;
      ws = null;
      try { s.close(); } catch (e) {}
    }
  }

  function clearHeartbeat() {
    if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null; }
  }

  function connect() {
    if (mode !== 'engine' || ws) return;
    var url = gatewayUrl();
    setEngStatus('Verbinde mit Gateway (' + url + ') ...');
    try {
      ws = new WebSocket(url);
    } catch (e) {
      scheduleReconnect();
      return;
    }

    ws.onopen = function () {
      backoffIndex = 0;
      handshakeDone = false;
      send({ v: PROTOCOL_VERSION, ns: 'sys', type: 'hello', data: { client: 'ivdj-supreme', proto: [PROTOCOL_VERSION] } });
      startHeartbeat();
    };

    ws.onmessage = function (ev) {
      var msg;
      try { msg = JSON.parse(ev.data); } catch (e) { return; }
      if (!msg || msg.v !== PROTOCOL_VERSION) return;
      if (msg.ns === 'sys' && msg.type === 'welcome') return onWelcome(msg);
      if (msg.ns === 'sys' && msg.type === 'pong') return;
      if (msg.ns === 'sys' && msg.type === 'error') return onSysError(msg);
      if (msg.ns === 'sys' && msg.type === 'closed') {
        fallbackByServer = true;
        updateFallbackHint();
        enterStandalone('Gateway hat die Verbindung geschlossen (sys:closed). Rückfall auf Standalone; WebAudio bleibt aktiv.');
        return;
      }
      if (msg.ns === 'moe' && msg.type === 'ack') return onAck(msg);
      if (msg.ns === 'moe' && msg.type === 'telemetry') return onTelemetry(msg);
      if (msg.ns === 'moe' && msg.type === 'event') return onEvent(msg);
    };

    ws.onclose = function () {
      ws = null;
      clearHeartbeat();
      if (mode === 'engine' && !fallbackByServer) scheduleReconnect();
    };

    ws.onerror = function () {
      setEngStatus('Gateway nicht erreichbar (' + gatewayUrl() + ').', 'err');
    };
  }

  function scheduleReconnect() {
    var delay = BACKOFF_STEPS_MS[Math.min(backoffIndex, BACKOFF_STEPS_MS.length - 1)];
    backoffIndex += 1;
    setEngStatus('Wiederverbindung in ' + (delay / 1000) + ' s ...');
    setTimeout(connect, delay);
  }

  function startHeartbeat() {
    clearHeartbeat();
    heartbeatTimer = setInterval(function () {
      send({ v: PROTOCOL_VERSION, ns: 'sys', type: 'ping', t: Date.now() / 1000 });
    }, HEARTBEAT_MS);
  }

  function onWelcome(msg) {
    handshakeDone = true;
    engineConnected = !!(msg.data && msg.data.engine && msg.data.engine.connected);
    var eng = msg.data && msg.data.engine ? msg.data.engine : null;
    setEngStatus(
      engineConnected
        ? 'Verbunden. Engine ' + (eng ? eng.name + ' ' + eng.version : '') + ' aktiv.'
        : 'Verbunden mit Gateway, Engine offline. Kommandos werden mit ENGINE_OFFLINE beantwortet.',
      engineConnected ? 'ok' : 'err'
    );
    if (!engineConnected) {
      fallbackByServer = false;
      updateFallbackHint();
    }
  }

  function onSysError(msg) {
    var code = msg.data && msg.data.code;
    if (code === 'ENGINE_OFFLINE') {
      setEngStatus('Engine offline (ENGINE_OFFLINE). Rückfall auf Standalone; WebAudio bleibt aktiv.', 'err');
      fallbackByServer = true;
      updateFallbackHint();
      enterStandalone(null);
      return;
    }
    setEngStatus('Gateway-Fehler: ' + code + (msg.data && msg.data.message ? ' - ' + msg.data.message : ''), 'err');
  }

  function onAck(msg) {
    var t = pendingAcks[msg.req_id];
    if (t) { clearTimeout(t); delete pendingAcks[msg.req_id]; }
    var d = msg.data || {};
    if (d.accepted) {
      setEngStatus('Cmd ' + msg.req_id + ': ' + (d.state || 'accepted') +
        (d.eta_s ? ' (ETA ' + d.eta_s + ' s)' : ''), 'ok');
    } else {
      setEngStatus('Cmd ' + msg.req_id + ' abgelehnt: ' + (d.reason || d.state || 'unbekannt'), 'err');
    }
  }

  function onEvent(msg) {
    var d = msg.data || {};
    if (d.event === 'transition_done') {
      setEngStatus('Transition D' + d.from + ' -> D' + d.to + ' abgeschlossen (Beat ' + d.mix_at_beat + ').', 'ok');
    } else if (d.event === 'xrun') {
      setEngStatus('XRun: ' + d.count + ' Ueberschreitung(en), Puffer auf ' + d.buffer + ' skaliert.', 'err');
    }
  }

  function send(msg) {
    if (ws && ws.readyState === 1) {
      try { ws.send(JSON.stringify(msg)); return true; } catch (e) { return false; }
    }
    return false;
  }

  /** Sendet ein moe:cmd mit req_id und Ack-Timeout-Warnung. */
  function sendCmd(cmd, data) {
    if (mode !== 'engine') return false;
    if (!handshakeDone) {
      setEngStatus('Kein Handshake - Kommando verworfen (' + cmd + ').', 'err');
      return false;
    }
    var reqId = 'ivdj-' + (++reqCounter);
    var ok = send({
      v: PROTOCOL_VERSION,
      ns: 'moe',
      type: 'cmd',
      cmd: cmd,
      req_id: reqId,
      data: data || {}
    });
    if (!ok) {
      setEngStatus('Keine Gateway-Verbindung - Kommando verworfen (' + cmd + ').', 'err');
      return false;
    }
    pendingAcks[reqId] = setTimeout(function () {
      delete pendingAcks[reqId];
      setEngStatus('Ack-Timeout fuer ' + cmd + ' (' + reqId + ', ' + ACK_TIMEOUT_MS + ' ms).', 'err');
    }, ACK_TIMEOUT_MS);
    return true;
  }

  /* ---- Konfigurationsdialog (Gateway-URL) ---- */

  function cfgMsg(text, cls) {
    var el = $('engCfgMsg');
    if (!el) return;
    el.textContent = text;
    el.className = 'engcfg-msg' + (cls ? ' ' + cls : '');
    el.style.display = text ? '' : 'none';
  }

  function openConfig() {
    var dlg = $('engCfg');
    if (!dlg) return;
    var input = $('engCfgUrl');
    if (input) input.value = storedGatewayUrl();
    cfgMsg('');
    dlg.style.display = 'flex';
    if (input) { input.focus(); input.select(); }
  }

  function closeConfig() {
    var dlg = $('engCfg');
    if (dlg) dlg.style.display = 'none';
  }

  /** Speichert die URL und baut die Verbindung im Engine-Modus neu auf. */
  function saveConfig() {
    var input = $('engCfgUrl');
    var raw = input ? String(input.value || '').trim() : '';
    if (!raw) {
      try { localStorage.removeItem(GATEWAY_URL_KEY); } catch (e) {}
    } else {
      if (!/^wss?:\/\//i.test(raw) || /\s/.test(raw)) {
        cfgMsg('Ungueltige URL: ws:// oder wss:// am Anfang, ohne Leerzeichen.', 'err');
        return;
      }
      try { localStorage.setItem(GATEWAY_URL_KEY, raw); } catch (e) {}
    }
    var url = storedGatewayUrl();
    closeConfig();
    updateButton();
    if (mode === 'engine') {
      closeSocket();
      clearHeartbeat();
      handshakeDone = false;
      backoffIndex = 0;
      setEngStatus('Gateway-URL geaendert (' + url + '). Neuverbindung ...');
      connect();
    } else {
      setEngStatus('Gateway-URL gespeichert: ' + url + '. Engine-Modus ist AUS.');
    }
  }

  function resetConfig() {
    var input = $('engCfgUrl');
    if (input) input.value = DEFAULT_GATEWAY_URL;
    cfgMsg('Voreinstellung ' + DEFAULT_GATEWAY_URL + ' eingetragen; mit Speichern uebernehmen.', 'ok');
    if (input) input.focus();
  }

  /* ---- Telemetrie-Panel ---- */

  var lastTelemetryAt = 0;

  function onTelemetry(msg) {
    var d = msg.data || {};
    lastTelemetryAt = Date.now();
    var i, deck, el;
    for (i = 1; i <= 4; i++) {
      deck = d.decks ? d.decks[String(i)] : null;
      el = $('engD' + i);
      if (el) {
        el.textContent = deck
          ? (deck.playing ? '\u25B6' : '\u275A\u275A') + ' D' + i + '  ' +
            (deck.bpm ? deck.bpm.toFixed(1) + ' BPM' : '--') + '  ' + (deck.key || '--')
          : 'D' + i + ' leer';
      }
    }
    var gate = d.gate || {};
    var experts = gate.experts || [];
    var weights = gate.weights || [];
    var gateEl = $('engGate');
    if (gateEl) {
      var html = '';
      for (i = 0; i < experts.length; i++) {
        html += '<span class="engexpert" title="' + experts[i] + ' ' + (weights[i] || 0).toFixed(2) + '">' +
          experts[i] + ' <span class="engbar"><span style="width:' +
          Math.round(Math.min(1, Math.max(0, weights[i] || 0)) * 100) + '%"></span></span></span>';
      }
      gateEl.innerHTML = html || '<span class="hint">Keine Experte aktiv.</span>';
    }
    var xEl = $('engXrun');
    if (xEl) xEl.textContent = String(d.xrun_total != null ? d.xrun_total : '--');
    var bEl = $('engBuffer');
    if (bEl) bEl.textContent = String(d.buffer != null ? d.buffer : '--');
    var tr = d.transition || {};
    var pEl = $('engProg');
    if (pEl) {
      var pct = tr.active ? Math.round((tr.progress || 0) * 100) : 0;
      pEl.textContent = tr.active ? pct + ' %' : 'inaktiv';
      var bar = $('engProgBar');
      if (bar) bar.style.width = pct + '%';
    }
  }

  /* ---- UI-Anbindung ---- */

  function toggleEngine() {
    if (mode === 'engine') {
      enterStandalone('Engine-Modus beendet. Standalone aktiv.');
      fallbackByServer = false;
      updateFallbackHint();
      return;
    }
    mode = 'engine';
    updateButton();
    connect();
  }

  // Transition-Buttons im Engine-Panel.
  function bindClick(id, fn) {
    var el = $(id);
    if (el) el.addEventListener('click', function (e) { e.preventDefault(); fn(); });
  }

  document.addEventListener('DOMContentLoaded', function () {
    updateButton();
    updateFallbackHint();
    bindClick('btnEngine', toggleEngine);
    bindClick('btnHush', function () { sendCmd('hush', {}); });
    bindClick('btnTransA', function () { sendCmd('transition', { from: 1, to: 2, bars: 8 }); });
    bindClick('btnTransB', function () { sendCmd('transition', { from: 3, to: 4, bars: 8 }); });
    bindClick('btnEngCfg', openConfig);
    bindClick('engCfgSave', saveConfig);
    bindClick('engCfgReset', resetConfig);
    bindClick('engCfgCancel', closeConfig);

    // Dialog: Enter speichert, Escape schliesst, Klick auf den Hintergrund schliesst.
    var cfgInput = $('engCfgUrl');
    if (cfgInput) {
      cfgInput.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); saveConfig(); }
        if (e.key === 'Escape') { e.preventDefault(); closeConfig(); }
      });
    }
    var cfgOverlay = $('engCfg');
    if (cfgOverlay) {
      cfgOverlay.addEventListener('click', function (e) { if (e.target === cfgOverlay) closeConfig(); });
      cfgOverlay.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeConfig(); });
    }
  });

  // Schnittstelle fuer die Workstation (Hook-Aufrufe im Haupt-Skript).
  window.__ivdjEngine = {
    /** Play/Pause-Toggle eines Decks: sendet play bzw. pause an die Engine. */
    deckToggle: function (deckId, playing) {
      if (mode !== 'engine') return;
      sendCmd(playing ? 'play' : 'pause', { deck: deckId });
    },
    /** Crossfader-Stellung: sendet set_crossfader (Gruppe 'A' oder 'B'). */
    crossfader: function (group, value) {
      if (mode !== 'engine') return;
      sendCmd('set_crossfader', { group: group, value: value });
    },
    /** Pitch-Aenderung eines Decks: sendet set_pitch (Prozent -15..15). */
    pitch: function (deckId, pitchPercent) {
      if (mode !== 'engine') return;
      sendCmd('set_pitch', { deck: deckId, pitch: pitchPercent });
    },
    mode: function () { return mode; },
    lastTelemetryAge: function () { return Date.now() - lastTelemetryAt; }
  };
})();
