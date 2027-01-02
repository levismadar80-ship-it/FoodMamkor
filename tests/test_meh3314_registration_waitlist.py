"""MEH-3314 — a full event or workshop takes a waitlist through the same
form; a cancel emails the first one waiting.

Before: a full item answered 409 «אין יותר מקומות» and nothing else, so a
freed spot went to whoever happened to look again.
"""

import pytest

import app.routers.registrations as r
import app.services.registration_waitlist as wl
from app.models.models import Registration
from test_meh2763_registrations import _event, _experience, _owner, _signup


@pytest.fixture
def mail(monkeypatch):
    from _queued_mail import route_queued_mail_to_senders  # MEH-3535

    route_queued_mail_to_senders(monkeypatch)
    calls = []
    for name in (
        "send_visitor_confirmation",
        "send_owner_new_registration",
        "send_owner_cancellation",
        "send_waitlist_confirmation",
    ):
        monkeypatch.setattr(
            r,
            name,
            lambda to, m, test_cause=False, _n=name: calls.append((_n, to)),
        )
    monkeypatch.setattr(
        r,
        "send_waitlist_offer",
        lambda to, m, url, test_cause=False: calls.append(("offer", to, url)),
    )
    return calls


def _join(client, ev, email, waitlist=True, path="events", **over):
    body = {**_signup(email=email), "waitlist": waitlist, **over}
    return client.post(f"/{path}/{ev.id}/registrations", json=body)


def _full_event(client, db, mail):
    owner = _owner(db, email="owner@example.com")
    ev = _event(db, owner, max_participants=1)
    assert _join(client, ev, "first@example.com", waitlist=False).status_code == 201
    mail.clear()
    return ev


def _rows(db, status):
    return sorted(
        x.email for x in db.query(Registration).filter(Registration.status == status)
    )


def test_a_full_event_puts_the_signup_on_the_waitlist(client, db, mail):
    ev = _full_event(client, db, mail)
    res = _join(client, ev, "w1@example.com")
    assert res.status_code == 201 and res.json() == {"status": "waitlisted"}
    assert _rows(db, "waitlisted") == ["w1@example.com"]
    # her own confirmation only — no «הרשמה חדשה» to the business
    assert mail == [("send_waitlist_confirmation", "w1@example.com")]


def test_a_full_event_without_the_waitlist_choice_is_still_409(client, db, mail):
    ev = _full_event(client, db, mail)
    res = _join(client, ev, "w1@example.com", waitlist=False)
    assert res.status_code == 409
    assert res.json()["detail"]["code"] == "registration_full"
    assert _rows(db, "waitlisted") == []


def test_waitlist_with_a_free_spot_is_a_plain_signup(client, db, mail):
    owner = _owner(db)
    ev = _event(db, owner, max_participants=2)
    res = _join(client, ev, "a@example.com")
    assert res.json() == {"status": "registered"}
    assert _rows(db, "registered") == ["a@example.com"]


def test_joining_twice_or_when_registered_writes_nothing(client, db, mail):
    ev = _full_event(client, db, mail)
    _join(client, ev, "w1@example.com")
    again = _join(client, ev, "w1@example.com")
    listed = _join(client, ev, "first@example.com", phone="0539998877")
    new = _join(client, ev, "new@example.com", phone="0539998877")
    # the same answer for all three: capacity alone decides it
    assert again.json() == listed.json() == new.json() == {"status": "waitlisted"}
    # MEH-4821: with the phone she signed up with she is no stranger, and is
    # told the truth: she has a place, not a turn on the list.
    hers = _join(client, ev, "first@example.com")
    assert hers.json() == {"status": "registered"}
    assert db.query(Registration).count() == 3


def test_a_cancel_offers_the_spot_to_the_first_waiting_once(client, db, mail):
    ev = _full_event(client, db, mail)
    _join(client, ev, "w1@example.com")
    _join(client, ev, "w2@example.com")
    mail.clear()
    waiting = db.query(Registration).filter_by(email="w1@example.com").one()
    her_link = f"/registrations/{waiting.cancel_token}"
    assert client.get(her_link).json()["waitlist_offered"] is False
    first = db.query(Registration).filter_by(email="first@example.com").one()
    assert client.post(f"/registrations/{first.cancel_token}/cancel").status_code == 200
    # MEH-4467: her page no longer promises the email she was just sent.
    assert client.get(her_link).json()["waitlist_offered"] is True
    offers = [m for m in mail if m[0] == "offer"]
    assert offers == [("offer", "w1@example.com", offers[0][2])]
    assert offers[0][2].endswith(f"/events/{ev.id}#t={waiting.cancel_token}")
    # cancelling the same link again offers nobody else
    mail.clear()
    client.post(f"/registrations/{first.cancel_token}/cancel")
    assert [m for m in mail if m[0] == "offer"] == []


def test_two_cancels_in_a_row_offer_two_places_not_three(client, db, mail):
    """MEH-4821: the second cancel counted the place already on offer as free."""
    ev = _event(db, _owner(db), max_participants=2)
    for who in ("a", "b"):
        assert _join(client, ev, f"{who}@example.com", waitlist=False).status_code == 201
    for who in ("w1", "w2", "w3"):
        assert _join(client, ev, f"{who}@example.com").json() == {"status": "waitlisted"}
    mail.clear()
    offered = []
    for who in ("a", "b"):
        row = db.query(Registration).filter_by(email=f"{who}@example.com").one()
        assert client.post(f"/registrations/{row.cancel_token}/cancel").status_code == 200
        offered.append([m[1] for m in mail if m[0] == "offer"])
        mail.clear()
    assert offered == [["w1@example.com"], ["w2@example.com"]]


def test_joining_again_after_a_missed_offer_waits_for_the_next_one(client, db, mail):
    # MEH-4467: an offer is made once, so her second «הצטרפות» promised an
    # email that never came.
    ev = _full_event(client, db, mail)
    _join(client, ev, "w1@example.com")
    first = db.query(Registration).filter_by(email="first@example.com").one()
    client.post(f"/registrations/{first.cancel_token}/cancel")
    assert _join(client, ev, "quick@example.com").json() == {"status": "registered"}
    _join(client, ev, "w2@example.com")
    mail.clear()
    assert _join(client, ev, "w1@example.com").json() == {"status": "waitlisted"}
    quick = db.query(Registration).filter_by(email="quick@example.com").one()
    client.post(f"/registrations/{quick.cancel_token}/cancel")
    # w2 has waited longer by now; w1 gets the place after that
    assert [m[1] for m in mail if m[0] == "offer"] == ["w2@example.com"]
    mail.clear()
    assert _join(client, ev, "w2@example.com", waitlist=False).status_code == 201
    second = db.query(Registration).filter_by(email="w2@example.com").one()
    client.post(f"/registrations/{second.cancel_token}/cancel")
    assert [m[1] for m in mail if m[0] == "offer"] == ["w1@example.com"]


def test_when_she_turns_the_offer_down_the_next_one_waiting_gets_it(client, db, mail):
    # MEH-4467: the place stayed open and w2 was never told.
    ev = _full_event(client, db, mail)
    _join(client, ev, "w1@example.com")
    _join(client, ev, "w2@example.com")
    first = db.query(Registration).filter_by(email="first@example.com").one()
    client.post(f"/registrations/{first.cancel_token}/cancel")
    mail.clear()
    w1 = db.query(Registration).filter_by(email="w1@example.com").one()
    link = f"/registrations/{w1.cancel_token}/cancel"
    assert client.post(link).status_code == 200
    assert [m[1] for m in mail if m[0] == "offer"] == ["w2@example.com"]
    # The same link again offers nothing more.
    mail.clear()
    client.post(link)
    assert mail == []


def test_the_offered_visitor_signing_up_keeps_her_row(client, db, mail):
    ev = _full_event(client, db, mail)
    _join(client, ev, "w1@example.com")
    waiting = db.query(Registration).filter_by(email="w1@example.com").one()
    first = db.query(Registration).filter_by(email="first@example.com").one()
    client.post(f"/registrations/{first.cancel_token}/cancel")
    res = _join(client, ev, "w1@example.com", waitlist=False)
    assert res.json() == {"status": "registered"}
    db.expire_all()
    assert db.get(Registration, waiting.id).status == "registered"
    assert db.query(Registration).filter_by(email="w1@example.com").count() == 1


def test_leaving_the_waitlist_tells_nobody_and_offers_nothing(client, db, mail):
    ev = _full_event(client, db, mail)
    _join(client, ev, "w1@example.com")
    _join(client, ev, "w2@example.com")
    mail.clear()
    w1 = db.query(Registration).filter_by(email="w1@example.com").one()
    res = client.post(f"/registrations/{w1.cancel_token}/cancel")
    assert res.json()["status"] == "cancelled"
    assert mail == []


def test_a_full_workshop_takes_a_waitlist_too(client, db, mail):
    host = _owner(db)
    ex = _experience(db, host, max_participants=3, participants_count=3)
    res = _join(client, ex, "w@example.com", path="experiences")
    assert res.json() == {"status": "waitlisted"}
    assert mail == [("send_waitlist_confirmation", "w@example.com")]


def test_the_waitlist_has_a_cap(client, db, mail, monkeypatch):
    monkeypatch.setattr(wl, "WAITLIST_MAX", 1)
    ev = _full_event(client, db, mail)
    _join(client, ev, "w1@example.com")
    res = _join(client, ev, "w2@example.com")
    assert res.status_code == 409
    assert res.json()["detail"]["code"] == "waitlist_full"


def test_the_business_cancelling_the_event_tells_the_waitlist(db):
    from app.services.booking_cancellations import cancel_item_signups
    from fastapi import BackgroundTasks

    owner = _owner(db)
    ev = _event(db, owner, max_participants=1)
    db.add_all(
        [
            Registration(
                event_id=ev.id,
                name="דנה",
                phone="0521111111",
                email="a@example.com",
                cancel_token="t1",
                status="registered",
            ),
            Registration(
                event_id=ev.id,
                name="רוני",
                phone="0522222222",
                email="w@example.com",
                cancel_token="t2",
                status="waitlisted",
            ),
        ]
    )
    db.commit()
    bt = BackgroundTasks()
    assert cancel_item_signups(db, ev, bt, False) == 2
    assert sorted(t.args[0] for t in bt.tasks) == ["a@example.com", "w@example.com"]


def test_waitlist_emails_copy(monkeypatch):
    from app.services import registration_emails as m

    out = []
    monkeypatch.setattr(m, "send_email", lambda to, s, b, **k: out.append((s, b)))
    m.send_waitlist_confirmation(
        "a@example.com",
        m.VisitorEmail(
            title="יום פתוח",
            date_text="17.11.2026",
            time_text="",
            place="חדרה",
            host_name="מאפיית הגליל",
            item_url="https://x/events/1",
            cancel_url="https://x/registration/t",
        ),
    )
    m.send_waitlist_offer(
        "a@example.com",
        m.RegistrantEmail(
            title="יום פתוח",
            date_text="17.11.2026",
            time_text="10:00",
            place="חדרה",
            host_name="מאפיית הגליל",
            cancel_url="https://x/registration/t",
        ),
        "https://x/events/1",
    )
    (s1, b1), (s2, b2) = out
    assert s1 == "נכנסתם לרשימת ההמתנה ל\"יום פתוח\""
    assert "יציאה מרשימת ההמתנה: https://x/registration/t" in b1
    assert s2 == "התפנה מקום ב\"יום פתוח\""
    assert "המקום אצל מאפיית הגליל." in b2
    assert "להרשמה: https://x/events/1" in b2


def test_at_the_cap_a_listed_address_and_a_new_one_get_the_same_answer(client, db, mail, monkeypatch):
    """Review finding 1: duplicate-before-cap told a stranger who is listed."""
    monkeypatch.setattr(wl, "WAITLIST_MAX", 1)
    ev = _full_event(client, db, mail)
    assert _join(client, ev, "w1@example.com").status_code == 201
    listed = _join(client, ev, "w1@example.com")
    new = _join(client, ev, "w2@example.com")
    assert (listed.status_code, new.status_code) == (409, 409)


@pytest.mark.parametrize(
    "change",
    [{"is_active": False}, {"registration_method": "whatsapp"}],
    ids=["inactive", "off-site-method"],
)
def test_no_offer_where_the_form_would_not_take_her(client, db, mail, change):
    """Review finding 2: the offer email linked to a page with no way in."""
    ev = _full_event(client, db, mail)
    _join(client, ev, "w1@example.com")
    first = db.query(Registration).filter_by(email="first@example.com").one()
    for k, v in change.items():
        setattr(ev, k, v)
    db.commit()
    mail.clear()
    assert client.post(f"/registrations/{first.cancel_token}/cancel").status_code == 200
    assert [m for m in mail if m[0] == "offer"] == []


def test_no_offer_once_the_event_has_started_today(client, db, mail, monkeypatch):
    ev = _full_event(client, db, mail)
    _join(client, ev, "w1@example.com")
    first = db.query(Registration).filter_by(email="first@example.com").one()
    monkeypatch.setattr(wl, "has_started", lambda day, at: True)
    mail.clear()
    client.post(f"/registrations/{first.cancel_token}/cancel")
    assert [m for m in mail if m[0] == "offer"] == []


def test_no_offer_while_the_host_tally_still_fills_the_workshop(client, db, mail):
    host = _owner(db)
    ex = _experience(db, host, max_participants=2, participants_count=1)
    assert _join(client, ex, "a@example.com", waitlist=False, path="experiences").status_code == 201
    _join(client, ex, "w@example.com", path="experiences")
    ex.participants_count = 2  # the host logged one more off-site sign-up
    db.commit()
    a = db.query(Registration).filter_by(email="a@example.com").one()
    mail.clear()
    client.post(f"/registrations/{a.cancel_token}/cancel")
    assert [m for m in mail if m[0] == "offer"] == []


def test_a_cancel_offers_the_spot_on_a_recurring_workshop_whose_first_date_passed(
    client, db, mail
):
    # The cancel must reach the database before the free places are counted.
    # The session does not autoflush, and the only flush on this path used to
    # be the billing void, which is skipped once the first date is past.
    from datetime import timedelta

    from app.utils.clock import israel_today

    host = _owner(db)
    ex = _experience(
        db,
        host,
        max_participants=1,
        is_recurring=True,
        event_date=israel_today() - timedelta(days=3),
    )
    assert _join(client, ex, "first@example.com", waitlist=False, path="experiences").status_code == 201
    assert _join(client, ex, "w1@example.com", path="experiences").json() == {"status": "waitlisted"}
    mail.clear()
    first = db.query(Registration).filter_by(email="first@example.com").one()
    assert client.post(f"/registrations/{first.cancel_token}/cancel").status_code == 200
    assert [m[1] for m in mail if m[0] == "offer"] == ["w1@example.com"]
