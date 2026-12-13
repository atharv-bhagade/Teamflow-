"""Add Automatic Leadership Succession columns and leadership_transfers table

Revision ID: 20261212_0005
Revises: 20261212_0004
Create Date: 2026-12-12 23:10:00
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "20261212_0005"
down_revision: Union[str, Sequence[str], None] = "20261212_0004"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("teams", sa.Column("backup_leader_id", sa.Integer(), nullable=True))
    op.add_column(
        "teams",
        sa.Column("inactivity_days", sa.Integer(), nullable=False, server_default="15"),
    )
    op.add_column(
        "teams",
        sa.Column(
            "leader_last_active_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
    )
    op.add_column(
        "teams",
        sa.Column("backup_prompt_dismissed_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "teams",
        sa.Column("inactivity_alert_sent_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_teams_backup_leader_id", "teams", ["backup_leader_id"], unique=False)
    op.create_foreign_key(
        "fk_teams_backup_leader_id",
        "teams",
        "users",
        ["backup_leader_id"],
        ["id"],
        ondelete="SET NULL",
    )

    op.create_table(
        "leadership_transfers",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("team_id", sa.Integer(), nullable=False),
        sa.Column("from_user_id", sa.Integer(), nullable=True),
        sa.Column("to_user_id", sa.Integer(), nullable=True),
        sa.Column(
            "transfer_type",
            sa.Enum("manual", "automatic", "recovery", name="leadership_transfer_type"),
            nullable=False,
        ),
        sa.Column("reason", sa.String(length=255), nullable=False),
        sa.Column(
            "transferred_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["team_id"], ["teams.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["from_user_id"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["to_user_id"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_leadership_transfers_team_time",
        "leadership_transfers",
        ["team_id", "transferred_at"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_table("leadership_transfers")
    op.drop_constraint("fk_teams_backup_leader_id", "teams", type_="foreignkey")
    op.drop_index("ix_teams_backup_leader_id", table_name="teams")
    op.drop_column("teams", "inactivity_alert_sent_at")
    op.drop_column("teams", "backup_prompt_dismissed_at")
    op.drop_column("teams", "leader_last_active_at")
    op.drop_column("teams", "inactivity_days")
    op.drop_column("teams", "backup_leader_id")
