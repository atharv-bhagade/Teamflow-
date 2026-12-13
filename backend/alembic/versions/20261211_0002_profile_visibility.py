"""Add visibility_settings column to users

Revision ID: 20261211_0002
Revises: 20261210_0001
Create Date: 2026-12-11 23:25:00
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "20261211_0002"
down_revision: Union[str, Sequence[str], None] = "20261210_0001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("users", sa.Column("visibility_settings", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("users", "visibility_settings")
