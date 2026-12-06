# MPLADS Risk Intelligence — Repository Assessment and Foundation Plan

An inspection report for the existing repository and a proposed foundation for the audit-triage platform.
It covers what exists now, where the documents disagree or leave gaps, and the order for building the first working version.

## Who it's for
- **The project lead / integration owner**, who approves the architecture, database and shared-file ownership.
- **Swarup (frontend/dashboard/ingestion UI)** and **Shubham (evidence/AI assistant/reporting)**, who need fixed module boundaries and contracts before they start parallel work.
- **End users of the product:** District Auditor, District Authority, Implementing Agency, MP Office and Platform Administrator.

---

## A. Existing codebase assessment

**What was inspected:** every file in the workspace. The repository holds **documentation only**, in one folder `mplads-risk-intelligence-docs/`:
- `README.md`, `PROJECT_CONTEXT.md`, `CONTRIBUTING.md`, `.env.example`
- `docs/`: PROJECT_CHARTER, PRD, ARCHITECTURE, DATA_MODEL, API_CONTRACTS, RBAC_MATRIX, RISK_ENGINE, INGESTION_SPEC, INVESTIGATION_WORKFLOW, SECURITY_AND_AUDIT, TEAM_WORKFLOW, IMPLEMENTATION_ROADMAP, DEMO_RUNBOOK, DECISIONS_AND_OPEN_QUESTIONS

**What does not exist yet:**
| Area | Current state |
|---|---|
| Frontend | None. There is no `frontend/` folder, framework or package manifest. |
| Backend | None. There is no `backend/` folder, entrypoint, router or dependency manifest. |
| Database | None. There is no connection, schema, migrations or seed data. |
| Authentication | None. |
| Contracts | No `contracts/openapi.yaml` and no shared schemas. |
| Sample data / tests / scripts | None. |
| Working functionality | None. Nothing runs today. |

**Observed defects in existing files:**
- `.env.example` has all its variables on two lines, separated by spaces (`APP_ENV=development APP_NAME=... API_PREFIX=/api/v1`). As written, an env loader cannot parse it. It needs one variable per line.
- The documents sit inside a nested `mplads-risk-intelligence-docs/` folder, but the README describes them at the repository root. The relative links in the README still work inside that folder.
- No `.gitignore` was visible to the inspection (hidden or ignored files may not be listed). It should be confirmed before any `.env` is created.

**Conclusion:** there is no working code to protect and no scaffold the database or auth choice has to fit. The "adapt to the existing scaffold" rule in ARCHITECTURE.md therefore points to the platform's standard layout: a React frontend and a Python FastAPI backend, served through a `/api` route prefix.

---

## B. Documentation-to-code gap analysis

### B1. Missing components (everything in the docs is unbuilt)
Auth/RBAC, project register, ingestion, four detectors, benchmark engine, composite scoring, dashboard/risk queue, investigation workflow, evidence storage and SHA-256, audit events and hash chain, bounded AI assistant, reporting, OpenAPI contract, synthetic dataset, test suites.

### B2. Contradictions and gaps between documents
1. **Two sources of truth for agency assignment.** `Project.implementing_agency_id` and the `ProjectAssignment` table both record the current agency. **Proposal:** the assignment table is authoritative, and the project field is a read-only copy of the current active assignment.
2. **Verified progress is required but not modelled.** RISK_ENGINE uses "latest *verified* progress" and INGESTION_SPEC has an optional `verification_status`, but `ProgressUpdate` in DATA_MODEL has no verification field. **Proposal:** add `verification_status` and `source_progress_id`.
3. **Detector version is missing from the data model.** RISK_ENGINE requires `detector_version` in each detector result, but `DetectorResult` does not include it. **Proposal:** add it.
4. **The scoring configuration has no storage.** Weights, k, minimum coverage and risk bands must be versioned, but no entity holds them. **Proposal:** add a `ScoringConfig` table (version, weights, parameters, created_by, created_at), populated only through the integration owner.
5. **The cost benchmark has no storage.** The cost-outlier detector needs SOR/benchmark reference values, but no entity holds them. **Proposal:** add a `BenchmarkReference` table holding only clearly labelled synthetic values for the demo. No real SOR values will be invented.
6. **Hash field names do not match.** SECURITY_AND_AUDIT uses `previous_hash`, while DATA_MODEL uses `previous_event_hash`. **Proposal:** keep the DATA_MODEL names.
7. **Ingestion data does not line up with the model.**
   - The Projects sheet carries `state` and `district` as names, but the model stores `district_id`. A resolution rule is needed (match on district name within state, otherwise a row error).
   - The Documents sheet has `document_id`, but `EvidenceDocument` has no source-ID field. **Proposal:** add `source_document_id` and an `is_reference_only` flag, because the spec says a reference is not proof that the file itself was uploaded.
   - `Payment` has `contractor_id`, but nothing defines how contractor IDs from different workbooks are matched.
8. **MP Office scope has no entity.** RBAC scopes MP Office by "constituency/MP", but there is no Constituency entity, and `Jurisdiction` covers only district and state. **Proposal:** add a `jurisdiction_type` field (STATE / DISTRICT / CONSTITUENCY) instead of a new table.
9. **Unclear RBAC cells.** "Optional", "Oversight", "If authorised", "Limited support" and "Test only" are not yes/no permissions. **Proposal for phase 1:**
   - "Optional" and "If authorised" mean denied unless an admin grants that permission.
   - "Oversight" means read-only.
   - "Test only" means allowed only on data labelled synthetic.
   - "Limited support" means the admin sees metadata only, with access logged.
10. **API endpoints are missing for documented features.** The workflow docs describe features that have no route:
    - Assigning an investigation and changing its status (only notes and outcome have routes).
    - Requesting information.
    - Listing investigations.
    - Listing payments and progress for a project.
    - Admin user and role management.
    - Hash verification for evidence.

    New endpoints need a contract PR. This plan proposes them in section D but adds none without approval.
11. **"Request information" has no data.** The workflow requires it, but no entity stores it. **Proposal:** model it as an investigation note with `note_type = INFORMATION_REQUEST` plus a status change to `AWAITING_INFORMATION`.
12. **The `User` entity cannot be linked to sign-in.** It needs `auth_provider_user_id` and `last_login_at` to connect Google sign-in to the application's role and scope.
13. **Some field types are unspecified.** `specifications`, `validation_summary`, `raw_metric`, `calculation_metadata` and `metadata` are undefined. **Proposal:** structured JSON columns, with the shape set per detector in OpenAPI.
14. **Demo runbook versus sign-in choice.** Step 14 ("switch to IA role") requires several real Google accounts, one per role, assigned by the admin.

### B3. Environment variables versus chosen setup
- `AUTH_SECRET` is not needed, because the platform manages Google sign-in.
- `DATABASE_URL` is needed. It points to the external PostgreSQL database.
- `LLM_API_KEY` and `FILE_STORAGE_BUCKET` are deferred to phase 3.
- `API_PREFIX=/api/v1` works with the platform's required `/api` prefix.

---

## C. Recommended architecture and database decision

**Architecture:** one modular monolith, as the docs specify.
- One React web frontend.
- One FastAPI backend that exposes `/api/v1`.
- One PostgreSQL database.
- One file-storage mechanism (phase 3).

There are no microservices and no second database.

**Database decision: PostgreSQL (confirmed by you).**
- **Why it fits:** there is no scaffold tied to MongoDB. The domain is strongly relational: projects link to payments, progress, assignments, assessments, detector results, investigations and notes. The docs call for foreign keys, uniqueness on source IDs, non-negative amounts, progress between 0 and 100, and end date not before start date. Ingestion confirmation also needs a transaction so a batch is all-or-nothing. PostgreSQL enforces all of this in the database itself.
- **What it costs:**
  - The platform does not host PostgreSQL. A managed instance (for example Neon, Supabase or AWS RDS) and its connection URL must be supplied, and it must also be reachable from the deployed app.
  - Schema changes go through migrations, which the integration owner controls.
- **MongoDB is not used anywhere.** The platform's default MongoDB connection settings stay untouched but are not used by the app.

**Authentication:** platform-managed Google sign-in.
- Sign-in answers only "who is this person".
- Role, jurisdiction scope and agency scope are stored in the application database and checked on every request on the server.
- the address set in `ADMIN_EMAIL` becomes Platform Administrator on first sign-in.
- Every other signed-in account starts with **no role and no data access** until the admin assigns a role and scope.

---

## D. Initial implementation plan

### D1. Proposed folder structure (created only after approval)
```text
/app
├── mplads-risk-intelligence-docs/      (unchanged; documentation stays here)
├── contracts/openapi.yaml              (contract source of truth)
├── backend/
│   ├── server.py                       (app entrypoint)
│   ├── app/core/                       (config, db session, auth, rbac, errors, request id, audit writer)
│   ├── app/shared/                     (enums, response envelopes, pagination, base models)
│   ├── app/api/v1/router.py            (central router; registers feature routers)
│   ├── app/features/
│   │   ├── auth/                       (me, user/role/scope admin)
│   │   ├── project_management/         (projects, jurisdictions, agencies, contractors, assignments)
│   │   ├── ingestion/                  (preview, validate, confirm, batches)
│   │   ├── risk_analysis/
│   │   │   ├── benchmark_engine/
│   │   │   ├── detectors/              (pure functions: cost, payment_progress, duplicate_scope, concentration)
│   │   │   └── scoring/                (composite, coverage, config versions)
│   │   ├── investigation/
│   │   ├── evidence_management/
│   │   ├── investigator_agent/
│   │   ├── ledger/                     (audit events, hash chain)
│   │   └── reporting/
│   │   (each feature: router, schemas, service, repository, models, tests)
│   ├── migrations/                     (migration history)
│   └── tests/{unit,integration}/
├── frontend/src/
│   ├── app/                            (routes, layout, auth guard, synthetic-data banner)
│   ├── features/{dashboard,projects,ingestion,risk,investigations,evidence,admin,audit}/
│   ├── shared/                         (api client, ui components, formatting)
│   └── types/                          (generated from OpenAPI)
├── sample_data/                        (synthetic workbook, clearly labelled)
└── scripts/                            (seed, generate types)
```

**Module boundaries:**
- Features communicate only through each other's service functions, never by reading another feature's tables directly.
- Detectors receive plain input data and return the common detector result. They never touch the database.
- Only `ledger` writes audit events, and other features call it.
- The AI assistant reads through investigation and evidence services and cannot write scores or outcomes.

### D2. Database schema, in build order
1. `jurisdictions` (with `jurisdiction_type`, parent), `implementing_agencies`, `contractors`
2. `users` (role, `auth_provider_user_id`, is_active), `user_jurisdictions`
3. `ingestion_batches`
4. `projects` (unique source ID per source namespace; check constraints on amounts, coordinates and dates; `is_synthetic`)
5. `project_assignments`
6. `payments`, `progress_updates` (with `verification_status`)
7. `evidence_documents` (sha256, version, `is_reference_only`)
8. `scoring_configs`, `benchmark_references`
9. `risk_assessments` (with input snapshot hash), `detector_results` (one per detector per assessment)
10. `investigations`, `investigation_notes` (with `note_type`), `investigation_status_history`
11. `audit_events` (append-only; no update or delete route)

Phase 1 creates tables 1–7 and 11. Tables 8–10 come with the phases that use them.

All amounts are stored as fixed-point decimals, all timestamps in UTC, and the enums are exactly as listed in DATA_MODEL.md.

### D3. API implementation order
1. `GET /health`
2. `GET /auth/me`, plus a proposed set of admin routes: list users and set a user's role and scope
3. `GET /projects`, `GET /projects/{id}`, `POST /projects`, `POST /projects/{id}/assignments`
4. `POST /ingestion/preview`, `POST /ingestion/{batch_id}/confirm`, `GET /ingestion/{batch_id}`
5. `GET /audit-events`
6. Phase 2: `POST /risk-assessments`, `GET /risk-assessments/{id}`, `GET /risk-queue`, `POST /investigations`, `GET /investigations/{id}`, notes, outcome, plus proposed routes for status/assignment and an investigation list
7. Phase 3: `POST /evidence`, a proposed hash-verify route, and AI brief and report routes

Every response uses the success, list and error envelopes from API_CONTRACTS.md and its stable error codes.

---

## E. Shared-file ownership plan

**One owner: the integration owner (project lead unless reassigned).** Others change these only through an approved PR.

| Shared file | Owner |
|---|---|
| `backend/server.py` (entrypoint) | Integration owner |
| `backend/app/api/v1/router.py` (central router) | Integration owner |
| `backend/app/core/*` (config, DB session, auth, RBAC, errors, audit writer) | Integration owner |
| `backend/app/shared/enums.py`, envelopes, base models | Integration owner |
| `contracts/openapi.yaml` | Integration owner (changes need PR + frontend types + backend schemas + tests together) |
| `backend/migrations/*` | Integration owner (no one else creates migrations) |
| `backend/requirements.txt`, `frontend/package.json` and lockfile | Integration owner |
| `.env.example`, deployment config, `.gitignore` | Integration owner |
| `frontend/src/app/*` (routes, layout, auth guard) and `frontend/src/shared/api` client | Swarup, with the integration owner approving route registration |
| `frontend/src/types/*` (generated) | Generated from OpenAPI, so no hand edits |

**Feature ownership:**
- **Project lead:** `risk_analysis/**`
- **Swarup:** `frontend/src/features/{dashboard,projects,ingestion,risk}` and the `ingestion` UI
- **Shubham:** `evidence_management/**`, `investigator_agent/**`, `reporting/**`, `frontend/src/features/evidence`
- **To be assigned** (proposed: integration owner): backend `ingestion`, `project_management`, `investigation`, `ledger`

---

## Core features and experience (Phase 1 deliverable)
- A user signs in with Google. Accounts without an assigned role see an "awaiting access" screen.
- The Platform Administrator can see users and assign a role, jurisdictions and agency.
- A project register lists only the projects the user is permitted to see, with filters, and a detail page that shows provenance.
- An authorised user uploads an `.xlsx` or `.csv` workbook and sees a validation preview with row-level errors, warnings and info. Nothing is saved until they confirm.
- Confirming imports accepted rows in one transaction. A second confirmation is refused, and conflicting duplicate source IDs are rejected, never overwritten.
- The original workbook's SHA-256 is recorded, and import and assignment actions appear in an audit list.
- A permanent synthetic-data banner is shown, and a labelled synthetic sample workbook of 50–100 projects is provided.
- The server enforces scope, and tests cover the role and scope rules in RBAC_MATRIX.md.

## User flow
1. Sign in with Google → role and scope load from the application database.
2. Admin assigns roles and scope to teammates' Google accounts.
3. Auditor or District Authority uploads the sample workbook → reviews the preview → confirms.
4. User opens the project register → filters → opens a project → sees payments, progress and source batch.
5. District Authority assigns an Implementing Agency → the agency's user sees only that project.
6. Audit list shows the upload, confirmation and assignment events.

## UI/UX feel
A calm, institutional, data-dense workspace for reviewers:
- Clear tables and filters.
- Neutral wording ("risk signal", "requires verification").
- Validation messages classified by severity.
- An always-visible "Synthetic data — not connected to government systems" banner.

## Implementation phases
- **Phase 1 — Foundation, data and access (MVP, built after approval):**
  - Scaffold, health route, PostgreSQL connection and initial migration.
  - Google sign-in with server-side roles and scope, and admin role assignment.
  - OpenAPI skeleton and shared enums.
  - Project register and detail, IA assignment.
  - Workbook preview/confirm ingestion with duplicate policy and file SHA-256.
  - Append-only audit events.
  - Synthetic sample workbook, and RBAC/ingestion tests.
- **Phase 2 — Risk engine, dashboard and investigation:**
  - Scoring config and benchmark references.
  - The four deterministic detectors, built in roadmap order, with composite score and coverage.
  - Risk queue and explanation panels.
  - Investigation create/assign/status/notes/information requests/outcome with history.
- **Phase 3 — Integrity, AI and release:**
  - Evidence file storage and versioning, hash verification, audit hash chain and assessment snapshot hash.
  - Evidence-grounded AI brief (model chosen then).
  - Reporting, deployment and demo accounts.

---

## F. Risks and unresolved questions (decided for now, open to challenge)
- **External PostgreSQL:** the build cannot connect until a PostgreSQL connection URL is provided, and the deployed app also needs network access to it.
- **Google-only sign-in:** the role-switch demo needs one Google account per role, assigned by the admin. There are no password demo accounts.
- **Workbook columns** follow INGESTION_SPEC.md exactly. Real MPLADS column names, units, payment-stage meanings and contractor matching are unconfirmed, and no extra fields will be invented.
- **Cost benchmarks** are synthetic and labelled as such. No real SOR or index values will be used or invented.
- **Risk bands and weights** are the documented demo defaults, not policy.
- **Team collaboration:** the platform workspace has no mid-job pull or merge. Saving a stale workspace to GitHub can overwrite teammates' work. One canonical workspace, owned by the integration owner, is assumed.
- **Proposed contract additions** (admin user routes, investigation status/assignment/list, payments/progress lists, evidence hash-verify) and **data-model additions** (from B2) need approval before they enter OpenAPI.

## Assumptions
- Code goes in `/app/backend` and `/app/frontend` at the repository root. The docs folder stays where it is, unchanged.
- The API base path is `/api/v1`, as documented.
- `.env.example` is rewritten with one variable per line, and `AUTH_SECRET` is removed because the platform manages sign-in.
- New users have no role until the admin assigns one. Only the address set in `ADMIN_EMAIL` is admin initially.
- The unclear RBAC cells are interpreted as in B2 item 9.
- The agency assignment table is authoritative over the project's agency field.
- "Request information" is an investigation note type plus a status change.
- Phase 1 has no AI, no file storage beyond the uploaded workbook, and no risk scoring.
