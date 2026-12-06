"""Dev/test helper: creates Clerk test users (+clerk_test emails), assigns app roles in the DB, prints tokens.
Usage: python scripts/dev_test_users.py [--tickets] [--dry-run]. Never use in production.

Legacy test users (pre-rename emails, see LEGACY_EMAILS) are migrated first: renamed in place to their new email when
the new one is free, otherwise retired (renamed to retired.<new email>, deactivated) so no old name survives and audit
foreign keys stay intact. --dry-run only performs reads and prints the plan."""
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

SK = os.environ.get("CLERK_SECRET_KEY", "")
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

# Pre-rename email -> current email in TEST_USERS.
LEGACY_EMAILS = {
    "auditor.kestrel+clerk_test@example.com": "auditor.panchganga+clerk_test@example.com",
    "authority.kestrel+clerk_test@example.com": "authority.panchganga+clerk_test@example.com",
    "auditor.northbrook+clerk_test@example.com": "auditor.malnad+clerk_test@example.com",
    "ia.kestrel1+clerk_test@example.com": "ia.panchganga1+clerk_test@example.com",
    "ia.kestrel2+clerk_test@example.com": "ia.panchganga2+clerk_test@example.com",
    "mp.kestrel+clerk_test@example.com": "mp.panchganga+clerk_test@example.com",
}


def plan_legacy_renames(legacy_emails, existing_emails):
    """Pure. legacy_emails: {old: new}; existing_emails: emails currently present in Clerk.
    Returns [(old, target_email, action)] for legacy users that exist; action is "rename" (new email free, user keeps
    its history under the new name) or "retire" (new email already taken: old user becomes retired.<new>, inactive)."""
    existing = {e.lower() for e in existing_emails}
    plan = []
    for old, new in legacy_emails.items():
        if old.lower() not in existing:
            continue
        plan.append((old, new, "retire") if new.lower() in existing else (old, new, "rename"))
    return plan


def retired_email(new_email):
    return "retired." + new_email


def clerk_find(email):
    found = bapi("/users?" + urllib.parse.urlencode({"email_address": email}), method="GET")
    return found[0] if found else None


def apply_legacy_renames(db, dry_run):
    """Clerk: create the new address (verified, primary) then delete the old one. DB: update email/display_name
    (and deactivate when retiring). DB matching is by auth_provider_user_id, so sign-in is unaffected."""
    users = {old: clerk_find(old) for old in LEGACY_EMAILS}
    existing = [old for old, u in users.items() if u] + [new for new in LEGACY_EMAILS.values() if clerk_find(new)]
    plan = plan_legacy_renames(LEGACY_EMAILS, existing)
    for old, new, action in plan:
        target = new if action == "rename" else retired_email(new)
        print(f"{'PLAN' if dry_run else 'DO  '} {action}: {old} -> {target}")
        if dry_run:
            continue
        cu = users[old]
        bapi("/email_addresses", {"user_id": cu["id"], "email_address": target, "verified": True, "primary": True})
        for e in cu["email_addresses"]:
            if e["email_address"].lower() == old.lower():
                bapi(f"/email_addresses/{e['id']}", method="DELETE")
        row = db.scalar(select(User).where(User.auth_provider_user_id == cu["id"]))
        if row is not None:
            row.email, row.display_name = target, target.split("+")[0]
            if action == "retire":
                row.is_active = False
            db.commit()
    if not plan:
        print("No legacy test users to migrate.")
    return plan


def bapi(path, body=None, method="POST"):
    req = urllib.request.Request("https://api.clerk.com/v1" + path, method=method,
                                 data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Authorization": "Bearer " + SK, "Content-Type": "application/json",
                                          "User-Agent": "mplads-dev-test"})
    with urllib.request.urlopen(req) as r:
        body = r.read()
    return json.loads(body) if body else {}


def clerk_user(email):
    found = clerk_find(email)
    if found:
        return found
    return bapi("/users", {"email_address": [email], "password": os.environ["DEV_TEST_USER_PASSWORD"], "skip_password_checks": True})


def main():
    out = {}
    dry_run = "--dry-run" in sys.argv
    with SessionLocal() as db:
        apply_legacy_renames(db, dry_run)
        if dry_run:
            print("Dry run: no changes made.")
            return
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
