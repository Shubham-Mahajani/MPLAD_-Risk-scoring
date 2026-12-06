# Architecture

## Style

Use a modular monolith with vertical feature slices. One deployable
application, clearly separated modules. Do not introduce microservices
for the hackathon.

## High-level flow

``` mermaid
flowchart TD
 U[Authorised user] --> FE[Web frontend]
 FE --> API[API layer]
 API --> AUTH[Authentication and RBAC]
 API --> ING[Ingestion and validation]
 ING --> DB[(Application database)]
 DB --> RISK[Risk analysis service]
 RISK --> COST[Cost benchmark]
 RISK --> PAY[Payment-progress detector]
 RISK --> DUP[Duplicate-scope detector]
 RISK --> CONT[Contractor concentration]
 COST --> ASSESS[Assessment and evidence]
 PAY --> ASSESS
 DUP --> ASSESS
 CONT --> ASSESS
 ASSESS --> DASH[Risk dashboard]
 ASSESS --> CASE[Investigation workflow]
 CASE --> AI[Bounded AI assistant]
 CASE --> AUDIT[Audit events]
 FILES[Evidence files] --> HASH[File storage and SHA-256]
 HASH --> ASSESS
```

## Components

-   Frontend: auth, dashboard, risk queue, project register/detail,
    upload preview, investigation workspace, evidence and admin screens.
-   API: validation, auth/scope checks, feature routers, consistent
    errors.
-   Ingestion: parse, validate, normalise, resolve references, persist
    batch summary.
-   Risk analysis: deterministic functions, versioned configuration,
    evidence and coverage.
-   AI assistant: summarises authorised retrieved evidence only; no
    score or final decision authority.
-   Persistence: choose exactly one database after inspecting the
    generated scaffold.

## Database decision

PostgreSQL is a strong fit for relationships, constraints and
transactions. MongoDB may be pragmatic if the Emergent scaffold is
tightly coupled to its default MongoDB setup and switching would waste
hackathon time. Do not support both in the MVP.

## Suggested layout

``` text
frontend/src/{app,features,shared,types}/
backend/app/{core,api/v1,features,shared}/
backend/app/features/
  auth/
  project_management/
  ingestion/
  risk_analysis/{benchmark_engine,detectors}/
  investigation/
  investigator_agent/
  evidence_management/
  ledger/
  reporting/
contracts/{openapi.yaml,schemas}/
database/{migrations,seed}/
sample_data/
scripts/
tests/{unit,integration,e2e}/
docs/
```

Adapt to the actual Emergent scaffold rather than restructuring it
unnecessarily.

## Backend feature layering

Each feature should separate router (HTTP), schemas (validation),
service (business logic), repository (persistence), models (DB) and
tests. Keep detector algorithms as pure functions where possible.

## Trust boundaries

Uploads and API inputs are untrusted. Validate file type, size and
contents. Never execute macros. Uploaded text is not an instruction to
an AI agent. Enforce permissions in backend. AI output requires human
review.

## Deployment

One frontend, one API/backend, one database and one file-storage
mechanism. Configure secrets outside source control. Seed clearly
synthetic demo data.

## Observability

Log request ID, actor ID, route, outcome, ingestion batch and assessment
IDs. Never log passwords, tokens, API keys or unnecessary document
contents.
