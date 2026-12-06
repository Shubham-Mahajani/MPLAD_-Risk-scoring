"""Query-shape guards (no database): record the SQL the services emit and assert eager loads / query budgets."""
from types import SimpleNamespace

from sqlalchemy.dialects import postgresql

from app.features.dashboard import service as dashboard
from app.features.ingestion import service as ingestion
from app.features.project_management import service as pm
from app.features.risk_analysis import service as risk
from app.shared.enums import Role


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


def test_scope_lookup_is_memoised_per_session():
    db = RecordingSession()
    user = _user()
    user.jurisdictions = [SimpleNamespace(id="jur_1")]
    pm.visibility_clause(db, user)
    pm.visibility_clause(db, user)
    assert len([s for s in db.statements if "FROM jurisdictions" in s]) == 1


def test_risk_queue_count_has_no_wrapping_subquery():
    db = RecordingSession()
    risk.queue(db, _user(), {}, 0, 20)
    count_sql = db.statements[0]
    assert count_sql.startswith("SELECT count(*)") and "AS anon_1" not in count_sql
    assert "LEFT OUTER JOIN jurisdictions" in db.statements[1]


def test_dashboard_query_budget_for_auditor():
    db = RecordingSession()
    dashboard.summary(db, _user(Role.DISTRICT_AUDITOR))
    assert len(db.statements) <= 10  # status, bands/district, triggers, coverage, investigations, paid, progress, districts, activity
    assert not any("sum(projects.sanctioned_amount)" in s and "GROUP BY" not in s for s in db.statements)


def test_ingestion_list_strips_heavy_summary_in_sql():
    db = RecordingSession()
    ingestion.list_batches(db, _user(Role.DISTRICT_AUDITOR), 0, 20)
    page = db.statements[1]
    assert "ingestion_batches.validation_summary -" in page
    assert "ingestion_batches.original_file," not in page and "ingestion_batches.original_file " not in page
