# repo-digest (Mistral Workflows)

Managed workflow deployment on Mistral Cloud. The `repo-digest` workflow takes a GitHub repo
handle and a date, fetches the PRs merged since that date and the open PRs awaiting review,
summarizes each PR in one line with a link, and posts the digest to the triggering user's Slack
self-DM.

## Run

Input schema:

```json
{
  "repo": "owner/repo",
  "since": "2026-11-08"
}
```

The workflow runs on-behalf-of the triggering user (hardened deployment), so it uses that user's
`github_app` and `slack` connector credentials. No secrets live in this repository.

## Hardening (issue #291)

- Input: `repo` must match `owner/repo` (GitHub login/name charset, no extra path segments);
  `since` must be a real calendar date in `YYYY-MM-DD` form, so no search qualifiers can be
  smuggled into the GitHub query.
- Summaries: whitespace is collapsed and length capped at 140 characters at the activity
  boundary, including the title fallback.
- Rendering: PR titles and summaries are untrusted; link, mention and formatting characters
  (``< > [ ] ` * ~ |``) are mapped to inert look-alikes. Only the fixed `#<number>` label is link
  text, and only canonical `https://github.com/<owner>/<repo>/pull/<n>` URLs are linked.
- Message budget: both sections get a guaranteed share of the Slack limit; each keeps its header
  and an "… N weitere" counter, so merged PRs cannot push the open-PR section out.
- Slack: application-level errors (`ok: false`, `error`, `isError`) raise; a send without a Slack
  permalink in the response fails the activity instead of returning arbitrary text.

## Tests

```
cd mistral/repo-digest
uv sync --frozen --no-dev
uv run --frozen --with "pytest>=8,<9" pytest -q
```

CI: `.github/workflows/repo-digest-tests.yml`.

## Layout

- `Dockerfile` — image built by the managed deployment; starts the worker via
  `python -m worker.entrypoints.worker`.
- `src/worker/entrypoints/worker.py` — discovers and serves all workflows in `worker.workflows`.
- `src/worker/workflows/repo_digest.py` — the `repo-digest` workflow and its activities.
- `tests/test_repo_digest.py` — regression tests for validation, rendering and Slack errors.

Deploy (build context = this directory):

```
deployment_name: repo-digest
github_url: https://github.com/MarcelRaschke/djjessejay.ch
revision: <branch>
build_directory: mistral/repo-digest
dockerfile_path: Dockerfile
hardened: true
```
