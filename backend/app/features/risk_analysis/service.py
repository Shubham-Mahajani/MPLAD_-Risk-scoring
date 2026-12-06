import hashlib
import json
from collections import defaultdict

from sqlalchemy import func, select, text, update
from sqlalchemy.orm import Session, defer, joinedload

from app.core.errors import ApiError
from app.features.auth.models import User
from app.features.evidence_management.models import EvidenceDocument
from app.features.ledger import service as ledger
from app.features.project_management.models import Contractor, Jurisdiction, Payment, ProgressUpdate, Project
from app.features.project_management.service import visibility_clause
from app.features.risk_analysis.benchmark_engine import match_benchmark
from app.features.risk_analysis.detectors import contractor_concentration, cost_outlier, duplicate_scope, payment_progress
from app.features.risk_analysis.models import (BenchmarkReference, DetectorResult, PriceIndex, RiskAssessment,
                                               ScoringConfig)
from app.features.risk_analysis.scoring.composite import completeness, composite
from app.features.risk_analysis.scoring.config_validation import validate_config
from app.shared.base import jsonable, new_id, row_dict
from app.shared.enums import JurisdictionType, Role

P_FIELDS = ["id", "source_project_id", "title", "description", "category", "district_id", "sanctioned_amount",
            "estimated_amount", "quantity", "unit_of_measure", "latitude", "longitude", "start_date", "expected_end_date",
            "project_status", "is_synthetic", "specifications"]
TRIGGER_MIN = 25
RUN_LOCK_KEY = 815_2027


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


REF_FIELDS = ["id", "category", "unit_of_measure", "district_id", "specification_key", "reference_code", "unit_rate",
              "valid_from", "valid_to", "source_label", "is_synthetic"]
REGIONAL_FIELDS = ["id", "category", "unit_of_measure", "district_id", "sanctioned_amount", "quantity", "start_date",
                   "specifications"]


def _load_regional(db: Session, district_ids: set, categories: set) -> list[dict]:
    """Active projects in sibling districts under the same parent (state), used only as an aggregate peer pool."""
    parents = {x for x in db.scalars(select(Jurisdiction.parent_jurisdiction_id).where(Jurisdiction.id.in_(district_ids)))
               if x}
    if not parents or not categories:
        return []
    siblings = select(Jurisdiction.id).where(Jurisdiction.parent_jurisdiction_id.in_(parents))
    rows = db.scalars(select(Project).where(Project.record_status == "ACTIVE", Project.district_id.in_(siblings),
                                            func.lower(Project.category).in_(categories))).all()
    return [{f: getattr(p, f) for f in REGIONAL_FIELDS} for p in rows]


def _benchmark(refs: list, p: dict):
    """Most specific applicable reference (pure matching lives in benchmark_engine)."""
    return match_benchmark([{f: getattr(b, f) for f in REF_FIELDS} for b in refs], p)


def _index_rows(db: Session) -> list[dict]:
    return [{"index_name": x.index_name, "category": x.category, "period_year": x.period_year,
             "period_quarter": x.period_quarter, "index_value": x.index_value} for x in db.scalars(select(PriceIndex)).all()]


def evaluate(pid: str, pdict, pays, progs, docs, benchmarks: dict, cfg: dict, regional: list | None = None,
             indices: list | None = None) -> dict:
    """Pure evaluation for one project; same inputs + config give the same outputs and snapshot hash."""
    p, params, bands = pdict[pid], cfg["parameters"], cfg["bands"]
    peers = [x for x in pdict.values() if _peer_key(x) == _peer_key(p) and x["district_id"] == p["district_id"]]
    district = [x for x in pdict.values() if x["district_id"] == p["district_id"]]
    dc = [x for x in district if (x.get("category") or "").lower() == (p.get("category") or "").lower()]
    cohorts = {"district": [y for x in district for y in pays[x["id"]]], "district_category": [y for x in dc for y in pays[x["id"]]]}
    outputs = [
        cost_outlier.detect(p, peers, benchmarks.get(pid), params, bands, regional, indices),
        payment_progress.detect(p, pays[pid], progs[pid], params, bands),
        duplicate_scope.detect(p, district, params, bands),
        contractor_concentration.detect(p, pays[pid], cohorts, {"district": len(district), "district_category": len(dc)},
                                        params, bands),
    ]
    comp = composite(outputs, cfg["weights"], bands, float(cfg["min_coverage"]))
    snapshot = {"config": cfg["version"], "project": p, "payments": pays[pid], "progress": progs[pid],
                "peers": sorted([(x["id"], x["sanctioned_amount"], x["quantity"]) for x in peers]),
                "district": sorted(x["id"] for x in district), "cohort_payments": sorted(
                    (y["id"], y["amount"], y["contractor_id"]) for y in cohorts["district"]), "benchmark": benchmarks.get(pid),
                "regional": sorted((x["id"], x["sanctioned_amount"], x["quantity"]) for x in regional) if regional else None,
                "indices": sorted((x["index_name"], x["category"], x["period_year"], x["period_quarter"], x["index_value"])
                                  for x in indices) if indices else None}
    digest = hashlib.sha256(json.dumps(snapshot, sort_keys=True, default=jsonable).encode()).hexdigest()
    return {"outputs": outputs, "composite": comp, "snapshot_hash": digest,
            "completeness": completeness(p, pays[pid], progs[pid], docs[pid])}


def _cfg_dict(c: ScoringConfig) -> dict:
    return {"version": c.version, "weights": c.weights, "parameters": c.parameters, "bands": c.bands,
            "min_coverage": c.min_coverage}


def run(db: Session, user: User, project_ids: list[str] | None) -> dict:
    db.execute(text("SELECT pg_advisory_xact_lock(:k)"), {"k": RUN_LOCK_KEY})
    cfg = active_config(db)
    q = select(Project).where(visibility_clause(db, user), Project.record_status == "ACTIVE")
    if project_ids:
        q = q.where(Project.id.in_(project_ids))
    if user.role == Role.PLATFORM_ADMIN:
        q = q.where(Project.is_synthetic.is_(True))
    targets = db.scalars(q).all()
    if not targets:
        raise ApiError(422, "INSUFFICIENT_DATA", "No permitted active projects to assess.")
    ids = [t.id for t in targets]
    pdict, pays, progs, docs = _load(db, {t.district_id for t in targets})
    refs = db.scalars(select(BenchmarkReference)).all()
    benchmarks = {t.id: _benchmark(refs, pdict[t.id]) for t in targets}
    regional = _load_regional(db, {t.district_id for t in targets},
                              {(t.category or '').lower() for t in targets if t.category})
    indices = _index_rows(db)
    versions = dict(db.execute(select(RiskAssessment.project_id, func.max(RiskAssessment.assessment_version))
                               .where(RiskAssessment.project_id.in_(ids)).group_by(RiskAssessment.project_id)).all())
    db.execute(update(RiskAssessment).where(RiskAssessment.project_id.in_(ids), RiskAssessment.is_latest.is_(True))
               .values(is_latest=False))
    cd = _cfg_dict(cfg)
    done, by_district, pending = [], defaultdict(list), []
    for t in targets:
        res = evaluate(t.id, pdict, pays, progs, docs, benchmarks, cd, regional, indices)
        a = RiskAssessment(id=new_id("ra"), project_id=t.id, assessment_version=versions.get(t.id, 0) + 1,
                           scoring_config_id=cfg.id, scoring_config_version=cfg.version,
                           data_completeness=res["completeness"], input_snapshot_hash=res["snapshot_hash"],
                           assessed_by=user.id, is_latest=True, **res["composite"])
        db.add(a)
        pending.extend(DetectorResult(risk_assessment_id=a.id, **json.loads(json.dumps(o.as_dict(), default=jsonable)))
                       for o in res["outputs"])
        by_district[t.district_id].append({"assessment_id": a.id, "project_id": t.id,
                                           "overall_risk_score": res["composite"]["overall_risk_score"],
                                           "coverage": res["composite"]["coverage_score"],
                                           "input_snapshot_hash": res["snapshot_hash"]})
        done.append(a.id)
    db.flush()
    db.add_all(pending)
    db.flush()
    for district_id, items in by_district.items():
        ledger.record(db, user.id, "RISK_ASSESSMENT_RUN", "risk_run", None,
                      {"config_version": cfg.version, "assessments": items}, district_id)
    db.commit()
    return {"assessed": len(done), "assessment_ids": done, "scoring_config_version": cfg.version}


A_FIELDS = ["id", "project_id", "assessment_version", "scoring_config_version", "overall_risk_score", "risk_band",
            "coverage_score", "data_completeness", "input_snapshot_hash", "status", "is_latest", "assessed_by", "assessed_at"]
D_FIELDS = ["detector_type", "detector_version", "available", "raw_metric", "normalised_score", "severity", "confidence",
            "reason", "evidence_refs", "calculation_metadata"]
PRIORITY = {"CRITICAL": "Review first", "HIGH": "High review priority", "MEDIUM": "Routine review", "LOW": "Low review priority",
            "NOT_ASSESSED": "Insufficient data — complete records before prioritising"}


def assessment_dicts(db: Session, assessments: list) -> list[dict]:
    if not assessments:
        return []
    results = defaultdict(list)
    for r in db.scalars(select(DetectorResult).where(DetectorResult.risk_assessment_id.in_([a.id for a in assessments]))
                        .order_by(DetectorResult.detector_type)).all():
        results[r.risk_assessment_id].append(r)
    cfgs = {c.id: c for c in db.scalars(select(ScoringConfig).where(
        ScoringConfig.id.in_({a.scoring_config_id for a in assessments}))).all()}
    out = []
    for a in assessments:
        data = row_dict(a, A_FIELDS)
        data["overall_risk_score"] = float(a.overall_risk_score) if a.overall_risk_score is not None else None
        data["coverage_score"] = float(a.coverage_score)
        data["review_priority"] = PRIORITY[a.risk_band]
        rs = results[a.id]
        data["detectors"] = [{**row_dict(r, D_FIELDS), "normalised_score": float(r.normalised_score)
                              if r.normalised_score is not None else None} for r in rs]
        data["triggered_signals"] = [r.detector_type for r in rs if r.available and r.normalised_score >= TRIGGER_MIN]
        data["limitations"] = ([f"{r.detector_type}: {r.reason}" for r in rs if not r.available] +
                               [f"{r.detector_type}: low confidence" for r in rs if r.available and r.confidence == "LOW"])
        cfg = cfgs[a.scoring_config_id]
        data["scoring_config"] = {"version": cfg.version, "weights": cfg.weights, "bands": cfg.bands,
                                  "min_coverage": float(cfg.min_coverage), "notes": cfg.notes}
        out.append(data)
    return out


def assessment_dict(db: Session, a: RiskAssessment) -> dict:
    return assessment_dicts(db, [a])[0]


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
    # Plain COUNT over the same join/filters (no wrapping subquery that carries every column of both tables).
    total = db.scalar(select(func.count()).select_from(RiskAssessment)
                      .join(Project, Project.id == RiskAssessment.project_id).where(*clauses))
    heavy = [defer(Project.description), defer(Project.specifications), defer(Project.original_values),
             defer(Project.feasibility_notes), defer(Project.sanction_notes)]
    rows = db.execute(base.options(joinedload(Project.district), *heavy).order_by((RiskAssessment.status == "INSUFFICIENT_DATA").asc(),
                                    RiskAssessment.overall_risk_score.desc().nulls_last(), Project.source_project_id)
                      .offset(offset).limit(limit)).all()
    items = []
    for (a, p), d in zip(rows, assessment_dicts(db, [a for a, _ in rows])):
        d["weights"] = d.pop("scoring_config")["weights"]
        d["project"] = {"id": p.id, "source_project_id": p.source_project_id, "title": p.title,
                        "district_name": p.district.name, "category": p.category, "is_synthetic": p.is_synthetic}
        items.append(d)
    return items, total


# ---- history, configs, benchmarks, price indices ----------------------------------------------------------------
def project_history(db: Session, user: User, project_id: str, offset: int, limit: int):
    from app.features.project_management.service import get_visible_project
    get_visible_project(db, user, project_id)
    where = RiskAssessment.project_id == project_id
    total = db.scalar(select(func.count()).select_from(RiskAssessment).where(where))
    rows = db.scalars(select(RiskAssessment).where(where).order_by(RiskAssessment.assessment_version.desc())
                      .offset(offset).limit(limit)).all()
    return assessment_dicts(db, rows), total


def _config_out(c: ScoringConfig) -> dict:
    return {"id": c.id, "version": c.version, "weights": c.weights, "parameters": c.parameters, "bands": c.bands,
            "min_coverage": float(c.min_coverage), "is_active": c.is_active, "notes": c.notes, "created_by": c.created_by,
            "created_at": jsonable(c.created_at)}


def list_configs(db: Session, offset: int = 0, limit: int = 100):
    total = db.scalar(select(func.count()).select_from(ScoringConfig))
    rows = db.scalars(select(ScoringConfig).order_by(ScoringConfig.is_active.desc(), ScoringConfig.created_at.desc())
                      .offset(offset).limit(limit)).all()
    return [_config_out(c) for c in rows], total


def create_config(db: Session, user: User, body: dict) -> dict:
    from sqlalchemy.exc import IntegrityError
    from app.features.risk_analysis.seed import DEMO_CONFIG
    problems = validate_config(body["weights"], body["min_coverage"], body["bands"], body["parameters"])
    if problems:
        raise ApiError(422, "VALIDATION_ERROR", "Invalid scoring configuration.", problems)
    db.execute(text("SELECT pg_advisory_xact_lock(:k)"), {"k": RUN_LOCK_KEY})
    if db.scalar(select(ScoringConfig.id).where(ScoringConfig.version == body["version"])):
        raise ApiError(409, "INVALID_STATE_TRANSITION", f"Scoring config version '{body['version']}' already exists.")
    activate = bool(body.get("activate"))
    if activate:
        db.execute(update(ScoringConfig).values(is_active=False))
    c = ScoringConfig(version=body["version"], weights=body["weights"],
                      parameters={**DEMO_CONFIG["parameters"], **body["parameters"]}, bands=body["bands"],
                      min_coverage=body["min_coverage"], is_active=activate, notes=body.get("notes"), created_by=user.id)
    db.add(c)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise ApiError(409, "INVALID_STATE_TRANSITION", f"Scoring config version '{body['version']}' already exists.")
    ledger.record(db, user.id, "SCORING_CONFIG_CREATED", "scoring_config", c.id,
                  {"version": c.version, "activated": activate, "weights": c.weights, "min_coverage": float(c.min_coverage)})
    db.commit()
    db.refresh(c)
    return _config_out(c)


def _benchmark_out(b: BenchmarkReference) -> dict:
    return row_dict(b, ["id", "category", "unit_of_measure", "district_id", "specification_key", "reference_code",
                        "unit_rate", "valid_from", "valid_to", "source_label", "is_synthetic", "created_at"])


def list_benchmarks(db: Session, filters: dict, offset: int, limit: int):
    clauses = []
    if filters.get("category"):
        clauses.append(func.lower(BenchmarkReference.category) == filters["category"].lower())
    if filters.get("district_id"):
        clauses.append(BenchmarkReference.district_id == filters["district_id"])
    total = db.scalar(select(func.count()).select_from(BenchmarkReference).where(*clauses))
    rows = db.scalars(select(BenchmarkReference).where(*clauses).order_by(
        BenchmarkReference.category, BenchmarkReference.unit_of_measure, BenchmarkReference.valid_from.desc(),
        BenchmarkReference.id).offset(offset).limit(limit)).all()
    return [_benchmark_out(b) for b in rows], total


def create_benchmark(db: Session, user: User, body: dict) -> dict:
    from sqlalchemy.exc import IntegrityError
    if body.get("valid_to") and body["valid_to"] < body["valid_from"]:
        raise ApiError(422, "VALIDATION_ERROR", "valid_to must not be before valid_from.",
                       [{"field": "valid_to", "message": "valid_to must not be before valid_from."}])
    if body.get("district_id") and not db.scalar(select(Jurisdiction.id).where(
            Jurisdiction.id == body["district_id"], Jurisdiction.jurisdiction_type == JurisdictionType.DISTRICT)):
        raise ApiError(422, "VALIDATION_ERROR", "district_id must be an existing district.",
                       [{"field": "district_id", "message": "district_id must be an existing district."}])
    fields = ["category", "unit_of_measure", "unit_rate", "district_id", "specification_key", "reference_code",
              "valid_from", "valid_to", "source_label"]
    b = BenchmarkReference(**{k: body.get(k) for k in fields}, is_synthetic=body.get("is_synthetic", True))
    db.add(b)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise ApiError(409, "INVALID_STATE_TRANSITION", "A benchmark with this scope and valid_from already exists.")
    ledger.record(db, user.id, "BENCHMARK_CREATED", "benchmark_reference", b.id,
                  {"category": b.category, "unit_of_measure": b.unit_of_measure, "unit_rate": str(b.unit_rate),
                   "district_id": b.district_id, "specification_key": b.specification_key,
                   "is_synthetic": b.is_synthetic}, b.district_id)
    db.commit()
    db.refresh(b)
    return _benchmark_out(b)


def _index_out(x: PriceIndex) -> dict:
    return row_dict(x, ["id", "index_name", "category", "period_year", "period_quarter", "index_value", "source_label",
                        "is_synthetic", "created_at"])


def list_price_indices(db: Session, filters: dict, offset: int, limit: int):
    clauses = []
    if filters.get("index_name"):
        clauses.append(PriceIndex.index_name == filters["index_name"])
    if filters.get("category") is not None:
        clauses.append(func.lower(PriceIndex.category) == filters["category"].lower())
    total = db.scalar(select(func.count()).select_from(PriceIndex).where(*clauses))
    rows = db.scalars(select(PriceIndex).where(*clauses).order_by(
        PriceIndex.index_name, PriceIndex.category, PriceIndex.period_year.desc(), PriceIndex.period_quarter.desc())
        .offset(offset).limit(limit)).all()
    return [_index_out(x) for x in rows], total


def create_price_index(db: Session, user: User, body: dict) -> dict:
    from sqlalchemy.exc import IntegrityError
    if body["index_value"] <= 0:
        raise ApiError(422, "VALIDATION_ERROR", "index_value must be greater than 0.",
                       [{"field": "index_value", "message": "index_value must be greater than 0."}])
    x = PriceIndex(index_name=body["index_name"], category=body.get("category") or "", period_year=body["period_year"],
                   period_quarter=body.get("period_quarter", 0), index_value=body["index_value"],
                   source_label=body["source_label"], is_synthetic=body.get("is_synthetic", True))
    db.add(x)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise ApiError(409, "INVALID_STATE_TRANSITION", "A price index value for this period already exists.")
    ledger.record(db, user.id, "PRICE_INDEX_CREATED", "price_index", x.id,
                  {"index_name": x.index_name, "category": x.category, "period_year": x.period_year,
                   "period_quarter": x.period_quarter, "index_value": str(x.index_value), "is_synthetic": x.is_synthetic})
    db.commit()
    db.refresh(x)
    return _index_out(x)
