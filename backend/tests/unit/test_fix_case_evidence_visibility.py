"""Project detail must hide investigation-linked and non-ACTIVE evidence from roles without investigation.view."""
from types import SimpleNamespace

import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

import app.features.auth.models  # noqa: F401  (register FK targets in metadata)
import app.features.ingestion.models  # noqa: F401
import app.features.investigation.models  # noqa: F401
import app.features.project_management.models  # noqa: F401
from app.core.rbac import can
from app.features.evidence_management.models import EvidenceDocument
from app.features.evidence_management.service import _scope
from app.features.project_management.service import project_documents_stmt
from app.shared.enums import Role


@pytest.fixture()
def session():
    engine = create_engine("sqlite://")
    EvidenceDocument.__table__.create(engine)
    with Session(engine) as s:
        def doc(i, inv, status):
            return EvidenceDocument(id=i, project_id="p1", investigation_id=inv, document_type="X",
                                    original_filename=f"{i}.pdf", record_status=status)
        s.add_all([doc("proj", None, "ACTIVE"), doc("inv", "inv1", "ACTIVE"), doc("gone", None, "ARCHIVED"),
                   doc("inv_gone", "inv1", "ARCHIVED")])
        s.add(EvidenceDocument(id="other", project_id="p2", document_type="X", original_filename="o.pdf"))
        s.commit()
        yield s


def _ids(s, role):
    user = SimpleNamespace(role=role)
    return {d.id for d in s.scalars(project_documents_stmt(user, "p1")).all()}


def test_implementing_agency_sees_only_active_project_level(session):
    assert _ids(session, Role.IMPLEMENTING_AGENCY) == {"proj"}


@pytest.mark.parametrize("role", [Role.DISTRICT_AUDITOR, Role.DISTRICT_AUTHORITY])
def test_investigation_roles_see_linked_active_but_not_inactive(session, role):
    if not can(role, "investigation.view"):
        pytest.skip("role lacks investigation.view")
    assert _ids(session, role) == {"proj", "inv"}


def test_auditor_has_investigation_view():
    assert can(Role.DISTRICT_AUDITOR, "investigation.view")
    assert not can(Role.IMPLEMENTING_AGENCY, "investigation.view")


@pytest.mark.parametrize("role", list(Role))
def test_rule_matches_evidence_management_scope(session, role):
    expected = {"proj", "inv"} if can(role, "investigation.view") else {"proj"}
    assert _ids(session, role) == expected
    clauses = _scope_rules(role)
    scoped = {d.id for d in session.scalars(select(EvidenceDocument).where(
        EvidenceDocument.project_id == "p1", *clauses)).all()}
    assert scoped == expected


def _scope_rules(role):
    """The non-jurisdiction clauses of evidence_management._scope, via a stubbed visibility_clause."""
    from unittest.mock import patch
    from sqlalchemy import true
    with patch("app.features.evidence_management.service.visibility_clause", return_value=true()):
        return _scope(None, SimpleNamespace(role=role))
