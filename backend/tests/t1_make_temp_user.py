"""T1 helper: create (or delete with --delete) a temporary Clerk test user for admin access-update tests.
Writes {"email","clerk_user_id","token"} to /tmp/t1_temp_user.json. Never touches users in test_credentials.md."""
import json
import os
import sys
import urllib.parse
import urllib.request
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parents[1] / ".env")
SK = os.environ["CLERK_SECRET_KEY"]
EMAIL = "test_t1_tmp+clerk_test@example.com"


def bapi(path, body=None, method="POST"):
    req = urllib.request.Request("https://api.clerk.com/v1" + path, method=method,
                                 data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Authorization": "Bearer " + SK, "Content-Type": "application/json",
                                          "User-Agent": "mplads-t1-test"})
    raw = urllib.request.urlopen(req).read()
    return json.loads(raw) if raw else {}


found = bapi("/users?" + urllib.parse.urlencode({"email_address": EMAIL}), method="GET")
if "--delete" in sys.argv:
    for u in found:
        bapi(f"/users/{u['id']}", method="DELETE")
    print("deleted", len(found))
    sys.exit(0)
cu = found[0] if found else bapi("/users", {"email_address": [EMAIL], "password": os.environ["DEV_TEST_USER_PASSWORD"],
                                             "skip_password_checks": True, "first_name": "TEST_T1"})
s = bapi("/sessions", {"user_id": cu["id"]})
tok = bapi(f"/sessions/{s['id']}/tokens", {"expires_in_seconds": 3600})["jwt"]
Path("/tmp/t1_temp_user.json").write_text(json.dumps({"email": EMAIL, "clerk_user_id": cu["id"], "token": tok}))
print("ok", cu["id"])
