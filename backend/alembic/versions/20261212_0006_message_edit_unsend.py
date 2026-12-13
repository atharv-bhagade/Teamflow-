"""Add edited_at and is_unsent columns to messages

Revision ID: 20261212_0006
Revises: 20261212_0005
Create Date: 2026-12-12 23:25:00
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "20261212_0006"
down_revision: Union[str, Sequence[str], None] = "20261212_0005"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("messages", sa.Column("edited_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column(
        "messages",
        sa.Column("is_unsent", sa.Boolean(), nullable=False, server_default=sa.false()),
    )


def downgrade() -> None:
    op.drop_column("messages", "is_unsent")
    op.drop_column("messages", "edited_at")
