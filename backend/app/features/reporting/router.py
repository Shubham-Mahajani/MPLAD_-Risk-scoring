from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.core.auth import require_permission
from app.core.db import get_db
from app.features.auth.models import User
from app.features.reporting import service
from app.shared.enums import RiskBand
from app.shared.envelopes import ok

router = APIRouter(tags=["reports"])


@router.get("/reports/investigations/{investigation_id}")
def investigation_report(investigation_id: str, format: str = Query("json", pattern="^(json|pdf)$"),
                         user: User = Depends(require_permission("report.export")), db: Session = Depends(get_db)):
    report = service.investigation_report(db, user, investigation_id)
    service.audit_export(db, user, "investigation", investigation_id, {"format": format},
                         report["project"]["district_id"])
    if format == "pdf":
        return Response(content=service.report_pdf(report), media_type="application/pdf",
                        headers={"Content-Disposition": f'attachment; filename="investigation-{investigation_id}.pdf"',
                                 "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store"})
    return ok(report)


@router.get("/reports/risk-queue.csv")
def risk_queue_csv(risk_band: RiskBand | None = None, district_id: str | None = None,
                   user: User = Depends(require_permission("report.export")), db: Session = Depends(get_db)):
    filters = {"risk_band": risk_band, "district_id": district_id}
    body, rows = service.risk_queue_csv(db, user, filters)
    service.audit_export(db, user, "risk_queue_csv", None,
                         {"rows": rows, "risk_band": risk_band.value if risk_band else None, "district_id": district_id})
    return Response(content=body, media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": 'attachment; filename="risk-queue.csv"',
                             "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store"})
