from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field, field_validator

from app.shared.enums import ProjectStatus


class RecommendationIn(BaseModel):
    title: str = Field(min_length=3, max_length=500)
    description: str | None = Field(default=None, max_length=5000)
    category: str | None = Field(default=None, max_length=200)
    district_id: str
    location_name: str | None = Field(default=None, max_length=300)
    latitude: Decimal | None = Field(default=None, ge=-90, le=90)
    longitude: Decimal | None = Field(default=None, ge=-180, le=180)
    estimated_amount: Decimal | None = Field(default=None, ge=0, max_digits=16, decimal_places=2)
    quantity: Decimal | None = Field(default=None, ge=0)
    unit_of_measure: str | None = Field(default=None, max_length=40)


class AssignmentIn(BaseModel):
    implementing_agency_id: str
    effective_from: date | None = None
    reason: str = Field(min_length=3, max_length=2000)

    @field_validator("reason")
    @classmethod
    def _not_blank(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("Reason is required.")
        return v


def _require_text(v: str | None) -> str | None:
    if v is not None and not v.strip():
        raise ValueError("A non-blank value is required.")
    return v


class FeasibilityReviewIn(BaseModel):
    decision: Literal["FEASIBLE", "NOT_FEASIBLE"]
    feasibility_notes: str = Field(min_length=3, max_length=5000)
    expected_version: int | None = None

    _notes = field_validator("feasibility_notes")(_require_text)


class SanctionIn(BaseModel):
    decision: Literal["SANCTION", "REJECT"]
    sanctioned_amount: Decimal | None = Field(default=None, ge=0, max_digits=16, decimal_places=2)
    sanctioned_at: datetime | None = None
    sanction_notes: str = Field(min_length=3, max_length=5000)
    expected_version: int | None = None

    _notes = field_validator("sanction_notes")(_require_text)


class ProjectStatusUpdate(BaseModel):
    to_status: ProjectStatus
    reason: str = Field(min_length=3, max_length=2000)
    expected_version: int | None = None

    _reason = field_validator("reason")(_require_text)


class PaymentCreate(BaseModel):
    amount: Decimal = Field(ge=0, max_digits=16, decimal_places=2)
    payment_date: date
    contractor_id: str | None = None
    invoice_reference: str | None = Field(default=None, max_length=200)
    payment_stage: str | None = Field(default=None, max_length=100)
    description: str | None = Field(default=None, max_length=5000)


class ProgressUpdateCreate(BaseModel):
    reported_physical_progress: Decimal = Field(ge=0, le=100, max_digits=5, decimal_places=2)
    progress_date: date
    milestone: str | None = Field(default=None, max_length=300)
    evidence_id: str | None = None


class ProgressVerifyIn(BaseModel):
    decision: Literal["VERIFY", "REJECT"]
    verified_physical_progress: Decimal | None = Field(default=None, ge=0, le=100, max_digits=5, decimal_places=2)
    note: str | None = Field(default=None, max_length=1000)
