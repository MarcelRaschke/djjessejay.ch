# SuperAgent Orchestrator Worker — retired

> **Status: retired 2026-12-23.** This Worker is not deployed and must not be
> deployed. `/merge-job` answers `410 Gone`, the queue bindings and the hourly
> cron are removed, and `TUNNEL_MERGE_HOST` is no longer configured. The deploy
> job was removed from `.github/workflows/cloudflare-superagent-orchestrator.yml`;
> only the typecheck remains.
>
> Why: the merge server this Worker calls had no reachable origin
> (`hermes.cy8er.djjessejay.ch` answers `530 Origin DNS error`), the repository
> contains no implementation of the `/merge` endpoint the Worker expects, and the
> Worker was never deployed through CI. The Worker advertised `POST /merge-job`
> with `202` for a pipeline that could never complete. See `DNS_CONFIG.md`.
>
> Reviving the pipeline needs all of the following: a running merge server that
> implements `POST /merge`, a Cloudflare Tunnel public hostname for it, a DNS
> record documented in `DNS_CONFIG.md`, the queue bindings and `TUNNEL_MERGE_HOST`
> restored in `wrangler.jsonc`, the `410` handler replaced, and the deploy job
> restored. The original implementation remains in git history.

Cloudflare Worker, der Merge-Jobs von mehreren Agent-Branches orchestrieren
sollte: Annahme über `/merge-job` (Queue), Ausführung des Merges auf der VM
(`hermes.cy8er.djjessejay.ch` via Cloudflare Tunnel), Test-Gate und
Pull-Request-Erstellung mit Auto-Merge.

## Endpunkte

- `GET /health` — Liveness-Check. Meldet `status: "retired"`.
- `POST /merge-job` — **retired**, antwortet `410 Gone`. Nimmt keine Jobs mehr an
  und schreibt nichts in eine Queue.

## Konfiguration

`wrangler.jsonc` enthält bewusst nur noch `DEPLOYMENT_ENV: "retired"`. Secrets
per `wrangler secret put` setzen (nur bei einer Wiederinbetriebnahme):

- `MERGE_TOKEN` — Bearer-Token für die VM.
- `GITHUB_TOKEN` — GitHub-Token für PR-Erstellung.
- `CF_ACCESS_CLIENT_ID` / `CF_ACCESS_CLIENT_SECRET` — optional, nur wenn der
  Tunnel-Host hinter Cloudflare Access liegt.

Beide Queues (`superagent-merge-jobs`, `superagent-merge-jobs-dlq`) werden nicht
mehr angelegt oder gebunden. Der frühere Befehl war:

```bash
npm run queue:create
```

## Entwicklung

```bash
npm install
npm run check    # tsc + wrangler dry-run
```

`npm run deploy` ist vorhanden, aber durch die retirement-Entscheidung nicht mehr
Teil von CI. Ein Deploy würde einen Worker veröffentlichen, der nur `410`
antwortet.
