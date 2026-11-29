"""meh4019_experience_by_arrangement

Revision ID: d7e1a3c5b9f2
Revises: b2d4f6a8c0e3
Create Date: 2026-11-29 20:00:00.000000+00:00

MEH-4019 (parent MEH-4018, Sapir approved 29/11 19:58, «מאשרת הכל»): a
workshop with no fixed date, «בתיאום מראש». Visitors leave their details
(«אני רוצה להשתתף»), and get one email when the owner opens a date.

- experiences.by_arrangement: BOOLEAN NOT NULL DEFAULT false. True = the
  page shows «מועד בתיאום מראש»; event_date is a placeholder the API sets.
  event_date stays NOT NULL on purpose (over 200 readers; the grill chose a
  flag over a nullable date).
- registrations.interest_notified_at: TIMESTAMP NULL — when this interested
  visitor was emailed that a date opened (once, ever).
- CHECK ck_registrations_status is widened with 'interested'.

Expand-only (ADR-007): a constant default, so Postgres adds the column
without rewriting the table; a nullable column; a CHECK that rejects nothing
the old one accepted. The previous container keeps working against it.

downgrade() refuses while any 'interested' row exists (the narrow CHECK
cannot hold for it). Delete those rows first, then roll back.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "d7e1a3c5b9f2"
down_revision: Union[str, None] = "b2d4f6a8c0e3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        "ALTER TABLE experiences "
        "ADD COLUMN by_arrangement BOOLEAN NOT NULL DEFAULT false;"
    )
    op.execute(
        "ALTER TABLE registrations ADD COLUMN interest_notified_at TIMESTAMP NULL;"
    )
    op.execute(
        "ALTER TABLE registrations DROP CONSTRAINT IF EXISTS ck_registrations_status;"
    )
    op.execute(
        "ALTER TABLE registrations ADD CONSTRAINT ck_registrations_status "
        "CHECK (status IN ('registered', 'cancelled', 'waitlisted', 'interested'));"
    )


def downgrade() -> None:
    interested = (
        op.get_bind()
        .execute(
            sa.text("SELECT count(*) FROM registrations WHERE status = 'interested'")
        )
        .scalar()
    )
    if interested:
        raise RuntimeError(
            f"{interested} registrations are 'interested'; delete them before "
            "downgrading MEH-4019."
        )
    op.execute(
        "ALTER TABLE registrations DROP CONSTRAINT IF EXISTS ck_registrations_status;"
    )
    op.execute(
        "ALTER TABLE registrations ADD CONSTRAINT ck_registrations_status "
        "CHECK (status IN ('registered', 'cancelled', 'waitlisted'));"
    )
    op.execute("ALTER TABLE registrations DROP COLUMN IF EXISTS interest_notified_at;")
    op.execute("ALTER TABLE experiences DROP COLUMN IF EXISTS by_arrangement;")
