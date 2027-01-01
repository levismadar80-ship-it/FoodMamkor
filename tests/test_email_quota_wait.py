"""MEH-4467: when Resend's daily quota is used up, a queued email waits for it.

Before, the retries were all spent within 30 to 75 minutes and the email was
closed as failed, while the quota comes back only the next day.
"""

from datetime import timedelta

import pytest
from resend.exceptions import ApplicationError, RateLimitError, ValidationError

from app.models.email_outbox import EmailOutbox
from app.models.product_orders import ProductOrderNotification
from app.models.email_events import EmailLog
from app.services import business_push, email, email_day_warning, email_outbox
from app.services import group_buy_pickup_reminder, registration_reminders
from app.services import product_order_outbox as orders
from app.services.email_log import EMAIL_KINDS
from app.services.email_quota_wait import TRUE_FOR_MINUTES, hold_order_email
from app.utils.clock import israel_today, utc_now
from tests.test_meh3227_delist_cascade import _business, _event, _signup
from tests.test_meh3263_order_route import Shop
from tests.test_meh3296_order_notifications import due_order, owe_now
from tests.test_meh3610_group_buy_bag_parity import (
    NOW,
    _funded_with_pickup,
    _join,
    _producer_user,
)

QUOTA = RateLimitError("quota reached", "daily_quota_exceeded", 429)


@pytest.fixture()
def resend(monkeypatch):
    """The provider's answers, in order; the real email.py runs above them."""
    state = {"answers": [], "sent": 0}

    class Emails:
        @staticmethod
        def send(_params, _options=None):  # options: the SDK's Idempotency-Key
            answer = state["answers"].pop(0) if state["answers"] else None
            if answer is not None:
                raise answer
            state["sent"] += 1
            return {"id": "x"}

    fake = type("Resend", (), {"Emails": Emails})
    monkeypatch.setattr(email, "configure_resend", lambda _key: fake)
    monkeypatch.setattr(email.settings, "resend_api_key", "re_test")
    monkeypatch.setattr(email, "_is_reserved_domain", lambda _to: False)
    monkeypatch.setattr(
        email, "_route_outside_production", lambda to, s, r, b, h: (to, s, r, b, h)
    )
    return state


def test_a_queued_email_outlives_a_day_without_quota(db, resend):
    email_outbox.enqueue_email(db, "probe", "her@gmail.com", "נושא", "גוף")
    db.commit()
    now = utc_now()
    resend["answers"] = [QUOTA] * 20
    for hour in range(20):
        email_outbox.dispatch_due(db, now=now + timedelta(hours=hour))
    row = db.query(EmailOutbox).one()
    assert (row.outcome, row.attempts, row.last_error) == ("pending", 0, "quota")

    email_outbox.dispatch_due(db, now=now + timedelta(hours=20))
    db.refresh(row)
    assert (row.outcome, resend["sent"]) == ("sent", 1)


def test_another_provider_error_still_spends_an_attempt(db, resend):
    """Also right after a quota refusal: the flag is about the last send only."""
    email_outbox.enqueue_email(db, "probe", "her@gmail.com", "נושא", "גוף")
    db.commit()
    now = utc_now()
    resend["answers"] = [QUOTA, ApplicationError("down", "application_error", 500)]
    email_outbox.dispatch_due(db, now=now)
    email_outbox.dispatch_due(db, now=now + timedelta(hours=1))
    row = db.query(EmailOutbox).one()
    assert (row.outcome, row.attempts, row.last_error) == ("pending", 1, "provider")


def test_an_order_email_waits_and_the_phone_push_goes_once(db, resend, monkeypatch):
    pushes = []
    monkeypatch.setattr(
        business_push, "push_new_order", lambda *_args: pushes.append(1)
    )
    row = owe_now(db, due_order(db, Shop(db)), "new_order", "email")
    now = utc_now()
    resend["answers"] = [QUOTA] * 3
    for hour in range(3):
        orders.dispatch_due(db, now=now + timedelta(hours=hour))
    db.expire_all()
    held = db.get(ProductOrderNotification, row.id)
    assert (held.outcome, held.attempts, held.last_error) == ("pending", 0, "quota")

    orders.dispatch_due(db, now=now + timedelta(hours=3))
    db.expire_all()
    assert db.get(ProductOrderNotification, row.id).outcome == "sent"
    assert len(pushes) == 1


def test_the_hold_is_for_email_only_and_ends_after_a_day(db, resend):
    row = owe_now(db, due_order(db, Shop(db)), "new_order", "email")
    now = utc_now()
    resend["answers"] = [QUOTA]
    assert email.send_email_result("her@gmail.com", "נושא", "גוף") == "failed"
    assert hold_order_email(row, "failed", now, "whatsapp") is False
    late = now + timedelta(days=1, minutes=1)
    assert hold_order_email(row, "failed", late, "email") is False
    assert hold_order_email(row, "failed", now, "email") is True


def test_a_direct_email_waits_only_when_it_is_still_true_later(db, resend):
    resend["answers"] = [QUOTA] * 3
    for kind in ("welcome", "password_reset", "verify_email"):
        email.send_email("her@gmail.com", "נושא", "גוף", kind=kind)
    row = db.query(EmailOutbox).one()
    assert (row.kind, row.to_email, row.outcome) == (
        "welcome",
        "her@gmail.com",
        "pending",
    )


DOWN = ApplicationError("down", "application_error", 500)
TOO_MANY = RateLimitError("slow down", "rate_limit_exceeded", 429)
REFUSED = ValidationError("bad address", "validation_error", 422)


@pytest.mark.parametrize(
    ("error", "kind"),
    [
        (DOWN, "rescue_cancelled"),
        (TOO_MANY, "rescue_cancelled"),
        (ConnectionError("network"), "rescue_cancelled"),
        (DOWN, "delivery_city_opened"),
    ],
)
def test_a_direct_email_that_failed_is_tried_again(db, resend, error, kind):
    """Until MEH-4467 one failed try lost it: the customer never heard that
    her workshop, group buy or bag was cancelled."""
    resend["answers"] = [error]
    email.send_email("her@gmail.com", "נושא", "גוף", kind=kind)
    row = db.query(EmailOutbox).one()
    assert (row.kind, row.outcome, resend["sent"]) == (kind, "pending", 0)

    email_outbox.dispatch_due(db, now=utc_now() + timedelta(minutes=1))
    db.refresh(row)
    assert (row.outcome, resend["sent"]) == ("sent", 1)


def test_an_evening_reminder_that_failed_is_tried_again(db, resend):
    """The sign-up is stamped as reminded before the send, so the job never
    came back to it: one failed try and she had no reminder at all."""
    business, _ = _business(db)
    event = _event(db, business)
    event.event_date = israel_today() + timedelta(days=1)
    db.commit()
    _signup(db, event, "her@gmail.com")
    resend["answers"] = [DOWN]
    registration_reminders.send_registration_reminders(db)

    email_outbox.dispatch_due(db)
    row = db.query(EmailOutbox).one()
    assert (row.kind, row.outcome) == ("registration_reminder", "sent")


def test_a_pickup_reminder_that_failed_is_tried_again(db, resend):
    business, _ = _producer_user(db, email="group@gmail.com")
    group = _funded_with_pickup(db, business, NOW + timedelta(hours=16))
    _join(db, group, "her@gmail.com")
    resend["answers"] = [DOWN]
    group_buy_pickup_reminder.send_pickup_reminders(db, now=NOW)

    email_outbox.dispatch_due(db)
    row = db.query(EmailOutbox).one()
    assert (row.kind, row.outcome) == ("group_buy_pickup_reminder", "sent")


def test_a_reminder_that_says_tomorrow_is_not_sent_the_next_day(db, resend):
    resend["answers"] = [DOWN]
    email.send_email("her@gmail.com", "נושא", "גוף", kind="registration_reminder")
    email_outbox.dispatch_due(db, now=utc_now() + timedelta(days=1))
    row = db.query(EmailOutbox).one()
    assert (row.outcome, row.last_error, resend["sent"]) == ("skipped", "stale", 0)


def test_what_a_second_try_cannot_help_is_not_queued(db, resend):
    resend["answers"] = [REFUSED, DOWN, DOWN, QUOTA]
    email.send_email("her@gmail.com", "נושא", "גוף", kind="welcome")
    email.send_email("her@gmail.com", "נושא", "גוף", kind="password_reset")
    email.send_email("her@gmail.com", "נושא", "גוף", kind="weekly_summary")
    # A place offered for 24 hours does not wait a day for the quota.
    email.send_email("her@gmail.com", "נושא", "גוף", kind="waitlist_offer")
    assert db.query(EmailOutbox).count() == 0


def test_an_offer_in_the_queue_is_over_within_the_hour(db, resend):
    resend["answers"] = [DOWN] + [QUOTA] * 5
    email.send_email("her@gmail.com", "נושא", "גוף", kind="waitlist_offer")
    now = utc_now()
    for minutes in (1, 4, 9, 18, 35):
        email_outbox.dispatch_due(db, now=now + timedelta(minutes=minutes))
    row = db.query(EmailOutbox).one()
    assert (row.outcome, resend["sent"]) == ("failed", 0)


def test_every_short_lived_kind_exists():
    assert TRUE_FOR_MINUTES <= set(EMAIL_KINDS)
    assert not any(EMAIL_KINDS[kind] for kind in TRUE_FOR_MINUTES)


def test_one_warning_a_day_before_the_limit(db, resend, monkeypatch, caplog):
    monkeypatch.setattr(email_day_warning, "_warned", set())
    monkeypatch.setattr(email_day_warning, "WARN_AT", 3)
    now = utc_now()
    db.query(EmailLog).delete()
    db.add_all(
        EmailLog(kind="welcome", outcome=outcome, recipient_hash="x", created_at=at)
        for outcome, at in [
            ("sent", now),
            ("failed", now),
            ("sent", now - timedelta(days=1)),
        ]
    )
    db.commit()

    def warnings_after_one_more():
        email.send_email("her@gmail.com", "נושא", "גוף", kind="welcome")
        return sum("[EMAIL-LIMIT]" in r.message for r in caplog.records)

    assert [warnings_after_one_more() for _ in range(3)] == [0, 1, 1]
