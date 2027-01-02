"""The evening after an event or a workshop, who signed up is asked for a review.

Before: a review was asked for after an order only. Nobody who came to a
workshop heard from the site again.
"""

import uuid
from datetime import date, time, timedelta
from types import SimpleNamespace

import pytest

import app.services.registration_emails as emails
import app.services.registration_reminders as mod
from app.models.email_events import EmailLog
from app.models.models import ProducerReview
from app.models.producer_staff import ProducerStaff
from app.models.product_orders import ProductOrderNotification
from app.services.email_log import address_hash
from app.services.review_asked import asked_after_signup
from app.utils.clock import utc_now
from tests._test_meh3263_order_route__common import stored_order
from tests.conftest import make_user
from tests.test_meh3227_delist_cascade import _business, _event, _experience
from tests.test_meh3227_delist_cascade import _signup as _signup_row

TODAY = date(2026, 11, 18)
YESTERDAY = TODAY - timedelta(days=1)
WHO = "dana@example.com"


@pytest.fixture
def sent(monkeypatch):
    calls = []
    monkeypatch.setattr(
        emails,
        "send_email",
        lambda to, subject, body, **kw: calls.append((to, subject, body, kw)),
    )
    return calls


@pytest.fixture
def shop(db):
    return _business(db)


def _on(db, item, when, **kw):
    item.event_date = when
    item.event_time = time(10, 0)
    for key, value in kw.items():
        setattr(item, key, value)
    db.commit()
    return item


def _signup(db, item, email):
    """The same person may hold several sign-ups, each with its own token."""
    reg = _signup_row(db, item, email)
    reg.cancel_token = uuid.uuid4().hex
    db.commit()
    return reg


def _run(db, today=TODAY):
    return mod.send_review_requests(db, today=today)


def test_each_person_is_asked_once_with_a_link_that_opens_the_form(db, shop, sent):
    producer, _ = shop
    ev = _on(db, _event(db, producer), YESTERDAY)
    _signup(db, ev, "a@example.com")
    _signup(db, ev, "b@example.com")
    assert _run(db) == 2
    assert sorted(to for to, *_ in sent) == ["a@example.com", "b@example.com"]

    _, subject, body, kw = sent[0]
    assert subject == f"איך היה ב\"{ev.title}\"?"
    assert f"הייתם רשומים ל\"{ev.title}\" של {producer.name}." in body
    assert "?rt=" in body
    assert "ביטול ההרשמה" not in body  # nothing is left to cancel
    assert kw["kind"] == "registration_review_request"

    assert _run(db) == 0 and _run(db, TODAY + timedelta(days=1)) == 0
    assert len(sent) == 2


def test_an_english_signup_is_asked_in_english(db, shop, sent):
    ev = _on(db, _event(db, shop[0]), YESTERDAY)
    _signup(db, ev, WHO).buyer_locale = "en"
    db.commit()
    assert _run(db) == 1
    assert sent[0][1].startswith("How was “")
    assert "/en/" in sent[0][2]


@pytest.mark.parametrize(
    ("days_ago", "asked"), [(0, 0), (1, 1), (3, 1), (4, 0), (-1, 0)]
)
def test_only_the_three_days_after(db, shop, sent, days_ago, asked):
    ev = _on(db, _event(db, shop[0]), TODAY - timedelta(days=days_ago))
    _signup(db, ev, WHO)
    assert _run(db) == asked


@pytest.mark.parametrize(
    "change",
    [
        {"status": "cancelled"},
        {"status": "waitlisted"},
        {"status": "interested"},
        {"attendance": "no_show"},
    ],
)
def test_who_did_not_come_is_not_asked(db, shop, sent, change):
    reg = _signup(db, _on(db, _event(db, shop[0]), YESTERDAY), WHO)
    for key, value in change.items():
        setattr(reg, key, value)
    db.commit()
    assert _run(db) == 0


def test_a_business_that_is_not_live_asks_nothing(db, shop, sent):
    producer, _ = shop
    _signup(db, _on(db, _event(db, producer), YESTERDAY), WHO)
    producer.status = "suspended"
    db.commit()
    assert _run(db) == 0


def test_two_signups_at_one_business_get_one_email(db, shop, sent):
    producer, owner = shop
    _signup(db, _on(db, _event(db, producer), YESTERDAY), WHO)
    _signup(db, _on(db, _experience(db, owner), YESTERDAY), WHO.title())
    assert _run(db) == 1
    # A later one at the same business is not a reason to ask again.
    _signup(db, _on(db, _event(db, producer), TODAY), WHO)
    assert _run(db, TODAY + timedelta(days=1)) == 0


def test_one_a_day_the_second_business_asks_on_the_next_evening(db, sent):
    """Two workshops on one day, at two businesses: one email that can wait a
    day (Sapir 30/12/2026), and the other is late, not lost."""
    for _ in range(2):
        producer, _owner = _business(db)
        _signup(db, _on(db, _event(db, producer), YESTERDAY), WHO)
    assert _run(db) == 1
    assert _run(db, TODAY + timedelta(days=1)) == 1
    assert len({body for _, _, body, _ in sent}) == 2


def test_another_email_that_can_wait_went_out_today(db, shop, sent):
    _signup(db, _on(db, _event(db, shop[0]), YESTERDAY), WHO)
    log = EmailLog(
        kind="cart_reminder", recipient_hash=address_hash(WHO), outcome="sent"
    )
    db.add(log)
    db.commit()
    assert _run(db) == 0
    log.created_at = utc_now() - timedelta(days=1)
    db.commit()
    assert _run(db) == 1


def test_who_already_wrote_and_the_owner_are_not_asked(db, shop, sent):
    producer, owner = shop
    ev = _on(db, _event(db, producer), YESTERDAY)
    writer = make_user(db, email=WHO)
    db.add(
        ProducerReview(
            producer_id=producer.id, user_id=writer.id, stars=5, body="היה נהדר, תודה"
        )
    )
    db.commit()
    _signup(db, ev, WHO)
    _signup(db, ev, owner.email)
    assert _run(db) == 0


def test_who_could_not_write_is_not_asked(db, shop, sent):
    """The page of an organizer takes no reviews, and staff may not write one."""
    producer, _ = shop
    ev = _on(db, _event(db, producer), YESTERDAY)
    worker = make_user(db, email=WHO)
    db.add(
        ProducerStaff(
            producer_id=producer.id,
            user_id=worker.id,
            invited_email=WHO,
            status="active",
            expires_at=utc_now() + timedelta(days=7),
        )
    )
    db.commit()
    _signup(db, ev, WHO)
    assert _run(db) == 0
    producer.kind = "organizer"
    db.commit()
    _signup(db, ev, "guest@example.com")
    assert _run(db) == 0


def test_an_edit_in_review_does_not_undo_the_workshop(db, shop, sent):
    item = _on(db, _experience(db, shop[1]), YESTERDAY, status="pending")
    _signup(db, item, WHO)
    assert _run(db) == 1


@pytest.mark.parametrize("by", ["account", "phone"])
@pytest.mark.parametrize("outcome", ["pending", "sent"])
def test_who_is_asked_after_an_order_is_not_asked_here(db, shop, sent, outcome, by):
    """By her account, or by the phone a guest ordered and signed up with."""
    producer, _ = shop
    buyer = make_user(db, email=WHO) if by == "account" else None
    order = stored_order(
        db,
        SimpleNamespace(producer=producer),
        "handed",
        user_id=buyer.id if buyer else None,
        customer_phone="972501112233" if by == "phone" else "972504445566",
    )
    db.add(
        ProductOrderNotification(
            order_id=order.id,
            kind="review_request",
            channel="email",
            outcome=outcome,
            send_after=utc_now(),
        )
    )
    db.commit()
    reg = _signup(db, _on(db, _event(db, producer), YESTERDAY), WHO)
    reg.phone = "0501112233"
    db.commit()
    assert _run(db) == 0


def test_who_was_asked_here_is_not_asked_after_an_order(db, shop, sent):
    producer, _ = shop
    reg = _signup(db, _on(db, _event(db, producer), YESTERDAY), WHO.title())
    reg.phone = "0501112233"
    db.commit()
    assert not asked_after_signup(db, producer.id, email=WHO)
    assert _run(db) == 1
    assert asked_after_signup(db, producer.id, email=WHO)
    assert asked_after_signup(db, producer.id, phone="972501112233")
    assert not asked_after_signup(db, producer.id, phone="972504445566")


def test_a_reminder_that_crashes_does_not_cost_the_review_request(monkeypatch):
    ran = []

    def crash(db):
        raise RuntimeError("down")

    monkeypatch.setattr(mod, "is_evening_run", lambda *a, **kw: True)
    monkeypatch.setattr(mod, "send_registration_reminders", crash)
    monkeypatch.setattr(mod, "send_review_requests", lambda db: ran.append(1) or 0)
    mod.run_registration_reminder_job()
    assert ran == [1]


def test_a_course_is_asked_after_its_last_meeting(db, shop, sent):
    meetings = [
        {"date": YESTERDAY.isoformat(), "time": "10:00"},
        {"date": (TODAY + timedelta(days=6)).isoformat(), "time": "10:00"},
    ]
    course = _on(db, _experience(db, shop[1]), YESTERDAY, course_meetings=meetings)
    _signup(db, course, WHO)
    assert _run(db) == 0
    assert _run(db, TODAY + timedelta(days=7)) == 1


def test_a_regular_workshop_asks_by_the_date_she_booked(db, shop, sent):
    weekly = _on(
        db,
        _experience(db, shop[1]),
        YESTERDAY,
        is_recurring=True,
        recurring_schedule="כל יום שלישי",
    )
    _signup(db, weekly, "undated@example.com")
    _signup(db, weekly, "ahead@example.com").session_date = TODAY + timedelta(days=6)
    _signup(db, weekly, WHO).session_date = YESTERDAY
    db.commit()
    assert _run(db) == 1
    assert sent[0][0] == WHO


def test_one_that_fails_does_not_drop_the_rest(db, shop, sent, monkeypatch):
    ev = _on(db, _event(db, shop[0]), YESTERDAY)
    _signup(db, ev, "a@example.com")
    _signup(db, ev, "b@example.com")
    real = mod.send_registration_review_request

    def flaky(to, *a, **kw):
        if to == "a@example.com":
            raise RuntimeError("down")
        real(to, *a, **kw)

    monkeypatch.setattr(mod, "send_registration_review_request", flaky)
    assert _run(db) == 1
    assert [to for to, *_ in sent] == ["b@example.com"]
