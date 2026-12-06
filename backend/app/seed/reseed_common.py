"""Shared helpers for the synthetic reseed (scripts/reseed_synthetic_data.py). Owned by the orchestrator."""
from dataclasses import dataclass, field

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.features.auth.models import User
from app.features.project_management.models import Jurisdiction
from app.shared.enums import JurisdictionType, Role


@dataclass
class PseudoUser:
    """Real user's id/role plus an all-district scope. Duck-types the User attributes the services read
    (id, role, jurisdictions, agency_id, is_active, email, display_name). Never persisted."""
    id: str
    role: Role
    jurisdictions: list
    agency_id: str | None = None
    is_active: bool = True
    display_name: str | None = None
    email: str | None = None


def all_districts(db: Session) -> list:
    return list(db.scalars(select(Jurisdiction).where(Jurisdiction.jurisdiction_type == JurisdictionType.DISTRICT)
                           .order_by(Jurisdiction.name)).all())


def real_user_by_role(db: Session, role: Role) -> User:
    """Oldest active user with `role` (deterministic). Raises LookupError if none."""
    u = db.scalars(select(User).where(User.role == role, User.is_active.is_(True)).order_by(User.created_at, User.id)
                   .limit(1)).first()
    if u is None:
        raise LookupError(f"no active user with role {role.value}")
    return u


def pseudo_scope_user(db: Session, real: User, districts: list | None = None) -> PseudoUser:
    return PseudoUser(id=real.id, role=real.role, jurisdictions=districts if districts is not None else all_districts(db),
                      agency_id=real.agency_id, display_name=real.display_name, email=real.email)
