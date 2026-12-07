# Feature flows

Step-by-step behaviour of every feature, with diagrams, as implemented in code. Section references such as 5j or 6i in these guides refer to the headings below or to the file names given in the README.

[Back to README](../../README.md)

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
| Report progress | `POST /projects/{id}/progress-updates` | IA only | Project must be assigned to the caller's agency; not in a terminal status; percentage 0 to 100; optional evidence id on the same project (a current, ACTIVE, non-case version); stored as `UNVERIFIED` |
| Verify or reject progress | `POST /projects/{id}/progress-updates/{pid}/verify` | DA only | See "Progress verification" below |

Cross-cutting behaviour:

- Feasibility, sanction and status changes take a row lock and bump `version`. If the client sends `expected_version` on one of these and it is stale, the API returns 409 ("changed by someone else"). Agency assignment, payments and progress reports do not bump `version` and do not accept `expected_version` (payments and progress still take the row lock).
- Each action writes an audit event: `PROJECT_FEASIBILITY_REVIEWED`, `PROJECT_SANCTION_DECIDED`, `PROJECT_AGENCY_ASSIGNED`, `PROJECT_STATUS_CHANGED`, `PROJECT_PAYMENT_RECORDED`, `PROJECT_PROGRESS_REPORTED`, `PROJECT_PROGRESS_VERIFIED`, `PROJECT_PROGRESS_REJECTED`.
- As implemented, an agency can be assigned directly from `RECOMMENDED` (the code does not require feasibility or sanction first). That is a gap against the intended process and is listed under known limitations.
- Workbook imports can create projects in any valid status, so the lifecycle above describes in-app actions, not imported history.

#### Progress verification (District Authority)

Implementing Agencies *report* physical progress; a District Authority inside the project's district scope *decides*. This is a human review of reported progress, not a finding about people. Permission: `project.verify_progress` (DA only).

```mermaid
stateDiagram-v2
  [*] --> UNVERIFIED: IA reports progress
  UNVERIFIED --> VERIFIED: DA verifies (reported or corrected value)
  UNVERIFIED --> REJECTED: DA rejects (reason required)
  VERIFIED --> [*]: decision is final
  REJECTED --> [*]: IA may report again
```

```mermaid
sequenceDiagram
  participant IA as Implementing Agency
  participant API as FastAPI
  participant DA as District Authority
  participant R as Risk engine
  IA->>API: POST /projects/{id}/progress-updates
  API-->>IA: 201, status UNVERIFIED
  DA->>API: GET /progress-updates (queue, oldest first)
  DA->>API: POST /projects/{id}/progress-updates/{pid}/verify {decision, value?, note?}
  API->>API: lock project and update, check scope and state
  API-->>DA: 200, VERIFIED or REJECTED (audited)
  Note over API: projects.updated_at bumped, so the risk assessment shows as stale
  DA->>R: (auditor re-runs analysis)
  R->>R: payment-progress detector reads latest VERIFIED figure
```

Rules enforced in code (`project_management/verification.py`):

- The project must be `ACTIVE` and not `COMPLETED`, `CANCELLED` or `REJECTED`, else `409 INVALID_STATE_TRANSITION`. A project outside the caller's district scope returns `404`. A progress update that is not on the path project returns `404`.
- The update must be `UNVERIFIED`; an already decided update returns `409` (decisions are final; a new report supersedes it).
- `REJECT` requires a non-empty `note` (`422`) and must not carry a verified value. `VERIFY` without a value verifies the reported value; `VERIFY` with a different value requires a `note` (`422`). Values are 0 to 100; notes up to 1000 characters.
- A user cannot decide an update they submitted themselves (`403 FORBIDDEN`). Platform Admin, Auditor, MP Office and Implementing Agency get `403`.
- Success stores `verification_status`, `verified_physical_progress` (null when rejected), `verified_by_user_id`, `verified_at`, `verification_note`, bumps `projects.updated_at` (no `version` bump) and writes `PROJECT_PROGRESS_VERIFIED` or `PROJECT_PROGRESS_REJECTED` with `{project_id, progress_id, reported, verified, note_present}`. Two simultaneous decisions give one `200` and one `409`.
- The queue (`GET /progress-updates`) lists UNVERIFIED updates on projects that can still be decided, oldest first, with the reported value, the project's last verified value, age in days and the reporting agency. The dashboard `progress_verification.pending` count uses the same filter; `verified_30d` and `rejected_30d` count decisions in the last 30 days.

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

#### Payment vs progress gap (`PAYMENT_PROGRESS_GAP`, 1.1.0, weight 30)

`gap = (sum of payments / sanctioned_amount) - (progress / 100)`. The progress figure is the latest update with status VERIFIED, using its `verified_physical_progress` (falling back to the reported value when that is null, as for imported rows); the explanation says whether the figure is verified or reported (unverified), and notes when an authority corrected the agency's figure. REJECTED updates are ignored entirely. If only unverified updates exist, the latest unverified one is used (confidence LOW, as before). If every update was rejected the detector is unavailable ("not treated as 0% progress"). The detector version moved from 1.0.0 to 1.1.0 because outputs changed. Score = `clamp((gap - gap_tolerance) / (gap_full_score - gap_tolerance) * 100)`, so a gap up to 10 points scores 0 and a gap of 50 points or more scores 100. Unavailable if the sanctioned amount is missing, no progress has ever been reported, or all of it was rejected ("not treated as 0% progress"). Confidence drops to LOW if progress is unverified or older than `stale_progress_days` before the latest payment. The caveat always notes that staged payments, advances and reporting lag can explain a gap.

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
| Average reported progress | Mean of the latest non-rejected progress update per project; only for roles with `project.view_progress` |
| Progress verification | `{pending, verified_30d, rejected_30d}` in scope; only for roles with `project.verify_progress` (DA) |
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
- **Versioning.** A logical document (a *group*, `document_group_id`) can have many immutable versions; each version is its own row with its own file, SHA-256, uploader and time. Exactly one version per group is `is_current`. Old versions are never edited or deleted and stay downloadable and verifiable.

```mermaid
sequenceDiagram
  participant U as DA / IA / AUD
  participant API as FastAPI
  participant S as File storage
  participant L as Ledger
  U->>API: POST /evidence/{id}/versions (file, change_note?)
  API->>API: visible? investigation open? type and size checks
  API->>API: SHA-256 equal to current version? then 409
  API->>S: store bytes under an opaque key
  API->>API: lock current row, clear its is_current, insert v(n+1) current
  API->>L: EVIDENCE_VERSION_UPLOADED
  API-->>U: 201, new version
```

  `POST /evidence/{id}/versions` takes any version id of the document and always builds on the group's current version. It needs `evidence.upload` and visibility of the document (IA gets `404` on investigation-linked evidence); a `CLOSED` investigation returns `409`, and so does a file whose SHA-256 equals the current version. A reference-only current version (no file) can receive its first real file as the next version. `GET /evidence` lists current versions only (`include_history=true` returns all) with `version` and `version_count`; `GET /evidence/{id}/versions` returns the history newest first. Download and verify work on any version id and verify only marks that version. Progress updates and investigation references keep pointing at the exact version row used; the AI brief reads only current versions' extracted text. The audit event is `EVIDENCE_VERSION_UPLOADED` with `{group_id, from_version, to_version, sha256_prev, sha256_new, change_note}`.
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
- **Events recorded** include sign-in and access changes, recommendations and every lifecycle action, ingestion preview/confirm and per-record changes, risk runs, config/benchmark/index creation, investigation actions, evidence upload/new version/download/verify, progress reported/verified/rejected, AI brief generation, report exports and admin support views.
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

