"""MEH-3227 / MEH-3312 — what a registrant hears after the business edits an
event or a workshop: a new place is news too, and a later date gets its own
day-before reminder."""

from datetime import time, timedelta

import pytest

import app.services.booking_cancellations as bc
import app.services.registration_emails as re_mod
import app.services.registration_reminders as reminders
from app.services.email_dates import day_he
from app.utils.clock import israel_today
from conftest import auth_header
from tests.test_meh3227_delist_cascade import _business, _event, _experience, _signup


@pytest.fixture
def mails(monkeypatch):
    """Every «moved» / «course changed» email: (kind, to, message)."""
    out: list[tuple] = []
    for kind, name in (
        ("moved", "send_registrant_moved"),
        ("course", "send_registrant_course_changed"),
    ):
        monkeypatch.setattr(
            bc, name, lambda to, m, _k=kind, **kw: out.append((_k, to, m))
        )
    return out


@pytest.fixture
def reminded(monkeypatch):
    out: list[str] = []
    monkeypatch.setattr(
        reminders,
        "send_registration_reminder",
        lambda to, m, test_cause=False: out.append(to),
    )
    return out


@pytest.fixture
def approve(monkeypatch):
    import app.routers.experiences as ex_router

    verdict = {"status": "APPROVED", "reason": None, "suggestion": None}
    monkeypatch.setattr(ex_router, "validate_experience", lambda _: verdict)


def _put(client, owner, item, **body):
    kind = "events" if type(item).__name__ == "Event" else "experiences"
    r = client.put(f"/{kind}/{item.id}", json=body, headers=auth_header(owner))
    assert r.status_code == 200, r.text


def _iso(days):
    return (israel_today() + timedelta(days=days)).isoformat()


# ---------- the reminder after a move ----------


def _reminded_then(client, db, reminded, **edit):
    producer, owner = _business(db)
    ev = _event(db, producer, days=1, event_time=time(18, 0))
    _signup(db, ev, "a@example.com")
    assert reminders.send_registration_reminders(db, today=israel_today()) == 1
    reminded.clear()
    _put(client, owner, ev, **edit)


def _evening_before(db, days):
    return reminders.send_registration_reminders(
        db, today=israel_today() + timedelta(days=days - 1)
    )


def test_a_later_date_gets_its_own_reminder(client, db, mails, reminded):
    _reminded_then(client, db, reminded, event_date=_iso(8))
    assert _evening_before(db, 8) == 1
    assert reminded == ["a@example.com"]


def test_a_new_hour_on_the_same_day_is_not_reminded_again(client, db, mails, reminded):
    _reminded_then(client, db, reminded, event_time="20:00")
    assert _evening_before(db, 1) == 0


def test_moved_to_tomorrow_the_move_email_is_the_reminder(client, db, mails, reminded):
    producer, owner = _business(db)
    ev = _event(db, producer, days=1)
    _signup(db, ev, "a@example.com")
    # reminded yesterday for the old date (today), then pushed to tomorrow
    reminders.send_registration_reminders(db, today=israel_today())
    reminded.clear()
    ev.event_date = israel_today() + timedelta(days=5)
    db.commit()
    _put(client, owner, ev, event_date=_iso(1))
    assert _evening_before(db, 1) == 0
    assert [k for k, _, _ in mails] == ["moved"]


def test_a_moved_workshop_is_reminded_again(client, db, mails, reminded, approve):
    _, owner = _business(db)
    ex = _experience(db, owner, days=1)
    _signup(db, ex, "a@example.com")
    assert reminders.send_registration_reminders(db, today=israel_today()) == 1
    _put(client, owner, ex, event_date=_iso(9))
    assert _evening_before(db, 9) == 1


# ---------- a new place ----------


def test_a_new_address_is_mailed(client, db, mails):
    producer, owner = _business(db)
    ev = _event(db, producer, location="הרצל 5")
    _signup(db, ev, "a@example.com")
    _put(client, owner, ev, location="הגפן 12")
    [(kind, to, m)] = mails
    assert (kind, to) == ("moved", "a@example.com")
    assert m.place == "הגפן 12, חדרה"
    assert (m.was, m.was_place) == ("", "הרצל 5, חדרה")


def test_a_new_city_is_mailed(client, db, mails):
    producer, owner = _business(db)
    ev = _event(db, producer)
    _signup(db, ev, "a@example.com")
    _put(client, owner, ev, city="חיפה")
    [(_, _, m)] = mails
    assert (m.place, m.was_place) == ("חיפה", "חדרה")


def test_time_and_place_in_one_edit_send_one_email(client, db, mails):
    producer, owner = _business(db)
    ev = _event(db, producer, location="הרצל 5")
    _signup(db, ev, "a@example.com")
    _put(client, owner, ev, location="הגפן 12", event_date=_iso(10))
    [(_, _, m)] = mails
    assert m.was and m.was_place == "הרצל 5, חדרה"
    assert m.date_text == day_he(israel_today() + timedelta(days=10))


@pytest.mark.parametrize("typed", ["  הרצל   5 ", "הרצל 5,", "הרצל 5, חדרה"])
def test_the_same_place_typed_differently_sends_nothing(client, db, mails, typed):
    producer, owner = _business(db)
    ev = _event(db, producer, location="הרצל 5")
    _signup(db, ev, "a@example.com")
    _put(client, owner, ev, location=typed)
    assert mails == []


def test_a_workshops_new_home_address_is_mailed(client, db, mails, approve):
    _, owner = _business(db)
    ex = _experience(db, owner, address="הרצל 5")
    _signup(db, ex, "a@example.com")
    _put(client, owner, ex, address="הגפן 12")
    [(_, _, m)] = mails
    assert m.place.startswith("הגפן 12, ")
    assert m.was_place.startswith("הרצל 5, ")


def test_a_recurring_workshops_booked_date_hears_of_the_place(
    client, db, mails, approve
):
    _, owner = _business(db)
    booked = israel_today() + timedelta(days=4)
    ex = _experience(
        db,
        owner,
        days=-30,
        address="הרצל 5",
        is_recurring=True,
        sessions=[
            {"date": booked.isoformat(), "time": "10:00", "participants_count": 0}
        ],
    )
    reg = _signup(db, ex, "dated@example.com")
    reg.session_date, reg.session_time = booked, time(10, 0)
    gone = _signup(db, ex, "gone@example.com")
    gone.session_date, gone.session_time = israel_today() - timedelta(days=2), time(10)
    db.commit()
    _put(client, owner, ex, address="הגפן 12")
    [(_, to, m)] = mails
    assert to == "dated@example.com"
    assert m.date_text == day_he(booked) and m.was == ""


def test_a_past_event_with_a_new_place_mails_nobody(client, db, mails):
    producer, owner = _business(db)
    ev = _event(db, producer, days=-3)
    _signup(db, ev, "a@example.com")
    _put(client, owner, ev, city="חיפה")
    assert mails == []


def test_a_course_with_a_new_meeting_and_place_sends_one_email(
    client, db, mails, approve
):
    _, owner = _business(db)
    meetings = [{"date": _iso(d), "time": "18:00"} for d in (7, 14)]
    ex = _experience(db, owner, address="הרצל 5", course_meetings=meetings)
    ex.event_time = time(18, 0)
    db.commit()
    _signup(db, ex, "a@example.com")
    _put(
        client,
        owner,
        ex,
        address="הגפן 12",
        course_meetings=[meetings[0], {"date": _iso(21), "time": "18:00"}],
    )
    [(kind, _, m)] = mails
    assert kind == "course"
    assert m.was_place.startswith("הרצל 5, ")


def test_taking_the_street_off_does_not_print_it_again(client, db, mails):
    _, owner = _business(db)
    ex = _experience(db, owner, address="הרצל 5")
    _signup(db, ex, "a@example.com")
    _put(client, owner, ex, address="")
    [(kind, _, m)] = mails
    assert "הרצל" not in m.place + (m.was_place or "")


# ---------- the words ----------


def _words(monkeypatch, **over):
    out: list[tuple] = []
    monkeypatch.setattr(re_mod, "send_email", lambda *a, **k: out.append(a))
    base = dict(
        title="יום פתוח",
        date_text="17.11.2026",
        time_text="10:00",
        place="הגפן 12, חדרה",
        host_name="מאפיית הגליל",
        cancel_url="https://mehamakor.co.il/registration/t",
    )
    re_mod.send_registrant_moved(
        "a@example.com", re_mod.RegistrantEmail(**{**base, **over})
    )
    return out[0][1], out[0][2]


def test_words_for_a_new_place(monkeypatch):
    subject, body = _words(monkeypatch, was_place="הרצל 5, חדרה")
    assert subject == "המקום של «יום פתוח» השתנה"
    assert "מאפיית הגליל שינו את המקום של «יום פתוח»." in body
    assert "המקום החדש: הגפן 12, חדרה (קודם: הרצל 5, חדרה)" in body
    assert "מתי: 17.11.2026, 10:00" in body
    assert "המועד" not in body


def test_words_for_both(monkeypatch):
    subject, body = _words(
        monkeypatch, was="16.11.2026, 10:00", was_place="הרצל 5, חדרה"
    )
    assert subject == "המועד והמקום של «יום פתוח» השתנו"
    assert "מאפיית הגליל שינו את המועד והמקום של «יום פתוח»." in body
    assert "המועד החדש: 17.11.2026, 10:00 (במקום 16.11.2026, 10:00)" in body
    assert "המקום החדש: הגפן 12, חדרה (קודם: הרצל 5, חדרה)" in body


def test_words_of_a_course_name_the_old_place(monkeypatch):
    out: list[tuple] = []
    monkeypatch.setattr(re_mod, "send_email", lambda *a, **k: out.append(a))
    re_mod.send_registrant_course_changed(
        "a@example.com",
        re_mod.RegistrantEmail(
            title="קורס",
            date_text="",
            time_text="",
            place="הגפן 12",
            host_name="מאפיית הגליל",
            cancel_url="u",
            was_place="הרצל 5",
        ),
        meetings=("17.11.2026, 10:00",),
    )
    assert "איפה: הגפן 12 (קודם: הרצל 5)" in out[0][2]
