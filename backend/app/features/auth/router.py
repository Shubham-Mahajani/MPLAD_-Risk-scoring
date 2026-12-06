from datetime import timezone

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.auth import current_user, require_permission
from app.core.db import get_db
from app.features.auth import service
from app.features.auth.models import User
from app.features.auth.service import AccessUpdateIn
from app.shared.base import utcnow
from app.shared.enums import Role
from app.shared.envelopes import ok

router = APIRouter(tags=["auth"])


@router.get("/auth/me")
def get_me(user: User = Depends(current_user), db: Session = Depends(get_db)):
    now = utcnow()
    last = user.last_login_at
    if last is not None and last.tzinfo is None:
        last = last.replace(tzinfo=timezone.utc)
    if last is None or (now - last).total_seconds() > 300:
        user.last_login_at = now
        db.commit()
    return ok(service.me(user))


@router.get("/auth/roles")
def list_roles(_: User = Depends(require_permission("users.manage"))):
    return ok([r.value for r in Role])


@router.get("/admin/users")
def list_users(_: User = Depends(require_permission("users.manage")), db: Session = Depends(get_db)):
    return ok(service.list_users(db))


@router.patch("/admin/users/{user_id}")
def update_user_access(user_id: str, body: AccessUpdateIn, admin: User = Depends(require_permission("users.manage")),
                       db: Session = Depends(get_db)):
    return ok(service.update_access(db, admin, user_id, body))
