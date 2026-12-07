import sys
from pathlib import Path

from alembic import context
from dotenv import load_dotenv

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import os  # noqa: E402
if not os.environ.get("DATABASE_URL"):  # an explicit DATABASE_URL (e.g. a local test DB) means: do not read .env
    load_dotenv(Path(__file__).resolve().parents[1] / ".env")

from app import models_registry  # noqa: E402,F401
from app.core.db import Base, engine  # noqa: E402

target_metadata = Base.metadata


def run_migrations_online() -> None:
    with engine.connect() as connection:
        context.configure(connection=connection, target_metadata=target_metadata, compare_type=True)
        with context.begin_transaction():
            context.run_migrations()


run_migrations_online()
