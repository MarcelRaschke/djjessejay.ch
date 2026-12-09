# iVDJ Gateway-Protokoll v1: JSON-Schemata

Dieses Verzeichnis enthält die JSON-Schemata (Draft 2020-12) für jeden Nachrichtentyp des Gateway-Protokolls v1, Spezifikation: ../protocol-v1.md.

## Dateien

| Datei | Nachricht |
| --- | --- |
| envelope.schema.json | Basis-Envelope (v, ns, type, req_id, t, data) |
| sys/hello.schema.json | sys:hello, Handshake-Initiator |
| sys/welcome.schema.json | sys:welcome, Version und Engine-Status |
| sys/ping.schema.json, sys/pong.schema.json | Heartbeat |
| sys/closed.schema.json | Verbindungsschliessung mit reason |
| sys/error.schema.json | Fehler mit code und message |
| moe/command.schema.json | moe:cmd, alle neun Kommandos per oneOf |
| moe/ack.schema.json | moe:ack |
| moe/telemetry.schema.json | moe:telemetry (30 Hz) |
| moe/event.schema.json | moe:event, alle fünf Ereignisse per oneOf |
| ivdj/viz-params.schema.json | ivdj:viz_params, abgeleitete Visual-Parameter |

## Validierung

Die Contract-Tests in Phase 1 validieren jede gesendete und empfangene Nachricht gegen diese Schemata. Referenzaufrufe:

Python (jsonschema, Draft 2020-12):

```bash
python3 - <<'PY'
import json, jsonschema
schema = json.load(open("moe/telemetry.schema.json"))
msg = json.load(open("fixtures/telemetry.json"))
jsonschema.Draft202012Validator(schema).validate(msg)
PY
```

Node (ajv v8, draft-2020-12):

```bash
npx ajv compile -s moe/telemetry.schema.json -r envelope.schema.json --spec=draft2020
```

## Regeln

- Schemata sind additiv versionierbar: neue optionale Felder ergeben ein Minor-Bump, neue Pflichtfelder oder Bedeutungsänderungen ein v2.
- Unbekannte Felder werden toleriert (envelope.additionalProperties), ausser dort, wo ein Schema sie explizit ausschliesst (additionalProperties: false), damit Tippfehler in Kommandos im Contract-Test scheitern und nicht stillschweigend ignoriert werden.
- Relative $ref-URI werden gegen die Dateipfade dieses Verzeichnisses aufgelöst; in ajv mit -r, in Python mit referencing.Registry oder flachem Laden.
