"""MEH-3180: a page with an account is not merged away, and one rule says who is
a launch joiner.
"""

from datetime import date, datetime, timezone

import pytest

from app import pricing
from app.models.billing import BillableEvent
from app.models.billing_accounts import (
    BillingNotice,
)
from app.models.billing_payments import BillingAccountEntry
from app.models.models import Producer
from app.services import (
    billing_month,
    billing_summary,
)
from app.services.billing_summary import Month
from conftest import auth_header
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

# ---------- two owned pages become one ----------


def owed(db, ref):
    """The summaries with something to pay; the running month has nothing."""
    return [row for row in rows_of(db, ref) if row[2]]


def merge(client, admin, keep, other):  # noqa: F811
    return client.post(
        f"/admin/producers/{keep}/merge-owned",
        json={"other_producer_id": str(other)},
        headers=auth_header(admin),
    )


@pytest.fixture
def two_pages(db, owner, mid_april):  # noqa: F811
    """`owner`'s page is the one that would go; the other one stays."""
    stays = billed(db, name="משק הדגן ירושלים", email="stays@farm.co.il")
    ids = owner.producer_id, stays.producer_id
    db.query(Producer).filter(Producer.id.in_(ids)).update(
        {"phone": "0527654321"}, synchronize_session=False
    )
    # Only a page that is not public now is merged away.
    db.get(Producer, owner.producer_id).status = "pending"
    db.commit()
    return stays


@pytest.mark.parametrize("had", ["counted", "voided", "entry", "monthly"])
def test_a_page_with_an_account_is_not_merged_away(
    client,
    db,
    admin,  # noqa: F811
    owner,  # noqa: F811
    two_pages,
    had,
):
    """Its owner would be unlinked first, and nobody told what it owes."""
    if had == "monthly":
        approve(db, owner.producer_id, "monthly", date(2027, 3, 1))
    elif had == "entry":
        db.add(
            BillingAccountEntry(
                producer_id=owner.producer_id,
                producer_ref=owner.producer_id,
                kind="credit",
                source="by-hand",
                amount_agorot=-100,
                happened_on=date(2027, 3, 1),
            )
        )
    else:
        book(db, owner, 1500, day=date(2027, 3, 10))
        db.query(BillableEvent).update({"status": had})
    db.commit()
    refused = merge(client, admin, two_pages.producer_id, owner.producer_id)
    assert refused.status_code == 409, refused.text
    assert refused.json()["detail"]["code"] == "merge_other_was_live"
    assert db.get(Producer, owner.producer_id) is not None


def test_a_page_with_no_account_is_still_merged(
    client,
    db,
    admin,  # noqa: F811
    owner,  # noqa: F811
    two_pages,
):
    gone, stays = owner.producer_id, two_pages.producer_id
    book(db, two_pages, 1500, day=date(2027, 3, 10))  # the page that stays may
    done = merge(client, admin, stays, gone)
    assert done.status_code == 200, done.text
    run()
    assert owed(db, stays) == [(BILLED_FROM, "sent", 5000)]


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
