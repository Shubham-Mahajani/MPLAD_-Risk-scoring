import hashlib

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core import config
from app.core.errors import ApiError
from app.core.rbac import scoped_district_ids
from app.features.auth.models import User
from app.features.evidence_management.models import EvidenceDocument
from app.features.ingestion import reader, validator
from app.features.ingestion.models import IngestionBatch
from app.features.ledger import service as ledger
from app.features.project_management.models import (Contractor, ImplementingAgency, Jurisdiction, Payment,
                                                    ProgressUpdate, Project, ProjectAssignment)
from app.shared.base import jsonable, row_dict, utcnow
from app.shared.enums import AssignmentStatus, BatchStatus, JurisdictionType, ProjectStatus, Role

NAMESPACE = "WORKBOOK"
MAX_RETURNED_ISSUES = 2000
BATCH_FIELDS = ["id", "original_filename", "file_sha256", "hash_algorithm", "file_size", "mime_type", "uploaded_by",
                "uploaded_at", "status", "accepted_rows", "rejected_rows", "warning_count", "confirmed_by",
                "confirmed_at"]


def _context(db: Session, user: User) -> validator.Context:
    districts = {}
    rows = db.execute(select(Jurisdiction).where(Jurisdiction.jurisdiction_type == JurisdictionType.DISTRICT)).scalars()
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
    )


def _run_validation(db: Session, user: User, ext: str, data: bytes):
    try:
        sheets, ignored = reader.read_file(ext, data)
    except reader.FileRejected as e:
        raise ApiError(422, e.code, e.message)
    result = validator.validate(sheets, _context(db, user), ignored)
    return result, validator.summarise(result)


def _batch_payload(batch: IngestionBatch, include_issues: bool = True) -> dict:
    data = row_dict(batch, BATCH_FIELDS)
    summary = batch.validation_summary or {}
    data["summary"] = {k: v for k, v in summary.items() if k not in ("issues", "preview_projects")}
    if include_issues:
        data["issues"] = summary.get("issues", [])
        data["issues_truncated"] = summary.get("issues_truncated", False)
        data["preview_projects"] = summary.get("preview_projects", [])
    return data


def _store_summary(batch: IngestionBatch, result, summary: dict, duplicate_of: str | None):
    issues = result.issues
    if duplicate_of:
        issues = [{"sheet": None, "row": None, "column": None, "severity": "WARNING", "code": "DUPLICATE_FILE",
                   "message": f"An identical file (same SHA-256) was already imported in batch {duplicate_of}."}] + issues
        summary["warning_count"] += 1
    summary["issues"] = issues[:MAX_RETURNED_ISSUES]
    summary["issues_truncated"] = len(issues) > MAX_RETURNED_ISSUES
    summary["preview_projects"] = [{k: jsonable(v) for k, v in r.items() if k != "original_values"}
                                   for r in result.accepted["projects"][:25]]
    batch.validation_summary = summary
    batch.accepted_rows, batch.rejected_rows = summary["accepted_rows"], summary["rejected_rows"]
    batch.warning_count = summary["warning_count"]


def preview(db: Session, user: User, filename: str, content_type: str | None, data: bytes) -> dict:
    try:
        ext = reader.check_file(filename, data, config.MAX_UPLOAD_BYTES)
    except reader.FileRejected as e:
        raise ApiError(413 if e.code == "FILE_TOO_LARGE" else 422, e.code, e.message)
    sha = hashlib.sha256(data).hexdigest()
    result, summary = _run_validation(db, user, ext, data)
    duplicate_of = db.scalar(select(IngestionBatch.id).where(IngestionBatch.file_sha256 == sha,
                                                             IngestionBatch.status == BatchStatus.CONFIRMED).limit(1))
    batch = IngestionBatch(original_filename=filename[:300], file_sha256=sha, file_size=len(data),
                           mime_type=content_type, original_file=data, uploaded_by=user.id,
                           status=BatchStatus.PREVIEWED)
    _store_summary(batch, result, summary, duplicate_of)
    db.add(batch)
    db.flush()
    ledger.record(db, user.id, "INGESTION_PREVIEWED", "ingestion_batch", batch.id,
                  {"filename": batch.original_filename, "file_sha256": sha, "file_size": len(data),
                   "accepted_rows": batch.accepted_rows, "rejected_rows": batch.rejected_rows})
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
    rows = db.scalars(q.order_by(IngestionBatch.uploaded_at.desc()).offset(offset).limit(limit)).all()
    return [_batch_payload(b, include_issues=False) for b in rows], total


def _persist(db: Session, user: User, batch: IngestionBatch, accepted: dict) -> dict:
    contractor_ids = dict(db.execute(select(Contractor.source_contractor_id, Contractor.id)).all())
    for c in accepted["contractors"]:
        obj = Contractor(source_contractor_id=c["source_contractor_id"], name=c["name"],
                         registration_reference=c["registration_reference"], address_or_region=c["address_or_region"],
                         ingestion_batch_id=batch.id, is_synthetic=config.SYNTHETIC_DATA_MODE)
        db.add(obj)
        db.flush()
        contractor_ids[obj.source_contractor_id] = obj.id
    project_ids = dict(db.execute(select(Project.source_project_id, Project.id)
                                  .where(Project.source_namespace == NAMESPACE)).all())
    assignments = 0
    for p in accepted["projects"]:
        fields = {k: v for k, v in p.items() if k not in ("row", "implementing_agency_id")}
        obj = Project(source_namespace=NAMESPACE, ingestion_batch_id=batch.id, source_row_reference=f"Projects!{p['row']}",
                      project_status=ProjectStatus(p["project_status"]), created_by_user_id=user.id,
                      is_synthetic=config.SYNTHETIC_DATA_MODE,
                      **{k: v for k, v in fields.items() if k != "project_status"})
        db.add(obj)
        db.flush()
        project_ids[obj.source_project_id] = obj.id
        if p["implementing_agency_id"]:
            db.add(ProjectAssignment(project_id=obj.id, implementing_agency_id=p["implementing_agency_id"],
                                     assigned_by_user_id=user.id, effective_from=p["start_date"] or utcnow().date(),
                                     assignment_status=AssignmentStatus.ACTIVE,
                                     reason=f"Imported from source workbook (batch {batch.id})."))
            obj.implementing_agency_id = p["implementing_agency_id"]
            assignments += 1
    for x in accepted["payments"]:
        db.add(Payment(source_payment_id=x["source_payment_id"], project_id=project_ids[x["source_project_id"]],
                       contractor_id=contractor_ids.get(x["source_contractor_id"]), amount=x["amount"],
                       payment_date=x["payment_date"], payment_stage=x["payment_stage"],
                       invoice_reference=x["invoice_reference"], description=x["description"],
                       ingestion_batch_id=batch.id, source_row_reference=f"Payments!{x['row']}",
                       original_values=x["original_values"], is_synthetic=config.SYNTHETIC_DATA_MODE))
    for x in accepted["progress"]:
        db.add(ProgressUpdate(source_progress_id=x["source_progress_id"], project_id=project_ids[x["source_project_id"]],
                              reported_physical_progress=x["reported_physical_progress"],
                              progress_date=x["progress_date"], milestone=x["milestone"],
                              verification_status=x["verification_status"], ingestion_batch_id=batch.id,
                              source_row_reference=f"Progress!{x['row']}", original_values=x["original_values"],
                              is_synthetic=config.SYNTHETIC_DATA_MODE))
    for x in accepted["documents"]:
        db.add(EvidenceDocument(source_document_id=x["source_document_id"], project_id=project_ids[x["source_project_id"]],
                                document_type=x["document_type"], original_filename=x["original_filename"],
                                document_date=x["document_date"], source_description=x["description"],
                                is_reference_only=True, uploaded_by=user.id, ingestion_batch_id=batch.id,
                                source_row_reference=f"Documents!{x['row']}", is_synthetic=config.SYNTHETIC_DATA_MODE))
    db.flush()
    return {k: len(v) for k, v in accepted.items()} | {"agency_assignments": assignments}


def confirm(db: Session, user: User, batch_id: str) -> dict:
    batch = _visible_batch(db, user, batch_id, for_update=True)
    if batch.status != BatchStatus.PREVIEWED:
        raise ApiError(409, "INVALID_STATE_TRANSITION", "This import batch has already been confirmed.")
    ext = batch.original_filename.lower().rsplit(".", 1)[-1]
    result, summary = _run_validation(db, user, ext, batch.original_file)
    if not summary["can_confirm"]:
        raise ApiError(422, "VALIDATION_ERROR", "Nothing can be imported from this batch.",
                       [{"message": m} for m in summary["blocking_errors"]] or [{"message": "No accepted rows."}])
    try:
        created = _persist(db, user, batch, result.accepted)
    except Exception:
        db.rollback()
        raise
    _store_summary(batch, result, summary, None)
    batch.validation_summary = {**batch.validation_summary, "created": created}
    batch.status, batch.confirmed_by, batch.confirmed_at = BatchStatus.CONFIRMED, user.id, utcnow()
    ledger.record(db, user.id, "INGESTION_CONFIRMED", "ingestion_batch", batch.id,
                  {"file_sha256": batch.file_sha256, "created": created})
    db.commit()
    return _batch_payload(batch)
