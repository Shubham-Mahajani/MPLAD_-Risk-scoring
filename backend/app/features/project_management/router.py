from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.auth import require_permission
from app.core.db import get_db
from app.features.auth.models import User
from app.features.project_management import service
from app.features.project_management.schemas import AssignmentIn, RecommendationIn
from app.shared.enums import JurisdictionType, ProjectStatus
from app.shared.envelopes import Pagination, ok, paged

router = APIRouter(tags=["projects"])


@router.get("/projects")
def list_projects(pg: Pagination = Depends(), q: str | None = None, district_id: str | None = None,
                  category: str | None = None, project_status: ProjectStatus | None = None,
                  record_status: str | None = Query(None, pattern="^(ACTIVE|WITHDRAWN)$"),
                  user: User = Depends(require_permission("project.view")), db: Session = Depends(get_db)):
    filters = {"q": q, "district_id": district_id, "category": category, "project_status": project_status,
               "record_status": record_status}
    items, total = service.list_projects(db, user, filters, pg.offset, pg.page_size)
    return paged(items, pg.page, pg.page_size, total)


@router.post("/projects", status_code=201)
def create_project(body: RecommendationIn, user: User = Depends(require_permission("project.create_recommendation")),
                   db: Session = Depends(get_db)):
    return ok(service.create_recommendation(db, user, body))


@router.get("/projects/{project_id}")
def get_project(project_id: str, user: User = Depends(require_permission("project.view")),
                db: Session = Depends(get_db)):
    return ok(service.project_detail(db, user, project_id))


@router.post("/projects/{project_id}/assignments", status_code=201)
def assign_agency(project_id: str, body: AssignmentIn,
                  user: User = Depends(require_permission("project.assign_agency")), db: Session = Depends(get_db)):
    return ok(service.assign_agency(db, user, project_id, body))


@router.get("/jurisdictions")
def list_jurisdictions(jurisdiction_type: JurisdictionType | None = Query(None),
                       _: User = Depends(require_permission("reference.view")), db: Session = Depends(get_db)):
    return ok(service.list_jurisdictions(db, jurisdiction_type.value if jurisdiction_type else None))


@router.get("/agencies")
def list_agencies(district_id: str | None = None, _: User = Depends(require_permission("reference.view")),
                  db: Session = Depends(get_db)):
    return ok(service.list_agencies(db, district_id))
