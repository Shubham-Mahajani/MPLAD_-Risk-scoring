"""Generates the clearly labelled SYNTHETIC sample workbook. All names, places and amounts are fictional."""
import random
import shutil
from datetime import date, timedelta
from pathlib import Path

from openpyxl import Workbook

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "sample_data" / "synthetic_mplads_workbook.xlsx"
PUBLIC_COPY = ROOT / "frontend" / "public" / "sample_data" / "synthetic_mplads_workbook.xlsx"

DISTRICTS = [("Synthetic State Aranya", "Kestrel District", ["SYN-IA-001", "SYN-IA-002"]),
             ("Synthetic State Aranya", "Marigold District", ["SYN-IA-003"]),
             ("Synthetic State Varuna", "Northbrook District", ["SYN-IA-004"]),
             ("Synthetic State Varuna", "Saltmere District", ["SYN-IA-005"])]
WORKS = [("Community hall construction", "Community Infrastructure", "sqm", (120, 400), 18000),
         ("Rural road resurfacing", "Roads", "km", (1, 6), 2400000),
         ("Drinking water borewell with pump", "Drinking Water", "nos", (1, 3), 650000),
         ("Primary school classroom block", "Education", "sqm", (80, 240), 21000),
         ("Solar street lighting", "Energy", "nos", (20, 80), 32000),
         ("Drainage channel lining", "Sanitation", "rmt", (200, 900), 4200),
         ("Public library reading room", "Education", "sqm", (60, 150), 19500)]
STAGES = ["Advance", "First running bill", "Second running bill", "Final bill"]
CONTRACTORS = [(f"SYN-CTR-{i:03d}", f"Fictional Builders {name} (Synthetic)") for i, name in
               enumerate(["Alder", "Birch", "Cedar", "Deodar", "Elm", "Fir", "Gulmohar", "Hazel"], start=1)]


def build():
    rnd = random.Random(2026)
    wb = Workbook()
    readme = wb.active
    readme.title = "README"
    for line in ["SYNTHETIC DATA — NOT CONNECTED TO ANY GOVERNMENT SYSTEM",
                 "Every project, place, agency, contractor and amount in this workbook is fictional.",
                 "Generated for MPLADS Risk Intelligence demo and testing only.",
                 "Rows SYN-P-0058..0060 contain deliberate validation errors to demonstrate the preview."]:
        readme.append([line])

    projects = wb.create_sheet("Projects")
    projects.append(["project_id", "title", "description", "category", "state", "district", "sanctioned_amount",
                     "estimated_amount", "quantity", "unit_of_measure", "project_status", "latitude", "longitude",
                     "start_date", "expected_end_date", "implementing_agency_id", "location_name"])
    payments = wb.create_sheet("Payments")
    payments.append(["payment_id", "project_id", "amount", "payment_date", "contractor_id", "payment_stage",
                     "invoice_reference"])
    contractors = wb.create_sheet("Contractors")
    contractors.append(["contractor_id", "contractor_name", "registration_reference"])
    for cid, name in CONTRACTORS:
        contractors.append([cid, name, f"SYN-REG-{cid[-3:]}"])
    progress = wb.create_sheet("Progress")
    progress.append(["progress_id", "project_id", "progress_date", "physical_progress_percent", "milestone",
                     "verification_status"])
    documents = wb.create_sheet("Documents")
    documents.append(["document_id", "project_id", "document_type", "filename_or_reference", "document_date",
                      "description"])

    pay_n = prog_n = doc_n = 0
    for i in range(1, 58):
        state, district, agencies = DISTRICTS[(i - 1) % len(DISTRICTS)]
        title, category, unit, (qlo, qhi), unit_rate = WORKS[(i * 3) % len(WORKS)]
        qty = rnd.randint(qlo, qhi)
        rate = unit_rate * rnd.uniform(0.9, 1.15)
        if i in (7, 23, 41):
            rate *= 2.4  # cost outlier case
        sanctioned = round(qty * rate, -2)
        start = date(2025, 1, 6) + timedelta(days=rnd.randint(0, 300))
        end = start + timedelta(days=rnd.randint(120, 420))
        status = rnd.choice(["SANCTIONED", "IN_PROGRESS", "IN_PROGRESS", "COMPLETION_REPORTED", "COMPLETED"])
        pid = f"SYN-P-{i:04d}"
        incomplete = i in (12, 33)
        projects.append([pid, f"{title} — Ward {rnd.randint(1, 24)}, {district.split()[0]} (synthetic)",
                         f"Synthetic description of {title.lower()}.", category, state, district, sanctioned,
                         None if incomplete else round(sanctioned * rnd.uniform(0.95, 1.05), -2),
                         None if incomplete else qty, unit, status,
                         round(rnd.uniform(10.0, 30.0), 5), round(rnd.uniform(70.0, 90.0), 5),
                         start.isoformat(), end.isoformat(), rnd.choice(agencies),
                         f"Synthetic locality {rnd.randint(1, 99)}"])
        progress_pct = {"SANCTIONED": 0, "IN_PROGRESS": rnd.randint(15, 80), "COMPLETION_REPORTED": 100,
                        "COMPLETED": 100}[status]
        paid_ratio = progress_pct / 100 * rnd.uniform(0.85, 1.0)
        if i in (5, 18, 29, 44):
            paid_ratio, progress_pct = 0.85, 35  # payments ahead of physical progress
        contractor = CONTRACTORS[0][0] if i % 3 == 0 else rnd.choice(CONTRACTORS)[0]  # one dominant contractor
        stages = max(1, min(4, round(paid_ratio * 4))) if paid_ratio > 0 else 0
        for s in range(stages):
            pay_n += 1
            payments.append([f"SYN-PAY-{pay_n:05d}", pid, round(sanctioned * paid_ratio / stages, 2),
                             (start + timedelta(days=30 * (s + 1))).isoformat(), contractor, STAGES[s],
                             f"SYN-INV-{pay_n:05d}"])
        if status != "SANCTIONED" and not (incomplete and i == 33):
            prog_n += 1
            progress.append([f"SYN-PRG-{prog_n:05d}", pid, (start + timedelta(days=90)).isoformat(), progress_pct,
                             "Reported milestone (synthetic)", rnd.choice(["VERIFIED", "UNVERIFIED"])])
        doc_n += 1
        documents.append([f"SYN-DOC-{doc_n:05d}", pid, "Measurement book extract",
                          f"synthetic_mb_{pid.lower()}.pdf", (start + timedelta(days=60)).isoformat(),
                          "Reference only; no file attached (synthetic)."])

    projects.append(["SYN-P-0058", "Invalid district example (synthetic)", "Deliberate error row.", "Roads",
                     "Synthetic State Aranya", "Unknown District", 500000, None, 2, "km", "SANCTIONED",
                     None, None, "2025-03-01", "2025-09-01", None, None])
    projects.append(["SYN-P-0059", "Negative amount example (synthetic)", "Deliberate error row.", "Roads",
                     "Synthetic State Varuna", "Saltmere District", -1000, None, 1, "km", "SANCTIONED",
                     None, None, "2025-03-01", "2025-09-01", None, None])
    projects.append(["SYN-P-0060", "End before start example (synthetic)", "Deliberate error row.", "Energy",
                     "Synthetic State Varuna", "Northbrook District", 300000, None, 10, "nos", "In Progress",
                     None, None, "2025-08-01", "2025-02-01", None, None])
    prog_n += 1
    progress.append([f"SYN-PRG-{prog_n:05d}", "SYN-P-0002", "2025-06-01", 120, "Out-of-range example", None])

    OUT.parent.mkdir(parents=True, exist_ok=True)
    wb.save(OUT)
    PUBLIC_COPY.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy(OUT, PUBLIC_COPY)
    print(f"Wrote {OUT} and {PUBLIC_COPY}")


def build_corrected():
    """A corrected re-submission: one changed amount, one changed payment, one new project, one omitted project."""
    from openpyxl import load_workbook
    wb = load_workbook(OUT)
    ws = wb["Projects"]
    ws.cell(1, 1).value  # header row untouched
    for row in list(ws.iter_rows(min_row=2)):
        if row[0].value == "SYN-P-0001":
            row[6].value = round(row[6].value * 1.1, -2)
        if row[0].value == "SYN-P-0005":
            ws.delete_rows(row[0].row)
    ws.append(["SYN-P-0061", "Community hall extension — Ward 3, Kestrel (synthetic)", "Synthetic correction example.",
               "Community Infrastructure", "Synthetic State Aranya", "Kestrel District", 2500000, 2550000, 140, "sqm",
               "SANCTIONED", 12.5, 75.5, "2025-09-01", "2026-03-01", "SYN-IA-001", "Synthetic locality 7"])
    pays = wb["Payments"]
    for row in pays.iter_rows(min_row=2):
        if row[1].value == "SYN-P-0001":
            row[2].value = round(row[2].value + 5000, 2)
            break
    wb["README"].append(["CORRECTED VERSION: changes SYN-P-0001 and one of its payments, adds SYN-P-0061, omits SYN-P-0005."])
    out = OUT.with_name("synthetic_mplads_workbook_corrected.xlsx")
    wb.save(out)
    shutil.copy(out, PUBLIC_COPY.with_name(out.name))
    print(f"Wrote {out}")


if __name__ == "__main__":
    build()
    build_corrected()
