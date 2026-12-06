from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload, load_only

from app.core.errors import ApiError
from app.core.rbac import scoped_district_ids
from app.features.auth.models import User
from app.features.investigation.models import Investigation, InvestigationNote, InvestigationStatusHistory
from app.features.ledger import service as ledger
from app.features.project_management.models import Project
from app.features.project_management.service import get_visible_project, visibility_clause
from app.features.risk_analysis.models import RiskAssessment
from app.shared.base import row_dict, utcnow
from app.shared.enums import InvestigationStatus as S, NoteType, Role

TRANSITIONS = {
    S.OPEN: {S.ASSIGNED},
    S.ASSIGNED: {S.UNDER_REVIEW},
    S.UNDER_REVIEW: {S.AWAITING_INFORMATION, S.ESCALATED},
    S.AWAITING_INFORMATION: {S.UNDER_REVIEW},
    S.ESCALATED: {S.UNDER_REVIEW},
    S.CLOSED: set(),
}
INV_FIELDS = ["id", "project_id", "risk_assessment_id", "opened_by_user_id", "assigned_reviewer_id", "title",
              "reason_for_review", "investigation_status", "outcome", "decision_rationale", "follow_up_actions",
              "is_synthetic", "opened_at", "closed_at", "updated_at"]
PROJECT_SUMMARY_FIELDS = ["id", "source_project_id", "title", "category", "district_id", "project_status",
                          "sanctioned_amount", "sanctioned_at", "sanctioned_by_user_id", "feasibility_notes",
                          "sanction_notes", "implementing_agency_id", "version", "is_synthetic", "updated_at"]
NOTE_FIELDS = ["id", "investigation_id", "author_user_id", "note_type", "note_text", "evidence_refs", "created_at"]
HISTORY_FIELDS = ["id", "investigation_id", "from_status", "to_status", "changed_by_user_id", "reason", "changed_at"]


def project_summary(p: Project) -> dict:
    return {**row_dict(p, PROJECT_SUMMARY_FIELDS), "district_name": p.district.name if p.district else None}


def user_ref(u: User | None) -> dict | None:
    return {"id": u.id, "display_name": u.display_name, "email": u.email} if u else None


def get_visible(db: Session, user: User, investigation_id: str, lock: bool = False) -> Investigation:
    q = (select(Investigation).join(Project, Project.id == Investigation.project_id)
         .where(Investigation.id == investigation_id, visibility_clause(db, user)))
    inv = db.scalar(q.with_for_update(of=Investigation) if lock else q)
    if inv is None:
        raise ApiError(404, "NOT_FOUND", "Investigation not found.")
    return inv


def _project_opts() -> list:
    return [joinedload(Project.district), load_only(*(getattr(Project, f) for f in PROJECT_SUMMARY_FIELDS))]


def _compose(inv: Investigation, project: Project | None, reviewer) -> dict:
    data = row_dict(inv, INV_FIELDS)
    data["project"] = project_summary(project)
    data["assigned_reviewer"] = user_ref(reviewer) if inv.assigned_reviewer_id else None
    return data


def to_dict(db: Session, inv: Investigation) -> dict:
    # one query for project+district (eager), reviewer only when assigned (identity-map hit if already loaded)
    project = db.get(Project, inv.project_id, options=_project_opts())
    reviewer = (db.execute(select(User.id, User.display_name, User.email).where(User.id == inv.assigned_reviewer_id))
                .one_or_none() if inv.assigned_reviewer_id else None)  # columns only: skips User's eager relations
    return _compose(inv, project, reviewer)


def allowed_transitions(inv: Investigation) -> list[str]:
    # CLOSED is excluded: change_status rejects it; closing goes through the outcome endpoint.
    return sorted(t.value for t in TRANSITIONS[inv.investigation_status] if t != S.CLOSED)


def notes_for(db: Session, inv_id: str, include_system: bool = True) -> list[dict]:
    q = select(InvestigationNote).where(InvestigationNote.investigation_id == inv_id)
    if not include_system:
        q = q.where(InvestigationNote.note_type != NoteType.SYSTEM_TRANSITION)
    notes = db.scalars(q.order_by(InvestigationNote.created_at)).all()
    authors = {u.id: u for u in db.scalars(select(User).where(User.id.in_({n.author_user_id for n in notes}))).all()}
    return [{**row_dict(n, NOTE_FIELDS), "author": user_ref(authors.get(n.author_user_id))} for n in notes]


def history_for(db: Session, inv_id: str) -> list[dict]:
    rows = db.scalars(select(InvestigationStatusHistory).where(InvestigationStatusHistory.investigation_id == inv_id)
                      .order_by(InvestigationStatusHistory.changed_at)).all()
    return [row_dict(h, HISTORY_FIELDS) for h in rows]


def detail(db: Session, user: User, investigation_id: str) -> dict:
    from app.features.evidence_management.service import list_for_investigation
    from app.features.risk_analysis.service import get_assessment, latest_for_project
    inv = get_visible(db, user, investigation_id)
    data = to_dict(db, inv)
    data["ai_brief_draft"] = inv.ai_brief_draft
    data["notes"] = notes_for(db, inv.id)
    data["status_history"] = history_for(db, inv.id)
    data["evidence"] = list_for_investigation(db, user, inv)
    data["risk_assessment"] = (get_assessment(db, user, inv.risk_assessment_id) if inv.risk_assessment_id
                               else latest_for_project(db, inv.project_id))
    data["allowed_transitions"] = allowed_transitions(inv)
    return data


def list_investigations(db: Session, user: User, filters: dict, offset: int, limit: int):
    clauses = [visibility_clause(db, user)]
    for key in ("investigation_status", "project_id", "assigned_reviewer_id"):
        if filters.get(key):
            clauses.append(getattr(Investigation, key) == filters[key])
    base = select(Investigation).join(Project, Project.id == Investigation.project_id).where(*clauses)
    total = db.scalar(base.with_only_columns(func.count(Investigation.id), maintain_column_froms=True))
    # Page of (investigation, project+district) in ONE query; reviewers in one batched query (was 3 queries per row).
    pairs = db.execute(select(Investigation, Project).join(Project, Project.id == Investigation.project_id)
                       .options(*_project_opts()).where(*clauses)
                       .order_by(Investigation.opened_at.desc()).offset(offset).limit(limit)).unique().all()
    reviewer_ids = {i.assigned_reviewer_id for i, _ in pairs if i.assigned_reviewer_id}
    reviewers = ({u.id: u for u in db.execute(select(User.id, User.display_name, User.email)
                                              .where(User.id.in_(reviewer_ids))).all()} if reviewer_ids else {})
    return [_compose(i, p, reviewers.get(i.assigned_reviewer_id)) for i, p in pairs], total


def _validate_reviewer(db: Session, reviewer_id: str, project: Project) -> User:
    r = db.get(User, reviewer_id)
    if (r is None or not r.is_active or r.role != Role.DISTRICT_AUDITOR
            or project.district_id not in scoped_district_ids(db, [j.id for j in r.jurisdictions])):
        raise ApiError(422, "VALIDATION_ERROR",
                       "Reviewer must be an active District Auditor with scope over the project's district.",
                       [{"field": "assigned_reviewer_id", "message": "Invalid reviewer."}])
    return r


def _transition(db: Session, user: User, inv: Investigation, to: S, reason: str | None) -> None:
    frm = inv.investigation_status
    inv.investigation_status = to
    inv.updated_at = utcnow()
    _log(db, user, inv, frm, to, reason)


def _log(db: Session, user: User, inv: Investigation, frm: S | None, to: S, reason: str | None) -> None:
    db.add(InvestigationStatusHistory(investigation_id=inv.id, from_status=frm.value if frm else None,
                                      to_status=to.value, changed_by_user_id=user.id, reason=reason))
    text = (f"Status changed {frm.value} → {to.value}" if frm else "Investigation opened") + (f": {reason}" if reason and frm else "")
    db.add(InvestigationNote(investigation_id=inv.id, author_user_id=user.id, note_type=NoteType.SYSTEM_TRANSITION,
                             note_text=text, evidence_refs=[]))


def _audit(db: Session, user: User, action: str, inv: Investigation, meta: dict) -> None:
    district = db.scalar(select(Project.district_id).where(Project.id == inv.project_id))
    ledger.record(db, user.id, action, "investigation", inv.id, {"project_id": inv.project_id, **meta}, district)


def create(db: Session, user: User, body) -> dict:
    project = get_visible_project(db, user, body.project_id)
    if project.record_status != "ACTIVE":
        raise ApiError(409, "INVALID_STATE_TRANSITION", "This project record is withdrawn; a case cannot be opened.")
    if body.risk_assessment_id:
        ra = db.get(RiskAssessment, body.risk_assessment_id)
        if ra is None or ra.project_id != project.id:
            raise ApiError(422, "VALIDATION_ERROR", "Risk assessment does not belong to this project.",
                           [{"field": "risk_assessment_id", "message": "Not found for project."}])
    if body.assigned_reviewer_id:
        _validate_reviewer(db, body.assigned_reviewer_id, project)
    inv = Investigation(project_id=project.id, risk_assessment_id=body.risk_assessment_id, opened_by_user_id=user.id,
                        assigned_reviewer_id=body.assigned_reviewer_id, title=body.title.strip(),
                        reason_for_review=body.reason_for_review.strip(), investigation_status=S.OPEN,
                        is_synthetic=project.is_synthetic)
    db.add(inv)
    db.flush()
    _log(db, user, inv, None, S.OPEN, "Investigation opened")
    if body.assigned_reviewer_id:
        _transition(db, user, inv, S.ASSIGNED, "Reviewer assigned at opening")
    db.flush()
    _audit(db, user, "INVESTIGATION_CREATED", inv, {"status": inv.investigation_status.value,
                                                    "risk_assessment_id": inv.risk_assessment_id,
                                                    "assigned_reviewer_id": inv.assigned_reviewer_id})
    db.commit()
    return to_dict(db, inv)


def _not_closed(inv: Investigation) -> None:
    if inv.investigation_status == S.CLOSED:
        raise ApiError(409, "INVALID_STATE_TRANSITION", "This investigation is closed.")


def assign(db: Session, user: User, investigation_id: str, body) -> dict:
    inv = get_visible(db, user, investigation_id, lock=True)
    _not_closed(inv)
    _validate_reviewer(db, body.assigned_reviewer_id, db.get(Project, inv.project_id))
    previous = inv.assigned_reviewer_id
    inv.assigned_reviewer_id = body.assigned_reviewer_id
    inv.updated_at = utcnow()
    if inv.investigation_status == S.OPEN:
        _transition(db, user, inv, S.ASSIGNED, body.reason or "Reviewer assigned")
    else:
        db.add(InvestigationNote(investigation_id=inv.id, author_user_id=user.id, note_type=NoteType.SYSTEM_TRANSITION,
                                 note_text=f"Reviewer reassigned{': ' + body.reason if body.reason else ''}",
                                 evidence_refs=[]))
    db.flush()
    _audit(db, user, "INVESTIGATION_ASSIGNED", inv, {"assigned_reviewer_id": inv.assigned_reviewer_id,
                                                     "previous_reviewer_id": previous, "reason": body.reason})
    db.commit()
    return to_dict(db, inv)


def change_status(db: Session, user: User, investigation_id: str, body) -> dict:
    inv = get_visible(db, user, investigation_id, lock=True)
    frm = inv.investigation_status
    _not_closed(inv)
    if body.to_status == S.CLOSED:
        raise ApiError(409, "INVALID_STATE_TRANSITION", "Close an investigation by recording its outcome.")
    if body.to_status not in TRANSITIONS[frm]:
        raise ApiError(409, "INVALID_STATE_TRANSITION",
                       f"Cannot move an investigation from {frm.value} to {body.to_status.value}.")
    if body.to_status == S.ASSIGNED and not inv.assigned_reviewer_id:
        raise ApiError(422, "VALIDATION_ERROR", "Assign a reviewer before moving to ASSIGNED.")
    _transition(db, user, inv, body.to_status, body.reason.strip())
    db.flush()
    _audit(db, user, "INVESTIGATION_STATUS_CHANGED", inv, {"from": frm.value, "to": body.to_status.value,
                                                           "reason": body.reason.strip()})
    db.commit()
    return to_dict(db, inv)


def add_note(db: Session, user: User, investigation_id: str, body) -> dict:
    from app.features.evidence_management.service import visible_evidence_ids
    inv = get_visible(db, user, investigation_id)
    _not_closed(inv)
    refs = list(dict.fromkeys(body.evidence_refs))
    unknown = set(refs) - visible_evidence_ids(db, user, refs)
    if unknown:
        raise ApiError(422, "VALIDATION_ERROR", "Some evidence references are not permitted evidence.",
                       [{"field": "evidence_refs", "message": f"Unknown evidence: {', '.join(sorted(unknown))}"}])
    n = InvestigationNote(investigation_id=inv.id, author_user_id=user.id, note_type=NoteType(body.note_type),
                          note_text=body.note_text.strip(), evidence_refs=refs)
    db.add(n)
    inv.updated_at = utcnow()
    db.flush()
    _audit(db, user, "INVESTIGATION_NOTE_ADDED", inv, {"note_id": n.id, "note_type": n.note_type.value,
                                                       "evidence_refs": refs})
    db.commit()
    return {**row_dict(n, NOTE_FIELDS), "author": user_ref(user)}


def record_outcome(db: Session, user: User, investigation_id: str, body) -> dict:
    inv = get_visible(db, user, investigation_id, lock=True)
    if inv.investigation_status == S.CLOSED:
        raise ApiError(409, "INVALID_STATE_TRANSITION", "An outcome has already been recorded; the case is closed.")
    rationale = body.decision_rationale.strip()
    if len(rationale) < 10:
        raise ApiError(422, "VALIDATION_ERROR", "Decision rationale is required (at least 10 characters).",
                       [{"field": "decision_rationale", "message": "Too short."}])
    frm = inv.investigation_status
    inv.outcome = body.outcome
    inv.decision_rationale = rationale
    inv.follow_up_actions = (body.follow_up_actions or "").strip() or None
    inv.closed_at = utcnow()
    _transition(db, user, inv, S.CLOSED, f"Outcome recorded: {body.outcome.value}")
    db.flush()
    _audit(db, user, "INVESTIGATION_OUTCOME_RECORDED", inv, {"from": frm.value, "outcome": body.outcome.value,
                                                             "decision_rationale": rationale,
                                                             "follow_up_actions": inv.follow_up_actions})
    db.commit()
    return to_dict(db, inv)
