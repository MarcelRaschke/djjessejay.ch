# v9 Release-Policy Gates

`policy/release-policy.v9.0.1.yaml` declares nine required gates and the mode
`fail-closed`. `scripts/collect-v9-release-evidence.py` produces the evidence
for each gate, and `scripts/v9_evidence.py` holds the producers that measure a
live property.

This document records **where each gate's evidence comes from and what `PASS`
actually proves**, so that no gate can be satisfied by a claim that was never
measured.

## Result values

| Value | Meaning |
| --- | --- |
| `PASS` | The measurement ran and positively demonstrated the property. |
| `BLOCKED` | The measurement ran to completion and contradicts the property. |
| `UNVERIFIED` | The measurement could not be taken at all. |

`production_integrity` is `AUTHORIZED` only when every gate is `PASS`. A gate
that was never measured therefore blocks a release, exactly as
`missing_evidence: BLOCKED` requires.

## Enforcement scope

The hold is enforced on **every event except `pull_request`**. A pull request
reports the same evidence but exits 0, because a pull request cannot authorize
a release; the gate stops a release, not a merge. `workflow_dispatch` and any
other non-pull-request event exit 1 unless `production_integrity` is
`AUTHORIZED`.

## Gate evidence sources

### CI gates

`python_lint`, `python_tests`, `artifact_commit_binding` and
`dual_origin_regression` read the conclusions of the `CI` and `Dual-origin
regression` workflow runs for the same commit. `PASS` requires a single job
with the expected name, `completed` and `success`.

### `branch_protection`

Reads `GET /repos/{owner}/{repo}/branches/main/protection`, which requires
**admin**, a scope `GITHUB_TOKEN` can never hold. The workflow therefore passes
an optional secret:

```text
V9_ADMIN_TOKEN   # admin-scoped token with Administration: read
```

Without that secret the gate is `UNVERIFIED` and says so. With it, `PASS`
requires all of:

- `required_status_checks.strict` is enabled,
- `v9 Release Policy Gate` is one of the required contexts,
- `enforce_admins` is enabled,
- force pushes are disabled,
- branch deletions are disabled.

### `http_404_root_cause`

The recorded root cause is the Worker `ORIGIN_PREFIX` targeting
`/djjessejay/` instead of `/djjessejay.ch/`; see `docs/LIVE_SITE_REPAIR.md`.
`PASS` requires that class of 404 to be gone while unknown paths still fail
cleanly:

- `https://djjessejay.ch/` → `200`
- `https://djjessejay.ch/__wdjjj/health` → `200`
- `https://djjessejay.ch/ivdj-supreme.html` → `200` (a known public page)
- `https://djjessejay.ch/v9-evidence-missing-path` → `404`

### `http_503_root_cause`

The recorded cause of an AI-endpoint `503` is JJ-AI being switched off, which
`/api/health` reports as `jjAi` or `aiEnabled` false. `PASS` requires
`/api/health` and the apex to answer `200`, and requires that a `503` from
`/api/ai/generate` is accompanied by that documented state. A `503` while
health reports JJ-AI as on is `BLOCKED`, not a known cause.

### `authenticated_origin`

`origin.djjessejay.ch` is the tunnel hostname. Cloudflare Access answers it
with `403` and a `cf-access-domain` header, so enforcement is observable
**without any credential**. `PASS` requires the origin to deny an
unauthenticated client (`401`/`403`/`3xx` carrying an Access marker: a
`cf-access-domain` header, a `location` on `cloudflareaccess.com`, or a
`Cloudflare Access` body) while `https://djjessejay.ch/` answers `200`.

An origin answering `200` is `BLOCKED`: that is direct exposure. A denial
without any Access marker is `UNVERIFIED`, because some other layer refusing
the request does not prove that Access is enforcing it.

### `release_attestation`

Follows `docs/PROVENANCE-SIGSTORE.md`. GitHub serves the attestation for a tag
object at `GET /repos/{owner}/{repo}/attestations/sha1:<digest>`, where the
digest is `sha1("tag <length>\0" + body)` of the tag object for the release
declared in the policy file (`v9.0.1`).

`PASS` requires at least one attestation for that tag object. Because `v9.0.1`
is not tagged yet, the gate reports `UNVERIFIED` with the missing tag named.
It turns `PASS` only once the release is actually cut and attested — a v9
release cannot be authorized by the attestation of an earlier release, so
`v7.0.0` is deliberately not reused here.

## Verifying locally

```bash
GITHUB_REPOSITORY=MarcelRaschke/djjessejay.ch \
GITHUB_EVENT_PATH=/path/to/event.json \
GITHUB_EVENT_NAME=pull_request \
GH_TOKEN="$(gh auth token)" \
  python3 scripts/collect-v9-release-evidence.py
```

The unit tests inject a fetcher and reach no network:

```bash
python3 -m pytest tests/test_v9_release_evidence.py -q
```
