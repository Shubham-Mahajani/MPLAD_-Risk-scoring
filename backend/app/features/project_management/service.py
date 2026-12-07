from datetime import date

from sqlalchemy import false, func, or_, select, true
from sqlalchemy.orm import Session, defer, joinedload

from app.core.errors import ApiError
from app.core.rbac import can, scoped_district_ids
from app.features.auth.models import User
from app.features.evidence_management.models import EvidenceDocument
from app.features.ingestion.models import IngestionBatch
from app.features.ledger import service as ledger
from app.features.ledger.models import AuditEvent
from app.features.project_management.models import (Contractor, ImplementingAgency, Jurisdiction, Payment,
                                                    ProgressUpdate, Project, ProjectAssignment)
from app.shared.base import jsonable, new_id, row_dict, utcnow
from app.shared.enums import AssignmentStatus, JurisdictionType, ProgressVerificationStatus, ProjectStatus, Role

PROJECT_FIELDS = ["id", "record_status", "version", "source_namespace", "source_project_id", "title", "category", "district_id", "location_name",
                  "sanctioned_amount", "estimated_amount", "quantity", "unit_of_measure", "project_status",
                  "implementing_agency_id", "start_date", "expected_end_date", "is_synthetic", "created_at"]
DETAIL_FIELDS = PROJECT_FIELDS + ["description", "latitude", "longitude", "specifications", "recommended_at",
                                  "sanctioned_at", "ingestion_batch_id", "source_row_reference", "original_values",
                                  "updated_at"]
ADMIN_METADATA_FIELDS = ["id", "source_project_id", "title", "category", "district_id", "project_status",
                         "is_synthetic", "created_at"]

PS = ProjectStatus
TERMINAL_STATUSES = {PS.COMPLETED, PS.CANCELLED, PS.REJECTED}
# Execution-lifecycle transitions served by PATCH /projects/{id}/status. Feasibility and sanction have their own
# routes; AGENCY_ASSIGNED is only reached by assigning an agency. ON_HOLD -> previous status is resolved at runtime.
PROJECT_TRANSITIONS: dict[ProjectStatus, set[ProjectStatus]] = {
    PS.AGENCY_ASSIGNED: {PS.IN_PROGRESS},
    PS.IN_PROGRESS: {PS.COMPLETION_REPORTED},
    PS.COMPLETION_REPORTED: {PS.UNDER_VERIFICATION},
    PS.UNDER_VERIFICATION: {PS.COMPLETED, PS.IN_PROGRESS},
}
HOLD_OR_CANCEL = {PS.ON_HOLD, PS.CANCELLED}
# Statuses in which a payment may be recorded (the project must have been sanctioned).
PAYABLE_STATUSES = {PS.SANCTIONED, PS.AGENCY_ASSIGNED, PS.IN_PROGRESS, PS.COMPLETION_REPORTED,
                    PS.UNDER_VERIFICATION, PS.COMPLETED, PS.ON_HOLD}


def next_statuses(current: ProjectStatus, previous: ProjectStatus | None = None) -> list[ProjectStatus]:
    """Pure: statuses PATCH /projects/{id}/status accepts from `current` (`previous` = status before ON_HOLD)."""
    if current in TERMINAL_STATUSES:
        return []
    if current == PS.ON_HOLD:
        out = [previous] if previous and previous not in TERMINAL_STATUSES and previous != PS.ON_HOLD else []
        return out + [PS.CANCELLED]
    return sorted(PROJECT_TRANSITIONS.get(current, set()) | HOLD_OR_CANCEL, key=lambda x: x.value)


def _status_before_hold(db: Session, project_id: str) -> ProjectStatus | None:
    # Only the metadata column is needed (not the whole hash-chain row).
    # Filter to hold transitions in SQL (JSONB ->> 'to_status') instead of pulling every status change for the project.
    events = db.scalars(select(AuditEvent.event_metadata).where(
        AuditEvent.entity_id == project_id, AuditEvent.action == "PROJECT_STATUS_CHANGED",
        AuditEvent.event_metadata["to_status"].astext == PS.ON_HOLD.value)
        .order_by(AuditEvent.sequence.desc()).limit(20)).all()
    for e in events:
        meta = e or {}
        if meta.get("to_status") == PS.ON_HOLD.value and meta.get("from_status") in ProjectStatus.__members__:
            return ProjectStatus(meta["from_status"])
    return None


def allowed_transitions(db: Session, user: User, p: Project) -> list[str]:
    if not can(user.role, "project.update_status") or p.record_status != "ACTIVE":
        return []
    prev = _status_before_hold(db, p.id) if p.project_status == PS.ON_HOLD else None
    return [x.value for x in next_statuses(p.project_status, prev)]


def jurisdiction_dict(j: Jurisdiction) -> dict:
    return row_dict(j, ["id", "name", "jurisdiction_type", "district_code", "state_code", "parent_jurisdiction_id",
                        "is_synthetic"])


def agency_dict(a: ImplementingAgency) -> dict:
    return row_dict(a, ["id", "source_agency_id", "name", "agency_type", "district_id", "registration_reference",
                        "is_active", "is_synthetic"])


def user_districts(db: Session, user: User) -> set[str]:
    """scoped_district_ids for the user's jurisdictions, memoised on the (per-request) session."""
    ids = tuple(sorted(j.id for j in user.jurisdictions))
    memo = db.info.setdefault("_scope_memo", {})
    if ids not in memo:
        jurs = list(user.jurisdictions)
        if jurs and all(hasattr(j, "jurisdiction_type") for j in jurs):
            districts = {j.id for j in jurs if j.jurisdiction_type == JurisdictionType.DISTRICT}
            districts |= {j.parent_jurisdiction_id for j in jurs
                          if j.jurisdiction_type == JurisdictionType.CONSTITUENCY and j.parent_jurisdiction_id}
            states = [j.id for j in jurs if j.jurisdiction_type == JurisdictionType.STATE]
            if states:
                districts |= set(db.scalars(select(Jurisdiction.id).where(
                    Jurisdiction.parent_jurisdiction_id.in_(states),
                    Jurisdiction.jurisdiction_type == JurisdictionType.DISTRICT)).all())
            memo[ids] = districts
        else:
            memo[ids] = scoped_district_ids(db, list(ids))
    return set(memo[ids])


def visibility_clause(db: Session, user: User):
    """Server-side record scope for project queries (applied inside the SQL, before paging)."""
    if user.role in (Role.MP_OFFICE, Role.DISTRICT_AUTHORITY, Role.DISTRICT_AUDITOR):
        districts = user_districts(db, user)
        return Project.district_id.in_(districts) if districts else false()
    if user.role == Role.IMPLEMENTING_AGENCY:
        if not user.agency_id:
            return false()
        return Project.id.in_(select(ProjectAssignment.project_id).where(
            ProjectAssignment.implementing_agency_id == user.agency_id,
            ProjectAssignment.assignment_status == AssignmentStatus.ACTIVE))
    if user.role == Role.PLATFORM_ADMIN:
        return true()
    return false()


def _list_load_options(user: User) -> list:
    opts = [joinedload(Project.district), defer(Project.description), defer(Project.specifications),
            defer(Project.original_values), defer(Project.feasibility_notes), defer(Project.sanction_notes)]
    if user.role != Role.PLATFORM_ADMIN:
        opts.append(joinedload(Project.implementing_agency))
    return opts


def _project_summary(p: Project, user: User) -> dict:
    if user.role == Role.PLATFORM_ADMIN:
        data = row_dict(p, ADMIN_METADATA_FIELDS)
    else:
        data = row_dict(p, PROJECT_FIELDS)
        data["implementing_agency_name"] = p.implementing_agency.name if p.implementing_agency else None
    data["district_name"] = p.district.name if p.district else None
    return data


def list_projects(db: Session, user: User, filters: dict, offset: int, limit: int) -> tuple[list[dict], int]:
    clauses = [visibility_clause(db, user), Project.record_status == (filters.get("record_status") or "ACTIVE")]
    if filters.get("q"):
        like = f"%{filters['q'].strip()}%"
        clauses.append(or_(Project.title.ilike(like), Project.source_project_id.ilike(like)))
    for key in ("district_id", "category", "project_status"):
        if filters.get(key):
            clauses.append(getattr(Project, key) == filters[key])
    if filters.get("is_synthetic") is not None:
        clauses.append(Project.is_synthetic == filters["is_synthetic"])
    total = db.scalar(select(func.count()).select_from(Project).where(*clauses))
    # Eager-load district/agency (many-to-one joins, no row multiplication) and skip heavy JSONB/text columns the
    # summary never reads, so a page is one query instead of 1 + up to 2 per distinct district/agency.
    rows = db.scalars(select(Project).options(*_list_load_options(user)).where(*clauses)
                      .order_by(Project.created_at.desc(), Project.source_project_id)
                      .offset(offset).limit(limit)).unique().all()
    out = [_project_summary(p, user) for p in rows]  # built before commit: commit would expire the rows (N+1 reloads)
    if user.role == Role.PLATFORM_ADMIN:
        ledger.record(db, user.id, "ADMIN_SUPPORT_ACCESS", "project_list", None, {"filters": filters, "count": len(rows)})
        db.commit()
    return out, total


def project_facets(db: Session, user: User, record_status: str = "ACTIVE") -> dict:
    clauses = [visibility_clause(db, user), Project.record_status == record_status]
    rows = db.execute(
        select(Project.district_id, Jurisdiction.name, Project.category, ImplementingAgency.name)
        .join(Jurisdiction, Jurisdiction.id == Project.district_id)
        .outerjoin(ImplementingAgency, ImplementingAgency.id == Project.implementing_agency_id)
        .where(*clauses)
        .distinct()
    ).all()
    districts = sorted({(did, dname) for did, dname, _, _ in rows if did}, key=lambda x: x[1])
    categories = sorted({cat for _, _, cat, _ in rows if cat})
    agencies = sorted({aname for _, _, _, aname in rows if aname}) if user.role != Role.PLATFORM_ADMIN else []
    return {"districts": [{"id": did, "name": dname} for did, dname in districts],
            "categories": categories, "agencies": agencies}


def get_visible_project(db: Session, user: User, project_id: str, include_batch: bool = False,
                        lock: bool = False) -> Project:
    opts = [joinedload(Project.district), joinedload(Project.implementing_agency)]
    if include_batch:
        opts.append(joinedload(Project.ingestion_batch).defer(IngestionBatch.original_file)
                    .defer(IngestionBatch.validation_summary).defer(IngestionBatch.confirm_options))
    q = select(Project).options(*opts).where(Project.id == project_id, visibility_clause(db, user))
    if lock:  # row lock in the same statement (OF projects: the joined district/agency rows stay unlocked)
        q = q.with_for_update(of=Project).execution_options(populate_existing=True)
    project = db.scalar(q)


    if project is None:
        raise ApiError(404, "NOT_FOUND", "Project not found.")
    return project


def project_detail(db: Session, user: User, project_id: str) -> dict:
    p = get_visible_project(db, user, project_id, include_batch=user.role != Role.PLATFORM_ADMIN)
    if user.role == Role.PLATFORM_ADMIN:
        data = _project_summary(p, user)  # before commit (commit expires attributes)
        ledger.record(db, user.id, "ADMIN_SUPPORT_ACCESS", "project", p.id, {"view": "metadata"}, p.district_id)
        db.commit()
        data["access_note"] = "Platform Administrator support view: metadata only."
        return data
    data = row_dict(p, DETAIL_FIELDS + ["feasibility_notes", "sanction_notes", "sanctioned_by_user_id"])
    data["allowed_transitions"] = allowed_transitions(db, user, p)
    data["district"] = jurisdiction_dict(p.district)
    data["implementing_agency"] = agency_dict(p.implementing_agency) if p.implementing_agency else None
    assignments = db.scalars(select(ProjectAssignment).options(joinedload(ProjectAssignment.implementing_agency))
                             .where(ProjectAssignment.project_id == p.id)
                             .order_by(ProjectAssignment.assigned_at.desc())).all()
    data["assignments"] = [{**row_dict(a, ["id", "implementing_agency_id", "assigned_by_user_id", "assigned_at",
                                           "effective_from", "effective_to", "assignment_status", "reason"]),
                            "implementing_agency_name": a.implementing_agency.name} for a in assignments]
    if can(user.role, "project.view_payments"):
        pays = db.scalars(select(Payment).options(joinedload(Payment.contractor), defer(Payment.original_values))
                          .where(Payment.project_id == p.id).order_by(Payment.payment_date)).unique().all()
        data["payments"] = [{**row_dict(x, ["id", "source_payment_id", "amount", "payment_date", "payment_stage",
                                            "invoice_reference", "description", "ingestion_batch_id",
                                            "source_row_reference", "is_synthetic", "record_status", "version"]),
                             "contractor": ({"id": x.contractor.id, "source_contractor_id": x.contractor.source_contractor_id,
                                             "name": x.contractor.name} if x.contractor else None)} for x in pays]
        active = [x.amount for x in pays if x.record_status == "ACTIVE"]
        data["payments_total"] = jsonable(sum(active, start=0) if active else None)
    if can(user.role, "project.view_progress"):
        prog = db.scalars(select(ProgressUpdate).options(defer(ProgressUpdate.original_values))
                          .where(ProgressUpdate.project_id == p.id)
                          .order_by(ProgressUpdate.progress_date)).all()
        data["progress_updates"] = [row_dict(x, ["id", "source_progress_id", "reported_physical_progress",
                                                 "progress_date", "milestone", "verification_status",
                                                 "verified_physical_progress", "verified_by_user_id", "verified_at",
                                                 "verification_note", "reported_by_user_id", "evidence_id",
                                                 "ingestion_batch_id", "source_row_reference", "record_status",
                                                 "version"]) for x in prog]
    if can(user.role, "project.view_documents"):
        docs = db.scalars(project_documents_stmt(user, p.id)).all()
        from app.features.evidence_management.service import version_counts
        vcounts = version_counts(db, (d.document_group_id for d in docs))
        data["documents"] = [{**row_dict(d, ["id", "source_document_id", "document_type", "original_filename",
                                             "document_date", "source_description", "is_reference_only", "sha256",
                                             "version", "record_status", "document_group_id", "is_current"]),
                              "version_count": vcounts.get(d.document_group_id, d.version)} for d in docs]
    if can(user.role, "risk.view"):
        from app.features.risk_analysis.service import latest_for_project
        data["latest_assessment"] = latest_for_project(db, p.id)








    if p.ingestion_batch:
        b = p.ingestion_batch
        data["source_batch"] = row_dict(b, ["id", "original_filename", "file_sha256", "uploaded_at", "status",
                                            "confirmed_at"])
    else:
        data["source_batch"] = None
    return data


def project_documents_stmt(user: User, project_id: str):
    """Documents shown in project detail; same visibility rule as evidence_management (ACTIVE only, and
    investigation-linked evidence only for roles holding investigation.view)."""
    stmt = (select(EvidenceDocument).options(defer(EvidenceDocument.extracted_text))
            .where(EvidenceDocument.project_id == project_id, EvidenceDocument.record_status == "ACTIVE",
                   EvidenceDocument.is_current.is_(True)))
    if not can(user.role, "investigation.view"):
        stmt = stmt.where(EvidenceDocument.investigation_id.is_(None))
    return stmt


def create_recommendation(db: Session, user: User, body) -> dict:
    districts = user_districts(db, user)
    if body.district_id not in districts:
        raise ApiError(403, "FORBIDDEN", "The district is outside your assigned scope.")
    pid = new_id("prj")
    p = Project(id=pid, source_namespace="APP_RECOMMENDATION", source_project_id=pid, title=body.title.strip(),
                description=body.description, category=body.category, district_id=body.district_id,
                location_name=body.location_name, latitude=body.latitude, longitude=body.longitude,
                estimated_amount=body.estimated_amount, quantity=body.quantity, unit_of_measure=body.unit_of_measure,
                project_status=ProjectStatus.RECOMMENDED, recommended_at=utcnow(), created_by_user_id=user.id,
                is_synthetic=True)
    db.add(p)
    db.flush()
    ledger.record(db, user.id, "PROJECT_RECOMMENDED", "project", p.id, {"title": p.title}, p.district_id)
    db.commit()
    return project_detail(db, user, p.id)


def assign_agency(db: Session, user: User, project_id: str, body) -> dict:
    project = get_visible_project(db, user, project_id)
    if project.record_status != "ACTIVE":
        raise ApiError(409, "INVALID_STATE_TRANSITION", "A withdrawn project cannot be assigned an agency.")
    agency = db.get(ImplementingAgency, body.implementing_agency_id)
    if agency is None or not agency.is_active:
        raise ApiError(422, "VALIDATION_ERROR", "Implementing agency not found or inactive.")
    if agency.district_id and agency.district_id != project.district_id:
        raise ApiError(422, "VALIDATION_ERROR", "Agency belongs to a different district than the project.")
    if project.project_status in (ProjectStatus.REJECTED, ProjectStatus.CANCELLED, ProjectStatus.COMPLETED):
        raise ApiError(409, "INVALID_STATE_TRANSITION",
                       f"An agency cannot be assigned to a project in status {project.project_status.value}.")
    effective_from = body.effective_from or date.today()
    current = db.scalar(select(ProjectAssignment).where(ProjectAssignment.project_id == project.id,
                                                        ProjectAssignment.assignment_status == AssignmentStatus.ACTIVE)
                        .with_for_update())
    if current and current.implementing_agency_id == agency.id:
        raise ApiError(409, "INVALID_STATE_TRANSITION", "This agency is already the active assignment.")
    previous_agency = None
    if current:
        previous_agency = current.implementing_agency_id
        current.assignment_status = AssignmentStatus.ENDED
        current.effective_to = max(effective_from, current.effective_from)
    a = ProjectAssignment(project_id=project.id, implementing_agency_id=agency.id, assigned_by_user_id=user.id,
                          effective_from=effective_from, assignment_status=AssignmentStatus.ACTIVE,
                          reason=body.reason.strip())
    db.add(a)
    project.implementing_agency_id = agency.id
    from_status = project.project_status
    if from_status in (PS.RECOMMENDED, PS.SANCTIONED):
        project.project_status = PS.AGENCY_ASSIGNED
    project.updated_at = utcnow()
    db.flush()
    ledger.record(db, user.id, "PROJECT_AGENCY_ASSIGNED", "project", project.id,
                  {"assignment_id": a.id, "implementing_agency_id": agency.id,
                   "previous_implementing_agency_id": previous_agency, "reason": a.reason,
                   "from_status": from_status.value, "to_status": project.project_status.value}, project.district_id)
    db.commit()
    return row_dict(a, ["id", "project_id", "implementing_agency_id", "assigned_by_user_id", "assigned_at",
                        "effective_from", "effective_to", "assignment_status", "reason"])


# ---- lifecycle -----------------------------------------------------------------------------------------------

def _active_project_for_update(db: Session, user: User, project_id: str, expected_version: int | None = None) -> Project:
    project = get_visible_project(db, user, project_id, lock=True)
    if project.record_status != "ACTIVE":
        raise ApiError(409, "INVALID_STATE_TRANSITION", "This project record is withdrawn and cannot be changed.")
    if expected_version is not None and expected_version != project.version:
        raise ApiError(409, "INVALID_STATE_TRANSITION",
                       "The project was changed by someone else (version mismatch). Reload and try again.")
    return project


def _bump(project: Project) -> None:
    project.version = (project.version or 1) + 1
    project.updated_at = utcnow()


def _require_status(project: Project, allowed: set, action: str) -> None:
    if project.project_status not in allowed:
        raise ApiError(409, "INVALID_STATE_TRANSITION",
                       f"{action} is not allowed for a project in status {project.project_status.value}.")


def review_feasibility(db: Session, user: User, project_id: str, body) -> dict:
    project = _active_project_for_update(db, user, project_id, body.expected_version)
    _require_status(project, {PS.RECOMMENDED}, "Feasibility review")
    from_status = project.project_status
    project.project_status = PS.UNDER_FEASIBILITY_REVIEW if body.decision == "FEASIBLE" else PS.REJECTED
    project.feasibility_notes = body.feasibility_notes.strip()
    _bump(project)
    db.flush()
    ledger.record(db, user.id, "PROJECT_FEASIBILITY_REVIEWED", "project", project.id,
                  {"decision": body.decision, "from_status": from_status.value, "to_status": project.project_status.value,
                   "feasibility_notes": project.feasibility_notes}, project.district_id)
    db.commit()
    return project_detail(db, user, project.id)


def sanction_project(db: Session, user: User, project_id: str, body) -> dict:
    project = _active_project_for_update(db, user, project_id, body.expected_version)
    _require_status(project, {PS.UNDER_FEASIBILITY_REVIEW}, "Sanction decision")
    if body.decision == "SANCTION" and body.sanctioned_amount is None:
        raise ApiError(422, "VALIDATION_ERROR", "sanctioned_amount is required when decision is SANCTION.",
                       [{"field": "sanctioned_amount"}])
    from_status = project.project_status
    project.sanction_notes = body.sanction_notes.strip()
    if body.decision == "SANCTION":
        project.project_status = PS.SANCTIONED
        project.sanctioned_amount = body.sanctioned_amount
        project.sanctioned_at = body.sanctioned_at or utcnow()
        project.sanctioned_by_user_id = user.id
    else:
        project.project_status = PS.REJECTED
    _bump(project)
    db.flush()
    ledger.record(db, user.id, "PROJECT_SANCTION_DECIDED", "project", project.id,
                  {"decision": body.decision, "from_status": from_status.value, "to_status": project.project_status.value,
                   "sanctioned_amount": jsonable(project.sanctioned_amount) if body.decision == "SANCTION" else None,
                   "sanction_notes": project.sanction_notes}, project.district_id)
    db.commit()
    return project_detail(db, user, project.id)


def update_status(db: Session, user: User, project_id: str, body) -> dict:
    project = _active_project_for_update(db, user, project_id, body.expected_version)
    current, target = project.project_status, body.to_status
    previous = _status_before_hold(db, project.id) if current == PS.ON_HOLD else None
    allowed = next_statuses(current, previous)
    if target not in allowed:
        raise ApiError(409, "INVALID_STATE_TRANSITION",
                       f"Status cannot change from {current.value} to {target.value}.",
                       [{"allowed": [x.value for x in allowed]}])
    project.project_status = target
    _bump(project)
    db.flush()
    ledger.record(db, user.id, "PROJECT_STATUS_CHANGED", "project", project.id,
                  {"from_status": current.value, "to_status": target.value, "reason": body.reason.strip()},
                  project.district_id)
    db.commit()
    return project_detail(db, user, project.id)


def _payment_dict(x: Payment) -> dict:
    return row_dict(x, ["id", "source_payment_id", "project_id", "contractor_id", "invoice_reference", "amount",
                        "payment_date", "payment_stage", "description", "record_status", "is_synthetic", "created_at"])


def record_payment(db: Session, user: User, project_id: str, body) -> dict:
    project = _active_project_for_update(db, user, project_id)
    if project.project_status not in PAYABLE_STATUSES:
        raise ApiError(409, "INVALID_STATE_TRANSITION",
                       f"Payments cannot be recorded for a project in status {project.project_status.value} "
                       "(it must be sanctioned first).")
    if body.contractor_id and db.get(Contractor, body.contractor_id) is None:
        raise ApiError(422, "VALIDATION_ERROR", "Contractor not found.", [{"field": "contractor_id"}])
    pid = new_id("pay")
    pay = Payment(id=pid, source_payment_id=f"APP-{pid}", project_id=project.id, contractor_id=body.contractor_id,
                  invoice_reference=body.invoice_reference, amount=body.amount, payment_date=body.payment_date,
                  payment_stage=body.payment_stage, description=body.description, is_synthetic=project.is_synthetic)
    db.add(pay)
    project.updated_at = utcnow()
    db.flush()
    ledger.record(db, user.id, "PROJECT_PAYMENT_RECORDED", "project", project.id,
                  {"payment_id": pay.id, "amount": jsonable(pay.amount), "payment_date": jsonable(pay.payment_date),
                   "contractor_id": pay.contractor_id}, project.district_id)
    db.commit()
    db.refresh(pay)
    return _payment_dict(pay)


def submit_progress(db: Session, user: User, project_id: str, body) -> dict:
    if user.role != Role.IMPLEMENTING_AGENCY:
        raise ApiError(403, "FORBIDDEN", "Only an implementing agency can submit progress updates.")
    # visibility_clause limits an agency to projects with its own ACTIVE assignment (others are 404).
    project = _active_project_for_update(db, user, project_id)
    if project.project_status in TERMINAL_STATUSES:
        raise ApiError(409, "INVALID_STATE_TRANSITION",
                       f"Progress cannot be reported for a project in status {project.project_status.value}.")
    if body.evidence_id:
        ev = db.get(EvidenceDocument, body.evidence_id)
        if (ev is None or ev.project_id != project.id or ev.investigation_id is not None
                or ev.record_status != "ACTIVE" or not ev.is_current):
            raise ApiError(422, "VALIDATION_ERROR", "Evidence must be a current document on the same project.",
                           [{"field": "evidence_id"}])
    pid = new_id("prog")
    upd = ProgressUpdate(id=pid, source_progress_id=f"APP-{pid}", project_id=project.id,
                         reported_physical_progress=body.reported_physical_progress, progress_date=body.progress_date,
                         milestone=body.milestone, reported_by_user_id=user.id,
                         verification_status=ProgressVerificationStatus.UNVERIFIED.value,
                         evidence_id=body.evidence_id, is_synthetic=project.is_synthetic)
    db.add(upd)
    project.updated_at = utcnow()
    db.flush()
    ledger.record(db, user.id, "PROJECT_PROGRESS_REPORTED", "project", project.id,
                  {"progress_update_id": upd.id, "reported_physical_progress": jsonable(upd.reported_physical_progress),
                   "progress_date": jsonable(upd.progress_date), "evidence_id": upd.evidence_id}, project.district_id)
    db.commit()
    db.refresh(upd)
    out = row_dict(upd, ["id", "source_progress_id", "project_id", "reported_physical_progress", "progress_date",
                         "milestone", "reported_by_user_id", "verification_status", "evidence_id", "is_synthetic",
                         "created_at"])
    out["reported_physical_progress"] = float(upd.reported_physical_progress)
    return out


def list_jurisdictions(db: Session, jurisdiction_type: str | None) -> list[dict]:
    q = select(Jurisdiction).order_by(Jurisdiction.jurisdiction_type, Jurisdiction.name)
    if jurisdiction_type:
        q = q.where(Jurisdiction.jurisdiction_type == JurisdictionType(jurisdiction_type))
    return [jurisdiction_dict(j) for j in db.scalars(q).all()]


def list_agencies(db: Session, district_id: str | None) -> list[dict]:
    q = select(ImplementingAgency).order_by(ImplementingAgency.name)
    if district_id:
        q = q.where(ImplementingAgency.district_id == district_id)
    return [agency_dict(a) for a in db.scalars(q).all()]
