# MPLADS Risk Intelligence — code workspace

Product documentation lives unchanged in `mplads-risk-intelligence-docs/`. This README covers the Phase 1 code only.

## Stack
- **Backend:** FastAPI modular monolith (`backend/`), SQLAlchemy 2 + Alembic, **PostgreSQL only** (`DATABASE_URL`).
- **Frontend:** React (CRA) in `frontend/`, calls `${REACT_APP_BACKEND_URL}/api/v1`.
- **Sign-in:** Emergent-managed Clerk (Google). Identity only; role and scope live in PostgreSQL and are checked on every request.
- **Contract:** `contracts/openapi.yaml` is the source of truth.

## Layout
```
backend/server.py                 entrypoint (integration owner)
backend/app/core/                 config, db, auth, rbac, errors, request id, startup (integration owner)
backend/app/shared/               enums, envelopes, base helpers (integration owner)
backend/app/api/v1/router.py      central router (integration owner)
backend/app/features/<feature>/   router, schemas, service, models per feature
backend/migrations/               Alembic history (integration owner only)
backend/tests/{unit,integration}  pytest
frontend/src/app                  routes, layout, access gates
frontend/src/features/<feature>   pages per feature
frontend/src/shared               api client, ui primitives
sample_data/                      SYNTHETIC workbook (fictional)
scripts/                          sample generator, dev helpers
```

## Running
- Migrations run automatically at backend start (`alembic upgrade head`).
- `SEED_SYNTHETIC_REFERENCE_DATA=true` seeds fictional jurisdictions and agencies (idempotent).
- Regenerate the sample workbook: `python scripts/generate_sample_workbook.py`.
- Tests: `cd backend && pytest -q tests` (integration tests need `TEST_DATABASE_URL` or the local dev database).
- Dev-only local PostgreSQL for the preview pod: `sh scripts/dev_local_postgres.sh` (not for production).
- Dev-only Clerk test users with roles and tokens: `python scripts/dev_test_users.py [--tickets]`.

## Rules
- New migration, enum, route or response shape → contract PR updating OpenAPI, backend schemas, frontend and tests together.
- Features call each other's services; detectors (Phase 2) are pure functions; only `ledger` writes audit events.
