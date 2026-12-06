from typing import Literal

from pydantic import BaseModel, Field

from app.shared.enums import InvestigationOutcome, InvestigationStatus


class InvestigationCreate(BaseModel):
    project_id: str
    risk_assessment_id: str | None = None
    title: str = Field(min_length=3, max_length=300)
    reason_for_review: str = Field(min_length=3)
    assigned_reviewer_id: str | None = None


class InvestigationAssignIn(BaseModel):
    assigned_reviewer_id: str
    reason: str | None = None


class InvestigationStatusUpdate(BaseModel):
    to_status: InvestigationStatus
    reason: str = Field(min_length=3)


class InvestigationNoteCreate(BaseModel):
    note_type: Literal["REVIEW_NOTE", "INFORMATION_REQUEST", "INFORMATION_RESPONSE", "ESCALATION_NOTE"]
    note_text: str = Field(min_length=1, max_length=10000)
    evidence_refs: list[str] = Field(default_factory=list, max_length=50)


class InvestigationOutcomeIn(BaseModel):
    outcome: InvestigationOutcome
    decision_rationale: str = Field(min_length=10)
    follow_up_actions: str | None = None
