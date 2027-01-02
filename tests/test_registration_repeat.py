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

import pytest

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


# ---------- MEH-4821: the personal link of whoever waits ----------

BOTH = pytest.mark.parametrize(
    "path, make", [("events", _event), ("experiences", _experience)]
)


def _waiting(client, db, path, make):
    """Full, she waits, and then a place opens."""
    item = make(db, _owner(db, email="o58@example.com"), max_participants=1)
    _sign_up(client, item, path=path, email="first58@example.com")
    _sign_up(client, item, path=path, waitlist=True)
    item.max_participants = 5
    db.commit()
    db.query(EmailOutbox).delete()
    db.commit()
    return item


def _hers(db):
    db.expire_all()
    return db.query(Registration).filter_by(email=ME).one()


def _stored(db):
    row = _hers(db)
    return {c.name: getattr(row, c.name) for c in row.__table__.columns}


@BOTH
def test_the_address_alone_does_not_take_the_place_of_who_waits(client, db, path, make):
    item = _waiting(client, db, path, make)
    before = _stored(db)
    token = before["cancel_token"]

    typed = {"path": path, "phone": OTHER, "name": "מישהי אחרת"}
    wrong = _sign_up(client, item, 3, link_token="x" * 43, **typed)
    known = _sign_up(client, item, 3, **typed)
    new = _sign_up(client, item, 1, **{**typed, "email": "new58@example.com"})

    assert wrong == known == new  # the screen tells a stranger nothing
    assert _stored(db) == before
    (mail,) = db.query(EmailOutbox).filter_by(to_email=ME).all()
    assert mail.kind == "waitlist_personal_link"
    assert mail.subject.startswith("נשאר צעד אחד להרשמה")
    assert f"/{path}/{item.id}#t={token}" in mail.body
    assert f"/{path}/{item.id}#t={token}" in mail.html
    assert OTHER not in mail.body and "מישהי אחרת" not in mail.body
    assert f"{item.event_date:%d.%m.%Y}" in mail.body  # the day on the page


@BOTH
def test_her_link_signs_her_up_from_a_new_phone(client, db, path, make):
    item = _waiting(client, db, path, make)
    token = _hers(db).cancel_token
    _sign_up(client, item, 2, path=path, phone=OTHER, link_token=token)
    row = _hers(db)
    assert (row.status, row.phone, row.party_size) == ("registered", OTHER, 2)
    kinds = {m.kind for m in db.query(EmailOutbox).all()}
    assert kinds == {"visitor_confirmation", "owner_new_registration"}


def test_her_phone_is_still_enough_without_the_link(client, db):
    item = _waiting(client, db, "events", _event)
    _sign_up(client, item)
    assert _hers(db).status == "registered"


def test_the_link_of_one_item_proves_nothing_on_another(client, db):
    item = _waiting(client, db, "events", _event)
    before = _stored(db)
    other = _event(db, _owner(db, email="o59@example.com"), max_participants=5)
    _sign_up(client, other, email="thief58@example.com")
    stolen = db.query(Registration).filter_by(email="thief58@example.com").one()
    _sign_up(client, item, phone=OTHER, link_token=stolen.cancel_token)
    assert _stored(db) == before


def test_the_assistant_signs_up_a_verified_account_without_the_link(client, db):
    from app.schemas.experiences import RegistrationCreate
    from app.services.signup_writes import sign_up_for_event

    item = _waiting(client, db, "events", _event)
    form = RegistrationCreate(**_signup(email=ME, phone=OTHER))
    assert sign_up_for_event(db, item.id, form).status == "registered"
    row = _hers(db)
    assert (row.status, row.phone) == ("registered", OTHER)


def test_the_offer_email_carries_her_link(client, db):
    from app.services.registration_waitlist import offer_open_places

    item = _waiting(client, db, "events", _event)
    ((to, _message, url, _test),) = offer_open_places(db, item)
    assert to == ME
    assert url.endswith(f"/events/{item.id}#t={_hers(db).cancel_token}")


@BOTH
def test_the_address_alone_does_not_change_the_language_of_her_emails(client, db, path, make):
    item = make(db, _owner(db, email="o58@example.com"), max_participants=10)
    _sign_up(client, item, path=path)
    url = f"/{path}/{item.id}/registrations?locale=en"
    for phone, language in ((OTHER, None), (_signup()["phone"], "en")):
        body = _signup(email=ME, phone=phone)
        assert client.post(url, json=body).status_code == 201
        assert _hers(db).buyer_locale == language


@pytest.mark.parametrize("cap, goes", [(1, False), (2, True)], ids=["full", "one place"])
def test_the_link_email_goes_only_while_there_is_a_place(client, db, cap, goes):
    from app.services.booking_still_true import CHECKS
    from app.utils.clock import utc_now

    item = _waiting(client, db, "events", _event)
    db.query(Registration).filter_by(email=ME).update({"party_size": 4})
    _sign_up(client, item, 1, phone=OTHER)
    (mail,) = db.query(EmailOutbox).filter_by(kind="waitlist_personal_link").all()
    taken = db.query(Registration).filter_by(status="registered").count()
    item.max_participants = taken + cap - 1
    db.commit()
    assert CHECKS[mail.kind](db, mail, utc_now()) is goes
