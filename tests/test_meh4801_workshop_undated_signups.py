"""MEH-4801: people who signed up before the workshop had dates keep their place.

Before: a sign-up made while the workshop was one pool has no date, and places
are counted per date, so adding dates made every such place free again. Their
waitlist was never offered anything either.
"""

from datetime import time, timedelta

import pytest

import app.services.registration_waitlist as wl
from app import pricing
from app.models.billing import BusinessBilling
from app.models.models import Experience, Registration
from app.utils.clock import israel_today, utc_now

from conftest import auth_header, make_user
from test_meh3441_session_signups import (  # noqa: F401 — `mail` is a fixture
    D1,
    D2,
    _join,
    _s,
    _workshop,
    mail,
)

PAST = israel_today() - timedelta(days=3)


def _one_off(db, **kw):
    kw = {"event_date": D1, "event_time": time(10, 0), "max_participants": 2, **kw}
    host, ex = _workshop(db, sessions=None, **kw)
    ex.is_recurring = False
    db.commit()
    return host, ex


def _add_dates(client, host, ex, *sessions, **body):
    return client.put(
        f"/experiences/{ex.id}",
        json={"is_recurring": True, "sessions": list(sessions), **body},
        headers=auth_header(host),
    )


def _on(db, email):
    db.expire_all()
    r = db.query(Registration).filter(Registration.email == email).one()
    return r.session_date, r.session_time


def _left(res):
    return {s["date"]: s["spots_left"] for s in res.json()["sessions"]}


@pytest.fixture
def full(client, db, mail):  # noqa: F811
    """A one-off with 2 places, both taken on the site."""
    host, ex = _one_off(db)
    for who in ("a@example.com", "b@example.com"):
        assert _join(client, ex, who).status_code == 201
    return host, ex


class TestOneOffGetsDates:
    def test_their_places_are_still_taken(self, client, db, full):
        host, ex = full
        res = _add_dates(client, host, ex, _s(D1), _s(D2))
        assert res.status_code == 200, res.text
        assert _left(res) == {D1.isoformat(): 0, D2.isoformat(): 2}
        assert _on(db, "a@example.com") == (D1, time(10, 0))
        ex.status = "approved"  # new dates went back to review
        db.commit()
        assert _join(client, ex, "c@example.com", D1).status_code == 409
        assert _join(client, ex, "c@example.com", D2).status_code == 201

    def test_the_waitlist_goes_with_them_and_is_offered(self, client, db, full, mail):  # noqa: F811
        host, ex = full
        assert _join(client, ex, "w@example.com", waitlist=True).status_code == 201
        assert _add_dates(client, host, ex, _s(D1), _s(D2)).status_code == 200
        assert _on(db, "w@example.com")[0] == D1
        ex.status = "approved"  # new dates went back to review (an offer
        db.commit()  # waits for the page: test_meh4467_waitlist_offer_gates)
        reg = db.query(Registration).filter_by(email="a@example.com").one()
        assert (
            client.post(f"/registrations/{reg.cancel_token}/cancel").status_code == 200
        )
        assert [to for kind, to, _ in mail if kind == "offer"] == ["w@example.com"]

    def test_refused_when_their_date_is_left_out(self, client, db, full):
        host, ex = full
        res = _add_dates(client, host, ex, _s(D2))
        assert res.status_code == 422, res.text
        detail = res.json()["detail"]
        assert detail["code"] == "workshop_own_date_missing"
        assert detail["params"]["date"] == f"{D1.strftime('%d.%m.%Y')}, 10:00"
        db.expire_all()
        assert not db.get(Experience, ex.id).sessions

    @pytest.mark.parametrize("how", [{"is_recurring": True}, {"by_arrangement": True}])
    def test_refused_in_two_steps_too(self, client, db, full, how):
        """Recurring first and dates later would lose the day they were told."""
        host, ex = full
        res = client.put(f"/experiences/{ex.id}", json=how, headers=auth_header(host))
        assert res.status_code == 422, res.text
        assert res.json()["detail"]["code"] == "workshop_own_date_missing"

    def test_another_hour_that_day_is_not_their_date(self, client, db, full):
        host, ex = full
        assert _add_dates(client, host, ex, _s(D1, "18:00")).status_code == 422

    def test_the_admin_edit_does_the_same(self, client, db, full):
        _host, ex = full
        admin = make_user(db, role="admin", email="admin4801@example.com")
        r = client.put(
            f"/admin/experiences/{ex.id}",
            json={"is_recurring": True, "sessions": [_s(D1)], "owner_consent": True},
            headers=auth_header(admin),
        )
        assert r.status_code == 200, r.text
        assert _on(db, "a@example.com")[0] == D1

    def test_removing_the_date_later_still_cancels_them(self, client, db, full, mail):  # noqa: F811
        host, ex = full
        assert _add_dates(client, host, ex, _s(D1), _s(D2)).status_code == 200
        assert _add_dates(client, host, ex, _s(D2)).status_code == 409
        res = _add_dates(client, host, ex, _s(D2), cancels_people=2)
        assert res.status_code == 200, res.text
        gone = {to for kind, to, _ in mail if kind == "send_registrant_cancelled"}
        assert gone == {"a@example.com", "b@example.com"}

    def test_no_sign_ups_any_dates(self, client, db):
        host, ex = _one_off(db)
        assert _add_dates(client, host, ex, _s(D2)).status_code == 200

    def test_with_no_hour_they_join_that_day(self, client, db, mail):  # noqa: F811
        host, ex = _one_off(db, event_time=None)
        assert _join(client, ex, "a@example.com").status_code == 201
        res = _add_dates(client, host, ex, _s(D1, "18:00"), _s(D1, "09:00"))
        assert res.status_code == 200, res.text
        assert _on(db, "a@example.com") == (D1, time(9, 0))


class TestAlreadyRecurring:
    def test_they_join_the_first_day_when_it_is_listed(self, client, db, mail):  # noqa: F811
        host, ex = _workshop(
            db, sessions=None, event_date=D1, event_time=time(10, 0), max_participants=2
        )
        assert _join(client, ex, "a@example.com").status_code == 201
        res = _add_dates(client, host, ex, _s(D1), _s(D2))
        assert _left(res) == {D1.isoformat(): 1, D2.isoformat(): 2}

    @pytest.mark.parametrize("first", [D1, PAST])
    def test_with_no_known_date_they_stay_undated(self, client, db, first, mail):  # noqa: F811
        host, ex = _workshop(
            db,
            sessions=None,
            event_date=first,
            event_time=time(10, 0),
            max_participants=2,
        )
        assert _join(client, ex, "a@example.com").status_code == 201
        assert _add_dates(client, host, ex, _s(D2)).status_code == 200
        assert _on(db, "a@example.com") == (None, None)

    def test_a_later_edit_does_not_put_them_on_a_full_date(self, client, db, mail):  # noqa: F811
        host, ex = _workshop(
            db, sessions=None, event_date=D1, event_time=time(10, 0), max_participants=2
        )
        assert _join(client, ex, "a@example.com").status_code == 201
        assert _add_dates(client, host, ex, _s(D2)).status_code == 200
        db.refresh(ex)
        ex.status = "approved"
        db.commit()
        for who in ("c@example.com", "d@example.com"):
            assert _join(client, ex, who, D2).status_code == 201
        res = _add_dates(client, host, ex, _s(D2), event_date=D2.isoformat())
        assert res.status_code == 200, res.text
        assert _on(db, "a@example.com") == (None, None)


class TestTheOffSiteNumber:
    def test_moves_to_the_workshops_own_date(self, client, db):
        host, ex = _one_off(db, max_participants=5, participants_count=3)
        res = _add_dates(client, host, ex, _s(D1), _s(D2))
        assert res.status_code == 200, res.text
        assert res.json()["participants_count"] == 0
        assert _left(res) == {D1.isoformat(): 2, D2.isoformat(): 5}

    def test_a_number_typed_for_the_date_wins(self, client, db):
        host, ex = _one_off(db, max_participants=5, participants_count=3)
        res = _add_dates(client, host, ex, _s(D1, count=1))
        assert _left(res) == {D1.isoformat(): 4}

    def test_an_old_number_on_a_workshop_with_dates_is_left_alone(self, client, db):
        host, ex = _workshop(
            db,
            event_date=D1,
            event_time=time(10, 0),
            max_participants=5,
            participants_count=3,
        )
        res = _add_dates(client, host, ex, _s(D1), _s(D2))
        assert res.json()["participants_count"] == 3
        assert _left(res) == {D1.isoformat(): 5, D2.isoformat(): 5}


@pytest.fixture
def offered(monkeypatch, mail):  # noqa: F811
    sent = []
    monkeypatch.setattr(wl, "send_waitlist_offer", lambda to, *a, **k: sent.append(to))
    return sent


class TestAnEditThatOpensAPlace:
    """The waitlist is offered what the owner opens, not only a cancel."""

    @pytest.fixture
    def waiting(self, client, db, mail):  # noqa: F811
        """D1: 2 places, 1 off the site + 1 on it. Two people wait."""
        host, ex = _workshop(db, sessions=[_s(D1, count=1), _s(D2)], max_participants=2)
        assert _join(client, ex, "a@example.com", D1).status_code == 201
        for who in ("w1@example.com", "w2@example.com"):
            assert _join(client, ex, who, D1, waitlist=True).status_code == 201
        return host, ex

    def _put(self, client, user, ex, **body):
        res = client.put(f"/experiences/{ex.id}", json=body, headers=auth_header(user))
        assert res.status_code == 200, res.text

    def test_a_lower_off_site_number_offers_that_date_once(
        self, client, db, waiting, offered
    ):
        host, ex = waiting
        self._put(client, host, ex, sessions=[_s(D1), _s(D2)])
        assert offered == ["w1@example.com"]
        self._put(client, host, ex, sessions=[_s(D1), _s(D2, count=1)])
        assert offered == ["w1@example.com"]  # the one place is already on offer

    def test_an_edit_that_opens_nothing_offers_nothing(
        self, client, db, waiting, offered
    ):
        host, ex = waiting
        self._put(client, host, ex, sessions=[_s(D1, count=1), _s(D2, count=1)])
        assert offered == []

    def test_a_higher_cap_waits_for_the_page_to_be_up(
        self, client, db, waiting, offered, monkeypatch
    ):
        monkeypatch.setattr(
            "app.services.experience_writes.auto_publishable", lambda *a, **k: False
        )
        host, ex = waiting
        # The words changed too, so the page goes back to review. Places alone
        # do not send it there (test_workshop_edit_review.py).
        self._put(
            client,
            host,
            ex,
            max_participants=4,
            description="תיאור חדש ומפורט יותר לסדנה",
        )
        db.refresh(ex)
        assert (ex.status, offered) == ("pending", [])
        admin = make_user(db, role="admin", email="admin4801b@example.com")
        r = client.post(
            f"/admin/experiences/{ex.id}/approve", headers=auth_header(admin)
        )
        assert r.status_code == 200, r.text
        assert offered == ["w1@example.com", "w2@example.com"]

    def test_a_workshop_without_dates(self, client, db, offered):
        host, ex = _one_off(db, participants_count=2)
        assert _join(client, ex, "w@example.com", waitlist=True).status_code == 201
        self._put(client, host, ex, participants_count=1)
        assert offered == ["w@example.com"]

    @pytest.mark.parametrize(
        "closed", [{"registration_method": "whatsapp"}, {"event_date": PAST}]
    )
    def test_closed_sign_up_offers_nothing(self, client, db, offered, closed):
        host, ex = _one_off(db, participants_count=2)
        assert _join(client, ex, "w@example.com", waitlist=True).status_code == 201
        for field, value in closed.items():
            setattr(ex, field, value)
        db.commit()
        self._put(client, host, ex, participants_count=1)
        assert offered == []

    def test_a_business_off_the_site_offers_nothing(self, client, db, offered):
        host, ex = _one_off(db, participants_count=2)
        assert _join(client, ex, "w@example.com", waitlist=True).status_code == 201
        host.producer.status = "pending"
        db.commit()
        self._put(client, host, ex, participants_count=1)
        assert offered == []

    @pytest.mark.parametrize("state", ["page_only", "active"])
    def test_a_stopped_paid_workshop_offers_nothing(
        self, client, db, offered, monkeypatch, state
    ):
        """MEH-3180: the form would refuse her, so no email sends her to it."""
        monkeypatch.setattr(pricing, "BILLING_PHASE", "billing")
        host, ex = _one_off(db, participants_count=2, price_per_person=80)
        assert _join(client, ex, "w@example.com", waitlist=True).status_code == 201
        db.merge(BusinessBilling(producer_id=host.producer_id, state=state))
        db.commit()
        self._put(client, host, ex, participants_count=1)
        assert offered == ([] if state == "page_only" else ["w@example.com"])

    def test_an_old_offer_does_not_hold_the_next_place(
        self, client, db, waiting, offered
    ):
        host, ex = waiting
        w1 = db.query(Registration).filter_by(email="w1@example.com").one()
        w1.waitlist_offered_at = utc_now() - wl.OFFER_STANDS - timedelta(minutes=1)
        db.commit()
        self._put(client, host, ex, sessions=[_s(D1), _s(D2)])
        assert offered == ["w2@example.com"]
