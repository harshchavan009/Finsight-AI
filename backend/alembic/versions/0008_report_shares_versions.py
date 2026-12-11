"""Add report versioning and revocable private share tokens.

Revision ID: 0008_report_shares_versions
Revises: 0007_accounts_watchlists_notes
Create Date: 2026-12-11
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0008_report_shares_versions"
down_revision: str | None = "0007_accounts_watchlists_notes"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("research_reports", sa.Column("user_id", sa.Integer(), nullable=True))
    op.add_column(
        "research_reports",
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
    )
    op.create_foreign_key(
        "fk_research_reports_user_id",
        "research_reports",
        "users",
        ["user_id"],
        ["id"],
        ondelete="SET NULL",
    )

    op.create_table(
        "report_share_tokens",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "report_id",
            sa.String(length=64),
            sa.ForeignKey("research_reports.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("token_hash", sa.String(length=128), nullable=False, unique=True),
        sa.Column("token_hint", sa.String(length=32), nullable=False),
        sa.Column("is_revoked", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
    )
    op.create_index("ix_report_share_tokens_report_id", "report_share_tokens", ["report_id"])
    op.create_index("ix_report_share_tokens_token_hash", "report_share_tokens", ["token_hash"])


def downgrade() -> None:
    op.drop_index("ix_report_share_tokens_token_hash", table_name="report_share_tokens")
    op.drop_index("ix_report_share_tokens_report_id", table_name="report_share_tokens")
    op.drop_table("report_share_tokens")

    op.drop_constraint("fk_research_reports_user_id", "research_reports", type_="foreignkey")
    op.drop_column("research_reports", "version")
    op.drop_column("research_reports", "user_id")
