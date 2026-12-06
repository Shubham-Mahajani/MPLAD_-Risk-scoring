from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.errors import ApiError
from app.features.auth.router import router as auth_router
from app.features.dashboard.router import router as dashboard_router
from app.features.evidence_management.router import router as evidence_router
from app.features.ingestion.router import router as ingestion_router
from app.features.investigation.router import router as investigation_router
from app.features.investigator_agent.router import router as ai_router
from app.features.ledger.router import router as ledger_router
from app.features.project_management.router import router as projects_router
from app.features.reporting.router import router as reporting_router
from app.features.risk_analysis.router import router as risk_router
from app.shared.envelopes import ok

api_v1 = APIRouter(prefix="/api/v1")


@api_v1.get("/health", tags=["health"])
def health(db: Session = Depends(get_db)):
    try:
        db.execute(text("SELECT 1"))
    except Exception:
        raise ApiError(503, "INTERNAL_ERROR", "Database unavailable.")
    return ok({"status": "ok", "database": "ok"})


for r in (auth_router, projects_router, ingestion_router, ledger_router, risk_router,
          dashboard_router, investigation_router, evidence_router, ai_router, reporting_router):
    api_v1.include_router(r)
