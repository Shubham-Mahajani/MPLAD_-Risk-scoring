"""Enable row-level security on app tables so Supabase's public Data API roles cannot read them.

The app connects as the table owner, which bypasses RLS; no policies means anon/authenticated get nothing.

Revision ID: 0002_rls_lockdown
Revises: 0001_phase1
"""
from alembic import op

revision = "0002_rls_lockdown"
down_revision = "0001_phase1"
branch_labels = None
depends_on = None

TABLES = ["jurisdictions", "implementing_agencies", "contractors", "users", "user_jurisdictions", "ingestion_batches",
          "projects", "project_assignments", "payments", "progress_updates", "evidence_documents", "audit_events",
          "alembic_version"]


def upgrade() -> None:
    for t in TABLES:
        op.execute(f'ALTER TABLE "{t}" ENABLE ROW LEVEL SECURITY')
    op.execute("""
        DO $$
        DECLARE r text;
        BEGIN
          FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
              EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', r);
              EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %I', r);
              EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I', r);
              EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I', r);
            END IF;
          END LOOP;
        END $$;
    """)


def downgrade() -> None:
    for t in TABLES:
        op.execute(f'ALTER TABLE "{t}" DISABLE ROW LEVEL SECURITY')
