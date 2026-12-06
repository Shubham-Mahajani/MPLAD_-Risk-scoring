"""Idempotent seed of clearly fictional jurisdictions and agencies for the synthetic demo dataset."""
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.features.project_management.models import Contractor, ImplementingAgency, Jurisdiction
from app.shared.enums import JurisdictionType

SYNTHETIC_STATES = {
    ("Maharashtra", "SYN-AR"): [("Panchgangapur District", "SYN-AR-KES"), ("Godavarwadi District", "SYN-AR-MAR")],
    ("Karnataka", "SYN-VA"): [("Malnadpur District", "SYN-VA-NOR"), ("Tungabhadrapura District", "SYN-VA-SAL")],
}
SYNTHETIC_AGENCIES = [
    ("SYN-IA-001", "Panchgangapur Zilla Parishad Public Works Division (Synthetic)", "Panchgangapur District"),
    ("SYN-IA-002", "Panchgangapur Municipal Corporation Engineering Cell (Synthetic)", "Panchgangapur District"),
    ("SYN-IA-003", "Godavarwadi Zilla Parishad Rural Water Supply Division (Synthetic)", "Godavarwadi District"),
    ("SYN-IA-004", "Malnadpur Zilla Panchayat Engineering Division (Synthetic)", "Malnadpur District"),
    ("SYN-IA-005", "Tungabhadrapura Rural Drinking Water Board Division (Synthetic)", "Tungabhadrapura District"),
]
SYNTHETIC_CONSTITUENCY = ("Panchgangapur Lok Sabha Constituency (Synthetic)", "Panchgangapur District")

# Legacy (Western-sounding) names used before the India-centric rename. Stable codes stay the keys.
LEGACY_STATE_NAMES = {"SYN-AR": "Synthetic State Aranya", "SYN-VA": "Synthetic State Varuna"}
LEGACY_DISTRICT_NAMES = {"SYN-AR-KES": "Kestrel District", "SYN-AR-MAR": "Marigold District",
                         "SYN-VA-NOR": "Northbrook District", "SYN-VA-SAL": "Saltmere District"}
LEGACY_AGENCY_NAMES = {"SYN-IA-001": "Kestrel Rural Works Division (Synthetic)",
                       "SYN-IA-002": "Kestrel Municipal Engineering Cell (Synthetic)",
                       "SYN-IA-003": "Marigold Public Works Unit (Synthetic)",
                       "SYN-IA-004": "Northbrook Block Development Office (Synthetic)",
                       "SYN-IA-005": "Saltmere Water Works Board (Synthetic)"}
LEGACY_CONSTITUENCY_NAME = "Kestrel Synthetic Constituency"
# Synthetic contractor firms come from the sample workbook (scripts/generate_sample_workbook.py CONTRACTORS); the seed
# never creates them, it only renames rows an earlier import stored under the old names so a re-import of the new
# workbook does not hit the importer's DUPLICATE_EXISTING (same contractor_id, different name) error.
SYNTHETIC_CONTRACTORS = {
    "SYN-CTR-001": "Sahyadri Infra Works (Synthetic)", "SYN-CTR-002": "Bhima Constructions (Synthetic)",
    "SYN-CTR-003": "Shivar Civil Works (Synthetic)", "SYN-CTR-004": "Mauli Builders (Synthetic)",
    "SYN-CTR-005": "Ekvira Infra Projects (Synthetic)", "SYN-CTR-006": "Malnad Enterprises (Synthetic)",
    "SYN-CTR-007": "Hoysala Civil Contractors (Synthetic)", "SYN-CTR-008": "Godavari Infra Works (Synthetic)",
}
LEGACY_CONTRACTOR_NAMES = {
    "SYN-CTR-001": "Fictional Builders Alder (Synthetic)", "SYN-CTR-002": "Fictional Builders Birch (Synthetic)",
    "SYN-CTR-003": "Fictional Builders Cedar (Synthetic)", "SYN-CTR-004": "Fictional Builders Deodar (Synthetic)",
    "SYN-CTR-005": "Fictional Builders Elm (Synthetic)", "SYN-CTR-006": "Fictional Builders Fir (Synthetic)",
    "SYN-CTR-007": "Fictional Builders Gulmohar (Synthetic)", "SYN-CTR-008": "Fictional Builders Hazel (Synthetic)",
}


def rename_legacy_synthetic(db: Session) -> list[str]:
    """Idempotently rename rows seeded under the old names to the current names, matching by stable code.

    Only synthetic rows still carrying the exact legacy name are touched; never creates or deletes rows.
    """
    renamed: list[str] = []
    for (state_name, state_code), dlist in SYNTHETIC_STATES.items():
        row = db.scalar(select(Jurisdiction).where(
            Jurisdiction.jurisdiction_type == JurisdictionType.STATE, Jurisdiction.state_code == state_code,
            Jurisdiction.is_synthetic.is_(True)))
        if row is not None and row.name == LEGACY_STATE_NAMES[state_code]:
            row.name = state_name
            renamed.append(state_name)
        for name, code in dlist:
            row = db.scalar(select(Jurisdiction).where(
                Jurisdiction.jurisdiction_type == JurisdictionType.DISTRICT, Jurisdiction.district_code == code,
                Jurisdiction.is_synthetic.is_(True)))
            if row is not None and row.name == LEGACY_DISTRICT_NAMES[code]:
                row.name = name
                renamed.append(name)
    c_name, _ = SYNTHETIC_CONSTITUENCY
    row = db.scalar(select(Jurisdiction).where(
        Jurisdiction.jurisdiction_type == JurisdictionType.CONSTITUENCY,
        Jurisdiction.name == LEGACY_CONSTITUENCY_NAME, Jurisdiction.is_synthetic.is_(True)))
    if row is not None:
        row.name = c_name
        renamed.append(c_name)
    for source_id, name, _district in SYNTHETIC_AGENCIES:
        row = db.scalar(select(ImplementingAgency).where(ImplementingAgency.source_agency_id == source_id,
                                                         ImplementingAgency.is_synthetic.is_(True)))
        if row is not None and row.name == LEGACY_AGENCY_NAMES[source_id]:
            row.name = name
            renamed.append(name)
    for source_id, name in SYNTHETIC_CONTRACTORS.items():
        row = db.scalar(select(Contractor).where(Contractor.source_contractor_id == source_id,
                                                 Contractor.is_synthetic.is_(True)))
        if row is not None and row.name == LEGACY_CONTRACTOR_NAMES[source_id]:
            row.name = name
            renamed.append(name)
    db.flush()
    return renamed


def _get_or_create(db: Session, created: list, **kwargs) -> Jurisdiction:
    found = db.scalar(select(Jurisdiction).where(*(getattr(Jurisdiction, k) == v for k, v in kwargs.items()
                                                   if k in ("name", "jurisdiction_type", "parent_jurisdiction_id"))))
    if found:
        return found
    obj = Jurisdiction(is_synthetic=True, **kwargs)
    db.add(obj)
    db.flush()
    created.append(obj.name)
    return obj


def seed_reference_data(db: Session) -> list[str]:
    rename_legacy_synthetic(db)
    created: list[str] = []
    districts = {}
    for (state_name, state_code), dlist in SYNTHETIC_STATES.items():
        state = _get_or_create(db, created, name=state_name, jurisdiction_type=JurisdictionType.STATE,
                               state_code=state_code, parent_jurisdiction_id=None)
        for name, code in dlist:
            districts[name] = _get_or_create(db, created, name=name, jurisdiction_type=JurisdictionType.DISTRICT,
                                             district_code=code, state_code=state_code,
                                             parent_jurisdiction_id=state.id)
    c_name, c_district = SYNTHETIC_CONSTITUENCY
    _get_or_create(db, created, name=c_name, jurisdiction_type=JurisdictionType.CONSTITUENCY,
                   parent_jurisdiction_id=districts[c_district].id)
    for source_id, name, district in SYNTHETIC_AGENCIES:
        if db.scalar(select(ImplementingAgency).where(ImplementingAgency.source_agency_id == source_id)) is None:
            db.add(ImplementingAgency(source_agency_id=source_id, name=name, agency_type="SYNTHETIC_DEMO",
                                      district_id=districts[district].id, is_synthetic=True))
            created.append(name)
    db.commit()
    return created
