"""Dashboard summary: role-scoped aggregates. Scores are review-priority signals, never fraud probabilities."""
from sqlalchemy import Numeric, and_, cast, func, select
from sqlalchemy.orm import Session

from app.core.rbac import can
from app.features.auth.models import User
from app.features.investigation.models import Investigation
from app.features.ledger.models import AuditEvent
from app.features.project_management.models import Jurisdiction, Payment, ProgressUpdate, Project
from app.features.project_management.service import user_districts, visibility_clause
from app.features.risk_analysis.models import DetectorResult, RiskAssessment
from app.shared.base import jsonable
from app.shared.enums import DetectorType, InvestigationStatus, ProjectStatus, RiskBand, Role

TRIGGER_MIN = 25  # same trigger threshold as the risk queue's triggered_signals
DISTRICT_ROLES = (Role.MP_OFFICE, Role.DISTRICT_AUTHORITY, Role.DISTRICT_AUDITOR)


def _num(v):
    return float(v) if v is not None else None


def _band_counts(rows, total: int) -> dict:
    bands = {b.value: 0 for b in RiskBand}
    for band, n in rows:
        bands[band] = n
    bands["NOT_ASSESSED"] += max(0, total - sum(bands.values()))  # never assessed = not assessed, not low risk
    return bands


def summary(db: Session, user: User, district_id: str | None = None) -> dict:
    clauses = [visibility_clause(db, user), Project.record_status == "ACTIVE"]
    if district_id:
        clauses.append(Project.district_id == district_id)
    scoped_ids = select(Project.id).where(*clauses)

    by_status = {s.value: 0 for s in ProjectStatus}
    for status, n in db.execute(select(Project.project_status, func.count()).where(*clauses)
                                .group_by(Project.project_status)).all():
        by_status[status.value] = n
    total = sum(by_status.values())

    risk_bands, detector_triggers, avg_cov, avg_comp, band_by_district = {}, {}, None, None, {}
    if can(user.role, "risk.view"):
        latest = and_(RiskAssessment.is_latest.is_(True), RiskAssessment.project_id.in_(scoped_ids))
        detector_triggers = {d.value: 0 for d in DetectorType}
        for dtype, n in db.execute(
                select(DetectorResult.detector_type, func.count())
                .join(RiskAssessment, RiskAssessment.id == DetectorResult.risk_assessment_id)
                .where(latest, DetectorResult.available.is_(True), DetectorResult.normalised_score >= TRIGGER_MIN)
                .group_by(DetectorResult.detector_type)).all():
            detector_triggers[dtype] = n
        cov, comp = db.execute(select(
            func.avg(RiskAssessment.coverage_score),
            func.avg(cast(RiskAssessment.data_completeness["score"].astext, Numeric))).where(latest)).one()
        avg_cov, avg_comp = _num(cov), _num(comp)
        for did, band, n in db.execute(
                select(Project.district_id, RiskAssessment.risk_band, func.count())
                .join(RiskAssessment, RiskAssessment.project_id == Project.id)
                .where(*clauses, RiskAssessment.is_latest.is_(True))
                .group_by(Project.district_id, RiskAssessment.risk_band)).all():
            band_by_district.setdefault(did, []).append((band, n))
        # Overall bands = sum of the per-district bands (same latest-assessment/scope filters): one query, not two.
        overall = {}
        for pairs in band_by_district.values():
            for band, n in pairs:
                overall[band] = overall.get(band, 0) + n
        risk_bands = _band_counts(overall.items(), total)

    investigations = {}
    if can(user.role, "investigation.view"):
        investigations = {s.value: 0 for s in InvestigationStatus}
        for status, n in db.execute(select(Investigation.investigation_status, func.count())
                                    .where(Investigation.project_id.in_(scoped_ids))
                                    .group_by(Investigation.investigation_status)).all():
            investigations[status.value] = n

    financials = {"total_sanctioned": None, "total_paid": None}  # total_sanctioned filled from the district rows
    if can(user.role, "project.view_payments"):
        paid = db.scalar(select(func.sum(Payment.amount)).where(Payment.project_id.in_(scoped_ids),
                                                                Payment.record_status == "ACTIVE"))
        financials["total_paid"] = jsonable(paid or 0)

    avg_progress = None
    if can(user.role, "project.view_progress"):
        ranked = select(ProgressUpdate.reported_physical_progress.label("pct"), func.row_number().over(
            partition_by=ProgressUpdate.project_id,
            order_by=(ProgressUpdate.progress_date.desc(), ProgressUpdate.created_at.desc())).label("rn")
        ).where(ProgressUpdate.project_id.in_(scoped_ids), ProgressUpdate.record_status == "ACTIVE").subquery()
        avg_progress = _num(db.scalar(select(func.avg(ranked.c.pct)).where(ranked.c.rn == 1)))

    districts, total_sanctioned = [], 0
    for did, name, n, sanctioned in db.execute(
            select(Project.district_id, Jurisdiction.name, func.count(), func.sum(Project.sanctioned_amount))
            .join(Jurisdiction, Jurisdiction.id == Project.district_id).where(*clauses)
            .group_by(Project.district_id, Jurisdiction.name).order_by(Jurisdiction.name)).all():
        total_sanctioned += sanctioned or 0
        districts.append({"district_id": did, "district_name": name, "projects_total": n,
                          "total_sanctioned": jsonable(sanctioned or 0),
                          "risk_bands": _band_counts(band_by_district.get(did, []), n) if risk_bands else {}})

    financials["total_sanctioned"] = jsonable(total_sanctioned or 0)
    scope = []
    activity_q = select(AuditEvent).order_by(AuditEvent.sequence.desc()).limit(10)
    if user.role in DISTRICT_ROLES:
        scope = sorted(user_districts(db, user))  # memoised: already computed for visibility_clause
        activity_q = activity_q.where(AuditEvent.jurisdiction_id.in_(scope)) if scope else None
    else:
        activity_q = activity_q.where(AuditEvent.actor_user_id == user.id)
    activity = [] if activity_q is None else [
        {"action": e.action, "entity_type": e.entity_type, "entity_id": e.entity_id or "",
         "occurred_at": e.occurred_at.isoformat()} for e in db.scalars(activity_q).all()]

    return {
        "scope": {"role": user.role.value, "district_ids": scope},
        "projects_total": total,
        "projects_by_status": by_status,
        "risk_bands": risk_bands,
        "investigations_by_status": investigations,
        "financials": financials,
        "average_reported_progress": avg_progress,
        "recent_activity": activity,
        "is_synthetic_data": True,
        # Additive fields beyond the frozen contract (risk.view roles only; empty/null otherwise)
        "detector_triggers": detector_triggers,
        "average_coverage": avg_cov,
        "average_data_completeness": avg_comp,
        "districts": districts,
        "disclaimer": "Risk bands are review-priority signals requiring verification; they are not fraud probabilities.",
    }
