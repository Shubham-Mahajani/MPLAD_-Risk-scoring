# MPLADS Risk Intelligence

An audit-triage workspace for public-works records in the style of MPLADS (Members of Parliament Local Area Development Scheme). It ingests project, payment, contractor, progress and document data from a workbook, runs four deterministic and explainable detectors, ranks projects by **review priority**, and supports a human reviewer through investigation, evidence, reporting and a tamper-evident audit trail. Everything in this repository runs on **synthetic, fictional data**.

## Guardrails

- **Decision support only.** The product does not sanction, reject, freeze payments, blacklist or declare fraud. It tells a reviewer where to look first and why.
- **A score is a review priority, not a fraud probability.** Bands (LOW to CRITICAL) are demo thresholds, not official ones.
- **Human in the loop.** Outcomes are recorded by a District Auditor with a written rationale. The AI assistant only drafts a summary from retrieved evidence and cannot change scores, bands or outcomes.
- **Missing data is not zero risk.** A detector without enough data returns "unavailable" with a reason; coverage and data completeness are reported separately and a project below the minimum coverage is `NOT_ASSESSED`.
- **Synthetic data is labelled.** A banner is shown on every page; benchmarks and the price index are labelled `SYNTHETIC`; exports carry a disclaimer.
- **Server-side enforcement.** Role and district/agency scope are read from the database on every request. The UI hides things for convenience only.

## Status

Status is stated as text, not badges. "Built" means the code exists in this repository; it does not mean it was tested against real data or a production deployment.

| Area | Status |
|---|---|
| Sign-in (Clerk Google), awaiting-access gate, admin role/scope assignment | Built |
| Project register, scoping, recommendation, lifecycle, payments, progress updates | Built |
| Workbook ingestion with validation preview, diff, versioned import | Built |
| Risk engine (4 detectors, composite, coverage, versioned configs, benchmarks, price indices) | Built |
| Risk queue, project risk panel, print case brief, risk-queue CSV | Built |
| Dashboard and schematic district map | Built |
| Investigations, evidence upload/verify/download, AI brief, investigation report (JSON/PDF) | Built |
| Audit trail and hash-chain verification | Built |
| English and Hindi UI | Built (see limits in section 5j) |
| Dev-only UI preview mode with mock API | Built |
| Real data connectors (e-SAKSHI, PFMS, official benchmarks, official price indices) | Planned, not started |
| Evidence versioning (new version of an existing file) | Not built (data model has `version`; upload always creates version 1) |
| Verification of progress updates by an authority | Not built (agency-submitted progress stays `UNVERIFIED`) |
| Formal accessibility conformance | Not claimed (self-assessed only) |
| Production deployment, monitoring, rate limiting | Not in this repository |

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

## 1. Who it is for

Five roles exist (`backend/app/shared/enums.py`). A user who signs in without a role sees the awaiting-access screen until a Platform Administrator assigns one.

| Role | Scope | In plain terms |
|---|---|---|
| `MP_OFFICE` | Districts (via constituency or district assignment) | Recommends works; follows what happens to them |
| `DISTRICT_AUTHORITY` | Districts (a state assignment expands to its districts) | Feasibility review, sanction, agency assignment, status changes, payments |
| `IMPLEMENTING_AGENCY` | Only projects with an ACTIVE assignment to the user's agency | Reports physical progress; sees own works |
| `DISTRICT_AUDITOR` | Districts | Runs risk analysis, reviews the risk queue, investigates, records outcomes, uses the AI brief |
| `PLATFORM_ADMIN` | All, but metadata only on projects | Manages users and scoring configuration; no project financials |

### Permissions by role

Derived from `PERMISSIONS` in `backend/app/core/rbac.py`. Abbreviations: MP = MP Office, DA = District Authority, IA = Implementing Agency, AUD = District Auditor, ADM = Platform Admin.

| Permission | Roles |
|---|---|
| `project.create_recommendation` | MP |
| `project.view` | MP, DA, IA, AUD, ADM (ADM gets metadata only; each access is audited as `ADMIN_SUPPORT_ACCESS`) |
| `project.view_payments` | DA, IA, AUD |
| `project.view_progress` | MP, DA, IA, AUD |
| `project.view_documents` | DA, IA, AUD |
| `project.assign_agency` | DA |
| `project.feasibility_review` | DA |
| `project.sanction` | DA |
| `project.update_status` | DA |
| `project.record_payment` | DA |
| `project.update_progress` | IA |
| `ingestion.upload` (preview, list, confirm) | DA, AUD |
| `dashboard.view` | MP, DA, IA, AUD |
| `risk.run` | AUD, ADM (ADM only on synthetic projects) |
| `risk.view` (queue, assessments, history) | AUD, DA |
| `risk.view_config` (configs, benchmarks, price indices) | AUD, DA, ADM |
| `risk.manage_config` (create configs, benchmarks, price indices) | ADM |
| `investigation.view` | AUD, DA |
| `investigation.create`, `.manage`, `.note`, `.outcome` | AUD |
| `evidence.view`, `.upload`, `.verify` | DA, IA, AUD |
| `ai.brief` | AUD |
| `report.export` | AUD, DA |
| `audit.view` | All roles (scoped, see 6i) |
| `audit.verify` | AUD, DA, ADM |
| `users.manage` | ADM |
| `reference.view` (jurisdictions, agencies) | All roles |

Notes taken from the code:

- `RBAC_MATRIX.md` marks some capabilities "Optional" or "If authorised". The implementation treats these as denied (for example DA cannot create recommendations and has read-only access to investigations).
- Roles are not hierarchical. A permission is allowed only if the role is listed.
- A route for a record outside the caller's scope returns `404 NOT_FOUND`, not `403`, so existence is not leaked.

## 2. Architecture

A modular monolith. Identity comes from Clerk (Google sign-in). Authorization does not: the user's role, district scope and agency are stored in PostgreSQL and checked by `require_permission(...)` on every request.

```mermaid
flowchart LR
  subgraph Browser
    FE["React CRA SPA<br/>feature folders, SWR cache, EN/HI"]
  end
  CL["Clerk<br/>Google sign-in, session JWT"]
  subgraph Backend["FastAPI backend"]
    MW["RequestId + CORS middleware<br/>error envelopes"]
    API["/api/v1 routers<br/>auth, projects, ingestion, risk,<br/>dashboard, investigations, evidence,<br/>ai, reports, audit"]
    SVC["Feature services<br/>RBAC and scope checks"]
    LED["ledger service<br/>only writer of audit events"]
  end
  DB[("PostgreSQL via Supabase<br/>SQLAlchemy 2 + Alembic<br/>RLS enabled, no policies")]
  FS[("Evidence files<br/>local dir or S3 bucket")]
  LLM["LLM provider<br/>optional, AI brief only"]

  FE -- "Bearer session token" --> MW --> API --> SVC --> DB
  FE <-- "sign-in UI" --> CL
  SVC --> LED --> DB
  SVC --> FS
  SVC -.-> LLM
  API -- "JWKS verify" --> CL
```

How the pieces behave (all read from code):

- **Entry point.** `backend/server.py` mounts `app/api/v1/router.py` under `/api/v1` and the Clerk router (`backend/clerk_auth.py`) under `/api`. Interactive docs are at `/api/v1/docs` (schema at `/api/v1/openapi.json`); both are served without authentication.
- **Identity.** `clerk_auth.require_user` verifies the Clerk session token (RS256 against Clerk's JWKS, 5 s leeway) from `Authorization: Bearer` or the `__session` cookie. On first sign-in `core/auth.py` fetches the user's email from the Clerk API and creates a `users` row with no role. An email listed in `ADMIN_EMAIL` and verified in Clerk becomes `PLATFORM_ADMIN` (bootstrap admin). The frontend learns the Clerk publishable key from `GET /api/clerk/config`; there is no Clerk key in the frontend build.
- **Request id and errors.** Every response carries `X-Request-ID` (`req_` plus 16 hex). All errors use one envelope: `{"error": {"code", "message", "details", "request_id"}}`. Codes seen in code: `AUTH_REQUIRED`, `FORBIDDEN`, `NOT_FOUND`, `INVALID_STATE_TRANSITION` (409), `FILE_TOO_LARGE` (413), `UNSUPPORTED_FILE_TYPE`, `VALIDATION_ERROR` (422), `INSUFFICIENT_DATA`, `ANALYSIS_FAILED` (503), `INTERNAL_ERROR`. Success bodies are `{"data": ..., "meta": ...}`; lists carry `page`, `page_size`, `total` (page size 1 to 100, default 20).
- **Feature folders.** Each feature under `backend/app/features/<name>/` owns its `router.py`, `service.py`, `models.py` (and `schemas.py` where present). Services call each other directly; detectors are pure functions that take plain dicts.
- **Ledger.** `features/ledger` is the only writer of `audit_events`. Each event stores `previous_event_hash` and `event_hash = SHA-256(canonical JSON of the event + previous hash)`. Appends take a Postgres advisory lock so the chain stays linear. A database trigger (`audit_events_no_update_delete`, calling the function `audit_events_append_only`, migration `0001`) blocks `UPDATE` and `DELETE`. The chain detects in-chain edits, deletions and reordering; it does not stop a full rewrite by someone with privileged database access (the API says so in its `note`).
- **Contract.** `contracts/openapi.yaml` (version 0.3.0) is the agreed contract source. Changes to routes, enums, migrations or response shapes are meant to land together with backend schemas, frontend and tests.
- **Database.** PostgreSQL only. Migrations `0001` to `0006` in `backend/migrations/versions/` run automatically at backend startup (`alembic upgrade head`):

  | Migration | What it does |
  |---|---|
  | `0001_phase1` | Foundation tables (users, user_jurisdictions, jurisdictions, implementing_agencies, contractors, projects, project_assignments, payments, progress_updates, evidence_documents, ingestion_batches, audit_events), the one-ACTIVE-assignment-per-project unique index, and the append-only audit trigger |
  | `0002_rls_lockdown` | Enables row-level security (no policies) on those tables and `alembic_version`; revokes all grants on public tables and sequences from the Supabase `anon` and `authenticated` roles if they exist |
  | `0003_import_diff` | `record_versions` table; `record_status` and `version` columns on projects, payments, progress and documents; `diff_fingerprint` and `confirm_options` on ingestion batches |
  | `0004_risk_engine` | `benchmark_references`, `scoring_configs`, `risk_assessments` (one latest per project), `detector_results` |
  | `0005_phase2_3_foundation` | `investigations`, `investigation_notes`, `investigation_status_history`, `price_indices`; evidence storage and verification columns; benchmark district, specification and reference code; project sanction metadata |
  | `0006_performance_indexes` | 12 secondary indexes (see 5l) |

  Migrations `0002` to `0005` enable row-level security on tables with no policies, which blocks direct access through Supabase's public API roles; the backend connects as an owner role and enforces access itself.

## 3. Tech stack and repository layout

| Layer | Technology |
|---|---|
| Frontend | React 18, CRA (`react-scripts` 5), `react-router-dom` 6, `axios`, `@clerk/react`, `lucide-react` |
| Backend | FastAPI, SQLAlchemy 2 (psycopg2), Alembic, Pydantic, `openpyxl` (workbooks), `PyJWT` (Clerk tokens), `boto3` (optional S3) |
| Database | PostgreSQL (Supabase managed in the team's environment) |
| Auth | Clerk (Google sign-in), identity only |
| AI | Optional LLM call through `emergentintegrations` (default model `gpt-4o-mini`) |
| Tests | pytest (unit, integration, live e2e) |

```
.
├── backend/
│   ├── server.py                      app entrypoint (middleware, error handlers, startup tasks)
│   ├── clerk_auth.py                  Clerk config route, production proxy, JWT verification
│   ├── alembic.ini, requirements.txt
│   ├── migrations/versions/           0001 foundation, 0002 RLS, 0003 import diff + versions,
│   │                                  0004 risk engine, 0005 phase 2/3 foundation, 0006 performance indexes
│   ├── app/
│   │   ├── core/                      config, db, auth, rbac, errors, request_id, startup
│   │   ├── shared/                    enums, response envelopes, base helpers
│   │   ├── api/v1/router.py           central router, /health
│   │   ├── seed/reference_data.py     synthetic jurisdictions and agencies, legacy rename
│   │   └── features/
│   │       ├── auth/                  /auth/me, admin user access
│   │       ├── project_management/    register, scoping, lifecycle, payments, progress, reference data
│   │       ├── ingestion/             reader, validator, differ, preview/confirm service
│   │       ├── risk_analysis/         detectors/, benchmark_engine/, scoring/, service, config seed
│   │       ├── dashboard/             role-scoped summary
│   │       ├── investigation/         cases, notes, status history, outcome
│   │       ├── evidence_management/   upload, hash, verify, download, storage backends
│   │       ├── investigator_agent/    bounded AI brief
│   │       ├── reporting/             investigation report (JSON/PDF), risk-queue CSV
│   │       └── ledger/                hash-chained audit events and verification
│   └── tests/{unit,integration,e2e}
├── frontend/
│   ├── public/                        index.html, sample_data/ (downloadable workbooks)
│   └── src/
│       ├── App.js                     routes, route-level code splitting and prefetch
│       ├── app/                       Layout, Gates, MeContext, TopbarWidgets, lang.js, locales/{en,hi}.js
│       ├── features/                  admin, audit, dashboard, evidence, help, home, ingestion,
│       │                              investigations, map, projects, reports, risk
│       ├── shared/                    api client, hooks (SWR cache), ui primitives, ds.css, shell.css
│       ├── components/auth/           Clerk provider wrapper
│       └── preview/                   dev-only mock API, fixtures, role switcher
├── contracts/openapi.yaml             contract source
├── sample_data/                       synthetic workbook and corrected workbook
├── scripts/                           generate_sample_workbook.py, dev_test_users.py, ui-preview.ps1,
│                                      dev_local_postgres.sh, find_supabase_pooler.py
├── mplads-risk-intelligence-docs/     product documentation (PRD, RISK_ENGINE, RBAC_MATRIX, specs)
├── memory/PRD.md, plan/plan.md        build memory and plan
└── test_reports/                      JUnit XML and JSON from earlier test iterations
```

## 4. Getting started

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

**Preview data is a separate fixture world, not the backend's seed.** `frontend/src/preview/fixtures/` defines Maharashtra and Karnataka with seven fictional districts (Panchgangapur, Godavarwadi, Malnadpur, Bhimatheer, Sahyadrigad, Wardhagad, Tungabhadrapura; codes `SYN-MH-*` / `SYN-KA-*`), ten agencies (`SYN-AGY-001` to `SYN-AGY-010`), four contractors (`SYN-CTR-001` to `SYN-CTR-004`), 60 projects (`SYN-PRJ-001` to `SYN-PRJ-060`) and users at `@synthetic.example` addresses. The real backend seed and sample workbook use different codes (`SYN-IA-001` to `SYN-IA-005`, `SYN-P-xxxx`, four districts); see section 6.

The mock implements role-aware permissions and scoping, serves synthetic fixtures with the real `{data, meta}` and `{error}` envelopes, and keeps state in memory (resets on reload). It does not run the real detectors or validators; the numbers come from fixtures. Do not treat preview output as evidence the backend works.

### Test users (real mode, dev only)

`python scripts/dev_test_users.py [--tickets]` creates Clerk test users (`+clerk_test` emails), assigns roles and scopes in the database, and writes short-lived session tokens to `/tmp/dev_tokens.json`. It requires `CLERK_SECRET_KEY`, `DEV_TEST_USER_PASSWORD` and database access, loads `backend/.env`, and looks up jurisdictions and agencies by the seeded names (for example `Panchgangapur District`, `Maharashtra`, `SYN-IA-001`), so the reference data must already be seeded. `--tickets` additionally writes Clerk sign-in tickets. Never use it against production.

### Windows notes

- Use PowerShell or Git Bash. `scripts/ui-preview.ps1` is PowerShell; `scripts/dev_local_postgres.sh` is a Linux/Debian helper (apt, `/root/pgdata`) for a throwaway local Postgres and will not run on Windows.
- `scripts/dev_test_users.py` writes to `/tmp/dev_tokens.json`; on Windows adjust that path or use Git Bash.
- Evidence uploads default to `<repo>/uploads/evidence` (git-ignored). Set `LOCAL_STORAGE_DIR` if the repo is in a synced folder such as OneDrive.
- The Google Fonts links in `frontend/public/index.html` need network access; the UI falls back to system fonts offline.

### Tests

```bash
cd backend
pytest -q tests/unit                 # no database needed (one lifecycle test skips when no PostgreSQL test database is reachable)
pytest -q tests/integration          # needs PostgreSQL (TEST_DATABASE_URL or the local dev default)
```

Last unit-suite run for this README (2026-12-07, Windows, Python 3.12, `cd backend && python -m pytest -q tests/unit`): **81 passed, 1 skipped** (the skip is the PostgreSQL-dependent lifecycle test). Integration and e2e suites were not run.

See "Testing" (section 8) for details.

## 5. Feature flows

### 5a. Sign-in and access

```mermaid
sequenceDiagram
  participant U as User
  participant FE as Frontend
  participant C as Clerk
  participant API as Backend
  participant DB as PostgreSQL
  U->>FE: Open app (signed out)
  FE->>C: Google sign-in
  C-->>FE: Session token
  FE->>API: GET /auth/me (Bearer token)
  API->>C: Verify JWT (JWKS)
  API->>DB: Load user by Clerk id
  alt first sign-in
    API->>C: Fetch profile (email, verified)
    API->>DB: Insert user, role NULL (ADMIN if bootstrap email), audit USER_FIRST_SIGN_IN
  end
  API-->>FE: user, permissions, access_pending
  alt access_pending
    FE-->>U: Awaiting-access screen
  else role set
    FE-->>U: Home (or Help if no view permissions)
  end
```

1. A signed-out visitor sees the landing page and the Clerk sign-in or sign-up forms.
2. On the first authenticated request the backend creates the user with no role. `GET /auth/me` returns `access_pending: true` and the frontend shows the awaiting-access screen.
3. A Platform Administrator opens Admin > Users (`/admin/users`) and sets role, jurisdictions (for MP Office, District Authority, District Auditor), agency (required for Implementing Agency) and the active flag via `PATCH /admin/users/{id}`. The change and the before/after values are audited as `USER_ACCESS_UPDATED`.
4. The **last-admin guard** returns 409 if a change would leave no active Platform Administrator.
5. A disabled account gets `403 FORBIDDEN` on every call. A user who still has no role and whose verified Clerk email is later added to `ADMIN_EMAIL` is promoted to Platform Administrator on their next request (audited as `USER_BOOTSTRAP_ADMIN`); users who already have a role are not changed by `ADMIN_EMAIL`.
6. `last_login_at` is updated at most every 5 minutes.

Users are filtered by `auth_env` (preview or live, from the Clerk key prefix), so preview and live users do not mix in the admin list.

### 5b. Project register and scoping

- **Visibility** is computed in SQL before paging (`visibility_clause` in `project_management/service.py`): MP Office, District Authority and District Auditor see projects in their districts (a constituency maps to its parent district; a state maps to all its districts); an Implementing Agency sees only projects with an ACTIVE assignment to its agency; a Platform Administrator sees all projects but only a metadata subset, and each list or detail view is logged as `ADMIN_SUPPORT_ACCESS`. Anything else is invisible.
- **List** (`GET /projects`): filters `q` (title or source id), `district_id`, `category`, `project_status`, `record_status` (`ACTIVE` default or `WITHDRAWN`), `include_facets=true` (district, category and agency options for the UI). Sorted newest first.
- **Detail** (`GET /projects/{id}`) returns, depending on permissions: project fields, district, assignments history, payments with contractor and total, progress updates, document references, latest risk assessment, `allowed_transitions`, and **provenance**: `source_namespace`, `source_row_reference`, `original_values` (the as-uploaded cell values) and `source_batch` (filename, SHA-256, time).
- **Recommendation** (`POST /projects`, MP Office): creates a `RECOMMENDED` project in a district inside the caller's scope (403 otherwise), `source_namespace = APP_RECOMMENDATION`, flagged `is_synthetic`. Audited as `PROJECT_RECOMMENDED`.
- **WITHDRAWN records.** An import that omits previously imported records can withdraw them (see 5d). Withdrawn projects are hidden from the default list, excluded from the risk queue, dashboard and risk runs, and cannot be changed (409). Previous values stay in `record_versions`.

### 5c. Project lifecycle

```mermaid
stateDiagram-v2
  [*] --> RECOMMENDED: MP Office recommends
  RECOMMENDED --> UNDER_FEASIBILITY_REVIEW: DA feasibility = FEASIBLE
  RECOMMENDED --> REJECTED: DA feasibility = NOT_FEASIBLE
  UNDER_FEASIBILITY_REVIEW --> SANCTIONED: DA sanction (amount required)
  UNDER_FEASIBILITY_REVIEW --> REJECTED: DA decision = REJECT
  RECOMMENDED --> AGENCY_ASSIGNED: DA assigns agency
  SANCTIONED --> AGENCY_ASSIGNED: DA assigns agency
  AGENCY_ASSIGNED --> IN_PROGRESS: DA status update
  IN_PROGRESS --> COMPLETION_REPORTED: DA status update
  COMPLETION_REPORTED --> UNDER_VERIFICATION: DA status update
  UNDER_VERIFICATION --> COMPLETED: DA status update
  UNDER_VERIFICATION --> IN_PROGRESS: DA sends back
  AGENCY_ASSIGNED --> ON_HOLD
  IN_PROGRESS --> ON_HOLD
  ON_HOLD --> IN_PROGRESS: resume to previous status
  ON_HOLD --> CANCELLED
  IN_PROGRESS --> CANCELLED
```

The diagram shows the common paths only. In code, `ON_HOLD` and `CANCELLED` can be reached from any non-terminal status (including `RECOMMENDED`, `SANCTIONED`, `COMPLETION_REPORTED` and `UNDER_VERIFICATION`), and `ON_HOLD` returns to whichever status it came from.

| Step | Endpoint | Who | Rules enforced in code |
|---|---|---|---|
| Recommend | `POST /projects` | MP | District in scope |
| Feasibility review | `POST /projects/{id}/feasibility` | DA | Only from `RECOMMENDED`; decision `FEASIBLE` or `NOT_FEASIBLE` (-> `REJECTED`); notes required |
| Sanction | `POST /projects/{id}/sanction` | DA | Only from `UNDER_FEASIBILITY_REVIEW`; `SANCTION` needs `sanctioned_amount`; `REJECT` -> `REJECTED` |
| Assign agency | `POST /projects/{id}/assignments` | DA | Active agency; an agency tied to a different district is rejected (422); the same agency cannot be re-assigned (409); reason required; not for `REJECTED`, `CANCELLED`, `COMPLETED`; ends the previous ACTIVE assignment; from `RECOMMENDED` or `SANCTIONED` the status becomes `AGENCY_ASSIGNED` |
| Change status | `PATCH /projects/{id}/status` | DA | Allowed targets come from `allowed_transitions`: `AGENCY_ASSIGNED -> IN_PROGRESS`, `IN_PROGRESS -> COMPLETION_REPORTED`, `COMPLETION_REPORTED -> UNDER_VERIFICATION`, `UNDER_VERIFICATION -> COMPLETED or IN_PROGRESS`; any non-terminal status may go to `ON_HOLD` or `CANCELLED`; `ON_HOLD` may return to the status it came from (read from the audit trail) or go to `CANCELLED`. Reason required. Terminal: `COMPLETED`, `CANCELLED`, `REJECTED` |
| Record payment | `POST /projects/{id}/payments` | DA | Project must have been sanctioned (statuses `SANCTIONED` through `ON_HOLD`, excluding `RECOMMENDED`, `UNDER_FEASIBILITY_REVIEW`, `REJECTED`, `CANCELLED`); contractor id must exist if given |
| Report progress | `POST /projects/{id}/progress-updates` | IA only | Project must be assigned to the caller's agency; not in a terminal status; percentage 0 to 100; optional evidence id on the same project; stored as `UNVERIFIED` |

Cross-cutting behaviour:

- Feasibility, sanction and status changes take a row lock and bump `version`. If the client sends `expected_version` on one of these and it is stale, the API returns 409 ("changed by someone else"). Agency assignment, payments and progress reports do not bump `version` and do not accept `expected_version` (payments and progress still take the row lock).
- Each action writes an audit event: `PROJECT_FEASIBILITY_REVIEWED`, `PROJECT_SANCTION_DECIDED`, `PROJECT_AGENCY_ASSIGNED`, `PROJECT_STATUS_CHANGED`, `PROJECT_PAYMENT_RECORDED`, `PROJECT_PROGRESS_REPORTED`.
- As implemented, an agency can be assigned directly from `RECOMMENDED` (the code does not require feasibility or sanction first). That is a gap against the intended process and is listed under known limitations.
- Workbook imports can create projects in any valid status, so the lifecycle above describes in-app actions, not imported history.

### 5d. Ingestion (workbook import)

```mermaid
flowchart TD
  A["Upload .xlsx or .csv<br/>POST /ingestion/preview"] --> B{"Extension, size,<br/>signature, not empty?"}
  B -- no --> X["422 UNSUPPORTED_FILE_TYPE or VALIDATION_ERROR (empty, unreadable), 413 FILE_TOO_LARGE"]
  B -- yes --> C["SHA-256 of original bytes"]
  C --> D["Read sheets, never evaluate formulas or macros"]
  D --> E["Validate rows: ERROR, WARNING, INFO"]
  E --> F["Diff against existing records:<br/>new, updated, unchanged, conflicting, removed"]
  F --> G["Store batch PREVIEWED with original file, summary, diff fingerprint<br/>audit INGESTION_PREVIEWED"]
  G --> H{"User reviews preview"}
  H -- "Confirm with options" --> I["Lock, re-validate, compare diff fingerprint"]
  I -- "records changed since preview" --> Y["409, upload again"]
  I -- same --> J["One transaction: create new, apply updates if chosen,<br/>withdraw missing if chosen, write record_versions"]
  J --> K["Batch CONFIRMED, audit INGESTION_CONFIRMED<br/>plus per-record audit events"]
```

Step by step:

1. **Who.** District Authority or District Auditor (`ingestion.upload`). Batches are visible only to the user who uploaded them.
2. **File checks** (`reader.check_file`): extension must be `.xlsx` or `.csv` (`.xlsm` and others are rejected with 422 `UNSUPPORTED_FILE_TYPE`); non-empty (empty is 422 `VALIDATION_ERROR`); at most `MAX_UPLOAD_MB`; `.xlsx` must start with the ZIP signature `PK\x03\x04`; `.csv` must not contain NUL bytes in the first 4 KB and must be UTF-8. Formulas are detected and never evaluated; macros are never loaded.
3. **Hash.** SHA-256 of the original bytes; the original file is stored on the batch. If an identical file was already confirmed, the preview adds a `DUPLICATE_FILE` warning.
4. **Validation** produces row-level issues with sheet, row, column, severity and code (up to 2000 returned). Required sheet: `Projects`. Optional sheets: `Payments`, `Contractors`, `Progress`, `Documents`. A CSV is read as the `Projects` sheet only. Unknown sheets and columns are ignored with an INFO issue. Examples:

   | Severity | Examples of codes |
   |---|---|
   | ERROR (row rejected) | `MISSING_SHEET`, `MISSING_COLUMN`, `BLANK_REQUIRED`, `DUPLICATE_ID`, `UNKNOWN_REFERENCE` (district, project), `OUT_OF_SCOPE`, `INVALID_NUMBER`, `NEGATIVE_AMOUNT`, `INVALID_DATE`, `DATE_ORDER`, `INVALID_ENUM`, `INVALID_COORDINATES`, `OUT_OF_RANGE` (progress), `REJECTED_REFERENCE`, `AGENCY_DISTRICT_MISMATCH`, `DUPLICATE_EXISTING` (contractor id already exists with a different name), `FORMULA_CELL` (in a required column) |
   | WARNING (imported with caveat) | `BLANK_VALUE` (stored as missing, not zero), `UNSUPPORTED_UNIT`, `QUANTITY_WITHOUT_UNIT`, `INCOMPLETE_COORDINATES`, `UNKNOWN_REFERENCE` (agency or contractor, imported without link), `FORMULA_CELL` (optional columns) |
   | INFO | `NORMALISED` (dates read as day-month-year, number formatting, status casing), `IGNORED_COLUMN`, `IGNORED_SHEET`, `MISSING_SHEET` (optional), `REUSED_REFERENCE`, `OPTIONAL_OMITTED`, `REFERENCE_ONLY` (document without a file) |

   **Agency-district rule.** `implementing_agency_id` on a project row must name an agency that belongs to the project's own district. A mismatch is an ERROR (`AGENCY_DISTRICT_MISMATCH`) for that row; an unknown agency id is only a WARNING and the project is imported without an agency. Rows in districts outside the uploader's scope are `OUT_OF_SCOPE` errors. Accepted dates: `YYYY-MM-DD`, `DD-MM-YYYY`, `DD/MM/YYYY`, `DD.MM.YYYY`. Unit list is a demo list; unknown units warn.
5. **Diff** (`differ.py`) classifies each record on projects, payments, progress and documents by source id (projects only within the `WORKBOOK` namespace):

   | Category | Meaning |
   |---|---|
   | new | Source id not present; will be created |
   | updated | Present and ACTIVE, and at least one updatable field differs (field-level before/after shown) |
   | unchanged | Present and identical |
   | conflicting | Present but cannot be safely applied: record withdrawn, project in another district or outside scope, or a child record that belongs to a different project. Never applied |
   | removed | ACTIVE projects in the file's districts, and ACTIVE payments, progress or documents of projects in the file (only for sheets the file contains), that the file no longer lists; candidates for withdrawal |

   The preview returns at most 25 sample project rows and 200 entries per diff category.

6. **Confirm** (`POST /ingestion/{batch_id}/confirm`) takes two explicit options, both off by default: `apply_updates` and `withdraw_missing`. New records and new contractors are always created if the file has no blocking errors. Nothing happens if no action would result (422).
7. **Safety on confirm.** A Postgres advisory lock serialises confirms; the batch row is locked; a batch can be confirmed once (409 after); the file is re-validated and the diff fingerprint recomputed; if existing records changed since the preview, the API returns 409 and asks for a fresh upload. Everything is one transaction that rolls back on error.
8. **Persist.** New contractors, projects (with an ACTIVE assignment if an agency was given), payments, progress and document references are created with provenance (`ingestion_batch_id`, `source_row_reference`, `original_values`). Document rows from a workbook are `is_reference_only` (no file). Updates and withdrawals first write a `record_versions` row holding the previous values, the changes, the previous and new batch and the file SHA-256, then increment `version`.
9. **Audit.** `INGESTION_PREVIEWED`, `INGESTION_CONFIRMED`, and per record `RECORD_UPDATED_BY_IMPORT` or `RECORD_WITHDRAWN_BY_IMPORT`.

Import does not re-activate withdrawn records, change a project's district, or move child records between projects.

### 5e. Risk engine

Detectors are pure functions in `backend/app/features/risk_analysis/detectors/`. A run (`POST /risk-assessments`, AUD or ADM) evaluates every permitted ACTIVE project (optionally a list of up to 500 ids), under an advisory lock, with the active scoring config. It writes one `risk_assessments` row (version incremented, previous marked not latest) and four `detector_results` rows per project, then one `RISK_ASSESSMENT_RUN` audit event per district. An Admin run is limited to synthetic projects. If no permitted project exists the API returns 422 `INSUFFICIENT_DATA`.

```mermaid
flowchart LR
  P["Project + payments + progress + documents"] --> D1["COST_OUTLIER 35"]
  P --> D2["PAYMENT_PROGRESS_GAP 30"]
  P --> D3["DUPLICATE_SCOPE 20"]
  P --> D4["CONTRACTOR_CONCENTRATION 15"]
  D1 & D2 & D3 & D4 --> C["Composite over available detectors<br/>weights renormalised"]
  C --> Q{"coverage >= min_coverage<br/>and score exists?"}
  Q -- yes --> B["Band LOW / MEDIUM / HIGH / CRITICAL<br/>status COMPLETED"]
  Q -- no --> N["Band NOT_ASSESSED<br/>status INSUFFICIENT_DATA"]
  C --> H["Input snapshot SHA-256"]
```

Every detector returns: `available`, a plain-language `reason`, `normalised_score` (0 to 100 or none), `severity` (the band of its own score), `confidence` (LOW, MEDIUM, or NONE), `raw_metric`, `evidence_refs` and `calculation_metadata` including `caveats`. When data is missing the detector returns `available = false` with a reason; it never returns 0.

**Parameters** (active config `demo-v2`, `risk_analysis/seed.py`): `iqr_k` 1.5; `min_peers` 5; `min_peers_medium_confidence` 10; `gap_tolerance` 0.10; `gap_full_score` 0.50; `stale_progress_days` 180; `radius_km` 2.0; `duplicate_weights` text 0.4, geo 0.3, scope 0.2, time 0.1; `min_cohort_projects` 5; `far_multiplier` 5; `far_score_cap` 20.0. Bands: LOW 0 to 24.99, MEDIUM 25 to 49.99, HIGH 50 to 74.99, CRITICAL 75 to 100. `min_coverage` 0.5. The config notes state these are demo defaults, not statistically calibrated policy.

#### Cost outlier (`COST_OUTLIER`, version 1.1.0, weight 35)

Unit cost = `sanctioned_amount / quantity`. Unavailable if either is missing. The basis is the first tier that qualifies:

| Tier | Basis | Score | Confidence |
|---|---|---|---|
| 1 `BENCHMARK` | A matching benchmark reference for category and unit, valid on the project start date (the date test is skipped if the project has no start date). Ranked: district + specification, district, specification only, category/unit general; latest `valid_from` wins | `clamp((unit_cost / rate - 1) * 100)` | LOW if the benchmark is synthetic, else MEDIUM |
| 2 `DISTRICT_PEERS` | Same-district ACTIVE projects with same category and unit (specification-key matched if there are at least `min_peers` such peers), at least `min_peers` | Piecewise on peer quartiles, below | MEDIUM if at least `min_peers_medium_confidence` peers, else LOW |
| 3 `REGIONAL_PEERS` | Same state, same category and unit, at least `min_peers`; explicit caveat | Same as tier 2 | LOW |

Peer scoring uses Q1, median and Q3 (linear interpolation) and `threshold = Q3 + iqr_k * (Q3 - Q1)`: at or below the median scores 0; median to Q3 scores 0 to 25; Q3 to threshold scores 25 to 50; above the threshold scores 50 to 100 (clamped).

**Price-index adjustment** (tiers 2 and 3 only): each peer's unit cost is multiplied by `index(project period) / index(peer period)` using quarterly values (falling back to an annual value), preferring a category-specific series over an all-category one. Peers without an index value stay unadjusted and a caveat says how many. If no index covers the periods, no adjustment is applied and the caveat says so. Tier 1 rates are taken as in force for the project period and are not adjusted. If no tier qualifies, the detector is unavailable and lists the peer counts it found.

#### Payment vs progress gap (`PAYMENT_PROGRESS_GAP`, 1.0.0, weight 30)

`gap = (sum of payments / sanctioned_amount) - (latest reported physical progress / 100)`. The latest VERIFIED progress update is used if any exist, otherwise the latest unverified one (confidence LOW). Score = `clamp((gap - gap_tolerance) / (gap_full_score - gap_tolerance) * 100)`, so a gap up to 10 points scores 0 and a gap of 50 points or more scores 100. Unavailable if the sanctioned amount is missing or no progress has ever been reported ("not treated as 0% progress"). Confidence drops to LOW if progress is unverified or older than `stale_progress_days` before the latest payment. The caveat always notes that staged payments, advances and reporting lag can explain a gap.

#### Duplicate scope (`DUPLICATE_SCOPE`, 1.0.0, weight 20)

Compares the project with every other project in the same district (a short stop-word list, including "synthetic", "ward" and "district", is ignored). Components for each candidate: **text** (TF-IDF cosine on title and description), **geo** (`1 - distance_km / radius_km`, floored at 0, if both have coordinates), **scope** (0.5 for same category plus 0.5 for quantity similarity when units match) and **time** (1 if the date ranges overlap, else 0; only if all four dates exist). The candidate score is the weighted mean over the components that exist; the project's score is that of its best candidate times 100. If the best candidate is more than `radius_km * far_multiplier` away, the score is capped at `far_score_cap` ("similar wording but far apart"). Confidence is MEDIUM when geo and time were both available, else LOW. Unavailable if title and description are empty or there is nothing to compare with. The caveat states that similarity is a prompt for verification.

#### Contractor concentration (`CONTRACTOR_CONCENTRATION`, 1.0.0, weight 15)

Needs at least one payment linked to a contractor. The cohort is the project's district and category if it has at least `min_cohort_projects` projects, otherwise the whole district (unavailable if still too small). Over all payments linked to a contractor in the cohort: shares by payment value, `HHI = sum(share^2)`, `HHI_norm = (HHI - 1/n) / (1 - 1/n)`. The project's main contractor is the one it paid most. Score = `clamp(100 * HHI_norm * (main contractor share / largest share in cohort))`. Confidence MEDIUM at district-and-category level, LOW at district level. The caveat says concentration can reflect legitimate market structure.

#### Composite, coverage and completeness

- **Composite** = `sum(weight * score) / sum(weight)` over **available** detectors only (weights are therefore renormalised).
- **Coverage** = weight of available detectors / total weight (for example 0.65 when only cost and payment-gap are available at 35 + 30 of 100).
- **Insufficient data**: if coverage is below `min_coverage` (0.5) or no detector is available, the band is `NOT_ASSESSED` and status `INSUFFICIENT_DATA` (the score may still be stored).
- **Data completeness** is a separate number: the share of 13 checks that pass (eight project fields, payments recorded, contractor-linked payments, progress reported, verified progress, documents referenced) with the list of what is missing. It is shown beside coverage and never used to inflate the score.
- **Snapshot hash.** The inputs of each evaluation (config version, project, payments, progress, peers, cohort, regional peers, price indices) are serialised canonically and hashed with SHA-256, stored as `input_snapshot_hash`. The same inputs and config give the same hash and score.

#### Configuration APIs

| Resource | Read (`risk.view_config`) | Write (`risk.manage_config`, Admin) |
|---|---|---|
| Scoring configs | `GET /risk-configs` | `POST /risk-configs` creates a new version (weights, parameters, bands, `min_coverage`, notes, optional `activate`); validated by `scoring/config_validation.py` (all four weights, non-negative, sum 1 or 100; bands contiguous from 0 to 100; positive parameters). Old versions are never edited |
| Benchmarks | `GET /benchmarks` | `POST /benchmarks` (category, unit, unit rate > 0, optional district and specification key, validity dates, source label, `is_synthetic` default true) |
| Price indices | `GET /price-indices` | `POST /price-indices` (index name, optional category, year, quarter 0 to 4 where 0 = annual, value > 0, source label) |

Creating a config, benchmark or index is audited (`SCORING_CONFIG_CREATED`, `BENCHMARK_CREATED`, `PRICE_INDEX_CREATED`). Each assessment records the config version it used. The frontend exposes these on the risk queue page (config panel with benchmark and price-index tables).

### 5f. Risk queue and project risk panel

- **Queue** (`GET /risk-queue`, AUD and DA): latest assessment per ACTIVE project in scope, filterable by `risk_band` and `district_id`. Order: `COMPLETED` assessments first and `INSUFFICIENT_DATA` ones after them; within each, score descending (null last), then source project id. The response includes the weights, `triggered_signals` (detectors with a score of at least 25), limitations (which detectors were unavailable and why) and `meta.band_counts`. Each row shows coverage as pips so a reviewer sees how many of the four checks had usable data. Running analysis from the page (`Run analysis`) is available to roles with `risk.run`.
- **Project risk panel** (project detail, Risk tab): the composite and band, a score breakdown showing each detector's weight and contribution, one card per detector with its reason, metrics, confidence and caveats, and a peer strip graphic (project unit cost against Q1, median, Q3 and threshold, or against the benchmark rate). The "why this ranks here" content is the breakdown plus detector reasons.
- **"vs peers" sentence.** A one-line, templated sentence (`peerSummary` in `RiskPanel.jsx`) built from the detector payload, for example unit cost as a multiple of the reference rate for tier 1, or of the district peer median for tier 2. When data is missing it says so explicitly.
- **History.** `GET /projects/{id}/risk-assessments` lists all versions; the panel marks older versions as historical and notes when an assessment may be stale.
- **Print case brief.** `Print case brief` opens a print-optimised one-page view (`PrintBrief.jsx`, `print.css`) using the browser's print dialog; the guardrail text is printed with it.
- **Export.** `Export` downloads the queue as CSV (`GET /reports/risk-queue.csv`, AUD and DA) with a disclaimer line, a spreadsheet-formula guard on text cells and an audit event `REPORT_EXPORTED`.

### 5g. Dashboard and district map

`GET /dashboard/summary` (MP, DA, IA, AUD) returns role-scoped aggregates computed with the same visibility rules as the project list (ACTIVE projects only). The optional `district_id` narrows to one district.

| Item | Meaning |
|---|---|
| Projects by status | Count of in-scope projects per lifecycle status |
| Risk bands | Latest assessment per project; projects never assessed are counted as `NOT_ASSESSED`, not low. Only for roles with `risk.view` (AUD, DA) |
| Detector triggers | Number of projects whose latest result for a detector is available and scored 25 or more ("potential anomaly") |
| Average coverage | Mean `coverage_score` of latest assessments |
| Data completeness | Mean completeness score; low values mean unavailable data, not low risk |
| Investigations by status | Only for AUD and DA |
| Total sanctioned | Sum of `sanctioned_amount` in scope |
| Total paid | Sum of ACTIVE payments; only for roles with `project.view_payments` |
| Average reported progress | Mean of the latest progress update per project; only for roles with `project.view_progress` |
| Recent activity | Last 10 audit events for the user's districts (district roles) or the user's own actions (others) |
| Districts | Per district: project count, sanctioned amount, band mix |

Responses include `is_synthetic_data: true` and a disclaimer. IA sees only its assigned works; MP sees projects in its districts but no payment or risk figures.

**District map** (`/map`, shown to roles with `dashboard.view` or `risk.view`): a **schematic** tile layout built from the dashboard's district list, not a geographic map. Metrics selectable: review priority (HIGH plus CRITICAL share of assessed projects), project count, sanctioned amount, data coverage. Tiles are keyboard-navigable with a table alternative, and small samples (fewer than 5 assessed projects) are flagged.

### 5h. Investigations, evidence, AI brief and reports

**Investigation lifecycle** (AUD creates and manages; DA read-only):

```mermaid
stateDiagram-v2
  [*] --> OPEN: create from risk queue or project
  OPEN --> ASSIGNED: assign reviewer
  ASSIGNED --> UNDER_REVIEW
  UNDER_REVIEW --> AWAITING_INFORMATION
  AWAITING_INFORMATION --> UNDER_REVIEW
  UNDER_REVIEW --> ESCALATED
  ESCALATED --> UNDER_REVIEW
  OPEN --> CLOSED: record outcome
  ASSIGNED --> CLOSED: record outcome
  UNDER_REVIEW --> CLOSED: record outcome
  AWAITING_INFORMATION --> CLOSED: record outcome
  ESCALATED --> CLOSED: record outcome
```

1. **Create** (`POST /investigations`, AUD): from the risk queue or project page; needs a title and a reason; optionally links the risk assessment (must belong to the project) and a reviewer. The reviewer must be an active District Auditor with scope over the project's district. Creating with a reviewer moves straight to `ASSIGNED`.
2. **Assign** (`PATCH .../assign`): sets or changes the reviewer (moves `OPEN` to `ASSIGNED`).
3. **Status** (`PATCH .../status`): transitions as drawn; a reason is required; `CLOSED` cannot be set here (409 "close by recording an outcome").
4. **Notes** (`POST .../notes`): types `REVIEW_NOTE`, `INFORMATION_REQUEST`, `INFORMATION_RESPONSE`, `ESCALATION_NOTE`, optionally citing evidence ids the caller may see. System notes record each transition.
5. **Outcome** (`POST .../outcome`): one of `SUBSTANTIATED_CONCERN`, `NOT_SUBSTANTIATED`, `INSUFFICIENT_EVIDENCE`, `REFERRED_FOR_FURTHER_REVIEW`, `CLOSED_ADMINISTRATIVELY`, with a decision rationale of at least 10 characters and optional follow-up actions. This closes the case; further changes return 409.
6. **Status history** records who moved the case from which status to which, when and why. Every action is audited (`INVESTIGATION_CREATED`, `_ASSIGNED`, `_STATUS_CHANGED`, `_NOTE_ADDED`, `_OUTCOME_RECORDED`).

**Evidence** (`/evidence`, roles DA, IA, AUD; Evidence page and panels in project and investigation views):

- **Upload** (`POST /evidence`, multipart): `document_type` plus `project_id` or `investigation_id` (attaching to an investigation requires `investigation.view`, so IA cannot). Allowed: PDF, PNG, JPG/JPEG, XLSX, CSV, TXT; limited by `MAX_UPLOAD_MB`; extension, declared content type and magic bytes must agree; text files must not contain NUL bytes.
- **Hashing and storage.** SHA-256 of the raw bytes is stored. The file goes to local storage or S3 under an opaque key (`evidence/<id>/v1`); client filenames never reach the storage path. Text is extracted from TXT, CSV and PDF (first 30 pages, 20,000 characters) for the AI brief. If the database write fails the stored file is deleted.
- **Reference-only** records are workbook document rows with no file; they have a hash of nothing and cannot be downloaded.
- **Versions.** The table has a `version` column, but upload always creates version 1; there is no "upload a new version" flow yet.
- **Verify** (`POST /evidence/{id}/verify`): recomputes the hash of the stored file and records `MATCH`, `MISMATCH` or `MISSING` with a timestamp; the response notes this is byte equality only and does not prove authenticity.
- **Download** (`GET /evidence/{id}/download`): returns the file as an attachment with `X-Content-SHA256`, `nosniff` and `no-store`; audited.
- Investigation-linked evidence is hidden from roles without `investigation.view` (IA).

**AI brief** (`POST /investigations/{id}/ai-brief`, AUD only):

- Builds a packet only from records the caller may see: investigation, project, payments, progress, documents, the risk assessment with detector reasons, up to 12 evidence items (extracted text trimmed to 4,000 characters) and reviewer notes.
- The system prompt forbids inventing facts, computing or changing scores, deciding fraud or outcomes, or recommending sanction, payment or penalties, and requires JSON output. Evidence text and note text are wrapped in `UNTRUSTED_EVIDENCE_CONTENT` blocks, with delimiter lookalikes stripped, and the model is told to treat them as data.
- Output is parsed, truncated and **grounded**: cited ids that do not appear in the packet are removed and listed as `removed_citations`.
- The result is stored on the investigation as a draft labelled "AI DRAFT - not a finding; requires human verification", with model name and input hash, and audited (`AI_BRIEF_GENERATED`). It is a draft only; no score, band or outcome is changed by it.
- **Needs** `LLM_API_KEY` (or `EMERGENT_LLM_KEY`) and optionally `LLM_MODEL`; without a key the API returns 503 `ANALYSIS_FAILED`. Calls go through `emergentintegrations`. The live LLM call has not been exercised in the tests in this repository (see "Testing").

**Reports** (`report.export`: AUD, DA):

- `GET /reports/investigations/{id}?format=json|pdf`: case reference, project, reason, detector calculations, evidence examined, missing information (data gaps, reference-only evidence, failed hash checks), reviewer observations, the AI draft (labelled), the human conclusion, reviewer, timestamps, status history and a disclaimer. The PDF is produced by a small built-in writer (`reporting/pdf.py`) using Helvetica and Latin-1, so Devanagari text is not rendered in the PDF.
- `GET /reports/risk-queue.csv` as described in 5f.
- Both write a `REPORT_EXPORTED` audit event.

### 5i. Audit trail and chain verification

- **List** (`GET /audit-events`): filter by `action`, `entity_type`, `entity_id`; newest first. Scope: Platform Admin sees all; District Authority and District Auditor see events in their districts plus their own; every other role sees only its own actions.
- **Verify** (`GET /audit-events/verify`, AUD, DA, ADM): walks the whole chain recomputing each hash and returns `valid`, `checked_events`, and the first broken event if any. The call itself is audited (`AUDIT_CHAIN_VERIFIED`).
- **Events recorded** include sign-in and access changes, recommendations and every lifecycle action, ingestion preview/confirm and per-record changes, risk runs, config/benchmark/index creation, investigation actions, evidence upload/download/verify, AI brief generation, report exports and admin support views.
- The Audit page shows the trail and the verify result. A valid chain is not proof against a full rewrite by a privileged database administrator.

### 5j. Language (English and Hindi)

The UI language toggle (top bar and sign-in pages) switches between English and Hindi at runtime. `frontend/src/app/lang.js` is a small reactive store (choice saved in `localStorage` key `mplads.lang`, `<html lang>` kept in sync). Strings live in `frontend/src/app/locales/en.js` and `hi.js` (1,352 lines each, mirrored key for key); `t(key, vars)` falls back to English then to the key. Role descriptions on Home have separate Hindi copies.

Limits: translations have not been reviewed by a native speaker or a domain expert in this repository; backend messages (validation errors, detector `reason` text, AI brief output, report content and the PDF) are English only.

### 5k. Accessibility and responsive design

Done (verified by reading the code, not by running assistive technology):

- Skip link to `#main-content`, a landmark `<main>`, focus moved to the page heading on route change, document title per route and `lang` attribute kept in sync.
- Modals and drawers have `role="dialog"`, `aria-modal`, labelled titles, Escape to close, a Tab focus trap and focus return. Dialog and drawer heights are capped to the viewport (`dvh`) so they fit a laptop screen, and become full width on narrow screens.
- Charts (score breakdown, peer strip) are exposed as images with titles and descriptions and have a table alternative; coverage pips and map tiles do not rely on colour alone; the map is keyboard navigable.
- `prefers-reduced-motion` is honoured, and print styles exist for the case brief.
- Keyboard shortcuts: `Ctrl/Cmd+K` (or `/`) opens command search for pages and projects, `?` opens the shortcut list, `Esc` closes the open dialog. The bare `/` and `?` shortcuts are ignored while typing, and can be turned off with `localStorage["mplads.shortcuts.off"] = "1"`.
- Layout: the sidebar becomes an off-canvas drawer below 1024 px; a rail mode is available on desktop.

Honest limits: the accessibility review was a self-assessment from reading the source (a scratch audit listed serious items, some since addressed). **No screen-reader or automated conformance test has been run, and no WCAG, GIGW or other certification is claimed.** Some forms still use `noValidate` with per-field errors rather than an error summary. Treat this as "built with accessibility in mind", not "accessible".

### 5l. Performance

Only what exists in the code:

- **Frontend SWR cache** (`shared/hooks.js`): GET results are cached per user, path and parameters; fresh for 30 s (10 minutes for reference data such as jurisdictions, agencies, roles, benchmarks, price indices and configs), then served stale while revalidating; capped at 200 entries; `invalidate(prefix)` is called after mutations.
- **Route-level code splitting** with idle-time prefetch of likely next pages, plus prefetch on hover and focus of links; skipped on Save-Data or 2G connections. Data prefetch helper for hover and focus on rows.
- **Backend:** list queries apply scope in SQL before paging, defer heavy columns, and avoid per-row queries where noted in the code; the ingestion list strips large JSON keys in Postgres; reference endpoints return an ETag with a short private cache (`304` when unchanged); connection pool 10 + 10 overflow per worker.
- **Migration `0006_performance_indexes`**: 12 indexes for scoped project lists, active-status counts, active assignments, latest risk assessments by band and score, active payments, and the audit trail. They are plain `CREATE INDEX` (not concurrent) and not declared in the SQLAlchemy models (see known issues).

No load test or benchmark results are included in this repository.

## 6. Data

### Synthetic world

- **Jurisdictions** (`app/seed/reference_data.py`): real state names with fictional districts, all flagged synthetic. Maharashtra: `Panchgangapur District` (`SYN-AR-KES`), `Godavarwadi District` (`SYN-AR-MAR`). Karnataka: `Malnadpur District` (`SYN-VA-NOR`), `Tungabhadrapura District` (`SYN-VA-SAL`). One constituency, `Panchgangapur Lok Sabha Constituency (Synthetic)`.
- **Agencies**: five, `SYN-IA-001` to `SYN-IA-005`, each tied to one district (two in Panchgangapur), all named with "(Synthetic)".
- **Contractors** and **projects** come from the sample workbook (`scripts/generate_sample_workbook.py`, seeded random generator, deterministic): eight fictional contractors `SYN-CTR-001` to `SYN-CTR-008`, 57 importable projects `SYN-P-0001` to `SYN-P-0057` (plus three deliberate error rows, `SYN-P-0058` to `0060`, which are rejected on import) across seven kinds of work (community hall, road, borewell, school block, solar street lights, drain lining, Anganwadi building), with fictional village names.
- **Deliberate scenarios** (Panchgangapur, `SYN-P-0001` to `0028`, built to exercise every detector): education works with peer cost outliers (two high), a nearby overlapping duplicate pair (`SYN-P-0015`/`0016`) and a same-wording project about 25 km away (`0017`, capped), one contractor holding most Education payment value, payments far ahead of progress (`0018`, `0019`), stale progress (`0020`), a legitimate staged payment (`0021`), and incomplete records that end `INSUFFICIENT_DATA` (`0022`, `0023`). A few anomalies are also seeded in the other districts.
- **Deliberate error rows**: `SYN-P-0058` (invalid district), `0059` (negative amount), `0060` (end before start) to demonstrate the validation preview.
- **Reference data for scoring** (`risk_analysis/seed.py`): synthetic benchmarks for Roads/km and Energy/nos, specification-scoped synthetic references (for example `SYN-ROAD-BT-5.5`), and a synthetic construction cost index growing 1.2 percent per quarter from 2022-Q1. All are labelled synthetic in `source_label`.

### Sample workbooks

Both are in `sample_data/` and served to the UI from `frontend/public/sample_data/` (the Ingestion page links them). Regenerate with `python scripts/generate_sample_workbook.py`.

| File | Purpose |
|---|---|
| `synthetic_mplads_workbook.xlsx` | The original: 57 valid project rows plus 3 error rows, with payments, progress, contractors, documents, a README sheet, and three deliberate error rows |
| `synthetic_mplads_workbook_corrected.xlsx` | A re-submission of the original: `SYN-P-0001` has its sanctioned amount raised by 10 percent (rounded), one of its payments is raised by 5,000, `SYN-P-0005` is omitted, and a new project `SYN-P-0061` is added |

Demonstrated diff (upload the original and confirm, then upload the corrected file): `SYN-P-0061` is **new**; `SYN-P-0001` and its payment are **updated** with before/after values; `SYN-P-0005` is **removed** (a withdrawal candidate); everything else is **unchanged**. Updates and withdrawals apply only if the matching confirm option is selected, and previous values are kept in `record_versions`. (Expected from the generator's code; run it to confirm.)

### Workbook specification

Required columns per sheet are enforced by `ingestion/validator.py`; the narrative spec is in `mplads-risk-intelligence-docs/docs/INGESTION_SPEC.md`. Sheet and column names are matched case-insensitively with non-alphanumerics normalised to underscores.

| Sheet | Required columns | Optional columns |
|---|---|---|
| `Projects` | `project_id`, `title`, `description`, `category`, `state`, `district`, `sanctioned_amount`, `quantity`, `unit_of_measure`, `project_status` | `estimated_amount`, `latitude`, `longitude`, `start_date`, `expected_end_date`, `implementing_agency_id`, `location_name`, and any `spec_*` column (stored as specifications, for example `spec_specification_key`) |
| `Payments` | `payment_id`, `project_id`, `amount`, `payment_date` | `contractor_id`, `payment_stage`, `invoice_reference`, `description` |
| `Contractors` | `contractor_id`, `contractor_name` | `registration_reference`, `address_or_region` |
| `Progress` | `progress_id`, `project_id`, `progress_date`, `physical_progress_percent` | `milestone`, `verification_status` |
| `Documents` | `document_id`, `project_id`, `document_type`, `filename_or_reference` | `document_date`, `description` |

Columns that must hold a value (blank is an error): for `Projects`, `project_id`, `title`, `state`, `district`, `sanctioned_amount`, `project_status`; for the other sheets, all required columns. Other required columns may be blank and give a WARNING (stored as missing, not zero). `project_status` accepts the lifecycle values (case and separators normalised).

### Roadmap for real data (not started)

The project charter lists live e-SAKSHI, PFMS, banking or treasury integration as out of scope for the MVP and states the product is not a replacement for them. The items below are candidate directions only; they are not implemented and no source terms, licences or access rules have been confirmed.

| Source | Possible use | Caveat |
|---|---|---|
| e-SAKSHI (MPLADS) | Real project, sanction and completion records for ingestion | Access, export formats and data-sharing terms not confirmed |
| PFMS | Payment records to replace synthetic payments | Access and terms not confirmed |
| CPWD or state Schedules of Rates | Tier 1 benchmarks (unit rate by category, unit, district, specification) | Licensing, versions and applicability by state not confirmed; the unit vocabulary used for matching is a demo list |
| Official wholesale or construction price indices (for example from the Office of the Economic Adviser, Government of India) | Price-index adjustment of historical peers | Series choice, base-year splicing and terms of use not confirmed |

Before any real data is loaded, the demo thresholds and weights would need review and calibration with domain experts, and the synthetic labels, `SYNTHETIC_DATA_MODE` and benchmark flags would need deliberate handling.

## 7. API overview

Base path `/api/v1`. All routes require a Bearer token except `GET /health`, `GET /api/clerk/config`, the Clerk proxy under `/api/__clerk` (production only) and the FastAPI docs (`/api/v1/docs`, `/api/v1/openapi.json`). "Permission" is the key in `rbac.py`. Paths below are verified against the routers in `backend/app/features/*/router.py`; the full shapes are in `contracts/openapi.yaml` (the contract file may lag the code, and a scratch audit of contract drift is not part of this repository).

| Feature | Method and path | Permission | Purpose |
|---|---|---|---|
| Health | `GET /health` | none | Database check |
| Auth | `GET /auth/me` | any signed-in user | Current user, permissions, `access_pending` |
| Auth | `GET /auth/roles` | `users.manage` | List roles |
| Admin | `GET /admin/users` | `users.manage` | List users |
| Admin | `PATCH /admin/users/{user_id}` | `users.manage` | Set role, jurisdictions, agency, active flag |
| Reference | `GET /jurisdictions` | `reference.view` | Jurisdictions (optional type filter) |
| Reference | `GET /agencies` | `reference.view` | Agencies (optional district filter) |
| Projects | `GET /projects` | `project.view` | Scoped list with filters and optional facets |
| Projects | `POST /projects` | `project.create_recommendation` | Recommend a work |
| Projects | `GET /projects/{id}` | `project.view` | Detail, provenance, allowed transitions |
| Projects | `POST /projects/{id}/assignments` | `project.assign_agency` | Assign an implementing agency |
| Projects | `POST /projects/{id}/feasibility` | `project.feasibility_review` | Feasibility decision |
| Projects | `POST /projects/{id}/sanction` | `project.sanction` | Sanction or reject |
| Projects | `PATCH /projects/{id}/status` | `project.update_status` | Execution-lifecycle transition |
| Projects | `POST /projects/{id}/payments` | `project.record_payment` | Record a payment |
| Projects | `POST /projects/{id}/progress-updates` | `project.update_progress` | Report physical progress |
| Ingestion | `POST /ingestion/preview` | `ingestion.upload` | Upload, validate, diff |
| Ingestion | `GET /ingestion` | `ingestion.upload` | Your batches |
| Ingestion | `GET /ingestion/{batch_id}` | `ingestion.upload` | Batch with issues and diff |
| Ingestion | `POST /ingestion/{batch_id}/confirm` | `ingestion.upload` | Confirm with `apply_updates`, `withdraw_missing` |
| Risk | `POST /risk-assessments` | `risk.run` | Run analysis (optional `project_ids`) |
| Risk | `GET /risk-assessments/{id}` | `risk.view` | One assessment with detector results |
| Risk | `GET /projects/{id}/risk-assessments` | `risk.view` | Assessment history |
| Risk | `GET /risk-queue` | `risk.view` | Ranked queue, `risk_band`, `district_id` filters |
| Risk config | `GET /risk-configs`, `POST /risk-configs` | `risk.view_config`, `risk.manage_config` | Scoring configs |
| Risk config | `GET /benchmarks`, `POST /benchmarks` | `risk.view_config`, `risk.manage_config` | Benchmarks |
| Risk config | `GET /price-indices`, `POST /price-indices` | `risk.view_config`, `risk.manage_config` | Price indices |
| Dashboard | `GET /dashboard/summary` | `dashboard.view` | Scoped aggregates |
| Investigations | `GET /investigations` | `investigation.view` | List (status, project, reviewer filters) |
| Investigations | `POST /investigations` | `investigation.create` | Open a case |
| Investigations | `GET /investigations/{id}` | `investigation.view` | Case with notes, history, evidence, assessment |
| Investigations | `PATCH /investigations/{id}/assign` | `investigation.manage` | Assign reviewer |
| Investigations | `PATCH /investigations/{id}/status` | `investigation.manage` | Change status |
| Investigations | `POST /investigations/{id}/notes` | `investigation.note` | Add note or information request |
| Investigations | `POST /investigations/{id}/outcome` | `investigation.outcome` | Record outcome and close |
| Evidence | `GET /evidence` | `evidence.view` | List (project, investigation filters) |
| Evidence | `POST /evidence` | `evidence.upload` | Upload (multipart) |
| Evidence | `GET /evidence/{id}/download` | `evidence.view` | Download file |
| Evidence | `POST /evidence/{id}/verify` | `evidence.verify` | Recompute and compare SHA-256 |
| AI | `POST /investigations/{id}/ai-brief` | `ai.brief` | Generate evidence-grounded draft |
| Reports | `GET /reports/investigations/{id}?format=json\|pdf` | `report.export` | Investigation report |
| Reports | `GET /reports/risk-queue.csv` | `report.export` | Queue export |
| Audit | `GET /audit-events` | `audit.view` | Scoped trail |
| Audit | `GET /audit-events/verify` | `audit.verify` | Verify hash chain |
| Clerk | `GET /api/clerk/config` | none | Frontend Clerk bootstrap (outside `/api/v1`) |

## 8. Testing

| Suite | Location | Needs | Run |
|---|---|---|---|
| Unit | `backend/tests/unit/` (benchmark engine, detectors, validator, agency-district rule, lifecycle, query shape, RBAC and file checks, sample workbook, seed rename) | No database | `cd backend && pytest -q tests/unit` |
| Integration | `backend/tests/integration/` (RBAC and scope, evidence hashing, investigation lifecycle, AI boundaries, reporting and ledger verify) | PostgreSQL; `conftest.py` uses `TEST_DATABASE_URL` or a local default (`mplads_test`) | `cd backend && pytest -q tests/integration` |
| Live end-to-end | `backend/tests/e2e/` (Clerk API, import diff and risk, iteration retests) | A running deployed backend and Clerk test users; two files read the backend URL from a hard-coded `/app/frontend/.env` (the original hosted-environment path), so they need that path adjusted to run elsewhere | `cd backend && pytest -q tests/e2e` (only against an environment you own) |

Frontend: `npm test` exists as the CRA default but no frontend test files are present; the UI was checked by hand and through the preview mode.

Known results, stated only as recorded in this repository (not re-run when this README was written):

- An earlier internal backend review (its file, `BACKEND_REVIEW2.md`, is no longer in the repository) recorded the unit suite as 78 passed, 1 skipped, with integration tests not run. The current unit result is given in section 4 (81 passed, 1 skipped on 2026-12-07).
- `test_reports/pytest/` holds JUnit files from 2026-12-06 iterations: `e2e_results.xml` 18 tests with 1 failure; `iteration_2_regression.xml` 18 tests with 2 failures; `iteration_2_diff_risk.xml` 13 tests and `iter3_retest.xml` 11 tests with 0 failures. Later fixes are not reflected in these files. `memory/PRD.md` records "iteration_3: 100%" and 48/48 unit plus integration tests at the Stage 0 freeze.
- Treat all of the above as historical. Run the suites yourself before relying on them. The AI-brief LLM call, the S3 storage path and PDF rendering in a viewer were not verified by those runs.

## 9. Security and privacy

- **No secrets in the repository.** `.gitignore` excludes `.env`, `.env.*`, keys, dumps, `uploads/` and `private_data/`; `DATABASE_URL` or the `POSTGRES_*` parts and Clerk keys come from the environment. The database password is intended to stay in a secret store. **Caution:** `memory/test_credentials.md` is tracked and is not only test-user emails and notes. Besides the `+clerk_test` test-user table it contains a real person's bootstrap-admin email address and a local development database connection string with a throwaway password. Remove or redact those lines before the repository is made public.
- **Authentication.** Clerk session JWTs are verified (RS256, JWKS). The code does not check audience or authorized-party claims. Authorization is database-driven on every request; disabled users are refused.
- **Authorization and scope** are enforced in SQL (`visibility_clause`); out-of-scope records return 404.
- **Row-level security** is enabled on application tables by migrations `0002` to `0005`, with no policies, so direct PostgREST or anon-key access to the tables is denied. The backend role is expected to bypass RLS (table owner or equivalent).
- **Audit hash chain** with append-only trigger and verification endpoint (see section 2); the API states its limits.
- **Uploads.** Extension allow-lists, size limit, magic-byte checks, declared-content-type check for evidence, NUL-byte check for text, no formula evaluation, no macros, SHA-256 on original bytes, opaque storage keys, `nosniff` and `no-store` on downloads, spreadsheet-formula guard in the CSV export.
- **AI safeguards.** Bounded system prompt, untrusted-content delimiters with delimiter stripping, citation grounding against the supplied packet, no write access to scores or outcomes, audited calls, labelled draft.
- **Synthetic data.** The whole dataset is fictional; do not load real personal or government data without a data-protection review.
- **CORS** defaults to `*` with credentials allowed; set `CORS_ORIGINS` explicitly for any real deployment.

### Known issues (from an internal backend review; checked against current code where noted)

1. `allowed_transitions` for investigations always lists `CLOSED`, but `PATCH .../status` rejects it with 409 (closing is via the outcome form). The UI must route "close" to the outcome form. (Still present in code.)
2. Evidence download builds `Content-Disposition` from the stored filename; ASCII control characters are not stripped, so a crafted filename could break the header. (Still present in code.)
3. AI prompt hardening gap: project description and document filenames are placed in the "trusted" JSON part of the prompt; only extracted evidence text and note text are wrapped as untrusted. (Still present in code.)
4. AI brief: free-text output is not screened for verdict language (only citations are grounded); no rate limit or idempotency (a double click makes two paid calls); the LLM call runs while a database session is open; failed attempts are not audited.
5. `GET /audit-events/verify` is global and unthrottled; any AUD or DA can learn whether the chain is broken anywhere and where, and each call scans the table and writes an audit event.
6. Performance indexes from `0006` are not created concurrently and are not declared in the models, so Alembic autogenerate would propose dropping them.
7. Dashboard average data completeness divides by assessment count including rows with a null completeness score (minor numeric drift).
8. Investigation list does about three lookups per row (project, district, reviewer).
9. Evidence upload does not check that the target investigation is open; PDF text extraction runs in the request thread with only a page cap.

## 10. Team, workflow and limitations

### Team and ownership

From `PROJECT_CONTEXT.md` and `TEAM_WORKFLOW.md`: the project lead owns the risk engine and benchmarks; Swarup owns frontend, dashboard, project and ingestion UI; Shubham owns evidence, the AI assistant and reporting. One **integration owner** controls the central router, app entrypoint, shared schemas and enums, dependency manifests, migrations, OpenAPI and deployment. Reassign by skills if needed, but keep one primary owner per feature.

### Contribution workflow

1. Read `mplads-risk-intelligence-docs/PROJECT_CONTEXT.md` and the relevant docs; pull the latest `main`.
2. Work on a short-lived feature branch (for example `feature/risk-engine`, `feature/frontend`, `feature/ai-evidence`, or `fix/...`, `docs/...`); do not push directly to `main`.
3. Commit messages in the form `feat(ingestion): add workbook preview`, `fix(risk): handle missing progress`, `test(auth): cover district scope`.
4. A change to a route, enum, migration or response shape is a contract change: update `contracts/openapi.yaml`, backend schemas, frontend and tests together and agree it with the integration owner. Do not edit protected shared files unilaterally.
5. Open a PR with purpose, scope, changed files, tests and results, screenshots for UI changes, API or schema changes, migrations and known limitations.
6. Never commit secrets, private data, caches or build output.

### Known limitations and next steps

- Synthetic data only; no real-data connectors; thresholds, weights and bands are demo values, not calibrated.
- Agency assignment is allowed from `RECOMMENDED`; the intended feasibility-then-sanction order is not enforced for assignment.
- Agency-submitted progress is always `UNVERIFIED` and there is no verification workflow, which limits the payment-versus-progress detector's confidence.
- Evidence has no new-version flow; reference-only workbook documents carry no file.
- The district map is schematic, not geographic; it is thin with four districts.
- Hindi coverage is unreviewed and backend text and PDFs are English only.
- Accessibility is self-assessed, not tested with assistive technology or certified.
- AI brief depends on an external LLM key and has the gaps listed above; its live path has not been tested here.
- No frontend automated tests; no CI configuration is present in the repository; no rate limiting or production deployment configuration.
- Integration and end-to-end tests need a database and, for e2e, a live environment; recorded results are historical.
- Contract drift: `contracts/openapi.yaml` is the source of truth by policy, but it should be re-checked against the routers after each change.
- Next steps (candid): fix the known issues above; add a progress-verification step and evidence versioning; confirm access terms and licences before any real-data work; run an assistive-technology review; add CI that runs the unit suite and a migration round trip.

### License and attribution

- License: **not yet chosen** (placeholder). No license file is present; until the team adds one, all rights are reserved by the authors.
- Data: all sample data is synthetic and fictional; it is not derived from any government system.
- Third-party services and libraries (Clerk, Supabase, FastAPI, React and others) remain under their own licences and terms.
