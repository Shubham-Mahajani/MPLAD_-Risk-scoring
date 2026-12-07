# MPLADS Risk Intelligence

An audit-triage workspace for public-works records in the style of MPLADS (Members of Parliament Local Area Development Scheme). It ingests project, payment, contractor, progress and document data from a workbook and runs four deterministic, explainable detectors to rank projects by **review priority**. It then supports a human reviewer through investigation, evidence, reporting and a tamper-evident audit trail. Everything in this repository runs on **synthetic, fictional data**.

## Guardrails

- **Decision support only.** It does not sanction, reject, freeze payments, blacklist or declare fraud.
- **A score is a review priority, not a fraud probability.** Bands (LOW to CRITICAL) are demo thresholds.
- **Human in the loop.** Outcomes are recorded by a District Auditor with a written rationale; the AI assistant only drafts a summary and cannot change scores, bands or outcomes.
- **Missing data is not zero risk.** A detector without data returns "unavailable" with a reason; low coverage gives `NOT_ASSESSED`.
- **Synthetic data is labelled** on every page, benchmark, price index and export.
- **Server-side enforcement.** Role and district/agency scope are read from the database on every request.

## Status

"Built" means the code exists in this repository, not that it was tested on real data or in production.

| Area | Status |
|---|---|
| Clerk Google sign-in, awaiting-access gate, admin role/scope assignment | Built |
| Project register, scoping, lifecycle, payments, progress updates | Built |
| Evidence versioning (immutable versions, history); progress verification by a District Authority | Built (migration 0008 applies at next backend start) |
| Workbook ingestion: validation preview, diff, versioned import | Built |
| Risk engine, risk queue, project risk panel, print brief, CSV export | Built |
| Dashboard, schematic district map | Built |
| Investigations, evidence, AI brief, investigation report (JSON/PDF), audit verify | Built |
| English and Hindi UI; dev-only UI preview with mock API | Built |
| Real data connectors (e-SAKSHI, PFMS, official benchmarks and indices) | Planned, not started |
| Formal accessibility conformance; production deployment, monitoring, rate limiting | Not claimed / not in repo |

## Features

- **MP Office:** recommend works in scoped districts; follow their progress.
- **District Authority:** feasibility review, sanction, agency assignment, status changes, payments; upload and import workbooks; **verify or reject progress** reported by agencies (permission `project.verify_progress`, District Authority only).
- **Implementing Agency:** report physical progress on assigned works; upload evidence.
- **District Auditor:** run risk analysis, work the risk queue, open investigations, record outcomes, generate the AI brief and reports.
- **Platform Admin:** manage users, roles and scope; manage scoring configs, benchmarks and price indices; verify the audit chain.
- **Ingestion:** `.xlsx`/`.csv` preview with row-level issues, SHA-256, and a new/updated/unchanged/conflicting/removed diff before confirm.
- **Risk engine:** cost outlier, payment-vs-progress gap, duplicate scope, contractor concentration; coverage and data completeness reported separately.
- **Dashboard and map:** role-scoped aggregates and a schematic (not geographic) district map.
- **Evidence:** hashed uploads, byte-equality verify, audited download; **versioning** (upload a new immutable version, current flag, version history, per-version download and verify).
- **Progress verification:** agencies report progress as pending; a District Authority in scope verifies (optionally with a corrected figure) or rejects with a reason; only verified figures count as verified in the payment-vs-progress detector.
- **Audit trail:** append-only, hash-chained, verifiable from the UI.
- **UI:** English/Hindi (Hindi loaded lazily on first switch), keyboard shortcuts, SWR caching, route-level code splitting, self-hosted fonts (no third-party font requests), scroll-to-top on navigation.
- **Table containment:** shared clip rules keep long ids, hashes and Devanagari text inside their cells; `frontend/e2e/tablefuzz.mjs` fuzzes every page per role and viewport.
- **Reseed tool:** `scripts/reseed_synthetic_data.py` rebuilds the synthetic dataset (dry run by default; `--apply` requires an off-repo backup dir; `--restore` undoes it).

Step-by-step flows: [docs/guide/FLOWS.md](docs/guide/FLOWS.md).

## Architecture

A modular monolith: React SPA, FastAPI backend, PostgreSQL, optional S3 and LLM.

```mermaid
flowchart LR
  FE["React SPA<br/>EN/HI, SWR cache"] -- "Bearer token" --> API["FastAPI /api/v1<br/>routers + services<br/>RBAC and scope checks"]
  FE <-- "sign-in" --> CL["Clerk<br/>identity only"]
  API -- "JWKS verify" --> CL
  API --> DB[("PostgreSQL<br/>SQLAlchemy + Alembic")]
  API --> LED["ledger service<br/>append-only audit"] --> DB
  API --> FS[("Evidence files<br/>local or S3")]
  API -.-> LLM["LLM provider<br/>AI brief only"]
```

- **Clerk is identity only.** It proves who the user is; it never grants access.
- **Role, district scope and agency live in PostgreSQL** and are checked server-side by `require_permission(...)` on every request; out-of-scope records return 404.
- **Audit trail is append-only and hash-chained** (`SHA-256` over each event plus the previous hash, a DB trigger blocks UPDATE/DELETE). It does not stop a full rewrite by a privileged database admin.
- **Feature folders** under `backend/app/features/<name>/`; detectors are pure functions; migrations run at startup.
- **Contract:** `contracts/openapi.yaml` is the agreed contract source.

Details: [docs/guide/ARCHITECTURE.md](docs/guide/ARCHITECTURE.md).

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 18, CRA (`react-scripts` 5), `react-router-dom` 6, `axios`, `@clerk/react` |
| Backend | FastAPI, SQLAlchemy 2, Alembic, Pydantic, `openpyxl`, `PyJWT`, optional `boto3` |
| Database | PostgreSQL only (Supabase in the team's environment) |
| Auth | Clerk (Google sign-in), identity only |
| AI | Optional LLM via `emergentintegrations` (default `gpt-4o-mini`) |
| Tests | pytest (unit, integration, live e2e) |

## Roles at a glance

A user with no role sees the awaiting-access screen until a Platform Admin assigns one.

| Role | Can see / do |
|---|---|
| `MP_OFFICE` | Recommends works and follows them in its districts; no payments or risk figures |
| `DISTRICT_AUTHORITY` | Feasibility, sanction, agency assignment, status, payments, imports; verifies or rejects agency-reported progress (Progress verification queue at `/verification`, plus the project Progress tab); read-only risk and investigations |
| `IMPLEMENTING_AGENCY` | Only projects actively assigned to its agency; reports progress (pending until verified), uploads evidence and new evidence versions |
| `DISTRICT_AUDITOR` | Runs risk analysis, investigates, records outcomes, AI brief, reports |
| `PLATFORM_ADMIN` | Users and scoring config; project metadata only, no financials |

Full permission matrix: [docs/guide/API.md](docs/guide/API.md).

## Quick start

Prerequisites: Python 3.12 or 3.13, Node.js and npm, a PostgreSQL database (SQLite is not supported), and a Clerk application with Google sign-in for real (non-preview) mode.

Backend environment variables go in `backend/.env` (git-ignored; never commit values). Names only:

| Variable | Purpose |
|---|---|
| `DATABASE_URL` or `POSTGRES_HOST`/`PORT`/`DB`/`USER`/`PASSWORD` | PostgreSQL connection |
| `CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | Enable Clerk sign-in |
| `ADMIN_EMAIL` | Bootstrap Platform Admin email(s), verified in Clerk |
| `SEED_SYNTHETIC_REFERENCE_DATA` | `true` seeds (and renames legacy) synthetic reference rows at startup |
| `CORS_ORIGINS`, `MAX_UPLOAD_MB` | Allowed origins; upload size limit |
| `FILE_STORAGE_BUCKET`, `LOCAL_STORAGE_DIR` | Evidence storage (S3 or local) |
| `LLM_API_KEY`, `LLM_MODEL` | Optional, for the AI brief |

Run the backend:

```bash
cd backend
python -m venv .venv && source .venv/bin/activate      # Windows: .venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn server:app --reload --port 8001
```

Run the frontend (`npm ci` uses the committed lockfile; typescript is pinned to 4.9.5). Set `REACT_APP_BACKEND_URL` to the backend origin in `frontend/.env`:

```bash
cd frontend
npm ci
npm start
```

Dev-only UI preview (mock API, no backend, no Clerk), served at `http://localhost:3100`:

```powershell
powershell -File scripts/ui-preview.ps1 -Port 3100
# then open  /?role=DISTRICT_AUDITOR  or  /?mock=empty|error|slow|ok
```

Tests (from `backend/`; unit tests need no database):

```bash
pytest -q tests/unit          # 318 passed, 1 skipped (2026-12-07, Windows)
pytest -q tests/integration   # needs PostgreSQL
```

Migration `0008` (evidence versions, progress verification; also widens `alembic_version.version_num` to 64 characters) runs automatically at the next backend start via `alembic upgrade head`; see SETUP.md before starting against a database with data. Reseed backups taken before 0008 can still be restored: the missing columns are filled with the migration's backfill values.

Startup seeding **changes existing databases** (legacy synthetic rows, including contractors, are renamed in place). Read [docs/guide/SETUP.md](docs/guide/SETUP.md) before enabling `SEED_SYNTHETIC_REFERENCE_DATA` on a database with data.

## Repository layout

```
.
├── backend/
│   ├── server.py, clerk_auth.py       entrypoint, Clerk verification
│   ├── migrations/versions/           0001 to 0008
│   ├── app/core/, app/shared/         config, db, auth, rbac, errors, enums
│   ├── app/seed/                      synthetic reference data
│   ├── app/features/                  auth, project_management, ingestion, risk_analysis,
│   │                                  dashboard, investigation, evidence_management,
│   │                                  investigator_agent, reporting, ledger
│   └── tests/{unit,integration,e2e}
├── frontend/
│   ├── public/sample_data/            downloadable workbooks
│   └── src/{app,features,shared,components,preview}
├── contracts/openapi.yaml             contract source
├── sample_data/                       synthetic workbook and corrected workbook
├── scripts/                           sample generator, dev test users, ui-preview.ps1
├── docs/guide/                        detailed guides (linked below)
├── mplads-risk-intelligence-docs/     product docs (PRD, RISK_ENGINE, RBAC_MATRIX, specs)
└── test_reports/                      historical JUnit/JSON results
```

## Testing

- Unit suite: 318 passed, 1 skipped on 2026-12-07 (the skip is the PostgreSQL-dependent lifecycle test).
- Integration and live e2e suites were not run for this README; recorded results are historical. No frontend tests exist.
- The AI-brief LLM call, S3 path and PDF rendering have not been verified by tests.

Commands: `cd backend && pytest -q tests/unit` and `pytest -q tests/integration`. Details: [docs/guide/KNOWN_ISSUES.md](docs/guide/KNOWN_ISSUES.md).

## Security and privacy

- No secrets in the repository; `.env`, keys, dumps and `uploads/` are git-ignored.
- The bootstrap-admin email and local dev DB password live only in `backend/.env` (`ADMIN_EMAIL`, `DATABASE_URL`, `MPLADS_DEV_DB_PASSWORD`); `memory/test_credentials.md` holds placeholders. A `.gitleaks.toml` is provided for pre-commit scanning. Earlier commits may still contain the removed values (history not rewritten).
- Clerk JWTs are verified (RS256, JWKS), but audience and authorized-party claims are not checked.
- Scope is enforced in SQL; row-level security is enabled with no policies, so direct Supabase API access is denied.
- Uploads: extension allow-lists, size limit, magic-byte checks, no formula evaluation or macros, SHA-256 on originals, opaque storage keys.
- AI: bounded prompt, untrusted-content delimiters, citation grounding, no write access to scores. CORS defaults to `*`; set `CORS_ORIGINS` for any real deployment.

## Known limitations

- Synthetic data only; thresholds, weights and bands are uncalibrated demo values.
- Agency assignment is allowed from `RECOMMENDED` (feasibility and sanction not enforced first).
- Progress verification decisions are final and single (no bulk verify, no un-verify); legacy and imported progress stays unverified until reported again. Old evidence versions keep their stored files.
- Static help tables can grow tall on very long text; a narrow column may clip text without an ellipsis.
- Clerk is in the initial bundle, which costs load time; the cold-load target of 1.6 s or less is not fully met.
- The district map is schematic, with four districts in the backend seed.
- Hindi is unreviewed; backend messages and PDFs are English only.
- Accessibility is self-assessed; no assistive-technology test or certification.
- AI brief has prompt-hardening and rate-limit gaps and its live path is untested.
- No CI, no frontend tests, no rate limiting or deployment configuration.

Full list and next steps: [docs/guide/KNOWN_ISSUES.md](docs/guide/KNOWN_ISSUES.md).

## Team and contributing

- The project lead owns the risk engine and benchmarks; Swarup owns frontend, dashboard, project and ingestion UI; Shubham owns evidence, the AI assistant and reporting. One integration owner controls the router, entrypoint, shared schemas, migrations and OpenAPI.
- Work on short-lived branches (`feature/...`, `fix/...`, `docs/...`); do not push to `main` directly.
- Use commit messages like `feat(ingestion): add workbook preview`.
- A change to a route, enum, migration or response shape is a contract change: update `contracts/openapi.yaml`, backend, frontend and tests together.
- Open PRs with purpose, tests and results, and screenshots for UI changes. Never commit secrets or private data.
- License: not yet chosen; all rights reserved until a license file is added. All sample data is synthetic.

## Documentation

| Guide | Contents |
|---|---|
| [docs/guide/FLOWS.md](docs/guide/FLOWS.md) | Step-by-step flows with diagrams, risk engine, accessibility, performance |
| [docs/guide/SETUP.md](docs/guide/SETUP.md) | Full setup, env vars, startup seed, preview mode, test users, Windows notes |
| [docs/guide/API.md](docs/guide/API.md) | Roles, permission matrix, API table |
| [docs/guide/DATA.md](docs/guide/DATA.md) | Synthetic world, sample workbooks, workbook spec, real-data roadmap |
| [docs/guide/ARCHITECTURE.md](docs/guide/ARCHITECTURE.md) | Request handling, ledger, migrations, full repo layout |
| [docs/guide/KNOWN_ISSUES.md](docs/guide/KNOWN_ISSUES.md) | Security notes, known issues, testing detail, next steps |
| [mplads-risk-intelligence-docs/](mplads-risk-intelligence-docs/) | Product documentation (PRD, RISK_ENGINE, RBAC_MATRIX, specs) |
