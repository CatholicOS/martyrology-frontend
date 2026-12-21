<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

---

## Roman Martyrology Project

This is the **frontend** (Next.js web UI) of the Roman Martyrology digital edition, one of several
repositories checked out as siblings under `~/development/CatholicOS_org/`:

- **`martyrology-api/`**: the FastAPI backend (PostgreSQL), which serves the editions, eulogies and
  person records. Its README lists the endpoints; the code is in `src/` (`src/models.py`,
  `src/routers/`). When a frontend feature needs a new endpoint, check here first.
- **`martyrology-texts/`**: the TEI-encoded source texts of the editions, which the API loads.
- **`crmedr/`**: CRMEDR, the Common Roman Martyrology Eulogy Data Repository: the registry of eulogy
  IDs (`mr:MMDD-slug`), persons, places and typology, as JSON. The registry snapshots and the
  `changesets/` review bundles here are generated from it.

### Cross-repo work

- The frontend reaches the API through `API_BASE` (default `http://localhost:8000`, the API's local
  port). For read-only checks without a local API, run with `API_BASE=https://api.romanmartyrology.com`.
- If a feature needs API changes, say so in the PR description; don't change the API from this repo.
- `gh pr list` shows the work in progress.
