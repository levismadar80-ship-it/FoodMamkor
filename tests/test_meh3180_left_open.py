"""MEH-3180: one rule says who is a launch joiner, for the charge and for what
the admin is told to expect.
"""

from datetime import date, datetime, timezone

import pytest

from app import pricing
from app.models.billing_accounts import (
    BillingNotice,
)
from app.models.models import Producer
from app.services import (
    billing_month,
    billing_summary,
)
from app.services.billing_summary import Month
from test_meh3180_closing import (  # noqa: F401 — fixtures
    delete_page,
    leave,
    mid_april,
    rows_of,
)
from test_meh3180_monthly_summary import (  # noqa: F401 — fixtures
    BILLED_FROM,
    admin,
    approve,
    billed,
    book,
    clock,
    mail,
    owner,
    run,
    switched_on,
)
from test_meh3180_running_account import days  # noqa: F401

# ---------- the launch joiner's rate ----------


@pytest.mark.parametrize(
    ("over_from", "ended", "rate"),
    [
        (None, None, "reduced"),
        (date(2027, 1, 1), None, "reduced"),
        (date(2020, 1, 1), None, "full"),
        (None, date(2027, 2, 28), "full"),
        (None, date(2027, 3, 1), "reduced"),
    ],
)
def test_the_admin_is_told_to_expect_what_the_statement_charges(  # noqa: PLR0913
    db,
    owner,  # noqa: F811
    switched_on,  # noqa: F811
    monkeypatch,
    over_from,
    ended,
    rate,
):
    """The two compute it apart: a rate that moves in one must move in both.
    `ended` = the last day of the notice that ends the joiner's months."""
    monkeypatch.setattr(pricing, "LAUNCH_OVER_FROM", over_from)
    if ended:
        db.add(
            BillingNotice(
                producer_id=owner.producer_id,
                producer_ref=owner.producer_id,
                kind="joiner_end",
                sent_at=datetime(2027, 1, 1, tzinfo=timezone.utc),
                price_list_version=1,
                ends_on=ended,
            )
        )
    book(db, owner, 1500, day=date(2027, 3, 10))
    book(db, owner, 333, day=date(2027, 3, 12))
    march = Month(2027, 3)
    expected = billing_summary.overview(db, march)["expected_commission_agorot"]
    producer = db.get(Producer, owner.producer_id)
    charged = billing_month.compute(db, producer, march).commission_agorot
    full = 6665
    assert expected == charged > 0
    assert (charged == full) == (rate == "full")
