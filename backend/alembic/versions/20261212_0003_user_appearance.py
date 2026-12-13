"""Add appearance_settings column to users

Revision ID: 20261212_0003
Revises: 20261211_0002
Create Date: 2026-12-12 13:45:00
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "20261212_0003"
down_revision: Union[str, Sequence[str], None] = "20261211_0002"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("users", sa.Column("appearance_settings", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("users", "appearance_settings")
