import logging
from pathlib import Path

from alembic import command
from alembic.config import Config

from app.core import config
from sqlalchemy import text

from app.core.db import SessionLocal, engine

log = logging.getLogger("mplads.startup")
BACKEND_DIR = Path(__file__).resolve().parents[2]


def run_migrations() -> None:
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "migrations"))
    command.upgrade(cfg, "head")


def run_startup_tasks() -> None:
    # Session-level advisory lock so concurrent replicas migrate/seed one at a time.
    with engine.connect() as lock_conn:
        lock_conn.execute(text("SELECT pg_advisory_lock(727001)"))
        try:
            _run_startup_tasks()
        finally:
            lock_conn.execute(text("SELECT pg_advisory_unlock(727001)"))


def _run_startup_tasks() -> None:
    run_migrations()
    if config.SEED_SYNTHETIC_REFERENCE_DATA:
        from app.seed.reference_data import seed_reference_data
        with SessionLocal() as db:
            created = seed_reference_data(db)
            if created:
                log.info("Seeded synthetic reference data: %s", created)
    from app.features.risk_analysis.seed import seed_risk_config
    with SessionLocal() as db:
        created = seed_risk_config(db)
        if created:
            log.info("Seeded risk configuration: %s", created)
