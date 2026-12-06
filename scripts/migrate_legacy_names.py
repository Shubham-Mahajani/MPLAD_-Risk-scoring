"""Rename legacy synthetic names (Kestrel/Marigold/Northbrook/Saltmere, Synthetic State Aranya/Varuna, Fictional Builders
*) inside MUTABLE database text, in place, in ONE all-or-nothing transaction. Nothing is deleted or re-imported.

Usage: python scripts/migrate_legacy_names.py [--dry-run | --apply]
  --dry-run (default)  read-only transaction; prints rows that would change, legacy emails and stored-file names
  --apply              performs the rename, verifies 0 tokens remain (else rolls back), writes one
                       LEGACY_NAMES_MIGRATED ledger event. Idempotent: a second run changes 0 rows, writes no event.

Changed: projects (title, description, location_name; each gets a record_versions row and version+1 like an import
update), users.display_name, investigations text + ai_brief_draft, investigation_notes.note_text,
ingestion_batches.original_filename, evidence_documents original_filename/source_description.
Never changed: audit_events, record_versions history, ingestion_batches.validation_summary, projects.original_values,
risk history, users.email (listed only: rename together with Clerk), files on disk / storage_key (reported only).
Version-history rows need a user (record_versions.changed_by is NOT NULL): the oldest active PLATFORM_ADMIN is used;
the ledger event itself has actor_user_id NULL."""
import argparse
import os
import sys
from pathlib import Path

from dotenv import dotenv_values

BACKEND = Path(__file__).resolve().parents[1] / "backend"
sys.path.insert(0, str(BACKEND))
for _k, _v in dotenv_values(BACKEND / ".env").items():  # in-process only, never printed
    if _v is not None:
        os.environ.setdefault(_k, _v)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    g = ap.add_mutually_exclusive_group()
    g.add_argument("--dry-run", action="store_true", help="default; read-only")
    g.add_argument("--apply", action="store_true", help="perform the migration")
    args = ap.parse_args(argv)

    from app import models_registry  # noqa: F401
    from app.core.db import SessionLocal
    from app.seed import legacy_names as ln

    with SessionLocal() as db:
        res = ln.migrate(db, apply=args.apply)
    mode = "APPLY" if args.apply else "DRY-RUN (read-only)"
    print(f"== legacy name migration [{mode}] tokens={ln.TOKENS_VERSION}")
    for label, rows in res["changes"].items():
        print(f"\n{label}: {len(rows)} row(s) {'changed' if args.apply else 'would change'}")
        for oid, ch in rows[:3]:
            for f, cur, new in ch[:2]:
                print(f"   {oid}.{f}: {ln._short(cur)!r} -> {ln._short(new)!r}")
    total = sum(res["counts"].values())
    print(f"\nTOTAL rows {'changed' if args.apply else 'to change'}: {total}")
    emails = res["report"]["legacy_emails"]
    print(f"\nLegacy emails in users.email (NOT changed, coordinate with Clerk): {len(emails)}")
    for e in emails:
        print(f"   {e}")
    files = res["report"]["stored_files"]
    print(f"Stored-file keys containing tokens (NOT renamed on disk): {len(files)}")
    for i, k in files:
        print(f"   {i}: {ln.mask(k)}")
    if args.apply:
        print(f"\nRemaining mutable token rows per table: {res['remaining']}")
        if any(res["remaining"].values()):
            return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
