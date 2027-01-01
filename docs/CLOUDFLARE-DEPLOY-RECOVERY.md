# Cloudflare deployment recovery

## The deploy no longer runs on a stored API token

This change moves the regular Worker deploy out of GitHub Actions. It is meant
to run at Cloudflare, through Workers Builds, where the Cloudflare "Workers and
Pages" GitHub App is installed on the repository and Cloudflare deploys on every
push to `main`. The trust direction is then reversed: Cloudflare holds a
connection to GitHub instead of GitHub holding a Cloudflare secret, so no
Cloudflare credential in this repository can expire.

NOT CONFIRMED. Workers Builds for `wdjjj` failed on every run from 2026-10-13
because its build command was `gobuild`, a command that does not exist. The
owner reported on 2026-12-20 that the three settings below were corrected.
Nothing has confirmed it: no Workers Builds check or status is attached to the
merge commits of #328, #329, #331, #332, #340 and #341 (2026-12-20 and
2026-12-22), the six that were checked. Until a Workers Builds result for a push
to `main` is seen, treat the settings as unverified. The deploys that are
verified are the emergency path (`deploy_with_token=true`, which needs a valid
token) and the phone path below. The three settings are necessary but not
sufficient on their own; see "Order of operations" below for the secrets that
gate the upload.

On 2026-12-18 and again on 2026-12-20 the Worker was deployed from `main` by
hand, with no stored token, through the path in "Deploy from a phone, without a
token" below. The second deploy put #328 live (version
`9837462c-e722-4947-8528-977b13bca582`, uploaded 07:19 UTC). Neither deploy
touched the Workers Builds settings.

On 2026-12-22 at 13:11:19 UTC the live version changed again, to
`d326ad9e-5821-45c2-9969-bb30fd83cefd`. No `Deploy wdjjj` run and no commit on
`main` falls on that time: the commits before and after it merged at 2026-12-20
19:55 UTC and 2026-12-22 15:51 UTC, and `infra/cloudflare/` has not changed since
`12b8bc8`. Whether a deploy by hand, a Workers Builds run, or a new version made
by changing a secret or a setting created it was not established. The version
list of the Worker in the dashboard shows the source.

That failure mode is the reason. A hand-made API token with a TTL blocked every
deploy from 2026-10-22 to at least 2026-11-05; the preflight reported
`tokenStatus: "expired"`, `writePermissionVerified: false` on each run. It was
the second outage of that kind. Cloudflare's API does not support OIDC or
workload-identity federation, so the token could not be replaced by something
short-lived — only by removing it from the path.

Workers Builds settings (Workers & Pages > wdjjj > Settings > Build):

| Field | Value |
| --- | --- |
| Root directory | `infra/cloudflare` |
| Build command | *(empty)* |
| Deploy command | `npx wrangler deploy` |

The deploy command calls Wrangler, so `infra/cloudflare/wrangler.toml` stays the
source of configuration and the dashboard supplies only the trigger. Before this
correction the field held `gobuild`, a command that does not exist, which is why
every Workers Builds run failed from 2026-10-13 onwards. An earlier revision of
the deploy audit called that failure a protection, on the reasoning that a
successful run would deploy from dashboard configuration instead of from
`wrangler.toml`. That is true only if the command bypasses Wrangler; it does not
apply to the command above.

`deploy-wdjjj.yml` keeps two jobs. `verify` needs no credential and asserts the
live edge, so it cannot be made red by an expired token, and a red result there
means the edge is actually wrong. `deploy-with-token` is an emergency path that
runs only on an explicit `workflow_dispatch`, never on push.

The `verify` job checks the live edge; it does not gate the deploy. On a push it
races Workers Builds and may still observe the previous Worker. The steady state
is covered by the daily `Live Site Smoke`.

## Order of operations

The dashboard correction on its own still produces a failing build.
`infra/cloudflare/wrangler.toml` declares:

```toml
[secrets]
required = ["API_ORIGIN_HOST", "ORIGIN_ACCESS_CLIENT_ID", "ORIGIN_ACCESS_CLIENT_SECRET"]
```

Wrangler refuses the upload while any of the three is unset, so the secrets come
first and the dashboard fields second:

1. `cd infra/cloudflare && npx wrangler secret put API_ORIGIN_HOST`, value
   `origin.djjessejay.ch`. Never the apex or `www`;
   `ORIGIN-PROTECTION-DEPLOYMENT.md` rules both out. The value is stored as a
   secret rather than under `[vars]` on purpose: a deploy deletes every
   plain-text variable, which is how the previous value was erased to `""`.
2. `npx wrangler secret put ORIGIN_ACCESS_CLIENT_ID` and
   `npx wrangler secret put ORIGIN_ACCESS_CLIENT_SECRET`, both from
   Zero Trust > Access > Service Auth.
3. Set the three Workers Builds fields from the table above.
4. Push to `main`, or Retry under Workers & Pages > `wdjjj` > Deployments.
5. Verify the edge, see below.

Steps 1 and 2 need an authenticated Wrangler (`wrangler login`, or
`CLOUDFLARE_API_TOKEN` in the environment). `wrangler login --device` needs no
token and works from a phone; see "Deploy from a phone, without a token". They
cannot be performed from this repository, and a pull request cannot perform
them.

### Pre-flight without a credential

The deploy command is not what fails. From `infra/cloudflare`:

```bash
npx wrangler@4.160.1 deploy --dry-run
```

bundles the Worker and resolves every binding without touching the account:

```text
Total Upload: 18.08 KiB / gzip: 5.77 KiB
env.DB (event-datamining)                   D1 Database
env.API_SERVICE (djjj-origin-api)            Worker
env.CF_VERSION_METADATA                     Worker Version Metadata
env.ORIGIN_HOST ("marcelraschke.github.io")  Environment Variable
env.ORIGIN_PREFIX ("/djjessejay.ch")         Environment Variable
env.API_ORIGIN_SCHEME ("https")              Environment Variable
```

A failure here is a configuration defect in `wrangler.toml`. A success here
leaves only the dashboard fields and the three secrets as blockers.

### Post-deploy verification

`scripts/verify-live-edge.sh` is the single source of live assertions;
`deploy-wdjjj.yml` (job `verify`) and the daily `Live Site Smoke` both call it.
All six have to pass. On 2026-11-24 five did, and one did not:

```text
== WWW redirects to apex ==
www location: (keine) (erwartet https://djjessejay.ch/)
   -> FEHLGESCHLAGEN: WWW redirects to apex
```

That output was a real defect. It is fixed as of 2026-12-18; the cause was never
pinned down. Measured before the fix (active version
`62d80d07-b607-412d-8e5a-308ab3c0580c`, per
`release/V9_ACCEPTANCE_REVIEW_2026-12-03.md`):

- The plain `https://www.djjessejay.ch/` returned 200 with
  `cf-cache-status: HIT`. So did `/robots.txt`, `/sitemap.xml` and `/404.html`.
- The cache entry was shared with the apex, and the query string did not
  separate them. `https://djjessejay.ch/?probe=<n>` (MISS) followed by
  `https://www.djjessejay.ch/?probe=<n>` returned a 200 HIT. A `www` URL that
  nothing had cached yet returned the expected 301, because the Worker ran on a
  miss.

Two explanations fitted, and neither was confirmed:

1. That version had Workers Cache turned on (`cache.enabled`, stored per Worker
   version). That cache sits in front of the Worker, its key ignores the host,
   and zone Cache Rules do not affect it. `wrangler.toml` has no `[cache]`
   block.
2. That version was an older script whose cache lookup ran before its hostname
   check. This file gave that explanation on 2026-11-24.

The deploy replaced the version before either could be checked. If the
dashboard still lists it under the Worker's versions, its settings and code
decide between the two. Zone Cache Rules sit behind a Worker route and cannot
answer a request before the Worker runs.

Measured on 2026-12-18 after deploying `main` (`b0ccf8e`) as Worker version
`e896901a-5f36-4cf3-8aee-9af8b3df67b1`, uploaded 03:48 UTC. The next section
describes how:

- `https://www.djjessejay.ch/` and `https://www.djjessejay.ch/?probe=<n>` return
  301 with `location` on the apex, query string kept.
- The apex returns 200, and `/__wdjjj/health` reports the new version.
- `scripts/verify-live-edge.sh` passes all six assertions, and `Live Site Smoke`
  dispatched on `main` (run 50220706044) succeeded.

`x-proxy-cache: MISS` is still on live responses, on HITs as well, and the
deployed code does not set it. The script the API returned after the deploy has
no occurrence of it, and neither has `wdjjj.js` on `main`. It is added outside
the Worker code, most likely by a zone-level response-header rule. That was not
checked in the dashboard. It is a fixed label, not evidence that a cache layer
of the Worker ran.

On 2026-12-18 `/api/*` was not healthy. It answered 530 with Cloudflare Tunnel
error 1033 for `origin.djjessejay.ch`. That suggested the Worker's service token
now passed Access, and that no `cloudflared` connector was attached to the
tunnel (step 5 of `ORIGIN-PROTECTION-DEPLOYMENT.md`). Before the deploy the same
request got a 403 from Access. `Live Site Smoke` does not see this: its API
assertion only checks that `DELETE /api/health` is refused with 405, which the
Worker does before it contacts the origin. That still holds, so a later outage
of the origin would not turn the smoke test red either.

Measured on 2026-12-20 after deploying `main` (`12b8bc8`, with #328) as Worker
version `9837462c-e722-4947-8528-977b13bca582`, uploaded 07:19 UTC:

- `/__wdjjj/health` reports the new version, and `modified_on` of `wdjjj` in the
  account equals the upload time.
- `access-control-allow-origin` was present on `/`, `/datenschutz.html`,
  `/impressum.html`, `/booking.html`, `/sitemap.xml` and `/artist-profile.json`
  before the deploy. It is absent on all six afterwards.
- The CSP reads `img-src 'self' data: blob:` and `media-src 'self' blob:`. Both
  had carried `https:`.
- `/hero-test.html` returns 404.
- `scripts/verify-live-edge.sh` passes all six assertions.
- `/api/health` still answers 530, so the tunnel still has no connector.

Measured on 2026-12-22 at 16:52 and 16:53 UTC, with Worker version
`d326ad9e-5821-45c2-9969-bb30fd83cefd` live:

- `https://djjessejay.ch/api/health` answers 200 with the backend's health JSON
  (`status`, `timestamp`, `uptime`, `aiEnabled`, `jjAi`; the shape comes from
  `server.js`, not from the Worker). Both probes agree. The 530 of 2026-12-20 is
  gone, so the tunnel has a connector now, attached after that measurement. That
  is inferred from the response. It was not checked on the origin host, and the
  connector's start time is not known.
- `scripts/verify-live-edge.sh` passes all six assertions.
- `access-control-allow-origin` is still absent on `/`, and the CSP still reads
  `img-src 'self' data: blob:` and `media-src 'self' blob:`.
- A `secret-management` run on `main` (51115457187) skipped the remote audit
  again, because `SECRETS_AUDIT_TOKEN` is not visible to the workflow. So the
  deletion of `GCP_SA_KEY` and `GCP_cy8er` from the repository secrets is the
  owner's report and is not confirmed by the audit.

## Deploy from a phone, without a token

Wrangler does not start on Termux itself. It loads `workerd` at startup, for
every command including `login`, and `workerd` rejects Android:

```text
Error: Unsupported platform: android arm64 LE
```

Inside a Debian guest of `proot-distro` Node reports `linux`, and the deploy
works. It ran this way on 2026-12-18 and on 2026-12-20 (arm64 phone, Termux,
`proot-distro` Debian, 13 "trixie" the second time) and replaced the active
version with `main` each time. No API token is involved.
`wrangler login --device` uses OAuth device authorization (Wrangler 4.119.0 or
later), prints a URL and a code to approve in the phone's browser, and needs no
localhost callback.

Pitfalls met on the way:

- **Node.** Wrangler 4.160.1 needs Node 22.12 or later, and Debian's packages are
  older. Install the `linux-arm64` tarball from nodejs.org and check it against
  `SHASUMS256.txt`.
- **PATH.** The Termux `node` (platform `android`) can be on the guest's PATH. Set
  `PATH=/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin` and check that
  `command -v node` prints `/usr/local/bin/node`. Otherwise the error above
  appears even inside proot.
- **`workerd` package.** In an `npx` run npm did not install the optional
  `@cloudflare/workerd-linux-arm64`, and Wrangler stopped with `The package
  "@cloudflare/workerd-linux-arm64" could not be found`. Why was not diagnosed.
  Installing it explicitly next to Wrangler worked. Its version has to equal the
  `workerd` that Wrangler depends on (`npm view wrangler@<version>
  dependencies.workerd`; 1.20261110.1 for 4.160.1). The package is 162 MB
  unpacked, so check the free space.
- **Secrets.** `[secrets] required` makes the upload fail while any of the three
  is missing. Set only the missing ones, before `deploy`; `secret list` prints
  names, not values.
- **DNS in the guest.** On 2026-12-20 the first run stopped at the first network
  call with `curl: (28) Resolving timed out after 20000 milliseconds`, although
  the guest started and `df` and the local tools worked. `proot-distro` writes
  `/etc/resolv.conf` at every login, and the name server it chose did not answer
  on that network. Which server was listed, and whether Termux itself resolved,
  was not recorded. Replacing the entries with public resolvers let the run
  through. The step tried `1.1.1.1 9.9.9.9`, `8.8.8.8 8.8.4.4`,
  `9.9.9.9 149.112.112.112` and `94.140.14.14 1.0.0.1` in turn, and which one
  answered was not recorded either. Test with `getent hosts registry.npmjs.org`,
  and write the file from the script that runs the deploy, because the next
  login rewrites it:

  ```bash
  printf 'nameserver 1.1.1.1\nnameserver 9.9.9.9\noptions timeout:3 attempts:1\n' > /etc/resolv.conf
  ```
- **Account.** `wrangler whoami` lists the accounts of the login. Check that
  `CLOUDFLARE_ACCOUNT_ID` is among them before `deploy`, so a login made in the
  wrong browser account fails early. The output also contains an email address,
  so test it with `grep` and keep it out of logs.
- **Prompts.** `login --device` and `secret put` prompt on the terminal. The
  2026-12-20 run kept them off `tee`; whether Wrangler would have failed with
  piped output was not tried.

Inside the guest:

```bash
export PATH=/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin
mkdir -p ~/wr && cd ~/wr && npm init -y
npm install wrangler@4.160.1 @cloudflare/workerd-linux-arm64@1.20261110.1
git clone --depth 1 https://github.com/MarcelRaschke/djjessejay.ch
cd djjessejay.ch/infra/cloudflare
export CLOUDFLARE_ACCOUNT_ID=<account id>   # public fallback in deploy-wdjjj.yml
W=~/wr/node_modules/.bin/wrangler
$W login --device --browser=false           # approve the printed code on the phone
$W secret list
printf '%s' origin.djjessejay.ch | $W secret put API_ORIGIN_HOST   # only if missing
$W secret put ORIGIN_ACCESS_CLIENT_ID       # only if missing, prompts for the value
$W secret put ORIGIN_ACCESS_CLIENT_SECRET   # only if missing, prompts for the value
$W deploy
(cd ../.. && bash scripts/verify-live-edge.sh)
$W logout
```

The 2026-12-20 run wrapped these commands in a script that checked, in order:
free space (at least 700 MB), `curl`, `git` and `xz`, Node 22.12 or later with
platform `linux` at `/usr/local/bin/node`, that Wrangler starts, that the clone
of `main` holds the change it was meant to deploy, the login and account, the
three secret names, a `deploy --dry-run`, and then `deploy`. Afterwards it read
the version from `/__wdjjj/health` before and after, checked the headers and ran
`scripts/verify-live-edge.sh`. The script is not kept in the repository.

Afterwards remove `~/wr` (about 200 MB) once the deploy has succeeded; after a
failed run it saves downloading the 162 MB `workerd` package again. The OAuth
login covers Wrangler's default scopes for the whole account, so log out when
done, and also when the run stops early.

Done: `~/wr` of the 2026-12-18 and 2026-12-20 runs has been removed on the
phone. That is the owner's report on 2026-12-22 and cannot be checked from
outside the phone.

## Problem and behavior

Run [39072704053](https://github.com/MarcelRaschke/djjessejay.ch/actions/runs/39072704053)
passed its nonempty-secret check, then failed with authentication error 10000 at
the `wdjjj` Worker-service API lookup. Presence of a token value did not establish
validity or access to the configured account. A separately added
`setup-recovery.sh` does not run in the active deployment workflow and is not a
credential repair.

The existing `deploy-wdjjj.yml` now verifies token status and read access to the
actual `wdjjj` service before invoking Wrangler. It supports user-owned and
account-owned token verification; auto mode tries user verification first and
account verification only if needed. It does not list all accounts or require
account-list permissions just for diagnostics. A failed preflight prevents upload.

The check deliberately does not claim that successful reads establish Worker
edit or zone-route write permissions. A deployment can still fail at a later
authorization stage. First-time Worker creation requires a separate reviewed
bootstrap; a 403/404 read response is not permission to create a replacement.

## Read-only diagnostic run

Use the existing workflow on the reviewed branch, explicitly selecting diagnostic
mode. This uses repository secrets without fetching or printing their values:

```bash
gh workflow run deploy-wdjjj.yml --ref <reviewed-branch> \
  -f diagnose_only=true -f token_kind=auto
```

The run performs local preflight tests, Worker syntax validation and GET requests
to Cloudflare's token verification and the configured Worker service. It skips
Wrangler upload, route changes and subsequent live request assertions. Results
appear as sanitized JSON and in the job summary. A failed diagnostic run is an
observed authentication/access failure, not a successful deployment.

For the emergency path, dispatch with `deploy_with_token=true` and
`diagnose_only=false`. Push-triggered runs no longer deploy at all: since
2026-11-05 a push runs the credential-free `verify` job only, and the deploy
comes from Workers Builds. Changes to the preflight script and tests remain in
the workflow's path filters.

## Configuration

- `CLOUDFLARE_API_TOKEN`: existing GitHub Actions secret; value never stored in Git.
- `CLOUDFLARE_ACCOUNT_ID`: existing secret, otherwise the existing public fallback.
- `CLOUDFLARE_TOKEN_KIND`: optional repository variable, `auto`, `user` or `account`.
  A manual run's input takes precedence.
- Worker target remains `wdjjj`, with `infra/cloudflare/wrangler.toml` unchanged.

If verification fails, check token ownership/type, validity, resource/account
scope, member permissions and source-IP restrictions in the authorized Cloudflare
account. Do not substitute a GitHub token for a Cloudflare token. The existing
Worker needs edit access; changes to routes require the relevant zone's Workers
Routes Write permission. Confirm current permissions in Cloudflare before
changing them; do not grant broad Admin or use a Global API Key as a shortcut.

## Security and provenance

Only fixed HTTPS Cloudflare API endpoints receive the token. Requests use GET,
refuse redirects and have a 15-second timeout. No API messages, raw response
bodies, exception messages or token values are logged. Failed configuration
checks make no network calls. Secrets are not passed to the local unit tests.

This change does not alter the Worker, origin protection, DNS, website content,
archive metadata or provenance claims. HTTP 520 remains a separate live incident
until the actual route/origin configuration is verified. A missing Worker header
alone does not prove a missing route.

## Validation

`npm run test:cloudflare-preflight` covers rejected/expired tokens, both token
kinds, denied Worker access, redirects, malformed replies, credential redaction
and target consistency. The test also runs before the workflow receives the
credential for preflight. The standard Node test and lint commands include it.

## Rollback and residual risk

Revert the preflight change through the normal reviewed pull-request process.
No production configuration or token rollback is required by this source change.
Reverting restores the earlier presence-only check; it cannot repair a rejected
token. A successful preflight is not a deployment, route-state verification or
API-health acceptance. Network failures stop the preflight conservatively.

References:
[token verification](https://developers.cloudflare.com/api/resources/user/subresources/tokens/methods/verify/),
[account token verification](https://developers.cloudflare.com/api/resources/accounts/subresources/tokens/methods/verify/),
[Workers authorization](https://developers.cloudflare.com/workers/authorization/workers/).
