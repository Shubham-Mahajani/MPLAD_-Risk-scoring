# Data Ingestion Specification

## Formats

MVP accepts `.xlsx` and `.csv`. Optional later: JSON. Reject `.xlsm`
unless safe handling is specifically implemented. Never execute macros.

## Workbook sheets

### Projects

Required suggested columns: `project_id`, `title`, `description`,
`category`, `state`, `district`, `sanctioned_amount`, `quantity`,
`unit_of_measure`, `project_status`. Optional: `estimated_amount`,
`latitude`, `longitude`, `start_date`, `expected_end_date`,
`implementing_agency_id`, and specification fields.

### Payments

`payment_id`, `project_id`, `amount`, `payment_date`; optional
`contractor_id`, `payment_stage`, `invoice_reference`.

### Contractors

`contractor_id`, `contractor_name`; optional `registration_reference`.

### Progress

`progress_id`, `project_id`, `progress_date`,
`physical_progress_percent`; optional `milestone`,
`verification_status`.

### Documents

`document_id`, `project_id`, `document_type`, `filename_or_reference`;
optional `document_date`, `description`. A reference is not proof the
file itself was uploaded.

## Pipeline

1.  Authenticate and authorise uploader.
2.  Validate extension, MIME, size and file signature.
3.  SHA-256 original bytes.
4.  Store original file.
5.  Parse with Pandas/openpyxl.
6.  Validate sheets/columns and rows.
7.  Normalise dates, IDs, categories, currency and units while
    preserving originals.
8.  Resolve references and duplicate IDs.
9.  Show preview with errors/warnings.
10. User confirms.
11. Persist accepted rows and import summary.
12. Run integrity checks and permit analysis.

## Validation

Check missing sheets/columns, blank/duplicate IDs, unknown project
references, invalid/negative amounts, invalid dates, progress outside
0--100, invalid coordinates, unsupported units, end before start,
unparseable numeric values and formula cells in required fields.

Classify as Error (reject row), Warning (import with caveat) or Info
(normalisation/optional omission).

## Duplicate policy

Never silently overwrite. For first MVP, reject conflicting duplicate
source IDs and report them. A deliberate correction/version flow can be
added later.

## Tools

Pandas, openpyxl, Pydantic/custom validators; SQLAlchemy/Alembic if
PostgreSQL; service-level validation and indexes if MongoDB.

## Synthetic data

Create 50--100 clearly synthetic projects with payments, progress,
contractors and evidence metadata. Include ordinary, anomalous and
incomplete cases. Use fictional names/places and clearly label the
dataset.
