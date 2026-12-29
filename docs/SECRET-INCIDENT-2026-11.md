# Secret-Inventur nach dem Vorfall vom 3./4. November 2026

Stand: 25. Dezember 2026. Geltungsbereich: die zehn Repositories unter `github.com/MarcelRaschke` sowie
die Credentials der aktiven Mistral-Vibe-Sitzung.

Dieses Dokument enthält **keine Secret-Werte**, nur Namen, Speicherorte, Scopes und Prüfergebnisse. Es hält
fest, was am 25. Dezember 2026 überprüfbar war, was nur außerhalb dieses Repositories geprüft werden kann und
welche Credentials in welcher Reihenfolge zu rotieren sind.

## 1. Ergebnis in einem Satz

Es gibt **keinen Beleg für eine Wert-Preisgabe in den Repositories**: alle Historien und alle Working Trees sind
frei von echten Credential-Werten. Der eigentliche Befund ist ein **Kontrollverlust**: neun von zehn Repositories
haben kein Secret-Inventar, das Inventar des zehnten Repositories driftet von der Realität weg, und der
wöchentliche Rotations-Audit ist seit seiner Einführung **nie gelaufen**, obwohl er fünfmal „success" meldet.

## 2. Methodik und Belege

| Prüfung | Werkzeug | Ergebnis |
|---|---|---|
| Volltextsuche über alle Blobs aller Branches und Tags, 10 Repos, 13.880 Commits | `git grep` über `rev-list --all` mit 23 Provider-Mustern | nur Platzhalter und Musteredefinitionen |
| Working Tree, alle getrackten Dateien | Musterabgleich plus Entropie-Schwelle 4,6 bit/Zeichen | 5 Treffer, alle harmlos (SRI-Hash, Sigstore-Payload, glTF-Spec-URL, Protobuf-Bytes) |
| Inventar-Abgleich Workflows gegen Inventar | `python3 scripts/secrets-audit.py static` | „Keine Befunde" |
| Secret-Präsenz zur Laufzeit | `HAS_*`-Guards in den Workflow-Logs | 3 Secrets sicher abwesend, 1 sicher vorhanden (Abschnitt 4) |
| Rotationsalter | `remote-audit`-Job | **nicht ermittelbar**, Job überspringt sich selbst (Befund F1) |
| GitHub-Audit-Log, Deploy Keys, Secret-Scanning-Alerts | REST-API | **verweigert** (Abschnitt 7) |

Die Muster deckten ab: Private-Key-Header, AWS Access Key IDs, GitHub-Token (`ghp_`, `gho_`, `ghs_`, `ghu_`,
`github_pat_`), Slack-Webhooks und `xox*`-Token, OpenAI, Anthropic, Google API, Stripe live, SendGrid, npm,
Linear, Cloudinary, JWTs, Connection-Strings mit Credentials, Service-Account-JSON sowie Base64 mit hoher Entropie.

Grenze der Aussage: ein sauberes Scan-Ergebnis schließt eine Kompromittierung **nicht** aus. Secrets können über
die Laufzeitumgebung abgeflossen sein, ohne je im Repository zu stehen. Deshalb sind Abschnitt 6 (Rotation) und
Abschnitt 7 (Audit-Log) unabhängig vom Scan-Ergebnis verbindlich.

## 3. Inventar: Actions-Secrets der zehn Repositories

`dok.` = im Inventar `.github/secrets-inventory.json` mit Scope, Zweck und Intervall dokumentiert.
Ohne `dok.` existiert für das Secret nur eine Referenz im Workflow, keine Metadaten.

| Repository | Sichtbarkeit | Secrets (ohne `GITHUB_TOKEN`) | dokumentiert |
|---|---|---|---|
| `djjessejay.ch` | public | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `CF_CACHE_PURGE_TOKEN`, `GH_PR_TOKEN`, `IVDJ_TRIAGE_TOKEN`, `SECRETS_AUDIT_TOKEN`, `V9_ADMIN_TOKEN`, `SLACK_WEBHOOK_CRITICAL`, `SLACK_WEBHOOK_GITHUB`, `AUDIO_HOST_ATTESTATION_B64`, `AUDIO_HOST_ROOT_PUB_B64`, `EDGE_POLICY_SIGNING_KEY` | 12 von 12 (plus `WEB3_PRIVATE_KEY` als `forbidden`) |
| `Blue-Dimension-` | public | `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_KEY`, `DEPLOY_KNOWN_HOSTS`, `SLACK_WEBHOOK`, `SONAR_TOKEN`, `SONAR_HOST_URL` | 0 von 7 |
| `djjessejay-` | public (Fork) | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `GIT_INTEGRATION_TOKEN` | 0 von 3 |
| `html` | public (Fork) | `PAGES_DEPLOY_KEY`, `MARQUEE_DEPLOY_KEY`, `MARQUEE_PUBLIC_KEY`, `MARQUEE_SERVER` | 0 von 4 |
| `welcome-to-working-copy` | public | `ACCESS_KEY_ID`, `ACCESS_KEY_SECRET`, `AZURE_WEBAPP_PUBLISH_PROFILE`, `GKE_SA_KEY`, `GKE_PROJECT`, `IBM_CLOUD_API_KEY`, `ICR_NAMESPACE`, `OPENSHIFT_TOKEN`, `OPENSHIFT_SERVER`, `REGISTRY_PASSWORD`, `TENCENT_CLOUD_SECRET_ID`, `TENCENT_CLOUD_SECRET_KEY`, `TENCENT_CLOUD_ACCOUNT_ID`, `TF_API_TOKEN`, `TKE_REGISTRY_PASSWORD` | 0 von 15 |
| `jessejay`, `jessejay.ch`, `jessejay.org`, `djjessejay-demos`, `blue-dimension-storyboard` | public bzw. private | nur `GITHUB_TOKEN` | – |

Summe: **41 Secrets über zehn Repositories, davon 29 ohne jede Metadatenbasis.** Die 15 Secrets in
`welcome-to-working-copy` stammen aus einem Vorlagen-Fork (AWS, GCP, Azure, IBM, OpenShift, Tencent); letzter
Push war der 29. Juni 2026, die Workflows sind nach dem Fork-Stand unverändert. Ob dort je Secrets gesetzt
wurden, ist offen — bei gesetzten Werten wäre jeder Cloud-Account betroffen, daher in Abschnitt 6 als P1 geführt.

## 4. Präsenz: was tatsächlich existiert

Der GitHub-App-Token dieser Sitzung darf `actions/secrets` nicht lesen (Abschnitt 7). Die Präsenz wurde deshalb
indirekt über die `HAS_*`-Guards und Fehlermeldungen der Workflow-Läufe bestimmt.

| Secret | Status | Beleg |
|---|---|---|
| `SECRETS_AUDIT_TOKEN` | **abwesend** | Lauf `50807989271`: `HAS_AUDIT_TOKEN: false`, Schritt meldet „SECRETS_AUDIT_TOKEN fehlt" |
| `CF_CACHE_PURGE_TOKEN` (oder `vars.CLOUDFLARE_ZONE_ID`) | **mindestens eines abwesend** | Lauf `51757829515`: `HAS_CF_PURGE: false` in allen Jobs |
| `V9_ADMIN_TOKEN` | **abwesend** | Lauf `51760460937`: „V9_ADMIN_TOKEN is not configured; branch protection needs an admin-scoped token", Gate meldet `UNVERIFIED` |
| `EDGE_POLICY_SIGNING_KEY` | **vorhanden und in Gebrauch** | Lauf `51757829515`: `HAS_EDGE_SIGNING_KEY: true` |
| `CLOUDFLARE_API_TOKEN` | vermutlich vorhanden | `cloudflare-pgp-worker.yml` lief am 20.12.2026 erfolgreich; der Notfallpfad in `deploy-wdjjj.yml` nutzt denselben Namen |
| `IVDJ_TRIAGE_TOKEN`, `SLACK_WEBHOOK_CRITICAL`, `SLACK_WEBHOOK_GITHUB` | unbekannt | `triage-loop.yml` hat **keinen einzigen Lauf** in der Historie |
| `AUDIO_HOST_ATTESTATION_B64`, `AUDIO_HOST_ROOT_PUB_B64` | unbekannt | letzter Lauf übersprang die Tests („No audio-intelligence-moe/tests directory present") |
| `GH_PR_TOKEN` | unbekannt | `auto-pr.yml` lief am 23.12.2026 erfolgreich, der Token wird dort ungeguarded übergeben |

Daraus folgen zwei Aussagen: Zwei inventarisierte Secrets sind belegt abwesend (`SECRETS_AUDIT_TOKEN`,
`V9_ADMIN_TOKEN`). `CF_CACHE_PURGE_TOKEN` ist nicht belegt. `HAS_CF_PURGE` in `static.yml` ist auch dann `false`, wenn nur
`vars.CLOUDFLARE_ZONE_ID` fehlt. Auf Abwesenheit des Tokens darf nur geschlossen werden, wenn die Zone-ID im selben
Lauf gesetzt war. Sonst bleibt der Status unbekannt, bis das Secret unabhängig geprüft ist. Drei inventarisierte Secrets haben einen Konsumenten, der
nie gelaufen ist. Das Inventar beschreibt damit einen Sollzustand, nicht den Istzustand.

## 5. Befunde

**F1 — Der Rotations-Audit ist inert (hoch).** `remote-audit` in `.github/workflows/secret-management.yml`
verlangt `SECRETS_AUDIT_TOKEN`. Fehlt er, greift ein `Skip notice`-Schritt, der nur eine Warnung schreibt; der Job
endet grün. Fünf planmäßige Läufe (23.11., 30.11., 07.12., 14.12., 21.12.2026) melden „success", geprüft wurde
nichts. Damit existiert seit dem 20. November 2026 keine Messung des Rotationsalters — und zur Vorfallzeit
existierte die Datei überhaupt nicht (`f4efd09`, 2026-11-20).

**F2 — Neun von zehn Repositories ohne Inventar (hoch).** 29 Secrets ohne Scope, Zweck, Owner oder Intervall.
Betroffen sind unter anderem ein SSH-Deploy-Key (`DEPLOY_KEY` in `Blue-Dimension-`), zwei Pages-Deploy-Keys
(`html`) und fünfzehn Cloud-Credentials (`welcome-to-working-copy`).

**F3 — Signaturschlüssel jetzt in CI-Custody (hoch).** `EDGE_POLICY_SIGNING_KEY` ist ein Ed25519-Private-Key,
der die kanonische Edge-Policy signiert. Laut Inventar wurde die Custody **am 25. Dezember 2026** von offline nach
GitHub Actions verlagert. Ein Schlüssel, der die Provenance der Site beglaubigt, liegt damit in derselben
Umgebung wie jeder Workflow-Lauf. Ein Ersatz erfordert zusätzlich das Neu-Pinnen von `TRUSTED_KEY` und
`TRUSTED_FINGERPRINT` in `scripts/edge_provenance.py`; es gibt kein Rotationsintervall.

**F4 — Ungepinnte Actions in fünf Repositories (mittel).** `djjessejay-` 19 von 20, `jessejay.ch` 15 von 15,
`welcome-to-working-copy` 27 von 29, `jessejay` und `jessejay.org` je 6 von 6 Referenzen ohne vollen SHA. Ein
bewegtes Tag in einem Drittanbieter-Action ist ein direkter Pfad zu den Secrets des Jobs. `djjessejay.ch` selbst
ist mit 1 von 74 Referenzen nahezu vollständig gepinnt.

**F5 — `pull_request_target` in vier Repositories (mittel).** `greetings.yml` läuft in `djjessejay.ch`,
`djjessejay-`, `jessejay` und `jessejay.org` mit `pull_request_target`. In `djjessejay.ch` wurde das am 25.12.2026
auf `pull_request` umgestellt (`97e3313`), die anderen drei Repositories tragen weiter die privilegierte Variante.

**F6 — Dev-Credential im Repository (niedrig).** `Blue-Dimension-/docker/.env.dev` ist eingecheckt und enthält
ein lokales Datenbank-Passwort. Es ist kein Produktions-Credential, verletzt aber die Regel des Repositories, dass
getrackte `.env`-Dateien reine Beispiele sind (die Prüfung in `secret-management.yml` erzwingt das nur für
`djjessejay.ch`).

**F7 — Kein Audit-Zugang für Agenten (mittel).** Secrets-Metadaten, Deploy Keys, Secret-Scanning-Alerts und das
Audit-Log sind für diese Sitzung nicht lesbar (Abschnitt 7). Jede Rotation muss deshalb manuell verifiziert
werden; ein Agent kann sie weder auslösen noch bestätigen.

## 6. Rotationsmatrix

Reihenfolge und Begründung. Werte werden ausschließlich in der jeweiligen Konsole erzeugt, nie durch einen Agenten.

### P0 — sofort, weil die Kompromittierung des Vorfallszeitraums nicht ausgeschlossen ist

1. **`EDGE_POLICY_SIGNING_KEY`** (F3). Neues Ed25519-Schlüsselpaar offline erzeugen, Secret überschreiben,
   `TRUSTED_KEY` und `TRUSTED_FINGERPRINT` in `scripts/edge_provenance.py` neu pinnen **und zusätzlich die
   gepinnte öffentliche Schlüsseldatei `provenance/edge/trusted-signer.pem` durch den neuen öffentlichen
   Schlüssel ersetzen** — `static.yml` (Schritt "Sign Edge policy candidate") leitet den öffentlichen Schlüssel
   aus dem neuen privaten Schlüssel ab und vergleicht ihn unabhängig gegen genau diese Datei; bleibt sie auf dem
   alten Schlüssel stehen, bricht der Signierschritt mit "Signaturschluessel passt nicht zum gepinnten
   Verifier-Key" ab, auch wenn `TRUSTED_FINGERPRINT` bereits aktualisiert ist. Danach Deploy-Lauf `static.yml`
   starten. Verifikation: `HAS_EDGE_SIGNING_KEY: true` **und** die Signaturprüfung im Lauf ist grün; der Lauf
   verweigert das Signieren, wenn Schlüssel und gepinnter Vertrauensanker nicht zusammenpassen.
2. **`CLOUDFLARE_API_TOKEN`**. Neues Token, Scope unverändert eng: Workers Scripts Edit **und** Zone > Workers
   Routes > Edit, ausschließlich diese eine Zone, kein Account-weites Token. `infra/cloudflare/wrangler.toml`
   bindet Apex- und `www`-Route; `deploy-wdjjj.yml` braucht für Routenänderungen beide Rechte, Scripts Edit
   allein reicht nicht. Fehlt Routes Edit, war das laut `DNS_CONFIG.md` bereits einmal Ursache eines
   mehrtägigen Apex-Ausfalls (522, 16.10.–2.11.2026). Überschreiben, dann den Notfallpfad mit dem Input
   starten: `gh workflow run deploy-wdjjj.yml -f deploy_with_token=true`. Ohne diesen Input wird nicht mit dem
   Token deployt, und ein grüner Lauf sagt nichts über das neue Token. Verifikation: `GET /__wdjjj/health` liefert
   `ok:true`, Apex antwortet 200.
3. **`GH_PR_TOKEN`**, **`IVDJ_TRIAGE_TOKEN`** und — falls gesetzt — **`V9_ADMIN_TOKEN`**. Fine-grained PATs neu
   ausstellen und alte widerrufen. Jeder Token bekommt nur die Rechte seines Verbrauchers:
   - `GH_PR_TOKEN` (`auto-pr.yml`): nur dieses Repository, Contents RW und Pull requests RW.
   - `IVDJ_TRIAGE_TOKEN` (`triage-bootstrap.yml`, `triage-loop.yml`): nur die Repositories aus `triage/config.yaml`.
     Issues RW (Labels bootstrappen, Issues schreiben), Pull requests R, Actions R, Contents R, Metadata R.
     Mit nur Contents RW und Pull requests RW schlagen Triage-Collect und Label-Bootstrap fehl.
   - `V9_ADMIN_TOKEN` (`v9-release-policy.yml`, `scripts/collect-v9-release-evidence.py`): Administration R und
     Metadata R. Die Branch-Protection-Abfrage braucht Administration, Contents und Pull requests nicht.
     Ein fehlendes `V9_ADMIN_TOKEN` ist der gewünschte Zustand, solange das Gate `UNVERIFIED` statt grün meldet.
4. **Connector-Credentials dieser Vibe-Sitzung.** Zwölf aktive Verbindungen, alle OAuth2, alle `status=valid`:
   `github_app`, `gmail`, `google_drive_mcp`, `google_calendar`, `bigquery_`, `slack`, `notion`, `linear`,
   `fireflies`, `cloudinary` (sowie `deepwiki` und `datagouv` ohne eigenen Auth-Mechanismus). Rotation heißt hier
   Widerruf und Neu-Zustimmung, nicht Schlüsseltausch: GitHub `Settings → Applications`, Google
   `myaccount.google.com/connections`, Slack `Apps verwalten`, Notion `Settings → My connections`,
   Linear `Settings → API`, Fireflies und Cloudinary in den jeweiligen Konten. Danach in Studio neu verbinden.

### P1 — innerhalb von 48 Stunden

5. **Deploy-Keys**: `DEPLOY_KEY`/`DEPLOY_KNOWN_HOSTS` (`Blue-Dimension-`, SSH-Zielsystem), `PAGES_DEPLOY_KEY`
   und `MARQUEE_DEPLOY_KEY`/`MARQUEE_PUBLIC_KEY`/`MARQUEE_SERVER` (`html`). Neues Schlüsselpaar, öffentlichen
   Teil im Ziel hinterlegen, privaten Teil überschreiben, alten Deploy-Key löschen.
6. **`welcome-to-working-copy`**: alle fünfzehn Namen prüfen und **löschen, wenn der Workflow nicht gebraucht
   wird**. Ein Vorlagen-Fork ist kein Betriebsziel; jedes gesetzte Cloud-Credential dort ist reine Angriffsfläche.
   Wenn Werte gesetzt waren, gehören sie in den P0-Block.
7. **`GIT_INTEGRATION_TOKEN`** (`djjessejay-`) und **`SONAR_TOKEN`** (`Blue-Dimension-`).

### P2 — innerhalb von 90 Tagen

8. **Slack-Webhooks** (`SLACK_WEBHOOK`, `SLACK_WEBHOOK_CRITICAL`, `SLACK_WEBHOOK_GITHUB`): Webhook neu anlegen,
   alten in Slack löschen. Rotation ist hier identisch mit Neuanlage.
9. **`AUDIO_HOST_ATTESTATION_B64`**: mit der nächsten Attestierung erneuern, kein festes Intervall.

### P3 — kein Secret, aufräumen

10. `CLOUDFLARE_ACCOUNT_ID` und `AUDIO_HOST_ROOT_PUB_B64` (öffentliches Material) als Repository-Variablen
    führen, nicht als Secrets. `WEB3_PRIVATE_KEY` bleibt `forbidden`; ein Wallet-Key gehört unter keinen Umständen
    in CI.

Nach jeder Rotation: `gh workflow run secret-management.yml` und den Bericht im Tracking-Issue `secrets-audit`
prüfen. Das alte Credential erst löschen, wenn der zugehörige Lauf grün ist (Rollback-Fenster).

## 7. Audit-Log-Prüfung

### Was diese Sitzung verweigert bekam

| Abfrage | Antwort |
|---|---|
| `GET /repos/{owner}/{repo}/actions/secrets` | `403 Resource not accessible by integration` |
| `GET /repos/{repo}/keys` (Deploy Keys) | `403 Resource not accessible by integration` |
| `GET /repos/{repo}/secret-scanning/alerts` | `403 Resource not accessible by integration` |
| `GET /repos/{repo}/vulnerability-alerts` | `403 Forbidden` |
| `GET /orgs/MarcelRaschke/audit-log` | `404 Not Found` — `MarcelRaschke` ist ein Benutzerkonto, kein Organisation |
| `GET /users/MarcelRaschke/events` | liefert nur Ereignisse des laufenden Tages, kein Rückgriff auf den 3./4.11. |

Damit ist die Audit-Log-Frage **nicht** durch diesen Agenten beantwortbar. Die Prüfung muss der Kontoinhaber in
den Konsolen vornehmen. Die folgenden Abfragen sind in dieser Reihenfolge abzuarbeiten, Fenster jeweils
**2026-11-03 00:00 bis 2026-11-05 23:59 (UTC+1)**.

### GitHub

- `Settings → Security log` (github.com/settings/security-log): Anmeldungen, neue Geräte, 2FA-Änderungen,
  Erstellung und Widerruf von PATs, OAuth-Autorisierungen, Hinzufügen von Deploy Keys. Das Log reicht 90 Tage
  zurück und deckt den Vorfallzeitraum noch ab — diese Frist läuft Anfang Februar 2027 ab.
- `Settings → Sessions`: alle aktiven Sitzungen, nicht wiedererkannte sofort widerrufen.
- `Settings → Applications`: autorisierte OAuth-Apps und GitHub Apps, unbekannte entfernen.
- `Settings → Developer settings → Personal access tokens`: je Token `Last used` prüfen; alles ohne Nutzung
  widerrufen.
- Je Repository `Settings → Deploy keys` und `Settings → Webhooks → Recent Deliveries`.
- Je Repository `Settings → Secrets and variables → Actions`: Spalte „Updated" — jedes Secret, dessen Datum vor
  dem 3. November 2026 liegt, ist per Definition nicht nach dem Vorfall rotiert und gehört in den P0/P1-Block.

### Cloudflare

- `Manage Account → Audit log`, Fenster wie oben, Filter auf `token.create`, `token.update`, `token.delete`,
  `member.*`, `workers.*`, `zone.*`. Auffällig sind Token-Erstellungen, die nicht auf eine bekannte Rotation
  zurückgehen, und Zugriffe aus unerwarteten IP-Bereichen.
- `My Profile → API Tokens`: Spalte `Last used` je Token.

### Übrige Anbieter

- Google (`myaccount.google.com/security` → „Aktivitäten"/„Verbundene Apps"), Slack (`Access Logs`, sofern der
  Tarif sie führt, sonst `Apps verwalten`), Notion (`Settings → My connections` und `Security`), Linear
  (`Settings → API` und `Audit log`), Fireflies, Cloudinary (Dashboard → Settings → Access Keys), Strato/Hoster
  für `djjessejay.ch` (DNS-Änderungen im Fenster).

### Was bereits ausgeschlossen werden kann

Kein Commit im Fenster 1.–9.11.2026 hat Workflow-Dateien so verändert, dass Secrets exponiert würden. Die
Commit-Autoren im Fenster sind `MarcelRaschke`, `dependabot[bot]`, `github-actions[bot]` und
`noreply@anthropic.com`; `vibe@mistral.ai` tritt im Fenster nicht in Erscheinung. Die Deploy-Härtung
`9d829f1` („Deploy vom gespeicherten API-Token lösen", 5.11.2026) und die Incident-Dokumente vom 5./6.11.2026
(Pull Requests #48, #49) beschreiben einen Edge-Ausfall, nicht einen Credential-Abfluss.

## 8. Offene Punkte

1. `SECRETS_AUDIT_TOKEN` als fine-grained PAT anlegen (Secrets R, Environments R, Metadata R) und als
   Actions-Secret setzen. Ohne ihn bleibt jedes Rotationsalter unbekannt. Der Workflow schlägt bis dahin
   fehl statt still zu bestehen — das ist beabsichtigt (siehe Änderung an `secret-management.yml`).
   Prüfung: `gh workflow run secret-management.yml`. Im Lauf muss `HAS_AUDIT_TOKEN: true` stehen, und der Schritt
   „SECRETS_AUDIT_TOKEN fehlt" darf nicht mehr erscheinen. Das Ergebnis gehört in das Tracking-Issue `secrets-audit`.
2. `CF_CACHE_PURGE_TOKEN` und `vars.CLOUDFLARE_ZONE_ID` prüfen: der Cache-Purge wird bei jedem Deploy
   übersprungen. Beide müssen gesetzt sein, sonst bleibt `HAS_CF_PURGE` false. Prüfung: `gh variable list` zeigt
   die Zone-ID, `gh secret list` zeigt die Namen. Nach dem Setzen `static.yml` starten und `HAS_CF_PURGE: true` im
   Lauf prüfen. Erst dann gilt der Token-Status als belegt.
3. Inventar für die neun übrigen Repositories anlegen oder die betroffenen Secrets löschen — beides ist besser
   als der jetzige Zustand.
4. Secret Scanning mit Push-Protection für die neun öffentlichen Repositories aktivieren. Der Status war über
   die API nicht lesbar (`security_and_analysis` leer), muss also in der Oberfläche geprüft werden.
5. Entscheidung zu F3 dokumentieren: ob ein Signaturschlüssel dauerhaft in Actions-Custody bleiben soll oder
   zurück offline wandert.
6. `docker/.env.dev` in `Blue-Dimension-` durch `.env.example` ersetzen und das Passwort als lokales,
   nicht geteiltes Dev-Credential behandeln.
