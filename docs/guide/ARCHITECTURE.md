# Architecture details
Request handling, ledger, database migrations, tech stack and full repository layout.

[Back to README](../../README.md)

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
  | `0006_performance_indexes` | 12 secondary indexes (see FLOWS.md, Performance) |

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

