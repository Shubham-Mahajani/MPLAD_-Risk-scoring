import csv
import io

from sqlalchemy.orm import Session

from app.features.auth.models import User
from app.features.investigation import service as investigations
from app.features.ledger import service as ledger
from app.features.reporting.pdf import build_pdf
from app.features.risk_analysis.service import queue
from app.shared.base import utcnow

DISCLAIMER = ("Synthetic demonstration data. Risk scores indicate review priority only; they are not probabilities and do "
              "not establish wrongdoing. Any AI content is a draft requiring human verification. Conclusions are the "
              "reviewer's alone.")
CSV_COLUMNS = ["source_project_id", "title", "district_name", "category", "risk_band", "overall_risk_score",
               "coverage_score", "status", "scoring_config_version", "triggered_signals", "assessed_at", "is_synthetic"]


def _missing(assessment: dict | None, evidence: list[dict]) -> list[str]:
    out = []
    if assessment:
        out += [f"Data completeness: {m}" for m in assessment.get("data_completeness", {}).get("missing", [])]
        out += [f"Detector limitation — {x}" for x in assessment.get("limitations", [])]
    else:
        out.append("No risk assessment is available for this project.")
    out += [f"Evidence {e['id']} ({e['document_type']}) is reference-only; the file has not been uploaded."
            for e in evidence if not e["has_file"]]
    out += [f"Evidence {e['id']} failed its last integrity check ({e['last_verify_status']})."
            for e in evidence if e.get("last_verify_status") in ("MISMATCH", "MISSING")]
    return out


def investigation_report(db: Session, user: User, investigation_id: str) -> dict:
    d = investigations.detail(db, user, investigation_id)
    ra = d["risk_assessment"]
    return {
        "case_reference": d["id"],
        "generated_at": utcnow().isoformat(),
        "project": d["project"],
        "reason_for_review": d["reason_for_review"],
        "detector_calculations": ra["detectors"] if ra else [],
        "risk_assessment": ra,
        "evidence_examined": d["evidence"],
        "missing_information": _missing(ra, d["evidence"]),
        "reviewer_observations": [n for n in d["notes"] if n["note_type"] != "SYSTEM_TRANSITION"],
        "ai_draft": d["ai_brief_draft"],
        "human_conclusion": {"outcome": d["outcome"], "decision_rationale": d["decision_rationale"],
                             "follow_up_actions": d["follow_up_actions"]},
        "reviewer": d["assigned_reviewer"],
        "timestamps": {"opened_at": d["opened_at"], "closed_at": d["closed_at"]},
        "status_history": d["status_history"],
        "disclaimer": DISCLAIMER,
    }


def audit_export(db: Session, user: User, kind: str, entity_id: str | None, meta: dict, district: str | None = None):
    ledger.record(db, user.id, "REPORT_EXPORTED", "report", entity_id, {"report": kind, **meta}, district)
    db.commit()


def report_pdf(r: dict) -> bytes:
    p, hc, ai = r["project"], r["human_conclusion"], r["ai_draft"]
    b = [("h1", f"Investigation report {r['case_reference']}"), ("p", f"Generated {r['generated_at']}"),
         ("p", r["disclaimer"]),
         ("h2", "1. Project details"),
         ("p", f"{p['source_project_id']} - {p['title']}\nDistrict: {p['district_name']} | Category: {p['category']} | "
               f"Status: {p['project_status']} | Sanctioned: {p['sanctioned_amount'] or 'not recorded'}"),
         ("h2", "2. Reason for review"), ("p", r["reason_for_review"]),
         ("h2", "3. Detector calculations")]
    ra = r["risk_assessment"]
    if ra:
        b.append(("p", f"Assessment {ra['id']} (config {ra['scoring_config_version']}): score "
                       f"{ra['overall_risk_score']}, band {ra['risk_band']}, coverage {ra['coverage_score']}"))
    b += [("p", f"- {x['detector_type']}: score {x['normalised_score']} ({x['severity']}) - {x['reason']}")
          for x in r["detector_calculations"]] or [("p", "No detector results available.")]
    b.append(("h2", "4. Evidence examined"))
    b += [("p", f"- {e['id']} {e['document_type']} '{e['original_filename']}' SHA-256 {e['sha256'] or 'n/a'} "
                f"[{'file stored' if e['has_file'] else 'reference only'}; last check {e['last_verify_status'] or 'never'}]")
          for e in r["evidence_examined"]] or [("p", "No evidence linked.")]
    b.append(("h2", "5. Missing information"))
    b += [("p", f"- {m}") for m in r["missing_information"]] or [("p", "None identified.")]
    b.append(("h2", "6. Reviewer observations"))
    b += [("p", f"- [{n['note_type']}] {n['created_at']}: {n['note_text']}") for n in r["reviewer_observations"]] \
        or [("p", "No notes recorded.")]
    b.append(("h2", "7. AI draft (not a finding)"))
    if ai:
        b += [("p", ai["label"]), ("p", ai.get("summary", ""))]
        b += [("p", f"Gap: {g}") for g in ai.get("gaps", [])]
        b += [("p", f"Question: {q}") for q in ai.get("verification_questions", [])]
    else:
        b.append(("p", "No AI draft generated."))
    b += [("h2", "8. Human conclusion"),
          ("p", f"Outcome: {hc['outcome'] or 'not yet recorded'}\nRationale: {hc['decision_rationale'] or '-'}"),
          ("h2", "9. Follow-up"), ("p", hc["follow_up_actions"] or "None recorded."),
          ("h2", "10. Reviewer"), ("p", (r["reviewer"] or {}).get("email") or "Unassigned"),
          ("h2", "11. Timestamps and status history"),
          ("p", f"Opened {r['timestamps']['opened_at']} | Closed {r['timestamps']['closed_at'] or '-'}")]
    b += [("p", f"- {h['changed_at']}: {h['from_status'] or '-'} -> {h['to_status']} ({h['reason'] or ''})")
          for h in r["status_history"]]
    return build_pdf(b)


def _cell(v) -> str:
    s = "" if v is None else str(v)
    return "'" + s if s[:1] in ("=", "+", "-", "@", "\t", "\r") else s


def risk_queue_csv(db: Session, user: User, filters: dict) -> tuple[str, int]:
    buf = io.StringIO()
    buf.write(f"# {DISCLAIMER}\n")
    w = csv.writer(buf)
    w.writerow(CSV_COLUMNS)
    offset, count, total = 0, 0, None
    while True:
        items, total = queue(db, user, filters, offset, 500, total_hint=total)  # COUNT only on the first page
        for a in items:
            p = a["project"]
            w.writerow([_cell(p["source_project_id"]), _cell(p["title"]), _cell(p["district_name"]), _cell(p["category"]),
                        a["risk_band"], a["overall_risk_score"] if a["overall_risk_score"] is not None else "",
                        a["coverage_score"], a["status"], _cell(a["scoring_config_version"]),
                        ";".join(a["triggered_signals"]), a["assessed_at"], str(p["is_synthetic"]).lower()])
        count += len(items)
        offset += 500
        if offset >= total or not items:
            break
    return buf.getvalue(), count
