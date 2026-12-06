# API Contracts

## Rules

Base path `/api/v1`; JSON except file uploads; snake_case payloads;
opaque IDs; auth and scope checks on every protected route; ISO 8601
timestamps; stable error codes; pagination uses page/page_size/total.
OpenAPI is the contract source of truth.

## Response shapes

Success:

``` json
{"data": {}, "meta": {"request_id": "req_example"}}
```

List:

``` json
{"data": [], "meta": {"page": 1, "page_size": 20, "total": 0, "request_id": "req_example"}}
```

Error:

``` json
{"error": {"code": "VALIDATION_ERROR", "message": "Invalid input.", "details": [], "request_id": "req_example"}}
```

## Initial endpoints

  ----------------------------------------------------------------------------------------------
  Method                  Path                                           Purpose
  ----------------------- ---------------------------------------------- -----------------------
  GET                     `/health`                                      Health check

  GET                     `/auth/me`                                     Current user and scope

  GET                     `/projects`                                    List permitted projects

  POST                    `/projects`                                    Create project where
                                                                         permitted

  GET                     `/projects/{project_id}`                       Project detail

  POST                    `/projects/{project_id}/assignments`           Assign IA where
                                                                         permitted

  POST                    `/ingestion/preview`                           Upload and validate
                                                                         workbook

  POST                    `/ingestion/{batch_id}/confirm`                Confirm import

  GET                     `/ingestion/{batch_id}`                        Import summary

  POST                    `/risk-assessments`                            Run analysis

  GET                     `/risk-assessments/{assessment_id}`            Assessment detail

  GET                     `/risk-queue`                                  Filtered risk queue

  POST                    `/investigations`                              Create investigation

  GET                     `/investigations/{investigation_id}`           Investigation detail

  POST                    `/investigations/{investigation_id}/notes`     Add note

  POST                    `/investigations/{investigation_id}/outcome`   Record human outcome

  POST                    `/evidence`                                    Upload evidence

  GET                     `/audit-events`                                Permitted audit events
  ----------------------------------------------------------------------------------------------

## Example detector result

``` json
{
  "detector_type": "PAYMENT_PROGRESS_GAP",
  "available": true,
  "raw_metric": {"payment_ratio": 0.80, "physical_progress_ratio": 0.45, "gap": 0.35},
  "normalised_score": 78,
  "severity": "HIGH",
  "confidence": "MEDIUM",
  "reason": "Recorded payments are materially ahead of reported physical progress.",
  "evidence_refs": ["payment:pay_04", "progress:prog_02"]
}
```

## Endpoint behaviour

-   Ingestion preview validates type/size, hashes original, parses
    workbook, returns row-level errors. Do not persist business records
    until confirmation.
-   Confirm re-checks permission and batch state, prevents double
    confirmation and persists accepted records.
-   Risk assessment stores detector outputs, evidence, config version
    and coverage.
-   Investigation outcome requires authorised reviewer, allowed enum and
    non-empty rationale; it must not change project sanction state.

## Error codes

`AUTH_REQUIRED`, `FORBIDDEN`, `NOT_FOUND`, `VALIDATION_ERROR`,
`DUPLICATE_IMPORT`, `INVALID_STATE_TRANSITION`, `INSUFFICIENT_DATA`,
`FILE_TOO_LARGE`, `UNSUPPORTED_FILE_TYPE`, `ANALYSIS_FAILED`,
`INTERNAL_ERROR`.

## Contract changes

Route, field, enum or response changes require a PR and updates to
OpenAPI, frontend types, backend schemas and tests together.
