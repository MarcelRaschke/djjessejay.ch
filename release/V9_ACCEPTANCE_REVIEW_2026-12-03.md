# v9 acceptance review — 2026-12-03 (Europe/Zurich)

Status: **NOT_READY**. Technical review by an agent, not human approval or independent evidence.
Baseline main: `85c2cdcdc6556fa4075f218704f229d1ff3669d2`.

## Delivery observations

[Build & Deploy attempt 2](https://github.com/MarcelRaschke/djjessejay.ch/actions/runs/45837731351/attempts/2) uploaded [artifact 15666877170](https://github.com/MarcelRaschke/djjessejay.ch/actions/runs/45837731351/artifacts/15666877170) successfully, then failed when deploy-pages found zero artifacts. The artifact was subsequently returned by the GitHub REST API and independently downloaded in this review. Its 723052 bytes hash to `87b271f9bd511b21ca4c365d132f3f65cf771c7993de69cbd6644e21cf3d43c0`, matching the API digest. The ZIP contains artifact.tar with 68 regular files. The JSON status, ledger, schema and public HTML appendix match the baseline commit byte for byte. This proves upload contents, not successful deployment. The previous archive was subject to one-day retention.

The candidate restores the prior pinned upload-pages-artifact v4.0.0 / upload-artifact v4.6.2 pair after repeated discovery failures with v5.0.0 / v7.0.0. This is a recovery candidate, not a proven root cause. CI now reads back the complete uploaded artifact and checks every file; the deployed candidate still needs a successful Pages deployment after review. Seven-day retention supports inspection.

Cloudflare's API returned a proxied www CNAME to djjessejay.ch, both apex and www routes bound to wdjjj, and active version `62d80d07-b607-412d-8e5a-308ab3c0580c` (deployment `cdd89add-b099-4fb6-8255-e41b81e2326e`, 2026-11-12T19:45:27Z). The downloaded live script contains the canonical 301 redirect preserving pathname and query. No DNS or routing mutation was justified by those observations. Direct public probes from this environment returned HTTP 403; public end-to-end delivery and WWW acceptance remain UNKNOWN here. Neither route configuration nor script inspection replaces a live redirect test.

## Four historical reference gaps

| Reference | Finding | Status / required evidence |
| --- | --- | --- |
| soundcloud:blue-dimension-2026 | Registry retains no exact original URL. SoundCloud retrieval remains restricted. | UNRESOLVED: recover original permalink and inspect dated content. |
| soundcloud:galaxy-space-night | Registry retains no exact original URL. Similar named sets do not identify that historical observation. | UNRESOLVED: original permalink and matching capture. |
| repo:historical-biography | Versioned canonical profile preserves the claim; original biography capture is unidentified. | PARTIAL: identify original document, revision/date and provenance. |
| radio-lora:blue-dimension-url-404-2026-08-09 | Registry retains a historical 404 report without the exact URL. | UNRESOLVED: recover exact address and a real institutional/archived record. |

Discovery candidates, not replacements for the missing sources: [Blue Dimension team page](https://www.bluedimension.ch/home-1), [Schlaflos event](https://www.schlaflos-club.ch/events/schlaflos-live-w-einfach-techno), [DJStrich profile](https://djstrich.de/dj/jesse-jay). Attribution and dated claim coverage need review before adding them to the canonical registry. Repetition of artist biography does not establish independence.

Wayback CDX retrieval returned HTTP 503 in this environment. No capture URL, timestamp, receipt or independently archived P0 evidence was obtained. This is an access limitation, not proof that no captures exist. Verified receipt count stays **0**. Historical source assessments and confidence values are preserved.

## Claim checks

For every claim below, schema, source-ID resolution, appendix status/class/source parity and derived graph mapping are checked mechanically. `resolved` means an address is mapped, not that content or truth was verified. All entries still require human evidence review; none is promoted by this report.

| Claim | Ledger status | Source resolution | Required review |
| --- | --- | --- | --- |
| claim:artist-name | supported | resolved | human_review_required |
| claim:civil-name | supported | resolved | human_review_required |
| claim:location | supported | resolved | human_review_required |
| claim:active-since | supported | resolved | human_review_required |
| claim:radio-association | supported | partial | human_review_required |
| claim:galaxy-space-night | supported | partial | human_review_required |
| claim:blue-dimension | supported | partial | human_review_required |
| claim:radio-since-2001 | probable | partial | human_review_required |
| claim:current-radio-schedule | unreviewed | partial | human_review_required |
| claim:identity-positioning | supported | resolved | human_review_required |
| claim:identity-line | supported | resolved | human_review_required |
| claim:extended-identity-line | supported | resolved | human_review_required |
| claim:blue-dimension-playlist-2025 | unreviewed | resolved | human_review_required |
| claim:schlaflos-live-recording-2018 | unreviewed | resolved | human_review_required |
| claim:blue-dimension-space-night-2026 | unreviewed | resolved | human_review_required |

## Acceptance gates and rollback

1. Merge only after passing checks and human CODEOWNERS review. Restore delivery with an actual successful Pages deployment, matching public deployment manifest/file hashes and passing canonical-host checks.
2. Resolve the four references; inspect and record factual support, observation/capture dates and independent archive receipts. Update ledger, status, both appendix formats and derived graph together in a reviewed change.
3. Run Neo4j roundtrip and complete clean-commit ZIP/manifest verification on the final release commit. Independently re-download/hash published assets; only then accept the exact `v9public-provenance-rc` tag and linked prerelease. The draft packager's RC hold remains enforced.

Security: public allowlist and all existing security/provenance gates remain active. The artifact readback adds only actions:read permission. Public commit/hash metadata contains no secrets. Rollback: revert this change through a reviewed PR; do not retag or overwrite historical artifacts. Residual risk: the upload pin is unproven until CI/deployment runs, public access is not accepted, and evidence review remains incomplete.
