from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Index, Integer, Numeric, String, Text, UniqueConstraint, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base
from app.shared.base import new_id, utcnow


class ScoringConfig(Base):
    __tablename__ = "scoring_configs"

    id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("cfg"))
    version: Mapped[str] = mapped_column(String(40), unique=True)
    weights: Mapped[dict] = mapped_column(JSONB)
    parameters: Mapped[dict] = mapped_column(JSONB)
    bands: Mapped[list] = mapped_column(JSONB)
    min_coverage: Mapped[Decimal] = mapped_column(Numeric(4, 3))
    is_active: Mapped[bool] = mapped_column(Boolean, default=False)
    notes: Mapped[str | None] = mapped_column(Text)
    created_by: Mapped[str | None] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class BenchmarkReference(Base):
    __tablename__ = "benchmark_references"
    __table_args__ = (UniqueConstraint("category", "unit_of_measure", "valid_from", name="uq_benchmark_scope"),)

    id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("bm"))
    category: Mapped[str] = mapped_column(String(200))
    unit_of_measure: Mapped[str] = mapped_column(String(40))
    unit_rate: Mapped[Decimal] = mapped_column(Numeric(16, 2))
    valid_from: Mapped[date] = mapped_column(Date)
    valid_to: Mapped[date | None] = mapped_column(Date)
    source_label: Mapped[str] = mapped_column(String(300))
    is_synthetic: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class RiskAssessment(Base):
    __tablename__ = "risk_assessments"
    __table_args__ = (
        UniqueConstraint("project_id", "assessment_version", name="uq_assessment_version"),
        Index("uq_latest_assessment", "project_id", unique=True, postgresql_where=text("is_latest")),
    )

    id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("ra"))
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id"), index=True)
    assessment_version: Mapped[int] = mapped_column(Integer)
    scoring_config_id: Mapped[str] = mapped_column(ForeignKey("scoring_configs.id"))
    scoring_config_version: Mapped[str] = mapped_column(String(40))
    overall_risk_score: Mapped[Decimal | None] = mapped_column(Numeric(5, 2))
    risk_band: Mapped[str] = mapped_column(String(20))
    coverage_score: Mapped[Decimal] = mapped_column(Numeric(5, 4))
    data_completeness: Mapped[dict] = mapped_column(JSONB)
    input_snapshot_hash: Mapped[str] = mapped_column(String(64))
    status: Mapped[str] = mapped_column(String(30))
    is_latest: Mapped[bool] = mapped_column(Boolean, default=True)
    assessed_by: Mapped[str] = mapped_column(ForeignKey("users.id"))
    assessed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class DetectorResult(Base):
    __tablename__ = "detector_results"
    __table_args__ = (UniqueConstraint("risk_assessment_id", "detector_type", name="uq_detector_per_assessment"),)

    id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("dr"))
    risk_assessment_id: Mapped[str] = mapped_column(ForeignKey("risk_assessments.id"), index=True)
    detector_type: Mapped[str] = mapped_column(String(40))
    detector_version: Mapped[str] = mapped_column(String(20))
    available: Mapped[bool] = mapped_column(Boolean)
    raw_metric: Mapped[dict | None] = mapped_column(JSONB)
    normalised_score: Mapped[Decimal | None] = mapped_column(Numeric(5, 2))
    severity: Mapped[str] = mapped_column(String(20))
    confidence: Mapped[str] = mapped_column(String(20))
    reason: Mapped[str] = mapped_column(Text)
    evidence_refs: Mapped[list] = mapped_column(JSONB)
    calculation_metadata: Mapped[dict] = mapped_column(JSONB)
