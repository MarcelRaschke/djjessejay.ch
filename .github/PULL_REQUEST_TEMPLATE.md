## Summary

<!-- What changed? -->

## Release Notes

<!--
Entry for CHANGELOG.md under [Unreleased], using its Keep a Changelog category
(Added, Changed, Deprecated, Removed, Fixed, Security).
One line per user-facing change. Write "N/A" if the change is not changelog-worthy.
-->

- [ ] N/A — not changelog-worthy
- [ ] `CHANGELOG.md` updated

Category:

Entry:

## Project Role

Select all affected roles:

- [ ] Software project — code, CI/CD, security or quality
- [ ] Digital archive — sets, broadcasts, events, metadata or media records
- [ ] OSINT knowledge graph — sources, evidence, assertions, confidence or timelines

## Security Impact

- [ ] No security impact
- [ ] Authentication / authorization
- [ ] Secrets / credentials
- [ ] GitHub Actions / CI permissions
- [ ] Dependencies / supply chain
- [ ] Public metadata / provenance integrity

Details:

## Agent / MCP / Termux Boundary

- [ ] N/A — this PR does not change an Agent, MCP or Termux tool path
- [ ] `InternalToolRequest` carries `effect` and `operationId`
- [ ] `assertToolRequestIsSafe()` runs before every tool dispatch
- [ ] Tool and effect allowlists remain least-privilege and fail closed
- [ ] Denied requests are tested to prove that transport is never reached
- [ ] Retry and reconnect behavior is covered by tests
- [ ] Mutating operations are not replayed automatically
- [ ] Filesystem, shell, network and secret scopes are documented for Termux changes

Details:

## Provenance Impact

- [ ] No provenance impact
- [ ] New claim added
- [ ] Existing claim changed
- [ ] Claim confidence changed
- [ ] Claim status changed
- [ ] Source added or removed
- [ ] Conflict documented

Details:

## Evidence

List sources, archive paths or screenshots used by this PR. Use commit-bound evidence and redact private or sensitive data. For a substantial change link the Work of Concept and Work of Proof (including negative controls and limits).

- Base branch and full SHA:
- Candidate branch and full SHA:
- Linked issue and explicit acceptance criteria:
- CI run IDs, tested commit(s), actual artifact ID(s), digest(s) and read-back result (where applicable):

## Validation

Use [AGENTS.md](../AGENTS.md#validation-and-release-gates) as the authoritative command list. For each group record PASS, FAIL, NOT RUN or NOT APPLICABLE with reasons and evidence; leave unperformed checks unselected. Local results are not a substitute for CI.

- [ ] Node/backend/UI: `npm run lint`, `npm test`, `npm run validate:skills`, targeted tests
- [ ] Archive: `npm run archive:check`, `npm run test:archive`
- [ ] Provenance: `npm run test:provenance-v9`, `python3 -m unittest discover -s test -p 'test_*provenance.py'`
- [ ] Agent/MCP: `npm run check:agent-boundary`, `npm run check:agent-security`
- [ ] Module boundaries: `npm run check:manni-boundary`, `npm run check:fauli-boundary`
- [ ] Supply chain: `npm audit --audit-level=high`; CI audit and documented exceptions separately
- [ ] Provenance semantics: `ruby scripts/validate-provenance.rb` (also validates YAML)
- [ ] Current-head CI and relevant artifact read-back
- [ ] Required DCO/signature checks confirmed (not inferred from review)
- [ ] Independent human CODEOWNERS review and conversation resolution

## Deployment / Release Acceptance

Record separate statuses for merge, deployed artifact/origin, public edge, release attestation and authorization; mark NOT APPLICABLE only for acceptance steps outside the change's actual scope rather than claiming production success. A passing PR release-policy report does not authorize a release.

## Rollback Plan

<!-- How can this be reverted safely? -->

## Residual Risk

<!-- What remains uncertain after this PR? -->
