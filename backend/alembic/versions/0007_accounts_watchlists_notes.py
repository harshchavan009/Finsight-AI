"""Expand users auth, per-user watchlists, saved screens, and analyst notes.

Revision ID: 0007_accounts_watchlists_notes
Revises: 0006_users_auth
Create Date: 2026-12-11
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0007_accounts_watchlists_notes"
down_revision: str | None = "0006_users_auth"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("is_verified", sa.Boolean(), nullable=False, server_default=sa.text("false")),
    )
    op.add_column("users", sa.Column("verification_token_hash", sa.String(length=128), nullable=True))
    op.add_column(
        "users",
        sa.Column("verification_expires_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column("users", sa.Column("reset_token_hash", sa.String(length=128), nullable=True))
    op.add_column(
        "users", sa.Column("reset_expires_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column("users", sa.Column("oauth_provider", sa.String(length=32), nullable=True))
    op.add_column("users", sa.Column("oauth_subject", sa.String(length=255), nullable=True))

    # Migrate watchlist_items to surrogate id + optional user_id + inline note
    op.drop_constraint("watchlist_items_pkey", "watchlist_items", type_="primary")
    op.add_column(
        "watchlist_items",
        sa.Column("id", sa.Integer(), sa.Identity(always=False), nullable=False),
    )
    op.create_primary_key("watchlist_items_pkey", "watchlist_items", ["id"])
    op.add_column("watchlist_items", sa.Column("user_id", sa.Integer(), nullable=True))
    op.add_column("watchlist_items", sa.Column("note", sa.Text(), nullable=True))
    op.create_foreign_key(
        "fk_watchlist_items_user_id",
        "watchlist_items",
        "users",
        ["user_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.create_index("ix_watchlist_items_ticker", "watchlist_items", ["ticker"])
    op.create_index("ix_watchlist_items_user_id", "watchlist_items", ["user_id"])
    op.execute(
        "CREATE UNIQUE INDEX uq_watchlist_user_ticker ON watchlist_items (user_id, ticker) WHERE user_id IS NOT NULL"
    )
    op.execute(
        "CREATE UNIQUE INDEX uq_watchlist_public_ticker ON watchlist_items (ticker) WHERE user_id IS NULL"
    )

    op.create_table(
        "saved_screens",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("filters_json", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("tickers_json", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
    )
    op.create_index("ix_saved_screens_user_id", "saved_screens", ["user_id"])

    op.create_table(
        "analyst_notes",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("ticker", sa.String(length=16), nullable=False),
        sa.Column("title", sa.String(length=160), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
    )
    op.create_index("ix_analyst_notes_user_id", "analyst_notes", ["user_id"])
    op.create_index("ix_analyst_notes_ticker", "analyst_notes", ["ticker"])


def downgrade() -> None:
    op.drop_index("ix_analyst_notes_ticker", table_name="analyst_notes")
    op.drop_index("ix_analyst_notes_user_id", table_name="analyst_notes")
    op.drop_table("analyst_notes")
    op.drop_index("ix_saved_screens_user_id", table_name="saved_screens")
    op.drop_table("saved_screens")

    op.execute("DROP INDEX IF EXISTS uq_watchlist_public_ticker")
    op.execute("DROP INDEX IF EXISTS uq_watchlist_user_ticker")
    op.drop_index("ix_watchlist_items_user_id", table_name="watchlist_items")
    op.drop_index("ix_watchlist_items_ticker", table_name="watchlist_items")
    op.drop_constraint("fk_watchlist_items_user_id", "watchlist_items", type_="foreignkey")
    op.drop_constraint("watchlist_items_pkey", "watchlist_items", type_="primary")
    op.drop_column("watchlist_items", "note")
    op.drop_column("watchlist_items", "user_id")
    op.drop_column("watchlist_items", "id")
    op.create_primary_key("watchlist_items_pkey", "watchlist_items", ["ticker"])

    op.drop_column("users", "oauth_subject")
    op.drop_column("users", "oauth_provider")
    op.drop_column("users", "reset_expires_at")
    op.drop_column("users", "reset_token_hash")
    op.drop_column("users", "verification_expires_at")
    op.drop_column("users", "verification_token_hash")
    op.drop_column("users", "is_verified")
