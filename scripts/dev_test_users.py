"""Dev/test helper: creates Clerk test users (+clerk_test emails), assigns app roles in the DB, prints tokens.
Usage: python scripts/dev_test_users.py [--tickets]. Never use in production."""
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

from dotenv import load_dotenv

BACKEND = Path(__file__).resolve().parents[1] / "backend"
sys.path.insert(0, str(BACKEND))
load_dotenv(BACKEND / ".env")

from sqlalchemy import select  # noqa: E402

from app import models_registry  # noqa: E402,F401
from app.core.db import SessionLocal  # noqa: E402
from app.features.auth.models import User  # noqa: E402
from app.features.project_management.models import ImplementingAgency, Jurisdiction  # noqa: E402
from app.shared.enums import Role  # noqa: E402

SK = os.environ["CLERK_SECRET_KEY"]
TEST_USERS = [
    ("admin+clerk_test@example.com", Role.PLATFORM_ADMIN, [], None),
    ("auditor.panchganga+clerk_test@example.com", Role.DISTRICT_AUDITOR, ["Panchgangapur District"], None),
    ("authority.panchganga+clerk_test@example.com", Role.DISTRICT_AUTHORITY, ["Maharashtra"], None),
    ("auditor.malnad+clerk_test@example.com", Role.DISTRICT_AUDITOR, ["Malnadpur District"], None),
    ("ia.panchganga1+clerk_test@example.com", Role.IMPLEMENTING_AGENCY, [], "SYN-IA-001"),
    ("ia.panchganga2+clerk_test@example.com", Role.IMPLEMENTING_AGENCY, [], "SYN-IA-002"),
    ("mp.panchganga+clerk_test@example.com", Role.MP_OFFICE, ["Panchgangapur Lok Sabha Constituency (Synthetic)"], None),
    ("pending+clerk_test@example.com", None, [], None),
]


def bapi(path, body=None, method="POST"):
    req = urllib.request.Request("https://api.clerk.com/v1" + path, method=method,
                                 data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Authorization": "Bearer " + SK, "Content-Type": "application/json",
                                          "User-Agent": "mplads-dev-test"})
    return json.load(urllib.request.urlopen(req))


def clerk_user(email):
    found = bapi("/users?" + urllib.parse.urlencode({"email_address": email}), method="GET")
    if found:
        return found[0]
    return bapi("/users", {"email_address": [email], "password": os.environ["DEV_TEST_USER_PASSWORD"], "skip_password_checks": True})


def main():
    out = {}
    with SessionLocal() as db:
        for email, role, jur_names, agency_src in TEST_USERS:
            cu = clerk_user(email)
            u = db.scalar(select(User).where(User.auth_provider_user_id == cu["id"]))
            if u is None:
                u = User(auth_provider_user_id=cu["id"], email=email, display_name=email.split("+")[0], auth_env="preview")
                db.add(u)
            u.role = role
            u.jurisdictions = list(db.scalars(select(Jurisdiction).where(Jurisdiction.name.in_(jur_names))).all())
            u.agency_id = db.scalar(select(ImplementingAgency.id).where(
                ImplementingAgency.source_agency_id == agency_src)) if agency_src else None
            u.is_active = True
            db.commit()
            session = bapi("/sessions", {"user_id": cu["id"]})
            token = bapi(f"/sessions/{session['id']}/tokens", {"expires_in_seconds": 3600})["jwt"]
            entry = {"role": role.value if role else None, "token": token, "clerk_user_id": cu["id"]}
            if "--tickets" in sys.argv:
                entry["ticket"] = bapi("/sign_in_tokens", {"user_id": cu["id"], "expires_in_seconds": 3600})["token"]
            out[email] = entry
    Path("/tmp/dev_tokens.json").write_text(json.dumps(out, indent=2))
    print("Wrote /tmp/dev_tokens.json for", ", ".join(out))


if __name__ == "__main__":
    main()
