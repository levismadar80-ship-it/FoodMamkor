"""Refs MEH-3535: a queued email that is retried carries the same Resend
Idempotency-Key, so a send that timed out on our side but left is not a
second email in the customer's inbox.

Shopify's community has years of «order confirmation sent twice» reports;
the cause is a retry of a send that had in fact gone out. Our two queues
(email_outbox, product_order_outbox) deliver at least once and count a
10 s Resend timeout as a failure, so the retry is the same shape. These read
the key that reaches resend.Emails.send.
"""

from types import SimpleNamespace

import pytest
import resend

import app.services.email_outbox as outbox
import app.services.product_order_outbox as order_outbox
from app.config import settings
from app.models.email_outbox import EmailOutbox
from app.services import email as email_service
from app.utils.clock import utc_now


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
    keys = [_key(c) for c in calls.calls]
    assert keys[0] == keys[1]
    assert keys[2] != keys[0]


def test_an_email_outside_a_queue_carries_no_key(calls):
    # A direct send (a code, a reset link) asked for once is sent once;
    # nothing retries it, and the old one-argument call stays as it was.
    email_service.send_email_result("her@mehamakor.co.il", "קוד", "1234")
    with email_service.idempotent_send("order-outbox/2"):
        pass
    email_service.send_email_result("her@mehamakor.co.il", "קוד", "1234")
    assert [c[1] for c in calls.calls] == [None, None]


def test_the_order_queue_sends_with_its_row_key(db, calls):
    # The order queue builds its words again on every try; a retry of the
    # same words is the same key, so a timed-out «איך היה?» is one email.
    from tests.conftest import make_user
    from tests.test_meh3263_order_route import Shop
    from tests.test_meh3624_order_review_email import _owe_review

    shop = Shop(db)
    buyer = make_user(db, email="buyer-key@mehamakor.co.il")
    row = _owe_review(db, shop, buyer)
    calls.script = [TimeoutError("read timed out")]
    assert order_outbox.dispatch_due(db) == 1
    db.expire_all()
    db.refresh(row)
    assert order_outbox.dispatch_due(db, now=row.send_after) == 1

    first, second = (_key(c) for c in calls.calls)
    assert first is not None and first.startswith(f"order-outbox/{row.id}/")
    assert first == second
