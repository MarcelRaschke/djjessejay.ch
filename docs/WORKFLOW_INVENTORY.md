# Workflow-Inventar

Bestandsaufnahme aus Issue #357 ("Workflow-Wildwuchs"), damit der nächste Wildwuchs
auffällt. Erhoben am 2026-12-26 per `gh api repos/.../actions/workflows` und
`.../actions/workflows/<id>/runs?per_page=1` je Datei. Pflegehinweis: bei jeder neuen
oder entfernten Datei in `.github/workflows/` diese Tabelle nachziehen.

## Bestand

39 Dateien nach Entfernung des ungenutzten manuellen Begrüßungs-Templates.
Historische Bestandsaufnahme vom 26.12.: 40 Dateien. Die damalige API lieferte zusätzlich 6 GitHub-eigene `dynamic/...`-Einträge (Copilot, Codespaces-
Prebuilds, Dependabot, Pages-Build) — keine Dateien im Repo, nicht Teil des Dateiinventars.

| Gruppe | Datei | Cron | Letzter Lauf (Stand 2026-12-26) | Status | Ausgelöst durch |
| --- | --- | --- | --- | --- | --- |
| Provenance | `provenance-gate.yml` |  | 2026-12-26 | success | pull_request |
| Provenance | `provenance-sign.yml` |  | 2026-12-13 | failure | workflow_dispatch |
| Provenance | `provenance-validate.yml` |  | 2026-12-26 | success | push |
| Provenance | `provenance-finalize.yml` |  | 2026-08-09 | failure | push |
| Provenance | `build-attest-verify-release.yml` |  | 2026-10-08 | failure | push |
| Provenance | `edge-provenance-acceptance.yml` |  | — | **nie gelaufen** | — |
| Provenance | `generator-generic-ossf-slsa3-publish.yml` |  | 2026-10-22 | failure | release |
| Triage | `triage-bootstrap.yml` |  | — | **nie gelaufen** | — |
| Triage | `triage-ci.yml` |  | 2026-11-12 | success | push |
| Triage | `triage-loop.yml` | (deaktiviert) | — | **nie gelaufen** | — |
| Security | `security-gate.yml` |  | 2026-12-26 | success | pull_request |
| Security | `codeql.yml` | ja | 2026-12-26 | success | pull_request |
| Security | `dependency-review.yml` |  | 2026-12-26 | success | pull_request |
| Security | `secret-management.yml` | ja | 2026-12-26 | success | pull_request |
| Security | `ethicalcheck.yml` |  | 2026-12-26 | success | pull_request |
| Security | `agent-security-gate.yml` |  | 2026-12-26 | success | pull_request |
| Agents | `agent-architecture-gate.yml` |  | 2026-12-26 | success | pull_request |
| Agents | `canonical-metadata-check.yml` |  | 2026-12-26 | success | pull_request |
| Cloudflare/Worker | `deploy-wdjjj.yml` |  | 2026-12-25 | failure | workflow_dispatch |
| Cloudflare/Worker | `cloudflare-pgp-worker.yml` |  | 2026-12-20 | success | push |
| Cloudflare/Worker | `cloudflare-superagent-orchestrator.yml` |  | 2026-12-25 | success | push |
| Archiv/Blue Dimension | `archive-lora-crosscheck.yml` | ja | 2026-12-26 | success | pull_request |
| Archiv/Blue Dimension | `bdsn-sync.yml` | ja (alle 30 min) | 2026-12-25 | success | schedule |
| Archiv/Blue Dimension | `blue-dimension-audio-core.yml` |  | 2026-11-12 | success | push |
| Archiv/Blue Dimension | `audio-host-security.yml` |  | 2026-12-26 | success | pull_request |
| Archiv/Blue Dimension | `audio-lock-generate.yml` |  | 2026-11-15 | success | pull_request |
| Release | `release.yml` |  | 2026-10-22 | failure | push |
| Release | `v9-release-policy.yml` |  | 2026-12-26 | success | pull_request |
| Release | `npm-publish-github-packages.yml` |  | 2026-10-22 | failure | release |
| Release | `static.yml` |  | 2026-12-26 | success | push |
| Meta/Repo | `ci.yml` |  | 2026-12-26 | success | pull_request |
| Meta/Repo | `live-site-smoke.yml` | ja | 2026-12-26 | success | pull_request |
| Meta/Repo | `dual-origin-regression.yml` |  | 2026-12-26 | success | pull_request |
| Meta/Repo | `repo-digest-tests.yml` |  | 2026-12-03 | success | push |
| Meta/Repo | `auto-pr.yml` |  | 2026-12-25 | success | push |
| Meta/Repo | `label.yml` |  | 2026-12-26 | success | pull_request |
| Meta/Repo | `stale.yml` | ja | 2026-12-25 | success | schedule |
| Meta/Repo | `greetings.yml` |  | 2026-12-26 | success | pull_request |
| Meta/Repo | `control-center-foss.yml` |  | 2026-12-25 | success | push |

Kandidaten mit Beleg, bisher ohne Entscheidung: `edge-provenance-acceptance.yml`,
`triage-bootstrap.yml` liefen bis zum 26.12. nie; die Funktionen bleiben erhalten. `provenance-finalize.yml` lief zuletzt vor 138 Tagen,
mit `failure`. `deploy-wdjjj.yml`, `generator-generic-ossf-slsa3-publish.yml`,
`npm-publish-github-packages.yml`, `provenance-sign.yml`, `release.yml`,
`build-attest-verify-release.yml` zeigten beim letzten Lauf `failure` — jeweils eigene
Prüfung nötig, nicht Teil dieses Inventars.

## Umgesetzt aus dem Vorschlag in #357

**Punkt 3 — Dateiname ohne Leerzeichen/Version**: `build-attest-verify-release v.1.1.yml`
→ `build-attest-verify-release.yml`. Dabei ein echter Fund: die
`--certificate-identity`/`--signer-workflow`-Pfade in der Datei erwarteten *schon vorher*
den jetzigen, versionslosen Namen — vor der Umbenennung ein zwangsläufiger
Identitäts-Mismatch bei der Cosign-/`gh attestation verify`-Prüfung im `verify`-Job.
Die Umbenennung macht Dateiname und erwartete OIDC-Workflow-Identität wieder deckungsgleich.
Die Version steht nicht im `name:`-Feld, weil der Workflow über `inputs.release_tag`
parametrisiert ist — es gibt keine feste Versionsnummer, die dort stehen könnte.

**Punkt 5 — Ergebnis als Tabelle in `docs/`**: diese Datei.

## Geprüft, nicht umgesetzt

**Punkt 2 — ein Reusable Workflow für "die Provenance-Kette", aufgerufen aus
`static.yml` und `release.yml`.** Prämisse stimmt nicht: `release.yml` (25 Zeilen) enthält
gar keine Provenance-Logik, nur `gh release create` auf Tag-Push. Die vier
`provenance-*.yml`-Dateien und `static.yml`s inline Edge-Policy-Schritte tragen zwar alle
das Wort "Provenance" im Namen, decken aber drei unabhängige Systeme ab, die kein Code
teilen:

| System | Dateien | Gegenstand |
| --- | --- | --- |
| Software-Supply-Chain-Attestation (Sigstore/Cosign) | `provenance-gate.yml`, `provenance-sign.yml`, `build-attest-verify-release.yml` | signiert/verifiziert einen Release-Tag |
| OSINT-Claims-Ledger | `provenance-validate.yml`, `provenance-finalize.yml` | validiert `website/provenance.json` und Identitäts-Metadaten (Künstler-Biografie, Schema.org) |
| Cloudflare-Edge-Autorisierung | `static.yml` (inline), `edge-provenance-acceptance.yml`, `scripts/edge_provenance.py` | signiert/verifiziert, welche Cloudflare-Transforms (SFA/JSD) für ein konkretes Deployment zulässig sind |

Eine Zusammenlegung würde keine doppelte Logik beseitigen, sondern drei unabhängige
Mechanismen künstlich koppeln. Nicht umgesetzt.

**Punkt 4 — Cron-Trigger auf höchstens 3 Termine bündeln.** Die Beschreibung zählt
7 Cron-Jobs; tatsächlich sind es **6 aktive**: `triage-loop.yml`s Cron-Zeile ist
absichtlich auskommentiert (Kommentar im Workflow: "Phase 2: nur manuell auslösen;
Phase 3: unbeaufsichtigt — Zeilen aktivieren" — eine bewusst noch nicht getroffene
Entscheidung, hier nicht angetastet).

Von den 6 aktiven Cron-Jobs braucht `bdsn-sync.yml` seine 30-Minuten-Kadenz
funktional: er pollt, ob im Schwester-Repo `Blue-Dimension-` ein neuer `bdsn-live`-Tag
existiert, und löst bei Abweichung sofort `static.yml` aus — das ist die einzige Brücke
zwischen den beiden Repos (kein Cross-Repo-Webhook eingerichtet). Eine Bündelung auf
Tages-/Wochentermine würde die Veröffentlichungslatenz von Minuten auf bis zu einen Tag
verschlechtern.

Die übrigen 5 aktiven Cron-Jobs nutzen bereits nur 5 unterschiedliche, sinnvoll
getrennte Zeitpunkte (2× täglich: `stale` 00:32 UTC, `live-site-smoke` 06:37 UTC; 3×
wöchentlich: `secret-management` Mo 05:17, `codeql` Fr 10:26, `archive-lora-crosscheck`
Sa 05:17 — letzterer bewusst auf Samstag, weil die Sendung Do/Fr-Nacht läuft, siehe
`docs/ARCHIVE_REGISTRY.md`). Ein erzwungenes Zusammenlegen auf "höchstens 3 Termine"
würde hier keine Läufe einsparen (jeder Job feuert weiterhin nach seiner eigenen
Kadenz), nur Uhrzeiten verschieben. Nicht umgesetzt, da kein tatsächlicher Nutzen
belegbar ist.

## Nachprüfung am 27.12.2026

Referenz: `66e25454d39bfeea2cda97c2663edf55bf6101a6`.

- `manual.yml` war ein manuell ausgelöstes GitHub-Starter-Template mit genau
  einem Echo-Job; keine Tests, Analyse, Artefakte oder Bereitstellung. Die
  [Laufhistorie](https://api.github.com/repos/MarcelRaschke/djjessejay.ch/actions/workflows/manual.yml/runs?per_page=1)
  zeigte null Läufe. Keine Referenz im versionierten Code außer diesem Inventar;
  die öffentlichen [main-Regeln](https://api.github.com/repos/MarcelRaschke/djjessejay.ch/rules/branches/main)
  zeigten keinen Pflichtstatuscheck dafür. Das Template wird entfernt; sein
  Inhalt ist weiterhin in der Git-Historie verfügbar. Es interpolierte zudem
  einen Eingabewert unmittelbar in einen Shell-Befehl.
- Der CI-Test `test/workflow-triggers.test.mjs` überprüft jetzt die
  Eins-zu-eins-Übereinstimmung von Workflow-Dateien und Inventarzeilen.
  Für neue/entfernte Dateien ist das Inventar im selben PR zu ändern.
- `edge-provenance-acceptance.yml` bleibt als eigenständige signierte
  Live-Abnahme; `triage-bootstrap.yml` und `triage-loop.yml` bleiben
  für die dokumentierte manuelle Triage. Stille/rote Workflows sind
  nicht automatisch entbehrlich. Kein Sicherheits-, Release-,
  Provenienz- oder Deploy-Check wird entfernt.
- 39 statt 40 Dateien; weiterhin sechs unabhängige aktive Zeitpläne.
  Das Ziel ≤20 wird nicht als Abnahmekriterium vorgetäuscht: weitere
  Konsolidierung erst bei belegter funktionaler Gleichwertigkeit.
  Ein Revert dieses PR stellt das Template wieder her.

Die Laufdaten oben sind ein expliziter historischer Snapshot, keine
automatisch aktualisierte Echtzeit-Anzeige.
