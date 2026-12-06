# MPLADS Risk Intelligence — PRD / build memory

## Original problem
Lead-architect task on an existing docs-only repo (`mplads-risk-intelligence-docs/`): inspect and report, then build the approved plan.
Approved plan: Phase 1 "Foundation, data and access". It uses a FastAPI modular monolith, React, PostgreSQL only (no MongoDB) and Emergent-managed Clerk Google sign-in. Role and scope live in the app DB and are enforced server-side. The bootstrap admin is gururajpanse@gmail.com.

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
