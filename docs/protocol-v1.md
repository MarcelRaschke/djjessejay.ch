# iVDJ Gateway-Protokoll v1

Version: 1.0.0-draft. Status: verbindliche Spezifikation für Phase 1 (Gateway-Vereinigung) der Zusammenführung von MoE-DJ-Engine (FastAPI, Port 8000) und iVDJ-Plattform (MCP-Server, Relay bridge.js, Port 8765) hinter einem Unified WebSocket Gateway. Änderungen am Protokoll sind nur über ein Minor-Bump der Protokollversion zulässig; Felder werden additiv ergänzt, bestehende Felder nie umbedeutet.

## 1. Transport und Endpunkte

- Gateway (Relay bridge.js): ws://localhost:8765, Env-Var IVDJ_BRIDGE_HOST wie bisher.
- Engine (FastAPI): http://localhost:8000 mit WebSocket-Endpunkt /ws/console (bestehend) und REST-Endpunkt /moe/* für Kommandos ohne WebSocket (optional, gleiche Payloads).
- Alle Verbindungen laufen im Loopback; ein externer Zugriff ist nicht Teil von v1. Für ein späteres Staging über Cloudflare gilt: wss nur mit Access-Policy, keine Engine-Ports im Internet.
- Ein Client öffnet genau eine Gateway-Verbindung pro Prozess. Der Gateway multiplext alle Namensräume über diese Verbindung.

## 2. Handshake und Versionierung

Nach dem Verbindungsaufbau sendet der Client als erste Nachricht ein hello, der Gateway antwortet mit welcome. Ohne erfolgreichen Handshake verwirft der Gateway alle weiteren Nachrichten.

hello (Client zu Gateway):

```json
{"v": 1, "ns": "sys", "type": "hello", "client": "ivdj-supreme", "proto": [1]}
```

welcome (Gateway zu Client):

```json
{"v": 1, "ns": "sys", "type": "welcome", "proto": 1, "engine": {"name": "moe-dj", "version": "1.0.0", "connected": true}}
```

Regeln: proto ist die Liste der vom Client unterstützten Protokoll-Hauptversionen; der Gateway wählt die höchste gemeinsame und setzt proto im welcome. Bei keiner gemeinsamen Version sendet der Gateway error mit code VERSION_MISMATCH und schliesst die Verbindung. Ist die Engine nicht verbunden, bleibt der Handshake gültig, connected ist false und jede moe-Nachricht erhält bis zum Reconnect einen error mit code ENGINE_OFFLINE.

## 3. Nachrichtenformat (Envelope)

Jede Nachricht ist ein JSON-Objekt mit folgenden Feldern:

| Feld | Typ | Pflicht | Bedeutung |
| --- | --- | --- | --- |
| v | number | ja | Protokoll-Hauptversion, im ersten Release immer 1 |
| ns | string | ja | Namensraum: sys, ivdj oder moe |
| type | string | ja | Nachrichtentyp innerhalb des Namensraums |
| req_id | string | bei cmd und ack | UUID oder monotoner Zähler des Clients, Korrelation von Kommando und Quittung |
| t | number | bei telemetry und event | Monotonic Clock der Engine in Sekunden (Float), nie Date.now |
| data | object | je nach Typ | Nutzlast, Schema im Abschnitt des Typs |

Unbekannte Felder werden von beiden Seiten ignoriert. Unbekannte ns oder type erzeugen error mit code UNKNOWN_MESSAGE und brechen die Verbindung nicht ab.

## 4. Namensraum moe (Engine-Anbindung)

### 4.1 Kommandos (Client zu Engine, type: cmd)

Jedes Kommando trägt req_id. Die Engine antwortet innerhalb von 100 ms mit ack, und zusätzlich asynchron mit event, wenn die Wirkung eintritt.

| Kommando | data-Felder | Beschreibung |
| --- | --- | --- |
| load | deck: 1 bis 4, path: string | Track in ein Deck laden; die Engine analysiert BPM, Key, CLAP-Embedding und Camelot |
| play | deck, quantized: bool | Wiedergabe starten, optional auf den nächsten Beat quantisiert |
| pause | deck | Wiedergabe pausieren |
| stop | deck | Wiedergabe stoppen, Position auf 0 |
| seek | deck, position: Sekunden | Sprung innerhalb des Tracks |
| set_pitch | deck, pitch: Prozent (-15 bis 15) | Pitch ändern |
| set_crossfader | group: "A" oder "B", value: 0 bis 100 | Crossfader-Position setzen |
| transition | from: deck, to: deck, bars: number (4, 8, 16) | Automatischen Übergang planen; die Engine legt den Mixpunkt und den Expertenplan fest |
| hush | keine | Sofort stoppen (Notfall, entspricht ivdj_hush auf Engine-Seite) |

Beispiel transition:

```json
{"v": 1, "ns": "moe", "type": "cmd", "cmd": "transition", "req_id": "r-42", "data": {"from": 1, "to": 2, "bars": 8}}
```

### 4.2 Quittung (Engine zu Client, type: ack)

```json
{"v": 1, "ns": "moe", "type": "ack", "req_id": "r-42", "data": {"accepted": true, "mix_at_beat": 33, "eta_s": 15.4, "state": "planned"}}
```

state ist eines von: planned, rejected. Bei rejected enthält data zusätzlich reason (String).

### 4.3 Telemetrie (Engine zu Client, type: telemetry, 30 Hz)

```json
{"v": 1, "ns": "moe", "type": "telemetry", "t": 1765281600.033, "data": {
  "decks": {
    "1": {"playing": true, "bpm": 124.0, "key": "9A", "position": 71.4, "pitch": 0.0},
    "2": {"playing": false, "bpm": 0, "key": null, "position": 0, "pitch": 0}
  },
  "gate": {"experts": ["eq_balanced", "highpass_wash"], "weights": [0.72, 0.21], "vocal_clash": 0.13},
  "xrun_total": 0,
  "buffer": 1024,
  "transition": {"active": true, "progress": 0.25}
}}
```

Festlegungen: weights hat so viele Einträge wie experts, summiert auf 1 minus Restgewichte der nicht gewählten Experten (Toleranz 0,05). buffer ist die aktuelle Puffergrösse in Samples (1024 oder 2048). Telemetrie wird auch im Standalone-Modus der UI nicht erwartet; fehlende Telemetrie über mehr als 3 Intervalle (100 ms) bedeutet für die UI nicht Engine-Tod, erst ein error mit ENGINE_OFFLINE oder ein closed-Event bedeutet das.

### 4.4 Ereignisse (Engine zu Client, type: event)

| Ereignis | data | Bedeutung |
| --- | --- | --- |
| transition_done | from, to, mix_at_beat | Übergang abgeschlossen, Visual-Mood darf wechseln |
| transition_cancelled | reason | geplanter Übergang wurde abgebrochen |
| xrun | count, buffer | Buffer-Underrun aufgetreten (zusätzlich zum Zähler in der Telemetrie) |
| buffer_scaled | from, to | adaptiver Puffer hat umgeschaltet (1024 auf 2048 oder zurück) |
| track_loaded | deck, bpm, key, camelot | Analyse eines geladenen Tracks abgeschlossen |

## 5. Namensraum ivdj (Plattform und Visuals)

Der Namensraum ivdj übernimmt die bestehenden MCP-Fähigkeiten (ivdj_status, ivdj_pattern, ivdj_visual, ivdj_scene, ivdj_dmx_set, ivdj_render_*) als cmd/ack-Paare mit identischen data-Schemas wie heute. Neu in v1 ist die Visual-Kopplung aus den Gate-Daten:

viz_params (Gateway zu Hydra, 30 Hz, abgeleitet aus der moe-Telemetrie):

```json
{"v": 1, "ns": "ivdj", "type": "viz_params", "t": 1765281600.033, "data": {"gate_energy": 0.83, "filter_wash": 0.21, "vocal_clash": 0.13, "mood": "wave_ii", "bpm": 124.0}}
```

gate_energy ist die Summe der Nicht-Standard-Expertengewichte und steuert die Visual-Intensität, filter_wash das Gewicht des High-Pass-Wash-Experten (Blur- und Sweep-Effekte). Der Gateway, nicht die Engine, leitet viz_params ab; die Engine sendet nur moe-Telemetrie.

## 6. Namensraum sys (Verbindung)

| type | Richtung | Bedeutung |
| --- | --- | --- |
| hello | Client zu Gateway | Handshake-Initiator |
| welcome | Gateway zu Client | Version und Engine-Status |
| ping | beide | Heartbeat alle 10 s |
| pong | beide | Antwort auf ping, gleiche t wie im ping |
| closed | Gateway zu Client | Verbindung wird geschlossen, data enthält reason |

## 7. Fehlerbehandlung

Fehler sind normale Nachrichten, keine Verbindungsereignisse:

```json
{"v": 1, "ns": "sys", "type": "error", "req_id": "r-42", "data": {"code": "ENGINE_OFFLINE", "message": "moe-dj engine not connected"}}
```

Codes: VERSION_MISMATCH, UNKNOWN_MESSAGE, INVALID_PAYLOAD, ENGINE_OFFLINE, DECK_EMPTY, PITCH_RANGE, TRANSITION_INVALID, RATE_LIMITED. Ein error referenziert das req_id des fehlgeschlagenen Kommandos, wenn eines betroffen ist. RATE_LIMITED greift ab 100 Kommandos pro Sekunde pro Client; die Engine verwirft danach Kommandos für 1 s.

## 8. Reconnect-Verhalten

Nach einem Verbindungsabbruf verbindet sich der Client mit exponentiellem Backoff (1 s, 2 s, 4 s, 8 s, Maximum 30 s) neu und führt den Handshake erneut aus. Nach dem Reconnect sendet der Gateway den letzten bekannten Zustand als telemetry, bevor neue Kommandos akzeptiert werden. Verlorene Kommandos werden nicht wiederholt; der Client ist für die Idempotenz seiner Kommandos verantwortlich (Play auf einem spielenden Deck ist ein No-op mit ack).

## 9. Konformanzanforderungen

- Beide Seiten ignorieren unbekannte Felder und unbekannte Typen ohne Abbruch.
- Ein Contract-Test validiert für jeden Nachrichtentyp das Schema gegen JSON Schema (Schemas im Repo unter docs/protocol-v1/schemas/).
- Round-Trip-Zeit von cmd bis ack ist Teil der Metriken (Ziel unter 100 ms).
- Die Telemetrie-Frequenz ist 30 Hz plus/minus 10 Prozent; Abweichungen sind ein Konformanzfehler.
- Die Engine verwendet im Hot-Path keine Wanduhr; t kommt aus der Monotonic Clock.

## 10. Offene Punkte für die Implementierung

- Klären, ob transition auch ohne CLAP-Embedding der Zieldatei planbar ist (Fallback: Camelot-Distanz allein).
- Festlegen, wie bestehende moe_dj_console.html-Clients auf v1 migrieren (Alt-Protokoll parallel bis zum Ende von Phase 1, dann entfernen).
- Entscheidung über die Authentifizierung im Loopback (v1: keine, begründet durch das Loopback-Postulat; jedes Abweichen davon braucht ein v2).
