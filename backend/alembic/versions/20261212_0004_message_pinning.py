"""Add pinning columns to messages

Revision ID: 20261212_0004
Revises: 20261212_0003
Create Date: 2026-12-12 16:35:00
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "20261212_0004"
down_revision: Union[str, Sequence[str], None] = "20261212_0003"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "messages",
        sa.Column("is_pinned", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.add_column("messages", sa.Column("pinned_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("messages", sa.Column("pinned_by_id", sa.Integer(), nullable=True))
    op.create_foreign_key(
        "fk_messages_pinned_by_id",
        "messages",
        "users",
        ["pinned_by_id"],
        ["id"],
        ondelete="SET NULL",
    )


def downgrade() -> None:
    op.drop_constraint("fk_messages_pinned_by_id", "messages", type_="foreignkey")
    op.drop_column("messages", "pinned_by_id")
    op.drop_column("messages", "pinned_at")
    op.drop_column("messages", "is_pinned")
