"""Progress verification by a District Authority: decide (VERIFY/REJECT) reported progress, list, and the queue.

Implementing agencies report (status UNVERIFIED). Only a District Authority inside the project's district scope
decides. A decision is final for that update; a new report supersedes it. This is a human review of reported
progress, not a finding about people.
"""
from datetime import timedelta
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session, aliased, defer

from app.core.errors import ApiError
from app.features.auth.models import User
from app.features.ledger import service as ledger
from app.features.project_management.models import ImplementingAgency, Jurisdiction, ProgressUpdate, Project
from app.features.project_management.service import (TERMINAL_STATUSES, _active_project_for_update,
                                                     get_visible_project, visibility_clause)
from app.shared.base import utcnow
from app.shared.enums import ProgressVerificationStatus as PVS

QUEUE_STATUSES = {s.value for s in PVS}


def verifiable_project_clauses() -> list:
    """One predicate for "a project whose progress can still be decided": ACTIVE and not COMPLETED/CANCELLED/REJECTED.
    Used by verify (via _active_project_for_update + status check), the queue and the dashboard pending count."""
    return [Project.record_status == "ACTIVE", Project.project_status.notin_(list(TERMINAL_STATUSES))]


def _f(v) -> float | None:
    return float(v) if v is not None else None


def user_ref(u: User | None) -> dict | None:
    """Name only (never an email): enough to show who reported / decided."""
    return {"id": u.id, "display_name": u.display_name} if u is not None else None


def progress_dict(x: ProgressUpdate, users: dict | None = None) -> dict:
    users = users or {}
    return {
        "id": x.id, "source_progress_id": x.source_progress_id, "project_id": x.project_id,
        "reported_physical_progress": _f(x.reported_physical_progress),
        "progress_date": x.progress_date.isoformat() if x.progress_date else None,
        "milestone": x.milestone, "evidence_id": x.evidence_id,
        "verification_status": x.verification_status or PVS.UNVERIFIED.value,
        "verified_physical_progress": _f(x.verified_physical_progress),
        "verified_at": x.verified_at.isoformat() if x.verified_at else None,
        "verification_note": x.verification_note,
        "reported_by_user_id": x.reported_by_user_id, "verified_by_user_id": x.verified_by_user_id,
        "reported_by": users.get(x.reported_by_user_id), "verified_by": users.get(x.verified_by_user_id),
        "record_status": x.record_status, "is_synthetic": x.is_synthetic,
        "created_at": x.created_at.isoformat() if x.created_at else None,
    }


def _users(db: Session, rows: list[ProgressUpdate]) -> dict:
    ids = {i for x in rows for i in (x.reported_by_user_id, x.verified_by_user_id) if i}
    if not ids:
        return {}
    return {u.id: user_ref(u) for u in db.scalars(select(User).where(User.id.in_(ids))).unique().all()}


def verify_progress(db: Session, user: User, project_id: str, progress_id: str, body) -> dict:
    # 404 when the project is outside the caller's district scope; project row is locked first, then the update row.
    project = _active_project_for_update(db, user, project_id)
    upd = db.scalar(select(ProgressUpdate).where(ProgressUpdate.id == progress_id,
                                                 ProgressUpdate.project_id == project.id)
                    .with_for_update().execution_options(populate_existing=True))
    if upd is None or upd.record_status != "ACTIVE":
        raise ApiError(404, "NOT_FOUND", "Progress update not found.")
    if upd.reported_by_user_id and upd.reported_by_user_id == user.id:
        raise ApiError(403, "FORBIDDEN", "You cannot verify a progress update that you submitted yourself.")
    if project.project_status in TERMINAL_STATUSES:
        raise ApiError(409, "INVALID_STATE_TRANSITION",
                       f"Progress cannot be verified for a project in status {project.project_status.value}.")
    if (upd.verification_status or PVS.UNVERIFIED.value) != PVS.UNVERIFIED.value:
        raise ApiError(409, "INVALID_STATE_TRANSITION",
                       f"This progress update is already {upd.verification_status}; a decision is final.")
    note = (body.note or "").strip() or None
    reported = Decimal(upd.reported_physical_progress)
    if body.decision == "REJECT":
        if not note:
            raise ApiError(422, "VALIDATION_ERROR", "A reason is required to reject a progress update.",
                           [{"field": "note"}])
        if body.verified_physical_progress is not None:
            raise ApiError(422, "VALIDATION_ERROR", "A rejected update cannot carry a verified value.",
                           [{"field": "verified_physical_progress"}])
        status, verified = PVS.REJECTED, None
    else:
        verified = (Decimal(body.verified_physical_progress) if body.verified_physical_progress is not None
                    else reported)
        if verified.quantize(Decimal("0.01")) != reported.quantize(Decimal("0.01")) and not note:
            raise ApiError(422, "VALIDATION_ERROR",
                           "A note is required when the verified value differs from the reported value.",
                           [{"field": "note"}])
        status = PVS.VERIFIED
    upd.verification_status = status.value
    upd.verified_physical_progress = verified
    upd.verified_by_user_id = user.id
    upd.verified_at = utcnow()
    upd.verification_note = note
    project.updated_at = utcnow()  # stale-assessment notice fires (same as payment/progress paths; no version bump)
    db.flush()
    ledger.record(db, user.id,
                  "PROJECT_PROGRESS_VERIFIED" if status == PVS.VERIFIED else "PROJECT_PROGRESS_REJECTED",
                  "project", project.id,
                  {"project_id": project.id, "progress_id": upd.id, "reported": _f(reported), "verified": _f(verified),
                   "note_present": note is not None}, project.district_id)
    db.commit()
    db.refresh(upd)
    return progress_dict(upd, _users(db, [upd]))


def list_project_progress(db: Session, user: User, project_id: str) -> list[dict]:
    project = get_visible_project(db, user, project_id)
    rows = db.scalars(select(ProgressUpdate).options(defer(ProgressUpdate.original_values))
                      .where(ProgressUpdate.project_id == project.id, ProgressUpdate.record_status == "ACTIVE")
                      .order_by(ProgressUpdate.progress_date.desc(), ProgressUpdate.created_at.desc(),
                                ProgressUpdate.id.desc())).all()
    users = _users(db, rows)
    return [progress_dict(x, users) for x in rows]


def _queue_clauses(db: Session, user: User, status: str, district_id: str | None) -> list:
    clauses = [visibility_clause(db, user), Project.record_status == "ACTIVE",
               ProgressUpdate.record_status == "ACTIVE", ProgressUpdate.verification_status == status]
    if status == PVS.UNVERIFIED.value:  # only actionable items: terminal projects cannot be decided any more
        clauses.extend(verifiable_project_clauses())
    if district_id:
        clauses.append(Project.district_id == district_id)
    return clauses


def verification_queue(db: Session, user: User, status: str, district_id: str | None, offset: int,
                       limit: int) -> tuple[list[dict], int]:
    if status not in QUEUE_STATUSES:
        raise ApiError(422, "VALIDATION_ERROR", "Unknown verification status.", [{"field": "status"}])
    clauses = _queue_clauses(db, user, status, district_id)
    base = select(ProgressUpdate).join(Project, Project.id == ProgressUpdate.project_id).where(*clauses)
    total = db.scalar(select(func.count()).select_from(base.subquery()))
    prev = aliased(ProgressUpdate)
    last_verified = (select(func.coalesce(prev.verified_physical_progress, prev.reported_physical_progress))
                     .where(prev.project_id == ProgressUpdate.project_id, prev.record_status == "ACTIVE",
                            prev.verification_status == PVS.VERIFIED.value)
                     .order_by(prev.progress_date.desc(), prev.created_at.desc(), prev.id.desc())
                     .limit(1).correlate(ProgressUpdate).scalar_subquery())
    rep_user, rep_agency, proj_agency = aliased(User), aliased(ImplementingAgency), aliased(ImplementingAgency)
    rows = db.execute(
        select(ProgressUpdate, Project, Jurisdiction.name, rep_user, rep_agency.name, proj_agency.name, last_verified)
        .join(Project, Project.id == ProgressUpdate.project_id)
        .join(Jurisdiction, Jurisdiction.id == Project.district_id)
        .outerjoin(rep_user, rep_user.id == ProgressUpdate.reported_by_user_id)
        .outerjoin(rep_agency, rep_agency.id == rep_user.agency_id)
        .outerjoin(proj_agency, proj_agency.id == Project.implementing_agency_id)
        .where(*clauses).order_by(ProgressUpdate.created_at.asc(), ProgressUpdate.id.asc())
        .offset(offset).limit(limit)).unique().all()
    now = utcnow()
    out = []
    for upd, proj, dname, reporter, ragency, pagency, lv in rows:
        created = upd.created_at
        if created is not None and created.tzinfo is None:
            created = created.replace(tzinfo=now.tzinfo)
        out.append({
            "id": upd.id, "project_id": proj.id,
            "project": {"id": proj.id, "source_project_id": proj.source_project_id, "title": proj.title,
                        "district_id": proj.district_id, "district_name": dname},
            "reported_physical_progress": _f(upd.reported_physical_progress),
            "last_verified_physical_progress": _f(lv),
            "progress_date": upd.progress_date.isoformat() if upd.progress_date else None,
            "milestone": upd.milestone, "evidence_id": upd.evidence_id,
            "verification_status": upd.verification_status,
            "reported_at": created.isoformat() if created else None,
            "age_days": max(0, (now - created).days) if created else None,
            "reported_by": user_ref(reporter), "reporter_agency": ragency or pagency,
            "is_synthetic": upd.is_synthetic,
        })
    return out, total


def verification_counts(db: Session, clauses: list) -> dict:
    """Dashboard block: pending now, verified/rejected in the last 30 days, within the caller's scope."""
    since = utcnow() - timedelta(days=30)
    base = list(clauses)  # project-level clauses (scope, ACTIVE, optional district)

    def n(*extra):
        return db.scalar(select(func.count()).select_from(ProgressUpdate)
                         .join(Project, Project.id == ProgressUpdate.project_id)
                         .where(*base, ProgressUpdate.record_status == "ACTIVE", *extra)) or 0
    return {
        "pending": n(ProgressUpdate.verification_status == PVS.UNVERIFIED.value,
                     *verifiable_project_clauses()),
        "verified_30d": n(ProgressUpdate.verification_status == PVS.VERIFIED.value, ProgressUpdate.verified_at >= since),
        "rejected_30d": n(ProgressUpdate.verification_status == PVS.REJECTED.value, ProgressUpdate.verified_at >= since),
    }
