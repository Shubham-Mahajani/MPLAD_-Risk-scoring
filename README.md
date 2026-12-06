# MPLADS Risk Intelligence

AI-assisted public-works audit triage. The platform identifies
explainable risk signals in project costs, payments, physical progress,
scope overlap and contractor concentration. It supports human review; it
does not declare fraud, sanction works, freeze payments or replace
official MPLADS systems.

## Read first

1.  docs/PROJECT_CHARTER.md
2.  docs/PRD.md
3.  docs/ARCHITECTURE.md
4.  docs/DATA_MODEL.md
5.  docs/API_CONTRACTS.md
6.  docs/RBAC_MATRIX.md
7.  docs/RISK_ENGINE.md
8.  docs/INGESTION_SPEC.md
9.  docs/INVESTIGATION_WORKFLOW.md
10. docs/SECURITY_AND_AUDIT.md
11. docs/TEAM_WORKFLOW.md
12. docs/IMPLEMENTATION_ROADMAP.md
13. docs/DEMO_RUNBOOK.md
14. docs/DECISIONS_AND_OPEN_QUESTIONS.md
15. PROJECT_CONTEXT.md

## Principles

-   Risk signals are not proof of wrongdoing.
-   Every flag must show its calculation and evidence.
-   Missing data is not zero risk.
-   Project and investigation lifecycles are separate.
-   Backend enforces role and jurisdiction scope.
-   Preserve original uploads and SHA-256 hashes.
-   Clearly label synthetic data.
-   Never commit secrets.

## Structure

``` text
mplads-risk-intelligence/
├── README.md
├── PROJECT_CONTEXT.md
├── CONTRIBUTING.md
├── docs/
├── frontend/
├── backend/
├── contracts/
├── database/
├── sample_data/
├── scripts/
└── tests/
```

Adapt this illustrative structure to the actual Emergent scaffold. Do
not restructure working code without a clear reason.
