from datetime import date
from decimal import Decimal

from pydantic import BaseModel, Field, field_validator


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
