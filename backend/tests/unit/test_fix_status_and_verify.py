from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

from app.core.errors import ApiError
from app.features.investigation import service as inv_service
from app.features.ledger import router as ledger_router
from app.shared.enums import InvestigationStatus as S, Role

NON_CLOSED = [s for s in S if s != S.CLOSED]


@pytest.mark.parametrize("status", NON_CLOSED)
def test_allowed_transitions_never_lists_closed(status):
    out = inv_service.allowed_transitions(SimpleNamespace(investigation_status=status))
    assert S.CLOSED.value not in out
    assert out == sorted(out)
    assert set(out) == {t.value for t in inv_service.TRANSITIONS[status]}


@pytest.mark.parametrize("status", NON_CLOSED)
def test_listed_transitions_not_rejected_as_close(status, monkeypatch):
    inv = SimpleNamespace(investigation_status=status, assigned_reviewer_id="r1")
    monkeypatch.setattr(inv_service, "get_visible", lambda *a, **k: inv)
    monkeypatch.setattr(inv_service, "_transition", lambda *a, **k: None)
    monkeypatch.setattr(inv_service, "_audit", lambda *a, **k: None)
    monkeypatch.setattr(inv_service, "to_dict", lambda *a, **k: {})
    for target in inv_service.allowed_transitions(inv):
        body = SimpleNamespace(to_status=S(target), reason=" why ")
        assert inv_service.change_status(MagicMock(), SimpleNamespace(id="u"), "i1", body) == {}


def test_change_status_rejects_closed():
    inv = SimpleNamespace(investigation_status=S.UNDER_REVIEW)
    import app.features.investigation.service as svc
    orig = svc.get_visible
    svc.get_visible = lambda *a, **k: inv
    try:
        with pytest.raises(ApiError) as e:
            svc.change_status(MagicMock(), SimpleNamespace(id="u"), "i1",
                              SimpleNamespace(to_status=S.CLOSED, reason="x"))
        assert e.value.status == 409
    finally:
        svc.get_visible = orig


# ---- neutralise_verify_result ----

def _broken():
    return {"valid": False, "checked_events": 5, "first_broken_event_id": "ev1",
            "first_broken_at": "2026-01-01T00:00:00", "verified_at": "t", "note": "orig"}


def _db(found):
    db = MagicMock()
    db.scalar.return_value = "ev1" if found else None
    return db


def _user(role):
    return SimpleNamespace(id="u1", role=role)


def test_admin_unchanged():
    db = _db(False)
    res = _broken()
    assert ledger_router.neutralise_verify_result(db, _user(Role.PLATFORM_ADMIN), res) == _broken()
    db.scalar.assert_not_called()


@pytest.mark.parametrize("role", [Role.DISTRICT_AUTHORITY, Role.DISTRICT_AUDITOR])
def test_in_scope_unchanged(role, monkeypatch):
    monkeypatch.setattr(ledger_router, "_scope", lambda db, u: True)
    assert ledger_router.neutralise_verify_result(_db(True), _user(role), _broken()) == _broken()


@pytest.mark.parametrize("role", [Role.DISTRICT_AUTHORITY, Role.DISTRICT_AUDITOR])
def test_out_of_scope_neutralised_keys_preserved(role, monkeypatch):
    monkeypatch.setattr(ledger_router, "_scope", lambda db, u: True)
    res = ledger_router.neutralise_verify_result(_db(False), _user(role), _broken())
    assert set(res) == set(_broken())
    assert res["first_broken_event_id"] is None and res["first_broken_at"] is None
    assert res["valid"] is False and res["checked_events"] == 5
    assert res["note"] == ledger_router.OUT_OF_SCOPE_NOTE


def test_valid_chain_untouched():
    db = _db(False)
    res = {"valid": True, "checked_events": 3, "first_broken_event_id": None,
           "first_broken_at": None, "verified_at": "t", "note": "n"}
    assert ledger_router.neutralise_verify_result(db, _user(Role.DISTRICT_AUDITOR), dict(res)) == res
    db.scalar.assert_not_called()
