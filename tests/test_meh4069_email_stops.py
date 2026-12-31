"""Refs MEH-4069: /admin/emails says how many people stopped the emails nobody
is waiting for. Counts only: no address leaves the server."""

import uuid
from datetime import timedelta

import pytest

from conftest import auth_header, make_user

from app.models import NewsletterSubscriber
from app.models.email_events import EmailEvent, EmailLog
from app.models.engagement import NewsletterPastConsent
from app.models.models import User
from app.models.saved_carts import CartReminderConsent
from app.services import email_stops
from app.services.advertising_mail import NEWSLETTER_ADVERTISING_VERSIONS as ADS
from app.utils.clock import utc_now


def recent():
    return utc_now() - timedelta(days=3)


def old():
    return utc_now() - timedelta(days=31)


def _line(db, kind):
    return next(
        x for x in email_stops.stops_summary(db, utc_now()) if x["kind"] == kind
    )


def _left(db, email, ended_at, version=ADS[0]):
    db.add(
        NewsletterPastConsent(
            email=email, consent_version=version, given_at=old(), ended_at=ended_at
        )
    )
    db.commit()


def test_nothing_sent_is_three_lines_of_zeros(db):
    lines = email_stops.stops_summary(db, utc_now())
    assert [x["kind"] for x in lines] == list(email_stops.KINDS)
    assert {x["sent"] for x in lines} == {0} == {x["spam"] for x in lines}
    # No stop link in that email: «0 stopped» would claim nobody wanted to.
    assert _line(db, "review_request")["stopped"] is None
    assert _line(db, "cart_reminder")["stopped"] == 0


def test_sent_and_spam_are_counted_for_the_last_30_days(db):
    for kind, outcome, at in (
        ("cart_reminder", "sent", recent()),
        ("cart_reminder", "sent", recent()),
        ("cart_reminder", "failed", recent()),
        ("cart_reminder", "sent", old()),
        ("order_confirmed", "sent", recent()),
    ):
        db.add(EmailLog(kind=kind, outcome=outcome, recipient_hash="h", created_at=at))
    for event_type in ("email.complained", "email.delivered"):
        db.add(
            EmailEvent(
                svix_id=uuid.uuid4().hex,
                event_type=event_type,
                kind="cart_reminder",
                created_at=recent(),
            )
        )
    db.commit()
    line = _line(db, "cart_reminder")
    assert (line["sent"], line["spam"]) == (2, 1)


def test_who_turned_the_cart_reminder_off(db):
    # The last one unticked the box before any reminder reached her.
    for at, reminded in (
        (recent(), old()),
        (old(), old()),
        (None, old()),
        (recent(), None),
    ):
        user = User(email=f"{uuid.uuid4().hex}@x.co.il", name="ד", role="consumer")
        db.add(user)
        db.flush()
        db.add(
            CartReminderConsent(
                user_id=user.id,
                consent_version="v",
                withdrawn_at=at,
                last_reminded_at=reminded,
            )
        )
    db.commit()
    assert _line(db, "cart_reminder")["stopped"] == 1


@pytest.mark.parametrize(("back_on_the_list", "expected"), [(False, 1), (True, 0)])
def test_one_person_with_two_wordings_left_once(db, back_on_the_list, expected):
    _left(db, "dana@x.co.il", recent(), ADS[0])
    _left(db, "dana@x.co.il", recent(), ADS[-1])
    # Agreed only to news, so no holiday email ever went to her.
    _left(db, "news-only@x.co.il", recent(), "an-older-wording")
    _left(db, "long-ago@x.co.il", old())
    if back_on_the_list:  # a newer wording ended the old row; she never left
        db.add(NewsletterSubscriber(email="Dana@x.co.il"))
        db.commit()
    assert _line(db, "campaign")["stopped"] == expected


def test_only_the_first_page_without_a_search_carries_it(client, db):
    head = auth_header(make_user(db, email="boss@x.co.il", role="admin"))
    first = client.get("/admin/emails", headers=head)
    assert first.status_code == 200, first.text
    assert [x["kind"] for x in first.json()["stops"]] == list(email_stops.KINDS)
    for params in (
        {"q": "dana"},
        {"status": "problem"},
        {"before": utc_now().isoformat()},
    ):
        page = client.get("/admin/emails", headers=head, params=params)
        assert page.json()["stops"] is None
