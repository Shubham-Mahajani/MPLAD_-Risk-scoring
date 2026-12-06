import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
os.environ["DATABASE_URL"] = os.environ.get("TEST_DATABASE_URL",
                                            "postgresql://mplads:mplads_dev_pw@localhost:5432/mplads_test")
os.environ.setdefault("CLERK_SECRET_KEY", "test-only")
