# Extra edge probes (Stage 1 Track B)
import json, os, requests
BASE = os.environ["PREVIEW_URL"].rstrip("/") + "/api/v1"
TOK = json.load(open("/tmp/dev_tokens.json"))
H = lambda w: {"Authorization": f"Bearer {TOK[w + '+clerk_test@example.com']['token']}"}
projs = requests.get(BASE + "/projects", headers=H("auditor.kestrel"), params={"page_size": 100}).json()["data"]
ia1p = next(x for x in projs if x["implementing_agency_id"] == "ia_1a269d794bbb47ae928e873d9354bee0")
r = requests.post(BASE + "/evidence", headers=H("ia.kestrel1"), files={"file": ("TEST_ia.txt", b"ia upload", "text/plain")},
                  data={"document_type": "PHOTO", "project_id": ia1p["id"]})
print("IA1 own project upload", r.status_code, r.text[:200])
r = requests.post(BASE + "/evidence", headers=H("authority.kestrel"), files={"file": ("TEST_auth.csv", b"a,b\n1,2", "text/csv")},
                  data={"document_type": "STATEMENT", "project_id": projs[1]["id"]})
print("Authority upload", r.status_code, r.text[:200])
r = requests.post(BASE + "/evidence", headers=H("auditor.kestrel"), files={"file": ("TEST_x.png", b"%PDF-1.4", "image/png")},
                  data={"document_type": "PHOTO", "project_id": projs[1]["id"]})
print("PNG with PDF bytes", r.status_code, r.text[:150])
r = requests.post(BASE + "/evidence", headers=H("auditor.kestrel"), files={"file": ("TEST_x.pdf", b"%PDF-1.4", "image/png")},
                  data={"document_type": "PHOTO", "project_id": projs[1]["id"]})
print("PDF declared image/png", r.status_code, r.text[:150])
r = requests.post(BASE + "/evidence", headers=H("ia.kestrel1"), files={"file": ("TEST_x.txt", b"x", "text/plain")},
                  data={"document_type": "PHOTO", "investigation_id": "inv_whatever"})
print("IA upload to investigation", r.status_code, r.text[:150])
for who in ("authority.kestrel", "mp.kestrel", "ia.kestrel1", "admin", "auditor.northbrook"):
    c = requests.get(BASE + "/reports/risk-queue.csv", headers=H(who))
    print("CSV", who, c.status_code, len(c.text.splitlines()), [l.split(",")[2] for l in c.text.splitlines()[2:4]] if c.ok else c.text[:100])
invs = requests.get(BASE + "/investigations", headers=H("auditor.kestrel"), params={"page_size": 5}).json()
print("list pagination", invs.get("meta") or invs.get("pagination") or list(invs.keys()))
print("list filter status CLOSED", [i["investigation_status"] for i in requests.get(BASE + "/investigations", headers=H("auditor.kestrel"), params={"investigation_status": "CLOSED"}).json()["data"]])
r = requests.get(BASE + "/investigations/inv_doesnotexist", headers=H("auditor.kestrel"))
print("404 unknown", r.status_code, r.text[:120])
r = requests.post(BASE + "/investigations", headers=H("auditor.kestrel"), json={"project_id": projs[0]["id"], "title": "TEST_bad", "reason_for_review": "xyz", "assigned_reviewer_id": "usr_nope"})
print("bad reviewer", r.status_code, r.text[:150])
r = requests.post(BASE + "/investigations", headers=H("auditor.northbrook"), json={"project_id": projs[0]["id"], "title": "TEST_nb", "reason_for_review": "xyz"})
print("northbrook create on kestrel project", r.status_code, r.text[:120])
