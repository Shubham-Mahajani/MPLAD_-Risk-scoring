"""Dashboard summary: role-scoped aggregates. Scores are review-priority signals, never fraud probabilities."""
from collections import defaultdict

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

    can_risk = can(user.role, "risk.view")
    by_status = {s.value: 0 for s in ProjectStatus}
    district_meta: dict[str, dict] = {}
    band_by_district: dict[str, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    cov_sum, cov_cnt, comp_sum, comp_cnt = 0, 0, 0, 0

    if can_risk:
        rows = db.execute(
            select(
                Project.district_id,
                Jurisdiction.name,
                Project.project_status,
                RiskAssessment.risk_band,
                func.count(),
                func.sum(Project.sanctioned_amount),
                func.sum(RiskAssessment.coverage_score),
                func.count(RiskAssessment.coverage_score),
                func.sum(cast(RiskAssessment.data_completeness["score"].astext, Numeric)),
                func.count(RiskAssessment.id),
            )
            .join(Jurisdiction, Jurisdiction.id == Project.district_id)
            .outerjoin(RiskAssessment, and_(RiskAssessment.project_id == Project.id, RiskAssessment.is_latest.is_(True)))
            .where(*clauses)
            .group_by(Project.district_id, Jurisdiction.name, Project.project_status, RiskAssessment.risk_band)
            .order_by(Jurisdiction.name)
        ).all()
        for did, dname, status, band, n, sanctioned, c_sum, c_cnt, dp_sum, dp_cnt in rows:
            by_status[status.value] += n
            d_entry = district_meta.setdefault(did, {"name": dname, "total": 0, "sanctioned": 0})
            d_entry["total"] += n
            d_entry["sanctioned"] += sanctioned or 0
            if band is not None:
                band_by_district[did][band] += n
            if c_sum is not None:
                cov_sum += c_sum
                cov_cnt += c_cnt
            if dp_sum is not None:
                comp_sum += dp_sum
                comp_cnt += dp_cnt
    else:
        rows = db.execute(
            select(Project.district_id, Jurisdiction.name, Project.project_status, func.count(),
                   func.sum(Project.sanctioned_amount))
            .join(Jurisdiction, Jurisdiction.id == Project.district_id)
            .where(*clauses)
            .group_by(Project.district_id, Jurisdiction.name, Project.project_status)
            .order_by(Jurisdiction.name)
        ).all()
        for did, dname, status, n, sanctioned in rows:
            by_status[status.value] += n
            d_entry = district_meta.setdefault(did, {"name": dname, "total": 0, "sanctioned": 0})
            d_entry["total"] += n
            d_entry["sanctioned"] += sanctioned or 0

    total = sum(by_status.values())
    risk_bands, detector_triggers, avg_cov, avg_comp = {}, {}, None, None
    if can_risk:
        detector_triggers = {d.value: 0 for d in DetectorType}
        if total > 0:
            for dtype, n in db.execute(
                select(DetectorResult.detector_type, func.count())
                .join(RiskAssessment, RiskAssessment.id == DetectorResult.risk_assessment_id)
                .join(Project, Project.id == RiskAssessment.project_id)
                .where(*clauses, RiskAssessment.is_latest.is_(True), DetectorResult.available.is_(True),
                       DetectorResult.normalised_score >= TRIGGER_MIN)
                .group_by(DetectorResult.detector_type)
            ).all():
                detector_triggers[dtype] = n
        avg_cov = float(cov_sum / cov_cnt) if cov_cnt else None
        avg_comp = float(comp_sum / comp_cnt) if comp_cnt else None
        overall: dict[str, int] = defaultdict(int)
        for pairs in band_by_district.values():
            for band, n in pairs.items():
                overall[band] += n
        risk_bands = _band_counts(overall.items(), total)

    investigations = {}
    if can(user.role, "investigation.view"):
        investigations = {s.value: 0 for s in InvestigationStatus}
        if total > 0:
            for status, n in db.execute(
                select(Investigation.investigation_status, func.count())
                .join(Project, Project.id == Investigation.project_id)
                .where(*clauses)
                .group_by(Investigation.investigation_status)
            ).all():
                investigations[status.value] = n

    financials = {"total_sanctioned": None, "total_paid": None}
    if can(user.role, "project.view_payments"):
        paid = (db.scalar(
            select(func.sum(Payment.amount))
            .join(Project, Project.id == Payment.project_id)
            .where(*clauses, Payment.record_status == "ACTIVE")
        ) if total > 0 else 0)
        financials["total_paid"] = jsonable(paid or 0)

    avg_progress = None
    if can(user.role, "project.view_progress") and total > 0:
        ranked = (
            select(
                ProgressUpdate.reported_physical_progress.label("pct"),
                func.row_number().over(
                    partition_by=ProgressUpdate.project_id,
                    order_by=(ProgressUpdate.progress_date.desc(), ProgressUpdate.created_at.desc()),
                ).label("rn"),
            )
            .join(Project, Project.id == ProgressUpdate.project_id)
            .where(*clauses, ProgressUpdate.record_status == "ACTIVE", ProgressUpdate.verification_status != "REJECTED")
            .subquery()
        )
        avg_progress = _num(db.scalar(select(func.avg(ranked.c.pct)).where(ranked.c.rn == 1)))

    districts, total_sanctioned = [], 0
    for did, meta in district_meta.items():
        total_sanctioned += meta["sanctioned"]
        districts.append({
            "district_id": did,
            "district_name": meta["name"],
            "projects_total": meta["total"],
            "total_sanctioned": jsonable(meta["sanctioned"]),
            "risk_bands": _band_counts(band_by_district[did].items(), meta["total"]) if risk_bands else {},
        })

    financials["total_sanctioned"] = jsonable(total_sanctioned or 0)
    scope = []
    activity_q = select(AuditEvent.action, AuditEvent.entity_type, AuditEvent.entity_id, AuditEvent.occurred_at).order_by(
        AuditEvent.sequence.desc()).limit(10)
    if user.role in DISTRICT_ROLES:
        scope = sorted(user_districts(db, user))  # memoised: already computed for visibility_clause
        activity_q = activity_q.where(AuditEvent.jurisdiction_id.in_(scope)) if scope else None
    else:
        activity_q = activity_q.where(AuditEvent.actor_user_id == user.id)
    activity = [] if activity_q is None else [
        {"action": action, "entity_type": etype, "entity_id": eid or "", "occurred_at": occurred_at.isoformat()}
        for action, etype, eid, occurred_at in db.execute(activity_q).all()
    ]

    progress_verification = {}
    if can(user.role, "project.verify_progress"):
        from app.features.project_management.verification import verification_counts
        progress_verification = verification_counts(db, clauses)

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
        "progress_verification": progress_verification,
        "disclaimer": "Risk bands are review-priority signals requiring verification; they are not fraud probabilities.",
    }
