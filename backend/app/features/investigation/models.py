from datetime import datetime

from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base
from app.shared.base import new_id, utcnow
from app.shared.enums import InvestigationOutcome, InvestigationStatus, NoteType, db_enum


class Investigation(Base):
    __tablename__ = "investigations"
    __table_args__ = (
        CheckConstraint("outcome IS NULL OR (decision_rationale IS NOT NULL AND length(btrim(decision_rationale)) > 0)",
                        name="ck_investigation_outcome_rationale"),
    )

    id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("inv"))
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id"), index=True)
    risk_assessment_id: Mapped[str | None] = mapped_column(ForeignKey("risk_assessments.id"), index=True)
    opened_by_user_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    assigned_reviewer_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), index=True)
    title: Mapped[str] = mapped_column(String(300))
    reason_for_review: Mapped[str] = mapped_column(Text)
    investigation_status: Mapped[InvestigationStatus] = mapped_column(
        db_enum(InvestigationStatus, "investigation_status"), default=InvestigationStatus.OPEN)
    outcome: Mapped[InvestigationOutcome | None] = mapped_column(db_enum(InvestigationOutcome, "investigation_outcome"))
    decision_rationale: Mapped[str | None] = mapped_column(Text)
    follow_up_actions: Mapped[str | None] = mapped_column(Text)
    ai_brief_draft: Mapped[dict | None] = mapped_column(JSONB)
    is_synthetic: Mapped[bool] = mapped_column(Boolean, default=True)
    opened_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class InvestigationNote(Base):
    __tablename__ = "investigation_notes"

    id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("note"))
    investigation_id: Mapped[str] = mapped_column(ForeignKey("investigations.id"), index=True)
    author_user_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    note_type: Mapped[NoteType] = mapped_column(db_enum(NoteType, "note_type"), default=NoteType.REVIEW_NOTE)
    note_text: Mapped[str] = mapped_column(Text)
    evidence_refs: Mapped[list] = mapped_column(JSONB, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class InvestigationStatusHistory(Base):
    __tablename__ = "investigation_status_history"

    id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("ish"))
    investigation_id: Mapped[str] = mapped_column(ForeignKey("investigations.id"), index=True)
    from_status: Mapped[str | None] = mapped_column(String(40))
    to_status: Mapped[str] = mapped_column(String(40))
    changed_by_user_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    reason: Mapped[str | None] = mapped_column(Text)
    changed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
