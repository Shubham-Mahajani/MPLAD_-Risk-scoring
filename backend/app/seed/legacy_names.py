"""Rename legacy synthetic place/state/org names inside MUTABLE database text (used by scripts/migrate_legacy_names.py).

Never touches audit_events, record_versions history, ingestion_batches.validation_summary or projects.original_values.
users.email is only listed (renaming needs Clerk coordination). Stored file names on disk are only reported.
"""
import json
import re

from sqlalchemy import select, text

from app.features.auth.models import User
from app.features.evidence_management.models import EvidenceDocument
from app.features.ingestion.models import IngestionBatch, RecordVersion
from app.features.investigation.models import Investigation, InvestigationNote
from app.features.project_management.models import Project
from app.shared.base import jsonable
from app.shared.enums import Role

TOKENS_VERSION = "2026-12-legacy-names-v1"
AUDIT_ACTION = "LEGACY_NAMES_MIGRATED"
CONFIRM_LOCK_KEY = 815_2028  # same advisory lock as ingestion.service.confirm

_FIRMS = {"Alder": "Sahyadri Infra Works", "Birch": "Bhima Constructions", "Cedar": "Shivar Civil Works",
          "Deodar": "Mauli Builders", "Elm": "Ekvira Infra Projects", "Fir": "Malnad Enterprises",
          "Gulmohar": "Hoysala Civil Contractors", "Hazel": "Godavari Infra Works"}
# Exact-case phrases, longest first so compound names win over bare words.
PHRASES = {
    **{f"Fictional Builders {k} (Synthetic)": f"{v} (Synthetic)" for k, v in _FIRMS.items()},
    "Kestrel Synthetic Constituency": "Panchgangapur Lok Sabha Constituency (Synthetic)",
    "Synthetic State Aranya": "Maharashtra", "Synthetic State Varuna": "Karnataka",
    "Kestrel District": "Panchgangapur District", "Marigold District": "Godavarwadi District",
    "Northbrook District": "Malnadpur District", "Saltmere District": "Tungabhadrapura District",
}
# Bare single words, matched as Title / lower / UPPER case (case-preserving).
WORDS = {"Kestrel": "Panchgangapur", "Marigold": "Godavarwadi", "Northbrook": "Malnadpur", "Saltmere": "Tungabhadrapura"}
# Shorter slugs matching the already-renamed login emails (used for users.display_name only).
SLUG_WORDS = {**WORDS, "Kestrel": "Panchganga", "Northbrook": "Malnad"}
LEGACY_EMAIL_RE = re.compile(r"kestrel|northbrook|marigold|saltmere|aranya|varuna|fictional", re.I)
EMAIL_RE = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")

_B = r"(?<![A-Za-z0-9])", r"(?![A-Za-z0-9])"


def _compile(words):
    alts = sorted(PHRASES, key=len, reverse=True)
    forms = {}
    for w, r in words.items():
        forms[w], forms[w.lower()], forms[w.upper()] = r, r.lower(), r.upper()
    alts += sorted(forms, key=len, reverse=True)
    return re.compile(_B[0] + "(" + "|".join(re.escape(a) for a in alts) + ")" + _B[1]), {**forms, **PHRASES}


_RX, _MAP = _compile(WORDS)
_RX_SLUG, _MAP_SLUG = _compile(SLUG_WORDS)


def rename_text(value, slug: bool = False):
    """Case-sensitive, whole-word, longest-match-first replacement. Non-strings pass through."""
    if not isinstance(value, str):
        return value
    rx, mp = (_RX_SLUG, _MAP_SLUG) if slug else (_RX, _MAP)
    return rx.sub(lambda m: mp[m.group(1)], value)


def rename_json(value, slug: bool = False):
    """Replace tokens inside string values (not keys) of nested dict/list structures."""
    if isinstance(value, dict):
        return {k: rename_json(v, slug) for k, v in value.items()}
    if isinstance(value, list):
        return [rename_json(v, slug) for v in value]
    return rename_text(value, slug)


def has_tokens(value) -> bool:
    return rename_json(value) != value


def mask(value) -> str:
    """Mask emails (keep example.com ones) so samples never leak real addresses."""
    return EMAIL_RE.sub(lambda m: m.group(0) if m.group(0).lower().endswith("@example.com") else "<email>", str(value))


def _short(value, n=110) -> str:
    s = mask(json.dumps(value, default=str) if not isinstance(value, str) else value)
    return s if len(s) <= n else s[:n - 3] + "..."


# (label, model, text fields, json fields, slug)
TARGETS = [
    ("projects", Project, ["title", "description", "location_name"], [], False),
    ("users", User, ["display_name"], [], True),
    ("investigations", Investigation, ["title", "reason_for_review", "decision_rationale", "follow_up_actions"],
     ["ai_brief_draft"], False),
    ("investigation_notes", InvestigationNote, ["note_text"], [], False),
    ("ingestion_batches", IngestionBatch, ["original_filename"], [], False),
    ("evidence_documents", EvidenceDocument, ["original_filename", "source_description"], [], False),
]


def _row_changes(obj, texts, jsons, slug):
    out = []
    for f in texts + jsons:
        cur = getattr(obj, f)
        new = rename_json(cur, slug)
        if new != cur:
            out.append((f, cur, new))
    return out


def scan(db) -> dict:
    """Return {label: [(obj, [(field, current, incoming)])]} for rows that would change."""
    found = {}
    for label, model, texts, jsons, slug in TARGETS:
        rows = []
        for obj in db.scalars(select(model)).all():
            ch = _row_changes(obj, texts, jsons, slug)
            if ch:
                rows.append((obj, ch))
        found[label] = rows
    return found


def report_only(db) -> dict:
    emails = [mask(u.email) for u in db.scalars(select(User)).all() if u.email and LEGACY_EMAIL_RE.search(u.email)]
    files = [(d.id, d.storage_key) for d in db.scalars(select(EvidenceDocument)).all()
             if d.storage_key and LEGACY_EMAIL_RE.search(d.storage_key)]
    return {"legacy_emails": emails, "stored_files": files}


def _snapshot(obj) -> dict:
    return {c.key: jsonable(getattr(obj, c.key)) for c in obj.__table__.columns if c.key != "original_file"}


def _actor(db):
    u = db.scalars(select(User).where(User.role == Role.PLATFORM_ADMIN, User.is_active.is_(True))
                   .order_by(User.created_at)).first()
    return u.id if u else None


def _version_batch(db, project):
    """record_versions.batch_id/file_sha256 are NOT NULL: use the project's own import batch, else the latest."""
    bid = project.ingestion_batch_id
    b = db.get(IngestionBatch, bid) if bid else None
    if b is None:
        b = db.scalars(select(IngestionBatch).order_by(IngestionBatch.uploaded_at.desc())).first()
    return b


def migrate(db, apply: bool = False, postgres: bool = True, ledger_record=None) -> dict:
    """Dry-run (default): read-only, returns the plan. apply: one transaction, all-or-nothing, caller needs no commit
    handling (this function commits/rolls back). Result: {"changes": {label: rows}, "counts", "report", "remaining"}."""
    if postgres:
        if apply:
            db.execute(text("SET LOCAL lock_timeout = '5s'"))
            db.execute(text("SELECT pg_advisory_xact_lock(:k)"), {"k": CONFIRM_LOCK_KEY})
        else:
            db.execute(text("SET TRANSACTION READ ONLY"))
    found = scan(db)
    counts = {k: len(v) for k, v in found.items() if v}
    plain = {k: [(o.id, ch) for o, ch in v] for k, v in found.items()}  # survives rollback/expiry
    result = {"changes": plain, "counts": counts, "report": report_only(db), "remaining": None}
    if not apply:
        db.rollback()
        return result
    try:
        if counts:
            if ledger_record is None:
                from app.features.ledger.service import record as ledger_record
            actor = _actor(db) if counts.get("projects") else None
            if counts.get("projects") and actor is None:
                raise RuntimeError("No active PLATFORM_ADMIN user found for record_versions.changed_by.")
            for label, model, texts, jsons, slug in TARGETS:
                for obj, ch in found[label]:
                    keep_updated = None if label == "projects" else getattr(obj, "updated_at", None)
                    if label == "projects":
                        b = _version_batch(db, obj)
                        if b is None:
                            raise RuntimeError("No ingestion batch exists to attach record_versions rows to.")
                        db.add(RecordVersion(
                            entity_type="project", entity_id=obj.id, source_id=obj.source_project_id,
                            version=obj.version, change_type="NAME_MIGRATION",
                            previous_values=json.loads(json.dumps(_snapshot(obj), default=jsonable)),
                            changes=[{"field": f, "current": c, "incoming": n} for f, c, n in ch],
                            previous_batch_id=obj.ingestion_batch_id, batch_id=b.id, file_sha256=b.file_sha256,
                            changed_by=actor))
                        obj.version = (obj.version or 1) + 1
                    for f, _c, n in ch:
                        setattr(obj, f, n)
                    if keep_updated is not None:  # only projects get an updated_at bump (like an import update)
                        obj.updated_at = keep_updated
            db.flush()
            remaining = {k: len(v) for k, v in scan(db).items() if v}
            if remaining:
                raise RuntimeError(f"Tokens remain after rename, rolling back: {remaining}")
            ledger_record(db, None, AUDIT_ACTION, "legacy_names", None,
                          {"tables": counts, "tokens_version": TOKENS_VERSION, "total_rows": sum(counts.values())})
        db.commit()
    except Exception:
        db.rollback()
        raise
    result["remaining"] = {k: len(v) for k, v in scan(db).items()}
    db.rollback()  # close the verification read transaction
    return result
