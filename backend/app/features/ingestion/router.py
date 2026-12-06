from fastapi import APIRouter, Depends, File, UploadFile
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core import config
from app.core.auth import require_permission
from app.core.db import get_db
from app.core.errors import ApiError
from app.features.auth.models import User
from app.features.ingestion import service
from app.shared.envelopes import Pagination, ok, paged

router = APIRouter(tags=["ingestion"])


@router.post("/ingestion/preview", status_code=201)
async def preview(file: UploadFile = File(...), user: User = Depends(require_permission("ingestion.upload")),
                  db: Session = Depends(get_db)):
    data = await file.read(config.MAX_UPLOAD_BYTES + 1)
    if len(data) > config.MAX_UPLOAD_BYTES:
        raise ApiError(413, "FILE_TOO_LARGE", f"The file exceeds the {config.MAX_UPLOAD_BYTES // (1024 * 1024)} MB limit.")
    return ok(service.preview(db, user, file.filename or "upload", file.content_type, data))


@router.get("/ingestion")
def list_batches(pg: Pagination = Depends(), user: User = Depends(require_permission("ingestion.upload")),
                 db: Session = Depends(get_db)):
    items, total = service.list_batches(db, user, pg.offset, pg.page_size)
    return paged(items, pg.page, pg.page_size, total)


class ConfirmOptions(BaseModel):
    apply_updates: bool = False
    withdraw_missing: bool = False


@router.post("/ingestion/{batch_id}/confirm")
def confirm(batch_id: str, body: ConfirmOptions | None = None,
            user: User = Depends(require_permission("ingestion.upload")), db: Session = Depends(get_db)):
    return ok(service.confirm(db, user, batch_id, (body or ConfirmOptions()).model_dump()))


@router.get("/ingestion/{batch_id}")
def get_batch(batch_id: str, user: User = Depends(require_permission("ingestion.upload")),
              db: Session = Depends(get_db)):
    return ok(service.get_batch(db, user, batch_id))
