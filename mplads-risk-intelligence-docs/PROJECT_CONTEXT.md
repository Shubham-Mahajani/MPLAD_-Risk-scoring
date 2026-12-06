# PROJECT_CONTEXT --- MPLADS Risk Intelligence

Use this compact context in coding agents. Read relevant detailed docs
before changing architecture/contracts.

## Product

AI-assisted public-works audit triage. Ingests project, contractor,
payment, progress and evidence data; calculates explainable signals;
supports human investigation. Not an official sanction/payment system
and does not declare fraud.

## Guardrails

-   Human-in-the-loop only.
-   No autonomous sanction/rejection/payment freeze/blacklisting.
-   Score is not probability of fraud.
-   Synthetic data visibly labelled.
-   Missing data is unavailable/low coverage, not zero risk.
-   Backend enforces RBAC and jurisdiction/agency scope.
-   AI summarises retrieved evidence only; cannot calculate risk or
    decide outcomes.
-   Preserve original uploads and SHA-256.
-   Never commit secrets.

## Detectors and initial weights

Cost outlier 35%; payment vs physical progress 30%; duplicate scope 20%;
contractor concentration 15%.

## Modules

Auth/RBAC, project management, ingestion, risk analysis, benchmark
engine, four detectors, dashboard, investigation, evidence, bounded
investigator assistant, reporting and audit events.

## Team

Project lead: risk engine and benchmarks. Swarup:
frontend/dashboard/project/ingestion UI. Shubham: evidence/AI
assistant/reporting. One integration owner controls central router, app
entrypoint, shared schemas, dependencies, migrations and deployment.

## Engineering

Modular monolith; feature folders; contract-first APIs; OpenAPI/shared
enums authoritative; one owner per shared file; feature branches and
PRs; no unilateral API changes; deterministic pure detector functions;
explicit availability, reason, evidence and coverage. Choose one
database after inspecting Emergent scaffold.

## Agent instructions

1.  Inspect repo and report existing structure.
2.  Read relevant docs and identify conflicts.
3.  Work only in assigned feature scope.
4.  Do not edit protected shared files without approval.
5.  Do not invent fields, endpoints or enum values.
6.  Add tests and report changed files.
7.  Do not claim success without running/verifying.
