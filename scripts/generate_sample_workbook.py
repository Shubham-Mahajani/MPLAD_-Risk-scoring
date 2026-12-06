"""Generates the clearly labelled SYNTHETIC sample workbook. All names, places and amounts are fictional.

Deterministic (seeded RNG). Panchgangapur District is deliberately composed to exercise every risk-detector branch:
  * Education/sqm has 8 comparable projects and no seeded benchmark, so COST_OUTLIER uses PEER_IQR; two are high outliers.
  * SYN-P-0015 / SYN-P-0016 are a nearby (<1 km), same-scope, overlapping-dates pair (DUPLICATE_SCOPE HIGH/CRITICAL);
    SYN-P-0017 has the same wording but is ~25 km away (capped, far apart).
  * One contractor holds well over 65% of the Education payment value (CONTRACTOR_CONCENTRATION).
  * SYN-P-0018/0019 payments far ahead of progress; SYN-P-0020 stale progress; SYN-P-0021 legitimate staged payment (low gap);
    SYN-P-0022/0023 incomplete (INSUFFICIENT_DATA); SYN-P-0058..0060 deliberate validation errors.
Every implementing_agency_id belongs to the project's own district (except the deliberate error rows, which have none).
"""
import random
import shutil
from datetime import date, timedelta
from pathlib import Path

from openpyxl import Workbook

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "sample_data" / "synthetic_mplads_workbook.xlsx"
PUBLIC_COPY = ROOT / "frontend" / "public" / "sample_data" / "synthetic_mplads_workbook.xlsx"

# (state, district, implementing agencies of THAT district, centre latitude, centre longitude)
# Real state names, fictional districts. Panchgangapur (Western Maharashtra) and Godavarwadi (Marathwada) are in
# Maharashtra; Malnadpur and Tungabhadrapura are in Karnataka.
DISTRICTS = [("Maharashtra", "Panchgangapur District", ["SYN-IA-001", "SYN-IA-002"], 16.65, 74.20),
             ("Maharashtra", "Godavarwadi District", ["SYN-IA-003"], 19.40, 76.00),
             ("Karnataka", "Malnadpur District", ["SYN-IA-004"], 13.90, 75.20),
             ("Karnataka", "Tungabhadrapura District", ["SYN-IA-005"], 15.20, 76.40)]
# Fictional village names (generic Marathi/Kannada style, labelled synthetic wherever shown).
VILLAGES = ["Kondhapur", "Sangamapur", "Ambegad", "Kharadwadi", "Dhamnegaon", "Bhairobawadi", "Hosahalli", "Kerehalli",
            "Gudnapura", "Madhavgad", "Shindewadi", "Nandgaon Khurd", "Basavanahalli", "Halagur", "Pimpalwadi"]
WORKS = [("Gram Panchayat community hall construction", "Community Infrastructure", "sqm", (120, 400), 18000),
         ("Shivar road CC construction", "Roads", "km", (1, 6), 2400000),
         ("Drinking water borewell with hand pump", "Drinking Water", "nos", (1, 3), 650000),
         ("Zilla Parishad school classroom block", "Education", "sqm", (80, 240), 21000),
         ("Solar street light installation", "Energy", "nos", (20, 80), 32000),
         ("Sanitation drain lining", "Sanitation", "rmt", (200, 900), 4200),
         ("Anganwadi centre building", "Education", "sqm", (60, 150), 19500)]
HALL, ROAD, WATER, SCHOOL, SOLAR, DRAIN, LIBRARY = range(7)
STAGES = ["Advance", "First running bill", "Second running bill", "Final bill"]
CONTRACTORS = [(f"SYN-CTR-{i:03d}", f"{name} (Synthetic)") for i, name in
               enumerate(["Sahyadri Infra Works", "Bhima Constructions", "Shivar Civil Works", "Mauli Builders",
                          "Ekvira Infra Projects", "Malnad Enterprises", "Hoysala Civil Contractors",
                          "Godavari Infra Works"], start=1)]
SAHYADRI, BIRCH, CEDAR = (c[0] for c in CONTRACTORS[:3])
LIVE = ["IN_PROGRESS", "COMPLETION_REPORTED", "COMPLETED"]

# Panchgangapur (district 0) layout: slot number -> options. Slots not listed here are plain filler.
PANCHGANGAPUR_SLOTS = {
    **{i: {"work": w, "status_pool": ["IN_PROGRESS", "COMPLETED"]} for i, w in zip(range(1, 7), [ROAD, SOLAR, WATER, DRAIN, ROAD, SOLAR])},
    7: {"work": SCHOOL, "rate_mult": 2.6, "contractor": SAHYADRI, "status_pool": LIVE},      # high cost outlier
    8: {"work": SCHOOL, "contractor": SAHYADRI, "status_pool": LIVE},
    9: {"work": LIBRARY, "contractor": SAHYADRI, "status_pool": LIVE},
    10: {"work": SCHOOL, "contractor": SAHYADRI, "status_pool": LIVE},
    11: {"work": SCHOOL, "contractor": SAHYADRI, "status_pool": LIVE},
    12: {"work": LIBRARY, "contractor": SAHYADRI, "status_pool": LIVE},
    13: {"work": SCHOOL, "rate_mult": 1.9, "contractor": BIRCH, "status_pool": LIVE},    # milder cost outlier
    14: {"work": SCHOOL, "contractor": CEDAR, "status_pool": LIVE},
    15: {"work": HALL, "pair": "a", "status_pool": ["IN_PROGRESS"]},                      # nearby overlapping pair
    16: {"work": HALL, "pair": "b", "status_pool": ["IN_PROGRESS"]},
    17: {"work": HALL, "pair": "far", "status_pool": ["IN_PROGRESS"]},                    # same wording, far away
    18: {"work": WATER, "gap": True},
    19: {"work": DRAIN, "gap": True},
    20: {"work": DRAIN, "stale": True},
    21: {"work": HALL, "staged": True},
    22: {"work": DRAIN, "incomplete": True},
    23: {"work": ROAD, "incomplete": True},
    24: {"work": HALL}, 25: {"work": ROAD}, 26: {"work": SOLAR}, 27: {"work": WATER}, 28: {"work": DRAIN},
}
# Other districts: plain filler with a few seeded anomalies.
OTHER_OPTIONS = {31: {"gap": True}, 44: {"gap": True}, 52: {"gap": True}, 38: {"stale": True},
                 33: {"incomplete": True}, 41: {"rate_mult": 2.4}, 47: {"rate_mult": 2.4}, 53: {"rate_mult": 2.4}}
PAIR_DESC = ("Construction of a single-storey community hall with meeting room and storage block "
             "at the Gram Panchayat ground (synthetic).")


def build():
    rnd = random.Random(2026)
    wb = Workbook()
    readme = wb.active
    readme.title = "README"
    for line in ["SYNTHETIC DATA — NOT CONNECTED TO ANY GOVERNMENT SYSTEM",
                 "Every project, place, agency, contractor and amount in this workbook is fictional.",
                 "Generated for MPLADS Risk Intelligence demo and testing only. Risk outputs are review-priority "
                 "signals requiring verification, not findings.",
                 "Rows SYN-P-0058..0060 contain deliberate validation errors to demonstrate the preview.",
                 "Panchgangapur District (SYN-P-0001..0028) is composed to exercise every detector: peer cost outliers, a "
                 "nearby overlapping pair, contractor concentration, payment-progress gaps, stale progress, a legitimate "
                 "staged payment and incomplete records."]:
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
    other_n = 0
    for i in range(1, 58):
        if i <= 28:
            d_idx, o = 0, PANCHGANGAPUR_SLOTS[i]
        else:
            d_idx, o = 1 + other_n % 3, OTHER_OPTIONS.get(i, {})
            other_n += 1
        state, district, agencies, clat, clon = DISTRICTS[d_idx]
        title, category, unit, (qlo, qhi), unit_rate = WORKS[o["work"] if "work" in o else (i * 3) % len(WORKS)]
        qty = rnd.randint(qlo, qhi)
        spread = (0.92, 1.08) if o.get("status_pool") else (0.9, 1.15)
        rate = unit_rate * rnd.uniform(*spread) * o.get("rate_mult", 1.0)
        sanctioned = round(qty * rate, -2)
        start = date(2025, 1, 6) + timedelta(days=rnd.randint(0, 300))
        end = start + timedelta(days=rnd.randint(120, 420))
        status = rnd.choice(o.get("status_pool") or ["SANCTIONED", "IN_PROGRESS", "IN_PROGRESS", "COMPLETION_REPORTED",
                                                     "COMPLETED"])
        lat, lon = clat + rnd.uniform(-0.25, 0.25), clon + rnd.uniform(-0.25, 0.25)
        ward, desc = rnd.randint(1, 24), f"Synthetic description of {title.lower()}."
        incomplete = o.get("incomplete", False)
        if incomplete:
            status = "SANCTIONED"
        if o.get("gap") or o.get("stale") or o.get("staged"):
            status = "IN_PROGRESS"
        pair = o.get("pair")
        if pair:
            ward, desc = 9, PAIR_DESC
            if pair in ("a", "b"):
                lat, lon = 16.7000 + (0.004 if pair == "b" else 0.0), 74.2500 + (0.003 if pair == "b" else 0.0)
                start, end = date(2025, 3, 3) + timedelta(days=5 if pair == "b" else 0), date(2025, 12, 15)
                qty = 240 if pair == "a" else 250
                sanctioned = round(qty * unit_rate * (1.0 if pair == "a" else 1.02), -2)
            else:
                lat, lon = 16.7000 + 0.22, 74.2500 + 0.10
                start, end = date(2025, 3, 8), date(2025, 12, 20)
        pid = f"SYN-P-{i:04d}"
        label = f"{ward} extension" if pair == "b" else ward
        projects.append([pid, f"{title} — Ward {label}, {district.split()[0]} (synthetic)", desc, category, state,
                         district, sanctioned,
                         None if incomplete else round(sanctioned * rnd.uniform(0.95, 1.05), -2),
                         None if incomplete else qty, unit, status,
                         None if incomplete else round(lat, 5), None if incomplete else round(lon, 5),
                         start.isoformat(), end.isoformat(), rnd.choice(agencies),
                         f"{VILLAGES[rnd.randint(1, 99) % len(VILLAGES)]} (synthetic locality)"])
        progress_pct = {"SANCTIONED": 0, "IN_PROGRESS": rnd.randint(15, 80), "COMPLETION_REPORTED": 100,
                        "COMPLETED": 100}[status]
        paid_ratio = progress_pct / 100 * rnd.uniform(0.85, 1.0)
        verification = rnd.choice(["VERIFIED", "UNVERIFIED"])
        pay_gap_days, progress_offset = 30, 90
        if o.get("gap"):
            paid_ratio, progress_pct, verification = 0.85, 35, "VERIFIED"   # payments ahead of physical progress
        elif o.get("stale"):
            paid_ratio, progress_pct, verification = 0.80, 40, "VERIFIED"
            pay_gap_days, progress_offset = 90, 20                          # progress report >180 days older than last payment
        elif o.get("staged"):
            paid_ratio, progress_pct, verification = 0.40, 30, "VERIFIED"   # advance + first bill; gap within tolerance
        elif incomplete:
            paid_ratio = 0.0
        elif o.get("status_pool"):
            verification = "VERIFIED"
        contractor = o.get("contractor") or (CONTRACTORS[0][0] if i % 3 == 0 and d_idx else
                                             rnd.choice(CONTRACTORS[1:] if d_idx == 0 else CONTRACTORS)[0])
        stages = 2 if o.get("staged") else (max(1, min(4, round(paid_ratio * 4))) if paid_ratio > 0 else 0)
        if o.get("stale") or o.get("gap"):
            stages = 4
        for s in range(stages):
            pay_n += 1
            payments.append([f"SYN-PAY-{pay_n:05d}", pid, round(sanctioned * paid_ratio / stages, 2),
                             (start + timedelta(days=pay_gap_days * (s + 1))).isoformat(), contractor, STAGES[s],
                             f"SYN-INV-{pay_n:05d}"])
        if status != "SANCTIONED":
            prog_n += 1
            progress.append([f"SYN-PRG-{prog_n:05d}", pid, (start + timedelta(days=progress_offset)).isoformat(),
                             progress_pct, "Reported milestone (synthetic)", verification])
        doc_n += 1
        documents.append([f"SYN-DOC-{doc_n:05d}", pid, "Measurement book extract",
                          f"synthetic_mb_{pid.lower()}.pdf", (start + timedelta(days=60)).isoformat(),
                          "Reference only; no file attached (synthetic)."])

    projects.append(["SYN-P-0058", "Invalid district example (synthetic)", "Deliberate error row.", "Roads",
                     "Maharashtra", "Unknown District", 500000, None, 2, "km", "SANCTIONED",
                     None, None, "2025-03-01", "2025-09-01", None, None])
    projects.append(["SYN-P-0059", "Negative amount example (synthetic)", "Deliberate error row.", "Roads",
                     "Karnataka", "Tungabhadrapura District", -1000, None, 1, "km", "SANCTIONED",
                     None, None, "2025-03-01", "2025-09-01", None, None])
    projects.append(["SYN-P-0060", "End before start example (synthetic)", "Deliberate error row.", "Energy",
                     "Karnataka", "Malnadpur District", 300000, None, 10, "nos", "In Progress",
                     None, None, "2025-08-01", "2025-02-01", None, None])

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
    for row in list(ws.iter_rows(min_row=2)):
        if row[0].value == "SYN-P-0001":
            row[6].value = round(row[6].value * 1.1, -2)
        if row[0].value == "SYN-P-0005":
            ws.delete_rows(row[0].row)
    ws.append(["SYN-P-0061", "Community hall extension — Ward 3, Panchgangapur (synthetic)", "Synthetic correction example.",
               "Community Infrastructure", "Maharashtra", "Panchgangapur District", 2500000, 2550000, 140, "sqm",
               "SANCTIONED", 16.7, 74.3, "2025-09-01", "2026-03-01", "SYN-IA-001", "Madhavgarh (synthetic locality)"])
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
