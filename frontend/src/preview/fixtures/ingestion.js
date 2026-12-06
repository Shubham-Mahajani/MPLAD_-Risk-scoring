// SYNTHETIC ingestion batches: one warnings-only preview, one blocked by errors, one confirmed.
const SHEET = (total, accepted, rejected, warnings) => ({ total, accepted, rejected, warnings, skipped: 0 });
const ISS = (sheet, row, column, severity, code, message) => ({ sheet, row, column, severity, code, message });
const C = (n, u, un, cf, rm) => ({ new: n, updated: u, unchanged: un, conflicting: cf, removed: rm });
const EMPTY = { new: [], updated: [], unchanged: [], conflicting: [], removed: [] };

const BASE = { hash_algorithm: "SHA-256", mime_type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", uploaded_by: "usr-da" };

export const BATCH_WARN = {
  ...BASE, id: "bat-0003", original_filename: "synthetic_mplads_workbook_corrected.xlsx", file_sha256: `9f2c${"ab".repeat(30)}`, file_size: 48213,
  uploaded_at: "2026-12-05T08:40:00Z", status: "PREVIEWED", accepted_rows: 118, rejected_rows: 0, warning_count: 5, confirmed_by: null, confirmed_at: null,
  confirm_options: null,
  summary: {
    sheets: { projects: SHEET(30, 30, 0, 2), payments: SHEET(52, 52, 0, 1), contractors: SHEET(4, 4, 0, 0), progress: SHEET(24, 24, 0, 1), documents: SHEET(8, 8, 0, 1) },
    accepted_rows: 118, rejected_rows: 0, error_count: 0, warning_count: 5, info_count: 3, blocking_errors: [], can_confirm: true,
    diff: { projects: C(3, 2, 24, 1, 1), payments: C(6, 1, 44, 0, 0), progress: C(4, 0, 20, 0, 0), documents: C(1, 0, 7, 0, 0) },
  },
  issues: [
    ISS("Projects", 12, "latitude", "WARNING", "INCOMPLETE_COORDINATES", "Latitude given without longitude; location will be ignored for duplicate-scope checks."),
    ISS("Projects", 19, "quantity", "WARNING", "QUANTITY_WITHOUT_UNIT", "Quantity is present but unit_of_measure is blank."),
    ISS("Payments", 33, "contractor_id", "WARNING", "UNKNOWN_REFERENCE", "Contractor SYN-CTR-009 is not in the Contractors sheet; payment saved without contractor."),
    ISS("Progress", 8, "verification_status", "WARNING", "NORMALISED", "Value 'verified ' normalised to VERIFIED."),
    ISS("Documents", 3, "sha256", "WARNING", "REFERENCE_ONLY", "Document is metadata only; no file will be stored."),
    ISS("Projects", 5, "specifications", "INFO", "OPTIONAL_OMITTED", "Optional specifications omitted."),
    ISS(null, null, "Notes", "INFO", "IGNORED_COLUMN", "Column 'Notes' is not part of the template and was ignored."),
    ISS("Sheet3", null, null, "INFO", "IGNORED_SHEET", "Sheet 'Sheet3' is not part of the template and was ignored."),
  ],
  issues_truncated: false,
  preview_projects: [
    { source_project_id: "SYN-PRJ-031", title: "Link road, Bhimwadi (new)", category: "Roads", district_id: "jur-d-panchgangapur", project_status: "RECOMMENDED", sanctioned_amount: null, estimated_amount: "4100000.00", quantity: "1.70", unit_of_measure: "km", row: 32 },
    { source_project_id: "SYN-PRJ-032", title: "Solar lights, Ward 2 (new)", category: "Energy", district_id: "jur-d-panchgangapur", project_status: "SANCTIONED", sanctioned_amount: "640000.00", estimated_amount: "620000.00", quantity: "20.00", unit_of_measure: "nos", row: 33 },
  ],
  diff: {
    projects: {
      new: [{ source_id: "SYN-PRJ-031", title: "Link road, Bhimwadi (new)" }, { source_id: "SYN-PRJ-032", title: "Solar lights, Ward 2 (new)" }, { source_id: "SYN-PRJ-033", title: "Handpumps, Ward 9 (new)" }],
      updated: [
        { source_id: "SYN-PRJ-014", title: "Link road, Madhavgad", changes: [{ field: "quantity", current: null, incoming: "2.60" }, { field: "expected_end_date", current: "2027-03-31", incoming: "2027-05-31" }] },
        { source_id: "SYN-PRJ-006", title: "Handpump borewells, tribal hamlets", changes: [{ field: "project_status", current: "UNDER_VERIFICATION", incoming: "COMPLETED" }] },
      ],
      unchanged: [],
      conflicting: [{ source_id: "SYN-PRJ-003", title: "Road resurfacing, Panchgangapur-Kondhapur link", reason: "Sanctioned amount differs and the record has recorded payments; never applied automatically." }],
      removed: [{ source_id: "SYN-PRJ-013", title: "Link road, Nandgaon", reason: "In the register but absent from this file." }],
    },
    payments: { ...EMPTY, new: [{ source_id: "SYN-PAY-3-4", project_source_id: "SYN-PRJ-003" }], updated: [{ source_id: "SYN-PAY-6-2", project_source_id: "SYN-PRJ-006", changes: [{ field: "amount", current: "833333.33", incoming: "830000.00" }] }] },
    progress: EMPTY,
    documents: EMPTY,
  },
};

export const BATCH_ERR = {
  ...BASE, id: "bat-0004", original_filename: "synthetic_workbook_with_errors.xlsx", file_sha256: `c41d${"de".repeat(30)}`, file_size: 51877,
  uploaded_at: "2026-12-05T09:05:00Z", status: "PREVIEWED", accepted_rows: 88, rejected_rows: 14, warning_count: 6, confirmed_by: null, confirmed_at: null, confirm_options: null,
  summary: {
    sheets: { projects: SHEET(30, 24, 6, 2), payments: SHEET(52, 44, 8, 2), contractors: SHEET(4, 4, 0, 0), progress: SHEET(24, 16, 0, 2), documents: SHEET(8, 0, 0, 0) },
    accepted_rows: 88, rejected_rows: 14, error_count: 11, warning_count: 3, info_count: 0,
    blocking_errors: ["Sheet 'Documents' is missing required column 'document_type'."], can_confirm: false,
    diff: { projects: C(0, 0, 24, 0, 0), payments: C(0, 0, 44, 0, 0), progress: C(0, 0, 16, 0, 0), documents: C(0, 0, 0, 0, 0) },
  },
  issues: [
    ISS("Documents", null, "document_type", "ERROR", "MISSING_COLUMN", "Required column 'document_type' is missing."),
    ISS("Projects", 4, "sanctioned_amount", "ERROR", "NEGATIVE_AMOUNT", "Sanctioned amount must not be negative (-120000)."),
    ISS("Projects", 7, "start_date", "ERROR", "INVALID_DATE", "'31/02/2026' is not a valid date."),
    ISS("Projects", 9, "expected_end_date", "ERROR", "DATE_ORDER", "Expected end date is before the start date."),
    ISS("Projects", 11, "district", "ERROR", "OUT_OF_SCOPE", "District Malnadpur is outside your jurisdiction."),
    ISS("Projects", 15, "project_status", "ERROR", "INVALID_ENUM", "'DONE' is not an allowed project status."),
    ISS("Projects", 18, "source_project_id", "ERROR", "DUPLICATE_ID", "SYN-PRJ-017 appears twice in the workbook."),
    ISS("Payments", 21, "amount", "ERROR", "INVALID_NUMBER", "'12,00,000/-' is not a valid number."),
    ISS("Payments", 25, "source_project_id", "ERROR", "UNKNOWN_REFERENCE", "Project SYN-PRJ-099 is not in this file or the register."),
    ISS("Payments", 29, "source_project_id", "ERROR", "REJECTED_REFERENCE", "Refers to project row 7 that was rejected."),
    ISS("Progress", 5, "reported_physical_progress", "ERROR", "OUT_OF_RANGE", "Progress must be between 0 and 100 (found 140)."),
    ISS("Projects", 22, "agency_id", "WARNING", "AGENCY_DISTRICT_MISMATCH", "Agency SYN-AGY-003 is registered in a different district than the project."),
    ISS("Projects", 26, "unit_of_measure", "WARNING", "UNSUPPORTED_UNIT", "Unit 'lot' is not recognised; value kept as text."),
    ISS("Payments", 40, "payment_date", "WARNING", "BLANK_VALUE", "Payment date is blank."),
  ],
  issues_truncated: false, preview_projects: [],
  diff: { projects: EMPTY, payments: EMPTY, progress: EMPTY, documents: EMPTY },
};

export const BATCH_DONE = {
  ...BASE, id: "bat-0002", original_filename: "synthetic_mplads_workbook.xlsx", file_sha256: `1a7e${"f0".repeat(30)}`, file_size: 47102,
  uploaded_at: "2026-11-02T10:10:00Z", status: "CONFIRMED", accepted_rows: 112, rejected_rows: 2, warning_count: 3, confirmed_by: "usr-da", confirmed_at: "2026-11-02T10:22:00Z",
  confirm_options: { apply_updates: false, withdraw_missing: false },
  summary: {
    sheets: { projects: SHEET(28, 28, 0, 1), payments: SHEET(50, 48, 2, 1), contractors: SHEET(4, 4, 0, 0), progress: SHEET(22, 22, 0, 1), documents: SHEET(8, 8, 0, 0) },
    accepted_rows: 112, rejected_rows: 2, error_count: 2, warning_count: 3, info_count: 0, blocking_errors: [], can_confirm: true,
    diff: { projects: C(28, 0, 0, 0, 0), payments: C(48, 0, 0, 0, 0), progress: C(22, 0, 0, 0, 0), documents: C(8, 0, 0, 0, 0) },
    created: { projects: 28, payments: 48, progress: 22, documents: 8, contractors: 4, updated: 0, withdrawn: 0, conflicting_skipped: 0 },
  },
  issues: [
    ISS("Payments", 17, "amount", "ERROR", "INVALID_NUMBER", "'abc' is not a valid number."),
    ISS("Payments", 18, "amount", "ERROR", "BLANK_REQUIRED", "Amount is required."),
    ISS("Projects", 6, "quantity", "WARNING", "QUANTITY_WITHOUT_UNIT", "Quantity is present but unit_of_measure is blank."),
  ],
  issues_truncated: false, preview_projects: [],
  diff: { projects: EMPTY, payments: EMPTY, progress: EMPTY, documents: EMPTY },
};
