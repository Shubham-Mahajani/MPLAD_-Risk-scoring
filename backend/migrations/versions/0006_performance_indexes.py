"""Performance indexes for scoped lists, dashboard aggregates, risk queue, and audit trail.

Revision ID: 0006_performance_indexes
Revises: 0005_phase2_3_foundation
"""
from alembic import op
import sqlalchemy as sa

revision = "0006_performance_indexes"
down_revision = "0005_phase2_3_foundation"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_index(
        "ix_projects_active_district_created",
        "projects",
        ["district_id", sa.text("created_at DESC"), "source_project_id"],
        postgresql_where=sa.text("record_status = 'ACTIVE'"),
    )
    op.create_index(
        "ix_projects_record_status_created",
        "projects",
        ["record_status", sa.text("created_at DESC"), "source_project_id"],
    )
    op.create_index(
        "ix_projects_active_status_district",
        "projects",
        ["project_status", "district_id"],
        postgresql_where=sa.text("record_status = 'ACTIVE'"),
    )
    op.create_index(
        "ix_project_assignments_active_agency",
        "project_assignments",
        ["implementing_agency_id", "project_id"],
        postgresql_where=sa.text("assignment_status = 'ACTIVE'"),
    )
    op.create_index(
        "ix_risk_assessments_latest_band_score",
        "risk_assessments",
        ["risk_band", sa.text("overall_risk_score DESC NULLS LAST"), "project_id"],
        postgresql_where=sa.text("is_latest"),
    )
    op.create_index(
        "ix_payments_project_active",
        "payments",
        ["project_id", "payment_date"],
        postgresql_where=sa.text("record_status = 'ACTIVE'"),
    )
    op.create_index(
        "ix_progress_updates_project_latest",
        "progress_updates",
        ["project_id", sa.text("progress_date DESC"), sa.text("created_at DESC")],
        postgresql_where=sa.text("record_status = 'ACTIVE'"),
    )
    op.create_index(
        "ix_audit_events_jurisdiction_seq",
        "audit_events",
        ["jurisdiction_id", sa.text("sequence DESC")],
    )
    op.create_index(
        "ix_audit_events_actor_seq",
        "audit_events",
        ["actor_user_id", sa.text("sequence DESC")],
    )
    op.create_index(
        "ix_audit_events_action_seq",
        "audit_events",
        ["action", sa.text("sequence DESC")],
    )
    op.create_index(
        "ix_ingestion_batches_uploaded_by_at",
        "ingestion_batches",
        ["uploaded_by", sa.text("uploaded_at DESC")],
    )
    op.create_index(
        "ix_ingestion_batches_uploaded_at",
        "ingestion_batches",
        [sa.text("uploaded_at DESC")],
    )


def downgrade() -> None:
    op.drop_index("ix_ingestion_batches_uploaded_at", table_name="ingestion_batches")
    op.drop_index("ix_ingestion_batches_uploaded_by_at", table_name="ingestion_batches")
    op.drop_index("ix_audit_events_action_seq", table_name="audit_events")
    op.drop_index("ix_audit_events_actor_seq", table_name="audit_events")
    op.drop_index("ix_audit_events_jurisdiction_seq", table_name="audit_events")
    op.drop_index("ix_progress_updates_project_latest", table_name="progress_updates")
    op.drop_index("ix_payments_project_active", table_name="payments")
    op.drop_index("ix_risk_assessments_latest_band_score", table_name="risk_assessments")
    op.drop_index("ix_project_assignments_active_agency", table_name="project_assignments")
    op.drop_index("ix_projects_active_status_district", table_name="projects")
    op.drop_index("ix_projects_record_status_created", table_name="projects")
    op.drop_index("ix_projects_active_district_created", table_name="projects")
