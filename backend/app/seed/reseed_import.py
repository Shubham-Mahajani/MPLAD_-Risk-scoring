"""Workbook import for the synthetic reseed. Reuses the app's own ingestion code (reader/validator/differ/service)
with a full-scope pseudo user (all districts) attributed to a real DISTRICT_AUTHORITY user's id."""
import hashlib
import mimetypes
import os
from collections import Counter

from sqlalchemy.orm import Session

from app.features.ingestion import reader, service, validator
from app.shared.enums import Role  # noqa: F401  (re-export convenience)

EXPECTED_ERROR_ROWS = {("projects", 59), ("projects", 60), ("projects", 61)}
CONFIRM_OPTIONS = {"apply_updates": False, "withdraw_missing": False}
XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


class ImportExpectationError(Exception):
    pass


def _read(workbook_path):
    with open(workbook_path, "rb") as f:
        data = f.read()
    return data, os.path.basename(workbook_path)


def dry_validate(db: Session, workbook_path, authority_user) -> dict:
    """Read-only. Validates as if the business tables were already empty (existing_* ids emptied)."""
    data, _ = _read(workbook_path)
    sheets, ignored = reader.read_file("xlsx", data)
    ctx = service._context(db, authority_user)
    ctx.existing_projects, ctx.existing_payment_ids = {}, set()
    ctx.existing_progress_ids, ctx.existing_document_ids = set(), set()
    result = validator.validate(sheets, ctx, ignored)
    summary = validator.summarise(result)
    sev = Counter(i["severity"] for i in result.issues)
    return {"sheets": summary["sheets"], "accepted_rows": summary["accepted_rows"],
            "accepted": {s: len(v) for s, v in result.accepted.items()},
            "errors": [i for i in result.issues if i["severity"] == "ERROR"],
            "error_count": sev["ERROR"], "warning_count": sev["WARNING"], "info_count": sev["INFO"],
            "error_rows": sorted((i["sheet"], i["row"]) for i in result.issues if i["severity"] == "ERROR"),
            "blocking": result.blocking, "file_sha256": hashlib.sha256(data).hexdigest(), "file_size": len(data)}


def check_expectation(issues: list, diff_counts: dict | None = None) -> None:
    errs = {((i["sheet"] or "").lower(), i["row"]) for i in issues if i["severity"] == "ERROR"}
    n = sum(1 for i in issues if i["severity"] == "ERROR")
    if errs != EXPECTED_ERROR_ROWS or n != 3:
        raise ImportExpectationError(f"expected exactly 3 errors on Projects rows 59-61, got {n}: {sorted(errs)}")
    if diff_counts:
        bad = {s: c for s, c in diff_counts.items() if any(c.get(k) for k in ("updated", "conflicting", "removed"))}
        if bad:
            raise ImportExpectationError(f"diff is not all-new: {bad}")


def import_workbook(db: Session, workbook_path, authority_pseudo) -> dict:
    """Preview + confirm like a UI import, inside the caller's outer transaction (see make_outer_session)."""
    data, filename = _read(workbook_path)
    result, summary, _diff = service._run_validation(db, authority_pseudo, "xlsx", data)
    check_expectation(result.issues, summary["diff"])
    mime = mimetypes.guess_type(filename)[0] or XLSX_MIME
    payload = service.preview(db, authority_pseudo, filename, mime, data)
    out = service.confirm(db, authority_pseudo, payload["id"], dict(CONFIRM_OPTIONS))
    s = out["summary"]
    return {"batch_id": out["id"], "file_sha256": out["file_sha256"], "created": s.get("created", {}),
            "error_count": s["error_count"], "warning_count": s["warning_count"]}


def make_outer_session(engine):
    """(connection, outer transaction, Session). Session.commit() does NOT commit the outer transaction; the caller
    commits/rolls back `outer` itself."""
    conn = engine.connect()
    outer = conn.begin()
    db = Session(bind=conn, join_transaction_mode="rollback_only", autoflush=False, expire_on_commit=False)
    return conn, outer, db
