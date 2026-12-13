"""Add work_submission_attachments table for multiple independent submission attachments

Revision ID: 20261213_0009
Revises: 20261213_0008
Create Date: 2026-12-13 20:06:00
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "20261213_0009"
down_revision: Union[str, Sequence[str], None] = "20261213_0008"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "work_submission_attachments",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("submission_id", sa.Integer(), nullable=False),
        sa.Column("team_id", sa.Integer(), nullable=False),
        sa.Column("uploaded_by_id", sa.Integer(), nullable=True),
        sa.Column("url", sa.String(length=500), nullable=False),
        sa.Column("public_id", sa.String(length=255), nullable=True),
        sa.Column("file_name", sa.String(length=255), nullable=False),
        sa.Column("is_image", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["submission_id"], ["work_submissions.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["team_id"], ["teams.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["uploaded_by_id"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_sub_attachments_submission", "work_submission_attachments", ["submission_id"]
    )
    op.create_index("ix_sub_attachments_team", "work_submission_attachments", ["team_id"])

    # Backfill any existing single attachments so history is 100% preserved
    op.execute(
        sa.text(
            """
            INSERT INTO work_submission_attachments
                (submission_id, team_id, uploaded_by_id, url, public_id, file_name, is_image, created_at)
            SELECT
                id,
                team_id,
                user_id,
                attachment_url,
                attachment_public_id,
                COALESCE(attachment_name, 'attachment'),
                CASE WHEN attachment_public_id IS NOT NULL THEN 1 ELSE 0 END,
                submitted_at
            FROM work_submissions
            WHERE attachment_url IS NOT NULL AND attachment_url <> ''
            """
        )
    )


def downgrade() -> None:
    op.drop_table("work_submission_attachments")
