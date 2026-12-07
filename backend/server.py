import logging
import os
from pathlib import Path

from dotenv import load_dotenv

if not os.environ.get("DATABASE_URL"):  # an explicit DATABASE_URL (local/test DB) means: never read .env
    load_dotenv(Path(__file__).parent / ".env")

from fastapi import FastAPI  # noqa: E402
from starlette.middleware.cors import CORSMiddleware  # noqa: E402
from starlette.middleware.gzip import GZipMiddleware  # noqa: E402

from app import models_registry  # noqa: E402,F401
from app.api.v1.router import api_v1  # noqa: E402
from app.core import config  # noqa: E402
from app.core.errors import register_error_handlers  # noqa: E402
from app.core.request_id import RequestIdMiddleware  # noqa: E402
from app.core.startup import run_startup_tasks  # noqa: E402

try:
    from backend.clerk_auth import clerk_router
except ModuleNotFoundError:
    from clerk_auth import clerk_router

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")

app = FastAPI(title="MPLADS Risk Intelligence API", version="0.1.0", docs_url="/api/v1/docs",
              openapi_url="/api/v1/openapi.json")
app.add_middleware(GZipMiddleware, minimum_size=1024)  # innermost: compresses JSON bodies >= 1KB
app.add_middleware(RequestIdMiddleware)
app.add_middleware(CORSMiddleware, allow_origins=config.CORS_ORIGINS, allow_credentials=True,
                   allow_methods=["*"], allow_headers=["*"], expose_headers=["X-Request-ID"])
register_error_handlers(app)
app.include_router(clerk_router)
app.include_router(api_v1)


@app.on_event("startup")
def _startup():
    run_startup_tasks()
