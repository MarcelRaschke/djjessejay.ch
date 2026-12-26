# Set-Registry und LoRa-Ausgaben-Abgleich

Runbook für `archive/sets/`, `archive/lora/ausgaben-snapshot.json` und die
vier zugehörigen Skripte. Die Registry normalisiert vorhandene
Plattform-Evidenz; sie erzeugt keine neuen Aussagen über Sets,
Tracklists oder Sendungen.

## Dateien

| Pfad | Rolle |
|---|---|
| `archive/sets/<platform-track-id>.json` | ein Datensatz pro veröffentlichter Aufzeichnung |
| `archive/sets/index.json` | abgeleitete Übersicht (Sortierung, Anzahl, Kennzahlen) |
| `archive/lora/ausgaben-snapshot.json` | versionierter Nachweis, welche LoRa-Ausgaben geprüft wurden |
| `archive/coverage.json` | abgeleiteter Abdeckungsbericht je Jahr (siehe unten) |
| `archive/schema.yml` | normatives Schema, `set_template` und `set_registry` |
| `scripts/archive-sync-soundcloud.py` | Feed → Registry |
| `scripts/archive-lora-crosscheck.py` | Registry ↔ LoRa-Ausgaben |
| `scripts/archive-render-bd-page.py` | Registry → belegter Block auf `blue-dimension.html` |
| `scripts/archive-coverage-report.py` | Registry + Snapshot → `archive/coverage.json` |

## Abdeckungsbericht (`archive/coverage.json`)

Reine Aggregation, kein Netzwerk, keine neue Aussage über Sets oder
Sendungen — zwei getrennte Zählungen:

- **`bySetYear`**: `archive/sets/*.json` mit `series == "Blue Dimension"`,
  nach dem Jahr von `airdate` gruppiert. Sets ohne `airdate`
  (`airdate_precision: unknown`) zählen unter `withoutAirdate` — ein
  Fehlen wird gezählt, nie stillschweigend weggelassen.
- **`byCrosscheckYear`**: `archive/lora/ausgaben-snapshot.json`, nach Jahr
  der geprüften Ausgaben gruppiert. Deckt nur den Zeitraum ab, den der
  Online-Crosscheck tatsächlich geprüft hat — aktuell nur 2026
  (`archive-lora-crosscheck.py --fetch` lief bisher nur für dieses Jahr).
- **`historicalGap`**: benennt den ungeprüften Zeitraum zwischen 1997
  (`CLAUDE.md`: aktiv seit 1997) und dem ersten im Snapshot geführten
  Jahr ausdrücklich als offene Lücke (`status: not_yet_verified`), statt
  ihn stillschweigend auszulassen. Eine historische Rekonstruktion
  bräuchte eine andere Methodik als der laufende Wochen-Crosscheck
  (Skill `sendungs-archaeologie`: Wayback-Mining, Metadaten-Abgleich,
  akustische Restauration) — das ist bewusst nicht Teil dieses Skripts.

```bash
# Bericht erzeugen bzw. aktualisieren
python3 scripts/archive-coverage-report.py --write

# Bericht gegen die Registry prüfen (kein Netzwerk, in CI)
python3 scripts/archive-coverage-report.py --check
```

## Schlüssel und Felder

- **Primärschlüssel ist die Feed-GUID** (`tag:soundcloud,2010:tracks/<id>`).
  Dateiname, `id` (`set:sc-<id>`) und `platform_track_id` leiten sich aus der
  Track-ID ab. Titel dürfen kuratiert werden, ohne den Datensatz zu brechen.
- **`published_at`** ist der Upload-Zeitpunkt, **`airdate`** der
  Sendetermin. `airdate` wird nur aus einem expliziten Datum in Titel oder
  Beschreibung abgeleitet (`26.03.26`, `16.11.2018`, `2025-08-22`,
  `2026_03_14`). Fehlt ein Datum, bleiben `airdate`, `airdate_precision` und
  `valid_time.start` leer und `precision` steht auf `unknown`.
- **Tippfehler werden nicht geraten.** `12.09.02025` ergibt kein Datum.
- **`observed_time`** ist der Abruf, **`valid_time`** das Archivintervall;
  AGENTS.md verbietet das Zusammenlegen beider Felder.
- Neue Datensätze starten mit `status: unreviewed`, `confidence: 0.0` und
  `review_state: human_review_required`. Kein Skript hebt das an.

Der Sync aktualisiert nur beobachtete Plattformfelder (`canonical_url`,
`media_url`, `byte_length`, `duration`, `duration_seconds`, `description`,
`last_seen_at`). Kuratierte Felder (`title`, `series`, `airdate`,
`valid_time`, `status`, `review_state`, `confidence`) bleiben unangetastet.

## Befehle

```bash
# Registry aus einer lokalen Feed-Kopie aufbauen (deterministisch, für PRs)
python3 scripts/archive-sync-soundcloud.py --feed /tmp/soundcloud.rss \
  --observed 2026-12-22

# Live vom Feed aktualisieren
python3 scripts/archive-sync-soundcloud.py --fetch

# Registry prüfen (kein Netzwerk)
python3 scripts/archive-sync-soundcloud.py --check

# LoRa-Ausgaben online prüfen und Snapshot erneuern (ohne --end: bis heute)
python3 scripts/archive-lora-crosscheck.py --fetch --write \
  --start 2026-01-02 --end 2026-12-18 --report /tmp/lora.md

# Snapshot gegen Registry prüfen (kein Netzwerk)
python3 scripts/archive-lora-crosscheck.py --offline

# Belegten Block auf blue-dimension.html neu erzeugen bzw. prüfen
python3 scripts/archive-render-bd-page.py --write
python3 scripts/archive-render-bd-page.py --check

# Tests
python3 -m unittest discover -s test -p 'test_archive_*.py'
```

## CI

`.github/workflows/archive-lora-crosscheck.yml` läuft in zwei Stufen:

1. **Pull Request (offline):** `--check` auf der Registry, `--offline` auf dem
   Snapshot, `--check` auf dem Seitenblock, danach die Tests. Kein Netzwerk,
   damit ein PR nicht von lora.ch abhängt.
2. **Samstags und per `workflow_dispatch` (online):** alle Freitags-Ausgaben
   bis zum Lauftag prüfen, Bericht in die Job-Zusammenfassung schreiben, den
   erneuerten Snapshot als Artefakt bereitstellen und bei Drift (früher belegte
   Ausgabe liefert jetzt 404) fehlschlagen; das Artefakt gibt es auch dann. Der Lauf schreibt nichts ins Repository;
   die Übernahme des Snapshots ist ein eigener PR.

## Grenzen

- **200 heißt Programm-Ausgabe, nicht Audio.** Eine Ausgabe belegt keinen
  Inhalt, keine Tracklist und keinen Sendungsverlauf.
- **404 heißt nicht „keine Sendung“.** Die Station archiviert rollierend;
  404 kann auch „nicht (mehr) archiviert“ bedeuten.
- **Die Sendung startet in der Nacht Do/Fr um 00:00.** Deshalb gilt eine
  Ausgabe als belegt, wenn ein Datensatz der Reihe `Blue Dimension` `airdate`
  am Ausgabetag oder am Vortag trägt. Sets anderer Reihen zählen nicht.
- **Ohne `airdate` kein Datum auf der Seite.** Der Block zeigt dann `unknown`
  und nennt das Upload-Datum ausdrücklich als `uploaded`.
- **Der Feed reicht nicht bis 1997.** Die Pagination von SoundCloud endet
  beim ältesten aktuell ausgelieferten Item; ältere Sets brauchen andere
  Quellen (Wayback, CDR, Tracklisten).

## Review-Regeln

- Ein Set-Record ist Evidenz-Normalisierung, keine Verifikation.
- `status` und `confidence` ändern nur Menschen, mit neuer Evidenz.
- Ein Klassenwechsel bei einer Provenance-Quelle (`P8` → `P5`) ist ein
  Review-Vorschlag, keine automatische Aufwertung.
- Der generierte Block auf `blue-dimension.html` darf nur dokumentierte
  Links enthalten; die synthetischen Beispielzeilen darüber bleiben als
  Referenz gekennzeichnet.
