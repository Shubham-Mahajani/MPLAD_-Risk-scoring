from datetime import date, datetime

from sqlalchemy import BigInteger, Boolean, CheckConstraint, Date, DateTime, ForeignKey, Index, Integer, String, Text, desc, text, true, UniqueConstraint
from sqlalchemy import event
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base
from app.shared.base import new_id, utcnow
from app.shared.enums import StorageBackend, db_enum


class EvidenceDocument(Base):
    __tablename__ = "evidence_documents"
    __table_args__ = (
        CheckConstraint("version >= 1", name="ck_evidence_version"),
        UniqueConstraint("document_group_id", "version", name="uq_evidence_group_version"),
        # backstop: at most one current version per logical document
        Index("uq_evidence_group_current", "document_group_id", unique=True,
              postgresql_where=text("is_current"), sqlite_where=text("is_current")),
        Index("ix_evidence_group", "document_group_id", desc("version")),
    )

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
    # versioning: a logical document (group) has many immutable versions; exactly one is_current
    document_group_id: Mapped[str] = mapped_column(String(40))  # set by the before_insert hook below when None
    is_current: Mapped[bool] = mapped_column(Boolean, default=True, server_default=true())
    supersedes_id: Mapped[str | None] = mapped_column(
        ForeignKey("evidence_documents.id", name="fk_evidence_supersedes_id"))
    change_note: Mapped[str | None] = mapped_column(Text)


@event.listens_for(EvidenceDocument, "before_insert")
def _default_group_and_current(_mapper, _connection, target: "EvidenceDocument") -> None:
    """A document created without a group is its own group (first version) and current."""
    if target.id is None:
        target.id = new_id("evd")
    if target.document_group_id is None:
        target.document_group_id = target.id
    if target.is_current is None:
        target.is_current = True
