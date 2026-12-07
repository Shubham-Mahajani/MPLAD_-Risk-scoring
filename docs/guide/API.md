# API and permissions
Roles, permission matrix and the API route table.

[Back to README](../../README.md)

## 1. Who it is for

Five roles exist (`backend/app/shared/enums.py`). A user who signs in without a role sees the awaiting-access screen until a Platform Administrator assigns one.

| Role | Scope | In plain terms |
|---|---|---|
| `MP_OFFICE` | Districts (via constituency or district assignment) | Recommends works; follows what happens to them |
| `DISTRICT_AUTHORITY` | Districts (a state assignment expands to its districts) | Feasibility review, sanction, agency assignment, status changes, payments; verifies or rejects reported progress |
| `IMPLEMENTING_AGENCY` | Only projects with an ACTIVE assignment to the user's agency | Reports physical progress (pending until a District Authority decides); sees own works |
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
| `project.verify_progress` (decide progress updates, verification queue) | DA only (not ADM, AUD, MP or IA; the caller must also be inside the project's district scope) |
| `ingestion.upload` (preview, list, confirm) | DA, AUD |
| `dashboard.view` | MP, DA, IA, AUD |
| `risk.run` | AUD, ADM (ADM only on synthetic projects) |
| `risk.view` (queue, assessments, history) | AUD, DA |
| `risk.view_config` (configs, benchmarks, price indices) | AUD, DA, ADM |
| `risk.manage_config` (create configs, benchmarks, price indices) | ADM |
| `investigation.view` | AUD, DA |
| `investigation.create`, `.manage`, `.note`, `.outcome` | AUD |
| `evidence.view`, `.upload`, `.verify` | DA, IA, AUD (new versions use `.upload`, the history uses `.view`) |
| `ai.brief` | AUD |
| `report.export` | AUD, DA |
| `audit.view` | All roles (scoped, see 6i) |
| `audit.verify` | AUD, DA, ADM |
| `users.manage` | ADM |
| `reference.view` (jurisdictions, agencies) | All roles |

Notes taken from the code:

- `RBAC_MATRIX.md` marks some capabilities "Optional" or "If authorised". The implementation treats these as denied (for example DA cannot create recommendations and has read-only access to investigations).
- Roles are not hierarchical. A permission is allowed only if the role is listed.
- `project.verify_progress` is deliberately DA-only: Platform Admin is a metadata-only role and gets `403`; AUD, MP and IA get `403`. A DA cannot decide a progress update they submitted themselves (`403 FORBIDDEN`).
- A route for a record outside the caller's scope returns `404 NOT_FOUND`, not `403`, so existence is not leaked.

Base path `/api/v1`. All routes require a Bearer token except `GET /health`, `GET /api/clerk/config`, the Clerk proxy under `/api/__clerk` (production only) and the FastAPI docs (`/api/v1/docs`, `/api/v1/openapi.json`). "Permission" is the key in `rbac.py`. Paths below are verified against the routers in `backend/app/features/*/router.py`; the full shapes are in `contracts/openapi.yaml` (contract version 0.4.0 includes the evidence-version and progress-verification routes).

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
| Projects | `POST /projects/{id}/progress-updates` | `project.update_progress` | Report physical progress (stored `UNVERIFIED`) |
| Progress | `GET /projects/{id}/progress-updates` | `project.view_progress` | Updates newest first with status, reported and verified values, reporter and verifier names |
| Progress | `POST /projects/{id}/progress-updates/{progress_id}/verify` | `project.verify_progress` | Body `{decision: VERIFY or REJECT, verified_physical_progress?, note?}`; 403 wrong role or own update, 404 out of scope, 409 project terminal or update already decided, 422 note rules |
| Progress | `GET /progress-updates` | `project.verify_progress` | Verification queue (`status` default `UNVERIFIED`, `district_id`, `page`, `page_size`); oldest first; `meta.total` |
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
| Dashboard | `GET /dashboard/summary` | `dashboard.view` | Scoped aggregates; DA also gets `progress_verification` `{pending, verified_30d, rejected_30d}` |
| Investigations | `GET /investigations` | `investigation.view` | List (status, project, reviewer filters) |
| Investigations | `POST /investigations` | `investigation.create` | Open a case |
| Investigations | `GET /investigations/{id}` | `investigation.view` | Case with notes, history, evidence, assessment |
| Investigations | `PATCH /investigations/{id}/assign` | `investigation.manage` | Assign reviewer |
| Investigations | `PATCH /investigations/{id}/status` | `investigation.manage` | Change status |
| Investigations | `POST /investigations/{id}/notes` | `investigation.note` | Add note or information request |
| Investigations | `POST /investigations/{id}/outcome` | `investigation.outcome` | Record outcome and close |
| Evidence | `GET /evidence` | `evidence.view` | List current versions (project, investigation filters; `include_history=true` for all); each item has `version`, `version_count` |
| Evidence | `POST /evidence` | `evidence.upload` | Upload (multipart) |
| Evidence | `GET /evidence/{id}/versions` | `evidence.view` | Version history of the document, newest first (any version id) |
| Evidence | `POST /evidence/{id}/versions` | `evidence.upload` | Upload a new version (multipart `file`, optional `change_note` up to 500); 409 closed investigation or identical SHA-256, 404 not visible |
| Evidence | `GET /evidence/{id}/download` | `evidence.view` | Download the file of that version |
| Evidence | `POST /evidence/{id}/verify` | `evidence.verify` | Recompute and compare SHA-256 of that version only |
| AI | `POST /investigations/{id}/ai-brief` | `ai.brief` | Generate evidence-grounded draft |
| Reports | `GET /reports/investigations/{id}?format=json\|pdf` | `report.export` | Investigation report |
| Reports | `GET /reports/risk-queue.csv` | `report.export` | Queue export |
| Audit | `GET /audit-events` | `audit.view` | Scoped trail |
| Audit | `GET /audit-events/verify` | `audit.verify` | Verify hash chain |
| Clerk | `GET /api/clerk/config` | none | Frontend Clerk bootstrap (outside `/api/v1`) |

