"""
Module:   test_registration_repeat
Purpose:  Signing up again with a listed address changes nothing on the screen
          and tells the address itself: the sign-up that stands, for how many,
          and the link to change it. One email for a sign-up and a day.
Related:  backend/app/services/registration_repeat.py,
          tests/test_meh3314_registration_waitlist.py
History:  2026-12-27 (creation)
"""

from datetime import timedelta

from app.models.email_outbox import EmailOutbox
from app.models.models import Registration
from app.services.registration_repeat import tell_already_signed_up
from app.utils.clock import utc_now
from test_meh2763_registrations import _event, _experience, _owner, _signup

ME = "dana58@example.com"
# MEH-4821: the phone she signed up with changes her number of people
# (test_meh3315_party_size_attendance.py). Any other phone changes nothing, and
# this email is how she hears that somebody tried.
OTHER = "0539998877"


def _sign_up(client, item, people=1, *, path="events", **over):
    body = {**_signup(email=ME), "party_size": people, **over}
    r = client.post(f"/{path}/{item.id}/registrations", json=body)
    assert r.status_code == 201, r.text
    return r.json()


def _told(db):
    db.expire_all()
    return db.query(EmailOutbox).filter_by(kind="registration_repeat").all()


def test_more_people_the_second_time(client, db):
    ev = _event(db, _owner(db, email="o58@example.com"), max_participants=10)
    first = _sign_up(client, ev)

    again = _sign_up(client, ev, 4, phone=OTHER)

    assert again == first
    reg = db.query(Registration).one()
    assert reg.party_size == 1
    (mail,) = _told(db)
    assert mail.to_email == ME
    assert mail.subject == "אתם כבר רשומים ל\"יום פתוח במאפייה\""
    assert "כמה אנשים: 1" in mail.body
    assert f"/registration/{reg.cancel_token}" in mail.body
    assert f"/registration/{reg.cancel_token}" in mail.html


def test_one_email_a_day_for_a_sign_up(client, db):
    ev = _event(db, _owner(db, email="o58@example.com"), max_participants=10)
    _sign_up(client, ev, 1)
    for people in (4, 3):
        _sign_up(client, ev, people, phone=OTHER)
    assert len(_told(db)) == 1


def test_the_same_form_sent_twice_in_a_row_sends_nothing_more(client, db):
    ev = _event(db, _owner(db, email="o58@example.com"), max_participants=10)
    _sign_up(client, ev, 2)
    _sign_up(client, ev, 2)
    assert _told(db) == []

    db.query(Registration).update({"created_at": utc_now() - timedelta(hours=2)})
    db.commit()
    _sign_up(client, ev, 2)
    assert len(_told(db)) == 1


def test_a_note_taken_from_the_second_form_is_not_called_no_change(client, db):
    ev = _event(db, _owner(db, email="o58@example.com"), max_participants=10)
    _sign_up(client, ev)
    reg = db.query(Registration).one()
    tell_already_signed_up(db, reg, 4, noted=True)
    db.commit()
    (mail,) = _told(db)
    assert "וההערה שכתבתם נוספה אליה" in mail.body
    assert "לא השתנתה" not in mail.body


def test_a_new_address_hears_nothing_of_it(client, db):
    ev = _event(db, _owner(db, email="o58@example.com"), max_participants=10)
    _sign_up(client, ev, 4)
    assert _told(db) == []


def test_somebody_waiting_is_told_about_the_waiting_list(client, db):
    ex = _experience(db, _owner(db, email="o58@example.com"), max_participants=1)
    _sign_up(client, ex, path="experiences", email="first58@example.com")
    first = _sign_up(client, ex, path="experiences", waitlist=True)

    again = _sign_up(client, ex, 2, path="experiences", waitlist=True, phone=OTHER)
    assert again == first

    (mail,) = _told(db)
    assert mail.subject == "אתם כבר ברשימת ההמתנה ל\"סדנת בישול טבעוני\""
    assert "יציאה מרשימת ההמתנה" in mail.body


def test_the_email_is_in_the_language_of_the_site_she_used(client, db):
    ev = _event(db, _owner(db, email="o58@example.com"), max_participants=10)
    _sign_up(client, ev)
    db.query(Registration).update({"buyer_locale": "en"})
    db.commit()
    reg = db.query(Registration).one()
    tell_already_signed_up(db, reg, 4)
    db.commit()
    (mail,) = _told(db)
    assert mail.subject.startswith("You're already signed up for")
    assert "Number of people: 1" in mail.body
    assert f"/en/registration/{reg.cancel_token}" in mail.body
