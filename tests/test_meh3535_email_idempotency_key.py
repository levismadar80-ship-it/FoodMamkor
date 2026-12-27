"""Refs MEH-3535: a queued email that is retried carries the same Resend
Idempotency-Key, so a send that timed out on our side but left is not a
second email in the customer's inbox.

Shopify's community has years of «order confirmation sent twice» reports;
the cause is a retry of a send that had in fact gone out. Our three queues
(email_outbox, product_order_outbox, order_destination_outbox) deliver at least once and count a
10 s Resend timeout as a failure, so the retry is the same shape. These read
the key that reaches resend.Emails.send.
"""

from datetime import datetime, timedelta
from types import SimpleNamespace

import pytest
import resend

import app.auth as auth
import app.services.email_outbox as outbox
import app.services.order_destination_outbox as copies
import app.services.product_order_outbox as order_outbox
from app.config import settings
from app.models.email_outbox import EmailOutbox
from app.services import cart_reminder
from app.services import email as email_service
from app.utils.clock import utc_now
from tests.conftest import make_user
from tests.test_meh3263_order_route import Shop, stored_order
from tests.test_meh3624_order_review_email import _owe_review
from tests.test_meh4069_cart_reminder import WEEKDAY_NOON, _business, _cart
from tests.test_meh4424_order_destinations import add_destination, owe_now


@pytest.fixture
def calls(monkeypatch):
    """What reached Resend: (params, options) per call. `script` holds
    exceptions to raise in turn (a timeout), then every send succeeds."""
    state = SimpleNamespace(calls=[], script=[])

    def _send(params, options=None):
        state.calls.append((params, options))
        if state.script:
            raise state.script.pop(0)
        return {"id": f"re_{len(state.calls)}"}

    monkeypatch.setattr(resend.Emails, "send", staticmethod(_send))
    monkeypatch.setattr(settings, "resend_api_key", "re_test")
    # A real recipient: outside production the guard would drop or redirect it.
    monkeypatch.setattr(
        "app.services.email._route_outside_production",
        lambda to, subject, reply_to, body, html: (to, subject, reply_to, body, html),
    )
    return state


def _key(call):
    _params, options = call
    return (options or {}).get("idempotency_key")


def test_a_retry_after_a_timeout_sends_the_same_key(db, calls):
    outbox.enqueue_email(db, "probe", "her@mehamakor.co.il", "נושא", "גוף")
    db.commit()
    row = db.query(EmailOutbox).one()
    calls.script = [TimeoutError("read timed out")]
    now = utc_now()

    assert outbox.dispatch_due(db, now=now) == 1
    db.expire_all()
    row = db.query(EmailOutbox).one()
    assert (row.outcome, row.attempts) == ("pending", 1)
    assert outbox.dispatch_due(db, now=row.send_after) == 1

    assert len(calls.calls) == 2
    first, second = (_key(c) for c in calls.calls)
    assert first is not None
    assert first.startswith(f"email-outbox/{row.id}/")
    # Resend answers the second send with the first email: one in her inbox.
    assert first == second
    assert len(first) <= 256


def test_two_rows_with_the_same_words_are_two_emails(db, calls):
    for _ in range(2):
        outbox.enqueue_email(db, "probe", "her@mehamakor.co.il", "נושא", "גוף")
    db.commit()
    assert outbox.dispatch_due(db, now=utc_now()) == 2
    first, second = (_key(c) for c in calls.calls)
    assert first != second


def test_a_changed_email_on_the_same_row_is_a_new_key(calls):
    # product_order_outbox builds the words again on every try; an order that
    # moved since the first try must not be refused as a reused key.
    with email_service.idempotent_send("order-outbox/1"):
        email_service.send_email_result("her@mehamakor.co.il", "נושא", "ביום ראשון")
        email_service.send_email_result("her@mehamakor.co.il", "נושא", "ביום ראשון")
        email_service.send_email_result("her@mehamakor.co.il", "נושא", "ביום שני")
        email_service.send_email_result("him@mehamakor.co.il", "נושא", "ביום ראשון")
    keys = [_key(c) for c in calls.calls]
    assert keys[0] == keys[1]
    assert len({keys[0], keys[2], keys[3]}) == 3


def _two_tries(db, calls, first_error, hours):
    """One queued email: a first try that raises, a second `hours` later."""
    outbox.enqueue_email(db, "probe", "her@mehamakor.co.il", "נושא", "גוף")
    db.commit()
    calls.script = [first_error]
    now = utc_now()
    outbox.dispatch_due(db, now=now)
    outbox.dispatch_due(db, now=now + timedelta(hours=hours))
    db.expire_all()
    return db.query(EmailOutbox).one(), [_key(c) for c in calls.calls]


def test_resend_still_busy_with_the_first_try_is_tried_again(db, calls):
    # 409 concurrent_idempotent_requests: the first try is still on its way.
    # The row waits and asks again with the same key, it is not given up.
    busy = resend.exceptions.ResendError(
        code=409,
        error_type="concurrent_idempotent_requests",
        message="in progress",
        suggested_action="retry later",
    )
    row, keys = _two_tries(db, calls, busy, hours=1)
    assert row.outcome == "sent"
    assert len(keys) == 2
    assert keys[0] == keys[1] is not None


def test_the_limit_a_retry_after_a_day_can_be_a_second_email(db, calls):
    # Resend forgets a key after 24 hours and a row lives two days
    # (STALE_AFTER). The email is still sent then: one that came twice is
    # better than one that never came. This pins the limit, not a promise.
    row, keys = _two_tries(db, calls, TimeoutError("read timed out"), hours=25)
    assert row.outcome == "sent"
    assert len(keys) == 2


def test_an_email_outside_a_queue_carries_no_key(calls):
    # A direct send (a code, a reset link) asked for once is sent once;
    # nothing retries it, and the old one-argument call stays as it was.
    email_service.send_email_result("her@mehamakor.co.il", "קוד", "1234")
    with email_service.idempotent_send("order-outbox/2"):
        pass
    email_service.send_email_result("her@mehamakor.co.il", "קוד", "1234")
    assert [c[1] for c in calls.calls] == [None, None]


def _moving_clock(monkeypatch):
    """Every read of auth's clock is a minute later: two tries are never at
    the same second, as two real tries are not."""
    state = {"minutes": 0}

    class _Moving(datetime):
        @classmethod
        def now(cls, tz=None):
            state["minutes"] += 1
            return datetime.now(tz) + timedelta(minutes=state["minutes"])

    monkeypatch.setattr(auth, "datetime", _Moving)


def test_a_retried_how_was_it_email_is_the_same_email(db, calls, monkeypatch):
    # Its review link is signed again on every try. Signed from the clock it
    # made a different email, so a different key, and she got two.
    _moving_clock(monkeypatch)
    shop = Shop(db)
    buyer = make_user(db, email="buyer-key@mehamakor.co.il")
    row = _owe_review(db, shop, buyer)
    calls.script = [TimeoutError("read timed out")]
    assert order_outbox.dispatch_due(db) == 1
    db.refresh(row)
    assert order_outbox.dispatch_due(db, now=row.send_after) == 1

    first, second = (_key(c) for c in calls.calls)
    assert first is not None and first.startswith(f"order-outbox/{row.id}/")
    assert first == second


def test_a_retried_copy_to_the_staff_inbox_is_the_same_email(db, calls):
    shop = Shop(db)
    desk = add_destination(db, shop, address="desk@mehamakor.co.il")
    row = owe_now(db, stored_order(db, shop), desk)
    calls.script = [TimeoutError("read timed out")]
    assert copies.dispatch_copies_due(db) == 1
    db.refresh(row)
    assert copies.dispatch_copies_due(db, now=row.send_after) == 1

    first, second = (_key(c) for c in calls.calls)
    assert first is not None and first.startswith(f"destination-outbox/{row.id}/")
    assert first == second


def test_a_cart_reminder_tried_again_is_the_same_email(db, calls, monkeypatch):
    # Not a queue: a failed reminder is released and the next run sends it.
    monkeypatch.setattr(settings, "product_orders_enabled", True, raising=False)
    user = make_user(db, email="cart-key@mehamakor.co.il", email_verified=True)
    cart_reminder.give_consent(db, user.id)
    producer, products = _business(db)
    _cart(db, user, producer, products)
    calls.script = [TimeoutError("read timed out")]
    assert cart_reminder.send_due_reminders(db, now=WEEKDAY_NOON) == {"failed": 1}
    assert cart_reminder.send_due_reminders(db, now=WEEKDAY_NOON) == {"sent": 1}

    first, second = (_key(c) for c in calls.calls)
    assert first is not None and first.startswith("cart-reminder/")
    assert first == second
