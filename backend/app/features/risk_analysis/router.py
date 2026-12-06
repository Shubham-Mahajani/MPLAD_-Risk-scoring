from datetime import date
from decimal import Decimal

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


class ConfigIn(BaseModel):
    version: str = Field(min_length=1, max_length=40)
    weights: dict[str, float]
    parameters: dict
    bands: list[dict] = Field(min_length=1)
    min_coverage: float
    notes: str | None = None
    activate: bool = False


class BenchmarkIn(BaseModel):
    category: str = Field(min_length=1, max_length=200)
    unit_of_measure: str = Field(min_length=1, max_length=40)
    unit_rate: Decimal = Field(gt=0, max_digits=16, decimal_places=2)
    district_id: str | None = None
    specification_key: str | None = Field(default=None, max_length=200)
    reference_code: str | None = Field(default=None, max_length=100)
    valid_from: date
    valid_to: date | None = None
    source_label: str = Field(min_length=3, max_length=300)
    is_synthetic: bool = True


class PriceIndexIn(BaseModel):
    index_name: str = Field(min_length=1, max_length=200)
    category: str = Field(default="", max_length=200)
    period_year: int = Field(ge=1900, le=2100)
    period_quarter: int = Field(default=0, ge=0, le=4)
    index_value: Decimal = Field(gt=0, max_digits=14, decimal_places=4)
    source_label: str = Field(min_length=3, max_length=300)
    is_synthetic: bool = True


@router.post("/risk-assessments", status_code=201)
def run_assessment(body: RunIn | None = None, user: User = Depends(require_permission("risk.run")),
                   db: Session = Depends(get_db)):
    return ok(service.run(db, user, (body or RunIn()).project_ids))


@router.get("/risk-assessments/{assessment_id}")
def get_assessment(assessment_id: str, user: User = Depends(require_permission("risk.view")),
                   db: Session = Depends(get_db)):
    return ok(service.get_assessment(db, user, assessment_id))


@router.get("/projects/{project_id}/risk-assessments")
def project_risk_history(project_id: str, pg: Pagination = Depends(), user: User = Depends(require_permission("risk.view")),
                         db: Session = Depends(get_db)):
    items, total = service.project_history(db, user, project_id, pg.offset, pg.page_size)
    return paged(items, pg.page, pg.page_size, total)



@router.get("/risk-queue")
def risk_queue(pg: Pagination = Depends(),
               risk_band: str | None = Query(None, pattern="^(LOW|MEDIUM|HIGH|CRITICAL|NOT_ASSESSED)$"),
               district_id: str | None = None, user: User = Depends(require_permission("risk.view")),
               db: Session = Depends(get_db)):
    items, total, band_counts = service.queue(db, user, {"risk_band": risk_band, "district_id": district_id},
                                              pg.offset, pg.page_size, include_band_counts=True)
    res = paged(items, pg.page, pg.page_size, total)
    res["meta"]["band_counts"] = band_counts
    return res



@router.get("/risk-configs")
def list_risk_configs(user: User = Depends(require_permission("risk.view_config")), db: Session = Depends(get_db)):
    items, total = service.list_configs(db)
    return paged(items, 1, max(len(items), 1), total)


@router.post("/risk-configs", status_code=201)
def create_risk_config(body: ConfigIn, user: User = Depends(require_permission("risk.manage_config")),
                       db: Session = Depends(get_db)):
    return ok(service.create_config(db, user, body.model_dump()))


@router.get("/benchmarks")
def list_benchmarks(pg: Pagination = Depends(), category: str | None = None, district_id: str | None = None,
                    user: User = Depends(require_permission("risk.view_config")), db: Session = Depends(get_db)):
    items, total = service.list_benchmarks(db, {"category": category, "district_id": district_id}, pg.offset, pg.page_size)
    return paged(items, pg.page, pg.page_size, total)



@router.post("/benchmarks", status_code=201)
def create_benchmark(body: BenchmarkIn, user: User = Depends(require_permission("risk.manage_config")),
                     db: Session = Depends(get_db)):
    return ok(service.create_benchmark(db, user, body.model_dump()))


@router.get("/price-indices")
def list_price_indices(pg: Pagination = Depends(), index_name: str | None = None, category: str | None = None,
                       user: User = Depends(require_permission("risk.view_config")), db: Session = Depends(get_db)):
    items, total = service.list_price_indices(db, {"index_name": index_name, "category": category}, pg.offset, pg.page_size)
    return paged(items, pg.page, pg.page_size, total)



@router.post("/price-indices", status_code=201)
def create_price_index(body: PriceIndexIn, user: User = Depends(require_permission("risk.manage_config")),
                       db: Session = Depends(get_db)):
    return ok(service.create_price_index(db, user, body.model_dump()))
