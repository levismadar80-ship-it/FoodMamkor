"""meh4080_event_no_signup

Revision ID: c4e7a2f9b1d6
Revises: 253d84bdd6cf
Create Date: 2026-12-01 01:00:00.000000+00:00

MEH-4080: an event may take no sign-up at all («בלי הרשמה» — a market, an
open day), so events.registration_method also accepts 'none'.

- ck_events_registration_method: the four MEH-2763 values + 'none'.
- experiences are untouched: a workshop keeps the four values.

Expand-only (ADR-007): the CHECK only widens, no row changes. The previous
container never writes 'none', and reading a 'none' row there falls through
to its default CTA (RegistrationCta: unknown method → the site form, which
the server then answers with registration_closed).

downgrade() turns every 'none' event into 'whatsapp' (what such events used
before MEH-4080) and narrows the CHECK back.
"""

from typing import Sequence, Union

from alembic import op

revision: str = "c4e7a2f9b1d6"
down_revision: Union[str, None] = "253d84bdd6cf"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_NAME = "ck_events_registration_method"
_FOUR = "('site_form', 'whatsapp', 'phone', 'external_url')"
_FIVE = "('site_form', 'whatsapp', 'phone', 'external_url', 'none')"


def upgrade() -> None:
    op.drop_constraint(_NAME, "events", type_="check")
    op.create_check_constraint(_NAME, "events", f"registration_method IN {_FIVE}")


def downgrade() -> None:
    op.execute(
        "UPDATE events SET registration_method = 'whatsapp' "
        "WHERE registration_method = 'none'"
    )
    op.drop_constraint(_NAME, "events", type_="check")
    op.create_check_constraint(_NAME, "events", f"registration_method IN {_FOUR}")
