from fastapi import APIRouter, Depends
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.auth import require_permission
from app.core.db import get_db

from app.features.auth.models import User
from app.features.ledger.models import AuditEvent
from app.features.ledger import service as ledger
from app.features.ledger.service import to_dict
from app.features.project_management.service import user_districts
from app.shared.enums import Role
from app.shared.envelopes import Pagination, ok, paged

router = APIRouter(tags=["audit"])


def _scope(db: Session, user: User):
    if user.role == Role.PLATFORM_ADMIN:
        return None
    if user.role in (Role.DISTRICT_AUTHORITY, Role.DISTRICT_AUDITOR):
        districts = user_districts(db, user)
        return or_(AuditEvent.actor_user_id == user.id, AuditEvent.jurisdiction_id.in_(districts))
    return AuditEvent.actor_user_id == user.id


OUT_OF_SCOPE_NOTE = "The chain is invalid at or after a point outside your scope."


def neutralise_verify_result(db: Session, user: User, result: dict) -> dict:
    """Hide the broken event's id/timestamp from district roles when it lies outside their scope."""
    if result.get("valid") or not result.get("first_broken_event_id"):
        return result
    if user.role not in (Role.DISTRICT_AUTHORITY, Role.DISTRICT_AUDITOR):
        return result
    clause = _scope(db, user)
    if clause is None:
        return result
    visible = db.scalar(select(AuditEvent.id).where(AuditEvent.id == result["first_broken_event_id"], clause))
    if visible is not None:
        return result
    return {**result, "first_broken_event_id": None, "first_broken_at": None, "note": OUT_OF_SCOPE_NOTE}


@router.get("/audit-events/verify")
def verify_audit_chain(user: User = Depends(require_permission("audit.verify")), db: Session = Depends(get_db)):
    result = ledger.verify_chain(db)
    ledger.record(db, user.id, "AUDIT_CHAIN_VERIFIED", "audit_chain", None,
                  {k: result[k] for k in ("valid", "checked_events", "first_broken_event_id")})
    db.commit()
    return ok(neutralise_verify_result(db, user, result))


@router.get("/audit-events")
def list_audit_events(pg: Pagination = Depends(), action: str | None = None, entity_type: str | None = None,
                      entity_id: str | None = None, user: User = Depends(require_permission("audit.view")),
                      db: Session = Depends(get_db)):
    clauses = [c for c in [_scope(db, user)] if c is not None]
    if action:
        clauses.append(AuditEvent.action == action)
    if entity_type:
        clauses.append(AuditEvent.entity_type == entity_type)
    if entity_id:
        clauses.append(AuditEvent.entity_id == entity_id)
    total = db.scalar(select(func.count()).select_from(AuditEvent).where(*clauses))
    rows = db.scalars(select(AuditEvent).where(*clauses).order_by(AuditEvent.sequence.desc())
                      .offset(pg.offset).limit(pg.page_size)).all()
    actor_ids = {r.actor_user_id for r in rows if r.actor_user_id}
    names = dict(db.execute(select(User.id, User.email).where(User.id.in_(actor_ids))).all()) if actor_ids else {}
    items = [{**to_dict(r), "actor_email": names.get(r.actor_user_id)} for r in rows]
    return paged(items, pg.page, pg.page_size, total)
