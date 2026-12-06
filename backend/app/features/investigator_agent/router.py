from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.auth import require_permission
from app.core.db import get_db
from app.features.auth.models import User
from app.features.investigator_agent import service
from app.shared.envelopes import ok

router = APIRouter(tags=["ai"])


@router.post("/investigations/{investigation_id}/ai-brief", status_code=201)
def ai_brief(investigation_id: str, user: User = Depends(require_permission("ai.brief")), db: Session = Depends(get_db)):
    return ok(service.generate_brief(db, user, investigation_id))
