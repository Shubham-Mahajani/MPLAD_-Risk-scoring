from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.auth import require_permission
from app.core.db import get_db
from app.features.auth.models import User
from app.features.dashboard import service
from app.shared.envelopes import ok

# Owner: swarup (Stage 1). Contract: contracts/openapi.yaml -> /dashboard/*
router = APIRouter(tags=["dashboard"])


@router.get("/dashboard/summary")
def dashboard_summary(district_id: str | None = None, user: User = Depends(require_permission("dashboard.view")),
                      db: Session = Depends(get_db)):
    return ok(service.summary(db, user, district_id))
