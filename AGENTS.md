# Agent Instructions

## Project structure

- `index.html` is the primary page. The site is a static website deployed to GitHub Pages.
- The site uses vanilla HTML, CSS, and JavaScript. There is no build step or package manager.
- `jessejay.css` and `scripts.js` also support legacy pages; check their callers before changing them.
- `home.html` and `home.htm` are legacy pages.
- SQL and XML files are historical database exports, not a live data store.

For detailed project history, conventions, and deployment context, see [`CLAUDE.md`](CLAUDE.md).

## Change guidelines

- Keep changes focused and follow existing HTML, CSS, and JavaScript patterns.
- Do not add a framework, build system, backend, or dependency unless the task explicitly requires it.
- Preserve the German page language, existing translations, responsive behavior, and accessibility.
- Treat legacy Flash and media files, and SQL/XML archives, as read-only unless explicitly asked to change them.
- Never add credentials or private keys. Keep configuration secrets out of client-side code.
- The Formspree form ID is a deployment placeholder; do not invent or replace it with a fake ID.

## Validation

- There is no project build or test runner. For browser checks, serve the repository root with `python3 -m http.server 8000`.
- For JavaScript-only changes, run `node --check scripts.js` when Node.js is available.
- Do not install dependencies or introduce test tooling for a documentation-only or static-site change.
- The active GitHub Pages deployment workflow is `.github/workflows/static.yml`; avoid unrelated workflow changes.
