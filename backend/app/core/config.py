import os
from pathlib import Path

from sqlalchemy.engine import URL

REPO_ROOT = Path(__file__).resolve().parents[3]


def _database_url():
    """DATABASE_URL wins (tests/dev); otherwise build from POSTGRES_* parts so the password stays in the secret store."""
    if os.environ.get("DATABASE_URL"):
        return os.environ["DATABASE_URL"]
    return URL.create(
        "postgresql+psycopg2",
        username=os.environ["POSTGRES_USER"],
        password=os.environ["POSTGRES_PASSWORD"],
        host=os.environ["POSTGRES_HOST"],
        port=int(os.environ.get("POSTGRES_PORT", "5432")),
        database=os.environ["POSTGRES_DB"],
        query={"sslmode": os.environ.get("POSTGRES_SSLMODE", "require")},
    )


DATABASE_URL = _database_url()
ADMIN_EMAILS = {e.strip().lower() for e in os.environ.get("ADMIN_EMAIL", "").split(",") if e.strip()}
CORS_ORIGINS = [o.strip() for o in os.environ.get("CORS_ORIGINS", "*").split(",") if o.strip()]
MAX_UPLOAD_BYTES = int(os.environ.get("MAX_UPLOAD_MB", "10")) * 1024 * 1024
SEED_SYNTHETIC_REFERENCE_DATA = os.environ.get("SEED_SYNTHETIC_REFERENCE_DATA", "false").lower() == "true"
SYNTHETIC_DATA_MODE = os.environ.get("SYNTHETIC_DATA_MODE", "true").lower() == "true"
AUTH_ENV = "live" if os.environ.get("CLERK_PUBLISHABLE_KEY", "").startswith("pk_live_") else "preview"
FILE_STORAGE_BUCKET = os.environ.get("FILE_STORAGE_BUCKET") or None
LOCAL_STORAGE_DIR = os.environ.get("LOCAL_STORAGE_DIR") or str(REPO_ROOT / "uploads" / "evidence")
EMERGENT_LLM_KEY = os.environ.get("EMERGENT_LLM_KEY") or None
LLM_API_KEY = os.environ.get("LLM_API_KEY") or None
LLM_MODEL = os.environ.get("LLM_MODEL") or "gpt-4o-mini"
