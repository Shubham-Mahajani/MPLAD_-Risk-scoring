"""Reseed post-steps with the service layer mocked (no DB)."""
from types import SimpleNamespace

import pytest

from app.core.errors import ApiError
from app.seed import reseed_post as rp
from app.seed.reseed_common import PseudoUser
from app.shared.enums import Role

AUD = PseudoUser(id="usr_a", role=Role.DISTRICT_AUDITOR, jurisdictions=[])


class FakeDb:
    def __init__(self, ra="ra_1"):
        self.ra = ra

    def scalar(self, _q):
        return self.ra


def _item(i):
    return {"project": {"id": f"p{i}", "source_project_id": f"SYN-P-{i:04d}", "title": "T" * 400},
            "risk_band": "HIGH", "overall_risk_score": 71.5, "scoring_config_version": "demo-v2",
            "triggered_signals": ["COST_OUTLIER"],
            "detectors": [{"detector_type": "COST_OUTLIER", "available": True, "normalised_score": 80.0}]}


def test_run_risk_requires_demo_v2(monkeypatch):
    monkeypatch.setattr(rp.risk, "active_config", lambda db: SimpleNamespace(version="other"))
    with pytest.raises(RuntimeError):
        rp.run_risk(None, AUD)
    monkeypatch.setattr(rp.risk, "active_config", lambda db: SimpleNamespace(version="demo-v2"))
    monkeypatch.setattr(rp.risk, "run", lambda db, u, ids: {"assessed": 57, "scoring_config_version": "demo-v2"})
    assert rp.run_risk(None, AUD)["assessed_count"] == 57


def test_demo_cases_creates_and_skips(monkeypatch):
    monkeypatch.setattr(rp.risk, "queue", lambda db, u, f, o, l: ([_item(1), _item(2)], 2))
    seen = []
    monkeypatch.setattr(rp.inv_service, "create", lambda db, u, body: seen.append(body) or {"id": f"inv{len(seen)}"})
    out = rp.demo_cases(FakeDb(), AUD, 2)
    assert [c["investigation_id"] for c in out["cases"]] == ["inv1", "inv2"]
    assert len(seen[0].title) <= 300 and seen[0].risk_assessment_id == "ra_1" and "Synthetic demo case" in seen[0].reason_for_review
    assert rp.demo_cases(FakeDb(), AUD, 0) == {"cases": [], "skipped_reason": "n <= 0"}

    def boom(*a, **k):
        raise ApiError(404, "NOT_FOUND", "x")
    monkeypatch.setattr(rp.inv_service, "create", boom)
    r = rp.demo_cases(FakeDb(), AUD, 1)
    assert r["cases"] == [] and "NOT_FOUND" in r["skipped_reason"]


def test_reset_event(monkeypatch):
    calls = []
    monkeypatch.setattr(rp.ledger, "record", lambda *a, **k: calls.append(a) or "ev")
    assert rp.record_reset_event("db", AUD, {"projects": 53}, {"projects": 57}, {"batch_id": "b"}) == "ev"
    db, actor, action, et, eid, meta = calls[0]
    assert (actor, action, et, eid) == ("usr_a", "SYNTHETIC_DATA_RESET", "synthetic_dataset", None)
    assert meta == {"before": {"projects": 53}, "after": {"projects": 57}, "batch_id": "b"}
