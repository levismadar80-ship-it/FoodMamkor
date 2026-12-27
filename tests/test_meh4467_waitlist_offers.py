"""MEH-4467: when a place on a waiting list is offered, and to whom.

A freed place goes to the first one waiting only while the form would take
her: the page is public and the date she waits for is ahead. Otherwise she
keeps her turn, and the offer goes out when the page is back.
"""

from datetime import timedelta

import pytest

from app.models.models import Experience, Registration
import app.services.experience_writes as ew
import app.services.registration_waitlist as wl
from app.utils.clock import israel_today, utc_now
from conftest import auth_header
from test_meh2763_registrations import _event, _owner, _signup
from test_meh3441_session_signups import D1, _join, _s, _workshop, mail  # noqa: F401


def _join_event(client, ev, email, **extra):
    return client.post(
        f"/events/{ev.id}/registrations", json={**_signup(email=email), **extra}
    )


def _offers(mail):
    return [to for kind, to, _ in mail if kind == "offer"]


def _cancel(client, db, email):
    reg = db.query(Registration).filter_by(email=email).one()
    return client.post(f"/registrations/{reg.cancel_token}/cancel")


class TestNoOfferTheFormWouldRefuse:
    def test_in_review_she_keeps_her_turn_until_the_page_is_back(
        self, client, db, mail, monkeypatch
    ):
        host, ex = _workshop(db)
        assert _join(client, ex, "a@example.com", D1).status_code == 201
        assert _join(client, ex, "w@example.com", D1, waitlist=True).status_code == 201
        monkeypatch.setattr(
            ew,
            "validate_experience",
            lambda *_a, **_k: {"status": "FLAGGED", "reason": "x", "suggestion": None},
        )
        res = client.put(
            f"/experiences/{ex.id}",
            json={"requirements": "להביא סינר"},
            headers=auth_header(host),
        )
        assert res.json()["status"] == "pending"
        assert _cancel(client, db, "a@example.com").status_code == 200
        assert _offers(mail) == []  # its link would open a 404

        db.expire_all()
        ex = db.get(Experience, ex.id)
        ex.status = "approved"
        db.commit()
        offered = wl.offer_open_places(db, ex)
        assert [to for to, *_ in offered] == ["w@example.com"]

    def test_a_date_that_passed_offers_nobody(self, client, db, mail):
        host, ex = _workshop(db, sessions=[_s(D1)])
        assert _join(client, ex, "a@example.com", D1).status_code == 201
        assert _join(client, ex, "w@example.com", D1, waitlist=True).status_code == 201
        yesterday = israel_today() - timedelta(days=1)
        ex.sessions = [_s(yesterday)]
        db.query(Registration).update({"session_date": yesterday})
        db.commit()
        assert _cancel(client, db, "a@example.com").status_code == 200
        assert _offers(mail) == []

    def test_an_upcoming_date_is_still_offered(self, client, db, mail):
        host, ex = _workshop(db)
        assert _join(client, ex, "a@example.com", D1).status_code == 201
        assert _join(client, ex, "w@example.com", D1, waitlist=True).status_code == 201
        assert _cancel(client, db, "a@example.com").status_code == 200
        assert _offers(mail) == ["w@example.com"]


class TestAnOfferThatWasLostIsMadeAgain:
    """Bug 23: the day's email quota swallowed the offer, but the row was
    stamped, and an offer was once per row, ever."""

    def _event_full(self, client, db, waiting):
        owner = _owner(db, email="o@example.com")
        ev = _event(db, owner, max_participants=2)
        for who in ("a@example.com", "b@example.com"):
            assert _join_event(client, ev, who).status_code == 201
        for who in waiting:
            res = _join_event(client, ev, who, waitlist=True)
            assert res.status_code == 201
        return ev

    def _stamp(self, db, email, ago):
        row = db.query(Registration).filter_by(email=email).one()
        row.waitlist_offered_at = utc_now() - ago
        db.commit()

    def test_a_day_later_the_next_free_place_reaches_her_again(self, client, db, mail):
        self._event_full(client, db, ["w@example.com"])
        assert _cancel(client, db, "a@example.com").status_code == 200
        assert _offers(mail) == ["w@example.com"]
        self._stamp(db, "w@example.com", timedelta(hours=25))
        assert _cancel(client, db, "b@example.com").status_code == 200
        assert _offers(mail) == ["w@example.com", "w@example.com"]

    def test_within_the_day_she_is_not_asked_twice(self, client, db, mail):
        self._event_full(client, db, ["w@example.com"])
        assert _cancel(client, db, "a@example.com").status_code == 200
        self._stamp(db, "w@example.com", timedelta(hours=2))
        assert _cancel(client, db, "b@example.com").status_code == 200
        assert _offers(mail) == ["w@example.com"]

    def test_whoever_was_never_asked_comes_first(self, client, db, mail):
        self._event_full(client, db, ["w@example.com", "x@example.com"])
        self._stamp(db, "w@example.com", timedelta(days=2))
        assert _cancel(client, db, "a@example.com").status_code == 200
        assert _offers(mail) == ["x@example.com"]


@pytest.mark.parametrize("cap", [3, None], ids=["higher", "removed"])
def test_an_event_whose_cap_is_raised_offers_its_waitlist(
    client, db, monkeypatch, cap
):
    """Bug 25: workshops and group buys offered a raised cap, events not."""
    owner = _owner(db, email="o@example.com")
    ev = _event(db, owner, max_participants=1)
    assert _join_event(client, ev, "a@example.com").status_code == 201
    res = _join_event(client, ev, "w@example.com", waitlist=True)
    assert res.json()["status"] == "waitlisted"
    sent = []
    monkeypatch.setattr(wl, "send_waitlist_offer", lambda to, *_a, **_k: sent.append(to))
    res = client.put(
        f"/events/{ev.id}", json={"max_participants": cap}, headers=auth_header(owner)
    )
    assert res.status_code == 200, res.text
    assert sent == ["w@example.com"]
