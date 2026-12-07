from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (Boolean, CheckConstraint, Date, DateTime, ForeignKey, Index, Integer, Numeric, String, Text,
                        UniqueConstraint, text)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base
from app.shared.base import new_id, utcnow
from app.shared.enums import AssignmentStatus, JurisdictionType, ProjectStatus, db_enum


class Jurisdiction(Base):
    __tablename__ = "jurisdictions"
    __table_args__ = (UniqueConstraint("jurisdiction_type", "name", "parent_jurisdiction_id", name="uq_jurisdiction_name"),)

    id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("jur"))
    name: Mapped[str] = mapped_column(String(200))
    jurisdiction_type: Mapped[JurisdictionType] = mapped_column(db_enum(JurisdictionType, "jurisdiction_type"))
    district_code: Mapped[str | None] = mapped_column(String(40))
    state_code: Mapped[str | None] = mapped_column(String(40))
    parent_jurisdiction_id: Mapped[str | None] = mapped_column(ForeignKey("jurisdictions.id"))
    is_synthetic: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    parent: Mapped["Jurisdiction | None"] = relationship(remote_side=[id])


class ImplementingAgency(Base):
    __tablename__ = "implementing_agencies"

    id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("ia"))
    source_agency_id: Mapped[str | None] = mapped_column(String(100), unique=True)
    name: Mapped[str] = mapped_column(String(300))
    agency_type: Mapped[str | None] = mapped_column(String(100))
    district_id: Mapped[str | None] = mapped_column(ForeignKey("jurisdictions.id"))
    registration_reference: Mapped[str | None] = mapped_column(String(200))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    is_synthetic: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Contractor(Base):
    __tablename__ = "contractors"

    id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("ctr"))
    source_contractor_id: Mapped[str] = mapped_column(String(100), unique=True)
    name: Mapped[str] = mapped_column(String(300))
    registration_reference: Mapped[str | None] = mapped_column(String(200))
    address_or_region: Mapped[str | None] = mapped_column(String(300))
    ingestion_batch_id: Mapped[str | None] = mapped_column(ForeignKey("ingestion_batches.id"))
    is_synthetic: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Project(Base):
    __tablename__ = "projects"
    __table_args__ = (
        UniqueConstraint("source_namespace", "source_project_id", name="uq_project_source"),
        CheckConstraint("sanctioned_amount IS NULL OR sanctioned_amount >= 0", name="ck_project_sanctioned_nonneg"),
        CheckConstraint("estimated_amount IS NULL OR estimated_amount >= 0", name="ck_project_estimated_nonneg"),
        CheckConstraint("quantity IS NULL OR quantity >= 0", name="ck_project_quantity_nonneg"),
        CheckConstraint("latitude IS NULL OR (latitude BETWEEN -90 AND 90)", name="ck_project_latitude"),
        CheckConstraint("longitude IS NULL OR (longitude BETWEEN -180 AND 180)", name="ck_project_longitude"),
        CheckConstraint("expected_end_date IS NULL OR start_date IS NULL OR expected_end_date >= start_date",
                        name="ck_project_dates"),
    )

    id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("prj"))
    source_namespace: Mapped[str] = mapped_column(String(60))
    source_project_id: Mapped[str] = mapped_column(String(100))
    title: Mapped[str] = mapped_column(String(500))
    description: Mapped[str | None] = mapped_column(Text)
    category: Mapped[str | None] = mapped_column(String(200))
    district_id: Mapped[str] = mapped_column(ForeignKey("jurisdictions.id"), index=True)
    location_name: Mapped[str | None] = mapped_column(String(300))
    latitude: Mapped[Decimal | None] = mapped_column(Numeric(9, 6))
    longitude: Mapped[Decimal | None] = mapped_column(Numeric(9, 6))
    sanctioned_amount: Mapped[Decimal | None] = mapped_column(Numeric(16, 2))
    estimated_amount: Mapped[Decimal | None] = mapped_column(Numeric(16, 2))
    quantity: Mapped[Decimal | None] = mapped_column(Numeric(16, 3))
    unit_of_measure: Mapped[str | None] = mapped_column(String(40))
    specifications: Mapped[dict | None] = mapped_column(JSONB)
    recommended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    sanctioned_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    sanctioned_by_user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"))
    feasibility_notes: Mapped[str | None] = mapped_column(Text)
    sanction_notes: Mapped[str | None] = mapped_column(Text)
    start_date: Mapped[date | None] = mapped_column(Date)
    expected_end_date: Mapped[date | None] = mapped_column(Date)
    project_status: Mapped[ProjectStatus] = mapped_column(db_enum(ProjectStatus, "project_status"))
    implementing_agency_id: Mapped[str | None] = mapped_column(ForeignKey("implementing_agencies.id"))
    ingestion_batch_id: Mapped[str | None] = mapped_column(ForeignKey("ingestion_batches.id"), index=True)
    source_row_reference: Mapped[str | None] = mapped_column(String(100))
    original_values: Mapped[dict | None] = mapped_column(JSONB)
    record_status: Mapped[str] = mapped_column(String(20), default="ACTIVE", server_default="ACTIVE")
    version: Mapped[int] = mapped_column(Integer, default=1, server_default="1")
    is_synthetic: Mapped[bool] = mapped_column(Boolean, default=True)
    created_by_user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

    district: Mapped[Jurisdiction] = relationship()
    implementing_agency: Mapped[ImplementingAgency | None] = relationship()
    ingestion_batch = relationship("IngestionBatch")


class ProjectAssignment(Base):
    __tablename__ = "project_assignments"
    __table_args__ = (
        Index("uq_one_active_assignment", "project_id", unique=True,
              postgresql_where=text("assignment_status = 'ACTIVE'")),
        CheckConstraint("effective_to IS NULL OR effective_to >= effective_from", name="ck_assignment_dates"),
    )

    id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("asg"))
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id"), index=True)
    implementing_agency_id: Mapped[str] = mapped_column(ForeignKey("implementing_agencies.id"), index=True)
    assigned_by_user_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    assigned_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    effective_from: Mapped[date] = mapped_column(Date)
    effective_to: Mapped[date | None] = mapped_column(Date)
    assignment_status: Mapped[AssignmentStatus] = mapped_column(db_enum(AssignmentStatus, "assignment_status"))
    reason: Mapped[str] = mapped_column(Text)

    implementing_agency: Mapped[ImplementingAgency] = relationship()


class Payment(Base):
    __tablename__ = "payments"
    __table_args__ = (CheckConstraint("amount >= 0", name="ck_payment_amount_nonneg"),)

    id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("pay"))
    source_payment_id: Mapped[str] = mapped_column(String(100), unique=True)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id"), index=True)
    contractor_id: Mapped[str | None] = mapped_column(ForeignKey("contractors.id"), index=True)
    invoice_reference: Mapped[str | None] = mapped_column(String(200))
    amount: Mapped[Decimal] = mapped_column(Numeric(16, 2))
    payment_date: Mapped[date] = mapped_column(Date)
    payment_stage: Mapped[str | None] = mapped_column(String(100))
    description: Mapped[str | None] = mapped_column(Text)
    ingestion_batch_id: Mapped[str | None] = mapped_column(ForeignKey("ingestion_batches.id"), index=True)
    source_row_reference: Mapped[str | None] = mapped_column(String(100))
    original_values: Mapped[dict | None] = mapped_column(JSONB)
    record_status: Mapped[str] = mapped_column(String(20), default="ACTIVE", server_default="ACTIVE")
    version: Mapped[int] = mapped_column(Integer, default=1, server_default="1")
    is_synthetic: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    contractor: Mapped[Contractor | None] = relationship()


class ProgressUpdate(Base):
    __tablename__ = "progress_updates"
    __table_args__ = (
        CheckConstraint("reported_physical_progress BETWEEN 0 AND 100", name="ck_progress_range"),
        CheckConstraint("verification_status IN ('UNVERIFIED','VERIFIED','REJECTED')",
                        name="ck_progress_verification_status"),
        CheckConstraint("verified_physical_progress IS NULL OR verified_physical_progress BETWEEN 0 AND 100",
                        name="ck_progress_verified_range"),
        Index("ix_progress_verification_project", "verification_status", "project_id"),
        Index("ix_progress_project_date", "project_id", text("progress_date DESC")),
    )

    id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("prog"))
    source_progress_id: Mapped[str] = mapped_column(String(100), unique=True)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id"), index=True)
    reported_physical_progress: Mapped[Decimal] = mapped_column(Numeric(5, 2))
    progress_date: Mapped[date] = mapped_column(Date)
    milestone: Mapped[str | None] = mapped_column(String(300))
    reported_by_user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"))
    verification_status: Mapped[str] = mapped_column(String(60), default="UNVERIFIED", server_default="UNVERIFIED",
                                                     nullable=False)
    verified_physical_progress: Mapped[Decimal | None] = mapped_column(Numeric(5, 2))
    verified_by_user_id: Mapped[str | None] = mapped_column(
        ForeignKey("users.id", name="fk_progress_verified_by_user_id"))
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    verification_note: Mapped[str | None] = mapped_column(Text)
    evidence_id: Mapped[str | None] = mapped_column(ForeignKey("evidence_documents.id"))
    ingestion_batch_id: Mapped[str | None] = mapped_column(ForeignKey("ingestion_batches.id"), index=True)
    source_row_reference: Mapped[str | None] = mapped_column(String(100))
    original_values: Mapped[dict | None] = mapped_column(JSONB)
    record_status: Mapped[str] = mapped_column(String(20), default="ACTIVE", server_default="ACTIVE")
    version: Mapped[int] = mapped_column(Integer, default=1, server_default="1")
    is_synthetic: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

