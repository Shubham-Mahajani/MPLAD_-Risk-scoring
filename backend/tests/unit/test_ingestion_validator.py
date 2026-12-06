from datetime import date

from app.features.ingestion.reader import Row, Sheet
from app.features.ingestion.validator import Context, summarise, validate

K, OTHER = "jur_k", "jur_o"


def ctx(**over):
    base = dict(districts={("state a", "panchgangapur"): K, ("state a", "other"): OTHER}, allowed_district_ids={K},
                existing_projects={"OLD-1": K, "FAR-1": OTHER}, existing_payment_ids={"PAY-OLD"},
                existing_progress_ids=set(), existing_document_ids=set(),
                existing_contractors={"C-1": "Sahyadri"}, agencies={"IA-1": "ia_1"})
    base.update(over)
    return Context(**base)


def project(n, **over):
    v = {"project_id": f"P-{n}", "title": "Hall", "description": "d", "category": "c", "state": "State A",
         "district": "Panchgangapur", "sanctioned_amount": "1,00,000", "quantity": 10, "unit_of_measure": "sqm",
         "project_status": "In Progress", "start_date": "2025-01-01", "expected_end_date": "2025-06-01"}
    v.update(over)
    return Row(n + 1, v)


def sheet(name, rows):
    cols = sorted({k for r in rows for k in r.values})
    from app.features.ingestion.validator import REQUIRED_COLUMNS
    cols = sorted(set(cols) | set(REQUIRED_COLUMNS[name]))
    return Sheet(name, cols, rows)


def codes(result):
    return {(i["row"], i["code"]) for i in result.issues}


def test_valid_project_is_normalised():
    r = validate({"projects": sheet("projects", [project(1)])}, ctx(), [])
    assert len(r.accepted["projects"]) == 1
    rec = r.accepted["projects"][0]
    assert str(rec["sanctioned_amount"]) == "100000" and rec["project_status"] == "IN_PROGRESS"
    assert rec["district_id"] == K and rec["start_date"] == date(2025, 1, 1)
    assert summarise(r)["can_confirm"]


def test_row_level_errors():
    rows = [project(1, sanctioned_amount=-5), project(2, district="Nowhere"), project(3, district="Other"),
            project(4, project_status="Bogus"), project(5, expected_end_date="2024-01-01"),
            project(6, latitude=95, longitude=10), project(7, project_id="OLD-1"), project(8, project_id="P-1"),
            project(9, start_date="31/13/2025")]
    r = validate({"projects": sheet("projects", rows)}, ctx(), [])
    c = codes(r)
    for expected in [(2, "NEGATIVE_AMOUNT"), (3, "UNKNOWN_REFERENCE"), (4, "OUT_OF_SCOPE"), (5, "INVALID_ENUM"),
                     (6, "DATE_ORDER"), (7, "INVALID_COORDINATES"), (9, "DUPLICATE_ID"),
                     (10, "INVALID_DATE")]:
        assert expected in c, expected
    assert [p["source_project_id"] for p in r.accepted["projects"]] == ["OLD-1"]  # classified later by the differ


def test_formula_cell_in_required_field_is_error():
    row = project(1)
    row.formulas.add("sanctioned_amount")
    r = validate({"projects": sheet("projects", [row])}, ctx(), [])
    assert (2, "FORMULA_CELL") in codes(r) and not r.accepted["projects"]


def test_missing_projects_sheet_blocks_confirmation():
    r = validate({}, ctx(), [])
    assert summarise(r)["blocking_errors"] and not summarise(r)["can_confirm"]


def test_missing_required_column_rejects_sheet():
    s = Sheet("projects", ["project_id", "title"], [project(1)])
    r = validate({"projects": s}, ctx(), [])
    assert any(i["code"] == "MISSING_COLUMN" for i in r.issues) and not summarise(r)["can_confirm"]


def test_payments_progress_documents_references():
    pays = [Row(2, {"payment_id": "PAY-1", "project_id": "P-1", "amount": "500", "payment_date": "2025-02-01",
                    "contractor_id": "C-9"}),
            Row(3, {"payment_id": "PAY-OLD", "project_id": "P-1", "amount": "1", "payment_date": "2025-02-01"}),
            Row(4, {"payment_id": "PAY-2", "project_id": "FAR-1", "amount": "1", "payment_date": "2025-02-01"}),
            Row(5, {"payment_id": "PAY-3", "project_id": "NOPE", "amount": "1", "payment_date": "2025-02-01"})]
    prog = [Row(2, {"progress_id": "PR-1", "project_id": "P-1", "progress_date": "2025-03-01",
                    "physical_progress_percent": 120})]
    docs = [Row(2, {"document_id": "D-1", "project_id": "P-1", "document_type": "MB", "filename_or_reference": "x.pdf"})]
    r = validate({"projects": sheet("projects", [project(1)]), "payments": sheet("payments", pays),
                  "progress": sheet("progress", prog), "documents": sheet("documents", docs)}, ctx(), [])
    c = codes(r)
    assert (2, "UNKNOWN_REFERENCE") in c  # unknown contractor -> warning, still accepted
    assert (4, "OUT_OF_SCOPE") in c and (5, "UNKNOWN_REFERENCE") in c
    assert [p["source_payment_id"] for p in r.accepted["payments"]] == ["PAY-1", "PAY-OLD"]
    assert r.accepted["payments"][0]["source_contractor_id"] is None
    assert r.file_ids["payments"] == {"PAY-1", "PAY-OLD", "PAY-2", "PAY-3"}
    assert not r.accepted["progress"]
    assert r.accepted["documents"] and (2, "REFERENCE_ONLY") in c


def test_rows_referencing_rejected_project_are_rejected():
    pays = [Row(2, {"payment_id": "PAY-1", "project_id": "P-1", "amount": "5", "payment_date": "2025-02-01"})]
    r = validate({"projects": sheet("projects", [project(1, sanctioned_amount="abc")]),
                  "payments": sheet("payments", pays)}, ctx(), [])
    assert (2, "REJECTED_REFERENCE") in codes(r) and not r.accepted["payments"]


def test_contractor_conflict_and_reuse():
    rows = [Row(2, {"contractor_id": "C-1", "contractor_name": "Sahyadri"}),
            Row(3, {"contractor_id": "C-1x", "contractor_name": "New"})]
    r = validate({"projects": sheet("projects", [project(1)]), "contractors": sheet("contractors", rows)}, ctx(), [])
    assert [c["source_contractor_id"] for c in r.accepted["contractors"]] == ["C-1x"]
    r2 = validate({"projects": sheet("projects", [project(1)]),
                   "contractors": sheet("contractors", [Row(2, {"contractor_id": "C-1", "contractor_name": "Other"})])},
                  ctx(), [])
    assert (2, "DUPLICATE_EXISTING") in codes(r2)
