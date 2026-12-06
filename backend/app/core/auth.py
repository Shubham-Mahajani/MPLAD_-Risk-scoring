import os

import requests
from fastapi import Depends
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.core import config
from app.core.db import get_db
from app.core.errors import ApiError
from app.core.rbac import can
from app.features.auth.models import User
from app.features.ledger import service as ledger
from app.shared.base import utcnow
from app.shared.enums import Role

try:
    from backend.clerk_auth import require_user
except ModuleNotFoundError:
    from clerk_auth import require_user


def fetch_clerk_profile(provider_user_id: str) -> dict:
    """One Clerk lookup at first sign-in: primary email, verification and name."""
    r = requests.get(f"https://api.clerk.com/v1/users/{provider_user_id}", timeout=10,
                     headers={"Authorization": f"Bearer {os.environ['CLERK_SECRET_KEY']}",
                              "User-Agent": "mplads-risk-intelligence"})
    r.raise_for_status()
    body = r.json()
    emails = body.get("email_addresses") or []
    primary = next((e for e in emails if e["id"] == body.get("primary_email_address_id")), emails[0] if emails else None)
    verified = [e["email_address"].lower() for e in emails
                if (e.get("verification") or {}).get("status") == "verified"]
    name = " ".join(p for p in [body.get("first_name"), body.get("last_name")] if p) or None
    return {"email": primary["email_address"].lower() if primary else None, "verified_emails": verified,
            "display_name": name}


def _is_bootstrap_admin(profile: dict) -> bool:
    return any(e in config.ADMIN_EMAILS for e in profile["verified_emails"])


def _first_sign_in(db: Session, provider_user_id: str) -> User:
    profile = fetch_clerk_profile(provider_user_id)
    role = Role.PLATFORM_ADMIN if _is_bootstrap_admin(profile) else None
    user = User(auth_provider_user_id=provider_user_id, email=profile["email"],
                display_name=profile["display_name"] or profile["email"], role=role, auth_env=config.AUTH_ENV,
                last_login_at=utcnow())
    db.add(user)
    try:
        db.flush()
        ledger.record(db, user.id, "USER_FIRST_SIGN_IN", "user", user.id,
                      {"bootstrap_admin": role is not None, "auth_env": config.AUTH_ENV})
        db.commit()
    except IntegrityError:
        db.rollback()
        user = _load_user_by_provider_id(db, provider_user_id)
    return user


def _promote_if_bootstrap_admin(db: Session, user: User) -> None:
    if user.email and user.email in config.ADMIN_EMAILS and _is_bootstrap_admin(
            fetch_clerk_profile(user.auth_provider_user_id)):
        user.role = Role.PLATFORM_ADMIN
        ledger.record(db, user.id, "USER_BOOTSTRAP_ADMIN", "user", user.id, {})
        db.commit()


def _load_user_by_provider_id(db: Session, provider_user_id: str) -> User | None:
    return db.scalars(select(User).options(joinedload(User.jurisdictions), joinedload(User.agency)).where(User.auth_provider_user_id == provider_user_id)).unique().one_or_none()


def current_user(identity: dict = Depends(require_user), db: Session = Depends(get_db)) -> User:
    user = _load_user_by_provider_id(db, identity["user_id"])

    if user is None:
        user = _first_sign_in(db, identity["user_id"])
    elif user.role is None:
        _promote_if_bootstrap_admin(db, user)
    if not user.is_active:
        raise ApiError(403, "FORBIDDEN", "This account has been disabled.")
    return user


def require_permission(permission: str):
    def dependency(user: User = Depends(current_user)) -> User:
        if user.role is None:
            raise ApiError(403, "FORBIDDEN", "Your account is awaiting role assignment by the Platform Administrator.")
        if not can(user.role, permission):
            raise ApiError(403, "FORBIDDEN", "Your role is not permitted to perform this action.")
        return user
    return dependency
