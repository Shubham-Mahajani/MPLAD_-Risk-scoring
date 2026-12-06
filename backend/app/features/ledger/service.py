import hashlib
import json

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.core.request_id import get_request_id
from app.features.ledger.models import AuditEvent
from app.shared.base import jsonable, new_id, utcnow

CHAIN_LOCK_KEY = 815_2026


def canonical_event(ev: AuditEvent) -> str:
    body = {
        "id": ev.id, "actor_user_id": ev.actor_user_id, "action": ev.action, "entity_type": ev.entity_type,
        "entity_id": ev.entity_id, "jurisdiction_id": ev.jurisdiction_id,
        "occurred_at": ev.occurred_at.isoformat(), "request_id": ev.request_id, "metadata": ev.event_metadata,
    }
    return json.dumps(body, sort_keys=True, separators=(",", ":"), default=jsonable)


def compute_hash(ev: AuditEvent, previous_hash: str | None) -> str:
    return hashlib.sha256((canonical_event(ev) + (previous_hash or "")).encode()).hexdigest()


def record(db: Session, actor_user_id: str | None, action: str, entity_type: str, entity_id: str | None,
           metadata: dict | None = None, jurisdiction_id: str | None = None) -> AuditEvent:
    """Append an audit event in the caller's transaction (commit is the caller's job)."""
    db.execute(text("SELECT pg_advisory_xact_lock(:k)"), {"k": CHAIN_LOCK_KEY})
    previous = db.scalar(select(AuditEvent.event_hash).order_by(AuditEvent.sequence.desc()).limit(1))
    ev = AuditEvent(id=new_id("evt"), actor_user_id=actor_user_id, action=action, entity_type=entity_type,
                    entity_id=entity_id, jurisdiction_id=jurisdiction_id, occurred_at=utcnow(),
                    request_id=get_request_id() or None,
                    event_metadata=json.loads(json.dumps(metadata or {}, default=jsonable)))
    ev.previous_event_hash = previous
    ev.event_hash = compute_hash(ev, previous)
    db.add(ev)
    db.flush()
    return ev


def to_dict(ev: AuditEvent) -> dict:
    return {
        "id": ev.id, "sequence": ev.sequence, "actor_user_id": ev.actor_user_id, "action": ev.action,
        "entity_type": ev.entity_type, "entity_id": ev.entity_id, "jurisdiction_id": ev.jurisdiction_id,
        "occurred_at": ev.occurred_at.isoformat(), "request_id": ev.request_id, "metadata": ev.event_metadata,
        "previous_event_hash": ev.previous_event_hash, "event_hash": ev.event_hash,
    }
