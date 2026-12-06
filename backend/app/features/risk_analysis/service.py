import hashlib
import json
from collections import defaultdict

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.core.errors import ApiError
from app.features.auth.models import User
from app.features.evidence_management.models import EvidenceDocument
from app.features.ledger import service as ledger
from app.features.project_management.models import Contractor, Payment, ProgressUpdate, Project
from app.features.project_management.service import visibility_clause
from app.features.risk_analysis.detectors import contractor_concentration, cost_outlier, duplicate_scope, payment_progress
from app.features.risk_analysis.models import BenchmarkReference, DetectorResult, RiskAssessment, ScoringConfig
from app.features.risk_analysis.scoring.composite import completeness, composite
from app.shared.base import jsonable, row_dict
from app.shared.enums import Role

P_FIELDS = ["id", "source_project_id", "title", "description", "category", "district_id", "sanctioned_amount",
            "estimated_amount", "quantity", "unit_of_measure", "latitude", "longitude", "start_date", "expected_end_date",
            "project_status", "is_synthetic"]
TRIGGER_MIN = 25


def active_config(db: Session) -> ScoringConfig:
    cfg = db.scalar(select(ScoringConfig).where(ScoringConfig.is_active.is_(True)))
    if cfg is None:
        raise ApiError(409, "ANALYSIS_FAILED", "No active scoring configuration.")
    return cfg


def _load(db: Session, district_ids: set):
    projects = db.scalars(select(Project).where(Project.record_status == "ACTIVE",
                                                Project.district_id.in_(district_ids))).all()
    pdict = {p.id: {f: getattr(p, f) for f in P_FIELDS} for p in projects}
    for p in pdict.values():
        p["project_status"] = p["project_status"].value
    pays, progs, docs = defaultdict(list), defaultdict(list), defaultdict(int)
    csrc = dict(db.execute(select(Contractor.id, Contractor.source_contractor_id)).all())
    for x in db.scalars(select(Payment).where(Payment.project_id.in_(pdict), Payment.record_status == "ACTIVE")).all():
        pays[x.project_id].append({"id": x.id, "project_id": x.project_id, "amount": x.amount, "payment_date": x.payment_date,
                                   "contractor_id": x.contractor_id, "contractor_source_id": csrc.get(x.contractor_id),
                                   "payment_stage": x.payment_stage})
    for x in db.scalars(select(ProgressUpdate).where(ProgressUpdate.project_id.in_(pdict),
                                                     ProgressUpdate.record_status == "ACTIVE")).all():
        progs[x.project_id].append({"id": x.id, "reported_physical_progress": x.reported_physical_progress,
                                    "progress_date": x.progress_date, "verification_status": x.verification_status})
    for pid, n in db.execute(select(EvidenceDocument.project_id, func.count()).where(
            EvidenceDocument.project_id.in_(pdict), EvidenceDocument.record_status == "ACTIVE")
            .group_by(EvidenceDocument.project_id)).all():
        docs[pid] = n
    return pdict, pays, progs, docs


def _peer_key(p):
    return ((p.get("category") or "").lower(), (p.get("unit_of_measure") or "").lower())


def _benchmark(db: Session, p: dict):
    if not p.get("category") or not p.get("unit_of_measure"):
        return None
    b = db.scalar(select(BenchmarkReference).where(func.lower(BenchmarkReference.category) == p["category"].lower(),
                                                   func.lower(BenchmarkReference.unit_of_measure) == p["unit_of_measure"].lower())
                  .order_by(BenchmarkReference.valid_from.desc()).limit(1))
    if b is None or (p.get("start_date") and p["start_date"] < b.valid_from):
        return None
    return {"id": b.id, "unit_rate": b.unit_rate, "source_label": b.source_label, "is_synthetic": b.is_synthetic}


def evaluate(pid: str, pdict, pays, progs, docs, benchmarks: dict, cfg: dict) -> dict:
    """Pure evaluation for one project; same inputs + config give the same outputs and snapshot hash."""
    p, params, bands = pdict[pid], cfg["parameters"], cfg["bands"]
    peers = [x for x in pdict.values() if _peer_key(x) == _peer_key(p) and x["district_id"] == p["district_id"]]
    district = [x for x in pdict.values() if x["district_id"] == p["district_id"]]
    dc = [x for x in district if (x.get("category") or "").lower() == (p.get("category") or "").lower()]
    cohorts = {"district": [y for x in district for y in pays[x["id"]]], "district_category": [y for x in dc for y in pays[x["id"]]]}
    outputs = [
        cost_outlier.detect(p, peers, benchmarks.get(pid), params, bands),
        payment_progress.detect(p, pays[pid], progs[pid], params, bands),
        duplicate_scope.detect(p, district, params, bands),
        contractor_concentration.detect(p, pays[pid], cohorts, {"district": len(district), "district_category": len(dc)},
                                        params, bands),
    ]
    comp = composite(outputs, cfg["weights"], bands, float(cfg["min_coverage"]))
    snapshot = {"config": cfg["version"], "project": p, "payments": pays[pid], "progress": progs[pid],
                "peers": sorted([(x["id"], x["sanctioned_amount"], x["quantity"]) for x in peers]),
                "district": sorted(x["id"] for x in district), "cohort_payments": sorted(
                    (y["id"], y["amount"], y["contractor_id"]) for y in cohorts["district"]), "benchmark": benchmarks.get(pid)}
    digest = hashlib.sha256(json.dumps(snapshot, sort_keys=True, default=jsonable).encode()).hexdigest()
    return {"outputs": outputs, "composite": comp, "snapshot_hash": digest,
            "completeness": completeness(p, pays[pid], progs[pid], docs[pid])}


def _cfg_dict(c: ScoringConfig) -> dict:
    return {"version": c.version, "weights": c.weights, "parameters": c.parameters, "bands": c.bands,
            "min_coverage": c.min_coverage}


def run(db: Session, user: User, project_ids: list[str] | None) -> dict:
    cfg = active_config(db)
    q = select(Project).where(visibility_clause(db, user), Project.record_status == "ACTIVE")
    if project_ids:
        q = q.where(Project.id.in_(project_ids))
    if user.role == Role.PLATFORM_ADMIN:
        q = q.where(Project.is_synthetic.is_(True))
    targets = db.scalars(q).all()
    if not targets:
        raise ApiError(422, "INSUFFICIENT_DATA", "No permitted active projects to assess.")
    pdict, pays, progs, docs = _load(db, {t.district_id for t in targets})
    benchmarks = {t.id: _benchmark(db, pdict[t.id]) for t in targets}
    cd = _cfg_dict(cfg)
    done = []
    for t in targets:
        res = evaluate(t.id, pdict, pays, progs, docs, benchmarks, cd)
        prev = db.scalar(select(func.max(RiskAssessment.assessment_version)).where(RiskAssessment.project_id == t.id)) or 0
        db.execute(update(RiskAssessment).where(RiskAssessment.project_id == t.id, RiskAssessment.is_latest.is_(True))
                   .values(is_latest=False))
        a = RiskAssessment(project_id=t.id, assessment_version=prev + 1, scoring_config_id=cfg.id,
                           scoring_config_version=cfg.version, data_completeness=res["completeness"],
                           input_snapshot_hash=res["snapshot_hash"], assessed_by=user.id, is_latest=True, **res["composite"])
        db.add(a)
        db.flush()
        for o in res["outputs"]:
            d = json.loads(json.dumps(o.as_dict(), default=jsonable))
            db.add(DetectorResult(risk_assessment_id=a.id, **d))
        ledger.record(db, user.id, "RISK_ASSESSMENT_RUN", "risk_assessment", a.id,
                      {"project_id": t.id, "config_version": cfg.version, "overall_risk_score": res["composite"]["overall_risk_score"],
                       "coverage": res["composite"]["coverage_score"], "input_snapshot_hash": res["snapshot_hash"]},
                      t.district_id)
        done.append(a.id)
    db.commit()
    return {"assessed": len(done), "assessment_ids": done, "scoring_config_version": cfg.version}


A_FIELDS = ["id", "project_id", "assessment_version", "scoring_config_version", "overall_risk_score", "risk_band",
            "coverage_score", "data_completeness", "input_snapshot_hash", "status", "is_latest", "assessed_by", "assessed_at"]
D_FIELDS = ["detector_type", "detector_version", "available", "raw_metric", "normalised_score", "severity", "confidence",
            "reason", "evidence_refs", "calculation_metadata"]
PRIORITY = {"CRITICAL": "Review first", "HIGH": "High review priority", "MEDIUM": "Routine review", "LOW": "Low review priority",
            "NOT_ASSESSED": "Insufficient data — complete records before prioritising"}


def assessment_dict(db: Session, a: RiskAssessment) -> dict:
    data = row_dict(a, A_FIELDS)
    data["review_priority"] = PRIORITY[a.risk_band]
    results = db.scalars(select(DetectorResult).where(DetectorResult.risk_assessment_id == a.id)
                         .order_by(DetectorResult.detector_type)).all()
    data["detectors"] = [row_dict(r, D_FIELDS) for r in results]
    data["triggered_signals"] = [r.detector_type for r in results if r.available and r.normalised_score >= TRIGGER_MIN]
    data["limitations"] = ([f"{r.detector_type}: {r.reason}" for r in results if not r.available] +
                           [f"{r.detector_type}: low confidence" for r in results if r.available and r.confidence == "LOW"])
    cfg = db.get(ScoringConfig, a.scoring_config_id)
    data["scoring_config"] = {"version": cfg.version, "weights": cfg.weights, "bands": cfg.bands,
                              "min_coverage": jsonable(cfg.min_coverage), "notes": cfg.notes}
    return data


def get_assessment(db: Session, user: User, assessment_id: str) -> dict:
    a = db.scalar(select(RiskAssessment).join(Project, Project.id == RiskAssessment.project_id)
                  .where(RiskAssessment.id == assessment_id, visibility_clause(db, user)))
    if a is None:
        raise ApiError(404, "NOT_FOUND", "Assessment not found.")
    return assessment_dict(db, a)


def latest_for_project(db: Session, project_id: str) -> dict | None:
    a = db.scalar(select(RiskAssessment).where(RiskAssessment.project_id == project_id, RiskAssessment.is_latest.is_(True)))
    return assessment_dict(db, a) if a else None


def queue(db: Session, user: User, filters: dict, offset: int, limit: int):
    clauses = [visibility_clause(db, user), RiskAssessment.is_latest.is_(True), Project.record_status == "ACTIVE"]
    if filters.get("risk_band"):
        clauses.append(RiskAssessment.risk_band == filters["risk_band"])
    if filters.get("district_id"):
        clauses.append(Project.district_id == filters["district_id"])
    base = select(RiskAssessment, Project).join(Project, Project.id == RiskAssessment.project_id).where(*clauses)
    total = db.scalar(select(func.count()).select_from(base.subquery()))
    rows = db.execute(base.order_by((RiskAssessment.status == "INSUFFICIENT_DATA").asc(),
                                    RiskAssessment.overall_risk_score.desc().nulls_last(), Project.source_project_id)
                      .offset(offset).limit(limit)).all()
    items = []
    for a, p in rows:
        d = assessment_dict(db, a)
        d.pop("scoring_config")
        d["project"] = {"id": p.id, "source_project_id": p.source_project_id, "title": p.title,
                        "district_name": p.district.name, "category": p.category, "is_synthetic": p.is_synthetic}
        items.append(d)
    return items, total
