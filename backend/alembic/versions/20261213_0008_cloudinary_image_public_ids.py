"""Add Cloudinary image URL and public_id columns to users, teams, and work_submissions

Revision ID: 20261213_0008
Revises: 20261213_0007
Create Date: 2026-12-13 19:35:00
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "20261213_0008"
down_revision: Union[str, Sequence[str], None] = "20261213_0007"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("users", sa.Column("avatar_public_id", sa.String(length=255), nullable=True))
    op.add_column("teams", sa.Column("image_url", sa.String(length=500), nullable=True))
    op.add_column("teams", sa.Column("image_public_id", sa.String(length=255), nullable=True))
    op.add_column(
        "work_submissions",
        sa.Column("attachment_public_id", sa.String(length=255), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("work_submissions", "attachment_public_id")
    op.drop_column("teams", "image_public_id")
    op.drop_column("teams", "image_url")
    op.drop_column("users", "avatar_public_id")
