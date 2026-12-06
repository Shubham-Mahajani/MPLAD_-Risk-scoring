# Product Requirements Document

## Vision

Help authorised public-works reviewers find and understand projects that
deserve closer examination by converting project/execution data into
explainable signals and a traceable investigation workflow.

## Personas

-   **District Auditor:** prioritised queue, evidence explanations,
    filters and investigation outcomes.
-   **District Authority:** overview of projects, assignments, progress
    and unresolved review items.
-   **Implementing Agency:** access to its assigned works and ability to
    submit progress/supporting records.
-   **MP Office:** visibility into recommended works and permitted
    status.
-   **Platform Administrator:** manages users, roles, scopes and
    technical configuration.

## MVP modules

### Authentication and RBAC

Sign-in/out, user role and jurisdiction scope, backend permission
checks, demo accounts. UI hiding alone is not security.

### Project register

Search/filter by project ID, district, category, agency and status.
Detail view includes scope, amount, quantity, location, dates, IA and
source provenance.

### Ingestion

Accept `.xlsx` and `.csv`; preview and validate; support Projects,
Payments, Contractors, Progress and Documents sheets; report row-level
errors; preserve import batch metadata; avoid silent overwrites.

### Risk analysis

Run cost outlier, payment-progress gap, duplicate scope and contractor
concentration detectors. Store detector outputs, evidence, scoring
version and assessment timestamp.

### Dashboard

Risk queue, detector/severity filters, summary counts and data coverage.
Never describe score as probability of fraud.

### Investigation

Create and assign case, add notes/evidence, request information, record
human outcome and rationale, preserve decision history.

### Evidence integrity

Preserve original files, compute SHA-256 at intake, track versions and
append audit events.

### Bounded AI assistant

Summarise retrieved facts, explain detector results, identify missing
information and draft an evidence-linked brief. It cannot invent
evidence, calculate core risk scores or decide outcomes.

## User journeys

1.  **Upload:** authorised user uploads workbook → validation preview →
    confirms → records persist → reviewer runs assessment.
2.  **Investigate:** reviewer opens risk queue → inspects evidence →
    creates case → adds notes/requests → reviews optional AI draft →
    records human outcome.
3.  **Assign:** District Authority records authorised assignment of an
    IA → assignment actor, time and rationale are stored → IA sees only
    its assigned works.

## Functional priorities

  ID      Requirement                             Priority
  ------- --------------------------------------- --------------
  FR-01   Authentication and backend RBAC         Must
  FR-02   Project register/detail                 Must
  FR-03   Excel/CSV ingestion                     Must
  FR-04   Four deterministic detectors            Must
  FR-05   Explainable dashboard                   Must
  FR-06   Investigation and human outcome         Must
  FR-07   File SHA-256 and audit events           Should
  FR-08   AI evidence summary                     Should
  FR-09   Full recommendation/sanction workflow   Could
  FR-10   Live government integration             Out of scope

## Acceptance criteria

Upload sample workbook; report invalid rows; import valid rows without
unintended duplicates; show projects/payments; produce reproducible
detector results; explain at least one flag with source evidence; create
investigation and outcome; enforce backend role/scope tests; visibly
label synthetic data.
