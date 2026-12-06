"""Legacy synthetic-name migration in the reference seed, on in-memory SQLite (no real DB)."""
import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

import app.features.ingestion.models  # noqa: F401  (register all mappers)
from app.features.project_management.models import Contractor, ImplementingAgency, Jurisdiction
from app.seed import reference_data as rd
from app.shared.enums import JurisdictionType


@pytest.fixture()
def db():
    eng = create_engine("sqlite://")
    Jurisdiction.__table__.create(eng)
    ImplementingAgency.__table__.create(eng)
    Contractor.__table__.create(eng)
    with Session(eng) as s:
        yield s


def _seed_legacy(db):
    states = {}
    for code, name in rd.LEGACY_STATE_NAMES.items():
        j = Jurisdiction(name=name, jurisdiction_type=JurisdictionType.STATE, state_code=code, is_synthetic=True)
        db.add(j); db.flush(); states[code] = j
    dist = {}
    for code, name in rd.LEGACY_DISTRICT_NAMES.items():
        j = Jurisdiction(name=name, jurisdiction_type=JurisdictionType.DISTRICT, district_code=code,
                         state_code=code[:6], parent_jurisdiction_id=states[code[:6]].id, is_synthetic=True)
        db.add(j); db.flush(); dist[code] = j
    db.add(Jurisdiction(name=rd.LEGACY_CONSTITUENCY_NAME, jurisdiction_type=JurisdictionType.CONSTITUENCY,
                        parent_jurisdiction_id=dist["SYN-AR-KES"].id, is_synthetic=True))
    for sid, name in rd.LEGACY_AGENCY_NAMES.items():
        db.add(ImplementingAgency(source_agency_id=sid, name=name, agency_type="SYNTHETIC_DEMO",
                                  district_id=dist["SYN-AR-KES"].id, is_synthetic=True))
    for sid, name in rd.LEGACY_CONTRACTOR_NAMES.items():
        db.add(Contractor(source_contractor_id=sid, name=name, is_synthetic=True))
    db.commit()
    return {c: j.id for c, j in dist.items()}


def test_legacy_rows_renamed_in_place_without_duplicates(db):
    ids = _seed_legacy(db)
    created = rd.seed_reference_data(db)
    assert created == []  # everything was migrated, nothing new created
    assert db.get(Jurisdiction, ids["SYN-AR-KES"]).name == "Panchgangapur District"
    assert db.get(Jurisdiction, ids["SYN-VA-SAL"]).name == "Tungabhadrapura District"
    names = set(db.scalars(select(Jurisdiction.name)))
    assert names == {"Maharashtra", "Karnataka", *[n for v in rd.SYNTHETIC_STATES.values() for n, _ in v],
                     rd.SYNTHETIC_CONSTITUENCY[0]}
    assert {a.name for a in db.scalars(select(ImplementingAgency))} == {n for _, n, _ in rd.SYNTHETIC_AGENCIES}
    assert db.scalar(select(ImplementingAgency).where(ImplementingAgency.source_agency_id == "SYN-IA-003")).name \
        == "Godavarwadi Zilla Parishad Rural Water Supply Division (Synthetic)"


def test_fresh_seed_and_rerun_idempotent(db):
    first = rd.seed_reference_data(db)
    assert len(first) == 2 + 4 + 1 + 5
    assert rd.seed_reference_data(db) == []
    assert db.scalar(select(Jurisdiction.id).where(Jurisdiction.name.like("%Kestrel%"))) is None


def test_renamed_rows_not_touched_twice_and_custom_names_kept(db):
    _seed_legacy(db)
    row = db.scalar(select(Jurisdiction).where(Jurisdiction.district_code == "SYN-AR-MAR"))
    row.name = "Custom Admin Edited Name"
    db.commit()
    assert rd.rename_legacy_synthetic(db)
    db.commit()
    assert rd.rename_legacy_synthetic(db) == []
    assert db.scalar(select(Jurisdiction).where(Jurisdiction.district_code == "SYN-AR-MAR")).name == "Custom Admin Edited Name"


def test_legacy_contractors_renamed_to_match_the_sample_workbook(db):
    _seed_legacy(db)
    rd.seed_reference_data(db)
    db.commit()
    got = {c.source_contractor_id: c.name for c in db.scalars(select(Contractor))}
    assert got == rd.SYNTHETIC_CONTRACTORS
    assert rd.rename_legacy_synthetic(db) == []  # idempotent


def test_contractor_names_match_generator():
    import importlib.util, pathlib
    path = pathlib.Path(__file__).resolve().parents[3] / "scripts" / "generate_sample_workbook.py"
    spec = importlib.util.spec_from_file_location("gen_sample_workbook", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    assert dict(mod.CONTRACTORS) == rd.SYNTHETIC_CONTRACTORS


def test_custom_contractor_names_are_kept(db):
    _seed_legacy(db)
    row = db.scalar(select(Contractor).where(Contractor.source_contractor_id == "SYN-CTR-002"))
    row.name = "Admin Edited Contractor"
    db.commit()
    rd.rename_legacy_synthetic(db)
    db.commit()
    assert db.scalar(select(Contractor).where(Contractor.source_contractor_id == "SYN-CTR-002")).name == "Admin Edited Contractor"
