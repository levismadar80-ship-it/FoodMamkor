"""
Module:   test_english_signups
Purpose:  A visitor with no account who signs up for an event or a workshop on
          the English site, or asks there to be told of a delivery to her town,
          reads every email about it in English, with links to English pages;
          the visitor beside her, and the business, read Hebrew.
Touches:  the test database, through the real routes; the send itself is caught.
Does NOT: check that no text is missing in a language: booking_copy is checked
          whole in test_english_group_buys.py.
Related:  backend/app/services/registration_emails.py, booking_cancellations.py,
          registration_waitlist.py, experience_interest.py, delivery_waitlist.py
History:  MEH-4467 (creation)
"""

import re
from datetime import date, time, timedelta

import pytest
from fastapi import BackgroundTasks

from app.config import settings
from app.models.email_outbox import EmailOutbox
from app.models.models import DeliveryWaitlistEntry, Registration
from app.services import booking_cancellations as bc
from app.services import (
    delivery_waitlist,
    mcp_customer_signups,
    registration_emails,
)
from app.schemas.experiences import RegistrationCreate
from app.services.experience_interest import notify_date_opened
from app.services.registration_reminders import send_registration_reminders
from app.utils.clock import israel_today, utc_now
from conftest import make_producer
from test_meh2763_registrations import _event, _experience, _owner, _signup

HEBREW = re.compile(r"[\u0590-\u05FF]")
EN, HE = "en@example.com", "he@example.com"
HILL = "Hill Bakery"


@pytest.fixture
def mails(monkeypatch):
    """(to, subject, body, html) of every email sent outside the queue."""
    out = []

    def fake(to, subject, body, html=None, **opts):
        out.append((str(to), subject, body, html))

    monkeypatch.setattr(registration_emails, "send_email", fake)
    monkeypatch.setattr(delivery_waitlist, "send_email", fake)
    return out


@pytest.fixture
def host(db):
    """A business whose own words are in Latin letters: any Hebrew left in an
    English email is ours."""
    owner = _owner(db, email="owner@example.com")
    owner.producer.name = HILL
    db.commit()
    return owner


def _join(client, item, email, locale=None, **body):
    kind = "events" if item.__tablename__ == "events" else "experiences"
    r = client.post(
        f"/{kind}/{item.id}/registrations",
        params={"locale": locale} if locale else {},
        json={**_signup(name="Dana", email=email), **body},
    )
    assert r.status_code == 201, r.text
    return r.json()["status"]


def _both(client, item):
    _join(client, item, EN, "en")
    _join(client, item, HE)


def _queued(db, kind):
    rows = db.query(EmailOutbox).filter(EmailOutbox.kind == kind).all()
    return [(m.to_email, m.subject, m.body, m.html) for m in rows]


def _english(mail):
    _, subject, body, html = mail
    assert not HEBREW.search(subject + body + html), body
    assert 'dir="ltr"' in html
    links = re.findall(rf"{re.escape(settings.frontend_url)}[^\s\"<]*", body + html)
    assert links and all("/en" in link for link in links), links
    return body


def _hebrew(mail):
    _, subject, body, html = mail
    assert HEBREW.search(subject) and "/en/" not in body
    assert 'dir="rtl"' in html


def _each_reads_her_own(found):
    """The English visitor's email, after checking the Hebrew one beside it."""
    by = {m[0]: m for m in found}
    assert set(by) == {EN, HE}
    _hebrew(by[HE])
    return _english(by[EN])


def _run(background):
    for task in background.tasks:
        task.func(*task.args, **task.kwargs)


def test_an_event_signup_is_confirmed_in_her_language(client, db, host):
    ev = _event(db, host, title="Open day", event_time=time(10), price=50)
    _both(client, ev)
    body = _each_reads_her_own(_queued(db, "visitor_confirmation"))
    assert "Where: Hadera" in body and f"Host: {HILL}" in body
    assert "10:00" in body and "Seller: " in body
    # The business reads Hebrew whoever signed up.
    owners = _queued(db, "owner_new_registration")
    assert len(owners) == 2
    for mail in owners:
        _hebrew(mail)


@pytest.mark.parametrize("locale", ["fr", "EN", "x" * 20])
def test_an_unknown_language_costs_nobody_her_place(client, db, host, locale):
    ev = _event(db, host)
    _join(client, ev, EN, locale)
    assert db.query(Registration).one().buyer_locale is None
    _hebrew(_queued(db, "visitor_confirmation")[0])


def test_a_recurring_workshop_says_so_in_english(client, db, host):
    ex = _experience(
        db, host, title="Sourdough", is_recurring=True, recurring_schedule="Fridays 9"
    )
    _both(client, ex)
    body = _each_reads_her_own(_queued(db, "visitor_confirmation"))
    assert "When: Recurring: Fridays 9" in body


def test_the_waitlist_and_the_freed_spot(client, db, host, mails):
    ev = _event(db, host, title="Open day", max_participants=1)
    _join(client, ev, "first@example.com")
    assert _join(client, ev, EN, "en", waitlist=True) == "waitlisted"
    assert _join(client, ev, HE, waitlist=True) == "waitlisted"
    _each_reads_her_own(_queued(db, "waitlist_confirmation"))
    first = db.query(Registration).filter_by(email="first@example.com").one()
    client.post(f"/registrations/{first.cancel_token}/cancel")
    [offer] = [m for m in mails if m[0] == EN]
    assert f"Sign up: {settings.frontend_url}/en/events/{ev.id}" in _english(offer)


def test_who_comes_back_on_the_other_site_reads_its_language(client, db, host):
    ev = _event(db, host, max_participants=1)
    _join(client, ev, "first@example.com")
    _join(client, ev, EN, waitlist=True)
    ev.max_participants = 5
    db.commit()
    assert _join(client, ev, EN, "en") == "registered"
    row = db.query(Registration).filter_by(email=EN).one()
    assert row.buyer_locale == "en"


@pytest.mark.parametrize("workshop", [False, True])
def test_a_repeat_that_writes_nothing_else_still_changes_the_language(
    client, db, host, workshop
):
    item = _experience(db, host, is_recurring=True) if workshop else _event(db, host)
    _join(client, item, EN)
    _join(client, item, EN, "en")
    assert db.query(Registration).one().buyer_locale == "en"


def test_missing_an_offer_and_joining_again_on_the_other_site(client, db, host):
    ev = _event(db, host, max_participants=1)
    _join(client, ev, "first@example.com")
    _join(client, ev, EN, waitlist=True)
    row = db.query(Registration).filter_by(email=EN).one()
    row.waitlist_offered_at = utc_now()
    db.commit()
    _join(client, ev, EN, "en", waitlist=True)
    db.refresh(row)
    assert row.buyer_locale == "en" and row.waitlist_offered_at is None


def test_an_ai_app_does_not_erase_her_language(client, db, host):
    ev = _event(db, host)
    _join(client, ev, EN, "en")
    form = RegistrationCreate(**_signup(name="Dana", email=EN))
    kept = mcp_customer_signups._kept_language
    assert kept(db, Registration.event_id, ev.id, form) == "en"
    other = RegistrationCreate(**_signup(name="Dana", email=HE))
    assert kept(db, Registration.event_id, ev.id, other) is None


@pytest.fixture
def signed_up(client, db, host, mails):
    """An event and a workshop with one English and one Hebrew sign-up each,
    both tomorrow."""
    tomorrow = israel_today() + timedelta(days=1)
    when = {"event_date": tomorrow, "event_time": time(10)}
    ev = _event(db, host, title="Open day", **when)
    ex = _experience(db, host, title="Sourdough", address="5 Hill St", **when)
    _both(client, ev)
    _both(client, ex)
    mails.clear()
    return ev, ex


@pytest.mark.parametrize("which", [0, 1], ids=["event", "workshop"])
def test_a_cancelled_item_is_told_in_her_language(db, signed_up, mails, which):
    background = BackgroundTasks()
    bc.cancel_item_signups(db, signed_up[which], background, False)
    _run(background)
    body = _each_reads_her_own(mails)
    assert "There is no need to come." in body
    assert ("/en/events" if which == 0 else "/en/experiences") in body


def test_a_moved_event_says_what_it_replaces_in_her_language(db, signed_up, mails):
    ev, _ = signed_up
    before = bc.item_state(ev)
    ev.event_date, ev.event_time = date(2099, 1, 9), time(11)
    background = BackgroundTasks()
    bc.after_item_edit(db, ev, before, background, False)
    _run(background)
    body = _each_reads_her_own(mails)
    assert "New date and time: Friday, 09.01.2099, 11:00 (instead of " in body


def test_a_course_lists_its_meetings_in_her_language(db, signed_up, mails):
    _, ex = signed_up
    first = {"date": ex.event_date.isoformat(), "time": "10:00"}
    ex.course_meetings = [first, {"date": "2099-01-09", "time": "11:00"}]
    background = BackgroundTasks()
    bc.notify_course_changed(db, ex, [first], background, False)
    _run(background)
    body = _each_reads_her_own(mails)
    assert "Meeting 2: Friday, 09.01.2099, 11:00 (new meeting)" in body


def test_leaving_the_form_and_leaving_the_site(db, host, signed_up, mails):
    ev, _ = signed_up
    before = bc.item_state(ev)
    ev.registration_method = "none"
    background = BackgroundTasks()
    bc.after_item_edit(db, ev, before, background, False)
    _run(background)
    assert "no longer made through Mehamakor" in _each_reads_her_own(mails)
    mails.clear()
    background = BackgroundTasks()
    bc._cancel_upcoming_signups(db, host.producer, background)
    _run(background)
    english = [_english(m) for m in mails if m[0] == EN]
    assert len(english) == 2
    assert all("no longer listed on Mehamakor" in body for body in english)


def test_the_reminder_is_in_her_language(db, signed_up, mails):
    assert send_registration_reminders(db) == 4
    english = [_english(m) for m in mails if m[0] == EN]
    assert len(english) == 2
    assert any("Where: 5 Hill St, Binyamina" in body for body in english)
    for mail in mails:
        if mail[0] == HE:
            _hebrew(mail)


def test_a_date_that_opened(client, db, host):
    ex = _experience(
        db, host, title="Sourdough", is_recurring=True, by_arrangement=True
    )
    assert _join(client, ex, EN, "en") == "interested"
    assert _join(client, ex, HE) == "interested"
    ex.sessions = [{"date": "2099-01-09", "time": "11:00", "participants_count": 0}]
    db.flush()
    assert notify_date_opened(db, ex) == 2
    db.commit()
    body = _each_reads_her_own(_queued(db, "interest_date_opened"))
    assert "Friday, 09.01.2099, 11:00" in body


def _ask(client, producer, email, locale=None, **body):
    r = client.post(
        f"/producers/{producer.id}/delivery-waitlist",
        params={"locale": locale} if locale else {},
        json={"email": email, "city": "חיפה", **body},
    )
    assert r.status_code in (200, 201), r.text


def test_a_delivery_that_reached_her_town(client, db, mails):
    producer = make_producer(db, name=HILL)
    _ask(client, producer, EN, "en")
    _ask(client, producer, HE)
    delivery_waitlist.notify_cities(db, producer.id, ["חיפה"])
    body = _each_reads_her_own(mails)
    assert f"{HILL} delivers to Haifa" in body


def test_hosting_a_pickup_point_is_confirmed_in_her_language(client, db, mails):
    producer = make_producer(db, name=HILL)
    # First asked on the Hebrew site; the second time decides.
    _ask(client, producer, EN)
    _ask(client, producer, EN, "en", wants_to_host=True)
    assert db.query(DeliveryWaitlistEntry).one().buyer_locale == "en"
    [mail] = mails
    assert "/en/delivery-waitlist/host-confirm" in _english(mail)
