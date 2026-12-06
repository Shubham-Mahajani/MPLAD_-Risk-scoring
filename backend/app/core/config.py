import os

DATABASE_URL = os.environ["DATABASE_URL"]
ADMIN_EMAILS = {e.strip().lower() for e in os.environ.get("ADMIN_EMAIL", "").split(",") if e.strip()}
CORS_ORIGINS = [o.strip() for o in os.environ.get("CORS_ORIGINS", "*").split(",") if o.strip()]
MAX_UPLOAD_BYTES = int(os.environ.get("MAX_UPLOAD_MB", "10")) * 1024 * 1024
SEED_SYNTHETIC_REFERENCE_DATA = os.environ.get("SEED_SYNTHETIC_REFERENCE_DATA", "false").lower() == "true"
SYNTHETIC_DATA_MODE = os.environ.get("SYNTHETIC_DATA_MODE", "true").lower() == "true"
AUTH_ENV = "live" if os.environ.get("CLERK_PUBLISHABLE_KEY", "").startswith("pk_live_") else "preview"
