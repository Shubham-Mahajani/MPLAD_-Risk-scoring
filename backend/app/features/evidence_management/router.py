from datetime import date

from fastapi import APIRouter, Depends, File, Form, UploadFile
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.core import config
from app.core.auth import require_permission
from app.core.db import get_db
from app.core.errors import ApiError
from app.features.auth.models import User
from app.features.evidence_management import service
from app.shared.envelopes import Pagination, ok, paged

router = APIRouter(tags=["evidence"])


@router.get("/evidence")
def list_evidence(pg: Pagination = Depends(), project_id: str | None = None, investigation_id: str | None = None,
                  include_history: bool = False,
                  user: User = Depends(require_permission("evidence.view")), db: Session = Depends(get_db)):
    items, total = service.list_evidence(db, user, {"project_id": project_id, "investigation_id": investigation_id,
                                          "include_history": include_history}, pg.offset, pg.page_size)
    return paged(items, pg.page, pg.page_size, total)


@router.post("/evidence", status_code=201)
def upload_evidence(file: UploadFile = File(...), document_type: str = Form(..., min_length=2, max_length=100),
                          project_id: str | None = Form(None), investigation_id: str | None = Form(None),
                          source_description: str | None = Form(None, max_length=2000),
                          document_date: date | None = Form(None),
                          user: User = Depends(require_permission("evidence.upload")), db: Session = Depends(get_db)):
    data = file.file.read(config.MAX_UPLOAD_BYTES + 1)
    if len(data) > config.MAX_UPLOAD_BYTES:
        raise ApiError(413, "FILE_TOO_LARGE", f"The file exceeds the {config.MAX_UPLOAD_BYTES // (1024 * 1024)} MB limit.")
    return ok(service.upload(db, user, filename=file.filename or "", client_mime=file.content_type, data=data,
                             document_type=document_type, project_id=project_id or None,
                             investigation_id=investigation_id or None, source_description=source_description,
                             document_date=document_date))


@router.post("/evidence/{evidence_id}/versions", status_code=201)
def upload_evidence_version(evidence_id: str, file: UploadFile = File(...),
                            change_note: str | None = Form(None, max_length=500),
                            user: User = Depends(require_permission("evidence.upload")), db: Session = Depends(get_db)):
    data = file.file.read(config.MAX_UPLOAD_BYTES + 1)
    if len(data) > config.MAX_UPLOAD_BYTES:
        raise ApiError(413, "FILE_TOO_LARGE", f"The file exceeds the {config.MAX_UPLOAD_BYTES // (1024 * 1024)} MB limit.")
    return ok(service.upload_version(db, user, evidence_id, filename=file.filename or "",
                                     client_mime=file.content_type, data=data, change_note=change_note))


@router.get("/evidence/{evidence_id}/versions")
def evidence_versions(evidence_id: str, user: User = Depends(require_permission("evidence.view")),
                      db: Session = Depends(get_db)):
    return ok(service.list_versions(db, user, evidence_id))


@router.get("/evidence/{evidence_id}/download")
def download_evidence(evidence_id: str, user: User = Depends(require_permission("evidence.view")),
                      db: Session = Depends(get_db)):
    d, data = service.download(db, user, evidence_id)
    headers = {"Content-Disposition": service.content_disposition(d.original_filename),
               "X-Content-SHA256": d.sha256 or "", "X-Content-Type-Options": "nosniff",
               "Cache-Control": "no-store"}
    return Response(content=data, media_type="application/octet-stream", headers=headers)


@router.post("/evidence/{evidence_id}/verify")
def verify_evidence(evidence_id: str, user: User = Depends(require_permission("evidence.verify")),
                    db: Session = Depends(get_db)):
    return ok(service.verify(db, user, evidence_id))
