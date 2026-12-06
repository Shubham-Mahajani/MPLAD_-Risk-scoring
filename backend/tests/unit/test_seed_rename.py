"""Legacy synthetic-name migration in the reference seed, on in-memory SQLite (no real DB)."""
import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

import app.features.ingestion.models  # noqa: F401  (register all mappers)
from app.features.project_management.models import ImplementingAgency, Jurisdiction
from app.seed import reference_data as rd
from app.shared.enums import JurisdictionType


@pytest.fixture()
def db():
    eng = create_engine("sqlite://")
    Jurisdiction.__table__.create(eng)
    ImplementingAgency.__table__.create(eng)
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
