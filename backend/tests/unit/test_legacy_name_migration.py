"""Legacy-name migration: pure replacement + DB layer on in-memory SQLite (ledger/locks stubbed)."""
import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

import app.features.ingestion.models  # noqa: F401  (register all mappers)
from app.features.auth.models import User
from app.features.ingestion.models import IngestionBatch, RecordVersion
from app.features.investigation.models import Investigation
from app.features.project_management.models import Jurisdiction, Project
from app.seed import legacy_names as ln
from app.shared.enums import BatchStatus, JurisdictionType, ProjectStatus, Role


def test_phrases_longest_first_and_case_preserving():
    assert ln.rename_text("Kestrel Synthetic Constituency") == "Panchgangapur Lok Sabha Constituency (Synthetic)"
    assert ln.rename_text("Ward 24, Marigold District, Synthetic State Aranya") == \
        "Ward 24, Godavarwadi District, Maharashtra"
    assert ln.rename_text("Road, Kestrel (synthetic)") == "Road, Panchgangapur (synthetic)"
    assert ln.rename_text("synthetic_mplads_kestrel_corrected.xlsx") == "synthetic_mplads_panchgangapur_corrected.xlsx"
    assert ln.rename_text("KESTREL") == "PANCHGANGAPUR"
    assert ln.rename_text("Fictional Builders Hazel (Synthetic)") == "Godavari Infra Works (Synthetic)"


def test_whole_word_and_alder_skipped():
    assert ln.rename_text("Kestrelton Alder Tree") == "Kestrelton Alder Tree"
    assert ln.rename_text("Panchgangapur District") == "Panchgangapur District"
    assert ln.rename_text(None) is None and ln.rename_text(5) == 5


def test_slug_for_display_names():
    assert ln.rename_text("auditor.kestrel", slug=True) == "auditor.panchganga"
    assert ln.rename_text("auditor.northbrook", slug=True) == "auditor.malnad"


def test_json_recursion_keys_untouched():
    v = {"Kestrel": ["Drain, Kestrel (synthetic)", {"a": "Saltmere District", "n": 3}], "ok": None}
    assert ln.rename_json(v) == {"Kestrel": ["Drain, Panchgangapur (synthetic)",
                                             {"a": "Tungabhadrapura District", "n": 3}], "ok": None}


def test_mask_emails():
    assert ln.mask("a@real.org x b@example.com") == "<email> x b@example.com"


@pytest.fixture()
def db():
    from sqlalchemy import event
    eng = create_engine("sqlite://")
    event.listen(eng, "connect", lambda c, _r: c.create_function("btrim", 1, lambda v: v.strip() if v else v))
    from app import models_registry  # noqa: F401
    from app.core.db import Base
    Base.metadata.create_all(eng)
    with Session(eng) as s:
        yield s


def _seed(db):
    admin = User(auth_provider_user_id="a", email="admin@example.com", display_name="Admin", role=Role.PLATFORM_ADMIN,
                 is_active=True)
    u = User(auth_provider_user_id="b", email="auditor.kestrel@real.org", display_name="auditor.kestrel",
             role=Role.DISTRICT_AUDITOR, is_active=True)
    db.add_all([admin, u]); db.flush()
    j = Jurisdiction(name="Panchgangapur District", jurisdiction_type=JurisdictionType.DISTRICT)
    b = IngestionBatch(original_filename="synthetic_mplads_kestrel_corrected.xlsx", file_sha256="f" * 64, file_size=1, original_file=b"x",
                       uploaded_by=admin.id, status=BatchStatus.PREVIEWED, validation_summary={"m": "Kestrel"})
    db.add_all([j, b]); db.flush()
    p = Project(source_namespace="n", source_project_id="P1", title="Road, Kestrel (synthetic)",
                location_name="Ward 24, Marigold District", district_id=j.id, project_status=ProjectStatus.PLANNED
                if hasattr(ProjectStatus, "PLANNED") else list(ProjectStatus)[0], ingestion_batch_id=b.id,
                original_values={"title": "Kestrel"}, version=1)
    db.add(p); db.commit()
    return p, u, b


def test_dry_run_changes_nothing_apply_is_idempotent(db):
    p, u, b = _seed(db)
    events = []
    rec = lambda *a, **k: events.append(a)  # noqa: E731
    r = ln.migrate(db, apply=False, postgres=False)
    assert r["counts"] == {"projects": 1, "users": 1, "ingestion_batches": 1}
    assert r["report"]["legacy_emails"] == ["<email>"]
    assert db.get(Project, p.id).title == "Road, Kestrel (synthetic)"

    r = ln.migrate(db, apply=True, postgres=False, ledger_record=rec)
    assert r["remaining"] == {k: 0 for k in r["remaining"]}
    db.expire_all()
    p = db.get(Project, p.id)
    assert p.title == "Road, Panchgangapur (synthetic)" and p.location_name == "Ward 24, Godavarwadi District"
    assert p.version == 2 and p.original_values == {"title": "Kestrel"}
    assert db.get(User, u.id).display_name == "auditor.panchganga" and db.get(User, u.id).email.startswith("auditor.kestrel")
    assert db.get(IngestionBatch, b.id).validation_summary == {"m": "Kestrel"}
    rv = db.scalars(select(RecordVersion)).all()
    assert len(rv) == 1 and rv[0].version == 1 and rv[0].previous_values["title"] == "Road, Kestrel (synthetic)"
    assert len(events) == 1 and events[0][1] is None and events[0][2] == ln.AUDIT_ACTION
    assert events[0][5]["tables"] == {"projects": 1, "users": 1, "ingestion_batches": 1}

    r = ln.migrate(db, apply=True, postgres=False, ledger_record=rec)  # second run: no-op
    assert r["counts"] == {} and len(events) == 1
    assert len(db.scalars(select(RecordVersion)).all()) == 1


def test_apply_rolls_back_on_failure(db):
    p, _, _ = _seed(db)

    def boom(*a, **k):
        raise RuntimeError("ledger down")
    with pytest.raises(RuntimeError):
        ln.migrate(db, apply=True, postgres=False, ledger_record=boom)
    db.expire_all()
    assert db.get(Project, p.id).title == "Road, Kestrel (synthetic)" and db.get(Project, p.id).version == 1
