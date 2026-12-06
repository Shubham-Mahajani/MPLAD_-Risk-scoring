"""Query optimisation: composite/partial indexes for audit entity filter, evidence, investigations and case timelines.

Revision ID: 0007_query_optimisation
Revises: 0006_performance_indexes

Plain (transactional) CREATE INDEX IF NOT EXISTS, same approach as 0006; the affected tables are small, so the
brief lock is negligible. Redundant single-column indexes from the models are intentionally NOT dropped here.
"""
from alembic import op
import sqlalchemy as sa

revision = "0007_query_optimisation"
down_revision = "0006_performance_indexes"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # GET /audit-events?entity_id=..., project status-before-hold lookup (entity_id + action, newest first)
    op.create_index("ix_audit_events_entity_seq", "audit_events", ["entity_id", sa.text("sequence DESC")],
                    if_not_exists=True)
    op.create_index("ix_audit_events_entity_action_seq", "audit_events",
                    ["entity_id", "action", sa.text("sequence DESC")], if_not_exists=True)
    # Evidence lists: scoped by project / investigation, ACTIVE only, newest first
    op.create_index("ix_evidence_active_project_uploaded", "evidence_documents",
                    ["project_id", sa.text("uploaded_at DESC")], postgresql_where=sa.text("record_status = 'ACTIVE'"),
                    if_not_exists=True)
    op.create_index("ix_evidence_active_investigation_uploaded", "evidence_documents",
                    ["investigation_id", "uploaded_at"], postgresql_where=sa.text("record_status = 'ACTIVE'"),
                    if_not_exists=True)
    # Investigation list: optional status filter, ORDER BY opened_at DESC
    op.create_index("ix_investigations_status_opened", "investigations",
                    ["investigation_status", sa.text("opened_at DESC")], if_not_exists=True)
    op.create_index("ix_investigations_opened", "investigations", [sa.text("opened_at DESC")], if_not_exists=True)
    # Case timelines are read ORDER BY created_at / changed_at per investigation
    op.create_index("ix_investigation_notes_inv_created", "investigation_notes",
                    ["investigation_id", "created_at"], if_not_exists=True)
    op.create_index("ix_investigation_history_inv_changed", "investigation_status_history",
                    ["investigation_id", "changed_at"], if_not_exists=True)


def downgrade() -> None:
    for name, table in [("ix_investigation_history_inv_changed", "investigation_status_history"),
                        ("ix_investigation_notes_inv_created", "investigation_notes"),
                        ("ix_investigations_opened", "investigations"),
                        ("ix_investigations_status_opened", "investigations"),
                        ("ix_evidence_active_investigation_uploaded", "evidence_documents"),
                        ("ix_evidence_active_project_uploaded", "evidence_documents"),
                        ("ix_audit_events_entity_action_seq", "audit_events"),
                        ("ix_audit_events_entity_seq", "audit_events")]:
        op.drop_index(name, table_name=table, if_exists=True)
