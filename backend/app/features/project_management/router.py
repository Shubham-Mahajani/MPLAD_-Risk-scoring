import hashlib
import json

from fastapi import APIRouter, Depends, Query, Request, Response
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from app.core.auth import require_permission
from app.core.db import get_db
from app.features.auth.models import User
from app.features.project_management import service, verification
from app.features.project_management.schemas import (AssignmentIn, FeasibilityReviewIn, PaymentCreate,
                                                     ProgressUpdateCreate, ProgressVerifyIn,
                                                     ProjectStatusUpdate, RecommendationIn,
                                                     SanctionIn)
from app.shared.enums import JurisdictionType, ProjectStatus
from app.shared.envelopes import Pagination, ok, paged

router = APIRouter(tags=["projects"])

REFERENCE_CACHE_CONTROL = "private, max-age=15"


def _cached_reference(request: Request, payload: list[dict]):
    """Reference data (identical for every role, no PII): ETag + short private cache; 304 when unchanged."""
    etag = '"' + hashlib.sha256(json.dumps(payload, sort_keys=True, default=str).encode()).hexdigest()[:32] + '"'
    headers = {"ETag": etag, "Cache-Control": REFERENCE_CACHE_CONTROL, "Vary": "Authorization"}
    if etag in [t.strip() for t in request.headers.get("if-none-match", "").split(",")]:
        return Response(status_code=304, headers=headers)
    return JSONResponse(jsonable_encoder(ok(payload)), headers=headers)


@router.get("/projects")
def list_projects(pg: Pagination = Depends(), q: str | None = None, district_id: str | None = None,
                  category: str | None = None, project_status: ProjectStatus | None = None,
                  record_status: str | None = Query(None, pattern="^(ACTIVE|WITHDRAWN)$"),
                  include_facets: bool = False,
                  user: User = Depends(require_permission("project.view")), db: Session = Depends(get_db)):
    filters = {"q": q, "district_id": district_id, "category": category, "project_status": project_status,
               "record_status": record_status}
    items, total = service.list_projects(db, user, filters, pg.offset, pg.page_size)
    res = paged(items, pg.page, pg.page_size, total)
    if include_facets:
        res["meta"]["facets"] = service.project_facets(db, user, record_status or "ACTIVE")
    return res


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


@router.post("/projects/{project_id}/feasibility")
def review_feasibility(project_id: str, body: FeasibilityReviewIn,
                       user: User = Depends(require_permission("project.feasibility_review")),
                       db: Session = Depends(get_db)):
    return ok(service.review_feasibility(db, user, project_id, body))


@router.post("/projects/{project_id}/sanction")
def sanction_project(project_id: str, body: SanctionIn, user: User = Depends(require_permission("project.sanction")),
                     db: Session = Depends(get_db)):
    return ok(service.sanction_project(db, user, project_id, body))


@router.patch("/projects/{project_id}/status")
def update_status(project_id: str, body: ProjectStatusUpdate,
                  user: User = Depends(require_permission("project.update_status")), db: Session = Depends(get_db)):
    return ok(service.update_status(db, user, project_id, body))


@router.post("/projects/{project_id}/payments", status_code=201)
def record_payment(project_id: str, body: PaymentCreate,
                   user: User = Depends(require_permission("project.record_payment")), db: Session = Depends(get_db)):
    return ok(service.record_payment(db, user, project_id, body))


@router.post("/projects/{project_id}/progress-updates", status_code=201)
def submit_progress(project_id: str, body: ProgressUpdateCreate,
                    user: User = Depends(require_permission("project.update_progress")), db: Session = Depends(get_db)):
    return ok(service.submit_progress(db, user, project_id, body))


@router.get("/projects/{project_id}/progress-updates")
def list_progress(project_id: str, user: User = Depends(require_permission("project.view_progress")),
                  db: Session = Depends(get_db)):
    return ok(verification.list_project_progress(db, user, project_id))


@router.post("/projects/{project_id}/progress-updates/{progress_id}/verify")
def verify_progress(project_id: str, progress_id: str, body: ProgressVerifyIn,
                    user: User = Depends(require_permission("project.verify_progress")), db: Session = Depends(get_db)):
    return ok(verification.verify_progress(db, user, project_id, progress_id, body))


@router.get("/progress-updates")
def progress_verification_queue(pg: Pagination = Depends(),
                                status: str = Query("UNVERIFIED", pattern="^(UNVERIFIED|VERIFIED|REJECTED)$"),
                                district_id: str | None = None,
                                user: User = Depends(require_permission("project.verify_progress")),
                                db: Session = Depends(get_db)):
    items, total = verification.verification_queue(db, user, status, district_id, pg.offset, pg.page_size)
    return paged(items, pg.page, pg.page_size, total)


@router.get("/jurisdictions")
def list_jurisdictions(request: Request, jurisdiction_type: JurisdictionType | None = Query(None),
                       _: User = Depends(require_permission("reference.view")), db: Session = Depends(get_db)):
    return _cached_reference(request, service.list_jurisdictions(db, jurisdiction_type.value if jurisdiction_type else None))


@router.get("/agencies")
def list_agencies(request: Request, district_id: str | None = None,
                  _: User = Depends(require_permission("reference.view")), db: Session = Depends(get_db)):
    return _cached_reference(request, service.list_agencies(db, district_id))
