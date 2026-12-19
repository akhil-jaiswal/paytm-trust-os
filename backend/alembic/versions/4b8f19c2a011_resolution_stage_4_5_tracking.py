"""resolution_stage_4_5_tracking

Revision ID: 4b8f19c2a011
Revises: 32608574fb2a
Create Date: 2026-12-20 00:45:00.000000
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

revision: str = '4b8f19c2a011'
down_revision: str | Sequence[str] | None = '32608574fb2a'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        'resolutions',
        sa.Column('workflow_stage', sa.Integer(), nullable=False, server_default='2'),
    )
    op.add_column(
        'resolutions',
        sa.Column('draft_reviewed_at', sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_column('resolutions', 'draft_reviewed_at')
    op.drop_column('resolutions', 'workflow_stage')
