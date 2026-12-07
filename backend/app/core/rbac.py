from sqlalchemy import select
from sqlalchemy.orm import Session

from app.features.project_management.models import Jurisdiction
from app.shared.enums import JurisdictionType, Role

ALL_ROLES = set(Role)
DA, IA, AUD, MP, ADM = (Role.DISTRICT_AUTHORITY, Role.IMPLEMENTING_AGENCY, Role.DISTRICT_AUDITOR,
                        Role.MP_OFFICE, Role.PLATFORM_ADMIN)

# Phase-1 interpretation of RBAC_MATRIX.md: "Optional"/"If authorised" = denied until granted,
# "Oversight" = read-only, "Limited support" = admin metadata-only access that is logged.
# "Test only" (admin risk.run) = restricted to is_synthetic projects in the risk service.
PERMISSIONS: dict[str, set[Role]] = {
    "project.create_recommendation": {MP},
    "project.view": {MP, DA, IA, AUD, ADM},
    "project.view_payments": {DA, IA, AUD},
    "project.view_progress": {MP, DA, IA, AUD},
    "project.view_documents": {DA, IA, AUD},
    "project.assign_agency": {DA},
    "ingestion.upload": {DA, AUD},
    "audit.view": ALL_ROLES,
    "users.manage": {ADM},
    "risk.run": {AUD, ADM},
    "risk.view": {AUD, DA},
    "reference.view": ALL_ROLES,
    # Phase 2/3 foundation (Stage 0 freeze)
    "project.feasibility_review": {DA},
    "project.sanction": {DA},
    "project.update_status": {DA},
    "project.record_payment": {DA},
    "project.update_progress": {IA},
    "project.verify_progress": {DA},
    "dashboard.view": {MP, DA, IA, AUD},
    "risk.view_config": {AUD, DA, ADM},
    "risk.manage_config": {ADM},
    "investigation.view": {AUD, DA},
    "investigation.create": {AUD},
    "investigation.manage": {AUD},
    "investigation.note": {AUD},
    "investigation.outcome": {AUD},
    "evidence.view": {DA, IA, AUD},
    "evidence.upload": {DA, IA, AUD},
    "evidence.verify": {DA, IA, AUD},
    "ai.brief": {AUD},
    "report.export": {AUD, DA},
    "audit.verify": {AUD, DA, ADM},
}

DISTRICT_SCOPED_ROLES = {MP, DA, AUD}


def can(role: Role | None, permission: str) -> bool:
    return role is not None and role in PERMISSIONS.get(permission, set())


def permissions_for(role: Role | None) -> list[str]:
    return sorted(p for p, roles in PERMISSIONS.items() if role in roles)


def scoped_district_ids(db: Session, jurisdiction_ids: list[str]) -> set[str]:
    """Expand a user's jurisdictions to district IDs: STATE -> its districts, CONSTITUENCY -> parent district."""
    if not jurisdiction_ids:
        return set()
    rows = db.execute(select(Jurisdiction).where(Jurisdiction.id.in_(jurisdiction_ids))).scalars().all()
    districts = {j.id for j in rows if j.jurisdiction_type == JurisdictionType.DISTRICT}
    districts |= {j.parent_jurisdiction_id for j in rows
                  if j.jurisdiction_type == JurisdictionType.CONSTITUENCY and j.parent_jurisdiction_id}
    states = [j.id for j in rows if j.jurisdiction_type == JurisdictionType.STATE]
    if states:
        districts |= set(db.scalars(select(Jurisdiction.id).where(
            Jurisdiction.parent_jurisdiction_id.in_(states),
            Jurisdiction.jurisdiction_type == JurisdictionType.DISTRICT)).all())
    return districts
