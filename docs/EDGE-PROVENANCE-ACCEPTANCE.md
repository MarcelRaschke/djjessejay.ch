# Public Edge integrity acceptance

The Pages build, uploaded archive, origin, and visitor HTTP responses are
separate evidence. The existing staged/source and ZIP inventory checks remain
required. Raw public files must match exactly, except the two HTML paths in
an explicitly authorized, detached policy. The root URL is checked separately
from /index.html, and both HTML files also receive cache-busting probes.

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

## Two-phase acceptance

1. Build & Deploy still verifies the _site contents and the downloaded ZIP.
   It prepares a canonical policy for the exact run, artifact ID, ZIP digest,
   manifest and both original HTML hashes/offsets. It retains the unsigned
   policy and verification report as `edge-provenance-evidence` even if the
   public check fails. A candidate is never sufficient to authorize changed
   HTML. Raw identical bytes pass without an exception; a reconstructed
   candidate exits 3, unknown byte differences exit 1, and transport or
   unpropagated manifest exits 75. The propagation window remains bounded.
2. Review the candidate and the original ZIP, then sign the exact policy.json
   bytes outside GitHub Actions with the established Ed25519 key. Use the
   existing trusted private key; never upload it or generate a replacement
   key to make this gate pass. The public key and its DER SHA-256 fingerprint
   are pinned in the verifier. The signed policy authorizes only public Edge
   byte integrity for that exact artifact, not a release or deployment.
3. Run **Edge Provenance Acceptance** on main with the existing Build & Deploy
   run ID, artifact ID, source commit, and Base64 policy+signature. It downloads
   the exact existing artifact, validates the signature and live responses,
   and verifies the WWW redirect. Only contents/actions read permissions are
   required; it performs no deployment, purge, or restart. Prior red workflow
   runs remain historical; the separate accepted run is the new proof.

For this PR, before merging, repeat the same check locally against the
currently deployed artifact. It is not necessary to deploy the PR to test it.

## Local commands (example: already deployed run 50264225892)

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

The formal gate is blocked until the signed verification succeeds. For later
deployments, use each newly built artifact's candidate; do not reuse signatures.

## Tests and rollback

Run `python3 -m unittest discover -s test -p 'test_*provenance.py'`. The
regressions use synthetic disposable Ed25519 keys only in test temporary
directories and cover the signature, trust anchor and scope; ZIP digest and
membership; both HTML paths; root and cache-busting routes; exact non-HTML
bytes; and unapproved transformations.

Revert this PR to restore the original strict byte-only post-deploy check.
That may restore the known HTML false failure, but does not relax validation.
Unknown Cloudflare template changes or HTML anchor changes require a new
reviewed policy and code change; expired artifact downloads require retained
original evidence (do not fabricate a replacement).
