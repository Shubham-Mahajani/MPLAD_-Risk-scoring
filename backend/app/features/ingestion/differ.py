"""Classifies validated rows against existing records: new, updated, unchanged, conflicting, potentially removed."""
import hashlib
import json
from datetime import date
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.features.evidence_management.models import EvidenceDocument
from app.features.project_management.models import Contractor, Payment, ProgressUpdate, Project
from app.shared.base import jsonable

NAMESPACE = "WORKBOOK"
ACTIVE = "ACTIVE"
SHEETS = ("projects", "payments", "progress", "documents")
SOURCE_KEY = {"projects": "source_project_id", "payments": "source_payment_id", "progress": "source_progress_id",
              "documents": "source_document_id"}
MODEL = {"projects": Project, "payments": Payment, "progress": ProgressUpdate, "documents": EvidenceDocument}
UPDATABLE = {
    "projects": ["title", "description", "category", "location_name", "sanctioned_amount", "estimated_amount", "quantity",
                 "unit_of_measure", "project_status", "latitude", "longitude", "start_date", "expected_end_date",
                 "specifications"],
    "payments": ["amount", "payment_date", "contractor_id", "payment_stage", "invoice_reference", "description"],
    "progress": ["reported_physical_progress", "progress_date", "milestone", "verification_status"],
    "documents": ["document_type", "original_filename", "document_date", "source_description"],
}
CATEGORIES = ("new", "updated", "unchanged", "conflicting", "removed")


def _norm(v):
    if hasattr(v, "value") and not isinstance(v, (str, int, float, Decimal, date)):
        v = v.value
    if isinstance(v, (int, float, Decimal)) and not isinstance(v, bool):
        return Decimal(str(v)).normalize()
    if isinstance(v, str):
        v = v.strip()
        return v or None
    if v == {}:
        return None
    return v


def _incoming(sheet: str, rec: dict, contractor_ids: dict) -> dict:
    if sheet == "payments":
        src = rec["source_contractor_id"]
        return {**rec, "contractor_id": contractor_ids.get(src, f"NEW:{src}") if src else None}
    if sheet == "documents":
        return {**rec, "source_description": rec["description"]}
    return rec


def _current_versions(db: Session, by_source: dict) -> None:
    """Documents are version groups: diff against the group's CURRENT version (the imported row is version 1 and
    carries the source id; uploaded versions have none)."""
    groups = {o.document_group_id: src for src, o in by_source.items()}
    if not groups:
        return
    for cur in db.scalars(select(EvidenceDocument).where(EvidenceDocument.document_group_id.in_(list(groups)),
                                                         EvidenceDocument.is_current.is_(True))).all():
        by_source[groups[cur.document_group_id]] = cur


def _changes(sheet: str, obj, incoming: dict) -> list:
    out = []
    for f in UPDATABLE[sheet]:
        # The filename of an uploaded version is file-derived; the sheet never overrides it.
        if sheet == "documents" and f == "original_filename" and (obj.version or 1) > 1:
            continue
        # An authority's decision is never overwritten by an import.
        if sheet == "progress" and f == "verification_status" and getattr(obj, "verified_by_user_id", None):
            continue
        cur, new = _norm(getattr(obj, f)), _norm(incoming.get(f))
        if cur != new:
            out.append({"field": f, "current": jsonable(getattr(obj, f)), "incoming": jsonable(incoming.get(f))})
    return out


def _project_source_of(db: Session, project_ids: set) -> dict:
    if not project_ids:
        return {}
    return dict(db.execute(select(Project.id, Project.source_project_id).where(Project.id.in_(project_ids))).all())


def build(db: Session, accepted: dict, file_ids: dict, allowed_districts: set) -> dict:
    """Returns {sheet: {category: [entries]}} where entries carry source_id, record and changes/reason."""
    diff = {s: {c: [] for c in CATEGORIES} for s in SHEETS}
    contractor_ids = dict(db.execute(select(Contractor.source_contractor_id, Contractor.id)).all())
    existing = {}
    for sheet in SHEETS:
        model, key = MODEL[sheet], SOURCE_KEY[sheet]
        ids = [r[key] for r in accepted[sheet]]
        q = select(model).where(getattr(model, key).in_(ids)) if ids else None
        if q is not None and sheet == "projects":
            q = q.where(Project.source_namespace == NAMESPACE)
        existing[sheet] = {getattr(o, key): o for o in db.scalars(q).all()} if q is not None else {}
        if sheet == "documents":
            _current_versions(db, existing[sheet])
    child_projects = _project_source_of(db, {o.project_id for s in ("payments", "progress", "documents")
                                             for o in existing[s].values()})
    for sheet in SHEETS:
        key = SOURCE_KEY[sheet]
        for rec in accepted[sheet]:
            obj = existing[sheet].get(rec[key])
            entry = {"source_id": rec[key], "row": rec["row"]}
            if obj is None:
                diff[sheet]["new"].append({**entry, "record": rec})
                continue
            entry["entity_id"] = obj.id
            reason = None
            if obj.record_status != ACTIVE:
                reason = "The existing record is withdrawn; re-activation is not supported by import."
            elif sheet == "projects" and (obj.district_id not in allowed_districts or obj.district_id != rec["district_id"]):
                reason = "The existing project is in a different district or outside your scope; district changes are not applied by import."
            elif sheet != "projects" and child_projects.get(obj.project_id) != rec["source_project_id"]:
                reason = f"The existing record belongs to project {child_projects.get(obj.project_id)}; links cannot be moved by import."
            if reason:
                diff[sheet]["conflicting"].append({**entry, "reason": reason})
                continue
            changes = _changes(sheet, obj, _incoming(sheet, rec, contractor_ids))
            if sheet == "progress" and obj.verified_by_user_id:
                # decided by an authority: an import never changes any field of the row
                if changes:
                    diff[sheet]["conflicting"].append({**entry, "reason": (
                        "Decided by an authority (" + obj.verification_status + "); an import cannot change "
                        "fields of a decided progress update: " + ", ".join(c["field"] for c in changes) + ".")})
                else:
                    diff[sheet]["unchanged"].append(entry)
                continue
            target = "updated" if changes else "unchanged"
            diff[sheet][target].append({**entry, "record": rec, "changes": changes} if changes else entry)
    _removed(db, diff, accepted, file_ids, allowed_districts)
    return diff


def _removed(db: Session, diff: dict, accepted: dict, file_ids: dict, allowed_districts: set) -> None:
    file_projects = file_ids.get("projects", set())
    districts = {r["district_id"] for r in accepted["projects"]} & allowed_districts
    if districts:
        rows = db.scalars(select(Project).where(Project.source_namespace == NAMESPACE, Project.record_status == ACTIVE,
                                                Project.district_id.in_(districts),
                                                Project.source_project_id.not_in(file_projects or {""}))).all()
        diff["projects"]["removed"] = [{"source_id": p.source_project_id, "entity_id": p.id, "title": p.title} for p in rows]
    in_file = db.execute(select(Project.id, Project.source_project_id).where(
        Project.source_namespace == NAMESPACE, Project.source_project_id.in_(file_projects or {""}),
        Project.district_id.in_(allowed_districts or {""}))).all()
    project_src = dict(in_file)
    for sheet in ("payments", "progress", "documents"):
        if sheet not in file_ids or not project_src:
            continue
        model, key = MODEL[sheet], SOURCE_KEY[sheet]
        rows = db.scalars(select(model).where(model.project_id.in_(project_src.keys()), model.record_status == ACTIVE,
                                              getattr(model, key).not_in(file_ids[sheet] or {""}))).all()
        diff[sheet]["removed"] = [{"source_id": getattr(o, key), "entity_id": o.id,
                                   "project_source_id": project_src[o.project_id]} for o in rows]


def summary(diff: dict) -> dict:
    return {s: {c: len(diff[s][c]) for c in CATEGORIES} for s in SHEETS}


def public_view(diff: dict, limit: int = 200) -> dict:
    """Preview payload: drop full records, keep identifiers, field changes and reasons."""
    return {s: {c: [{k: v for k, v in e.items() if k != "record"} for e in diff[s][c][:limit]] for c in CATEGORIES}
            for s in SHEETS}


def fingerprint(diff: dict) -> str:
    view = {s: {c: sorted(json.dumps(e, sort_keys=True, default=jsonable) for e in
                          [{k: v for k, v in x.items() if k not in ("record", "row")} for x in diff[s][c]])
                for c in CATEGORIES} for s in SHEETS}
    return hashlib.sha256(json.dumps(view, sort_keys=True).encode()).hexdigest()
