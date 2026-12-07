import hashlib
import json

from sqlalchemy import Text, cast, func, literal, select, text
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Session, defer, joinedload

from app.core import config
from app.core.errors import ApiError
from app.core.rbac import scoped_district_ids
from app.features.auth.models import User
from app.features.evidence_management.models import EvidenceDocument
from app.features.ingestion import differ, reader, validator
from app.features.ingestion.models import IngestionBatch, RecordVersion
from app.features.ledger import service as ledger
from app.features.project_management.models import (Contractor, ImplementingAgency, Jurisdiction, Payment,
                                                    ProgressUpdate, Project, ProjectAssignment)
from app.shared.base import jsonable, row_dict, utcnow
from app.shared.enums import AssignmentStatus, BatchStatus, JurisdictionType, ProjectStatus, Role

NAMESPACE = "WORKBOOK"
MAX_RETURNED_ISSUES = 2000
ENTITY = {"projects": "project", "payments": "payment", "progress": "progress_update", "documents": "evidence_document"}
BATCH_FIELDS = ["id", "original_filename", "file_sha256", "hash_algorithm", "file_size", "mime_type", "uploaded_by",
                "uploaded_at", "status", "accepted_rows", "rejected_rows", "warning_count", "confirmed_by",
                "confirmed_at"]


def _context(db: Session, user: User) -> validator.Context:
    districts = {}
    rows = db.execute(select(Jurisdiction).options(joinedload(Jurisdiction.parent))
                      .where(Jurisdiction.jurisdiction_type == JurisdictionType.DISTRICT)).scalars()
    for d in rows:
        if d.parent:
            districts[(d.parent.name.lower(), d.name.lower())] = d.id
    return validator.Context(
        districts=districts,
        allowed_district_ids=scoped_district_ids(db, [j.id for j in user.jurisdictions]),
        existing_projects=dict(db.execute(select(Project.source_project_id, Project.district_id)
                                          .where(Project.source_namespace == NAMESPACE)).all()),
        existing_payment_ids=set(db.scalars(select(Payment.source_payment_id)).all()),
        existing_progress_ids=set(db.scalars(select(ProgressUpdate.source_progress_id)).all()),
        existing_document_ids=set(d for d in db.scalars(select(EvidenceDocument.source_document_id)).all() if d),
        existing_contractors=dict(db.execute(select(Contractor.source_contractor_id, Contractor.name)).all()),
        agencies=dict(db.execute(select(ImplementingAgency.source_agency_id, ImplementingAgency.id)
                                 .where(ImplementingAgency.source_agency_id.is_not(None),
                                        ImplementingAgency.is_active.is_(True))).all()),
        agency_districts=dict(db.execute(select(ImplementingAgency.id, ImplementingAgency.district_id)).all()),
    )


def _run_validation(db: Session, user: User, ext: str, data: bytes):
    try:
        sheets, ignored = reader.read_file(ext, data)
    except reader.FileRejected as e:
        raise ApiError(422, e.code, e.message)
    ctx = _context(db, user)
    result = validator.validate(sheets, ctx, ignored)
    summary = validator.summarise(result)
    diff = differ.build(db, result.accepted, result.file_ids, ctx.allowed_district_ids)
    counts = differ.summary(diff)
    summary["diff"] = counts
    actionable = (sum(counts[s][c] for s in counts for c in ("new", "updated", "removed"))
                  + len(result.accepted["contractors"]))
    summary["can_confirm"] = not result.blocking and actionable > 0
    return result, summary, diff


_HEAVY_SUMMARY_KEYS = ("issues", "preview_projects", "diff_detail")


def _batch_payload(batch: IngestionBatch, include_issues: bool = True, summary: dict | None = None) -> dict:
    data = row_dict(batch, BATCH_FIELDS)
    if summary is None:
        summary = batch.validation_summary or {}
    data["summary"] = {k: v for k, v in summary.items() if k not in ("issues", "preview_projects", "diff_detail")}
    data["confirm_options"] = batch.confirm_options
    if include_issues:
        data["issues"] = summary.get("issues", [])
        data["issues_truncated"] = summary.get("issues_truncated", False)
        data["preview_projects"] = summary.get("preview_projects", [])
        data["diff"] = summary.get("diff_detail")
    return data


def _store_summary(batch: IngestionBatch, result, summary: dict, diff: dict, duplicate_of: str | None):
    issues = result.issues
    if duplicate_of:
        issues = [{"sheet": None, "row": None, "column": None, "severity": "WARNING", "code": "DUPLICATE_FILE",
                   "message": f"An identical file (same SHA-256) was already imported in batch {duplicate_of}."}] + issues
        summary["warning_count"] += 1
    summary["issues"] = issues[:MAX_RETURNED_ISSUES]
    summary["issues_truncated"] = len(issues) > MAX_RETURNED_ISSUES
    summary["preview_projects"] = [{k: jsonable(v) for k, v in r.items() if k != "original_values"}
                                   for r in result.accepted["projects"][:25]]
    summary["diff_detail"] = json.loads(json.dumps(differ.public_view(diff), default=jsonable))
    batch.validation_summary = summary
    batch.diff_fingerprint = differ.fingerprint(diff)
    batch.accepted_rows, batch.rejected_rows = summary["accepted_rows"], summary["rejected_rows"]
    batch.warning_count = summary["warning_count"]


def preview(db: Session, user: User, filename: str, content_type: str | None, data: bytes) -> dict:
    try:
        ext = reader.check_file(filename, data, config.MAX_UPLOAD_BYTES)
    except reader.FileRejected as e:
        raise ApiError(413 if e.code == "FILE_TOO_LARGE" else 422, e.code, e.message)
    sha = hashlib.sha256(data).hexdigest()
    result, summary, diff = _run_validation(db, user, ext, data)
    duplicate_of = db.scalar(select(IngestionBatch.id).where(IngestionBatch.file_sha256 == sha,
                                                             IngestionBatch.status == BatchStatus.CONFIRMED).limit(1))
    batch = IngestionBatch(original_filename=filename[:300], file_sha256=sha, file_size=len(data),
                           mime_type=content_type, original_file=data, uploaded_by=user.id,
                           status=BatchStatus.PREVIEWED)
    _store_summary(batch, result, summary, diff, duplicate_of)
    db.add(batch)
    db.flush()
    ledger.record(db, user.id, "INGESTION_PREVIEWED", "ingestion_batch", batch.id,
                  {"filename": batch.original_filename, "file_sha256": sha, "file_size": len(data),
                   "accepted_rows": batch.accepted_rows, "rejected_rows": batch.rejected_rows,
                   "diff": summary["diff"]})
    db.commit()
    return _batch_payload(batch)


def _visible_batch(db: Session, user: User, batch_id: str, for_update: bool = False) -> IngestionBatch:
    q = select(IngestionBatch).where(IngestionBatch.id == batch_id)
    if user.role != Role.PLATFORM_ADMIN or for_update:
        q = q.where(IngestionBatch.uploaded_by == user.id)
    if for_update:
        q = q.with_for_update()
    batch = db.scalar(q)
    if batch is None:
        raise ApiError(404, "NOT_FOUND", "Import batch not found.")
    return batch


def get_batch(db: Session, user: User, batch_id: str) -> dict:
    return _batch_payload(_visible_batch(db, user, batch_id))


def list_batches(db: Session, user: User, offset: int, limit: int) -> tuple[list, int]:
    q = select(IngestionBatch)
    if user.role != Role.PLATFORM_ADMIN:
        q = q.where(IngestionBatch.uploaded_by == user.id)
    total = db.scalar(q.with_only_columns(func.count(IngestionBatch.id)))
    # The list never shows issues / preview rows / diff detail: strip those big keys inside Postgres (jsonb - text[])
    # and never load the full validation_summary document for every row.
    light = (IngestionBatch.validation_summary.op("-")(cast(literal(list(_HEAVY_SUMMARY_KEYS)),
                                                                        ARRAY(Text)))).label("light_summary")
    rows = db.execute(q.add_columns(light).options(defer(IngestionBatch.validation_summary))
                      .order_by(IngestionBatch.uploaded_at.desc()).offset(offset).limit(limit)).all()
    return [_batch_payload(b, include_issues=False, summary=ls or {}) for b, ls in rows], total


def _snapshot(obj, sheet: str) -> dict:
    cols = [c.key for c in obj.__table__.columns if c.key not in ("original_file",)]
    return {c: jsonable(getattr(obj, c)) for c in cols}


def _version(db, user, batch, sheet, obj, change_type, changes, source_id=None):
    db.add(RecordVersion(entity_type=ENTITY[sheet], entity_id=obj.id,
                         source_id=source_id or getattr(obj, differ.SOURCE_KEY[sheet]),
                         version=obj.version, change_type=change_type,
                         previous_values=json.loads(json.dumps(_snapshot(obj, sheet), default=jsonable)),
                         changes=changes, previous_batch_id=obj.ingestion_batch_id, batch_id=batch.id,
                         file_sha256=batch.file_sha256, changed_by=user.id))
    if sheet != "documents":  # evidence `version` is the document-version number, never bumped by import
        obj.version = (obj.version or 1) + 1


def _jurisdiction_of(sheet, obj, project_districts: dict):
    return obj.district_id if sheet == "projects" else project_districts.get(obj.project_id)


def _preload(db, diff, kind: str) -> dict:
    """Load every entity this phase touches with one IN query per sheet (db.get then hits the identity map) and the
    district of each owning project in one more query, instead of 1-2 queries per changed row."""
    project_districts: dict = {}
    for sheet in differ.SHEETS:
        ids = [e["entity_id"] for e in diff[sheet][kind]]
        model = differ.MODEL[sheet]
        for i in range(0, len(ids), 1000):
            objs = db.scalars(select(model).where(model.id.in_(ids[i:i + 1000]))).all()
            if sheet != "projects":
                missing = {o.project_id for o in objs if o.project_id} - set(project_districts)
                if missing:
                    project_districts.update(db.execute(select(Project.id, Project.district_id)
                                                        .where(Project.id.in_(missing))).all())
    return project_districts


def _apply_updates(db, user, batch, diff, contractor_ids) -> int:
    count = 0
    districts = _preload(db, diff, "updated")
    for sheet in differ.SHEETS:
        model = differ.MODEL[sheet]
        for e in diff[sheet]["updated"]:
            obj = db.get(model, e["entity_id"])
            rec = e["record"]
            _version(db, user, batch, sheet, obj, "UPDATED", e["changes"], e["source_id"])
            for ch in e["changes"]:
                f = ch["field"]
                if f == "contractor_id":
                    setattr(obj, f, contractor_ids.get(rec["source_contractor_id"]))
                elif f == "source_description":
                    obj.source_description = rec["description"]
                else:
                    setattr(obj, f, ProjectStatus(rec[f]) if f == "project_status" else rec[f])
            if sheet == "progress" and not obj.verified_by_user_id:
                obj.verification_status = obj.verification_status or "UNVERIFIED"
                obj.verified_physical_progress = (obj.reported_physical_progress
                                                  if obj.verification_status == "VERIFIED" else None)
                obj.verified_at = None  # an import records no verifying authority or time
            obj.ingestion_batch_id = batch.id
            obj.source_row_reference = f"{sheet.capitalize()}!{rec['row']}"
            if hasattr(obj, "original_values") and rec.get("original_values"):
                obj.original_values = rec["original_values"]
            ledger.record(db, user.id, "RECORD_UPDATED_BY_IMPORT", ENTITY[sheet], obj.id,
                          {"batch_id": batch.id, "source_id": e["source_id"], "changes": e["changes"],
                           "new_version": obj.version}, _jurisdiction_of(sheet, obj, districts))
            count += 1
    return count


def _withdraw(db, user, batch, diff) -> int:
    count = 0
    districts = _preload(db, diff, "removed")
    for sheet in differ.SHEETS:
        model = differ.MODEL[sheet]
        for e in diff[sheet]["removed"]:
            obj = db.get(model, e["entity_id"])
            targets = [obj]
            if sheet == "documents":  # a document is a version group: withdraw every version, keep the history
                targets = db.scalars(select(model).where(model.document_group_id == obj.document_group_id,
                                                         model.record_status == "ACTIVE")).all() or [obj]
            for t in targets:
                _version(db, user, batch, sheet, t, "WITHDRAWN", [{"field": "record_status", "current": "ACTIVE",
                                                                   "incoming": "WITHDRAWN"}], e["source_id"])
                t.record_status = "WITHDRAWN"
                ledger.record(db, user.id, "RECORD_WITHDRAWN_BY_IMPORT", ENTITY[sheet], t.id,
                              {"batch_id": batch.id, "source_id": e["source_id"], "new_version": t.version},
                              _jurisdiction_of(sheet, t, districts))
            count += 1
    return count


def _persist(db: Session, user: User, batch: IngestionBatch, accepted: dict, diff: dict, options: dict) -> dict:
    contractor_ids = dict(db.execute(select(Contractor.source_contractor_id, Contractor.id)).all())
    new_contractors = [Contractor(source_contractor_id=c["source_contractor_id"], name=c["name"],
                                  registration_reference=c["registration_reference"],
                                  address_or_region=c["address_or_region"], ingestion_batch_id=batch.id,
                                  is_synthetic=config.SYNTHETIC_DATA_MODE) for c in accepted["contractors"]]
    db.add_all(new_contractors)
    db.flush()  # one batched INSERT (client-side ids), not one flush per contractor
    contractor_ids.update({c.source_contractor_id: c.id for c in new_contractors})
    project_ids = dict(db.execute(select(Project.source_project_id, Project.id)
                                  .where(Project.source_namespace == NAMESPACE)).all())
    new_projects = []
    for e in diff["projects"]["new"]:
        p = e["record"]
        fields = {k: v for k, v in p.items() if k not in ("row", "implementing_agency_id", "project_status")}
        new_projects.append((p, Project(source_namespace=NAMESPACE, ingestion_batch_id=batch.id,
                                        source_row_reference=f"Projects!{p['row']}",
                                        project_status=ProjectStatus(p["project_status"]), created_by_user_id=user.id,
                                        implementing_agency_id=p["implementing_agency_id"] or None,
                                        is_synthetic=config.SYNTHETIC_DATA_MODE, **fields)))
    db.add_all([o for _, o in new_projects])
    db.flush()  # batched INSERT; ids are generated client-side so no per-row round trip or follow-up UPDATE
    assignments = 0
    for p, obj in new_projects:
        project_ids[obj.source_project_id] = obj.id
        if p["implementing_agency_id"]:
            db.add(ProjectAssignment(project_id=obj.id, implementing_agency_id=p["implementing_agency_id"],
                                     assigned_by_user_id=user.id, effective_from=p["start_date"] or utcnow().date(),
                                     assignment_status=AssignmentStatus.ACTIVE,
                                     reason=f"Imported from source workbook (batch {batch.id})."))
            assignments += 1
    for e in diff["payments"]["new"]:
        x = e["record"]
        db.add(Payment(source_payment_id=x["source_payment_id"], project_id=project_ids[x["source_project_id"]],
                       contractor_id=contractor_ids.get(x["source_contractor_id"]), amount=x["amount"],
                       payment_date=x["payment_date"], payment_stage=x["payment_stage"],
                       invoice_reference=x["invoice_reference"], description=x["description"],
                       ingestion_batch_id=batch.id, source_row_reference=f"Payments!{x['row']}",
                       original_values=x["original_values"], is_synthetic=config.SYNTHETIC_DATA_MODE))
    for e in diff["progress"]["new"]:
        x = e["record"]
        db.add(ProgressUpdate(source_progress_id=x["source_progress_id"], project_id=project_ids[x["source_project_id"]],
                              reported_physical_progress=x["reported_physical_progress"],
                              progress_date=x["progress_date"], milestone=x["milestone"],
                              verification_status=x["verification_status"] or "UNVERIFIED",
                              verified_physical_progress=(x["reported_physical_progress"]
                                                          if x["verification_status"] == "VERIFIED" else None),
                              ingestion_batch_id=batch.id,
                              source_row_reference=f"Progress!{x['row']}", original_values=x["original_values"],
                              is_synthetic=config.SYNTHETIC_DATA_MODE))
    for e in diff["documents"]["new"]:
        x = e["record"]
        db.add(EvidenceDocument(source_document_id=x["source_document_id"], project_id=project_ids[x["source_project_id"]],
                                document_type=x["document_type"], original_filename=x["original_filename"],
                                document_date=x["document_date"], source_description=x["description"],
                                is_reference_only=True, uploaded_by=user.id, ingestion_batch_id=batch.id,
                                source_row_reference=f"Documents!{x['row']}", is_synthetic=config.SYNTHETIC_DATA_MODE))
    db.flush()
    created = {"contractors": len(accepted["contractors"])} | {s: len(diff[s]["new"]) for s in differ.SHEETS}
    updated = _apply_updates(db, user, batch, diff, contractor_ids) if options["apply_updates"] else 0
    withdrawn = _withdraw(db, user, batch, diff) if options["withdraw_missing"] else 0
    return created | {"agency_assignments": assignments, "updated": updated, "withdrawn": withdrawn,
                      "conflicting_skipped": sum(len(diff[s]["conflicting"]) for s in differ.SHEETS)}


CONFIRM_LOCK_KEY = 815_2028


def confirm(db: Session, user: User, batch_id: str, options: dict) -> dict:
    db.execute(text("SELECT pg_advisory_xact_lock(:k)"), {"k": CONFIRM_LOCK_KEY})
    batch = _visible_batch(db, user, batch_id, for_update=True)
    if batch.status != BatchStatus.PREVIEWED:
        raise ApiError(409, "INVALID_STATE_TRANSITION", "This import batch has already been confirmed.")
    ext = batch.original_filename.lower().rsplit(".", 1)[-1]
    result, summary, diff = _run_validation(db, user, ext, batch.original_file)
    if differ.fingerprint(diff) != batch.diff_fingerprint:
        raise ApiError(409, "INVALID_STATE_TRANSITION",
                       "Existing records changed since this preview. Upload the workbook again to review a fresh diff.")
    counts = summary["diff"]
    actionable = (sum(counts[s]["new"] for s in counts) + len(result.accepted["contractors"])
                  + (sum(counts[s]["updated"] for s in counts) if options["apply_updates"] else 0)
                  + (sum(counts[s]["removed"] for s in counts) if options["withdraw_missing"] else 0))
    if result.blocking or actionable == 0:
        raise ApiError(422, "VALIDATION_ERROR", "Nothing would change with the selected options.",
                       [{"message": m} for m in result.blocking] or
                       [{"message": "No new records; updates and withdrawals were not selected or none exist."}])
    try:
        changed = _persist(db, user, batch, result.accepted, diff, options)
    except Exception:
        db.rollback()
        raise
    _store_summary(batch, result, summary, diff, None)
    batch.validation_summary = {**batch.validation_summary, "created": changed}
    batch.confirm_options = options
    batch.status, batch.confirmed_by, batch.confirmed_at = BatchStatus.CONFIRMED, user.id, utcnow()
    ledger.record(db, user.id, "INGESTION_CONFIRMED", "ingestion_batch", batch.id,
                  {"file_sha256": batch.file_sha256, "options": options, "result": changed})
    db.commit()
    return _batch_payload(batch)
