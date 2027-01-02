"""Refs MEH-4069: at most one email that can wait, per address and Israel day
(Sapir 30/12/2026), while orders, codes and alerts always leave.

The week below runs the real jobs hour by hour (the order outbox, the cart
reminder, the holiday campaigns) down to Resend's SDK, which is the one thing
stubbed. The first tests hold the list of kinds: a new one cannot be sent
without somebody saying whether it may wait.
"""

import uuid
from collections import Counter
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
import resend
from hypothesis import given, settings as hypothesis_settings
from hypothesis import strategies as st
from sqlalchemy import event

from _sequences_common import RUNS
from app.config import settings
from app.models import NewsletterSubscriber
from app.models.email_events import EmailLog
from app.models.holiday_campaigns import HolidayCampaign
from app.models.models import User
from app.models.product_orders import ProductOrderNotification
from app.models.saved_carts import (
    CART_REMINDER_CONSENT_VERSIONS,
    CartReminderConsent,
    SavedCart,
)
from app.services import (
    cart_reminder,
    email_one_a_day,
    holiday_campaigns,
    product_order_outbox,
)
from app.services.advertising_mail import NEWSLETTER_ADVERTISING_VERSIONS
from app.services.email_log import EMAIL_KINDS
from app.utils.clock import ISRAEL_TZ
from tests.test_meh3263_order_route import Shop
from tests.test_meh3296_order_notifications import due_order
from tests.test_meh4069_cart_reminder import _business

ROOT = Path(__file__).resolve().parents[1]
# Sunday 10/01/2027, 00:00 in Israel: a week with no holiday in it.
SUNDAY = datetime(2027, 1, 9, 22, 0, tzinfo=UTC)

# Who sends each kind that can wait. It must ask before it sends.
SENDERS = {
    "review_request": "product_order_outbox.py",
    "registration_review_request": "registration_reminders.py",
    "cart_reminder": "cart_reminder.py",
    "campaign": "holiday_campaigns.py",
}


def _rules():
    lines = (ROOT / "docs/email-one-a-day.tsv").read_text(encoding="utf-8").splitlines()
    return dict(line.split("\t") for line in lines if line and line[0] != "#")


# --- every kind has an answer --------------------------------------------------


def test_every_kind_says_whether_it_can_wait():
    rules = _rules()
    missing = sorted(set(EMAIL_KINDS) - set(rules))
    assert not missing, (
        f"{missing}: add a row to docs/email-one-a-day.tsv, \"always\" or \"waits\". "
        "The file says which is which."
    )
    assert set(rules.values()) == {"always", "waits"}


def test_the_list_and_the_code_name_the_same_kinds():
    waits = {kind for kind, rule in _rules().items() if rule == "waits"}
    assert waits == set(email_one_a_day.CAN_WAIT) == set(SENDERS)


@pytest.mark.parametrize("kind", sorted(set(SENDERS) & set(EMAIL_KINDS)))
def test_whoever_sends_a_kind_that_can_wait_asks_first(kind):
    source = (ROOT / "backend/app/services" / SENDERS[kind]).read_text(encoding="utf-8")
    assert "app.services.email_one_a_day import" in source, (
        f"{SENDERS[kind]} sends \"{kind}\" without asking got_one_today()"
    )


# --- one customer's week -------------------------------------------------------


@pytest.fixture
def week(db, monkeypatch):
    """The clock and the mailbox. EmailLog rows are stamped with the played
    hour: the rule reads them back, and the column's default is the real time."""
    world = Week(db)

    def deliver(params, *_):
        world.mailbox.append((world.now, params["to"], _tag(params)))
        return {"id": str(uuid.uuid4())}

    def stamp(_mapper, _connection, row):
        row.created_at = world.now

    monkeypatch.setattr(settings, "resend_api_key", "re_test")
    monkeypatch.setattr(settings, "env", "production")
    monkeypatch.setattr(settings, "product_orders_enabled", True, raising=False)
    monkeypatch.setattr(resend.Emails, "send", staticmethod(deliver))
    event.listen(EmailLog, "before_insert", stamp)
    yield world
    event.remove(EmailLog, "before_insert", stamp)


def _tag(params):
    return next(tag["value"] for tag in params["tags"] if tag["name"] == "kind")


class Week:
    def __init__(self, db):
        self.db, self.now = db, SUNDAY
        self.mailbox: list[tuple[datetime, str, str]] = []

    def customer(self):
        address = f"dana-{uuid.uuid4().hex[:8]}@gmail.com"
        user = User(
            email=address,
            name="דנה כהן",
            password_hash="x",
            role="consumer",
            email_verified=True,
        )
        self.db.add(user)
        self.db.flush()
        wording = CART_REMINDER_CONSENT_VERSIONS["settings"]
        self.db.add(CartReminderConsent(user_id=user.id, consent_version=wording))
        # The mailing list took the same address in capitals.
        self.db.add(
            NewsletterSubscriber(
                email=address.capitalize(),
                consented_at=SUNDAY - timedelta(days=30),
                consent_version=NEWSLETTER_ADVERTISING_VERSIONS[-1],
            )
        )
        self.db.commit()
        return user

    def owes(self, user, kind, at):
        """A new business each time: it is asked about once."""
        status = "handed" if kind == "review_request" else "confirmed"
        order = due_order(
            self.db,
            Shop(self.db),
            status,
            user_id=user.id,
            handed_at=SUNDAY,
            slot_start=_at(12, 10),
            slot_end=_at(12, 11),
        )
        self.db.add(
            ProductOrderNotification(
                order_id=order.id, kind=kind, channel="email", send_after=at
            )
        )
        self.db.commit()

    def leaves_cart(self, user, at):
        producer, products = _business(self.db)
        self.db.add(
            SavedCart(
                user_id=user.id,
                producer_id=producer.id,
                picks={str(products[0].id): 1},
                created_at=at,
                updated_at=at,
            )
        )
        self.db.commit()

    def holiday(self, at):
        self.db.add(
            HolidayCampaign(
                holiday_key="tu_bishvat",
                subject="ט״ו בשבט מתקרב",
                body="פירות יבשים מבתי עסק קרובים.",
                cta_path="/he?from=campaign",
                send_at=at,
                status="approved",
            )
        )
        self.db.commit()

    def play(self, days=9):
        """Every job at its own minutes, as the scheduler runs them."""
        for hour in range(days * 24):
            start = SUNDAY + timedelta(hours=hour)
            in_israel = start.astimezone(ISRAEL_TZ).hour
            self._run(start, product_order_outbox.dispatch_due)
            if 10 <= in_israel <= 19:
                self._run(start + timedelta(minutes=5), holiday_campaigns.send_due)
            if 9 <= in_israel <= 19:
                self._run(
                    start + timedelta(minutes=20), cart_reminder.send_due_reminders
                )

    def _run(self, at, job):
        self.now = at
        job(self.db, now=at)

    def got(self, user):
        mine = [m for m in self.mailbox if m[1].lower() == user.email]
        return [(at.astimezone(ISRAEL_TZ).day - 10, kind) for at, _, kind in mine]


def _at(day, hour):
    return SUNDAY + timedelta(days=day, hours=hour)


def test_one_day_with_everything_on_it(week):
    dana = week.customer()
    week.owes(dana, "review_request", _at(1, 9))
    week.owes(dana, "review_request", _at(1, 9))
    week.owes(dana, "confirmed", _at(1, 11))
    week.leaves_cart(dana, _at(1, 4))
    week.holiday(_at(1, 10))
    week.play()
    assert week.got(dana) == [
        (1, "review_request"),
        (1, "order_confirmed"),  # about her order: at its hour
        (2, "review_request"),
        # The holiday was yesterday's, and the cart is over two days old by the
        # first day with room for it.
    ]


def test_the_cart_goes_out_on_the_next_free_day(week):
    dana = week.customer()
    week.owes(dana, "review_request", _at(1, 18))
    week.leaves_cart(dana, _at(1, 4))
    week.play()
    assert week.got(dana) == [(1, "review_request"), (2, "cart_reminder")]


def test_a_holiday_email_moves_the_review_request_to_tomorrow(week):
    dana = week.customer()
    week.owes(dana, "review_request", _at(1, 18))
    week.holiday(_at(1, 10))
    week.play()
    assert week.got(dana) == [(1, "campaign"), (2, "review_request")]


def test_the_day_is_the_israel_day(week):
    """23:00 and 09:20 the next morning are two days, though one UTC date."""
    dana = week.customer()
    week.owes(dana, "review_request", _at(1, 23))
    week.leaves_cart(dana, _at(1, 20))
    week.play()
    assert week.got(dana) == [(1, "review_request"), (2, "cart_reminder")]


def test_an_email_that_failed_does_not_count(week, db):
    dana = week.customer()
    week.now = _at(1, 8)
    row = EmailLog(
        kind="campaign",
        outcome="failed",
        recipient_hash=email_one_a_day.address_hash(dana.email),
    )
    db.add(row)
    db.commit()
    assert not email_one_a_day.got_one_today(db, dana.email, _at(1, 9))


@pytest.mark.parametrize("retried_after", [timedelta(minutes=10), timedelta(hours=5)])
def test_a_put_off_email_is_still_the_same_email_to_resend(week, db, retried_after):
    """The process died after the send and before its commit: the row is still
    pending and its own log row holds it. Resend forgets a key after 24 hours."""
    dana = week.customer()
    week.owes(dana, "review_request", _at(1, 9))
    row = db.query(ProductOrderNotification).filter_by(kind="review_request").one()
    week.now = _at(1, 9)
    db.add(
        EmailLog(
            kind="review_request",
            outcome="sent",
            recipient_hash=email_one_a_day.address_hash(dana.email),
        )
    )
    db.commit()
    product_order_outbox.dispatch_due(db, now=_at(1, 9) + retried_after)
    db.refresh(row)
    assert row.outcome == "pending" and week.mailbox == []
    assert _at(2, 7) < row.send_after < _at(1, 9) + timedelta(hours=24)


def test_a_broken_check_does_not_empty_the_campaign(week, monkeypatch):
    dana = week.customer()

    def broken(*_):
        raise RuntimeError("no database")

    monkeypatch.setattr(holiday_campaigns, "got_one_today", broken)
    week.holiday(_at(1, 10))
    week.play(days=2)
    assert week.got(dana) == [(1, "campaign")]


hours = st.integers(min_value=0, max_value=3 * 24)


@hypothesis_settings(RUNS, max_examples=10)
@given(
    reviews=st.lists(hours, max_size=4),
    orders=st.lists(hours, min_size=1, max_size=3),
    carts=st.lists(hours, max_size=2),
    holidays=st.lists(hours, max_size=2),
)
def test_no_week_brings_two_on_one_day(week, reviews, orders, carts, holidays):
    db = week.db
    db.query(HolidayCampaign).delete()
    db.commit()
    dana = week.customer()
    for hour in reviews:
        week.owes(dana, "review_request", _at(0, hour))
    for hour in orders:
        week.owes(dana, "confirmed", _at(0, hour))
    for hour in carts:
        week.leaves_cart(dana, _at(0, hour))
    for hour in holidays:
        week.holiday(_at(0, hour))
    week.play(days=8)
    got = week.got(dana)
    a_day = Counter(day for day, kind in got if kind in email_one_a_day.CAN_WAIT)
    assert all(n == 1 for n in a_day.values()), got
    kinds = Counter(kind for _, kind in got)
    assert kinds["order_confirmed"] == len(orders), got  # never held
    assert kinds["review_request"] == len(reviews), got  # moved, never lost
