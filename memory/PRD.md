# MPLADS Risk Intelligence — PRD / build memory

## Original problem
Lead-architect task on an existing docs-only repo (`mplads-risk-intelligence-docs/`): inspect and report, then build the approved plan.
Approved plan: Phase 1 "Foundation, data and access". It uses a FastAPI modular monolith, React, PostgreSQL only (no MongoDB) and Emergent-managed Clerk Google sign-in. Role and scope live in the app DB and are enforced server-side. The bootstrap admin is the address set in `ADMIN_EMAIL` (backend/.env, never committed).

## Personas
District Auditor, District Authority, Implementing Agency, MP Office, Platform Administrator. Team: project lead (integration owner, risk_analysis), Swarup (frontend/dashboard/ingestion UI), Shubham (evidence/AI/reporting).

## Architecture (implemented)
- backend/server.py → app/api/v1/router.py (prefix /api/v1), with the Clerk router at /api/clerk/config.
- app/core: config, db (SQLAlchemy 2 / psycopg2), auth (Clerk → users table, bootstrap admin, require_permission), rbac (PERMISSIONS map, scoped_district_ids), errors (envelopes + stable codes), request_id, startup (alembic upgrade head + optional synthetic seed).
- app/features: auth, project_management, ingestion (reader/validator/service), evidence_management (models), ledger (append-only, hash-chained, DB trigger blocks UPDATE/DELETE). There are empty packages for risk_analysis, investigation, investigator_agent and reporting.
- migrations/versions/0001_phase1: tables 1–7 + 11 from plan D2.
- contracts/openapi.yaml: Phase 1 routes, with x-status proposed/planned markers.
- frontend (CRA): app/ (layout, gates, MeContext), features/{projects,ingestion,audit,admin}, shared/{api,ui}.
- sample_data/synthetic_mplads_workbook.xlsx (60 projects incl. anomalies and 3 deliberate error rows), also served from frontend/public/sample_data.

## Implemented (2026-12-06)
- Google sign-in. Users with no role see the awaiting-access screen. Admin users page assigns role, jurisdictions, agency and active flag, and keeps at least one active admin.
- Project register: scoped list, filters, detail with assignments, payments, progress, document references and provenance. Admin view is metadata only and logged.
- MP Office recommendation (POST /projects). District Authority IA assignment ends the previous active assignment.
- Ingestion: preview (type, size and signature checks, SHA-256, row-level ERROR/WARNING/INFO), confirm in one transaction with re-validation, double-confirm 409, duplicate IDs rejected and the same-file warning.
- Audit trail list, scoped by role.
- Tests: 37 pytest (unit validator/RBAC/file + integration RBAC_MATRIX required tests) and 18 live e2e. All pass.

## Environment notes
- PostgreSQL in preview is a LOCAL dev instance (/root/pgdata, `sh scripts/dev_local_postgres.sh`). The external DATABASE_URL has NOT been provided yet. backend/.env DATABASE_URL points to localhost and must be replaced by the user's managed PostgreSQL before deploy.

## Backlog
- P0: user supplies a managed PostgreSQL DATABASE_URL (Neon/Supabase/RDS) through the secrets card. Remove the local DATABASE_URL line.
- P1 (Phase 2): scoring_configs and benchmark_references tables. Then the four detectors as pure functions, composite score and coverage, risk queue and explanation panels. Then investigation create/assign/status/notes/info-request/outcome with history.
- P2 (Phase 3): evidence file storage and versioning, hash verify, assessment snapshot hash, AI brief, reporting, deployment and demo accounts.
- Open decisions: whether auditors may ingest (segregation of duties); constituency→district mapping for MP Office; approval of the proposed routes (admin users, roles, jurisdictions, agencies, ingestion list).

## Dec 2026 — Enhancements (tested, iteration_3: 100%)
- Managed Supabase PostgreSQL (pooler host, password in secrets), migrations 0001–0004 applied, RLS lockdown; persistence verified across restart.
- Import diff: new/updated/unchanged/conflicting/removed; updates and withdrawals only with explicit confirm options; record_versions keeps previous values; audited; advisory lock on confirm. Corrected sample: sample_data/synthetic_mplads_workbook_corrected.xlsx.
- Risk engine: 4 deterministic detectors (35/30/20/15), versioned config demo-v2, SYNTHETIC benchmarks, coverage + data completeness separate, unavailable never zero; input snapshot SHA-256; advisory-locked runs; audited per district.
- Risk queue (/risk-queue, scope-filtered, human-review priority only) + project risk panel (historical/stale notes).

## Backlog
- P1: Investigation case workflow from queue items; evidence uploads (object storage)
- P2: Detector config admin UI (new versions), assessment history comparison, CSV export of queue

## Stage 0 — Foundation Freeze (2026-12-06)
- Frozen: enums (NoteType, StorageBackend, ProgressVerificationStatus), config (FILE_STORAGE_BUCKET, LOCAL_STORAGE_DIR, LLM_API_KEY, LLM_MODEL), 19 new RBAC permissions, migration 0005_phase2_3_foundation (investigations, notes, status history, price_indices, evidence/benchmark/project columns, RLS), empty routers mounted (dashboard, investigations, evidence, ai, reports), frontend route/nav shells, contracts/openapi.yaml v0.3.0 (28 agreed routes with x-owner swarup|shubham).
- Verified: alembic upgrade/downgrade round-trip + zero model drift on local mplads_test, 48/48 unit+integration tests, yarn build OK.
- Next: Stage 1 — Swarup (dashboard, lifecycle, payments/progress, risk configs, benchmarks, price indices); Shubham (investigations, evidence, AI brief, reports, audit verify).

## 2026-12-06 — Readiness pass (iteration_4: backend 17/17 live, UI flows all pass)
- Restored POSTGRES_PASSWORD secret; backend healthy on Supabase.
- Hardening: Content-Disposition control-char strip; evidence upload to CLOSED case → 409; AI brief per-case try-lock (409 on concurrent), 15s dedupe, AI_BRIEF_FAILED audit; no case on WITHDRAWN project (409); fixed lifecycle FOR UPDATE outer-join 500.
- UI wiring: Evidence panel + Open investigation on project detail; Export CSV + Open investigation in risk queue; Verify hash chain on Audit; project dropdown filter on Investigations; 13 new audit action labels EN/HI.
- Redacted real admin email + local DB string from memory/test_credentials.md.
- Tests: 126 unit+integration pass (local mplads_test), yarn build OK.
## Remaining backlog
- P1: Hindi strings in EvidencePanel, ExportQueueButton, CreateInvestigationButton modal, AiBriefPanel.
- P1: before go-live set CORS_ORIGINS to live domain; S3 storage for evidence (local disk not persistent).
- P2: AI brief holds DB txn during LLM call; project pickers capped at 100; styled date/file inputs.
- Deferred features: evidence versioning, progress verification, real data connectors.

## 2026-12-07 — Emergent Preview/Publish setup
- backend/.env written (Supabase Postgres POSTGRES_*, CORS, ADMIN_EMAIL, seeds, EMERGENT_LLM_KEY, DEV_TEST_USER_PASSWORD); gitignored.
- Emergent-managed Clerk provisioned via clerk_init (Google sign-in only, app name "MPLADS Risk Intelligence"); live keys injected on deploy.
- frontend/.env: REACT_APP_BACKEND_URL = preview URL; REACT_APP_UI_PREVIEW unset.
- startup.py: pg advisory lock around migrations + seeding (safe with multiple replicas).
- Verified: /api/clerk/config enabled, /api/v1/openapi.json 200, auth/me + projects 200 with Clerk token, 401 without; CRA build clean.
- Backlog: set FILE_STORAGE_BUCKET for persistent evidence uploads in production.
- 2026-12-07: Evidence files now stored in Emergent object storage (EmergentStorage, backend EMERGENT, migration 0009); survive restarts/replicas. Storage errors -> 503 STORAGE_UNAVAILABLE. 2 legacy LOCAL rows have lost files (download 404).
