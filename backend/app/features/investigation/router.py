from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.auth import require_permission
from app.core.db import get_db
from app.features.auth.models import User
from app.features.investigation import service
from app.features.investigation.schemas import (InvestigationAssignIn, InvestigationCreate, InvestigationNoteCreate,
                                                InvestigationOutcomeIn, InvestigationStatusUpdate)
from app.shared.enums import InvestigationStatus
from app.shared.envelopes import Pagination, ok, paged

router = APIRouter(tags=["investigations"])


@router.get("/investigations")
def list_investigations(pg: Pagination = Depends(), investigation_status: InvestigationStatus | None = None,
                        project_id: str | None = None, assigned_reviewer_id: str | None = None,
                        user: User = Depends(require_permission("investigation.view")), db: Session = Depends(get_db)):
    filters = {"investigation_status": investigation_status, "project_id": project_id,
               "assigned_reviewer_id": assigned_reviewer_id}
    items, total = service.list_investigations(db, user, filters, pg.offset, pg.page_size)
    return paged(items, pg.page, pg.page_size, total)


@router.post("/investigations", status_code=201)
def create_investigation(body: InvestigationCreate, user: User = Depends(require_permission("investigation.create")),
                         db: Session = Depends(get_db)):
    return ok(service.create(db, user, body))


@router.get("/investigations/{investigation_id}")
def get_investigation(investigation_id: str, user: User = Depends(require_permission("investigation.view")),
                      db: Session = Depends(get_db)):
    return ok(service.detail(db, user, investigation_id))


@router.patch("/investigations/{investigation_id}/assign")
def assign(investigation_id: str, body: InvestigationAssignIn,
           user: User = Depends(require_permission("investigation.manage")), db: Session = Depends(get_db)):
    return ok(service.assign(db, user, investigation_id, body))


@router.patch("/investigations/{investigation_id}/status")
def change_status(investigation_id: str, body: InvestigationStatusUpdate,
                  user: User = Depends(require_permission("investigation.manage")), db: Session = Depends(get_db)):
    return ok(service.change_status(db, user, investigation_id, body))


@router.post("/investigations/{investigation_id}/notes", status_code=201)
def add_note(investigation_id: str, body: InvestigationNoteCreate,
             user: User = Depends(require_permission("investigation.note")), db: Session = Depends(get_db)):
    return ok(service.add_note(db, user, investigation_id, body))


@router.post("/investigations/{investigation_id}/outcome")
def record_outcome(investigation_id: str, body: InvestigationOutcomeIn,
                   user: User = Depends(require_permission("investigation.outcome")), db: Session = Depends(get_db)):
    return ok(service.record_outcome(db, user, investigation_id, body))
