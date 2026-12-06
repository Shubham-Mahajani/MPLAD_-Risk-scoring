# Data Model and Data Dictionary

## Principles

Use stable internal IDs; retain external source IDs; store currency as
decimal; timestamps in UTC; keep project and investigation statuses
separate; preserve source row/import batch provenance; always store
quantity units; missing is not zero.

## Entities

-   **User:** id, display_name, email, role, jurisdiction_ids, agency_id
    (optional), is_active, created_at.
-   **Jurisdiction:** id, name, district_code, state_code,
    parent_jurisdiction_id.
-   **ImplementingAgency:** id, name, agency_type, district_id,
    registration_reference, is_active.
-   **Contractor:** id, source_contractor_id, name,
    registration_reference, address_or_region.
-   **Project:** id, source_project_id, title, description, category,
    district_id, location_name, latitude, longitude, sanctioned_amount,
    estimated_amount, quantity, unit_of_measure, specifications,
    recommended_at, sanctioned_at, start_date, expected_end_date,
    project_status, implementing_agency_id, ingestion_batch_id,
    timestamps.
-   **ProjectAssignment:** id, project_id, implementing_agency_id,
    assigned_by_user_id, assigned_at, effective_from, effective_to,
    assignment_status, reason.
-   **Payment:** id, source_payment_id, project_id, contractor_id,
    invoice_reference, amount, payment_date, payment_stage, description,
    ingestion_batch_id, source_row_reference.
-   **ProgressUpdate:** id, project_id, reported_physical_progress,
    progress_date, milestone, reported_by, evidence_id.
-   **EvidenceDocument:** id, project_id, investigation_id,
    document_type, original_filename, storage_key, mime_type, file_size,
    sha256, uploaded_by, uploaded_at, version, source_description.
-   **IngestionBatch:** id, original_filename, file_sha256, uploaded_by,
    uploaded_at, status, accepted_rows, rejected_rows, warning_count,
    validation_summary.
-   **RiskAssessment:** id, project_id, assessment_version,
    scoring_config_version, overall_risk_score, risk_band,
    coverage_score, assessed_at, assessed_by, status.
-   **DetectorResult:** id, risk_assessment_id, detector_type,
    raw_metric, normalised_score, severity, confidence, available,
    reason, evidence_refs, calculation_metadata.
-   **Investigation:** id, project_id, risk_assessment_id,
    assigned_reviewer_id, investigation_status, outcome,
    decision_rationale, opened_at, closed_at.
-   **InvestigationNote:** id, investigation_id, author_user_id,
    note_text, created_at.
-   **AuditEvent:** id, actor_user_id, action, entity_type, entity_id,
    occurred_at, request_id, metadata, previous_event_hash, event_hash.

## Enums

-   ProjectStatus: `RECOMMENDED`, `UNDER_FEASIBILITY_REVIEW`,
    `SANCTIONED`, `REJECTED`, `AGENCY_ASSIGNED`, `IN_PROGRESS`,
    `COMPLETION_REPORTED`, `UNDER_VERIFICATION`, `COMPLETED`, `ON_HOLD`,
    `CANCELLED`.
-   InvestigationStatus: `OPEN`, `ASSIGNED`, `UNDER_REVIEW`,
    `AWAITING_INFORMATION`, `ESCALATED`, `CLOSED`.
-   InvestigationOutcome: `SUBSTANTIATED_CONCERN`, `NOT_SUBSTANTIATED`,
    `INSUFFICIENT_EVIDENCE`, `REFERRED_FOR_FURTHER_REVIEW`,
    `CLOSED_ADMINISTRATIVELY`.
-   RiskBand: `LOW`, `MEDIUM`, `HIGH`, `CRITICAL`, `NOT_ASSESSED`.
-   DetectorType: `COST_OUTLIER`, `PAYMENT_PROGRESS_GAP`,
    `DUPLICATE_SCOPE`, `CONTRACTOR_CONCENTRATION`.

## Relationships

Jurisdiction has many projects; agency has many assignments; project has
many payments, progress updates, evidence files and assessments;
assessment has one result per detector; investigation references project
and triggering assessment; investigation has notes/evidence; ingestion
batch creates/updates records.

## Constraints

Unique source project ID within source namespace; payment references
existing project; assignment references project and agency; amounts
non-negative; progress 0--100; valid coordinates; end date not before
start date; duplicate import behaviour explicit. Preserve original
source values when normalising.

This is a logical model. Implement using one selected database. MongoDB
requires application-level validation and indexes; PostgreSQL should use
foreign keys, constraints and migrations.
