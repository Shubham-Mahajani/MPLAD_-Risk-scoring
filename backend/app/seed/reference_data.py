"""Idempotent seed of clearly fictional jurisdictions and agencies for the synthetic demo dataset."""
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.features.project_management.models import ImplementingAgency, Jurisdiction
from app.shared.enums import JurisdictionType

SYNTHETIC_STATES = {
    ("Synthetic State Aranya", "SYN-AR"): [("Kestrel District", "SYN-AR-KES"), ("Marigold District", "SYN-AR-MAR")],
    ("Synthetic State Varuna", "SYN-VA"): [("Northbrook District", "SYN-VA-NOR"), ("Saltmere District", "SYN-VA-SAL")],
}
SYNTHETIC_AGENCIES = [
    ("SYN-IA-001", "Kestrel Rural Works Division (Synthetic)", "Kestrel District"),
    ("SYN-IA-002", "Kestrel Municipal Engineering Cell (Synthetic)", "Kestrel District"),
    ("SYN-IA-003", "Marigold Public Works Unit (Synthetic)", "Marigold District"),
    ("SYN-IA-004", "Northbrook Block Development Office (Synthetic)", "Northbrook District"),
    ("SYN-IA-005", "Saltmere Water Works Board (Synthetic)", "Saltmere District"),
]
SYNTHETIC_CONSTITUENCY = ("Kestrel Synthetic Constituency", "Kestrel District")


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
