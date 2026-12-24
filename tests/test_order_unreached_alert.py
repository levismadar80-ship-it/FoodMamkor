"""
Module:   test_order_unreached_alert
Purpose:  The admin gets one email when a new order reached its business on no
          channel, and none while a channel is still being tried, got through,
          or the business already knows (Sapir 23/12/2026).
Related:  backend/app/services/product_order_unreached_alert.py,
          backend/app/startup.py (_run_product_order_jobs)
History:  Refs MEH-4467 (creation)
"""

import uuid
from datetime import timedelta

import pytest

from app import startup
from app.models.email_events import EmailEvent
from app.models.email_outbox import EmailOutbox
from app.models.order_destinations import (
    ProducerOrderDestination,
    ProductOrderDestinationDelivery,
)
from app.models.product_orders import ProductOrderEvent, ProductOrderNotification
from app.services import outbound_guard
from app.services import product_order_outbox as outbox
from app.services import product_order_unreached_alert as unreached
from app.utils.clock import utc_now
from tests.test_meh3263_order_route import PHONE_STORED, Shop
from tests.test_meh3296_order_notifications import Wire, due_order

ADMIN = "admin-unreached@example.com"
FAILED = ("failed", "provider")
SENT = ("sent", None)


@pytest.fixture(autouse=True)
def alerts(monkeypatch):
    """The admin's address, and what goes to Sentry."""
    sentry = []
    monkeypatch.setattr(unreached.settings, "admin_email", ADMIN)
    monkeypatch.setattr(
        unreached, "report_ops_alert", lambda *a: sentry.append(a) or True
    )
    return sentry


def tell(db, order, channel, state, age=timedelta(minutes=5), kind="new_order"):
    outcome, code = state
    at = utc_now() - age
    db.add(
        ProductOrderNotification(
            order_id=order.id,
            kind=kind,
            channel=channel,
            send_after=at,
            outcome=outcome,
            last_error=code,
            sent_at=at if outcome == "sent" else None,
        )
    )
    db.commit()


def an_order(db, email=FAILED, whatsapp=FAILED, status="pending", **over):
    shop = Shop(db)
    order = due_order(
        db, shop, status, **{"expires_at": utc_now() + timedelta(hours=20), **over}
    )
    tell(db, order, "email", email)
    tell(db, order, "whatsapp", whatsapp)
    return shop, order


def queued(db):
    db.expire_all()
    return db.query(EmailOutbox).filter_by(kind=unreached.KIND).all()


def test_an_order_that_reached_no_one_is_one_email(db, alerts):
    shop, order = an_order(db, whatsapp=("skipped", "no_address"))
    assert unreached.alert_unreached(db) == 1
    [mail] = queued(db)
    assert mail.to_email == ADMIN
    assert str(shop.producer.name) in mail.subject
    assert "מייל: השליחה נכשלה" in mail.body
    assert "וואטסאפ: אין מספר נייד" in mail.body
    assert f"/he/admin/producers/{shop.producer.id}/edit" in mail.body
    assert [a[:2] for a in alerts] == [("order_unreached", str(order.id))]


def test_the_second_tick_adds_none_even_after_the_email_went_out(db, alerts):
    an_order(db)
    assert unreached.alert_unreached(db) == 1
    [mail] = queued(db)
    # What email_outbox does to a finished row.
    mail.outcome, mail.to_email, mail.subject, mail.body = "sent", None, None, None
    db.commit()
    assert unreached.alert_unreached(db) == 0
    assert len(queued(db)) == 1
    assert len(alerts) == 1


def test_the_buyer_is_not_in_the_email(db):
    an_order(db, note="להשאיר ליד הדלת", customer_name="דנה לוי")
    unreached.alert_unreached(db)
    [mail] = queued(db)
    for private in ("דנה", PHONE_STORED, PHONE_STORED[-7:], "ליד הדלת"):
        assert private not in f"{mail.subject}\n{mail.body}"


@pytest.mark.parametrize(
    ("email", "whatsapp"),
    [
        (SENT, FAILED),
        (FAILED, SENT),
        (("pending", "provider"), FAILED),
        (FAILED, ("pending", None)),
        # A test, staging, or an order that closed first: says nothing.
        (("skipped", "skipped_test"), ("skipped", "skipped_test")),
        (("skipped", "skipped"), ("skipped", "blocked_nonprod")),
        (("skipped", "not_relevant"), FAILED),
    ],
)
def test_reached_still_trying_or_not_a_real_send_is_no_email(db, email, whatsapp):
    an_order(db, email, whatsapp)
    assert unreached.alert_unreached(db) == 0
    assert queued(db) == []


@pytest.mark.parametrize(
    ("code", "email", "whatsapp"),
    [
        ("no_address", "אין כתובת", "אין מספר נייד"),
        ("opted_out", *["ביקשו לא לקבל הודעות"] * 2),
        ("unconfigured", *["השליחה לא מוגדרת באתר"] * 2),
        ("stale", *["השליחה התעכבה יותר מדי"] * 2),
        ("error", *["השליחה נכשלה"] * 2),
        ("provider", *["השליחה נכשלה"] * 2),
    ],
)
def test_every_way_a_message_ends_unsent_has_words(db, code, email, whatsapp):
    an_order(db, email=("skipped", code), whatsapp=("skipped", code))
    assert unreached.alert_unreached(db) == 1
    [mail] = queued(db)
    assert f"מייל: {email}\nוואטסאפ: {whatsapp}" in mail.body


def test_an_auto_confirmed_order_whose_email_failed_is_told(db):
    """The WhatsApp is skipped by design there, so the email was the only way."""
    an_order(
        db, whatsapp=("skipped", "auto_confirmed"), status="confirmed", expires_at=None
    )
    assert unreached.alert_unreached(db) == 1
    [mail] = queued(db)
    assert "אושרה אוטומטית" in mail.body
    assert "וואטסאפ:" not in mail.body


def test_an_auto_confirmed_order_whose_email_arrived_is_not(db):
    an_order(db, SENT, ("skipped", "auto_confirmed"), status="confirmed")
    assert unreached.alert_unreached(db) == 0


@pytest.mark.parametrize("status", ["cancelled", "declined", "expired", "handed"])
def test_a_closed_order_is_not_news(db, status):
    an_order(db, status=status)
    assert unreached.alert_unreached(db) == 0


@pytest.mark.parametrize(("actor", "told"), [("business", 0), ("system", 1)])
def test_a_business_that_answered_already_knows(db, actor, told):
    _shop, order = an_order(db, status="confirmed")
    db.add(
        ProductOrderEvent(
            order_id=order.id,
            from_status="pending",
            to_status="confirmed",
            actor=actor,
        )
    )
    db.commit()
    assert unreached.alert_unreached(db) == told


@pytest.mark.parametrize(
    ("outcome", "step", "due_in_hours", "told"),
    [
        ("sent", 1, 0, 0),
        ("failed", 1, 0, 1),
        ("pending", 1, 1, 0),  # a retry, or held for Shabbat
        ("pending", 2, 4, 1),  # the backup, hours from now
        ("pending", 2, -1, 0),
    ],
)
def test_an_extra_destination_that_got_it_or_is_about_to_counts(  # noqa: PLR0913
    db, outcome, step, due_in_hours, told
):
    shop, order = an_order(db)
    destination = ProducerOrderDestination(
        producer_id=shop.producer.id,
        channel="email",
        address="branch@example.com",
        label="סניף",
        step=step,
        verified_at=utc_now(),
    )
    db.add(destination)
    db.flush()
    db.add(
        ProductOrderDestinationDelivery(
            order_id=order.id,
            destination_id=destination.id,
            kind="new_order",
            send_after=utc_now() + timedelta(hours=due_in_hours),
            outcome=outcome,
        )
    )
    db.commit()
    assert unreached.alert_unreached(db) == told


def _resend_says(db, shop, *events, kind="order_new_order"):
    for minutes_ago, event_type in events:
        db.add(
            EmailEvent(
                svix_id=uuid.uuid4().hex,
                event_type=event_type,
                kind=kind,
                user_id=shop.owner.id,
                created_at=utc_now() - timedelta(minutes=minutes_ago),
            )
        )
    db.commit()


@pytest.mark.parametrize(
    ("events", "told"),
    [
        ([], 0),
        ([(4, "email.bounced")], 1),
        ([(4, "email.suppressed")], 1),
        ([(4, "email.failed")], 1),
        ([(4, "email.complained")], 0),  # it arrived, and was marked as spam
        ([(4, "email.delivered"), (1, "email.bounced")], 0),  # a later order's
        ([(9, "email.bounced")], 0),  # before this one was sent
    ],
)
def test_an_email_that_came_back_did_not_arrive(db, events, told):
    shop, _order = an_order(db, email=SENT)
    _resend_says(db, shop, *events)
    assert unreached.alert_unreached(db) == told
    if told:
        assert "מייל: לא הגיע לתיבה שלהם" in queued(db)[0].body


def test_a_bounce_of_another_kind_of_email_is_not_this_one(db):
    shop, _order = an_order(db, email=SENT)
    _resend_says(db, shop, (4, "email.bounced"), kind="weekly_summary")
    assert unreached.alert_unreached(db) == 0


def test_a_failure_from_before_yesterday_is_left_alone(db):
    order = due_order(db, Shop(db))
    for channel in ("email", "whatsapp"):
        tell(db, order, channel, FAILED, age=unreached.LOOKBACK + timedelta(hours=1))
    assert unreached.alert_unreached(db) == 0


def test_a_failed_reminder_alone_is_not_told(db):
    order = due_order(db, Shop(db))
    for channel in ("email", "whatsapp"):
        tell(db, order, channel, FAILED, kind="business_reminder")
    assert unreached.alert_unreached(db) == 0


def test_a_reminder_that_arrived_told_the_business(db):
    """After a long outage the first message is stale and the reminder is not."""
    _shop, order = an_order(db, ("skipped", "stale"), ("skipped", "stale"))
    tell(db, order, "whatsapp", SENT, kind="business_reminder")
    assert unreached.alert_unreached(db) == 0


def test_a_link_in_the_business_name_is_not_a_button(db):
    shop, _order = an_order(db)
    shop.producer.name = "מאפייה https://evil.example/x"
    db.commit()
    assert unreached.alert_unreached(db) == 1
    [mail] = queued(db)
    assert "evil.example" not in f"{mail.subject}{mail.body}"


@pytest.mark.parametrize("linked", [True, False])
def test_the_dashboard_and_the_phone_are_named_only_when_there(db, linked):
    shop, _order = an_order(db)
    shop.producer.phone = "0501234567" if linked else None
    if not linked:
        shop.owner.producer_id = None
    db.commit()
    assert unreached.alert_unreached(db) == 1
    [mail] = queued(db)
    assert ("0501234567" in mail.body) is linked
    assert ("אין מספר טלפון" in mail.body) is not linked
    assert ("לוח הבקרה" in mail.body) is linked


def test_a_test_business_is_not_told(db):
    shop, _order = an_order(db)
    shop.producer.is_test = True
    db.commit()
    assert unreached.alert_unreached(db) == 0


def test_one_bad_order_does_not_hide_the_next(db, monkeypatch):
    _shop, bad = an_order(db)
    _shop, good = an_order(db)
    bad_id, good_id = bad.id, good.id
    real = unreached._heard_another_way

    def crash(session, order, now):
        if order.id == bad_id:
            raise RuntimeError("bad row")
        return real(session, order, now)

    monkeypatch.setattr(unreached, "_heard_another_way", crash)
    assert unreached.alert_unreached(db) == 1
    [mail] = queued(db)
    assert mail.id == uuid.uuid5(unreached._ROW_NAMESPACE, str(good_id))


def test_a_message_that_crashed_in_the_dispatcher_is_told_too(db, monkeypatch):
    """drain() closes a row that raised as failed, without going through
    _finish: the alert reads the table, so it sees that road as well."""
    Wire(monkeypatch)
    order = due_order(db, Shop(db), expires_at=utc_now() + timedelta(hours=20))
    for channel in ("email", "whatsapp"):
        tell(db, order, channel, ("pending", None))

    def crash(*_a):
        raise RuntimeError("boom")

    monkeypatch.setattr(outbox, "_compose", crash)
    outbox.dispatch_due(db)
    assert unreached.alert_unreached(db) == 1


@pytest.mark.parametrize(("production", "told"), [(True, 1), (False, 0)])
def test_the_order_tick_runs_it_and_staging_stays_quiet(
    db, monkeypatch, production, told
):
    """MEH-4146: the real job, not the function, so a step that lost its
    scheduled context would mail the admin from staging and fail here."""
    monkeypatch.setattr(outbound_guard, "is_production", lambda: production)
    Wire(monkeypatch)
    an_order(db)
    startup._run_product_order_jobs()
    assert outbound_guard.scheduled_send_blocked() is None
    assert len(queued(db)) == told
