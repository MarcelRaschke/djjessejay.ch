# Changelog

All notable changes to this project will be documented in this file.

## [Unreleased]

### Added
- iVDJ Supreme: Screen Wake Lock für die 30-Minuten-Beat-Messung (`js/jj80/wake-lock.mjs`). Die Sperre wird beim Start angefordert, bei Stopp, Abbruch oder Seitenwechsel freigegeben und bei sichtbarem Tab erneut angefordert, sofern die Messung läuft. Statuszeile zeigt aktiv, nicht verfügbar oder abgelehnt. Ein Hintergrund-Tab macht die Messung weiterhin ungültig.
- Startseite: neue KI-generierte Motive (Hero mit Mobil-Zuschnitt, Sektionen Musik und Signal, Zürich in einer Nachtfassung) als responsive AVIF/WebP/JPEG mit sichtbarer Kennzeichnung, Social-Preview 1200×630, Build über `scripts/build-images.py`. Das bisherige Hero-Porträt entfällt.
- JJ-80: Klangwünsche als Text, lokal per Regelwerk oder nach Einwilligung über Claude (`POST /api/jj80/design`, aus ohne `JJ80_AI_ENABLED=1`), mit „Zurück“. Grundton aus der geschätzten Tonart des Tracks, Stimmung folgt dem Pitch. Datenschutz und KI-Transparenz ergänzt, Betrieb in `docs/JJ80.md`.
- `visuals/signalkonsole/`: Signalkonsole (Blue-Dimension-Arbeitsanzeige mit datiertem Projektstand vom 20.12.2026, Simulationen, lokalem JSON-Import und Collectibles) als statische Seite mit externem CSS/JS und lokal gehosteten Bildern. Der Live-Abgleich der Vorlage (`/api/activity`) ist nicht übernommen.
- Archiv-Abdeckung auf Blue Dimension: synchronisierte Jahreszahlen, offene Datums-/Quelllücken, separate Rechteprüfung und neue offene Set-Zuordnungen im wöchentlichen LoRa-Bericht (#359).
- iVDJ Supreme: JJ-80 Synth (`js/jj80/`), achtstimmig nach der Architektur des Roland MKS-80, AudioWorklet ohne Abhängigkeiten. Folgt dem laufenden Deck über ein eigenes Beat-Raster (`beatgrid.mjs`), läuft durch Master-Kette und Aufnahme, spielbar über MIDI-Kanal 16. Module werden erst beim Einschalten geladen.
- Set-Registry `archive/sets/`: ein Datensatz pro veröffentlichter Aufzeichnung, Primärschlüssel ist die SoundCloud-GUID, Dateiname die Track-ID; `airdate` (Sendung) und `published_at` (Upload) bleiben getrennte Felder. Erzeugt von `scripts/archive-sync-soundcloud.py`, abgeleitete Übersicht in `archive/sets/index.json`, Schema in `archive/schema.yml` (1.2.0) und Runbook in `docs/ARCHIVE_REGISTRY.md`.
- LoRa-Ausgaben-Abgleich `scripts/archive-lora-crosscheck.py` mit versioniertem Nachweis `archive/lora/ausgaben-snapshot.json` und dem Workflow `.github/workflows/archive-lora-crosscheck.yml` (offline als PR-Gate, online samstags mit Drift-Prüfung und Snapshot-Artefakt).
- `scripts/archive-render-bd-page.py` erzeugt den belegten Archiv-Block auf `blue-dimension.html` aus Registry und Snapshot; `docs/ARCHIVE_FEED_FINDINGS_2026-12-22.md` hält die vier Feed-Befunde mit Belegen fest.
- Visual Lab „Wellen im Takt“ (`visuals/wellen/`): audioreaktiver Visualizer für eine lokal gewählte Audiodatei mit den Ansichten Wellen, Spektrum (Log-Frequenzachse 40 Hz bis 16 kHz) und Signalring (vierfach symmetrisch, J•Ր-Emblem). Web Audio AnalyserNode, kein Netzwerkzugriff, kein Mikrofon, Leerlauf bei 124 BPM, `prefers-reduced-motion` respektiert.
- Eigene Seiten `impressum.html` (Angaben nach Art. 3 Abs. 1 lit. s UWG, Haftung, Urheberrecht) und `booking.html` (Formular baut eine mailto-E-Mail oder kopiert den Text, nichts wird übertragen; ohne JavaScript direkter mailto-Link).
- Startseite: Karten „Im Mix: vier Klangfarben“, Chronik 1997 / seit 2001 (als historische Eigenangabe gekennzeichnet) / heute, Teaser und Navigationseintrag Visual Lab.
- Datenschutzerklärung: Abschnitte `#booking-formular` und `#visualizer`, Stand 10. Dezember 2026.
- `test/subpages.test.mjs`: CSP-, Netzwerk-, Pflichtangaben- und Provenance-Guards für die neuen Seiten.
- `visuals/hello-world-tetsuo/`: Lyric-Experience zu Tetsuo — hello, world (v3.0) als eigene Visual-Seite mit Kapitel- und Transkript-Navigation, lokal ladbarer Audio-/Videodatei und Canvas-/WebGL2-/WebGPU-Darstellung. CSS und JS liegen als `hello-world.css`/`hello-world.js` extern vor (strikte Site-CSP, kein Inline-Code); ONNX Runtime Web wird nur aus einem lokalen `ort/`-Bundle geladen, kein CDN.
- Audioreaktive Hero-Schicht auf der V2-Startseite: Blue-Dimension-Referenz-Visual als dekorative Hintergrundebene mit subtiler Idle-Animation, optionalem lokalem Mikrofon-Mitschnitt (Web Audio AnalyserNode, keine Aufnahme, keine Datenübertragung) und `window.BDSNHero`-Brücke für die geplante WebGPU-Pipeline (`js/bdsn-hero.js`, `assets/blue-dimension-reference-visual.svg`).

### Documentation
- `docs/AUDIT_REPORT_2026-04-07.md`: Korrekturhinweis, dass die Empfehlungen zu Webpack und MyISAM/latin1 nicht zum Stack (Tailwind, PostgreSQL/Drizzle, SQLite) passen; `docs/UMSETZUNGSPLAN.md`: P3.2 als umgesetzt markiert, Stand zu P2.6 ergänzt.
- `DNS_CONFIG.md`: Stand von `hermes.cy8er.djjessejay.ch` von NXDOMAIN auf `530 Origin DNS error` korrigiert (Record existiert, Origin fehlt), das Cloudflare-Pages-Projekt `djjj-4z6.pages.dev` als undokumentierter Host aufgenommen, und der externe Host `djjessejay-ch.paulimausizu.chatgpt.site` von „login-gated" auf öffentlich lesbar (2026-12-22) aktualisiert.
- `DNS_CONFIG.md`: Prüfstand 2026-12-23 für `djjessejay.ch`, `marcelraschke.github.io/djjessejay.ch` (inkl. `ivdj-supreme.html`), `hermes.cy8er`, `djjj-4z6.pages.dev`, den externen Host sowie den R2-Account-Endpunkt aufgenommen; neuer Abschnitt „Verification environment“ dokumentiert, dass der 502 dieser Umgebung vom Egress-Proxy stammt (kein `cf-ray`, identisch zur Antwort für eine nicht existierende Domain) und dass der 403 der Bot-Challenge und nicht einem Ausfall entspricht. Der R2-Endpunkt `2b0ff70…r2.cloudflarestorage.com` ist als Account-Endpunkt aus dem absichtlich öffentlichen `CLOUDFLARE_ACCOUNT_ID_PUBLIC` eingeordnet; seine öffentliche Lesbarkeit bleibt **unbestätigt**.

### Provenance
- Prepare v9 source registry, honest archive-status JSON, aligned citation appendix with public HTML, and derived assertion graph. Add draft-only packaging with ZIP hash/size verification and shared CI/deployment bundle checks plus isolated Neo4j import/readback; full archive coverage and human review remain pending.
- Resolve `soundcloud:blue-dimension-2026` and `soundcloud:galaxy-space-night` to concrete first-party track pages (HTTP 200 on 2026-12-22), set `resolution: resolved` and flag both sources `human_review_required`. No claim status, confidence or `sourceResolution` changed; archive receipts remain absent.
- Record four historical LoRa captures, artist statements and SoundCloud metadata. Check raw Pages origin before validating narrowly scoped Cloudflare HTML transformations.

### Changed
- Worker `wdjjj`: Die alte Adresse `/assets/j-main-seal.svg` antwortet mit 301 auf `/assets/J%D5%90-main.svg` (umbenannt in #385), direkt an der Edge, ohne Cache- oder Origin-Zugriff, mit den Sicherheitsheadern des Workers. Weitere Umbenennungen kommen in die Tabelle `PERMANENT_REDIRECTS`; Tests in `test/wdjjj-redirects.test.mjs`.
- `blue-dimension.html`: dokumentierter Archiv-Block mit Links zu veröffentlichten Aufzeichnungen und zu den belegten LoRa-Ausgaben; die bisherigen Beispielzeilen der Visual-Matrix sind als Referenzdaten gekennzeichnet, der Block nennt nur Programm-Nachweise und keine Aussagen zu Tracklist, Audioinhalt oder künftigem Sendeplan.
- Startseite: Header zeigt die Chrome-Wortmarke `assets/dj-jesse-jay-wordmark.webp` (transparenter Hintergrund, 300 × 90 px) statt Emblem-Siegel und Textmarke; „BLUE DIMENSION // 97.5“ bleibt als abgetrennte Zeile erhalten und wird unter 560 px Breite ausgeblendet.
- Bot-Schutz des Kontaktformulars von Google reCAPTCHA v3 auf Cloudflare Turnstile umgestellt (`lib/turnstile.js`, `TURNSTILE_SECRET_KEY`, Repository-Variable `TURNSTILE_SITE_KEY`). Prüfung fail closed inklusive Hostname und Action; keine Google-Cookies mehr.
- `/api/contact` schreibt Name und E-Mail nicht mehr ins Erfolgs-Log.
- `workers/pgp-directory`: Wildcard-CORS auf die Public-Key-Antworten (`/pgp.txt`, `/cy8er.djjessejay.ch.asc`) beschränkt; JSON-Endpunkte (`/`, `/health`, Fehler) antworten ohne `Access-Control-Allow-Origin`.
- `render-farm/render-farm-master.js` bindet standardmäßig `127.0.0.1` statt `0.0.0.0`; LAN-Exposure nur noch explizit über `RENDER_BIND_HOST=0.0.0.0`.
- `honeypot/honeypot-middleware.js` nutzt SHA-256 statt SHA-1 für den Pfad-Fingerprint.
- `docs/CLOUDFLARE-DEPLOY-RECOVERY.md`: zweiter Deploy von Hand (2026-12-20, Worker-Version `9837462c-e722-4947-8528-977b13bca582`) mit den gemessenen Live-Werten nach #328 festgehalten; im Handy-Deploy neu: DNS-Ausfall im proot-Gast, Kontoprüfung vor dem Upload, Hinweise zu Prompts und Aufräumen. `/api/health` antwortet weiter 530.
- `docs/CLOUDFLARE-DEPLOY-RECOVERY.md`: Stand 2026-12-22 geprüft. `/api/health` antwortet wieder 200 (Tunnel hat einen Connector, abgeleitet aus der Antwort), die Workers-Builds-Einstellungen sind weiter unbestätigt („NOT CONFIRMED“ statt „NOT YET IN EFFECT“), die Worker-Version `d326ad9e-5821-45c2-9969-bb30fd83cefd` vom 2026-12-22 13:11 UTC hat keinen belegten Auslöser, und `~/wr` ist laut Betreiber gelöscht. Der Remote-Audit der Secrets bleibt übersprungen, das Löschen von `GCP_SA_KEY`/`GCP_cy8er` ist deshalb nicht bestätigt.

### Removed
- `hero-test.html`: unfertige, öffentlich erreichbare Testseite der Blue-Dimension-Hero-Animation, die Google Fonts nachlud und damit gegen die Site-CSP verstieß; Public-Allowlist, Smoke-Test und Doku entsprechend angepasst.
- `.github/workflows/quickshare_deploy.yml` (Sentinel-Core / QuickShare): der Workflow ist seit seiner Einführung in keinem Lauf gestartet, weil er nicht auf Commit-SHAs gepinnte Actions nutzt, die das Repository sperrt. Zusätzlich verweist er auf eine nicht offizielle Action (`actions/artifacts`) und eine ungültige GCP-Region.
- Inventar-Einträge `GCP_SA_KEY` und `GCP_cy8er` (`.github/secrets-inventory.json`) und der zugehörige Punkt unter "Offene Härtungspunkte" in `docs/SECRET-MANAGEMENT.md`: kein Workflow nutzt die Secrets seit der Entfernung von `quickshare_deploy.yml`. Die Secrets sind im Repository gelöscht und der Service-Account-Key in GCP widerrufen (Angabe des Repository-Eigentümers; der Remote-Audit konnte es noch nicht bestätigen, weil `SECRETS_AUDIT_TOKEN` für den Workflow nicht sichtbar ist).
- Merge-Pfad des `superagent-orchestrator`: Der Worker ist seit 2026-12-23 außer Betrieb. `TUNNEL_MERGE_HOST`, die Queue-Bindings (`superagent-merge-jobs`, `superagent-merge-jobs-dlq`) und der stündliche Cron sind aus `wrangler.jsonc` entfernt, `/merge-job` antwortet `410 Gone` statt `202`, und der Deploy-Job ist aus `.github/workflows/cloudflare-superagent-orchestrator.yml` entfernt (der Typecheck bleibt). Grund: Der aufgerufene Merge-Server hat keinen erreichbaren Origin (`hermes.cy8er.djjessejay.ch` antwortet `530`), im Repository existiert keine Implementierung von `POST /merge`, und der Worker wurde nie über CI deployt — er hat damit Annahme für eine Pipeline zugesagt, die nie abschließen konnte. `CLOUDFLARE_API_TOKEN` und `CLOUDFLARE_ACCOUNT_ID` führen den Workflow nicht mehr als Consumer in `.github/secrets-inventory.json`.

### Fixed
- KI-Routen (JJ-AI, JJ-80, `/api/ai/generate`): Standardmodell `claude-sonnet-5-6` statt des am 30. November 2026 abgeschalteten `claude-sonnet-4-5-20250929`. Antworten werden nach Blocktyp gelesen, Token-Limits lassen Raum für Denkblöcke, `ANTHROPIC_EFFORT` steuert den Aufwand (Standard `low`).
- iVDJ Supreme: Loops, quantisierter Start und Beat-Linien der Zoom-Ansicht rechnen in Track-Zeit und stimmen jetzt auch bei verändertem Pitch. Die BPM-Erkennung wird über das Beat-Raster verfeinert (vorher 10-ms-Stufen, z. B. 122,4 statt 122,0), Sync nutzt den ungerundeten Wert.
- `v9 Release Policy Gate` konnte nie grün werden: `http_404_root_cause`, `http_503_root_cause`, `authenticated_origin` und `release_attestation` wurden in `scripts/collect-v9-release-evidence.py` fest auf `UNVERIFIED` gesetzt, ohne dass irgendein Pfad sie auf `PASS` hätte setzen können, und `branch_protection` scheiterte an `403 Resource not accessible by integration`, weil `GITHUB_TOKEN` Brancheschutz nie lesen darf. Der Release-Hold wird jetzt nur noch außerhalb von `pull_request` durchgesetzt (weiterhin fail-closed: Exit 1 ohne `production_integrity: AUTHORIZED`); ein Pull Request sammelt und meldet dieselbe Evidenz, ohne den Merge zu blockieren. Jeder unverifizierte Gate trägt seinen Grund im Feld `gate_reasons` statt als wiederholte `gh`-Fehlerzeile im Log.
- Die vier Gates ohne Evidenzquelle haben jetzt echte Produzenten in `scripts/v9_evidence.py`: `http_404_root_cause` prüft die kanonischen Pfade und einen echten 404, `http_503_root_cause` verlangt, dass ein AI-`503` durch `jjAi`/`aiEnabled: false` belegt ist, `authenticated_origin` weist die Access-Durchsetzung am Tunnel-Host `origin.djjessejay.ch` ohne Credential nach, und `release_attestation` liest `GET /repos/{owner}/{repo}/attestations/sha1:<Tag-Objekt-Digest>` für das in der Policy genannte Release. `branch_protection` nutzt das optionale Secret `V9_ADMIN_TOKEN`. `PASS` verlangt positive Evidenz, `UNVERIFIED` bleibt für nicht messbare Gates, `BLOCKED` für widerlegte. Dokumentiert in `docs/V9-RELEASE-GATES.md`, mit Tests in `tests/test_v9_release_evidence.py`.
- `scripts/check-pages-upload.py`: der ZIP-Download des Pages-Artefakts wird bei HTTP 404 bis zu zehnmal im Abstand von drei Sekunden wiederholt, weil der Endpunkt den Metadaten hinterherlaufen kann. Andere Fehler brechen sofort ab; Größe, Digest, Commit und Inhalt werden unverändert geprüft.
- `sitemap.xml` ergänzt: `robots.txt` verweist seit jeher auf `https://djjessejay.ch/sitemap.xml`, die URL antwortete live mit 404. Die Datei ist über `lib/public-site.js` im Pages-Artefakt freigegeben, `.gitignore` nimmt sie von der `*.xml`-Sperre aus.
- Add Pages artifact download/readback and commit-bound public v9 checks, use the shared public allowlist for dist, and integrate an honest NOT_READY provenance badge; retain unresolved source and RC holds. Restore the prior pinned Pages uploader as a recovery candidate.
- Verify Neo4j snapshot metadata with scalar count queries instead of parsing Cypher plain output as CSV; retain duplicate and inventory checks.
- CSP von `index-legacy.html` erlaubt `connect-src 'self'`; der Formular-Versand an `/api/contact` war bisher vom Browser blockiert.
- CSP des Cloudflare Workers `wdjjj` von Google reCAPTCHA auf Cloudflare Turnstile umgestellt (`challenges.cloudflare.com`); Google Fonts und `api.anthropic.com` aus der Frontend-CSP entfernt, da `index.html` keine externen Fonts lädt und der Anthropic-Proxy serverseitig läuft.
- `scripts/edge_provenance.py`: der Zeitstempel im eingefügten Cloudflare-Skript darf genau eine Sekunde älter sein als der HTTP-Header `Date`. Bisher scheiterte die Deploy-Prüfung zufällig mit `JSD timestamp mismatch`; jede andere Abweichung wird weiter abgelehnt.
- `greetings.yml` lief bei jedem Pull Request in `startup_failure` mit null Jobs und ohne Log, während der `issues`-Pfad weiter funktionierte. Ursache ist keine YAML-Korrektur, sondern die GitHub-Vorgabe seit 2026-12-02: `pull_request_target` ist in betroffenen öffentlichen Repositories standardmäßig blockiert, solange keine Actions-Event-Policy es erlaubt. Die PR-Begrüßung hängt jetzt an `pull_request` und überspringt Fork-PRs, deren Token nur lesend ist. `.github/workflows/greetings.yml`, `test/workflow-triggers.test.mjs`.

### Security
- `.github/workflows/secret-management.yml`: der `remote-audit`-Job schlägt fehl, wenn `SECRETS_AUDIT_TOKEN` fehlt, statt eine Warnung zu schreiben und grün zu enden. Fünf planmäßige Läufe zwischen 23.11. und 21.12.2026 meldeten Erfolg, ohne Präsenz oder Rotationsalter zu messen.
- `docs/SECRET-INCIDENT-2026-11.md`: Inventur der 41 Actions-Secrets über zehn Repositories nach dem Vorfall vom 3./4.11.2026 — Verifikationsstand je Secret, Rotationsmatrix P0–P3, Prüfplan für die Audit-Logs und die sieben Befunde (kein Wert-Leak in den Historien, aber 29 undokumentierte Secrets, drei nicht existierende Inventareinträge und ein Signaturschlüssel in CI-Custody).
- `docs/SECRET-MANAGEMENT.md`: `remote-audit` als fail-closed dokumentiert, mit Verweis auf den Incident-Bericht.
- Honeypot: begrenzte Request-/Log-/Lesebudgets und Dateirotation, abgesicherter CSV-Export, explizite Proxy-Vertrauensliste und geprüfte Webhook-Zustellung mit begrenzten Wiederholungen. Altlogs vor Umstellung sichern; produktive Client-IP-Zuordnung erfordert verifizierte Proxy-Konfiguration.
- Cloudflare Worker `wdjjj`: durchgereichten Header `Access-Control-Allow-Origin: *` der GitHub-Pages-Herkunft entfernt; ohne CORS-Konsumenten war er eine unnötige Leseerlaubnis für fremde Origins.
- CSP des Workers `wdjjj`: `img-src` und `media-src` auf `'self'`, `data:` und `blob:` beschränkt statt auf beliebige HTTPS-Origins.
- `control-center/foss/api`: `fastify` von 5.12.8 auf 5.12.10 angehoben. 5.12.8 lag in allen fünf im OpenJS-CNA-Feed gemeldeten `fastify`-Bereichen (`< 5.12.9` bzw. `< 5.12.10`), darunter der Auth-Bypass CVE-2026-133326 (Handler läuft nach frühem Client-Disconnect trotz abgelehnter Authentifizierung) sowie CVE-2026-135218 (DoS über viele kleine Body-Chunks).
- `control-center/foss/api/src/auth.ts`: `requireRole()` entscheidet anhand von `request.auth` statt anhand von `reply.sent`. Fehlt der Auth-Kontext, bricht der Guard fail-closed ab, statt die Rollenprüfung zu überspringen.
- `.github/workflows/security-gate.yml`: der Dependency-Audit-Job prüft zusätzlich `control-center/foss/api`; bisher wurde nur das Root-Paket auditiert (`control-center-foss.yml` installiert mit `--no-audit`).

### Removed
- `scripts/replace-recaptcha-key.mjs`, ersetzt durch `scripts/inject-site-keys.mjs`.

### Added
- Pull request template
- CI workflow for Python 3.13 and Node 24
- Feature request issue template update
- `docs/termux-oneshot.md`: einzelner, selbstgenügsamer Setup-Prompt für KI-Agenten in Termux (autonom, lokal, ohne Push)
- Server-side AI proxy endpoint `/api/ai/generate` that holds the Anthropic API key only in the server environment and forwards to Anthropic with server-owned system instructions keyed by feature id.
- Cloudflare Worker routes `/api/*` (GET/HEAD/POST) to the Express backend origin (`API_ORIGIN_HOST`), keeping static-site POST rejection intact for all other paths.
- GitHub Pages build injects the reCAPTCHA site key into `index.html` when the `RECAPTCHA_SITE_KEY` repository variable is set.

### Security
- Removed client-side transmission of an Anthropic API key on the primary path; the browser now calls the own `/api/ai/generate` proxy. A direct browser-to-Anthropic call remains only as a fallback when the proxy reports HTTP 503 and a client-side key is present (e.g. local development).
- System prompts are server-authoritative; clients send only a feature id and user input, preventing system-role prompt injection from the client.
- Added stricter rate limiting for the AI proxy endpoint.
- reCAPTCHA key injection now replaces only the canonical `YOUR_RECAPTCHA_SITE_KEY` placeholder (no partial substring replacement of the JS constant name).
- Edge-CSP (`infra/cloudflare/wdjjj.js`) setzt `script-src-attr 'none'`; Inline-Event-Handler-Attribute und `javascript:`-URLs sind damit gesperrt. `test/wdjjj-csp.test.mjs` fixiert die gehärteten Direktiven und schlägt fehl, sobald eine Direktive entfernt oder erweitert wird oder ein Inline-Handler in die öffentliche Allowlist gelangt. `script-src` behält `'unsafe-inline'`, weil Cloudflare pro Request ein Inline-Precursor-Skript in HTML-Antworten injiziert; Begründung und Restrisiko stehen in `SECURITY.md`.

### Changed
- Pull request template now asks for a changelog entry.
- Live-site smoke test now also rejects disallowed methods (DELETE) on `/api/*`.
- `.gitignore` excludes Python bytecode (`__pycache__/`, `*.pyc`).
