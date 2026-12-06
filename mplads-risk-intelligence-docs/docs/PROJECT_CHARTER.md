# Project Charter

## Product

MPLADS Risk Intelligence is an AI-assisted audit-triage platform for
public works. It consolidates project, contractor, payment, progress and
evidence data; runs explainable risk detectors; and helps authorised
reviewers prioritise further examination.

It is a decision-support layer, not an official sanctioning system,
payment gateway, fraud adjudication authority or replacement for
e-SAKSHI/PFMS.

## Problem

Reviewers may need to compare project records, estimates, bills, payment
records, progress updates, measurement documents, photographs and
completion reports spread across different sources. Manual review of
every work with equal depth is inefficient. The MVP surfaces patterns
that merit human verification.

## Institutional roles (product model)

-   MP Office: recommends development works and tracks permitted status.
-   District Authority / Implementing District Authority (IDA): reviews
    feasibility, sanctions where authorised and designates an eligible
    Implementing Agency under applicable rules.
-   Implementing Agency (IA): executes assigned work and submits
    progress, bills, payment requests and completion evidence.
-   District Auditor / Reviewer: examines risk signals, inspects
    evidence and records review outcomes.
-   Platform Administrator: manages accounts, roles, scopes and
    technical settings; does not make government project decisions.

Exact authority and terminology must be configured to applicable rules
and local process.

## Goals

1.  Ingest project/payment data from Excel and CSV.
2.  Validate and normalise records.
3.  Provide project register and detail views.
4.  Calculate four transparent risk detectors.
5.  Explain each flag with calculations, evidence and coverage.
6.  Support investigation notes and human decisions.
7.  Preserve source-file provenance and audit events.
8.  Demonstrate with synthetic data.

## Non-goals

-   Live e-SAKSHI, PFMS, banking or treasury integration.
-   Automated sanction, rejection, blacklisting or payment stoppage.
-   Automatic declaration of fraud.
-   A single nationwide construction-cost benchmark.
-   Predictive fraud modelling.
-   Blockchain or complex distributed ledger.
-   Production-grade government deployment/certification.

## Success criteria

A reviewer can sign in, upload a workbook, see validation feedback,
inspect projects/payments, run analysis, understand a flagged project,
create an investigation, add notes, record a human outcome and inspect
the audit trail.

## Guardrails

Use terms such as "risk signal", "potential anomaly" and "requires
verification". Show benchmark cohort, sample size, detector version and
evidence. Do not treat missing data as a clean result. Synthetic records
must be visibly labelled.
