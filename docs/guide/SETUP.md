# Setup
Full setup: prerequisites, environment variables, startup seeding, preview mode, test users and Windows notes.

[Back to README](../../README.md)

### Prerequisites

- Python 3.12 or 3.13 (the repository contains bytecode for both) and `pip`.
- Node.js and npm (CRA 5).
- A PostgreSQL database. The backend is PostgreSQL only; SQLite is not supported.
- A Clerk application with Google sign-in for the real (non-preview) mode.

### Backend environment variables

The backend loads `backend/.env` (git-ignored) with `python-dotenv`. Only names and purposes are listed here; never commit values.

| Variable | Purpose | Default if unset |
|---|---|---|
| `DATABASE_URL` | Full connection URL; wins over the `POSTGRES_*` parts (used by tests and local dev) | none |
| `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | Connection parts, used when `DATABASE_URL` is not set (all but port are required) | port 5432 |
| `POSTGRES_SSLMODE` | SSL mode for the parts-based URL | `require` |
| `CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | Enable Clerk; a `pk_live_` key switches to the production proxy path and marks users as `auth_env` live | Clerk inert |
| `ADMIN_EMAIL` | Comma-separated bootstrap admin emails (must be verified in Clerk) | none |
| `SEED_SYNTHETIC_REFERENCE_DATA` | `true` seeds fictional jurisdictions and agencies at startup | `false` |
| `SYNTHETIC_DATA_MODE` | `true` marks imported rows `is_synthetic` | `true` |
| `MAX_UPLOAD_MB` | Upload size limit for workbooks and evidence | `10` |
| `CORS_ORIGINS` | Comma-separated allowed origins | `*` |
| `FILE_STORAGE_BUCKET` | S3 bucket for evidence files; if unset, local storage is used | unset |
| `LOCAL_STORAGE_DIR` | Directory for local evidence storage | `<repo>/uploads/evidence` |
| `LLM_API_KEY` (or `EMERGENT_LLM_KEY`) | Key for the AI brief; without it the brief returns 503 `ANALYSIS_FAILED` | unset |
| `LLM_MODEL` | Model name for the AI brief | `gpt-4o-mini` |

Scripts also read `DEV_TEST_USER_PASSWORD` (`scripts/dev_test_users.py`) and `POSTGRES_PASSWORD` (`scripts/find_supabase_pooler.py`).

### Run the backend

```bash
cd backend
python -m venv .venv && source .venv/bin/activate      # Windows: .venv\Scripts\Activate.ps1
pip install -r requirements.txt
# create backend/.env with the variables above, then:
uvicorn server:app --reload --port 8001
```

The port is your choice; the frontend reaches it through `REACT_APP_BACKEND_URL`. `requirements.txt` pins `emergentintegrations` (which may need an extra package index) and a `litellm` wheel downloaded from a vendor asset URL (`customer-assets.emergentagent.com`). If `pip install` fails on either, install them per their own instructions; this was not verified here.

What happens at startup (`app/core/startup.py`, in order):

1. `alembic upgrade head` runs all migrations.
   Migration `0008_evidence_versions_progress_verification` (revises `0007_query_optimisation`) applies at the **next backend start** in this step; nothing else applies it. It runs in one transaction and is idempotent (`IF NOT EXISTS`, constraints dropped then re-added). It adds the evidence versioning columns (`document_group_id` backfilled to the row id, `is_current` true, `supersedes_id`, `change_note`) with a unique `(document_group_id, version)` and a partial unique index on current rows, and the progress verification columns (`verified_physical_progress`, `verified_by_user_id`, `verified_at`, `verification_note`). It normalises `progress_updates.verification_status` (NULL, blank or unknown becomes `UNVERIFIED`; legacy `VERIFIED` rows get the reported value as the verified value) and adds NOT NULL, CHECK constraints and indexes. Take a database backup first. Rollback caveats: `alembic downgrade` drops the new columns, maps `REJECTED` to `UNVERIFIED`, and cannot restore the original legacy status strings or undo the backfill; superseded document versions remain as ordinary separate documents (no rows are deleted).
2. If `SEED_SYNTHETIC_REFERENCE_DATA=true`, `seed_reference_data` runs. **Existing databases are changed by this step: it first renames legacy synthetic rows in place.** Earlier builds seeded Western-sounding names (for example `Kestrel District`, `Synthetic State Aranya`). States, districts and agencies that are `is_synthetic`, match by stable code (for example `SYN-AR-KES`, `SYN-IA-001`) and still carry the exact legacy name are renamed to the current Indian-style names; the constituency is matched by its exact legacy name (`Kestrel Synthetic Constituency`). Rows with any other name are left alone, the stable codes are not changed, and the rename step never creates or deletes rows. Then it creates any missing states, districts, one constituency and five agencies (idempotent). If the flag is not `true`, nothing is renamed or created.
3. `seed_risk_config` always runs: it creates the `demo-v2` scoring config (and makes it active if it was missing), synthetic benchmarks and synthetic price-index values 2022-Q1 to 2026-Q4 (idempotent).

Health check: `GET /api/v1/health` (checks the database).

### Run the frontend

```bash
cd frontend
npm ci           # reproducible install from the committed package-lock.json (typescript is pinned to 4.9.5 as a devDependency); `npm install` also works
# set REACT_APP_BACKEND_URL (for example in frontend/.env, git-ignored) to the backend origin, no trailing slash
npm start        # development server
npm run build    # production build into frontend/build
```

`REACT_APP_BACKEND_URL` is the only variable the source reads besides `REACT_APP_UI_PREVIEW` (CRA's own `PORT` and `BROWSER` also apply to `npm start`). API calls go to `${REACT_APP_BACKEND_URL}/api/v1`, and the Clerk bootstrap fetches `${REACT_APP_BACKEND_URL}/api/clerk/config`. If it is empty, calls use a same-origin path.

### Dev-only UI preview mode (no backend, no Clerk)

Preview mode replaces Clerk and the API with an in-browser mock so the UI can be reviewed and screenshotted for each role. It is a build-time switch and is dead code in normal builds.

```powershell
powershell -File scripts/ui-preview.ps1 [-Port 3100]      # serves http://localhost:3100
# or: set REACT_APP_UI_PREVIEW=true, BROWSER=none, PORT=3100 and run npm start in frontend/
```

| Control | Effect |
|---|---|
| `?role=PLATFORM_ADMIN\|DISTRICT_AUDITOR\|DISTRICT_AUTHORITY\|IMPLEMENTING_AGENCY\|MP_OFFICE` | Chooses the role; remembered per browser tab (sessionStorage). Default `DISTRICT_AUTHORITY`. |
| `?mock=ok\|empty\|error\|slow` | `empty` forces empty lists, `error` makes GETs return 500 (except `/auth/me`), `slow` adds latency (about 2.5 s). |
| Text containing `FORCE409` or `FORCE422` | In a mutating form, makes the mock return a 409 or 422 so error states can be shown. `FORCE409` in confirm options also forces the stale-diff 409. |
| `?mock=tampered`, `?tamper=1` | Makes the mock audit-chain verification report a broken chain (the mock only does this when the trail has more than 12 events). |

`?role=` and `?mock=` (for `ok`, `empty`, `error`, `slow`) are stored in `sessionStorage`; a floating preview panel and a menu entry switch them. Latency is about 140 ms in normal mode.

**Preview data is a separate fixture world, not the backend's seed.** `frontend/src/preview/fixtures/` defines Maharashtra and Karnataka with seven fictional districts (Panchgangapur, Godavarwadi, Malnadpur, Bhimatheer, Sahyadrigad, Wardhagad, Tungabhadrapura; codes `SYN-MH-*` / `SYN-KA-*`), ten agencies (`SYN-AGY-001` to `SYN-AGY-010`), four contractors (`SYN-CTR-001` to `SYN-CTR-004`), 60 projects (`SYN-PRJ-001` to `SYN-PRJ-060`) and users at `@synthetic.example` addresses. The real backend seed and sample workbook use different codes (`SYN-IA-001` to `SYN-IA-005`, `SYN-P-xxxx`, four districts); see DATA.md.

The mock implements role-aware permissions and scoping, serves synthetic fixtures with the real `{data, meta}` and `{error}` envelopes, and keeps state in memory (resets on reload). It does not run the real detectors or validators; the numbers come from fixtures. Do not treat preview output as evidence the backend works.

### Test users (real mode, dev only)

`python scripts/dev_test_users.py [--tickets]` creates Clerk test users (`+clerk_test` emails), assigns roles and scopes in the database, and writes short-lived session tokens to `/tmp/dev_tokens.json`. It requires `CLERK_SECRET_KEY`, `DEV_TEST_USER_PASSWORD` and database access, loads `backend/.env`, and looks up jurisdictions and agencies by the seeded names (for example `Panchgangapur District`, `Maharashtra`, `SYN-IA-001`), so the reference data must already be seeded. `--tickets` additionally writes Clerk sign-in tickets. Never use it against production.

### Synthetic reseed (backup first)

`scripts/reseed_synthetic_data.py` rebuilds the synthetic dataset. With no flags it is a dry run in a read-only transaction. `--apply --backup-dir <dir outside the repo>` backs up the affected tables to JSON, then reseeds; `--restore <backup-dir>` puts the backed-up rows back. A backup taken before migration 0008 restores correctly: the 0008 columns are filled with the migration's backfill values. Run it only against a database you intend to reset.

### Windows notes

- Use PowerShell or Git Bash. `scripts/ui-preview.ps1` is PowerShell; `scripts/dev_local_postgres.sh` is a Linux/Debian helper (apt, `/root/pgdata`) for a throwaway local Postgres and will not run on Windows.
- `scripts/dev_test_users.py` writes to `/tmp/dev_tokens.json`; on Windows adjust that path or use Git Bash.
- Evidence uploads default to `<repo>/uploads/evidence` (git-ignored). Set `LOCAL_STORAGE_DIR` if the repo is in a synced folder such as OneDrive.
- Fonts are self-hosted under `frontend/public/fonts` (see `DEPLOY_PERF.md`), so the UI needs no network for fonts. The Hindi dictionary is a separate chunk fetched on first switch; offline, the UI stays in English.

### Tests

```bash
cd backend
pytest -q tests/unit                 # no database needed (one lifecycle test skips when no PostgreSQL test database is reachable)
pytest -q tests/integration          # needs PostgreSQL (TEST_DATABASE_URL or the local dev default)
```

Last unit-suite run for this README (2026-12-07, Windows, `cd backend && python -m pytest -q tests/unit`): **318 passed, 1 skipped** (the skip is the PostgreSQL-dependent lifecycle test). Integration and e2e suites were not run.

See KNOWN_ISSUES.md for testing details.

## Screenshots

No screenshots are committed yet. Capture these (use the UI preview mode under "Getting started" to get consistent data) and place them under `docs/screenshots/` (this folder does not exist yet):

| File (suggested) | Screen | Role |
|---|---|---|
| `01-home.png` | Home, role-aware "what needs your attention" | District Authority |
| `02-awaiting-access.png` | Awaiting-access screen | New user without a role |
| `03-dashboard.png` | Dashboard KPIs, status mix, risk bands | District Auditor |
| `04-risk-queue.png` | Risk queue with coverage pips | District Auditor |
| `05-risk-panel.png` | Project risk panel: score breakdown, peer strip, "vs peers" sentence | District Auditor |
| `06-print-brief.png` | Print case brief | District Auditor |
| `07-ingestion-preview.png` | Ingestion preview with row-level issues and SHA-256 | District Authority |
| `08-ingestion-diff.png` | Diff of the corrected workbook (new/updated/removed) | District Authority |
| `09-lifecycle.png` | Project lifecycle panel | District Authority |
| `10-map.png` | Schematic district map | District Auditor |
| `11-investigation.png` | Investigation detail with notes, evidence, AI draft | District Auditor |
| `12-audit.png` | Audit trail with chain verification result | Platform Admin |
| `13-admin-users.png` | Admin user access page | Platform Admin |
| `14-hindi.png` | Any page in Hindi | Any |


## Table containment check

Every table, list and card grid must stay inside its cell whatever the data (long ids, hashes, URLs, Devanagari words, 200-character titles).
`frontend/e2e/tablefuzz.mjs` enforces this: it opens each page per role and viewport, replaces every cell's text with a hostile string and reports
spill, neighbour overlap, row growth over 3x, page-level horizontal scroll and pills that overflow their cell. Exit code 1 means defects.

    cd frontend && npm i --no-save playwright-core     # once; set CHROME_PATH if Chrome is not in the default location
    node e2e/tablefuzz.mjs --base http://localhost:3100                       # all roles, 5 viewports, 6 patterns (slow)
    node e2e/tablefuzz.mjs --roles PLATFORM_ADMIN --routes /audit --vps 1366x650,390x844 --patterns id,deva   # one table

Containment rules live at the end of `frontend/src/shared/ds.css` (`.table td` clip net, `.cell-id`, `.cell-text-2/3`, `.cell-chip`); add a `title` with the full value wherever a cell clips.
