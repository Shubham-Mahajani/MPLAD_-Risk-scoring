from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.auth import require_permission
from app.core.db import get_db
from app.features.auth.models import User
from app.features.risk_analysis import service
from app.shared.envelopes import Pagination, ok, paged

router = APIRouter(tags=["risk"])


class RunIn(BaseModel):
    project_ids: list[str] | None = Field(default=None, max_length=500)


@router.post("/risk-assessments", status_code=201)
def run_assessment(body: RunIn | None = None, user: User = Depends(require_permission("risk.run")),
                   db: Session = Depends(get_db)):
    return ok(service.run(db, user, (body or RunIn()).project_ids))


@router.get("/risk-assessments/{assessment_id}")
def get_assessment(assessment_id: str, user: User = Depends(require_permission("risk.view")),
                   db: Session = Depends(get_db)):
    return ok(service.get_assessment(db, user, assessment_id))


@router.get("/risk-queue")
def risk_queue(pg: Pagination = Depends(),
               risk_band: str | None = Query(None, pattern="^(LOW|MEDIUM|HIGH|CRITICAL|NOT_ASSESSED)$"),
               district_id: str | None = None, user: User = Depends(require_permission("risk.view")),
               db: Session = Depends(get_db)):
    items, total = service.queue(db, user, {"risk_band": risk_band, "district_id": district_id}, pg.offset, pg.page_size)
    return paged(items, pg.page, pg.page_size, total)
