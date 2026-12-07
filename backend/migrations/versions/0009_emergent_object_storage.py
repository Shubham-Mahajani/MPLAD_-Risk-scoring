"""Allow EMERGENT as an evidence storage backend (Emergent object storage).

Revision ID: 0009_emergent_object_storage
Revises: 0008_evidence_versions_progress_verification
"""
from alembic import op

revision = "0009_emergent_object_storage"
down_revision = "0008_evidence_versions_progress_verification"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE evidence_documents DROP CONSTRAINT IF EXISTS storage_backend")
    op.execute("ALTER TABLE evidence_documents ADD CONSTRAINT storage_backend "
               "CHECK (storage_backend IN ('LOCAL', 'S3', 'EMERGENT'))")


def downgrade() -> None:
    op.execute("ALTER TABLE evidence_documents DROP CONSTRAINT IF EXISTS storage_backend")
    op.execute("ALTER TABLE evidence_documents ADD CONSTRAINT storage_backend "
               "CHECK (storage_backend IN ('LOCAL', 'S3'))")
