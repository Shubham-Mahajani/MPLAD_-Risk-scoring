from datetime import date
from decimal import Decimal
from types import SimpleNamespace

import pytest

from app.features.ingestion import differ
from app.features.ingestion.validator import validate
from tests.unit.test_ingestion_validator import ctx, project, sheet
from app.features.ingestion.reader import Row


def _run(status_value, with_col=True):
    vals = {"progress_id": "PG-1", "project_id": "P-1", "progress_date": "2025-03-01", "physical_progress_percent": 40}
    if with_col:
        vals["verification_status"] = status_value
    r = validate({"projects": sheet("projects", [project(1)]), "progress": sheet("progress", [Row(2, vals)])}, ctx(), [])
    return r, {i["code"] for i in r.issues if i["sheet"] == "progress"} if r.issues and "sheet" in r.issues[0] else {i["code"] for i in r.issues}


@pytest.mark.parametrize("raw", [None, "", "  ", "pending", "Approved"])
def test_missing_blank_or_unknown_is_unverified(raw):
    r, codes = _run(raw)
    rec = r.accepted["progress"][0]
    assert rec["verification_status"] == "UNVERIFIED" and rec["verified_physical_progress"] is None
    if raw in ("pending", "Approved"):
        assert "UNKNOWN_VERIFICATION_STATUS" in codes


def test_verified_by_import_has_reported_value_and_info_issue():
    r, codes = _run("verified")
    rec = r.accepted["progress"][0]
    assert rec["verification_status"] == "VERIFIED" and rec["verified_physical_progress"] == rec["reported_physical_progress"]
    assert "VERIFIED_BY_IMPORT" in codes


def test_rejected_is_kept_and_column_absent_is_unverified():
    assert _run("REJECTED")[0].accepted["progress"][0]["verification_status"] == "REJECTED"
    assert _run(None, with_col=False)[0].accepted["progress"][0]["verification_status"] == "UNVERIFIED"


def _obj(**over):
    base = dict(reported_physical_progress=Decimal("40"), progress_date=date(2025, 3, 1), milestone=None,
                verification_status="VERIFIED", verified_by_user_id="usr_da")
    base.update(over)
    return SimpleNamespace(**base)


INCOMING = {"reported_physical_progress": Decimal("40"), "progress_date": date(2025, 3, 1), "milestone": None,
            "verification_status": "UNVERIFIED"}


def test_import_never_overwrites_an_authoritys_decision():
    assert differ._changes("progress", _obj(), INCOMING) == []
    assert differ._changes("progress", _obj(verification_status="REJECTED"), INCOMING) == []


def test_import_still_updates_status_when_no_authority_decided():
    ch = differ._changes("progress", _obj(verified_by_user_id=None), INCOMING)
    assert [c["field"] for c in ch] == ["verification_status"]


# ---- differ.build: decided rows are never changed by an import; summary issue; verified_at consistency ----------
def _db():
    from sqlalchemy import create_engine
    from sqlalchemy.dialects.postgresql import JSONB
    from sqlalchemy.ext.compiler import compiles
    from sqlalchemy.orm import sessionmaker

    import app.features.ingestion.models  # noqa: F401
    import app.features.investigation.models  # noqa: F401
    import app.features.risk_analysis.models  # noqa: F401
    from app.core.db import Base

    compiles(JSONB, "sqlite")(lambda t, c, **kw: "JSON")
    from sqlalchemy import event
    eng = create_engine("sqlite://")
    event.listen(eng, "connect", lambda c, _r: c.create_function("btrim", 1, lambda v: v.strip() if v else v))
    Base.metadata.create_all(eng)
    return sessionmaker(bind=eng, autoflush=False, expire_on_commit=False)()


def _seed(db):
    from app.features.project_management.models import Jurisdiction, ProgressUpdate, Project
    from app.shared.enums import JurisdictionType, ProjectStatus
    db.add(Jurisdiction(id="d1", name="D", jurisdiction_type=JurisdictionType.DISTRICT))
    db.add(Project(id="p1", source_namespace="WORKBOOK", source_project_id="P-1", title="t", district_id="d1",
                   project_status=ProjectStatus.IN_PROGRESS))
    db.flush()

    def row(i, status, by, pct=40):
        db.add(ProgressUpdate(id=f"u{i}", source_progress_id=f"PG-{i}", project_id="p1",
                              reported_physical_progress=Decimal(pct), progress_date=date(2025, 3, 1),
                              verification_status=status, verified_by_user_id=by))
    row(1, "VERIFIED", None)  # placeholder users are not enforced by SQLite
    row(2, "REJECTED", None)
    db.commit()
    return db


def _rec(i, pct=40, status="UNVERIFIED", milestone=None):
    return {"source_progress_id": f"PG-{i}", "source_project_id": "P-1", "progress_date": date(2025, 3, 1),
            "reported_physical_progress": Decimal(pct), "milestone": milestone, "verification_status": status,
            "verified_physical_progress": None, "original_values": {}, "row": i + 1}


def _build(db, recs):
    accepted = {"projects": [], "payments": [], "progress": recs, "documents": []}
    return differ.build(db, accepted, {"projects": set()}, {"d1"})["progress"]


def test_decided_rows_conflict_on_any_field_change_and_are_unchanged_when_identical():
    from app.features.project_management.models import ProgressUpdate
    db = _seed(_db())
    for u in ("u1", "u2"):
        db.get(ProgressUpdate, u).verified_by_user_id = "usr_da"
    db.commit()
    same = _build(db, [_rec(1), _rec(2)])  # identical re-import (status differs, but decided rows ignore it)
    assert [e["source_id"] for e in same["unchanged"]] == ["PG-1", "PG-2"] and not same["conflicting"]
    changed = _build(db, [_rec(1, pct=90), _rec(2, milestone="M2")])
    assert not changed["updated"] and [e["source_id"] for e in changed["conflicting"]] == ["PG-1", "PG-2"]
    assert "reported_physical_progress" in changed["conflicting"][0]["reason"]
    assert "milestone" in changed["conflicting"][1]["reason"] and "REJECTED" in changed["conflicting"][1]["reason"]


def test_undecided_rows_still_update():
    db = _seed(_db())
    out = _build(db, [_rec(1, pct=90)])
    assert [e["source_id"] for e in out["updated"]] == ["PG-1"]


def test_verified_by_import_is_one_summary_issue_per_sheet():
    rows = [Row(i + 2, {"progress_id": f"PG-{i}", "project_id": "P-1", "progress_date": "2025-03-01",
                        "physical_progress_percent": 10, "verification_status": "VERIFIED"}) for i in range(8)]
    r = validate({"projects": sheet("projects", [project(1)]), "progress": sheet("progress", rows)}, ctx(), [])
    issues = [i for i in r.issues if i["code"] == "VERIFIED_BY_IMPORT"]
    assert len(issues) == 1 and "8 row(s)" in issues[0]["message"] and "..." in issues[0]["message"]
