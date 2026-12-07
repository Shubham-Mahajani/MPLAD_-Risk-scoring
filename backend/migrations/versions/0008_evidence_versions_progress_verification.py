"""Evidence versioning (document groups) and progress verification by an authority.

Revision ID: 0008_evidence_versions_progress_verification
Revises: 0007_query_optimisation

evidence_documents: document_group_id / is_current / supersedes_id / change_note. Every existing row becomes its own
group (document_group_id = id) and the current version.

progress_updates: verified_physical_progress / verified_by_user_id / verified_at / verification_note, and
verification_status is normalised to UNVERIFIED | VERIFIED | REJECTED.

Everything runs in the single transaction opened by env.py and is idempotent (IF [NOT] EXISTS, constraints are
dropped-if-exists then re-added). The new tables need no RLS work: both tables already have RLS from 0002.

Downgrade note: the status normalisation (NULL / '' / unknown values -> 'UNVERIFIED') and the backfill of
verified_* values cannot be reversed; the original legacy status strings are not retained. Downgrade drops the new
columns, so any REJECTED rows are mapped to 'UNVERIFIED' first. Superseded document versions are kept as
ordinary rows (they all revert to being plain, separate documents); no data rows are deleted.
"""
from alembic import op

revision = "0008_evidence_versions_progress_verification"
down_revision = "0007_query_optimisation"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # This revision id is 43 chars; alembic_version.version_num is VARCHAR(32) by default, so the version bump at the
    # end of this migration would fail with "value too long" on a fresh PostgreSQL. Widen it first (idempotent).
    op.execute("ALTER TABLE alembic_version ALTER COLUMN version_num TYPE VARCHAR(64)")
    # ---- evidence_documents -------------------------------------------------------------------------------------
    op.execute("ALTER TABLE evidence_documents ADD COLUMN IF NOT EXISTS document_group_id VARCHAR(40)")
    op.execute("ALTER TABLE evidence_documents ADD COLUMN IF NOT EXISTS is_current BOOLEAN DEFAULT true")
    op.execute("ALTER TABLE evidence_documents ADD COLUMN IF NOT EXISTS supersedes_id VARCHAR(40)")
    op.execute("ALTER TABLE evidence_documents ADD COLUMN IF NOT EXISTS change_note TEXT")
    # Backfill: every legacy row is its own document group and the current version.
    op.execute("UPDATE evidence_documents SET document_group_id = id WHERE document_group_id IS NULL")
    op.execute("UPDATE evidence_documents SET is_current = true WHERE is_current IS NULL")
    op.execute("ALTER TABLE evidence_documents ALTER COLUMN document_group_id SET NOT NULL")
    op.execute("ALTER TABLE evidence_documents ALTER COLUMN is_current SET DEFAULT true")
    op.execute("ALTER TABLE evidence_documents ALTER COLUMN is_current SET NOT NULL")
    op.execute("ALTER TABLE evidence_documents DROP CONSTRAINT IF EXISTS fk_evidence_supersedes_id")
    op.execute("ALTER TABLE evidence_documents ADD CONSTRAINT fk_evidence_supersedes_id "
               "FOREIGN KEY (supersedes_id) REFERENCES evidence_documents (id)")
    op.execute("ALTER TABLE evidence_documents DROP CONSTRAINT IF EXISTS uq_evidence_group_version")
    op.execute("ALTER TABLE evidence_documents ADD CONSTRAINT uq_evidence_group_version "
               "UNIQUE (document_group_id, version)")
    op.execute("CREATE UNIQUE INDEX IF NOT EXISTS uq_evidence_group_current "
               "ON evidence_documents (document_group_id) WHERE is_current")
    op.execute("CREATE INDEX IF NOT EXISTS ix_evidence_group ON evidence_documents (document_group_id, version DESC)")

    # ---- progress_updates ---------------------------------------------------------------------------------------
    op.execute("ALTER TABLE progress_updates ADD COLUMN IF NOT EXISTS verified_physical_progress NUMERIC(5, 2)")
    op.execute("ALTER TABLE progress_updates ADD COLUMN IF NOT EXISTS verified_by_user_id VARCHAR(40)")
    op.execute("ALTER TABLE progress_updates ADD COLUMN IF NOT EXISTS verified_at TIMESTAMP WITH TIME ZONE")
    op.execute("ALTER TABLE progress_updates ADD COLUMN IF NOT EXISTS verification_note TEXT")
    # Normalise legacy status strings (irreversible): keep VERIFIED / REJECTED, everything else is UNVERIFIED.
    op.execute("UPDATE progress_updates SET verification_status = 'UNVERIFIED' "
               "WHERE verification_status IS NULL OR verification_status NOT IN ('UNVERIFIED', 'VERIFIED', 'REJECTED')")
    # Legacy VERIFIED rows: verified figure = reported figure, verified at the time the row was created.
    op.execute("UPDATE progress_updates SET verified_physical_progress = reported_physical_progress "
               "WHERE verification_status = 'VERIFIED' AND verified_physical_progress IS NULL")
    op.execute("UPDATE progress_updates SET verified_at = created_at "
               "WHERE verification_status = 'VERIFIED' AND verified_at IS NULL")
    op.execute("ALTER TABLE progress_updates ALTER COLUMN verification_status SET DEFAULT 'UNVERIFIED'")
    op.execute("ALTER TABLE progress_updates ALTER COLUMN verification_status SET NOT NULL")
    op.execute("ALTER TABLE progress_updates DROP CONSTRAINT IF EXISTS ck_progress_verification_status")
    op.execute("ALTER TABLE progress_updates ADD CONSTRAINT ck_progress_verification_status "
               "CHECK (verification_status IN ('UNVERIFIED', 'VERIFIED', 'REJECTED'))")
    op.execute("ALTER TABLE progress_updates DROP CONSTRAINT IF EXISTS ck_progress_verified_range")
    op.execute("ALTER TABLE progress_updates ADD CONSTRAINT ck_progress_verified_range "
               "CHECK (verified_physical_progress IS NULL OR verified_physical_progress BETWEEN 0 AND 100)")
    op.execute("ALTER TABLE progress_updates DROP CONSTRAINT IF EXISTS fk_progress_verified_by_user_id")
    op.execute("ALTER TABLE progress_updates ADD CONSTRAINT fk_progress_verified_by_user_id "
               "FOREIGN KEY (verified_by_user_id) REFERENCES users (id)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_progress_verification_project "
               "ON progress_updates (verification_status, project_id)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_progress_project_date "
               "ON progress_updates (project_id, progress_date DESC)")


def downgrade() -> None:
    # ---- progress_updates (reverse order) -----------------------------------------------------------------------
    op.execute("DROP INDEX IF EXISTS ix_progress_project_date")
    op.execute("DROP INDEX IF EXISTS ix_progress_verification_project")
    op.execute("ALTER TABLE progress_updates DROP CONSTRAINT IF EXISTS fk_progress_verified_by_user_id")
    op.execute("ALTER TABLE progress_updates DROP CONSTRAINT IF EXISTS ck_progress_verified_range")
    op.execute("ALTER TABLE progress_updates DROP CONSTRAINT IF EXISTS ck_progress_verification_status")
    # REJECTED did not exist before this revision; the legacy column had no such value.
    op.execute("UPDATE progress_updates SET verification_status = 'UNVERIFIED' WHERE verification_status = 'REJECTED'")
    op.execute("ALTER TABLE progress_updates ALTER COLUMN verification_status DROP NOT NULL")
    op.execute("ALTER TABLE progress_updates ALTER COLUMN verification_status DROP DEFAULT")
    op.execute("ALTER TABLE progress_updates DROP COLUMN IF EXISTS verification_note")
    op.execute("ALTER TABLE progress_updates DROP COLUMN IF EXISTS verified_at")
    op.execute("ALTER TABLE progress_updates DROP COLUMN IF EXISTS verified_by_user_id")
    op.execute("ALTER TABLE progress_updates DROP COLUMN IF EXISTS verified_physical_progress")

    # ---- evidence_documents (reverse order) ---------------------------------------------------------------------
    op.execute("DROP INDEX IF EXISTS ix_evidence_group")
    op.execute("DROP INDEX IF EXISTS uq_evidence_group_current")
    op.execute("ALTER TABLE evidence_documents DROP CONSTRAINT IF EXISTS uq_evidence_group_version")
    op.execute("ALTER TABLE evidence_documents DROP CONSTRAINT IF EXISTS fk_evidence_supersedes_id")
    op.execute("ALTER TABLE evidence_documents DROP COLUMN IF EXISTS change_note")
    op.execute("ALTER TABLE evidence_documents DROP COLUMN IF EXISTS supersedes_id")
    op.execute("ALTER TABLE evidence_documents DROP COLUMN IF EXISTS is_current")
    op.execute("ALTER TABLE evidence_documents DROP COLUMN IF EXISTS document_group_id")
