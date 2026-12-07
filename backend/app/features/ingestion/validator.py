"""Pure validation of parsed workbook rows against INGESTION_SPEC.md. No database access."""
import re
from dataclasses import dataclass, field
from datetime import date, datetime
from decimal import Decimal, InvalidOperation

from app.features.ingestion.reader import Sheet
from app.shared.enums import ProjectStatus, Severity

REQUIRED_COLUMNS = {
    "projects": ["project_id", "title", "description", "category", "state", "district", "sanctioned_amount",
                 "quantity", "unit_of_measure", "project_status"],
    "payments": ["payment_id", "project_id", "amount", "payment_date"],
    "contractors": ["contractor_id", "contractor_name"],
    "progress": ["progress_id", "project_id", "progress_date", "physical_progress_percent"],
    "documents": ["document_id", "project_id", "document_type", "filename_or_reference"],
}
OPTIONAL_COLUMNS = {
    "projects": ["estimated_amount", "latitude", "longitude", "start_date", "expected_end_date",
                 "implementing_agency_id", "location_name"],
    "payments": ["contractor_id", "payment_stage", "invoice_reference", "description"],
    "contractors": ["registration_reference", "address_or_region"],
    "progress": ["milestone", "verification_status"],
    "documents": ["document_date", "description"],
}
# Values that must be present; other required columns may be blank with a warning (missing is not zero).
MUST_HAVE_VALUE = {
    "projects": ["project_id", "title", "state", "district", "sanctioned_amount", "project_status"],
    "payments": REQUIRED_COLUMNS["payments"],
    "contractors": REQUIRED_COLUMNS["contractors"],
    "progress": REQUIRED_COLUMNS["progress"],
    "documents": REQUIRED_COLUMNS["documents"],
}
# Demo list only; the official MPLADS unit vocabulary is unconfirmed, so unknown units are warnings.
SUPPORTED_UNITS = {"m", "km", "sqm", "sq_m", "cum", "cu_m", "rmt", "nos", "no", "units", "sqft", "ha", "set", "lumpsum"}
DATE_FORMATS = ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%d.%m.%Y")
SHEET_ORDER = ("contractors", "projects", "payments", "progress", "documents")


@dataclass
class Context:
    districts: dict                    # (state_lower, district_lower) -> district_id
    allowed_district_ids: set
    existing_projects: dict            # source_project_id -> district_id
    existing_payment_ids: set
    existing_progress_ids: set
    existing_document_ids: set
    existing_contractors: dict         # source_contractor_id -> name
    agencies: dict                     # source_agency_id -> agency_id
    agency_districts: dict = field(default_factory=dict)  # agency_id -> district_id (absent/None = no district)


@dataclass
class Result:
    issues: list = field(default_factory=list)
    accepted: dict = field(default_factory=lambda: {s: [] for s in SHEET_ORDER})
    sheet_stats: dict = field(default_factory=dict)
    blocking: list = field(default_factory=list)
    file_ids: dict = field(default_factory=dict)

    def add(self, sheet, row, column, severity, code, message):
        self.issues.append({"sheet": sheet, "row": row, "column": column, "severity": severity.value,
                            "code": code, "message": message})


class RowCheck:
    def __init__(self, result: Result, sheet: str, row):
        self.result, self.sheet, self.row = result, sheet, row
        self.errors = 0
        self.warnings = 0

    def issue(self, column, severity, code, message):
        self.result.add(self.sheet, self.row.number, column, severity, code, message)
        if severity == Severity.ERROR:
            self.errors += 1
        elif severity == Severity.WARNING:
            self.warnings += 1

    def raw(self, col):
        v = self.row.values.get(col)
        return None if v is None or (isinstance(v, str) and v.strip() == "") else v

    def text(self, col, required=False):
        if col in self.row.formulas:
            self.issue(col, Severity.ERROR if required else Severity.WARNING, "FORMULA_CELL",
                       "Formula cells are not evaluated; enter the literal value.")
            return None
        v = self.raw(col)
        if v is None:
            if required:
                self.issue(col, Severity.ERROR, "BLANK_REQUIRED", f"'{col}' is required.")
            return None
        if isinstance(v, float) and v.is_integer():
            v = int(v)
        return str(v).strip()

    def decimal(self, col, required=False, nonneg=True, warn_blank=False):
        s = self.text(col, required)
        if s is None:
            if warn_blank and not required and col not in self.row.formulas:
                self.issue(col, Severity.WARNING, "BLANK_VALUE", f"'{col}' is blank; it is stored as missing, not zero.")
            return None
        cleaned = re.sub(r"(?i)^(rs\.?|inr|₹)\s*", "", s).replace(",", "").strip()
        try:
            value = Decimal(cleaned)
            if not value.is_finite():
                raise InvalidOperation
        except InvalidOperation:
            self.issue(col, Severity.ERROR, "INVALID_NUMBER", f"'{s}' is not a valid number.")
            return None
        if cleaned != s:
            self.issue(col, Severity.INFO, "NORMALISED", f"'{s}' normalised to {cleaned}.")
        if nonneg and value < 0:
            self.issue(col, Severity.ERROR, "NEGATIVE_AMOUNT", f"'{col}' cannot be negative (got {s}).")
            return None
        return value

    def date(self, col, required=False):
        if col in self.row.formulas:
            return self.text(col, required)
        v = self.raw(col)
        if v is None:
            if required:
                self.issue(col, Severity.ERROR, "BLANK_REQUIRED", f"'{col}' is required.")
            return None
        if isinstance(v, datetime):
            return v.date()
        if isinstance(v, date):
            return v
        s = str(v).strip()
        for i, fmt in enumerate(DATE_FORMATS):
            try:
                d = datetime.strptime(s, fmt).date()
            except ValueError:
                continue
            if i > 0:
                self.issue(col, Severity.INFO, "NORMALISED", f"'{s}' read as day-month-year: {d.isoformat()}.")
            return d
        self.issue(col, Severity.ERROR, "INVALID_DATE", f"'{s}' is not a valid date (use YYYY-MM-DD).")
        return None


def _original(row) -> dict:
    out = {}
    for k, v in row.values.items():
        out[k] = v.isoformat() if isinstance(v, (date, datetime)) else (None if v is None else str(v))
    return out


def _check_sheet_columns(result: Result, name: str, sheet: Sheet | None) -> bool:
    if sheet is None:
        if name == "projects":
            result.add(name, None, None, Severity.ERROR, "MISSING_SHEET", "The 'Projects' sheet is required.")
            result.blocking.append("Projects sheet missing.")
        else:
            result.add(name, None, None, Severity.INFO, "MISSING_SHEET", f"Optional sheet '{name}' not provided.")
        return False
    missing = [c for c in REQUIRED_COLUMNS[name] if c not in sheet.columns]
    if missing:
        result.add(name, None, ", ".join(missing), Severity.ERROR, "MISSING_COLUMN",
                   f"Required column(s) missing: {', '.join(missing)}. All rows in this sheet are rejected.")
        if name == "projects":
            result.blocking.append("Projects sheet is missing required columns.")
        return False
    known = set(REQUIRED_COLUMNS[name]) | set(OPTIONAL_COLUMNS[name])
    for col in sheet.columns:
        if col not in known and not (name == "projects" and col.startswith("spec_")):
            result.add(name, None, col, Severity.INFO, "IGNORED_COLUMN", f"Column '{col}' is not recognised and was ignored.")
    return True


def _dup(seen: set, existing, value, rc: RowCheck, col: str, label: str) -> bool:
    if value in seen:
        rc.issue(col, Severity.ERROR, "DUPLICATE_ID", f"{label} '{value}' appears more than once in this file.")
        return True
    seen.add(value)
    return False


def _validate_contractors(result, sheet, ctx, file_contractors):
    seen = set()
    for row in sheet.rows:
        rc = RowCheck(result, "contractors", row)
        cid, name = rc.text("contractor_id", True), rc.text("contractor_name", True)
        if cid and cid in seen:
            rc.issue("contractor_id", Severity.ERROR, "DUPLICATE_ID", f"Contractor '{cid}' appears more than once.")
        elif cid:
            seen.add(cid)
            if cid in ctx.existing_contractors:
                if name and ctx.existing_contractors[cid].strip().lower() != name.lower():
                    rc.issue("contractor_name", Severity.ERROR, "DUPLICATE_EXISTING",
                             f"Contractor '{cid}' already exists with a different name; not overwritten.")
                else:
                    rc.issue("contractor_id", Severity.INFO, "REUSED_REFERENCE",
                             f"Contractor '{cid}' already exists and will be reused.")
                    file_contractors.add(cid)
                    _stat(result, "contractors", rc, accepted=False, skipped=True)
                    continue
        record = {"source_contractor_id": cid, "name": name,
                  "registration_reference": rc.text("registration_reference"),
                  "address_or_region": rc.text("address_or_region"), "row": row.number}
        _finish(result, "contractors", rc, record)
        if rc.errors == 0:
            file_contractors.add(cid)


def _validate_projects(result, sheet, ctx, file_projects):
    seen = set()
    for row in sheet.rows:
        rc = RowCheck(result, "projects", row)
        pid = rc.text("project_id", True)
        if pid:
            _dup(seen, ctx.existing_projects, pid, rc, "project_id", "Project ID")
        title = rc.text("title", True)
        for col in ("description", "category"):
            if rc.text(col) is None and col not in row.formulas:
                rc.issue(col, Severity.WARNING, "BLANK_VALUE", f"'{col}' is blank.")
        state, district = rc.text("state", True), rc.text("district", True)
        district_id = None
        if state and district:
            district_id = ctx.districts.get((state.lower(), district.lower()))
            if district_id is None:
                rc.issue("district", Severity.ERROR, "UNKNOWN_REFERENCE",
                         f"District '{district}' in state '{state}' is not a registered jurisdiction.")
            elif district_id not in ctx.allowed_district_ids:
                rc.issue("district", Severity.ERROR, "OUT_OF_SCOPE",
                         f"District '{district}' is outside your assigned scope.")
        sanctioned = rc.decimal("sanctioned_amount", True)
        estimated = rc.decimal("estimated_amount")
        quantity = rc.decimal("quantity", warn_blank=True)
        unit = rc.text("unit_of_measure")
        if unit is None and "unit_of_measure" not in row.formulas:
            rc.issue("unit_of_measure", Severity.WARNING, "BLANK_VALUE", "Unit of measure is blank.")
        elif unit and unit.lower().replace(" ", "_").replace(".", "") not in SUPPORTED_UNITS:
            rc.issue("unit_of_measure", Severity.WARNING, "UNSUPPORTED_UNIT",
                     f"Unit '{unit}' is not in the supported list; stored as provided.")
        if quantity is not None and unit is None:
            rc.issue("unit_of_measure", Severity.WARNING, "QUANTITY_WITHOUT_UNIT", "Quantity has no unit.")
        status_raw = rc.text("project_status", True)
        status = None
        if status_raw:
            candidate = re.sub(r"[^A-Z]+", "_", status_raw.upper()).strip("_")
            if candidate in ProjectStatus.__members__:
                status = candidate
                if candidate != status_raw:
                    rc.issue("project_status", Severity.INFO, "NORMALISED", f"'{status_raw}' normalised to {candidate}.")
            else:
                rc.issue("project_status", Severity.ERROR, "INVALID_ENUM", f"'{status_raw}' is not a valid project status.")
        lat = rc.decimal("latitude", nonneg=False)
        lon = rc.decimal("longitude", nonneg=False)
        if lat is not None and not (-90 <= lat <= 90):
            rc.issue("latitude", Severity.ERROR, "INVALID_COORDINATES", f"Latitude must be between -90 and 90 (got {lat}).")
        if lon is not None and not (-180 <= lon <= 180):
            rc.issue("longitude", Severity.ERROR, "INVALID_COORDINATES", f"Longitude must be between -180 and 180 (got {lon}).")
        if (lat is None) != (lon is None):
            rc.issue("latitude", Severity.WARNING, "INCOMPLETE_COORDINATES", "Only one of latitude/longitude provided.")
        start, end = rc.date("start_date"), rc.date("expected_end_date")
        if isinstance(start, date) and isinstance(end, date) and end < start:
            rc.issue("expected_end_date", Severity.ERROR, "DATE_ORDER", f"Expected end date {end.isoformat()} is before start date {start.isoformat()}.")
        agency_src = rc.text("implementing_agency_id")
        agency_id = None
        if agency_src:
            agency_id = ctx.agencies.get(agency_src)
            if agency_id is None:
                rc.issue("implementing_agency_id", Severity.WARNING, "UNKNOWN_REFERENCE",
                         f"Agency '{agency_src}' is not registered; the project is imported without an agency.")
            else:
                agency_district = ctx.agency_districts.get(agency_id)
                if agency_district and district_id and agency_district != district_id:
                    rc.issue("implementing_agency_id", Severity.ERROR, "AGENCY_DISTRICT_MISMATCH",
                             f"Agency '{agency_src}' belongs to a different district than this project's district; "
                             "an agency can only be linked to projects in its own district.")
                    agency_id = None
        specs = {k[5:]: (None if v is None else str(v)) for k, v in row.values.items() if k.startswith("spec_")}
        record = {"source_project_id": pid, "title": title, "description": rc.text("description"),
                  "category": rc.text("category"), "district_id": district_id,
                  "location_name": rc.text("location_name"), "sanctioned_amount": sanctioned,
                  "estimated_amount": estimated, "quantity": quantity, "unit_of_measure": unit,
                  "project_status": status, "latitude": lat, "longitude": lon,
                  "start_date": start if isinstance(start, date) else None,
                  "expected_end_date": end if isinstance(end, date) else None,
                  "implementing_agency_id": agency_id, "specifications": specs or None,
                  "original_values": _original(row), "row": row.number}
        _finish(result, "projects", rc, record)
        if rc.errors == 0:
            file_projects.add(pid)


def _project_ref(rc: RowCheck, ctx: Context, file_projects: set, all_file_projects: set):
    pid = rc.text("project_id", True)
    if not pid:
        return None
    if pid in file_projects:
        return pid
    if pid in all_file_projects:
        rc.issue("project_id", Severity.ERROR, "REJECTED_REFERENCE", f"Project '{pid}' was rejected in this file.")
        return None
    if pid in ctx.existing_projects:
        if ctx.existing_projects[pid] not in ctx.allowed_district_ids:
            rc.issue("project_id", Severity.ERROR, "OUT_OF_SCOPE", f"Project '{pid}' is outside your assigned scope.")
            return None
        return pid
    rc.issue("project_id", Severity.ERROR, "UNKNOWN_REFERENCE", f"Project '{pid}' does not exist.")
    return None


def _validate_payments(result, sheet, ctx, file_projects, all_projects, file_contractors):
    seen = set()
    for row in sheet.rows:
        rc = RowCheck(result, "payments", row)
        pay_id = rc.text("payment_id", True)
        if pay_id:
            _dup(seen, ctx.existing_payment_ids, pay_id, rc, "payment_id", "Payment ID")
        project = _project_ref(rc, ctx, file_projects, all_projects)
        amount = rc.decimal("amount", True)
        pay_date = rc.date("payment_date", True)
        contractor = rc.text("contractor_id")
        if contractor and contractor not in file_contractors and contractor not in ctx.existing_contractors:
            rc.issue("contractor_id", Severity.WARNING, "UNKNOWN_REFERENCE",
                     f"Contractor '{contractor}' is not registered; payment imported without a contractor link.")
            contractor = None
        record = {"source_payment_id": pay_id, "source_project_id": project, "amount": amount,
                  "payment_date": pay_date, "source_contractor_id": contractor,
                  "payment_stage": rc.text("payment_stage"), "invoice_reference": rc.text("invoice_reference"),
                  "description": rc.text("description"), "original_values": _original(row), "row": row.number}
        _finish(result, "payments", rc, record)


VERIFICATION_STATUSES = ("UNVERIFIED", "VERIFIED", "REJECTED")


def normalise_verification(rc, raw) -> str:
    """Workbook status -> one of UNVERIFIED/VERIFIED/REJECTED (never None). Imports carry no verifying authority."""
    value = (raw or "").strip().upper()
    if not value:
        return "UNVERIFIED"
    if value not in VERIFICATION_STATUSES:
        rc.issue("verification_status", Severity.WARNING, "UNKNOWN_VERIFICATION_STATUS",
                 f"Unknown verification status '{raw}'; stored as UNVERIFIED.")
        return "UNVERIFIED"
    return value


def _validate_progress(result, sheet, ctx, file_projects, all_projects):
    seen = set()
    verified_rows: list[int] = []
    for row in sheet.rows:
        rc = RowCheck(result, "progress", row)
        prog_id = rc.text("progress_id", True)
        if prog_id:
            _dup(seen, ctx.existing_progress_ids, prog_id, rc, "progress_id", "Progress ID")
        project = _project_ref(rc, ctx, file_projects, all_projects)
        pdate = rc.date("progress_date", True)
        pct = rc.decimal("physical_progress_percent", True, nonneg=False)
        if pct is not None and not (0 <= pct <= 100):
            rc.issue("physical_progress_percent", Severity.ERROR, "OUT_OF_RANGE", f"Progress must be between 0 and 100 (got {pct}).")
        verification = rc.text("verification_status")
        if verification is None and "verification_status" in sheet.columns:
            rc.issue("verification_status", Severity.INFO, "OPTIONAL_OMITTED", "Verification status not provided.")
        verification = normalise_verification(rc, verification)
        if verification == "VERIFIED":
            verified_rows.append(row.number)
        record = {"source_progress_id": prog_id, "source_project_id": project, "progress_date": pdate,
                  "reported_physical_progress": pct, "milestone": rc.text("milestone"),
                  "verification_status": verification,
                  "verified_physical_progress": pct if verification == "VERIFIED" else None,
                  "original_values": _original(row), "row": row.number}
        _finish(result, "progress", rc, record)
    if verified_rows:  # one summary per sheet instead of one issue per row
        first = ", ".join(str(n) for n in verified_rows[:5]) + (", ..." if len(verified_rows) > 5 else "")
        result.add("progress", None, "verification_status", Severity.INFO, "VERIFIED_BY_IMPORT",
                   f"{len(verified_rows)} row(s) are marked VERIFIED in the workbook (rows {first}); "
                   "no verifying authority is recorded for an import.")


def _validate_documents(result, sheet, ctx, file_projects, all_projects):
    seen = set()
    for row in sheet.rows:
        rc = RowCheck(result, "documents", row)
        doc_id = rc.text("document_id", True)
        if doc_id:
            _dup(seen, ctx.existing_document_ids, doc_id, rc, "document_id", "Document ID")
        project = _project_ref(rc, ctx, file_projects, all_projects)
        record = {"source_document_id": doc_id, "source_project_id": project,
                  "document_type": rc.text("document_type", True),
                  "original_filename": rc.text("filename_or_reference", True),
                  "document_date": rc.date("document_date"), "description": rc.text("description"), "row": row.number}
        if rc.errors == 0:
            rc.issue("filename_or_reference", Severity.INFO, "REFERENCE_ONLY",
                     "Stored as a reference only; this is not proof the file itself was uploaded.")
        _finish(result, "documents", rc, record)


def _stat(result, sheet, rc, accepted, skipped=False):
    s = result.sheet_stats.setdefault(sheet, {"total": 0, "accepted": 0, "rejected": 0, "skipped": 0, "warnings": 0})
    s["total"] += 1
    s["warnings"] += rc.warnings
    s["accepted" if accepted else ("skipped" if skipped else "rejected")] += 1


def _finish(result, sheet, rc, record):
    ok = rc.errors == 0
    if ok:
        result.accepted[sheet].append(record)
    _stat(result, sheet, rc, ok)


def validate(sheets: dict, ctx: Context, ignored_sheets: list[str]) -> Result:
    result = Result()
    for name in ignored_sheets:
        result.add(name, None, None, Severity.INFO, "IGNORED_SHEET", f"Sheet '{name}' is not part of the import and was ignored.")
    usable = {name: _check_sheet_columns(result, name, sheets.get(name)) for name in SHEET_ORDER}
    id_cols = {"projects": "project_id", "payments": "payment_id", "progress": "progress_id",
               "documents": "document_id", "contractors": "contractor_id"}
    for name, col in id_cols.items():
        if usable[name]:
            result.file_ids[name] = {str(r.values[col]).strip() for r in sheets[name].rows if r.values.get(col) is not None}
    file_contractors: set = set()
    file_projects: set = set()
    all_projects = set()
    if usable["contractors"]:
        _validate_contractors(result, sheets["contractors"], ctx, file_contractors)
    if usable["projects"]:
        all_projects = {str(r.values.get("project_id")).strip() for r in sheets["projects"].rows
                        if r.values.get("project_id") is not None}
        _validate_projects(result, sheets["projects"], ctx, file_projects)
    if usable["payments"]:
        _validate_payments(result, sheets["payments"], ctx, file_projects, all_projects, file_contractors)
    if usable["progress"]:
        _validate_progress(result, sheets["progress"], ctx, file_projects, all_projects)
    if usable["documents"]:
        _validate_documents(result, sheets["documents"], ctx, file_projects, all_projects)
    return result


def summarise(result: Result) -> dict:
    count = lambda sev: sum(1 for i in result.issues if i["severity"] == sev)  # noqa: E731
    accepted = sum(s["accepted"] for s in result.sheet_stats.values())
    rejected = sum(s["rejected"] for s in result.sheet_stats.values())
    return {"sheets": result.sheet_stats, "accepted_rows": accepted, "rejected_rows": rejected,
            "error_count": count("ERROR"), "warning_count": count("WARNING"), "info_count": count("INFO"),
            "blocking_errors": result.blocking,
            "can_confirm": not result.blocking and accepted > 0}
