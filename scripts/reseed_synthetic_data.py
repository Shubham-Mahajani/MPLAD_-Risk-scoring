"""CLEAN RESEED of the synthetic business data from sample_data/synthetic_mplads_workbook.xlsx.

Usage (run from the repo root):
  python scripts/reseed_synthetic_data.py                      # = --dry-run (read-only transaction, writes nothing)
  python scripts/reseed_synthetic_data.py --apply --backup-dir <dir OUTSIDE the repo> [--demo-cases 3] [--force]
  python scripts/reseed_synthetic_data.py --restore <backup-dir>

--apply runs ONE transaction (all-or-nothing, lock_timeout 10s, takes the ingestion/risk/ledger advisory locks):
  1 backup every row of the tables below to JSON + manifest.json (sha256 per file, evidence storage keys) BEFORE deleting
  2 delete (FK order) payments, progress, evidence, investigations(+notes/history), risk assessments(+detectors),
    record_versions, project_assignments, projects, ingestion_batches; contractors.ingestion_batch_id is nulled first
    KEPT: users, user_jurisdictions, jurisdictions, agencies, contractors, scoring_configs, benchmarks, price_indices,
    alembic_version and audit_events (immutable). Evidence files on disk/S3 are never deleted (keys go to the manifest)
  3 import the workbook through the app's own ingestion service (preview+confirm; apply_updates=false,
    withdraw_missing=false) as a DISTRICT_AUTHORITY user with an all-4-district pseudo scope; abort unless exactly the
    3 deliberate error rows (SYN-P-0058..0060) are rejected
  4 risk analysis for all projects (risk_analysis.service.run) as a DISTRICT_AUDITOR with all-district pseudo scope
  5 --demo-cases N investigations on the top-N risk queue projects
  6 one SYNTHETIC_DATA_RESET ledger event; 7 post-checks; any failure -> rollback.
A second --apply refuses (SYNTHETIC_DATA_RESET event exists) unless --force. --apply also refuses if the DB alembic
version differs from the repo head. --restore re-inserts the backup in FK order in one transaction (replacing the
current rows of the backed-up tables)."""
import argparse
import os
import sys
from pathlib import Path

from dotenv import dotenv_values

REPO = Path(__file__).resolve().parents[1]
BACKEND = REPO / "backend"
sys.path.insert(0, str(BACKEND))
# backend/.env is only read when DATABASE_URL is not already set: exporting DATABASE_URL (e.g. to a local Postgres)
# guarantees the .env database credentials are never loaded into this process.
if not os.environ.get("DATABASE_URL"):
    for _k, _v in dotenv_values(BACKEND / ".env").items():  # in-process only, never printed
        if _v is not None:
            os.environ.setdefault(_k, _v)

WORKBOOK = REPO / "sample_data" / "synthetic_mplads_workbook.xlsx"
EXPECTED_PROJECTS = 57
LOCK_KEYS = (815_2028, 815_2027, 815_2026)  # ingestion confirm, risk run, ledger chain: same order the app takes them


def _mask_id(x: str | None) -> str:
    return "..." + x[-6:] if x else "-"


def _setup():
    from sqlalchemy import create_engine

    from app import models_registry  # noqa: F401
    from app.core import config
    from app.core.db import Base, sqlalchemy_url
    return create_engine(sqlalchemy_url(config.DATABASE_URL), pool_pre_ping=True), Base.metadata


def _guard_alembic(conn):
    from app.seed import reseed_plan as plan
    head, cur = plan.alembic_head(BACKEND), plan.db_alembic_version(conn)
    print(f"alembic: db={cur} repo_head={head}")
    return head == cur


def _counts(conn, md, names):
    from app.seed import reseed_plan as plan
    return plan.count_tables(conn, md, names)


def _report_state(conn, md):
    from sqlalchemy import select

    from app.seed import reseed_plan as plan
    order = plan.delete_order(md)
    before = _counts(conn, md, order)
    print("rows to DELETE (FK order, children first):")
    for t in order:
        print(f"   {t:32s}{before[t]:>7}")
    print(f"   TOTAL {sum(before.values())}")
    keep = [t for t in sorted(plan.KEEP_TABLES) if t in md.tables]
    print("rows KEPT: " + ", ".join(f"{t}={n}" for t, n in _counts(conn, md, keep).items()))
    ev = md.tables["evidence_documents"]
    keys = conn.execute(select(ev.c.storage_key).where(ev.c.storage_key.is_not(None))).scalars().all()
    print(f"evidence storage keys (files NOT deleted, listed in manifest): {len(keys)}")
    unc = plan.fk_graph_check(conn)
    print(f"FK graph: uncovered references to deleted tables = {unc or 'none'}")
    return order, before, unc


def dry_run() -> int:
    from sqlalchemy.orm import Session

    from app.seed import reseed_common as common
    from app.seed import reseed_import as imp
    from app.seed import reseed_plan as plan
    from app.shared.enums import Role
    engine, md = _setup()
    with engine.connect() as conn:
        conn.begin()
        from sqlalchemy import text
        conn.execute(text("SET TRANSACTION READ ONLY"))
        db = Session(bind=conn, join_transaction_mode="rollback_only", autoflush=False)
        print("== SYNTHETIC RESEED [DRY-RUN, read-only transaction, nothing is written]")
        aligned = _guard_alembic(conn)
        done = plan.already_reseeded(db)
        print(f"already reseeded (SYNTHETIC_DATA_RESET event present): {done}")
        _order, before, unc = _report_state(conn, md)
        auth = common.real_user_by_role(db, Role.DISTRICT_AUTHORITY)
        aud = common.real_user_by_role(db, Role.DISTRICT_AUDITOR)
        dists = common.all_districts(db)
        print(f"authority user: {_mask_id(auth.id)} ({auth.role.value}, email masked); auditor user: {_mask_id(aud.id)} "
              f"({aud.role.value}); pseudo-scope districts: {[d.name for d in dists]}")
        v = imp.dry_validate(db, WORKBOOK, common.pseudo_scope_user(db, auth, dists))
        print(f"workbook: {WORKBOOK.name} sha256={v['file_sha256'][:16]}... size={v['file_size']}")
        print(f"validation vs EMPTY project tables (post-delete state): errors={v['error_count']} "
              f"warnings={v['warning_count']} info={v['info_count']} accepted_rows={v['accepted_rows']}")
        for i in v["errors"][:12]:
            print(f"   ERROR {i['sheet']} row {i['row']} {i['code']}: {i['message'][:90]}")
        print("would IMPORT (accepted): " + ", ".join(f"{k}={n}" for k, n in v["accepted"].items()))
        ok_exp = not plan.check_validation_expectation(v["errors"])
        print(f"expectation (exactly rows SYN-P-0058..0060 rejected, 57 projects): "
              f"{'OK' if ok_exp and v['accepted'].get('projects') == EXPECTED_PROJECTS else 'MISMATCH'}")
        print("then: risk analysis for all imported projects (config demo-v2), demo investigations (--demo-cases, "
              "default 3), 1 SYNTHETIC_DATA_RESET event, post-checks")
        db.close()
        conn.rollback()
    ready = aligned and not unc and ok_exp
    print("\nDRY-RUN RESULT:", "READY to --apply" if ready and not done else
          ("already reseeded (needs --force)" if done else "NOT READY"))
    return 0 if ready else 1


def apply(args) -> int:
    from sqlalchemy import delete, text, update
    from sqlalchemy.orm import Session

    from app.seed import reseed_backup as bk
    from app.seed import reseed_common as common
    from app.seed import reseed_import as imp
    from app.seed import reseed_plan as plan
    from app.seed import reseed_post as post
    from app.shared.enums import Role
    if not args.backup_dir:
        print("REFUSED: --apply requires --backup-dir <path outside the repo>")
        return 2
    backup_dir = Path(args.backup_dir).resolve()
    try:
        bk.assert_outside_repo(backup_dir, REPO)
    except ValueError as e:
        print(f"REFUSED: {e}")
        return 2
    engine, md = _setup()
    with engine.connect() as conn:
        outer = conn.begin()
        try:
            conn.execute(text("SET LOCAL lock_timeout = '10s'"))
            for k in LOCK_KEYS:
                conn.execute(text("SELECT pg_advisory_xact_lock(:k)"), {"k": k})
            db = Session(bind=conn, join_transaction_mode="rollback_only", autoflush=False, expire_on_commit=False)
            if not _guard_alembic(conn):
                print("REFUSED: DB alembic version != repo head")
                outer.rollback()
                return 2
            if plan.already_reseeded(db) and not args.force:
                print("REFUSED: already reseeded (SYNTHETIC_DATA_RESET event exists); use --force to repeat")
                outer.rollback()
                return 2
            order, before, unc = _report_state(conn, md)
            if unc:
                raise RuntimeError(f"uncovered FK references: {unc}")
            auth_real = common.real_user_by_role(db, Role.DISTRICT_AUTHORITY)
            aud_real = common.real_user_by_role(db, Role.DISTRICT_AUDITOR)
            dists = common.all_districts(db)
            auth = common.pseudo_scope_user(db, auth_real, dists)
            aud = common.pseudo_scope_user(db, aud_real, dists)
            # 1 backup (before any delete)
            manifest = bk.dump_tables(conn, md, plan.insert_order(md), backup_dir, plan.PATCH_COLUMNS,
                                      {"alembic_version": plan.db_alembic_version(conn),
                                       "kind": "synthetic-reseed-backup"})
            print(f"backup written to {backup_dir} ({len(manifest['files'])} files)")
            # 2 delete in FK order
            for table, cols in plan.PATCH_COLUMNS.items():
                t = md.tables[table]
                conn.execute(update(t).values({c: None for c in cols}))
            for name in order:
                conn.execute(delete(md.tables[name]))
            db.expire_all()
            left = _counts(conn, md, order)
            if any(left.values()):
                raise RuntimeError(f"tables not empty after delete: {left}")
            # 3 import
            res = imp.import_workbook(db, WORKBOOK, auth)
            print(f"imported batch {_mask_id(res['batch_id'])}: {res.get('created')}")
            # 4 risk
            risk = post.run_risk(db, aud)
            print(f"risk assessments: {risk.get('assessed')} (config {risk.get('scoring_config_version')})")
            # 5 demo cases
            dc = post.demo_cases(db, aud, args.demo_cases)
            cases = dc["cases"]
            print(f"demo investigations: {len(cases)}" + (f" (skipped: {dc['skipped_reason']})" if dc["skipped_reason"] else ""))
            after = _counts(conn, md, order)
            post.record_reset_event(db, auth, before, after,
                                    {"batch_id": res["batch_id"], "backup_manifest_sha256": manifest.get("manifest_sha256"),
                                     "demo_cases": len(cases)})
            db.commit()
            # 7 post-checks
            exp = {"projects": EXPECTED_PROJECTS, "districts_populated": 4}
            fails = plan.post_checks(db, exp)
            if fails:
                raise RuntimeError("post-checks failed: " + "; ".join(fails))
            outer.commit()
            print("COMMITTED. rows after:", after)
            return 0
        except BaseException as e:  # noqa: BLE001
            try:
                outer.rollback()
            except Exception:  # noqa: BLE001
                pass
            print(f"ROLLED BACK, nothing changed in the DB: {type(e).__name__}: {str(e)[:400]}")
            print(f"(backup files, if written, remain in {backup_dir})")
            return 1


def restore(path: str) -> int:
    from sqlalchemy import text

    from app.seed import reseed_backup as bk
    from app.seed import reseed_plan as plan
    engine, md = _setup()
    with engine.connect() as conn:
        outer = conn.begin()
        try:
            conn.execute(text("SET LOCAL lock_timeout = '10s'"))
            for k in LOCK_KEYS:
                conn.execute(text("SELECT pg_advisory_xact_lock(:k)"), {"k": k})
            counts = bk.restore(conn, md, Path(path), plan.insert_order(md))
            outer.commit()
            print("RESTORED:", counts)
            return 0
        except BaseException as e:  # noqa: BLE001
            outer.rollback()
            print(f"RESTORE ROLLED BACK: {type(e).__name__}: {str(e)[:400]}")
            return 1


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    g = ap.add_mutually_exclusive_group()
    g.add_argument("--dry-run", action="store_true", help="default; read-only")
    g.add_argument("--apply", action="store_true")
    g.add_argument("--restore", metavar="BACKUP_DIR")
    ap.add_argument("--backup-dir")
    ap.add_argument("--demo-cases", type=int, default=3)
    ap.add_argument("--force", action="store_true", help="allow a second --apply")
    args = ap.parse_args(argv)
    if args.restore:
        return restore(args.restore)
    return apply(args) if args.apply else dry_run()


if __name__ == "__main__":
    sys.exit(main())
