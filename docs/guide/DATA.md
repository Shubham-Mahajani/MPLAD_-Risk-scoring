# Data
The synthetic world, sample workbooks, workbook specification and the real-data roadmap.

[Back to README](../../README.md)

### Synthetic world

**Demo world.** The backend seed and the sample workbook use the 4 districts below (2 in Maharashtra, 2 in Karnataka). The dev-only preview (`frontend/src/preview/`) shows a superset: the same 4 plus 3 preview-only Maharashtra districts (Bhimatheer, Sahyadrigad, Wardhagad), with preview ids such as `jur-d-godavarwadi`. Nothing preview-only exists in the database.

- **Jurisdictions** (`app/seed/reference_data.py`): real state names with fictional districts, all flagged synthetic. Maharashtra: `Panchgangapur District` (`SYN-AR-KES`), `Godavarwadi District` (`SYN-AR-MAR`). Karnataka: `Malnadpur District` (`SYN-VA-NOR`), `Tungabhadrapura District` (`SYN-VA-SAL`). One constituency, `Panchgangapur Lok Sabha Constituency (Synthetic)`.
- **Agencies**: five, `SYN-IA-001` to `SYN-IA-005`, each tied to one district (two in Panchgangapur), all named with "(Synthetic)".
- **Contractors** and **projects** come from the sample workbook (`scripts/generate_sample_workbook.py`, seeded random generator, deterministic): eight fictional contractors `SYN-CTR-001` to `SYN-CTR-008`, 57 importable projects `SYN-P-0001` to `SYN-P-0057` (plus three deliberate error rows, `SYN-P-0058` to `0060`, which are rejected on import) across seven kinds of work (community hall, road, borewell, school block, solar street lights, drain lining, Anganwadi building), with fictional village names.
- **Deliberate scenarios** (Panchgangapur, `SYN-P-0001` to `0028`, built to exercise every detector): education works with peer cost outliers (two high), a nearby overlapping duplicate pair (`SYN-P-0015`/`0016`) and a same-wording project about 25 km away (`0017`, capped), one contractor holding most Education payment value, payments far ahead of progress (`0018`, `0019`), stale progress (`0020`), a legitimate staged payment (`0021`), and incomplete records that end `INSUFFICIENT_DATA` (`0022`, `0023`). A few anomalies are also seeded in the other districts.
- **Deliberate error rows**: `SYN-P-0058` (invalid district), `0059` (negative amount), `0060` (end before start) to demonstrate the validation preview.
- **Reference data for scoring** (`risk_analysis/seed.py`): synthetic benchmarks for Roads/km and Energy/nos, specification-scoped synthetic references (for example `SYN-ROAD-BT-5.5`), and a synthetic construction cost index growing 1.2 percent per quarter from 2022-Q1. All are labelled synthetic in `source_label`.

### Sample workbooks

Both are in `sample_data/` and served to the UI from `frontend/public/sample_data/` (the Ingestion page links them). Regenerate with `python scripts/generate_sample_workbook.py`.

| File | Purpose |
|---|---|
| `synthetic_mplads_workbook.xlsx` | The original: 57 valid project rows plus 3 error rows, with payments, progress, contractors, documents, a README sheet, and three deliberate error rows |
| `synthetic_mplads_workbook_corrected.xlsx` | A re-submission of the original: `SYN-P-0001` has its sanctioned amount raised by 10 percent (rounded), one of its payments is raised by 5,000, `SYN-P-0005` is omitted, and a new project `SYN-P-0061` is added |

Demonstrated diff (upload the original and confirm, then upload the corrected file): `SYN-P-0061` is **new**; `SYN-P-0001` and its payment are **updated** with before/after values; `SYN-P-0005` is **removed** (a withdrawal candidate); everything else is **unchanged**. Updates and withdrawals apply only if the matching confirm option is selected, and previous values are kept in `record_versions`. (Expected from the generator's code; run it to confirm.)

### Workbook specification

Required columns per sheet are enforced by `ingestion/validator.py`; the narrative spec is in `mplads-risk-intelligence-docs/docs/INGESTION_SPEC.md`. Sheet and column names are matched case-insensitively with non-alphanumerics normalised to underscores.

| Sheet | Required columns | Optional columns |
|---|---|---|
| `Projects` | `project_id`, `title`, `description`, `category`, `state`, `district`, `sanctioned_amount`, `quantity`, `unit_of_measure`, `project_status` | `estimated_amount`, `latitude`, `longitude`, `start_date`, `expected_end_date`, `implementing_agency_id`, `location_name`, and any `spec_*` column (stored as specifications, for example `spec_specification_key`) |
| `Payments` | `payment_id`, `project_id`, `amount`, `payment_date` | `contractor_id`, `payment_stage`, `invoice_reference`, `description` |
| `Contractors` | `contractor_id`, `contractor_name` | `registration_reference`, `address_or_region` |
| `Progress` | `progress_id`, `project_id`, `progress_date`, `physical_progress_percent` | `milestone`, `verification_status` |
| `Documents` | `document_id`, `project_id`, `document_type`, `filename_or_reference` | `document_date`, `description` |

Columns that must hold a value (blank is an error): for `Projects`, `project_id`, `title`, `state`, `district`, `sanctioned_amount`, `project_status`; for the other sheets, all required columns. Other required columns may be blank and give a WARNING (stored as missing, not zero). `project_status` accepts the lifecycle values (case and separators normalised).

### Versioning and verification columns (migration 0008)

| Table | Column | Meaning |
|---|---|---|
| `evidence_documents` | `document_group_id` (NOT NULL, indexed) | Shared by all versions of one logical document; backfilled to the row's own `id` |
| | `is_current` (NOT NULL, default true) | Exactly one current row per group (partial unique index); backfilled true |
| | `supersedes_id` (FK, null) | Previous version row |
| | `change_note` (null; API limit 500 chars) | Why this version exists |
| | `version` (existing) | Unique per group (`group_id, version`) |
| `progress_updates` | `verification_status` (NOT NULL, default `UNVERIFIED`, CHECK) | `UNVERIFIED`, `VERIFIED` or `REJECTED` |
| | `verified_physical_progress` Numeric(5,2) (null, CHECK 0 to 100) | Verified figure (the reported value unless corrected); used by the risk engine |
| | `verified_by_user_id` (FK users), `verified_at`, `verification_note` | Who decided, when, and why (API note limit 1000 chars) |

Backfill semantics: every existing document becomes its own group and the current version. Progress statuses that are NULL, blank or not one of the three values become `UNVERIFIED` (irreversible; the original strings are not kept). Legacy `VERIFIED` rows get `verified_physical_progress = reported` and `verified_at = created_at`, with no verifier recorded.

Workbook import: the `Progress` sheet `verification_status` is normalised. Blank becomes `UNVERIFIED`; `VERIFIED`, `UNVERIFIED` and `REJECTED` are accepted (case-insensitive); anything else becomes `UNVERIFIED` with a WARNING (`UNKNOWN_VERIFICATION_STATUS`); `VERIFIED` also raises an INFO (`VERIFIED_BY_IMPORT`) because no verifying authority is recorded. An imported `VERIFIED` row stores the reported value as its verified value and has no verifier. A re-import never overwrites the status of a row that a District Authority decided (`verified_by_user_id` set).

### Roadmap for real data (not started)

The project charter lists live e-SAKSHI, PFMS, banking or treasury integration as out of scope for the MVP and states the product is not a replacement for them. The items below are candidate directions only; they are not implemented and no source terms, licences or access rules have been confirmed.

| Source | Possible use | Caveat |
|---|---|---|
| e-SAKSHI (MPLADS) | Real project, sanction and completion records for ingestion | Access, export formats and data-sharing terms not confirmed |
| PFMS | Payment records to replace synthetic payments | Access and terms not confirmed |
| CPWD or state Schedules of Rates | Tier 1 benchmarks (unit rate by category, unit, district, specification) | Licensing, versions and applicability by state not confirmed; the unit vocabulary used for matching is a demo list |
| Official wholesale or construction price indices (for example from the Office of the Economic Adviser, Government of India) | Price-index adjustment of historical peers | Series choice, base-year splicing and terms of use not confirmed |

Before any real data is loaded, the demo thresholds and weights would need review and calibration with domain experts, and the synthetic labels, `SYNTHETIC_DATA_MODE` and benchmark flags would need deliberate handling.

