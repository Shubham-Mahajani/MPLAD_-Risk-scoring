from app.features.ingestion.reader import Row, Sheet
from app.features.ingestion.validator import REQUIRED_COLUMNS, Context, validate

K, OTHER = "jur_k", "jur_o"


def ctx(**over):
    base = dict(districts={("state a", "panchgangapur"): K, ("state a", "other"): OTHER}, allowed_district_ids={K, OTHER},
                existing_projects={}, existing_payment_ids=set(), existing_progress_ids=set(),
                existing_document_ids=set(), existing_contractors={},
                agencies={"IA-K": "ia_k", "IA-O": "ia_o", "IA-N": "ia_n"},
                agency_districts={"ia_k": K, "ia_o": OTHER, "ia_n": None})
    base.update(over)
    return Context(**base)


def run(district, agency, **c):
    values = {"project_id": "P-1", "title": "Hall", "description": "d", "category": "c", "state": "State A",
              "district": district, "sanctioned_amount": "100", "quantity": 1, "unit_of_measure": "sqm",
              "project_status": "Sanctioned", "implementing_agency_id": agency}
    cols = sorted(set(values) | set(REQUIRED_COLUMNS["projects"]))
    return validate({"projects": Sheet("projects", cols, [Row(2, values)])}, ctx(**c), [])


def test_agency_in_same_district_is_accepted():
    r = run("Panchgangapur", "IA-K")
    assert len(r.accepted["projects"]) == 1
    assert r.accepted["projects"][0]["implementing_agency_id"] == "ia_k"


def test_agency_from_other_district_is_row_error():
    r = run("Panchgangapur", "IA-O")
    assert r.accepted["projects"] == []
    err = [i for i in r.issues if i["code"] == "AGENCY_DISTRICT_MISMATCH"]
    assert len(err) == 1 and err[0]["severity"] == "ERROR" and err[0]["column"] == "implementing_agency_id"
    assert "different district" in err[0]["message"]


def test_agency_without_district_is_accepted_like_assign_agency():
    assert len(run("Panchgangapur", "IA-N").accepted["projects"]) == 1


def test_legacy_context_without_agency_districts_still_works():
    c = Context(districts={("state a", "panchgangapur"): K}, allowed_district_ids={K}, existing_projects={},
                existing_payment_ids=set(), existing_progress_ids=set(), existing_document_ids=set(),
                existing_contractors={}, agencies={"IA-K": "ia_k"})
    assert c.agency_districts == {}
