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

- An earlier internal backend review (its file, `BACKEND_REVIEW2.md`, is no longer in the repository) recorded the unit suite as 78 passed, 1 skipped, with integration tests not run. The current unit result is given in SETUP.md (318 passed, 1 skipped on 2026-12-07).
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

### Fixed (from the internal backend review and a follow-up security pass)

- **Case-evidence leak in project detail.** `project_detail` documents are now ACTIVE-only and exclude investigation-linked evidence unless the role holds `investigation.view`, matching the `/evidence` endpoints (`project_management/service.py`, `project_documents_stmt`). Tests: `tests/unit/test_fix_case_evidence_visibility.py`.
- **Filename control characters.** Uploaded filenames are sanitised (control, bidi and line-separator characters, quotes, path separators and `..` removed; length capped; Devanagari kept) and downloads use an RFC 6266/5987 `Content-Disposition` (`evidence_management/service.py`, `sanitize_filename`, `content_disposition`). Tests: `tests/unit/test_fix_filenames.py`.
- **AI prompt trust boundary.** Only server-derived ids, statuses, numbers and engine output are in the trusted JSON; every user-entered string (titles, descriptions, filenames, reasons, notes, source descriptions, extracted text) is in capped, delimiter-stripped untrusted blocks (`investigator_agent/service.py`, `build_prompt`). Tests: `tests/unit/test_fix_ai_prompt_boundary.py`.
- **`CLOSED` in `allowed_transitions`.** Removed; closing is via the outcome endpoint (`investigation/service.py`). Test: `tests/unit/test_fix_status_and_verify.py`.
- **Audit verify scope leak.** For district-scoped roles the broken-event id and time are blanked (keys kept) when the event is outside their scope (`ledger/router.py`). Test: same file.

### Known issues (remaining)

- Clerk JWT audience and authorized-party claims are still not checked (auth deliberately left unchanged).
1. AI brief: free-text output is not screened for verdict language (only citations are grounded); no rate limit or idempotency (a double click makes two paid calls); the LLM call runs while a database session is open; failed attempts are not audited.
2. `GET /audit-events/verify` is global and unthrottled; any AUD or DA can still learn whether the chain is broken somewhere (the location is now hidden outside their scope), and each call scans the table and writes an audit event.
3. Performance indexes from `0006` are not created concurrently and are not declared in the models, so Alembic autogenerate would propose dropping them.
4. Dashboard average data completeness divides by assessment count including rows with a null completeness score (minor numeric drift).
5. Investigation list does about three lookups per row (project, district, reviewer).
6. First-time evidence upload (`POST /evidence`) does not check that the target investigation is open (new versions do and return 409 for a closed case); PDF text extraction runs in the request thread with only a page cap.
7. Evidence versioning: any role with `evidence.upload` who can see a non-case document can supersede it (an Implementing Agency can add a version to a District Authority's or Auditor's document on the same project); the earlier version is kept and audited, but there is no same-uploader restriction. Files of superseded versions are kept in storage indefinitely (no purge). The workbook importer diffs against the current version of a document and a withdrawal withdraws every version of the group.
8. Progress verification limits: decisions are final (no un-verify or re-decide; the agency must report again); no bulk verify; the self-verification block rarely applies because only agencies report and only authorities decide; verification is by a single District Authority with no second reviewer; imported and pre-0008 progress stays `UNVERIFIED` unless the workbook said `VERIFIED` (then it counts as verified with no verifier recorded). Pending updates on a `COMPLETED`, `CANCELLED` or `REJECTED` project cannot be decided and are hidden from the queue.
9. Frontend polish and performance: static help tables can grow tall on very long text; a narrow column can clip text without an ellipsis; Clerk is in the initial bundle (a load-time cost); the cold-load target of 1.6 s or less is not fully met (no benchmark results are stored in the repository).

### Known limitations and next steps

- Synthetic data only; no real-data connectors; thresholds, weights and bands are demo values, not calibrated.
- Agency assignment is allowed from `RECOMMENDED`; the intended feasibility-then-sanction order is not enforced for assignment.
- Agency-submitted progress starts `UNVERIFIED`; the payment-versus-progress detector's confidence stays LOW for any project whose progress no District Authority has verified. See issue 8 above for the verification limits.
- Reference-only workbook documents carry no file (they can receive one as a new version).
- The district map is schematic, not geographic; it is thin with four districts.
- Hindi coverage is unreviewed and backend text and PDFs are English only.
- Accessibility is self-assessed, not tested with assistive technology or certified.
- AI brief depends on an external LLM key and has the gaps listed above; its live path has not been tested here.
- No frontend automated tests; no CI configuration is present in the repository; no rate limiting or production deployment configuration.
- Integration and end-to-end tests need a database and, for e2e, a live environment; recorded results are historical.
- Contract drift: `contracts/openapi.yaml` is the source of truth by policy, but it should be re-checked against the routers after each change.
- Next steps (candid): fix the known issues above; confirm access terms and licences before any real-data work; run an assistive-technology review; add CI that runs the unit suite and a migration round trip.

### License and attribution

- License: **not yet chosen** (placeholder). No license file is present; until the team adds one, all rights are reserved by the authors.
- Data: all sample data is synthetic and fictional; it is not derived from any government system.
- Third-party services and libraries (Clerk, Supabase, FastAPI, React and others) remain under their own licences and terms.

