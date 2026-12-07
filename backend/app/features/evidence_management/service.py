import hashlib
import io
import re
import unicodedata
from urllib.parse import quote
from datetime import date

from sqlalchemy import func, select
from sqlalchemy.orm import Session, aliased, defer

from app.core import config
from app.core.errors import ApiError
from app.core.rbac import can
from app.features.auth.models import User
from app.features.evidence_management import storage
from app.features.evidence_management.models import EvidenceDocument
from app.features.ledger import service as ledger
from app.features.project_management.models import Project
from app.features.project_management.service import visibility_clause
from app.shared.base import new_id, row_dict, utcnow

EXT_MIME = {
    ".pdf": "application/pdf", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".csv": "text/csv",
    ".txt": "text/plain",
}
ACCEPTED_CLIENT_MIME = {
    ".pdf": {"application/pdf"}, ".png": {"image/png"}, ".jpg": {"image/jpeg", "image/pjpeg"},
    ".jpeg": {"image/jpeg", "image/pjpeg"},
    ".xlsx": {EXT_MIME[".xlsx"], "application/zip"}, ".csv": {"text/csv", "application/vnd.ms-excel", "text/plain"},
    ".txt": {"text/plain"},
}
MAGIC = {".pdf": [b"%PDF-"], ".png": [b"\x89PNG\r\n\x1a\n"], ".jpg": [b"\xff\xd8\xff"], ".jpeg": [b"\xff\xd8\xff"],
         ".xlsx": [b"PK\x03\x04"]}
MAX_EXTRACT_CHARS = 20000
FIELDS = ["id", "project_id", "investigation_id", "document_type", "original_filename", "mime_type", "file_size",
          "sha256", "storage_backend", "uploaded_by", "uploaded_at", "version", "source_description", "document_date",
          "is_reference_only", "last_verified_at", "last_verify_status", "is_synthetic",
          "document_group_id", "is_current", "supersedes_id", "change_note"]
MAX_CHANGE_NOTE = 500
INTEGRITY_NOTE = "Byte equality only; this does not prove the document is truthful or authentic."


def to_dict(d: EvidenceDocument, version_count: int | None = None) -> dict:
    return {**row_dict(d, FIELDS), "hash_algorithm": "SHA-256",
            "has_file": (not d.is_reference_only) and bool(d.storage_key),
            "version_count": version_count if version_count is not None else d.version}


def _version_count_col():
    """Correlated count of ACTIVE versions in the row's group, selected in the same query as the rows."""
    g = aliased(EvidenceDocument)
    return (select(func.count(g.id)).where(g.document_group_id == EvidenceDocument.document_group_id,
                                           g.record_status == "ACTIVE")
            .correlate(EvidenceDocument).scalar_subquery().label("version_count"))


def version_counts(db: Session, group_ids) -> dict[str, int]:
    """Number of ACTIVE versions per document group (one grouped query)."""
    group_ids = list({g for g in group_ids if g})
    if not group_ids:
        return {}
    return dict(db.execute(select(EvidenceDocument.document_group_id, func.count(EvidenceDocument.id))
                           .where(EvidenceDocument.document_group_id.in_(group_ids),
                                  EvidenceDocument.record_status == "ACTIVE")
                           .group_by(EvidenceDocument.document_group_id)).all())


def _scope(db: Session, user: User):
    clauses = [visibility_clause(db, user), EvidenceDocument.record_status == "ACTIVE"]
    if not can(user.role, "investigation.view"):
        clauses.append(EvidenceDocument.investigation_id.is_(None))
    return clauses


def _base(db: Session, user: User):
    return select(EvidenceDocument).join(Project, Project.id == EvidenceDocument.project_id).where(*_scope(db, user))


def get_visible(db: Session, user: User, evidence_id: str) -> EvidenceDocument:
    d = db.scalar(_base(db, user).options(defer(EvidenceDocument.extracted_text))
                  .where(EvidenceDocument.id == evidence_id))
    if d is None:
        raise ApiError(404, "NOT_FOUND", "Evidence not found.")
    return d


def visible_evidence_ids(db: Session, user: User, ids: list[str]) -> set[str]:
    if not ids:
        return set()
    return set(db.scalars(_base(db, user).where(EvidenceDocument.id.in_(ids)).with_only_columns(EvidenceDocument.id)).all())


def list_evidence(db: Session, user: User, filters: dict, offset: int, limit: int):
    q = _base(db, user)
    if filters.get("project_id"):
        q = q.where(EvidenceDocument.project_id == filters["project_id"])
    if filters.get("investigation_id"):
        q = q.where(EvidenceDocument.investigation_id == filters["investigation_id"])
    if not filters.get("include_history"):
        q = q.where(EvidenceDocument.is_current.is_(True))
    total = db.scalar(q.with_only_columns(func.count(EvidenceDocument.id), maintain_column_froms=True))
    rows = db.execute(q.add_columns(_version_count_col())
                      .options(defer(EvidenceDocument.extracted_text))  # up to 20k chars/row, never listed
                      .order_by(EvidenceDocument.uploaded_at.desc()).offset(offset).limit(limit)).all()
    return [to_dict(d, n) for d, n in rows], total


def list_for_investigation(db: Session, user: User, inv) -> list[dict]:
    from sqlalchemy import or_
    rows = db.execute(_base(db, user).add_columns(_version_count_col()).where(or_(EvidenceDocument.investigation_id == inv.id,
                                                (EvidenceDocument.project_id == inv.project_id)
                                                & EvidenceDocument.investigation_id.is_(None)))
                      .where(EvidenceDocument.is_current.is_(True))
                      .options(defer(EvidenceDocument.extracted_text))
                      .order_by(EvidenceDocument.uploaded_at)).all()
    return [to_dict(d, n) for d, n in rows]


def _ext(filename: str) -> str:
    name = (filename or "").rsplit("/", 1)[-1].rsplit("\\", 1)[-1]
    return ("." + name.rsplit(".", 1)[-1].lower()) if "." in name else ""


def validate_file(filename: str, client_mime: str | None, data: bytes) -> str:
    ext = _ext(filename)
    if ext not in EXT_MIME:
        raise ApiError(422, "UNSUPPORTED_FILE_TYPE", "Allowed types: PDF, PNG, JPG/JPEG, XLSX, CSV, TXT.")
    if not data:
        raise ApiError(422, "VALIDATION_ERROR", "The uploaded file is empty.")
    if len(data) > config.MAX_UPLOAD_BYTES:
        raise ApiError(413, "FILE_TOO_LARGE", f"The file exceeds the {config.MAX_UPLOAD_BYTES // (1024 * 1024)} MB limit.")
    mime = (client_mime or "").split(";")[0].strip().lower()
    if mime and mime != "application/octet-stream" and mime not in ACCEPTED_CLIENT_MIME[ext]:
        raise ApiError(422, "UNSUPPORTED_FILE_TYPE", f"Declared content type {mime} does not match {ext}.")
    if ext in MAGIC and not any(data.startswith(m) for m in MAGIC[ext]):
        raise ApiError(422, "UNSUPPORTED_FILE_TYPE", f"File content does not match the {ext} format.")
    if ext in (".csv", ".txt") and b"\x00" in data[:4096]:
        raise ApiError(422, "UNSUPPORTED_FILE_TYPE", "Text files must not contain binary content.")
    return ext


def extract_text(ext: str, data: bytes) -> str | None:
    try:
        if ext in (".txt", ".csv"):
            return data.decode("utf-8", errors="replace")[:MAX_EXTRACT_CHARS]
        if ext == ".pdf":
            try:
                from pypdf import PdfReader
            except ImportError:
                return None
            out = []
            for page in PdfReader(io.BytesIO(data)).pages[:30]:
                out.append(page.extract_text() or "")
                if sum(map(len, out)) >= MAX_EXTRACT_CHARS:
                    break
            return "\n".join(out)[:MAX_EXTRACT_CHARS] or None
    except Exception:
        return None
    return None


def _resolve_target(db: Session, user: User, project_id: str | None, investigation_id: str | None) -> tuple[Project, str | None]:
    from app.features.investigation.service import get_visible as get_investigation
    if not project_id and not investigation_id:
        raise ApiError(422, "VALIDATION_ERROR", "Provide project_id or investigation_id.")
    inv = None
    if investigation_id:
        if not can(user.role, "investigation.view"):
            raise ApiError(404, "NOT_FOUND", "Investigation not found.")
        inv = get_investigation(db, user, investigation_id)
        if inv.investigation_status.value == "CLOSED":
            raise ApiError(409, "INVALID_STATE_TRANSITION", "This investigation is closed; evidence cannot be added.")
        if project_id and project_id != inv.project_id:
            raise ApiError(422, "VALIDATION_ERROR", "investigation_id belongs to a different project.")
    pid = project_id or inv.project_id
    project = db.scalar(select(Project).where(Project.id == pid, Project.record_status == "ACTIVE",
                                              visibility_clause(db, user)))
    if project is None:
        raise ApiError(404, "NOT_FOUND", "Project not found.")
    return project, inv.id if inv else None


_BIDI = {chr(c) for c in (0x200E, 0x200F, 0x202A, 0x202B, 0x202C, 0x202D, 0x202E, 0x2066, 0x2067, 0x2068, 0x2069)}
_BAD_CHARS = set('"\'`<>:|?*;%')


def sanitize_filename(filename: str | None, max_len: int = 200) -> str:
    """Display-safe original filename: basename only, no control/bidi/line-separator characters, quotes, path
    separators or '..' runs; length-capped with the extension kept. Never empty."""
    name = (filename or "").rsplit("/", 1)[-1].rsplit("\\", 1)[-1]
    out = []
    for c in name:
        if unicodedata.category(c) in ("Cc", "Zl", "Zp") or c in _BIDI or c == chr(0x7F):
            continue
        out.append("_" if c in _BAD_CHARS else c)
    name = re.sub(r"\.{2,}", ".", "".join(out)).strip(" .")
    if len(name) > max_len:
        stem, dot, ext = name.rpartition(".")
        if dot and 0 < len(ext) <= 10:
            name = stem[:max_len - len(ext) - 1] + "." + ext
        else:
            name = name[:max_len]
    return name or "upload"



def content_disposition(filename: str | None) -> str:
    """RFC 6266 / 5987 attachment header; the value is sanitised again so legacy stored names are safe too."""
    name = sanitize_filename(filename)
    ascii_name = "".join(c if c.isascii() and c.isprintable() and c != "%" else "_" for c in name) or "evidence"
    return f"attachment; filename=\"{ascii_name}\"; filename*=UTF-8''{quote(name, safe='')}"


def upload(db: Session, user: User, *, filename: str, client_mime: str | None, data: bytes, document_type: str,
           project_id: str | None, investigation_id: str | None, source_description: str | None,
           document_date: date | None) -> dict:
    project, inv_id = _resolve_target(db, user, project_id, investigation_id)
    ext = validate_file(filename, client_mime, data)
    digest = hashlib.sha256(data).hexdigest()
    store = storage.default_store()
    eid = new_id("evd")
    key = storage.object_key(eid, 1)
    store.put(key, data)
    safe_name = sanitize_filename(filename)
    d = EvidenceDocument(id=eid, project_id=project.id, investigation_id=inv_id, document_type=document_type.strip(),
                         original_filename=safe_name, storage_key=key, mime_type=EXT_MIME[ext], file_size=len(data),
                         sha256=digest, uploaded_by=user.id, uploaded_at=utcnow(), version=1,
                         source_description=source_description, document_date=document_date, is_reference_only=False,
                         storage_backend=store.backend, extracted_text=extract_text(ext, data),
                         is_synthetic=project.is_synthetic)
    try:
        d.document_group_id = d.id  # first version: the group id is the document's own id
        db.add(d)
        db.flush()
        ledger.record(db, user.id, "EVIDENCE_UPLOADED", "evidence", d.id,
                      {"project_id": project.id, "investigation_id": inv_id, "sha256": digest, "file_size": len(data),
                       "mime_type": d.mime_type, "original_filename": safe_name, "storage_backend": store.backend.value},
                      project.district_id)
        db.commit()
    except Exception:
        db.rollback()
        store.delete(key)
        raise
    return to_dict(d, 1)


def _district(db: Session, d: EvidenceDocument) -> str | None:
    return db.scalar(select(Project.district_id).where(Project.id == d.project_id))


def download(db: Session, user: User, evidence_id: str) -> tuple[EvidenceDocument, bytes]:
    d = get_visible(db, user, evidence_id)
    if d.is_reference_only or not d.storage_key:
        raise ApiError(422, "VALIDATION_ERROR", "This record is reference-only; no file has been uploaded.")
    data = storage.store_for(d.storage_backend).get(d.storage_key)
    if data is None:
        raise ApiError(404, "NOT_FOUND", "The stored file is missing.")
    ledger.record(db, user.id, "EVIDENCE_DOWNLOADED", "evidence", d.id, {"sha256": d.sha256}, _district(db, d))
    db.commit()
    return d, data


def verify(db: Session, user: User, evidence_id: str) -> dict:
    d = get_visible(db, user, evidence_id)
    data = None
    if not d.is_reference_only and d.storage_key:
        data = storage.store_for(d.storage_backend).get(d.storage_key)
    computed = hashlib.sha256(data).hexdigest() if data is not None else None
    status = "MISSING" if computed is None else ("MATCH" if computed == d.sha256 else "MISMATCH")
    now = utcnow()
    d.last_verified_at, d.last_verify_status = now, status
    ledger.record(db, user.id, "EVIDENCE_HASH_VERIFIED", "evidence", d.id,
                  {"status": status, "recorded_sha256": d.sha256, "computed_sha256": computed}, _district(db, d))
    db.commit()
    return {"evidence_id": d.id, "status": status, "recorded_sha256": d.sha256, "computed_sha256": computed,
            "verified_at": now.isoformat(), "note": INTEGRITY_NOTE}


def _lock_current(db: Session, group_id: str) -> EvidenceDocument:
    """Row-lock the group's current version (SELECT ... FOR UPDATE) so concurrent uploads serialise. A waiter whose
    row was superseded in the meantime re-reads and locks the new current row."""
    for _ in range(3):
        cur = db.scalar(select(EvidenceDocument).options(defer(EvidenceDocument.extracted_text))
                        .where(EvidenceDocument.document_group_id == group_id, EvidenceDocument.is_current.is_(True))
                        .with_for_update())
        if cur is not None:
            return cur
    raise ApiError(409, "INVALID_STATE_TRANSITION", "The document changed while uploading; please retry.")


def upload_version(db: Session, user: User, evidence_id: str, *, filename: str, client_mime: str | None,
                   data: bytes, change_note: str | None) -> dict:
    """Add an immutable new version on top of the group's current version (atomic flag flip + one audit event)."""
    from sqlalchemy.exc import IntegrityError
    from app.features.investigation.models import Investigation
    from app.shared.enums import InvestigationStatus
    anchor = get_visible(db, user, evidence_id)  # 404 when not visible (scope, IA on case evidence, ...)
    note = (change_note or "").strip() or None
    if note and len(note) > MAX_CHANGE_NOTE:
        raise ApiError(422, "VALIDATION_ERROR", f"change_note must be at most {MAX_CHANGE_NOTE} characters.",
                       [{"field": "change_note", "message": f"At most {MAX_CHANGE_NOTE} characters."}])
    ext = validate_file(filename, client_mime, data)
    digest = hashlib.sha256(data).hexdigest()
    cur = _lock_current(db, anchor.document_group_id)
    if cur.record_status != "ACTIVE":
        raise ApiError(404, "NOT_FOUND", "Evidence not found.")
    if cur.investigation_id:
        inv = db.get(Investigation, cur.investigation_id)
        if inv is not None and inv.investigation_status == InvestigationStatus.CLOSED:
            raise ApiError(409, "INVALID_STATE_TRANSITION", "The investigation is closed; evidence cannot be changed.")
    if cur.sha256 and cur.sha256 == digest:
        raise ApiError(409, "INVALID_STATE_TRANSITION", "The file is identical to the current version.")
    store = storage.default_store()
    new_version = cur.version + 1
    nid = new_id("evd")
    key = storage.object_key(nid, new_version)
    store.put(key, data)
    safe_name = sanitize_filename(filename)
    prev_hash, prev_version, prev_id = cur.sha256, cur.version, cur.id
    district_id = _district(db, cur)
    try:
        cur.is_current = False
        db.flush()  # clear the old flag before inserting the new current row (partial unique index)
        d = EvidenceDocument(
            id=nid, document_group_id=cur.document_group_id, supersedes_id=prev_id, is_current=True,
            project_id=cur.project_id, investigation_id=cur.investigation_id, document_type=cur.document_type,
            original_filename=safe_name, storage_key=key, mime_type=EXT_MIME[ext], file_size=len(data), sha256=digest,
            uploaded_by=user.id, uploaded_at=utcnow(), version=new_version, source_description=cur.source_description,
            document_date=cur.document_date, is_reference_only=False, storage_backend=store.backend,
            extracted_text=extract_text(ext, data), is_synthetic=cur.is_synthetic, change_note=note,
            last_verified_at=None, last_verify_status=None)
        db.add(d)
        db.flush()
        ledger.record(db, user.id, "EVIDENCE_VERSION_UPLOADED", "evidence", d.id,
                      {"group_id": d.document_group_id, "from_version": prev_version, "to_version": new_version,
                       "sha256_prev": prev_hash, "sha256_new": digest, "change_note": note}, district_id)
        db.commit()
    except IntegrityError:
        db.rollback()
        store.delete(key)
        raise ApiError(409, "INVALID_STATE_TRANSITION", "Another version was uploaded at the same time; please retry.")
    except Exception:
        db.rollback()
        store.delete(key)
        raise
    return to_dict(d, new_version)


VERSION_FIELDS = ["id", "document_group_id", "supersedes_id", "version", "is_current", "sha256", "file_size",
                  "mime_type", "original_filename", "uploaded_at", "change_note", "last_verify_status",
                  "last_verified_at", "is_reference_only"]


def list_versions(db: Session, user: User, evidence_id: str) -> list[dict]:
    """All versions of the document group, newest first (same visibility rule as the evidence list)."""
    anchor = get_visible(db, user, evidence_id)
    rows = db.scalars(_base(db, user).options(defer(EvidenceDocument.extracted_text))
                      .where(EvidenceDocument.document_group_id == anchor.document_group_id)
                      .order_by(EvidenceDocument.version.desc())).all()
    uploader_ids = {r.uploaded_by for r in rows if r.uploaded_by}
    names = dict(db.execute(select(User.id, User.display_name).where(User.id.in_(uploader_ids))).all()) if uploader_ids else {}
    return [{**row_dict(r, VERSION_FIELDS),
             "uploaded_by": {"id": r.uploaded_by, "display_name": names.get(r.uploaded_by)} if r.uploaded_by else None,
             "has_file": (not r.is_reference_only) and bool(r.storage_key)} for r in rows]
