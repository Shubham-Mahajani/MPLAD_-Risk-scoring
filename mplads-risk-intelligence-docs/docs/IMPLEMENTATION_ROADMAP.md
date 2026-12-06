# Implementation Roadmap

## Stage 0 --- Repository and team foundation

Create private repo, invite collaborators, create branches, add
docs/README/.gitignore, agree file ownership and PR rules, test
Emergent-to-GitHub save, inspect scaffold and decide database. **Exit:**
all three can clone/branch/push; a test PR merges; no secrets committed;
docs reviewed.

## Stage 1 --- Architecture freeze and scaffold

Create frontend/backend skeleton, health endpoint, config/env example,
DB connection/schema, central router, basic auth and repeatable tests.
**Exit:** app starts, health responds, DB works and demo user
authenticates.

## Stage 2 --- Data model and ingestion

Implement project/contractor/payment/progress/import/evidence metadata;
sample workbook; Excel/CSV parsing; validation preview; confirm import;
duplicate policy; seed data/tests. **Exit:** valid workbook imports;
invalid rows reported; no silent duplicate/overwrite; relationships
valid.

## Stage 3 --- Project register and RBAC

Project list/detail, filters, jurisdiction/agency scope, assignment
representation and backend permission tests. **Exit:** each role sees
permitted data; IA cannot access another IA's project; MP cannot call
prohibited sanction/assignment routes.

## Stage 4 --- Deterministic risk engine

Build in order: payment-progress; cost outlier; duplicate scope;
contractor concentration; composite scoring/coverage. Add versioned
config, evidence explanations and tests. **Exit:** reproducible results;
missing data explicitly unavailable; every flag explained; score not
labelled fraud probability.

## Stage 5 --- Dashboard and investigation

Risk queue, filters, detector evidence panels, create/assign
investigation, notes, information requests, human outcomes and audit
timeline. **Exit:** reviewer can move from risk signal to evidence to
recorded outcome; investigation does not alter project lifecycle.

## Stage 6 --- Integrity and AI assistant

Original file storage, SHA-256, evidence versioning, append-only audit,
optional snapshot hash, evidence-grounded AI brief and prompt-injection
safeguards. **Exit:** hash can be verified; AI cites supplied evidence
IDs; human approves report; AI cannot change score/outcome.

## Stage 7 --- Integration, testing and deployment

Merge PRs, run tests, test role restrictions and upload edge cases, seed
synthetic dataset, configure secrets, deploy, prepare demo
accounts/runbook and tag release. **Exit:** end-to-end demo works,
repository is current, synthetic data labelled, limitations documented.

## Hackathon priority

Working app/database → Excel ingestion → two strong detectors then
remaining detectors → evidence dashboard → investigation → RBAC →
hashing/AI summary → polish/deploy. Avoid blockchain and speculative
integrations.
