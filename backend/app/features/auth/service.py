from pydantic import BaseModel
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core import config
from app.core.errors import ApiError
from app.core.rbac import permissions_for
from app.features.auth.models import User
from app.features.ledger import service as ledger
from app.features.project_management.models import ImplementingAgency, Jurisdiction
from app.shared.base import row_dict
from app.shared.enums import Role

IN_ENV = or_(User.auth_env == config.AUTH_ENV, User.auth_env.is_(None))


class AccessUpdateIn(BaseModel):
    role: Role | None = None
    jurisdiction_ids: list[str] = []
    agency_id: str | None = None
    is_active: bool = True


def user_dict(u: User) -> dict:
    data = row_dict(u, ["id", "email", "display_name", "role", "agency_id", "is_active", "last_login_at",
                        "created_at"])
    data["jurisdictions"] = [{"id": j.id, "name": j.name, "jurisdiction_type": j.jurisdiction_type.value,
                              "parent_jurisdiction_id": j.parent_jurisdiction_id} for j in u.jurisdictions]
    data["agency"] = {"id": u.agency.id, "name": u.agency.name} if u.agency else None
    return data


def me(u: User) -> dict:
    return {**user_dict(u), "permissions": permissions_for(u.role), "access_pending": u.role is None}


def list_users(db: Session) -> list[dict]:
    return [user_dict(u) for u in db.scalars(select(User).where(IN_ENV).order_by(User.created_at).limit(500)).all()]


def _active_admin_count(db: Session) -> int:
    return db.scalar(select(func.count()).select_from(User).where(
        IN_ENV, User.role == Role.PLATFORM_ADMIN, User.is_active.is_(True)))


def update_access(db: Session, admin: User, user_id: str, body: AccessUpdateIn) -> dict:
    target = db.scalar(select(User).where(User.id == user_id, IN_ENV))
    if target is None:
        raise ApiError(404, "NOT_FOUND", "User not found.")
    removes_admin = target.role == Role.PLATFORM_ADMIN and target.is_active and (
        body.role != Role.PLATFORM_ADMIN or not body.is_active)
    if removes_admin and _active_admin_count(db) <= 1:
        raise ApiError(409, "INVALID_STATE_TRANSITION", "At least one active Platform Administrator must remain.")
    if body.role == Role.IMPLEMENTING_AGENCY and not body.agency_id:
        raise ApiError(422, "VALIDATION_ERROR", "An Implementing Agency user must be linked to an agency.")
    agency_id = body.agency_id if body.role == Role.IMPLEMENTING_AGENCY else None
    if agency_id and db.get(ImplementingAgency, agency_id) is None:
        raise ApiError(422, "VALIDATION_ERROR", "Agency not found.")
    jurisdictions = []
    if body.role in (Role.MP_OFFICE, Role.DISTRICT_AUTHORITY, Role.DISTRICT_AUDITOR):
        ids = list(dict.fromkeys(body.jurisdiction_ids))
        jurisdictions = db.scalars(select(Jurisdiction).where(Jurisdiction.id.in_(ids))).all() if ids else []
        if len(jurisdictions) != len(ids):
            raise ApiError(422, "VALIDATION_ERROR", "One or more jurisdictions were not found.")
    before = me(target)
    target.role, target.agency_id, target.is_active = body.role, agency_id, body.is_active
    target.jurisdictions = list(jurisdictions)
    db.flush()
    db.refresh(target)
    after = user_dict(target)
    ledger.record(db, admin.id, "USER_ACCESS_UPDATED", "user", target.id, {
        "before": {k: before[k] for k in ("role", "agency_id", "is_active")} | {
            "jurisdiction_ids": [j["id"] for j in before["jurisdictions"]]},
        "after": {k: after[k] for k in ("role", "agency_id", "is_active")} | {
            "jurisdiction_ids": [j["id"] for j in after["jurisdictions"]]},
    })
    db.commit()
    return after
