# DNS Configuration for djjessejay.ch

This document contains the authoritative DNS zone configuration for the djjessejay.ch domain, configured for **Hybrid deployment: GitHub Pages (static) + Custom Server (API/WebSocket) via Cloudflare Worker routing**.

## Live drift — RESTORED at the apex (verified 2026-11-05)

The apex outage first recorded here on 2026-10-16 is over. The records and
routes documented below again describe what the edge serves for static content.
Two things are still open and are listed at the end of this section.

### What was wrong, and what fixed it

| Phase | Symptom | Cause | Resolved |
| --- | --- | --- | --- |
| 2026-10-16 to 2026-11-02 | apex `522`, no `x-proxy` header | Worker routes not bound; the token lacked `Zone > Workers Routes > Edit` | routes are bound — the apex now answers 200 and carries `x-proxy: wdjjj` |
| 2026-11-02 to 2026-11-05 | apex `301` to `http://origin.djjessejay.ch/`, then `403` | the repository's GitHub Pages **Custom domain** field was set to `origin.djjessejay.ch` | field cleared |

The second phase is the one worth remembering, because every component was
healthy throughout it. `marcelraschke.github.io/djjessejay.ch/` answered `301`
with `location: http://origin.djjessejay.ch/`; the Worker relayed that Location
unchanged, which is what `rewriteLocation()` does by design once the upstream
hostname is not the origin host. `/__wdjjj/health` stayed green the whole time.
So a green Worker health endpoint does not mean the site is being served, and
an apex redirect to an unexpected host is worth checking against Settings >
Pages before anything in `infra/cloudflare/`.

A deploy cannot fix it either: a `Build & Deploy` run on 2026-11-05 02:09 UTC
finished `success` and the redirect survived it. With `actions/deploy-pages` the
Custom domain lives in the repository settings, not in the published artifact, so
an artifact without a `CNAME` file neither sets nor clears it. The mechanism by
which a missing `CNAME` drops the domain applies to the branch-based publishing
source, not to this one.

### Verified 2026-11-05 03:20 UTC

| Probe | Expected | Observed |
| --- | --- | --- |
| `https://djjessejay.ch/` | 200 via Worker | 200, `x-proxy: wdjjj`, `server: cloudflare` |
| `https://djjessejay.ch/index.html` | 200 | 200 |
| `https://djjessejay.ch/favicon.svg` | 200 | 200 |
| `https://djjessejay.ch/assets/j-main-seal.svg` | 200 | 200 |
| `https://djjessejay.ch/__wdjjj/health` | `{"ok":true,"proxy":"wdjjj"}` | `{"ok":true,"proxy":"wdjjj","origin":"marcelraschke.github.io","originPrefix":"/djjessejay.ch","version":"2026-09"}` |

Since the health endpoint change after this check, `/__wdjjj/health` answers `{"ok":true,"proxy":"wdjjj","version":{"id":…,"tag":…,"timestamp":…}}` from the `version_metadata` binding and no longer reports the origin host or prefix.
| `https://www.djjessejay.ch/` | 301 to apex | 301 to apex, then 200 |
| `https://marcelraschke.github.io/djjessejay.ch/` | 200 | 200 |
| apex resolution | proxied by Cloudflare | 104.21.53.115, 172.67.212.61 |

The apex resolving to Cloudflare addresses confirms the record is proxied. Whether
it is a single CNAME with no A or AAAA record alongside it cannot be read from
outside the account; confirm that in DNS > Records when convenient.

### Why CI did not catch the first outage, and did catch the second

`live-site-smoke.yml` used to skip every live assertion whenever the health
endpoint was unreachable, so it reported success throughout the 2026-10 outage
(for example the run on 2026-10-16 at 02:15 UTC, with the apex returning 522).
Since that gate was rebuilt, an outage must be fixed or acknowledged with a dated
expiry.

It then did its job twice over. The scheduled runs failed every day from
2026-10-22 to 2026-11-01, turned green by themselves on 2026-11-02 06:49 UTC when
the routes came up, and failed again on 2026-11-03 and 2026-11-04 at 06:42 UTC —
both times at `Apex returns a successful response`, with `Outage readiness gate`
and `Health endpoint` passing first. That step order is what separated "Worker
dead" from "Worker alive, site not served".

### Still open

1. `deploy-wdjjj` is red on every run since 2026-10-22. The preflight reports
   `tokenStatus: "expired"`, `writePermissionVerified: false` — the
   `CLOUDFLARE_API_TOKEN` repository secret has expired. Until it is replaced the
   Worker cannot be deployed at all, so no change under `infra/cloudflare/` can
   reach production. Token requirements are in
   `.github/workflows/deploy-wdjjj.yml` and `ORIGIN-PROTECTION-DEPLOYMENT.md`;
   `-f diagnose_only=true` verifies a new token without uploading anything.
2. The repository variable `LIVE_EDGE_OUTAGE_ACK_UNTIL` may still be set. It only
   takes effect while the health endpoint is unreachable, but it then keeps the
   next outage green up to its expiry date, so it should be deleted now that the
   edge is restored (Settings > Secrets and variables > Actions > Variables).
3. `/api/*` answers `403` with Cloudflare Access's error page. The tunnel is up
   and `API_ORIGIN_HOST` is set, but the deployed Worker sends no Access service
   token, so Access rejects the subrequest. See the ordered prerequisites in
   `infra/cloudflare/wrangler.toml`.
4. `hermes.cy8er.djjessejay.ch` now resolves, but serves no origin and answers
   `530` with Cloudflare's "Origin DNS error" on every path (verified
   2026-12-22). This supersedes the NXDOMAIN observation of 2026-11-06, first
   recorded in the closed, unmerged PR #169. The host now returns
   `188.114.96.0` / `188.114.97.0` — the same proxied Cloudflare edge as the apex
   — so a record for `hermes.cy8er` does exist. `cy8er.djjessejay.ch` itself
   still returns NXDOMAIN, so the record is specific to `hermes.cy8er` and is not
   a wildcard. Because the name resolves in front of an origin that does not, the
   tunnel behind it is down or unbound; the record alone proves nothing about the
   origin. The hostname is configured as `TUNNEL_MERGE_HOST` in
   `workers/superagent-orchestrator/wrangler.jsonc`. **Retired 2026-12-23**: that
   variable, the queue bindings and the hourly cron are removed, `/merge-job`
   answers `410 Gone` instead of `202`, and the deploy job is gone from
   `.github/workflows/cloudflare-superagent-orchestrator.yml`, which now only
   typechecks. The deciding evidence is that the merge server this Worker calls
   has no reachable origin, no `/merge` implementation exists anywhere in this
   repository, and the Worker was never deployed through CI — so it advertised
   acceptance for a pipeline that could never complete. The hostname stays listed
   here because the record still exists in the zone and still answers `530`;
   reviving the pipeline needs a reachable merge server and a documented record,
   not merely the old config back.
   The earlier "NXDOMAIN cannot be claimed" reasoning no longer applies: a
   `cy8er` record now exists, and this file requires that it be documented and
   kept accurate. Re-verified 2026-12-30 with a browser user agent: resolution
   and the `530` interstitial on `/` and `/health` are unchanged. A bare `curl`
   user agent now receives a `403` "Just a moment" challenge on both paths
   instead, so the bot-management caveat applies to this host too.

## Domain Overview

> **ORIGIN_IP**: Platzhalter für die öffentliche IPv4 des Express-Backends. Die Adresse steht bewusst nicht im Repository. Quelle für Betrieb und Rollback: Control Panel des Hosting-Anbieters (Server-Übersicht) oder der Passwort-Manager der Betreiber. Nicht in Issues, PRs oder Logs kopieren.

- **Domain**: djjessejay.ch
- **DNS Provider**: Cloudflare
- **Static Hosting**: GitHub Pages (`marcelraschke.github.io`)
- **API/WebSocket**: Custom Server (IPv4: `ORIGIN_IP`)
- **Routing Layer**: Cloudflare Worker (`djjessejay-router`)
- **CDN/Proxy**: Cloudflare (DDoS protection, caching, SSL termination)
- **Last Updated**: 16.10.2026 (live drift recorded; target state unchanged since 22.08.2026)

## Architecture Overview

```
Visitor Request
     ↓
Cloudflare (djjessejay.ch, proxied)
     ↓
Cloudflare Worker (djjessejay-router)
     ├─ /api/* → Routes to Custom Server (ORIGIN_IP)
     ├─ /ws    → Routes to Custom Server (ORIGIN_IP)
     └─ /*     → Routes to GitHub Pages (marcelraschke.github.io)
```

## Important Notes

1. **GitHub Pages**: Now **enabled** and active for static site deployment. Automatically deployed from `main` branch via `.github/workflows/static.yml`.

2. **Cloudflare Worker**: Acts as intelligent router/reverse proxy:
   - API endpoints (`/api/*`) routed to custom server for Express.js backend
   - WebSocket connections (`/ws`) routed to custom server
   - All other requests routed to GitHub Pages for static assets

3. **Custom Server**: Remains active for API and WebSocket functionality. Not directly exposed to internet; all traffic flows through Cloudflare Worker.

4. **SSL**: Cloudflare Universal SSL for all domains (automatically provisioned).

---

## DNS Zone Records

### SOA Record (Start of Authority)

```
djjessejay.ch. 3600 IN SOA aarav.ns.cloudflare.com. dns.cloudflare.com. 2053592237 10000 2400 604800 3600
```

- **Primary Name Server**: aarav.ns.cloudflare.com.
- **Responsible Email**: dns.cloudflare.com. (admin contact)
- **Serial Number**: 2053592237 (timestamp: 2025-08-08)
- **Refresh**: 10000 seconds (2 hours 46 minutes)
- **Retry**: 2400 seconds (40 minutes)
- **Expire**: 604800 seconds (7 days)
- **Minimum TTL**: 3600 seconds (1 hour)

### NS Records (Name Servers)

```
djjessejay.ch. 86400 IN NS aarav.ns.cloudflare.com.
djjessejay.ch. 86400 IN NS rosalyn.ns.cloudflare.com.
```

Both name servers must be configured in your domain registrar's settings to point to Cloudflare.

### CNAME Record (Apex Domain)

The root domain now points to GitHub Pages:

```
djjessejay.ch. 3600 IN CNAME marcelraschke.github.io.   ; Proxied (orange cloud)
```

**Note**: CNAME replaces the previous A record (ORIGIN_IP). Cloudflare Worker intercepts requests and routes:
- `/api/*` and `/ws` → Custom Server (ORIGIN_IP)
- All other requests → GitHub Pages (marcelraschke.github.io)

This provides a single unified entry point with intelligent routing via Worker.

### CNAME Record (www subdomain) — IMPORTANT: Choose ONE approach

**Option A: Redirect www to apex (recommended)**

Set a permanent redirect in Cloudflare Page Rules:
- **URL**: `www.djjessejay.ch/*`
- **Forward URL**: `https://djjessejay.ch/$1` (with code 301)

This avoids CORS issues and keeps all traffic on `djjessejay.ch`.

**Option B: www as separate CNAME (if needed)**

```
www.djjessejay.ch. 3600 IN CNAME marcelraschke.github.io.   ; Proxied (orange cloud)
```

⚠️ **CORS Warning**: If using Option B, you must update `server.js` allowedOrigins:
```javascript
allowedOrigins: ['https://djjessejay.ch', 'https://www.djjessejay.ch'],
```
Otherwise contact form and API requests from `www.` will fail with CORS errors.

---

## Server Configuration

### Custom Origin Server (API/WebSocket Only)

The origin server at `ORIGIN_IP` now hosts only API endpoints and WebSocket connections. Static files are served by GitHub Pages.

- **Application**: Express.js backend (Node.js >=24)
- **Endpoints**:
  - `/api/*` — REST API endpoints
  - `/ws` — WebSocket server for real-time communication
- **TLS**: A valid certificate for `origin.djjessejay.ch` is required for Cloudflare's **Full (Strict)** SSL mode (otherwise 526). Use Let's Encrypt or equivalent CA.
- **Firewall**: Restrict HTTP/HTTPS inbound to Cloudflare Worker IP ranges (ask Cloudflare for current ranges) plus administrative access. The server should NOT be directly accessible to internet clients — all traffic must flow through Cloudflare Worker.
- **Not Used**: `deploy.sh` has been removed. Static deployment is now handled by GitHub Pages workflow (`.github/workflows/static.yml`).

### GitHub Pages (Static Hosting)

**Critical**: GitHub Pages must be configured with a custom domain, otherwise static requests go to the project-site path (`/djjessejay.ch/`) not the root.

Configuration:
1. Repository → Settings → Pages
2. **Source**: GitHub Actions (set via `.github/workflows/static.yml`)
3. **Custom domain**: Enter `djjessejay.ch`
4. GitHub automatically creates/updates `.github/CNAME` file
5. Check the box: "Enforce HTTPS"
6. Verify: "Your site is live at https://djjessejay.ch"

Once configured:
- Static assets deploy via `.github/workflows/static.yml` on every `main` push
- Cloudflare Worker proxies requests to this origin

### Cloudflare Worker (Routing Layer)

- Worker name: `djjessejay-router`
- Routes `/api/*` and `/ws` to custom server
- Routes all other requests to GitHub Pages
- Deployed in Cloudflare dashboard under Workers & Pages

### Verification Steps (Pre-deployment Checklist)

1. **GitHub Pages Setup** (Repository Settings → Pages)
   - Enable GitHub Pages
   - **Publishing source**: GitHub Actions (NOT "Deploy from branch")
   - **Custom domain**: `djjessejay.ch`
   - Check `.github/CNAME` file exists with `djjessejay.ch`
   - Verify status shows "Your site is live"

2. **DNS Configuration** (Cloudflare Dashboard)
   - Add apex CNAME: `djjessejay.ch` → `marcelraschke.github.io` (Proxied)
   - Remove any existing A/AAAA records at apex
   - Wait for DNS propagation (typically 1–4 hours)
   - Test: `dig djjessejay.ch CNAME +short` → should return `marcelraschke.github.io.`

3. **Cloudflare Worker Deployment**
   - Create Worker `djjessejay-router` with routing logic (see docs/DEPLOYMENT.md)
   - Bind route: `djjessejay.ch/*` → Worker
   - Deploy and test

4. **SSL/TLS Configuration** (Cloudflare Dashboard)
   - Set SSL/TLS mode to **Full (Strict)**
   - Ensure origin cert is valid on custom server

5. **Final Testing**
   - `curl -I https://djjessejay.ch/` → GitHub Pages (200)
   - `curl https://djjessejay.ch/api/health` → Express.js health check
   - Confirm Cloudflare headers in response (`cf-ray`, `server: cloudflare`)

---

## Cloudflare Configuration

### DNS Settings

1. Log in to Cloudflare dashboard
2. Select the `djjessejay.ch` domain
3. Navigate to **DNS → Records**
4. **Remove** any existing A or AAAA records at apex (these conflict with CNAME)
5. Ensure the CNAME record is present and correct:
   - **Name**: `djjessejay.ch` (apex)
   - **Target**: `marcelraschke.github.io`
   - **Proxy**: **Proxied** (orange cloud)
6. ✅ **CNAME only at apex** — do not mix with A/AAAA records

### SSL/TLS Settings

- **SSL/TLS encryption mode**: Full (Strict)
- **Always Use HTTPS**: On
- **HTTP/2**: On
- **HTTP/3 (QUIC)**: On
- **TLS 1.3**: Enabled
- **Minimum TLS Version**: 1.2

### Caching Settings

- **Caching Level**: Standard
- **Browser Cache TTL**: 1 year (recommended for static assets)
- **Always Online**: On (serves cached content if the origin is unreachable)

### Origin Server (for Full Strict SSL)

- Install a valid origin certificate (e.g., Let's Encrypt) covering `origin.djjessejay.ch` (the hostname the Worker requests), plus `djjessejay.ch` and `www.djjessejay.ch` if the origin also serves those; a `*.djjessejay.ch` wildcard does not cover the apex. Full (Strict) returns 526 when the requested hostname is missing from the certificate. Not needed with Cloudflare Tunnel, which terminates TLS at Cloudflare.
- Alternatively, use a Cloudflare Origin CA certificate (valid only for Cloudflare-proxied traffic)

---

## Troubleshooting

### DNS Not Propagating

- Check DNS propagation status using: [https://dnschecker.org/](https://dnschecker.org/)
- Verify all records are correctly entered in Cloudflare
- Ensure name servers at registrar point to Cloudflare

### Site Not Loading Through Cloudflare

1. Verify the CNAME record is **proxied** (orange cloud) in Cloudflare — NOT A records
2. Confirm Cloudflare Worker (`djjessejay-router`) is deployed and routes are bound
3. Test the Worker routing:
   - `curl -I https://djjessejay.ch/` → should route to GitHub Pages (200 with GitHub Pages headers)
   - `curl -I https://djjessejay.ch/api/health` → should route to custom server (200 from Express)
4. Check the custom server is reachable at `ORIGIN_IP` and Cloudflare's IP ranges are whitelisted
5. Confirm the origin TLS certificate is valid (required for Full Strict SSL)
6. Review Cloudflare Worker analytics for routing errors or timeouts

### Mixed Content Warnings

- Ensure all links in your HTML use HTTPS
- Check that no resources are loaded over HTTP
- Use protocol-relative URLs (`//example.com`) or absolute HTTPS URLs

### SSL Certificate Issues

- Cloudflare Universal SSL is provisioned automatically for proxied records
- If the origin certificate is invalid, Cloudflare will return a 525/526 error — renew the origin certificate
- For Full (Strict) SSL, the origin certificate must be issued by a recognized CA or Cloudflare Origin CA

### IPv6 Connectivity Issues

- No direct IPv6 configuration needed — Cloudflare handles IPv6 proxy via their network
- IPv6 visitors access the site through Cloudflare's IPv6-capable anycast
- If issues arise, check that Cloudflare's IPv6 proxying is enabled in SSL/TLS settings

---

## Testing Your Configuration

### Verify DNS Records

```bash
# Check CNAME record (should point to GitHub Pages)
dig djjessejay.ch CNAME +short

# Check NS records
dig djjessejay.ch NS +short
```

### Expected Results

```
# CNAME record should return:
marcelraschke.github.io.

# NS should return:
aarav.ns.cloudflare.com.
rosalyn.ns.cloudflare.com.
```

### Verify Cloudflare Worker Routing

```bash
# Static content (should be served by GitHub Pages)
curl -I https://djjessejay.ch/
# Expected: 200, headers should show GitHub Pages + Cloudflare

# API health endpoint (should route to custom server)
curl https://djjessejay.ch/api/health
# Expected: 200 with JSON response from Express.js (e.g., {"status":"ok"})

# Contact form API (if implemented)
curl -I https://djjessejay.ch/api/contact
# Expected: 405 METHOD NOT ALLOWED (GET not allowed, POST is) if endpoint exists
```

⚠️ **Note**: WebSocket (`/ws`) routing is documented but not yet implemented in `server.js` — if needed, implement the WebSocket server first or remove this route from Worker code.

### Verify Cloudflare Proxying

```bash
# Should return Cloudflare headers (cf-ray, server: cloudflare)
curl -I https://djjessejay.ch/

# Should show Worker is processing requests
# Check Cloudflare dashboard → Workers & Pages → djjessejay-router → Analytics
```

### Verify GitHub Pages Deployment

```bash
# Check that GitHub Pages is serving content
curl -I https://marcelraschke.github.io/

# Confirm via GitHub repository → Settings → Pages
# Status should show "Your site is live at https://marcelraschke.github.io"
```

---

## Undocumented Hosts (2026-10 to 2026-12 Audit)

### Verification environment and method (2026-12-23)

Every host in this section was re-probed on 2026-12-23 from a sandboxed Linux
environment. What that environment can and cannot show is itself part of the
record, because two of the observations below are artifacts of it.

- **All HTTPS egress passes through an HTTP `CONNECT` proxy.** The peer address
  of every connection is the proxy, never an origin. Connection-level IPv4 and
  TLS-peer observations are therefore not possible here, and the edge addresses
  recorded in the 2026-10 and 2026-12 entries below are neither confirmed nor
  contradicted by this pass.
- **DNS is observable**, because name resolution does not go through that proxy:
  `getent hosts` answers from a public resolver and matches the documented
  addresses for `djjj-4z6.pages.dev` (`172.66.44.59` / `172.66.47.197`) and
  `djjessejay-ch.paulimausizu.chatgpt.site` (`104.18.22.186` / `104.18.23.186`)
  exactly.
- **A `502` with a 12-byte `text/plain` `bad gateway` body and no `cf-ray` is the
  proxy, not the target.** A domain guaranteed not to exist returns that response
  byte for byte. Cloudflare-fronted answers in this pass all carried `cf-ray`;
  the proxy's do not. Do not record such a `502` as an origin observation.
- **A `403` with a `Just a moment` challenge is bot management, not an outage.**
  The apex answered `403` to `curl`'s default user agent and `200` to a browser
  agent in the same pass. Every probe below was repeated with a browser user
  agent for that reason; a bare `curl` against a Cloudflare-fronted host in this
  repository proves nothing about availability.

Re-verified with a browser user agent on 2026-12-23:

| Probe | Observed |
| --- | --- |
| `https://djjessejay.ch/` | `200`, `x-proxy: wdjjj`, `cf-ray` present |
| `https://marcelraschke.github.io/djjessejay.ch/` | `200`, 39,561 bytes (`301` without the trailing slash) |
| `https://marcelraschke.github.io/djjessejay.ch/ivdj-supreme.html` | `200`, 63,115 bytes — identical size to the working-tree file |
| `https://hermes.cy8er.djjessejay.ch/` | `530`, Cloudflare interstitial, unchanged |
| `https://djjj-4z6.pages.dev/` | `404`, empty body |
| `https://main.djjj-4z6.pages.dev/` | `302` to `cy8erspace.cloudflareaccess.com` |
| `https://dcddd0c0.djjj-4z6.pages.dev/` | `302` to `cy8erspace.cloudflareaccess.com` |
| `https://djjessejay-ch.paulimausizu.chatgpt.site/` | `200`, 49,654 bytes |
| `https://2b0ff70ea2347c1e25d4c32c661d6356.r2.cloudflarestorage.com/` | `502` from the proxy — not an observation of R2 |

Re-verified with a browser user agent on 2026-12-30 (hermes pass only):

| Probe | Observed |
| --- | --- |
| `https://hermes.cy8er.djjessejay.ch/` | `530`, Cloudflare "Origin DNS error" interstitial, unchanged |
| `https://hermes.cy8er.djjessejay.ch/health` | `530`, Cloudflare "Origin DNS error" interstitial, unchanged |
| `https://cy8er.djjessejay.ch/` | `502` with a 12-byte `bad gateway` body and no `cf-ray` — the proxy response, not an observation; the name still has no A record |

### hermes.cy8er.djjessejay.ch

**Status**: Configured, but has no reachable origin — `530 Origin DNS error` (verified 2026-12-22).

- Re-verified 2026-12-22. The host resolves to `188.114.96.0` / `188.114.97.0`, identical to the apex, and returns `530` with the Cloudflare "Origin DNS error" interstitial on `/` and on `/health`, consistently across repeated requests. The NXDOMAIN observation of 2026-10-13 no longer holds.
- `cy8er.djjessejay.ch` still returns NXDOMAIN, so the record is specific to `hermes.cy8er` and is not a `cy8er` wildcard. `hermes.cy8er` is a multi-level subdomain; each label needs its own record or a covering wildcard.
- `hermes` and `cy8er` do appear in this repository: `workers/superagent-orchestrator/wrangler.jsonc` set `TUNNEL_MERGE_HOST` to this host until the config was retired on 2026-12-23, and that Worker's README described the merge server as a VM reached through a Cloudflare Tunnel. The host was therefore part of an intended deployment even though this file never listed a record for it.
- Impact: none any more. The orchestrator was **retired on 2026-12-23** — see "Still open" above. `TUNNEL_MERGE_HOST`, the queue bindings and the cron are removed, `/merge-job` answers `410 Gone`, and the deploy job was removed from its workflow. Before retirement the risk was that accepted jobs would fail in the queue consumer and dead-letter after 3 retries; nothing accepts jobs now.
- A registered record cannot be taken over by a third party, but resolving to a dead origin is still a serving failure rather than a protection. The Worker side is retired; the record itself is the remaining loose end. Either point it at a documented merge server, or delete the record so the zone stops advertising a host this project does not serve.
- Re-verified 2026-12-23: resolution to `188.114.96.0` / `188.114.97.0` and the `530` interstitial both still hold on `/`. The origin tunnel has not been restored.
- Re-verified 2026-12-30: resolution and the `530` interstitial still hold on `/` and on `/health` with a browser user agent. The origin tunnel has not been restored. A bare `curl` user agent now receives a `403` "Just a moment" challenge on both paths — bot management now covers this host — so browser-agent probes remain mandatory here. `cy8er.djjessejay.ch` still has no A record; the bare-`curl` `502` against it carried no `cf-ray` and a 12-byte `bad gateway` body, which is the proxy response, not a zone observation.

### djjj-4z6.pages.dev

**Status**: Undocumented Cloudflare Pages project, Access-gated, and not built by any workflow in this repository (verified 2026-12-22).

- Host observations on 2026-12-22:
  - `djjj-4z6.pages.dev` → `404`, empty body, no redirect.
  - `main.djjj-4z6.pages.dev` → `302` to `cy8erspace.cloudflareaccess.com` (Cloudflare Access).
  - `dcddd0c0.djjj-4z6.pages.dev` → `302` to `cy8erspace.cloudflareaccess.com`.
- The host resolves to `172.66.44.59` / `172.66.47.197` (Cloudflare Pages), not the apex edge IPs `188.114.96.0` / `188.114.97.0`. It lives outside the `djjessejay.ch` zone and is not controlled by this zone's records.
- The Access application covers the branch alias and the deployment alias but not the project root, which serves no deployment at all. That is consistent with a private preview surface rather than a public site, and it matches the Access-denial pattern that `.github/workflows/deploy-wdjjj.yml` requires of `origin.djjessejay.ch`.
- No workflow in this repository deploys to Cloudflare Pages: there is no `pages-action`, no `wrangler pages deploy`, and no reference to `pages.dev` or `djjj-4z6` in code, docs or `.github/workflows/`. Deployments are therefore most likely produced by Cloudflare's own Git integration on this repository — a build path that bypasses `security-gate.yml`, `provenance-gate.yml` and the artifact-digest verification that `static.yml` enforces.
- `docs/DEPLOYMENT.md` and `CLAUDE.md` describe static hosting as GitHub Pages deployed from `main` via `static.yml`. Cloudflare Pages is not part of the documented architecture, and `/api/*` plus `/ws` routing through the `djjessejay-router` Worker does not cover it.
- Not verifiable from outside: which commit each alias serves. Access blocks unauthenticated requests, and no Cloudflare API credential was available during this audit, so the preview's age and its content parity with `main` remain unknown. Treat it as unverified content until that is established.
- Action: either document the project as an intentional preview and pin its Access policy, or delete it. Left unmanaged it can drift from `main`, and it would become public if the Access policy were loosened or a production alias were assigned.
- Re-verified 2026-12-23: root `404` with an empty body, `main.` and `dcddd0c0.` both `302` to `cy8erspace.cloudflareaccess.com`, and the two edge addresses match the ones recorded above. The Access policy still covers the aliases and not the project root.

### djjessejay-ch.paulimausizu.chatgpt.site

**Status**: Publicly readable and audited as of 2026-12-22. It is a paraphrased reconstruction of this project's site, served outside this repository's control.

- The host previously presented a "Continue with ChatGPT" gate and could not be audited (2026-10-13). On 2026-12-22 `/` returns `200` with 49,654 bytes to an unauthenticated client, with no redirect, and the same response to a browser user agent.
- Still outside the `djjessejay.ch` zone: it resolves to `104.18.22.186` / `104.18.23.186`, unchanged from the 2026-10 audit.
- It presents itself as the real domain despite being served elsewhere. `<title>` is "DJ Jesse Jay — Blue Dimension", `og:url` is `https://djjessejay.ch/`, and `og:image` is `https://djjessejay.ch/og.png`. Search engines and social cards can therefore attribute this third-party page to `djjessejay.ch`.
- The content is a paraphrased reconstruction, not a verbatim copy. Comparing the rendered text of `/` with `index.html` found no shared sentence longer than 60 characters and exactly one near-duplicate: "Die musikalische Identität ist in Vinyl-Kultur und Zürcher Underground-Clubkultur verwurzelt."
- It reproduces this repository's provenance vocabulary and several of its editorial decisions: the claim states `Supported` / `Qualified` / `Pending`, the rule that no current broadcast schedule is published without a live station source, `Galaxy Space Night` framed as qualified first-party history, and an NFT study that states no token was minted and that token ownership alone grants no access.
- It also carries material that does not exist in this repository: a "virtuelle DJ- und Musikschule", an "NFT Lab" section, and an "iVDJ" browser demo. Its frequency motif is internally inconsistent — `97.5 MHz` in the prose, `97.1 MHz` in the signal console.
- Authorship is unresolved. Its use of this repository's claim vocabulary suggests the text was produced with access to repository content, but nothing gathered here establishes who operates the site.
- If the site reproduces or derives from this project's content without authorization, `INCIDENT_RESPONSE.md` defines the project's escalation path; OpenAI also accepts copyright/removal reports via `https://openai.com/policies`.
- Re-verified 2026-12-23: `200` with 49,654 bytes — the same byte count as the 2026-12-22 audit, so the page has not changed since. It still resolves to `104.18.22.186` / `104.18.23.186` and still presents `djjessejay.ch` as its own origin. Newly checked: `/ivdj-supreme.html` returns `404` with a 9-byte body, so the iVDJ demo listed above exists only inside its single page and is not mirrored as a separate document.

### 2b0ff70ea2347c1e25d4c32c661d6356.r2.cloudflarestorage.com

**Status**: The account-level R2 endpoint, built from an identifier this repository publishes on purpose. It is not a bucket URL, and whether anything behind it is publicly readable was **not established** (2026-12-23).

- The label is `CLOUDFLARE_ACCOUNT_ID_PUBLIC` in `.github/workflows/deploy-wdjjj.yml` (line 74), where it is documented as an identifier rather than a credential. The host is therefore derivable by anyone reading this repository, which is the intended state and not a leak. Treat it as public knowledge: it can never be the thing that protects the bucket.
- `https://<account-id>.r2.cloudflarestorage.com/` is the S3-compatible *account* endpoint. It addresses no bucket on its own, and unauthenticated S3 requests need a bucket path plus SigV4 credentials. Public read access to R2 content is published at a different surface — `https://pub-<hash>.r2.dev`, an `r2.dev` subdomain, or a custom domain. No such surface is declared in this repository: a search of every Markdown, JSON, YAML, JavaScript and TOML file for `r2.dev`, `r2.cloudflarestorage`, `R2_BUCKET` and `bucket_name` returned no hit before this entry was written, and the account ID itself occurred in exactly one place, `CLOUDFLARE_ACCOUNT_ID_PUBLIC`.
- DNS resolves the host to `172.64.190.1` / `172.64.66.1`, both Cloudflare R2 edge addresses. Resolution alone proves nothing about this account, because every label under `r2.cloudflarestorage.com` resolves to those two addresses — an invented bucket name resolved identically during this pass. The wildcard is Cloudflare's, not this zone's.
- The `502` recorded against this host in the table above is the sandbox proxy described under *Verification environment*. It answers the identical 12-byte `bad gateway` for a domain that does not exist, it refuses every label in the `r2.cloudflarestorage.com` family, and its responses carry no `cf-ray`. A genuine S3 endpoint (`s3.amazonaws.com`) returned a proper XML `404` through the same proxy, so the block is specific to R2. **The `502` must never be cited as evidence that the bucket is private**, and this audit neither confirms nor denies public exposure.
- Action, to be run from an environment with direct egress or with credentials: `curl -sS -D - https://pub-<hash>.r2.dev/` for any `r2.dev` publication, and `aws s3api get-bucket-policy --bucket <bucket> --endpoint-url https://<account-id>.r2.cloudflarestorage.com` (or Cloudflare dashboard → R2 → *bucket* → Settings → Public access) to read the actual policy. Until one of those is recorded here, treat the bucket's exposure as unknown rather than as either safe or exposed.

## References

- [Cloudflare DNS Documentation](https://developers.cloudflare.com/dns/)
- [Cloudflare Proxy / Orange Cloud](https://developers.cloudflare.com/fundamentals/get-started/concepts/proxy/)
- [Cloudflare SSL/TLS Modes](https://developers.cloudflare.com/ssl/origin-configuration/ssl-modes/)
- [Cloudflare IP Ranges](https://www.cloudflare.com/ips/)
- [Let's Encrypt](https://letsencrypt.org/)

---

*This file was generated on 2025-08-08 and should be updated whenever DNS changes are made.*
