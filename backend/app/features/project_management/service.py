from datetime import date

from sqlalchemy import false, func, or_, select, true
from sqlalchemy.orm import Session

from app.core.errors import ApiError
from app.core.rbac import can, scoped_district_ids
from app.features.auth.models import User
from app.features.evidence_management.models import EvidenceDocument
from app.features.ingestion.models import IngestionBatch
from app.features.ledger import service as ledger
from app.features.project_management.models import (ImplementingAgency, Jurisdiction, Payment, ProgressUpdate,
                                                    Project, ProjectAssignment)
from app.shared.base import jsonable, new_id, row_dict, utcnow
from app.shared.enums import AssignmentStatus, JurisdictionType, ProjectStatus, Role

PROJECT_FIELDS = ["id", "record_status", "version", "source_namespace", "source_project_id", "title", "category", "district_id", "location_name",
                  "sanctioned_amount", "estimated_amount", "quantity", "unit_of_measure", "project_status",
                  "implementing_agency_id", "start_date", "expected_end_date", "is_synthetic", "created_at"]
DETAIL_FIELDS = PROJECT_FIELDS + ["description", "latitude", "longitude", "specifications", "recommended_at",
                                  "sanctioned_at", "ingestion_batch_id", "source_row_reference", "original_values",
                                  "updated_at"]
ADMIN_METADATA_FIELDS = ["id", "source_project_id", "title", "category", "district_id", "project_status",
                         "is_synthetic", "created_at"]


def jurisdiction_dict(j: Jurisdiction) -> dict:
    return row_dict(j, ["id", "name", "jurisdiction_type", "district_code", "state_code", "parent_jurisdiction_id",
                        "is_synthetic"])


def agency_dict(a: ImplementingAgency) -> dict:
    return row_dict(a, ["id", "source_agency_id", "name", "agency_type", "district_id", "registration_reference",
                        "is_active", "is_synthetic"])


def visibility_clause(db: Session, user: User):
    """Server-side record scope for project queries (applied inside the SQL, before paging)."""
    if user.role in (Role.MP_OFFICE, Role.DISTRICT_AUTHORITY, Role.DISTRICT_AUDITOR):
        districts = scoped_district_ids(db, [j.id for j in user.jurisdictions])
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
    rows = db.scalars(select(Project).where(*clauses).order_by(Project.created_at.desc(), Project.source_project_id)
                      .offset(offset).limit(limit)).all()
    if user.role == Role.PLATFORM_ADMIN:
        ledger.record(db, user.id, "ADMIN_SUPPORT_ACCESS", "project_list", None, {"filters": filters, "count": len(rows)})
        db.commit()
    return [_project_summary(p, user) for p in rows], total


def get_visible_project(db: Session, user: User, project_id: str) -> Project:
    project = db.scalar(select(Project).where(Project.id == project_id, visibility_clause(db, user)))
    if project is None:
        raise ApiError(404, "NOT_FOUND", "Project not found.")
    return project


def project_detail(db: Session, user: User, project_id: str) -> dict:
    p = get_visible_project(db, user, project_id)
    if user.role == Role.PLATFORM_ADMIN:
        ledger.record(db, user.id, "ADMIN_SUPPORT_ACCESS", "project", p.id, {"view": "metadata"}, p.district_id)
        db.commit()
        data = _project_summary(p, user)
        data["access_note"] = "Platform Administrator support view: metadata only."
        return data
    data = row_dict(p, DETAIL_FIELDS)
    data["district"] = jurisdiction_dict(p.district)
    data["implementing_agency"] = agency_dict(p.implementing_agency) if p.implementing_agency else None
    assignments = db.scalars(select(ProjectAssignment).where(ProjectAssignment.project_id == p.id)
                             .order_by(ProjectAssignment.assigned_at.desc())).all()
    data["assignments"] = [{**row_dict(a, ["id", "implementing_agency_id", "assigned_by_user_id", "assigned_at",
                                           "effective_from", "effective_to", "assignment_status", "reason"]),
                            "implementing_agency_name": a.implementing_agency.name} for a in assignments]
    if can(user.role, "project.view_payments"):
        pays = db.scalars(select(Payment).where(Payment.project_id == p.id).order_by(Payment.payment_date)).all()
        data["payments"] = [{**row_dict(x, ["id", "source_payment_id", "amount", "payment_date", "payment_stage",
                                            "invoice_reference", "description", "ingestion_batch_id",
                                            "source_row_reference", "is_synthetic", "record_status", "version"]),
                             "contractor": ({"id": x.contractor.id, "source_contractor_id": x.contractor.source_contractor_id,
                                             "name": x.contractor.name} if x.contractor else None)} for x in pays]
        active = [x.amount for x in pays if x.record_status == "ACTIVE"]
        data["payments_total"] = jsonable(sum(active, start=0) if active else None)
    if can(user.role, "project.view_progress"):
        prog = db.scalars(select(ProgressUpdate).where(ProgressUpdate.project_id == p.id)
                          .order_by(ProgressUpdate.progress_date)).all()
        data["progress_updates"] = [row_dict(x, ["id", "source_progress_id", "reported_physical_progress",
                                                 "progress_date", "milestone", "verification_status",
                                                 "ingestion_batch_id", "source_row_reference", "record_status",
                                                 "version"]) for x in prog]
    if can(user.role, "project.view_documents"):
        docs = db.scalars(select(EvidenceDocument).where(EvidenceDocument.project_id == p.id)).all()
        data["documents"] = [row_dict(d, ["id", "source_document_id", "document_type", "original_filename",
                                          "document_date", "source_description", "is_reference_only", "sha256",
                                          "version", "record_status"]) for d in docs]
    if can(user.role, "risk.view"):
        from app.features.risk_analysis.service import latest_for_project
        data["latest_assessment"] = latest_for_project(db, p.id)
    if p.ingestion_batch_id:
        b = db.get(IngestionBatch, p.ingestion_batch_id)
        data["source_batch"] = row_dict(b, ["id", "original_filename", "file_sha256", "uploaded_at", "status",
                                            "confirmed_at"])
    else:
        data["source_batch"] = None
    return data


def create_recommendation(db: Session, user: User, body) -> dict:
    districts = scoped_district_ids(db, [j.id for j in user.jurisdictions])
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
    db.flush()
    ledger.record(db, user.id, "PROJECT_AGENCY_ASSIGNED", "project", project.id,
                  {"assignment_id": a.id, "implementing_agency_id": agency.id,
                   "previous_implementing_agency_id": previous_agency, "reason": a.reason}, project.district_id)
    db.commit()
    return row_dict(a, ["id", "project_id", "implementing_agency_id", "assigned_by_user_id", "assigned_at",
                        "effective_from", "effective_to", "assignment_status", "reason"])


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
