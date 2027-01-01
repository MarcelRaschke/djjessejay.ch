# v9 Public Provenance — preparation scope

Target tag: `v9public-provenance-rc` (exact spelling). Baseline: `420614ddd6b79896a35196026f96620b1c906caa`.

Status: NOT READY. This change prepares reviewable artifacts; it does not certify public deployment, independent archival capture, or a release.

## Included

- 14 current ledger claims and a source registry preserving historical observations and original reference IDs.
- New source-linked archive status; canonical Markdown appendix and a static HTML counterpart.
- Deterministic assertion graph (14 claims, 22 sources, 40 CITES edges), JSON plus standalone Cypher. The graph does not promote assertions to facts. The CI roundtrip imports this logical snapshot twice into an empty isolated Neo4j 2026.10.1 Community container and compares every node property and edge. The job records the actual image digest and snapshot hashes. This is not a binary database backup; successful execution must be evidenced by the PR checks.
- Draft ZIP packager with per-file UTF-8 byte sizes and SHA-256, ZIP readback validation, and an explicit RC hold.

## Evidence review

Ten current claims have artist confirmations dated 2026-12-18. On 2026-12-30
the artist confirmed the three December programme listings and the publication
metadata of the 2025 playlist, the Club-Schlaflos set and the 2026 Space Night
set. All 14 confirmations are first-party statements. Independent human review
is pending for all 14 claims. Source observation dates and historical
assessments are preserved. The 2026-12-18 assessment reported four raw LoRa
Wayback captures matching the CDX SHA-1 digests; SHA-256 values cover the raw
id_ responses. Recheck by hashing each captureUrl and comparing both digests
(SHA-1 in base32, SHA-256 in hex). The offline package check pins the receipt
inventory; it cannot assert continued availability. Captures document historical
listings only. Four claims retain partial source resolution.

The three December programme entries do not establish a perpetual schedule.
SoundCloud page and oEmbed metadata support publication, not performance or
airplay. created_at is distinct from the title date and release_date. Confidence
0.90 denotes direct station listings; 0.75 denotes first-party metadata only.
Earlier candidate assessments are retained in assessmentHistory.

## Recording a completed claim review

The offline checks in `scripts/v9_reviews.py` compare reviewed records with
independently inspected receipts. The initial pin registry is empty.

1. An independent human inspects the exact claim, its assessment and all
   cited source records at a specified commit. The GitHub PR review must name
   the claim IDs, the commit and the decision for each claim. A generic code
   approval, a self-report or a historical review cannot stand in for this.
2. A maintainer checks the actual review, reviewer independence, scope, date
   and commit against the source records. Keep disputed or incomplete claims
   on hold. For an accepted assessment set `review_state` to `reviewed` and
   add `humanReview` with the GitHub login in `reviewer`, `reviewedAt`
   (YYYY-MM-DD), `independent` (true), `decision` (`accepted_as_assessed`),
   the full reviewed `commit` and the specific GitHub PR review permalink in
   `url`. Keep status, confidence, sources and artist confirmation unchanged.
3. After checking the receipt, pin the resulting `review_digest(claim, sources)`
   under that claim ID in `REVIEW_PINS` through a separately reviewed change.
   Here `sources` maps source IDs to the complete source records. The digest
   binds the receipt, claim and ordered source records. A changed record needs
   fresh review. Never populate pins from untrusted data during validation.
4. Update ledger generation date, archive summary and rows, both graph exports
   and the review column in both appendices. Keep `NOT_READY` and the RC hold.
   The package check cannot authenticate a human, establish independence,
   inspect remote review state or authorize publication.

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
