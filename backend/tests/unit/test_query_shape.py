"""Query-shape guards (no database): record the SQL the services emit and assert eager loads / query budgets."""
from types import SimpleNamespace

from sqlalchemy.dialects import postgresql

from app.features.dashboard import service as dashboard
from app.features.ingestion import service as ingestion
from app.features.project_management import service as pm
from app.features.risk_analysis import service as risk
from app.shared.enums import JurisdictionType, Role


class _Result:
    def __init__(self, scalar=None):
        self._scalar = scalar

    def all(self):
        return []

    def unique(self):
        return self

    def scalars(self):
        return self

    def one(self):
        return (None, None)

    def one_or_none(self):
        return None

    def __iter__(self):
        return iter([])


class RecordingSession:
    def __init__(self):
        self.statements, self.info = [], {}

    def _rec(self, stmt):
        self.statements.append(str(stmt.compile(dialect=postgresql.dialect())))

    def scalars(self, stmt):
        self._rec(stmt)
        return _Result()

    def execute(self, stmt, *a, **k):
        self._rec(stmt)
        return _Result()

    def scalar(self, stmt):
        self._rec(stmt)
        return 0


def _user(role=Role.DISTRICT_AUTHORITY):
    return SimpleNamespace(id="u1", role=role, jurisdictions=[], agency_id=None)


def test_project_list_is_one_count_plus_one_eager_page():
    db = RecordingSession()
    pm.list_projects(db, _user(), {}, 0, 20)
    assert len(db.statements) == 2
    page = db.statements[1]
    assert "LEFT OUTER JOIN jurisdictions" in page and "LEFT OUTER JOIN implementing_agencies" in page
    for heavy in ("projects.specifications", "projects.original_values", "projects.description"):
        assert heavy not in page


def test_project_facets_is_single_distinct_query():
    db = RecordingSession()
    pm.project_facets(db, _user())
    assert len(db.statements) == 1
    assert "SELECT DISTINCT" in db.statements[0]


def test_scope_lookup_is_memoised_per_session():
    db = RecordingSession()
    user = _user()
    user.jurisdictions = [SimpleNamespace(id="jur_1")]
    pm.visibility_clause(db, user)
    pm.visibility_clause(db, user)
    assert len([s for s in db.statements if "FROM jurisdictions" in s]) == 1


def test_scope_lookup_skips_query_when_jurisdictions_already_loaded():
    db = RecordingSession()
    user = _user()
    user.jurisdictions = [SimpleNamespace(id="jur_1", jurisdiction_type=JurisdictionType.DISTRICT, parent_jurisdiction_id="st_1")]
    assert pm.user_districts(db, user) == {"jur_1"}
    assert len(db.statements) == 0


def test_risk_queue_count_has_no_wrapping_subquery_and_eager_loads_detectors():
    db = RecordingSession()
    items, total, counts = risk.queue(db, _user(), {}, 0, 20, include_band_counts=True)
    assert items == [] and total == 0 and set(counts) == {"LOW", "MEDIUM", "HIGH", "CRITICAL", "NOT_ASSESSED"}
    assert len(db.statements) == 2
    count_sql, page_sql = db.statements[0], db.statements[1]
    assert count_sql.startswith("SELECT count(*)") and "AS anon_1" not in count_sql
    assert "GROUP BY risk_assessments.risk_band" in count_sql
    assert "LEFT OUTER JOIN jurisdictions" in page_sql
    assert "LEFT OUTER JOIN detector_results" in page_sql
    assert "LEFT OUTER JOIN scoring_configs" in page_sql
    for heavy in ("projects.specifications", "projects.original_values", "projects.description"):
        assert heavy not in page_sql


def test_dashboard_query_budget_for_auditor():
    db = RecordingSession()
    user = _user(Role.DISTRICT_AUDITOR)
    user.jurisdictions = [SimpleNamespace(id="jur_1", jurisdiction_type=JurisdictionType.DISTRICT, parent_jurisdiction_id="st_1")]
    dashboard.summary(db, user)
    assert len(db.statements) <= 6
    assert not any("sum(projects.sanctioned_amount)" in s and "GROUP BY" not in s for s in db.statements)
    audit_sql = db.statements[-1]
    assert "FROM audit_events" in audit_sql
    assert "audit_events.metadata" not in audit_sql and "audit_events.event_hash" not in audit_sql


def test_ingestion_list_strips_heavy_summary_in_sql():
    db = RecordingSession()
    ingestion.list_batches(db, _user(Role.DISTRICT_AUDITOR), 0, 20)
    page = db.statements[1]
    assert "ingestion_batches.validation_summary -" in page
    assert "ingestion_batches.original_file," not in page and "ingestion_batches.original_file " not in page
