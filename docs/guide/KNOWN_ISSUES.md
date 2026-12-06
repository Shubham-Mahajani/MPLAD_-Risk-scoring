# Known issues, security and testing
Security notes, known issues, testing detail, limitations and next steps.

[Back to README](../../README.md)

## 8. Testing

| Suite | Location | Needs | Run |
|---|---|---|---|
| Unit | `backend/tests/unit/` (benchmark engine, detectors, validator, agency-district rule, lifecycle, query shape, RBAC and file checks, sample workbook, seed rename) | No database | `cd backend && pytest -q tests/unit` |
| Integration | `backend/tests/integration/` (RBAC and scope, evidence hashing, investigation lifecycle, AI boundaries, reporting and ledger verify) | PostgreSQL; `conftest.py` uses `TEST_DATABASE_URL` or a local default (`mplads_test`) | `cd backend && pytest -q tests/integration` |
| Live end-to-end | `backend/tests/e2e/` (Clerk API, import diff and risk, iteration retests) | A running deployed backend and Clerk test users; two files read the backend URL from a hard-coded `/app/frontend/.env` (the original hosted-environment path), so they need that path adjusted to run elsewhere | `cd backend && pytest -q tests/e2e` (only against an environment you own) |

Frontend: `npm test` exists as the CRA default but no frontend test files are present; the UI was checked by hand and through the preview mode.

Known results, stated only as recorded in this repository (not re-run when this README was written):

- An earlier internal backend review (its file, `BACKEND_REVIEW2.md`, is no longer in the repository) recorded the unit suite as 78 passed, 1 skipped, with integration tests not run. The current unit result is given in SETUP.md (84 passed, 1 skipped on 2026-12-07).
- `test_reports/pytest/` holds JUnit files from 2026-12-06 iterations: `e2e_results.xml` 18 tests with 1 failure; `iteration_2_regression.xml` 18 tests with 2 failures; `iteration_2_diff_risk.xml` 13 tests and `iter3_retest.xml` 11 tests with 0 failures. Later fixes are not reflected in these files. `memory/PRD.md` records "iteration_3: 100%" and 48/48 unit plus integration tests at the Stage 0 freeze.
- Treat all of the above as historical. Run the suites yourself before relying on them. The AI-brief LLM call, the S3 storage path and PDF rendering in a viewer were not verified by those runs.

## 9. Security and privacy

- **No secrets in the repository.** `.gitignore` excludes `.env`, `.env.*`, keys, dumps, `uploads/` and `private_data/`; `DATABASE_URL` or the `POSTGRES_*` parts and Clerk keys come from the environment. The database password is intended to stay in a secret store. The bootstrap-admin email and the local dev database password were removed from tracked files (`memory/test_credentials.md`, `memory/PRD.md`, `plan/plan.md`, `scripts/dev_local_postgres.sh`, `backend/tests/conftest.py`) and now come from `backend/.env` / the environment. They remain in git history; rotate the dev DB password and decide whether to scrub history before making the repository public.
- **Authentication.** Clerk session JWTs are verified (RS256, JWKS). The code does not check audience or authorized-party claims. Authorization is database-driven on every request; disabled users are refused.
- **Authorization and scope** are enforced in SQL (`visibility_clause`); out-of-scope records return 404.
- **Row-level security** is enabled on application tables by migrations `0002` to `0005`, with no policies, so direct PostgREST or anon-key access to the tables is denied. The backend role is expected to bypass RLS (table owner or equivalent).
- **Audit hash chain** with append-only trigger and verification endpoint (see ARCHITECTURE.md); the API states its limits.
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

