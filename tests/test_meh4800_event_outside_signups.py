"""MEH-4800 — sign-ups an event's owner took off the site («נרשמו מחוץ לאתר»)
share its places with the site's own sign-ups.

Before: an event had nowhere to write them, so with 10 places and 6 people
signed up on WhatsApp the site went on to sell all 10.
"""

from datetime import date, timedelta

import pytest

import app.services.registration_waitlist as wl
from app.models.models import Event, Registration
from app.utils.clock import israel_today
from conftest import auth_header
from test_meh2763_registrations import _event, _experience, _owner, _signup


@pytest.fixture
def offers(monkeypatch):
    calls = []
    monkeypatch.setattr(
        wl,
        "send_waitlist_offer",
        lambda to, m, url, test_cause=False: calls.append((to, url)),
    )
    return calls


def _join(client, ev, email, **extra):
    return client.post(
        f"/events/{ev.id}/registrations", json={**_signup(email=email), **extra}
    )


def _put(client, owner, ev, **changes):
    return client.put(f"/events/{ev.id}", json=changes, headers=auth_header(owner))


def _setup(db, **kw):
    owner = _owner(db, email="owner@example.com")
    return owner, _event(db, owner, **kw)


def test_the_outside_signups_take_places(client, db):
    owner, ev = _setup(db, max_participants=10)
    assert _join(client, ev, "a@example.com", party_size=4).status_code == 201
    res = _put(client, owner, ev, participants_count=6)
    assert res.status_code == 200, res.text
    out = res.json()
    assert (out["participants_count"], out["registered_count"], out["spots_left"]) == (6, 4, 0)
    assert client.get(f"/events/{ev.id}").json()["spots_left"] == 0
    full = _join(client, ev, "b@example.com")
    assert full.status_code == 409
    assert full.json()["detail"]["code"] == "registration_full"


@pytest.mark.parametrize("outside,left", [(0, 3), (1, 2), (3, 0), (5, 0)])
def test_places_left_per_outside_count(client, db, outside, left):
    owner, ev = _setup(db, max_participants=3)
    assert _put(client, owner, ev, participants_count=outside).json()["spots_left"] == left


def test_a_party_that_does_not_fit_hears_how_many_are_left(client, db):
    owner, ev = _setup(db, max_participants=5)
    _put(client, owner, ev, participants_count=4)
    res = _join(client, ev, "a@example.com", party_size=2)
    assert res.json()["detail"]["code"] == "registration_not_enough"


def test_a_lower_count_offers_the_place_to_the_waitlist(client, db, offers):
    owner, ev = _setup(db, max_participants=10)
    _join(client, ev, "a@example.com", party_size=4)
    _put(client, owner, ev, participants_count=6)
    for email in ("w1@example.com", "w2@example.com"):
        assert _join(client, ev, email, waitlist=True).json() == {"status": "waitlisted"}
    assert offers == []
    _put(client, owner, ev, participants_count=5)
    assert [to for to, _ in offers] == ["w1@example.com"]
    # MEH-4821: the offer carries her own link, the page's address and her token.
    assert offers[0][1].split("#t=")[0].endswith(f"/events/{ev.id}")
    # Raising it, or saving the same number, offers nothing.
    _put(client, owner, ev, participants_count=5)
    _put(client, owner, ev, participants_count=6)
    assert len(offers) == 1


def test_the_cap_cannot_drop_below_site_plus_outside(client, db):
    owner, ev = _setup(db, max_participants=10)
    _join(client, ev, "a@example.com", party_size=2)
    _put(client, owner, ev, participants_count=3)
    res = _put(client, owner, ev, max_participants=4)
    assert res.status_code == 422
    assert "5" in res.json()["detail"]
    assert _put(client, owner, ev, max_participants=5).json()["spots_left"] == 0


def test_a_number_the_owner_cannot_see_trims_and_does_not_refuse(client, db):
    # On another sign-up method the list hides the field, so a refusal would
    # name people she has no way to change.
    owner, ev = _setup(db, max_participants=10)
    _put(client, owner, ev, participants_count=6)
    _put(client, owner, ev, registration_method="phone")
    res = _put(client, owner, ev, max_participants=4)
    assert res.status_code == 200, res.text
    assert res.json()["participants_count"] == 4


def test_no_signup_clears_the_count(client, db):
    owner, ev = _setup(db, max_participants=10)
    _put(client, owner, ev, participants_count=6)
    assert _put(client, owner, ev, registration_method="none").json()["participants_count"] == 0


def test_null_and_other_edits_leave_the_count_alone(client, db):
    owner, ev = _setup(db, max_participants=10)
    _put(client, owner, ev, participants_count=6)
    assert _put(client, owner, ev, participants_count=None).json()["participants_count"] == 6
    assert _put(client, owner, ev, title="יום פתוח בחווה").json()["participants_count"] == 6


def test_a_negative_count_is_refused(client, db):
    owner, ev = _setup(db, max_participants=10)
    assert _put(client, owner, ev, participants_count=-1).status_code == 422


def test_the_count_alone_mails_nobody(client, db, monkeypatch):
    import app.services.booking_cancellations as bc

    moved = []
    monkeypatch.setattr(bc, "notify_item_moved", lambda *a, **k: moved.append(a) or 0)
    owner, ev = _setup(db, max_participants=10)
    _join(client, ev, "a@example.com")
    assert _put(client, owner, ev, participants_count=2).status_code == 200
    assert moved == []


def test_a_new_event_starts_at_zero_every_week(client, db):
    owner, _ = _setup(db)
    start: date = israel_today() + timedelta(days=3)
    res = client.post(
        "/events",
        json={
            "title": "שוק שבועי בחווה",
            "event_date": start.isoformat(),
            "city": "חדרה",
            "category": "שוק",
            "max_participants": 10,
            "participants_count": 7,
            "repeat_weekly_until": (start + timedelta(days=7)).isoformat(),
        },
        headers=auth_header(owner),
    )
    assert res.status_code in (200, 201), res.text
    rows = db.query(Event).filter(Event.title == "שוק שבועי בחווה").all()
    assert [e.participants_count for e in rows] == [0, 0]


def test_the_owner_email_counts_the_outside_signups(client, db, monkeypatch):

    seen = []
    monkeypatch.setattr(
        "app.services.signup_writes.OwnerNewEmail", lambda **kw: seen.append(kw["spots_left"]) or kw
    )
    owner, ev = _setup(db, max_participants=5)
    _put(client, owner, ev, participants_count=2)
    assert _join(client, ev, "a@example.com").status_code == 201
    assert seen == [2]


def test_a_cancel_offers_nothing_while_the_outside_count_fills_the_event(client, db, offers):
    owner, ev = _setup(db, max_participants=2)
    _join(client, ev, "a@example.com")
    _put(client, owner, ev, participants_count=1)
    _join(client, ev, "w@example.com", waitlist=True)
    db.expire_all()
    item = db.get(Event, ev.id)
    # Stored directly: the route itself lowers it to the one free place.
    item.participants_count = 2
    reg = db.query(Registration).filter_by(email="a@example.com").one()
    reg.status = "cancelled"
    db.commit()
    assert wl.places_to_offer(db, item) == 0


def test_the_offer_works_for_a_workshop_too(client, db, offers):
    # The shared half: the workshop routes call the same function.
    from fastapi import BackgroundTasks

    ex = _experience(db, _owner(db), max_participants=2, participants_count=2)
    body = {**_signup(email="w@example.com"), "waitlist": True}
    assert client.post(f"/experiences/{ex.id}/registrations", json=body).json() == {
        "status": "waitlisted"
    }
    ex.participants_count = 1
    tasks = BackgroundTasks()
    wl.queue_offers(tasks, wl.offer_open_places(db, ex))
    assert [t.args[0] for t in tasks.tasks] == ["w@example.com"]


def test_a_number_above_the_free_places_is_lowered_to_them(client, db, offers):
    # Stored as 10 it would swallow the place the cancel frees.
    owner, ev = _setup(db, max_participants=10)
    _join(client, ev, "a@example.com", party_size=6)
    out = _put(client, owner, ev, participants_count=10).json()
    assert (out["participants_count"], out["spots_left"]) == (4, 0)


@pytest.mark.parametrize("method,left", [("phone", 10), ("site_form", 0)])
def test_another_signup_method_does_not_leave_the_page_full(client, db, method, left):
    # The owner cannot see or edit the number there, so it closes nothing;
    # back on the site's form it counts again.
    owner, ev = _setup(db, max_participants=10)
    _put(client, owner, ev, participants_count=10)
    _put(client, owner, ev, registration_method="phone")
    _put(client, owner, ev, registration_method=method)
    assert client.get(f"/events/{ev.id}").json()["spots_left"] == left
