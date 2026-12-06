"""Reseed import helpers: expectation checks, workbook validation (no DB), outer-transaction session semantics."""
from pathlib import Path

import pytest
from sqlalchemy import create_engine, text

from app.features.ingestion.reader import read_xlsx
from app.features.ingestion.validator import Context, validate
from app.seed import reseed_import as ri
from app.seed.reference_data import SYNTHETIC_AGENCIES, SYNTHETIC_STATES

WORKBOOK = Path(__file__).resolve().parents[3] / "sample_data" / "synthetic_mplads_workbook.xlsx"


def _ctx():
    districts = {}
    for (state, _), dists in SYNTHETIC_STATES.items():
        for name, _ in dists:
            districts[(state.lower(), name.lower())] = f"jur:{name}"
    return Context(districts=districts, allowed_district_ids=set(districts.values()), existing_projects={},
                   existing_payment_ids=set(), existing_progress_ids=set(), existing_document_ids=set(),
                   existing_contractors={}, agencies={a[0]: f"ia:{a[0]}" for a in SYNTHETIC_AGENCIES})


def test_workbook_full_scope_has_exactly_three_errors():
    assert len(districts := _ctx().districts) == 4, districts
    sheets, ignored = read_xlsx(WORKBOOK.read_bytes())
    result = validate(sheets, _ctx(), ignored)
    ri.check_expectation(result.issues)  # raises if not exactly projects rows 59-61
    assert len(result.accepted["projects"]) == 57


def test_expectation_rejects_other_errors():
    ok = [{"severity": "ERROR", "sheet": "projects", "row": r} for r in (59, 60, 61)]
    ri.check_expectation(ok)
    with pytest.raises(ri.ImportExpectationError):
        ri.check_expectation(ok[:2])
    with pytest.raises(ri.ImportExpectationError):
        ri.check_expectation(ok + [{"severity": "ERROR", "sheet": "payments", "row": 3}])
    with pytest.raises(ri.ImportExpectationError):
        ri.check_expectation(ok, {"projects": {"new": 57, "updated": 1, "conflicting": 0, "removed": 0}})
    ri.check_expectation(ok, {"projects": {"new": 57, "updated": 0, "conflicting": 0, "removed": 0}})


def test_outer_session_commit_does_not_persist_after_outer_rollback(tmp_path):
    eng = create_engine(f"sqlite:///{tmp_path / 't.db'}")
    with eng.begin() as c:
        c.execute(text("CREATE TABLE t (x INTEGER)"))
    conn, outer, db = ri.make_outer_session(eng)
    db.execute(text("INSERT INTO t VALUES (1)"))
    db.commit()
    assert db.execute(text("SELECT count(*) FROM t")).scalar() == 1
    outer.rollback()
    conn.close()
    with eng.connect() as c:
        assert c.execute(text("SELECT count(*) FROM t")).scalar() == 0
    conn, outer, db = ri.make_outer_session(eng)
    db.execute(text("INSERT INTO t VALUES (2)"))
    db.commit()
    outer.commit()
    conn.close()
    with eng.connect() as c:
        assert c.execute(text("SELECT count(*) FROM t")).scalar() == 1
