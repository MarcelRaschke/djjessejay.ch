# AGENTS.md

## Purpose

This repository is not only a website repository. It is a versioned governance, archive and provenance system for **DJ Jesse Jay — since 1997**.

Agents working in this repository must protect three project roles:

1. **Software project** — GitHub governance, CI/CD, security and quality.
2. **Digital archive** — long-term documentation of sets, radio broadcasts, events and metadata.
3. **OSINT knowledge graph** — evidence-based temporal cultural graph where every public claim can be traced to sources, time ranges, confidence values and review states.

## Operating Principle

> Model capability is not permission. Automated assistance must remain reviewable, constrained and reversible.

No agent may treat generated content as evidence. Generated content can only describe, normalize or transform evidence that is already present or explicitly cited.

## Priority Order

When instructions conflict, use this order:

1. Safety and security
2. Repository integrity
3. Evidence preservation
4. Correctness of claims
5. Reproducibility
6. Minimal change
7. Style and presentation

## Scope and repository boundaries

This file governs `MarcelRaschke/djjessejay.ch`: the production website, deployment path and canonical archive. Read the applicable [governance](docs/GOVERNANCE.md), [security](SECURITY.md), [branch protection](docs/BRANCH_PROTECTION.md) and [PR template](.github/PULL_REQUEST_TEMPLATE.md). The cross-repository work order is tracked in [project plan #360](https://github.com/MarcelRaschke/djjessejay.ch/issues/360); use the latest linked issue state, not a dated inventory presented as current fact.

- Own website and canonical archive changes here. Live-system changes belong in `Blue-Dimension-`; demos and iVDJ prototypes belong in `djjessejay-demos`. Verify ownership and deployment targets before editing.
- Fix broken trust and CI gates before expanding features. Cross-repository changes require explicit scope, dependency order and separate review.
- Do not delete repositories, branches or issues as a cleanup shortcut. Archive legacy repositories only after checking dependent deployments, links and consumers, with maintainer approval.

## Hard Rules

Agents must never:

- Commit or expose secrets, tokens, private keys, API keys or credentials.
- Weaken authentication, authorization, rate limits, CORS, CSP, security headers or bot protection.
- Disable or bypass CI, CodeQL, dependency review, secret scanning or provenance validation.
- Convert an unverified claim into a verified claim.
- Use a generated text, prompt, image or model output as primary evidence.
- Remove provenance metadata without replacing it with stronger metadata.
- Rewrite archive history to make a claim look more certain than the evidence supports.
- Merge agent-generated changes without human review.
- Push directly to protected branches or force-push shared history.
- Change live DNS, Access policy, branch rules or production credentials without explicit authorization and an independently reviewed change plan.
- Treat a public repository or draft PR as confidential. Follow the embargoed-fix procedure in SECURITY.md; never publish operational secrets or raw honeypot, private catalog or other security-sensitive evidence.

## Workflow before editing

1. Confirm the exact target repository, base branch and commit. Inspect local status and preserve existing edits. Search for existing issues, branches and PRs.
2. Read applicable instructions and tests; reproduce on the actual base where possible. Define the smallest change, acceptance criteria and negative controls for security-sensitive behavior.
3. Create a dedicated branch from the verified base, or continue an explicitly designated PR after checking its head and diff. Keep unrelated refactors, generated artifacts and archive changes out; do not alter another agent's branch without authorization.
4. Test locally in isolation with synthetic inputs and no live secrets. Inspect the final diff, then open or update a draft PR using the template. Never claim unrun or interrupted tests passed.
5. Recheck the exact PR head, required CI and review state after each change. Report unavailable environments or permissions; never fabricate receipts or bypass gates.

## Required Change Discipline

Every non-trivial change must include:

- Summary of what changed.
- Security impact.
- Provenance impact.
- Test or validation evidence.
- Rollback plan.
- Residual risk.
- Affected roles, exact base and candidate SHA, linked issue when available, acceptance criteria, and relevant checks marked PASS, FAIL, NOT RUN or NOT APPLICABLE.

## Validation and release gates

Verify commands against current package.json and workflows before running them:

- Node/backend/UI: `npm run lint`, `npm test`, targeted regression tests.
- Archive: `npm run archive:check`, `npm run test:archive`.
- Provenance: `npm run test:provenance-v9`, `python3 -m unittest discover -s test -p 'test_*provenance.py'`.
- Agent/MCP: `npm run check:agent-boundary`, `npm run check:agent-security`, `npm run check:fauli-boundary`.
- Module boundaries: `npm run check:manni-boundary`, `npm run check:fauli-boundary`. MANNI holds audio authority and no lighting authority; FAULI holds visual state and no audio authority. Each gate pins its module's public API and denies the other side's surface, including DMX carried over IP or serial.
- Supply chain: `npm audit --audit-level=high`. No npm script wraps it; `.github/workflows/security-gate.yml` runs it in CI.
- Archive and provenance semantics: `ruby scripts/validate-provenance.rb`. No npm script wraps it either. It parses `archive/schema.yml`, checks status values, source-class ordering and the templates, and cross-checks `website/provenance.json` policy classes against the schema. Nothing in `npm test` does any of this.

The Validation checklist in [.github/PULL_REQUEST_TEMPLATE.md](.github/PULL_REQUEST_TEMPLATE.md) names three further entries. Two are covered by the groups above and one is not. Each was checked by breaking the file and running the commands, not by reading them:

- `./scripts/check-mcp-boundary.sh` is the same script as `npm run check:agent-boundary`, addressed by path instead of script name.
- `python3 -m json.tool website/provenance.json` is covered: `scripts/package-provenance-v9.py` reads that file with `json.loads`, so `npm run test:provenance-v9` also fails on malformed JSON.
- `ruby -e "require 'yaml'; YAML.load_file('archive/schema.yml')"` is NOT covered by `npm test`, and an earlier revision of this section wrongly said it was. DB-SCHEMA-03 is named after `archive/schema.yml` but never reads it: it inserts into SQLite against `db/schema.sql`, whose CHECK constraint merely mirrors the schema's object types. With a deliberately malformed `archive/schema.yml`, `npm test` passes 238 of 238 and `npm run lint` exits 0. Use the Archive and provenance semantics group above, which supersedes this one-liner: `scripts/validate-provenance.rb` fails on invalid YAML too, and checks more. In CI, `security-gate.yml` runs both.

Neither list is a superset of the other, so treat this section as the single source and the template checklist as its shorter form. When one changes, change both.

Local validation does not replace GitHub CI, artifact read-back or human review. Record exact run and commit IDs. Unrelated green runs do not retroactively approve failed candidates. Failed, skipped or missing required checks remain open.

Separate build, uploaded artifact, origin, public edge bytes, release attestation and human approval. Follow [Edge Provenance Acceptance](docs/EDGE-PROVENANCE-ACCEPTANCE.md) for run-, artifact- and commit-bound signature validation. An in-run signature proves integrity for that run, not independent key custody, human sign-off or a signed release. Do not reuse signatures or evidence across artifacts. Report skipped routes explicitly.

## Evidence Rules

Claims about DJ Jesse Jay, Blue Dimension, Radio LoRa, Galaxy Space Night, venues, sets, broadcasts, events, platforms or collaborations must be represented as claims or assertions with:

- Subject
- Predicate
- Object or value
- Valid time
- Observed time
- Source list
- Confidence
- Status
- Review state

Use `possible`, `probable`, `supported`, `verified` and `contradicted` carefully. Do not infer `verified` from repetition alone.

The same discipline applies to claims about the work itself, not only to claims about the artist. The argument for a change, written before the change exists, is a [Work of Concept](docs/WORK-OF-CONCEPT.md) and can support a claim at `probable` and no higher. The work done to make the change fail, with the failure modes provoked and the results commit-bound, is a [Work of Proof](docs/WORK-OF-PROOF.md) and can raise it to `supported`. A check that has never been made to fail is `probable`, not `supported`: a green run shows that the check did not object to this input, not that it would have objected to anything. `verified` still needs independent human review.

## Valid Time vs Observed Time

- `valid_time` describes when a claim is supposed to be true.
- `observed_time` describes when the source was captured or reviewed.

Never collapse these two fields.

Record source identity, retrieval time and limitations. Distinguish a programme listing from confirmed broadcast or recording. Missing sources or media are unknown, not proof of absence. Preserve original evidence where permitted; redact secrets and private paths from public derivatives. Separate labelled synthetic fixtures from factual records.

## Source Priority

Prefer evidence in this order:

1. Independently archived third-party source.
2. Institutional primary source.
3. Venue or organizer archive.
4. Established event database.
5. Verified platform profile.
6. First-party repository evidence.
7. Social post.
8. Search result snippet.
9. Unverified self-claim.

## Pull Request Review Output

Agent reviews should use this structure:

```text
Critical findings
Major findings
Minor findings
Provenance findings
Security findings
Recommended patch
Residual risk
```

## Repository Areas

- `.github/` — governance and workflow controls.
- `archive/` — source-normalized cultural archive metadata.
- `website/` — public website and public JSON metadata.
- `docs/` — policies, governance and operational documentation.
- `scripts/` — validators and metadata generation tools.

## Merge Policy

No change to code, archive data, provenance data or governance policy should reach `main` without:

- Pull request.
- Passing CI.
- CODEOWNERS review.
- Resolved conversations.
- Clear rollback path.

A draft PR is not approval. Agents must not self-approve, impersonate a maintainer, mark a failed gate successful, or merge/deploy merely because a PR is conflict-free. Retain reviewed commit and artifact evidence. Only explicitly authorized deployment or release may advance after its own acceptance gates pass.
