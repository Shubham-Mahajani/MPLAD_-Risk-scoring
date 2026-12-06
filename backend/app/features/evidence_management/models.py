from datetime import date, datetime

from sqlalchemy import BigInteger, Boolean, CheckConstraint, Date, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base
from app.shared.base import new_id, utcnow
from app.shared.enums import StorageBackend, db_enum


class EvidenceDocument(Base):
    __tablename__ = "evidence_documents"
    __table_args__ = (CheckConstraint("version >= 1", name="ck_evidence_version"),)

    id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("evd"))
    source_document_id: Mapped[str | None] = mapped_column(String(100), unique=True)
    project_id: Mapped[str | None] = mapped_column(ForeignKey("projects.id"), index=True)
    investigation_id: Mapped[str | None] = mapped_column(ForeignKey("investigations.id"), index=True)
    document_type: Mapped[str] = mapped_column(String(100))
    original_filename: Mapped[str] = mapped_column(String(500))
    storage_key: Mapped[str | None] = mapped_column(String(500))
    mime_type: Mapped[str | None] = mapped_column(String(200))
    file_size: Mapped[int | None] = mapped_column(BigInteger)
    sha256: Mapped[str | None] = mapped_column(String(64))
    uploaded_by: Mapped[str | None] = mapped_column(ForeignKey("users.id"))
    uploaded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    version: Mapped[int] = mapped_column(Integer, default=1)
    source_description: Mapped[str | None] = mapped_column(Text)
    document_date: Mapped[date | None] = mapped_column(Date)
    is_reference_only: Mapped[bool] = mapped_column(Boolean, default=True)
    ingestion_batch_id: Mapped[str | None] = mapped_column(ForeignKey("ingestion_batches.id"), index=True)
    source_row_reference: Mapped[str | None] = mapped_column(String(100))
    record_status: Mapped[str] = mapped_column(String(20), default="ACTIVE", server_default="ACTIVE")
    is_synthetic: Mapped[bool] = mapped_column(Boolean, default=True)
    storage_backend: Mapped[StorageBackend | None] = mapped_column(db_enum(StorageBackend, "storage_backend"))
    last_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_verify_status: Mapped[str | None] = mapped_column(String(20))
    extracted_text: Mapped[str | None] = mapped_column(Text)
