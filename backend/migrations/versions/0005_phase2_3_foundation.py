"""Phase 2/3 foundation: investigations, notes, status history, price indices, evidence/benchmark/project columns.

Revision ID: 0005_phase2_3_foundation
Revises: 0004_risk_engine
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0005_phase2_3_foundation"
down_revision = "0004_risk_engine"
branch_labels = None
depends_on = None

NEW_TABLES = ("investigations", "investigation_notes", "investigation_status_history", "price_indices")
INV_STATUS = ["OPEN", "ASSIGNED", "UNDER_REVIEW", "AWAITING_INFORMATION", "ESCALATED", "CLOSED"]
INV_OUTCOME = ["SUBSTANTIATED_CONCERN", "NOT_SUBSTANTIATED", "INSUFFICIENT_EVIDENCE", "REFERRED_FOR_FURTHER_REVIEW",
               "CLOSED_ADMINISTRATIVELY"]
NOTE_TYPES = ["REVIEW_NOTE", "INFORMATION_REQUEST", "INFORMATION_RESPONSE", "ESCALATION_NOTE", "SYSTEM_TRANSITION"]


def _enum(values, name):
    return sa.Enum(*values, name=name, native_enum=False, create_constraint=True, length=40)


def upgrade() -> None:
    op.create_table(
        "investigations",
        sa.Column("id", sa.String(40), nullable=False),
        sa.Column("project_id", sa.String(40), nullable=False),
        sa.Column("risk_assessment_id", sa.String(40), nullable=True),
        sa.Column("opened_by_user_id", sa.String(40), nullable=False),
        sa.Column("assigned_reviewer_id", sa.String(40), nullable=True),
        sa.Column("title", sa.String(300), nullable=False),
        sa.Column("reason_for_review", sa.Text(), nullable=False),
        sa.Column("investigation_status", _enum(INV_STATUS, "investigation_status"), nullable=False),
        sa.Column("outcome", _enum(INV_OUTCOME, "investigation_outcome"), nullable=True),
        sa.Column("decision_rationale", sa.Text(), nullable=True),
        sa.Column("follow_up_actions", sa.Text(), nullable=True),
        sa.Column("ai_brief_draft", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("is_synthetic", sa.Boolean(), nullable=False),
        sa.Column("opened_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("closed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"]),
        sa.ForeignKeyConstraint(["risk_assessment_id"], ["risk_assessments.id"]),
        sa.ForeignKeyConstraint(["opened_by_user_id"], ["users.id"]),
        sa.ForeignKeyConstraint(["assigned_reviewer_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.CheckConstraint("outcome IS NULL OR (decision_rationale IS NOT NULL AND length(btrim(decision_rationale)) > 0)",
                           name="ck_investigation_outcome_rationale"),
    )
    op.create_index(op.f("ix_investigations_project_id"), "investigations", ["project_id"])
    op.create_index(op.f("ix_investigations_risk_assessment_id"), "investigations", ["risk_assessment_id"])
    op.create_index(op.f("ix_investigations_assigned_reviewer_id"), "investigations", ["assigned_reviewer_id"])

    op.create_table(
        "investigation_notes",
        sa.Column("id", sa.String(40), nullable=False),
        sa.Column("investigation_id", sa.String(40), nullable=False),
        sa.Column("author_user_id", sa.String(40), nullable=False),
        sa.Column("note_type", _enum(NOTE_TYPES, "note_type"), nullable=False),
        sa.Column("note_text", sa.Text(), nullable=False),
        sa.Column("evidence_refs", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["investigation_id"], ["investigations.id"]),
        sa.ForeignKeyConstraint(["author_user_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_investigation_notes_investigation_id"), "investigation_notes", ["investigation_id"])

    op.create_table(
        "investigation_status_history",
        sa.Column("id", sa.String(40), nullable=False),
        sa.Column("investigation_id", sa.String(40), nullable=False),
        sa.Column("from_status", sa.String(40), nullable=True),
        sa.Column("to_status", sa.String(40), nullable=False),
        sa.Column("changed_by_user_id", sa.String(40), nullable=False),
        sa.Column("reason", sa.Text(), nullable=True),
        sa.Column("changed_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["investigation_id"], ["investigations.id"]),
        sa.ForeignKeyConstraint(["changed_by_user_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_investigation_status_history_investigation_id"), "investigation_status_history",
                    ["investigation_id"])

    op.create_table(
        "price_indices",
        sa.Column("id", sa.String(40), nullable=False),
        sa.Column("index_name", sa.String(200), nullable=False),
        sa.Column("category", sa.String(200), nullable=False, server_default=""),
        sa.Column("period_year", sa.Integer(), nullable=False),
        sa.Column("period_quarter", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("index_value", sa.Numeric(14, 4), nullable=False),
        sa.Column("source_label", sa.String(300), nullable=False),
        sa.Column("is_synthetic", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("index_name", "category", "period_year", "period_quarter", name="uq_price_index_period"),
        sa.CheckConstraint("period_quarter BETWEEN 0 AND 4", name="ck_price_index_quarter"),
        sa.CheckConstraint("index_value > 0", name="ck_price_index_positive"),
    )

    # Evidence: real FK to investigations + storage/verification metadata
    op.create_foreign_key("fk_evidence_documents_investigation_id", "evidence_documents", "investigations",
                          ["investigation_id"], ["id"])
    op.create_index(op.f("ix_evidence_documents_investigation_id"), "evidence_documents", ["investigation_id"])
    op.add_column("evidence_documents", sa.Column("storage_backend", _enum(["LOCAL", "S3"], "storage_backend"),
                                                  nullable=True))
    op.add_column("evidence_documents", sa.Column("last_verified_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("evidence_documents", sa.Column("last_verify_status", sa.String(20), nullable=True))
    op.add_column("evidence_documents", sa.Column("extracted_text", sa.Text(), nullable=True))

    # Benchmarks: district/spec overrides with a case-insensitive functional unique scope
    op.add_column("benchmark_references", sa.Column("district_id", sa.String(40), nullable=True))
    op.add_column("benchmark_references", sa.Column("specification_key", sa.String(200), nullable=True))
    op.add_column("benchmark_references", sa.Column("reference_code", sa.String(100), nullable=True))
    op.create_foreign_key("fk_benchmark_references_district_id", "benchmark_references", "jurisdictions",
                          ["district_id"], ["id"])
    op.drop_constraint("uq_benchmark_scope", "benchmark_references", type_="unique")
    op.execute("CREATE UNIQUE INDEX uq_benchmark_scope_v2 ON benchmark_references "
               "(lower(category), lower(unit_of_measure), COALESCE(district_id, ''), "
               "COALESCE(specification_key, ''), valid_from)")

    # Projects: feasibility / sanction metadata
    op.add_column("projects", sa.Column("sanctioned_by_user_id", sa.String(40), nullable=True))
    op.add_column("projects", sa.Column("feasibility_notes", sa.Text(), nullable=True))
    op.add_column("projects", sa.Column("sanction_notes", sa.Text(), nullable=True))
    op.create_foreign_key("fk_projects_sanctioned_by_user_id", "projects", "users", ["sanctioned_by_user_id"], ["id"])

    for t in NEW_TABLES:
        op.execute(f'ALTER TABLE "{t}" ENABLE ROW LEVEL SECURITY')


def downgrade() -> None:
    op.drop_constraint("fk_projects_sanctioned_by_user_id", "projects", type_="foreignkey")
    op.drop_column("projects", "sanction_notes")
    op.drop_column("projects", "feasibility_notes")
    op.drop_column("projects", "sanctioned_by_user_id")

    op.execute("DROP INDEX IF EXISTS uq_benchmark_scope_v2")
    op.create_unique_constraint("uq_benchmark_scope", "benchmark_references", ["category", "unit_of_measure", "valid_from"])
    op.drop_constraint("fk_benchmark_references_district_id", "benchmark_references", type_="foreignkey")
    op.drop_column("benchmark_references", "reference_code")
    op.drop_column("benchmark_references", "specification_key")
    op.drop_column("benchmark_references", "district_id")

    op.drop_column("evidence_documents", "extracted_text")
    op.drop_column("evidence_documents", "last_verify_status")
    op.drop_column("evidence_documents", "last_verified_at")
    op.drop_column("evidence_documents", "storage_backend")
    op.drop_index(op.f("ix_evidence_documents_investigation_id"), table_name="evidence_documents")
    op.drop_constraint("fk_evidence_documents_investigation_id", "evidence_documents", type_="foreignkey")

    op.drop_table("price_indices")
    op.drop_index(op.f("ix_investigation_status_history_investigation_id"), table_name="investigation_status_history")
    op.drop_table("investigation_status_history")
    op.drop_index(op.f("ix_investigation_notes_investigation_id"), table_name="investigation_notes")
    op.drop_table("investigation_notes")
    op.drop_index(op.f("ix_investigations_assigned_reviewer_id"), table_name="investigations")
    op.drop_index(op.f("ix_investigations_risk_assessment_id"), table_name="investigations")
    op.drop_index(op.f("ix_investigations_project_id"), table_name="investigations")
    op.drop_table("investigations")
