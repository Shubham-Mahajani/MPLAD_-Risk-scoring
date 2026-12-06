"""Post-import steps of the synthetic reseed: risk run, demo investigations, reset ledger event.
All functions run in the caller's transaction (the orchestrator wraps the session so service commits do not end it)."""
from sqlalchemy import select

from app.core.errors import ApiError
from app.features.investigation import service as inv_service
from app.features.investigation.schemas import InvestigationCreate
from app.features.ledger import service as ledger
from app.features.risk_analysis import service as risk
from app.features.risk_analysis.models import RiskAssessment

REQUIRED_CONFIG = "demo-v2"
RESET_ACTION = "SYNTHETIC_DATA_RESET"


def run_risk(db, auditor, project_ids: list[str] | None = None) -> dict:
    """risk_analysis.service.run with the auditor pseudo-scope; requires the active config to be demo-v2."""
    cfg = risk.active_config(db)
    if cfg.version != REQUIRED_CONFIG:
        raise RuntimeError(f"active scoring config is {cfg.version!r}, expected {REQUIRED_CONFIG!r}")
    res = risk.run(db, auditor, project_ids)
    return {**res, "assessed_count": res["assessed"]}


def _reason(item: dict) -> str:
    score = item.get("overall_risk_score")
    signals = item.get("triggered_signals") or []
    top = sorted((d for d in item.get("detectors", []) if d.get("available") and d.get("normalised_score") is not None),
                 key=lambda d: -d["normalised_score"])[:3]
    parts = [f"Ranked high in the risk review queue (band {item['risk_band']}, score "
             f"{score if score is not None else 'n/a'}, config {item.get('scoring_config_version')})."]
    if signals:
        parts.append("Triggered signals: " + ", ".join(signals) + ".")
    if top:
        parts.append("Top detectors: " + "; ".join(f"{d['detector_type']} {d['normalised_score']:.0f}" for d in top) + ".")
    parts.append("Synthetic demo case: opened for demonstration; a review priority, not a finding.")
    return " ".join(parts)


def demo_cases(db, auditor, n: int) -> dict:
    """Open `n` investigations on the top of the risk queue. Returns {"cases": [...], "skipped_reason": str|None}."""
    if n <= 0:
        return {"cases": [], "skipped_reason": "n <= 0"}
    try:
        items, _total = risk.queue(db, auditor, {}, 0, n)
        cases = []
        for it in items:
            p = it["project"]
            ra_id = db.scalar(select(RiskAssessment.id).where(RiskAssessment.project_id == p["id"],
                                                              RiskAssessment.is_latest.is_(True)))
            body = InvestigationCreate(project_id=p["id"], risk_assessment_id=ra_id,
                                       title=f"Review: {p['title']}"[:300], reason_for_review=_reason(it))
            out = inv_service.create(db, auditor, body)
            cases.append({"investigation_id": out["id"], "source_project_id": p["source_project_id"],
                          "risk_band": it["risk_band"]})
        return {"cases": cases, "skipped_reason": None}
    except ApiError as e:
        return {"cases": [], "skipped_reason": f"{e.code}: {e.message}" if hasattr(e, "code") else str(e)}


def record_reset_event(db, authority, before: dict, after: dict, extra: dict | None = None):
    return ledger.record(db, authority.id, RESET_ACTION, "synthetic_dataset", None,
                         {"before": before, "after": after, **(extra or {})})
