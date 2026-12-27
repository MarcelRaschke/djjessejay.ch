# Public Edge integrity acceptance

The Pages build, uploaded archive, origin, and visitor HTTP responses are
separate evidence. The existing staged/source and ZIP inventory checks remain
required. Raw public files must match exactly, except the three HTML paths
(including iVDJ Supreme) in an explicitly authorized, detached policy. The root URL is checked separately
from /index.html, and all three HTML files also receive cache-busting probes.

The gate recognizes the exact Search-for-Agents metadata and Cloudflare JSD
template established in the local signed evidence. Unknown bytes, moved or
duplicated fragments, an incorrect Ray or timestamp, wrong commit, invalid
signature, changed ZIP, and origin/manifest drift are rejected. Apex/WWW, TLS,
and the signed content check are independent of v9 claim readiness or Sigstore
release attestation. Bot protection and Cloudflare settings are not changed.

The JSD timestamp must equal the HTTP `Date` header or be exactly one second
older. In 300 live responses on 2026-12-22, 13 were one second older and none
was newer. Any other offset is rejected, and the Ray ID must still match
exactly.

The iVDJ Supreme scope adds only the exact favicon-link anchor in
`ivdj-supreme.html` and the unique closing body tag. It requires a new
manifest, signed policy and artifact-bound run; an earlier signature with two
HTML rules cannot authorize the expanded scope. The release attestation and
physical audio/device acceptance remain separate. BDSN is outside this change.

## Acceptance

1. Build & Deploy still verifies the _site contents and the downloaded ZIP.
   It prepares a canonical policy for the exact run, artifact ID, ZIP digest,
   manifest and all three original HTML hashes/offsets, and it signs the exact
   `policy.json` bytes in-run with the established Ed25519 key
   (`EDGE_POLICY_SIGNING_KEY`, step `Sign Edge policy candidate (detached)`).
   Signature and policy are retained as `edge-provenance-evidence`. The
   workflow refuses to sign unless the derived public key equals the pinned
   verifier key, so a wrong or replaced key fails closed instead of producing a
   signature the verifier would reject later. Raw identical bytes pass without
   an exception; allowlisted transforms pass with a valid signature; a
   reconstructed candidate without authorization exits 3, unknown byte
   differences exit 1, and transport or unpropagated manifest exits 75. The
   propagation window remains bounded.
2. Without the secret the step `Require Edge policy signing key` fails with an
   explicit message. Cloudflare transforms all three HTML paths (SFA metadata, JSD
   template), so no HTML byte check can pass unsigned — that is a property of
   the deployment target, not a transient failure.
3. **Edge Provenance Acceptance** remains the independent path: run it on main
   with the existing Build & Deploy run ID, artifact ID, source commit, and
   Base64 policy+signature. It downloads the exact existing artifact, validates
   the signature and live responses, and verifies the WWW redirect. Only
   contents/actions read permissions are required; it performs no deployment,
   purge, or restart. Use it when the signature must be shown to come from
   outside the deploying run.

## What the in-run signature proves — and what it does not

Proven (all observable in the run's artifacts and log):

- The public bytes served from `djjessejay.ch` match the artifact of this run
  after removing exactly the two allowlisted Cloudflare transforms, with Ray ID
  and timestamp bound to the live response.
- The policy was signed by the holder of the key whose DER SHA-256 is pinned in
  `scripts/edge_provenance.py`, over the exact artifact ID and digest.

Not proven, and must not be claimed:

- That a human reviewed the deployment. The same job produces the bytes and the
  signature, so the signature is an integrity receipt, not an independent
  attestation. `docs/GOVERNANCE.md` and `AGENTS.md` require that distinction to
  stay visible wherever this evidence is cited.
- That the key was not misused. Custody moved from an offline key to a
  repository secret on 2026-12-25 (owner decision, documented here). Any actor
  able to run this workflow can obtain a valid signature for its own run.

## Key custody and rotation

- Secret: `EDGE_POLICY_SIGNING_KEY`, repository scope, declared in
  `.github/secrets-inventory.json` with `static.yml` as the only consumer.
- Format: PEM of the Ed25519 private key, stored Base64-encoded. Raw PEM also
  works; the step detects `BEGIN`.
- The key must be the counterpart of `provenance/edge/trusted-signer.pem`.
  Replacement requires a new pin: update `TRUSTED_KEY` / `TRUSTED_FINGERPRINT`
  in `scripts/edge_provenance.py` **in the same change** as the secret, then
  rotate the secret afterwards — never generate a key just to make a run pass.

For this PR, before merging, repeat the same check locally against the
currently deployed artifact. It is not necessary to deploy the PR to test it.

## Historical local commands (already deployed run 50264225892)

The following example predates the expanded iVDJ scope. Use the verifier from
the historical source commit for historical evidence only; the current gate
requires the new manifest and rejects that old artifact for current acceptance.

Use the original `github-pages` ZIP downloaded from the run. The digest below
was published by GitHub for artifact 17211359657 and independently recalculated.

```bash
python3 scripts/edge_provenance.py \
  --zip github-pages.zip \
  --digest 1a2055288bf8688079a09cd48f3d17b1ea9d95178dd336296cabf4caeacd0812 \
  --commit 0cf9748600d0ae56367acfbd18dd9ccaf3230b4a \
  --run-id 50264225892 --artifact-id 17211359657 \
  --candidate policy.json --report candidate-report.json
```

Exit 3 with `CANDIDATE_VALIDATED_NOT_AUTHORIZED` is expected if Cloudflare adds
only the known fragments. The previously signed policy/registry applies to
its own historical artifact and cannot replace this new candidate.

After reviewing the policy and candidate evidence, use the existing local key:

```bash
openssl pkeyutl -sign -rawin -inkey "$TRUSTED_ED25519_KEY" \
  -in policy.json -out policy.sig
openssl pkeyutl -verify -rawin -pubin \
  -inkey provenance/edge/trusted-signer.pem -in policy.json -sigfile policy.sig
```

Repeat the local verifier with the same arguments and a different candidate
output filename (e.g. `--candidate regenerated-policy.json`), adding
`--policy policy.json --signature policy.sig`. For the read-only Actions
workflow, encode the public policy and signature separately using
`base64 < policy.json | tr -d '\n'` and
`base64 < policy.sig | tr -d '\n'`. Supply them as the two workflow inputs.

The in-run signature closes the gate for the deployed artifact of that run; it
never covers a later run, so every deployment gets its own policy and its own
signature. Reusing a signature across runs is rejected by `authorize()`, which
compares the signed policy against the current artifact and commit.

## Tests and rollback

Run `python3 -m unittest discover -s test -p 'test_*provenance.py'`. The
regressions use synthetic disposable Ed25519 keys only in test temporary
directories and cover the signature, trust anchor and scope; ZIP digest and
membership; all three HTML paths; root and cache-busting routes; exact non-HTML
bytes; and unapproved transformations.

Reverting the in-run signing change (steps `Require Edge policy signing key` and
`Sign Edge policy candidate (detached)`, plus the `--policy/--signature`
arguments) restores the unsigned post-deploy check. That does not relax
validation, but it makes the gate red for every HTML deploy again, because
Cloudflare always transforms those bytes.
Unknown Cloudflare template changes or HTML anchor changes require a new
reviewed policy and code change; expired artifact downloads require retained
original evidence (do not fabricate a replacement).

### Blue Dimension /BDSN/ scope

For production builds the `bdsn-live` release must resolve to a complete
commit (or the explicitly queued release SHA). The staging check verifies
the actual Blue-Dimension- checkout HEAD, compares the committed blob and
working tree `public/index.html` byte-for-byte with the staged `BDSN/index.html`, and requires the exact
`<release SHA>\n` version marker. The manifest includes both BDSN files
and a separate `bdsnRelease` field. The artifact readback and signed
policy bind the release, marker SHA-256, HTML digest and permitted insertion
offsets to the hosting repo commit and uploaded Pages ZIP.

The live check verifies the version marker at **both** GitHub Pages and the
public edge, the origin directory and explicit HTML bytes, and the public
cached directory, explicit HTML and cache-busted HTML URLs. Only the pinned
SFA/JSD templates at the unique stylesheet-link and closing-body anchors
may be reconstructed; Ray, HTTP Date, signature and exact-byte checks
remain mandatory. A stale version marker is eligible for propagation
retry; an altered HTML body, a missing member or a stale upstream response
cannot pass. The former raw HTML check is replaced by this stronger,
signed check rather than bypassed.

Historical artifacts containing BDSN without the release-bound manifest
are not sufficient for this scope. A fresh signed artifact and live run
are needed; local regression tests and a reconstructed diagnostic alone
do not constitute production acceptance. Rollback is a reviewed revert,
with the previous release state and acceptance evidence retained.
