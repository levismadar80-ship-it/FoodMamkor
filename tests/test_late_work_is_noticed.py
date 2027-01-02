"""A message or an order left behind after its time is reported (MEH-4821).

Uber checks that every order reached its end; job_staleness does it here. The
jobs themselves may run on time and still leave one row behind on every tick.
"""

from datetime import UTC, datetime, timedelta

import pytest

from app.models.email_outbox import EmailOutbox
from app.models.product_orders import ProductOrderNotification
from app.services.admin_digest import HOLD_UNTIL
from app.services.job_staleness import late_work
from app.services.product_order_sweeper import expire_due
from tests.test_meh3263_order_route import Shop, stored_order

NOW = datetime(2027, 1, 4, 12, 0, tzinfo=UTC)
LONG_AGO = NOW - timedelta(days=3)


def ago(hours):
    return NOW - timedelta(hours=hours)


def late(db, booted_at=LONG_AGO):
    return late_work(db, booted_at=booted_at, now=NOW)


def email(db, when, outcome="pending"):
    row = EmailOutbox(
        kind="late_test",
        to_email="a@example.com",
        subject="s",
        body="b",
        send_after=when,
        outcome=outcome,
    )
    db.add(row)
    db.commit()


@pytest.mark.parametrize(
    ("when", "outcome", "expected"),
    [
        (ago(3), "pending", ["late-email_outbox"]),
        (ago(1), "pending", []),
        (ago(3), "sent", []),
        (ago(3), "failed", []),
        (HOLD_UNTIL, "pending", []),  # the morning email's lines wait on purpose
    ],
)
def test_an_email_is_late_two_hours_after_its_time(db, when, outcome, expected):
    email(db, when, outcome)
    assert late(db) == expected


def test_an_order_nobody_closed_and_its_message_are_both_named(db):
    order = stored_order(db, Shop(db), "pending", expires_at=ago(3))
    db.add(
        ProductOrderNotification(
            order_id=order.id, kind="new_order", channel="email", send_after=ago(3)
        )
    )
    db.commit()
    assert late(db) == ["late-product_order_notifications", "late-product_orders"]


def test_an_order_the_job_closed_or_that_still_has_time_is_fine(db):
    shop = Shop(db)
    stored_order(db, shop, "pending", expires_at=ago(3))
    stored_order(
        db, shop, "pending", expires_at=NOW + timedelta(hours=1), idempotency_key="b"
    )
    expire_due(db, NOW)
    assert "late-product_orders" not in late(db)


def test_after_a_restart_the_jobs_get_time_to_catch_up(db):
    email(db, ago(3))
    assert late(db, booted_at=ago(1)) == []
