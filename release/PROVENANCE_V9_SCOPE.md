# v9 Public Provenance — preparation scope

Target tag: `v9public-provenance-rc` (exact spelling). Baseline: `420614ddd6b79896a35196026f96620b1c906caa`.

Status: NOT READY. This change prepares reviewable artifacts; it does not certify public deployment, independent archival capture, or a release.

## Included

- 15 ledger claims and a source registry preserving historical observations and original reference IDs.
- New source-linked archive status; canonical Markdown appendix and a static HTML counterpart.
- Deterministic assertion graph (15 claims, 21 sources, 42 CITES edges), JSON plus standalone Cypher. The graph does not promote assertions to facts. The CI roundtrip imports this logical snapshot twice into an empty isolated Neo4j 2026.10.1 Community container and compares every node property and edge. The job records the actual image digest and snapshot hashes. This is not a binary database backup; successful execution must be evidenced by the PR checks.
- Draft ZIP packager with per-file UTF-8 byte sizes and SHA-256, ZIP readback validation, and an explicit RC hold.

## Evidence review

2026-12-18: Eleven artist confirmations are first-party statements only.
Independent human review is still required for all 15 claims. Four raw LoRa
Wayback captures match the CDX SHA-1 digests; SHA-256 values cover the raw
id_ responses. Recheck by hashing each captureUrl and comparing both digests
(SHA-1 in base32, SHA-256 in hex). The offline package check pins the receipt
inventory; it cannot assert continued availability. Captures document historical
listings only. Four historical references remain unresolved or partial.

The two December programme entries do not establish a perpetual schedule.
SoundCloud page and oEmbed metadata support publication, not performance or
airplay. created_at is distinct from the title date and release_date. Confidence
0.90 denotes direct station listings; 0.75 denotes first-party metadata only.
Earlier candidate assessments are retained in assessmentHistory.

## Deployment

CI, the Pages workflow and `npm run build:pages` use `scripts/stage-pages-site.mjs` and the `lib/public-site.js` allowlist. The public representation is `presskit/ARCHIVE_CITATION_APPENDIX.html`; Markdown stays in the repository/release ZIP. The final staged bundle is checked before upload. CI and deployment download the uploaded Pages ZIP, compare its digest/size and read back every tar member against the staged tree.

`assets/provenance-status.svg` is the canonical badge. The index links it to the public HTML appendix and displays NOT_READY. It describes the evidence hold, not successful archival certification. The schema JSON must match an actual inline JSON-LD block in index.html.

`website/deploy-provenance.json` is generated into the staged bundle (not committed or included in the draft release ZIP). It records the checked-out source commit plus size/SHA-256 of index.html, the three v9 JSON files, public appendix and badge. The index may contain the configured build-time public site key. The live checker requires exact Pages origin bytes and verifies the edge against that manifest, allowing only the pinned search metadata and challenge template at known HTML positions. Template drift fails closed. The workflow then checks the host and runs the existing live-edge assertions, including WWW. Passing local checks does not establish publication.

The draft ZIP scope is explicit in `scripts/package-provenance-v9.py::PAYLOAD`. `archive/MANIFEST.json` inventories repository scope; the generated root `MANIFEST.json` inventories actual release payload bytes. The Pages artifact, generated deployment marker, dependency trees, CI logs and runtime secrets are not release payload. Review record: [2026-12-03](V9_ACCEPTANCE_REVIEW_2026-12-03.md).

PR #213 remains closed at maintainer request; its three imports now have a metadata review only. No RC publication is implied by this preparation.

## Commands

`python3 scripts/package-provenance-v9.py --check` validates references, statuses, graph parity, appendix coverage, and draft ZIP hash/size roundtrip in a temporary directory.

`python3 scripts/package-provenance-v9.py --output /tmp/djjj-v9-draft` writes a **draft** MANIFEST.json and ZIP. The manifest inventories payload files, not itself. The ZIP SHA-256 is written separately to SHA256SUMS. Source commit and clean working tree are required for an auditable package. An untracked file at an allowlisted path must not enter the package.

`--rc` fails closed until a separately reviewed release-gate implementation exists. Do not publish a draft ZIP under the RC tag.

## Remaining acceptance gates

1. Resolve historical references, verify candidate source contents, and obtain human evidence review.
2. Retrieve real independent archive captures with original URL, capture URL/time and integrity evidence. Define required capture coverage explicitly; no invented 6/6 target.
3. Require a successful Neo4j roundtrip for the release commit: node/edge counts, all assertion metadata and repeat-import idempotence.
4. Passing CI, human CODEOWNERS review, resolved conversations, and authorized merge.
5. Verify candidate files in the deployed bundle and public endpoints; record actual deployed commit.
6. Build clean committed payload, independently verify ZIP manifest and checksum, review release readiness, then create the exact tag and attach assets.

Rollback: revert this PR. Deployment checks are added; routing, credentials and existing policy gates are unchanged. No live deployment is performed by this PR.
