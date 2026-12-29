"""MEH-3441 (stage 2 of MEH-3264): a recurring workshop booked per date.

Before: places, the waitlist and the duplicate check counted the whole
workshop, so once this week was full nobody could book next week, and a
visitor who came last week could not sign up again. Now an owner lists dates
and each one has its own places, waitlist and sign-ups.
"""

import secrets
from datetime import timedelta

import pytest

import app.routers.registrations as r
import app.services.booking_cancellations as bc
from app.services.email_dates import day_he  # noqa: E402
from app.models.models import Experience, Registration
from app.utils.clock import israel_today

from tests.conftest import auth_header, make_user
from test_meh2763_registrations import _experience, _owner, _signup

D1 = israel_today() + timedelta(days=7)
D2 = israel_today() + timedelta(days=14)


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
            r, name, lambda to, m, test_cause=False, _n=name: calls.append((_n, to, m))
        )
    monkeypatch.setattr(
        r,
        "send_waitlist_offer",
        lambda to, m, url, test_cause=False: calls.append(("offer", to, m)),
    )
    for name in ("send_registrant_cancelled",):
        monkeypatch.setattr(
            bc, name, lambda to, m, _n=name, **kw: calls.append((_n, to, m))
        )
    return calls


def _s(day, at="10:00", count=0):
    return {"date": day.isoformat(), "time": at, "participants_count": count}


def _workshop(db, **kw):
    host = _owner(db, email="host@example.com")
    ex = _experience(
        db,
        host,
        is_recurring=True,
        max_participants=kw.pop("max_participants", 1),
        sessions=kw.pop("sessions", [_s(D1), _s(D2)]),
        **kw,
    )
    return host, ex


def _join(client, ex, email, day=None, **kw):
    at = kw.get("at", "10:00")
    body = {**_signup(email=email), "waitlist": kw.get("waitlist", False)}
    if "party_size" in kw:
        body["party_size"] = kw["party_size"]
    if day is not None:
        body |= {"session_date": day.isoformat(), "session_time": at}
    return client.post(f"/experiences/{ex.id}/registrations", json=body)


def _put(client, host, ex, sessions, **more):
    return client.put(
        f"/experiences/{ex.id}",
        json={"sessions": sessions, **more},
        headers=auth_header(host),
    )


def _active(db, email):
    return (
        db.query(Registration.session_date, Registration.status)
        .filter(Registration.email == email)
        .order_by(Registration.session_date)
        .all()
    )


# ---------- the owner saves dates ----------


class TestOwnerSavesDates:
    def test_dates_are_stored_sorted_and_do_not_resend_to_moderation(self, client, db):
        host, ex = _workshop(db, sessions=None, max_participants=5)
        res = _put(client, host, ex, [_s(D2, "18:00", 2), _s(D1)])
        assert res.status_code == 200, res.text
        db.expire_all()
        got = db.get(Experience, ex.id)
        assert got.sessions == [_s(D1), _s(D2, "18:00", 2)]
        assert got.status == "approved"

    def test_a_date_twice_is_refused(self, client, db):
        host, ex = _workshop(db)
        res = _put(client, host, ex, [_s(D1), _s(D1)])
        assert res.status_code == 422
        assert "המועד הזה כבר ברשימה." in res.text

    def test_a_new_past_date_is_refused(self, client, db):
        host, ex = _workshop(db)
        res = _put(client, host, ex, [_s(israel_today() - timedelta(days=1))])
        assert res.status_code == 422
        assert "בחרו תאריך עתידי." in res.text

    def test_thirteen_upcoming_dates_are_refused(self, client, db):
        host, ex = _workshop(db)
        days = [_s(israel_today() + timedelta(days=i)) for i in range(2, 15)]
        res = _put(client, host, ex, days)
        assert res.status_code == 422
        assert "אפשר להוסיף עד 12 מועדים קדימה." in res.text
        assert _put(client, host, ex, days[:12]).status_code == 200

    def test_a_past_date_already_stored_is_dropped_not_refused(self, client, db):
        past = israel_today() - timedelta(days=3)
        host, ex = _workshop(db, sessions=[_s(past), _s(D1)])
        assert _put(client, host, ex, [_s(past), _s(D1), _s(D2)]).status_code == 200
        db.expire_all()
        assert db.get(Experience, ex.id).sessions == [_s(D1), _s(D2)]

    def test_removing_a_date_cancels_its_sign_ups_and_mails_them(
        self, client, db, mail
    ):
        host, ex = _workshop(db, max_participants=5)
        assert _join(client, ex, "a@example.com", D1).status_code == 201
        assert _join(client, ex, "b@example.com", D2).status_code == 201
        mail.clear()
        assert _put(client, host, ex, [_s(D2)], cancels_people=1).status_code == 200
        db.expire_all()
        assert _active(db, "a@example.com") == [(D1, "cancelled")]
        assert _active(db, "b@example.com") == [(D2, "registered")]
        assert [(k, to) for k, to, _ in mail] == [
            ("send_registrant_cancelled", "a@example.com")
        ]

    @pytest.mark.parametrize("told", [{}, {"cancels_people": 2}])
    @pytest.mark.parametrize(
        "edit", [{"sessions": [_s(D2)]}, {"is_recurring": False}], ids=["one", "all"]
    )
    def test_more_people_than_she_was_told_refuses_the_save(
        self, client, db, mail, edit, told
    ):
        """Someone signed up after the form was opened: nobody is cancelled
        until she has seen the number that is true now."""
        host, ex = _workshop(db, max_participants=5)
        assert _join(client, ex, "a@example.com", D1, party_size=2).status_code == 201
        _reg(db, ex, "w@example.com", D1, status="waitlisted")
        mail.clear()
        url, headers = f"/experiences/{ex.id}", auth_header(host)
        res = client.put(url, json={**edit, **told}, headers=headers)
        assert res.status_code == 409, res.text
        detail = res.json()["detail"]
        assert detail["code"] == "workshop_cancels_people"
        assert detail["params"] == {"count": 3}
        db.expire_all()
        assert _active(db, "a@example.com") == [(D1, "registered")]
        assert len(db.get(Experience, ex.id).sessions) == 2
        assert mail == []

        res = client.put(url, json={**edit, "cancels_people": 3}, headers=headers)
        assert res.status_code == 200, res.text
        assert _active(db, "a@example.com") == [(D1, "cancelled")]

    def test_the_forms_whole_body_gets_the_number_not_a_conflict(
        self, client, db, mail
    ):
        """The form sends what it was opened with. A sign-up since then is not
        somebody else's edit."""
        host, ex = _workshop(db, max_participants=5)
        url, headers = f"/experiences/{ex.id}", auth_header(host)
        opened = client.get(url, headers=headers).json()["sessions"]
        assert _join(client, ex, "a@example.com", D1).status_code == 201
        body = {"sessions": [_s(D2)], "seen": {"sessions": opened}}
        res = client.put(url, json=body, headers=headers)
        assert res.status_code == 409, res.text
        assert res.json()["detail"]["code"] == "workshop_cancels_people"
        body["cancels_people"] = 1
        assert client.put(url, json=body, headers=headers).status_code == 200

    def test_the_admin_form_says_the_number_too(self, client, db, mail):
        _host, ex = _workshop(db, max_participants=5)
        assert _join(client, ex, "a@example.com", D1).status_code == 201
        headers = auth_header(make_user(db, role="admin", email="adm@example.com"))
        body = {"sessions": [_s(D2)], "owner_consent": True}
        url = f"/admin/experiences/{ex.id}"
        assert client.put(url, json=body, headers=headers).status_code == 409
        body["cancels_people"] = 1
        assert client.put(url, json=body, headers=headers).status_code == 200


# ---------- sign-up per date ----------


class TestSignupPerDate:
    def test_a_workshop_with_dates_needs_one(self, client, db):
        _host, ex = _workshop(db)
        res = _join(client, ex, "a@example.com")
        assert res.status_code == 422
        assert "בחרו מועד." in res.text

    def test_a_date_not_on_the_list_is_closed(self, client, db):
        _host, ex = _workshop(db)
        res = _join(client, ex, "a@example.com", D1, at="11:00")
        assert res.status_code == 409

    def test_a_full_date_beside_a_free_one(self, client, db, mail):
        _host, ex = _workshop(db)
        assert _join(client, ex, "a@example.com", D1).status_code == 201
        assert _join(client, ex, "b@example.com", D1).status_code == 409
        assert _join(client, ex, "b@example.com", D2).status_code == 201

    def test_the_owner_tally_of_one_date_fills_only_that_date(self, client, db, mail):
        _host, ex = _workshop(db, sessions=[_s(D1, count=1), _s(D2)])
        assert _join(client, ex, "a@example.com", D1).status_code == 409
        assert _join(client, ex, "a@example.com", D2).status_code == 201

    def test_one_address_on_two_dates(self, client, db, mail):
        _host, ex = _workshop(db, max_participants=5)
        assert _join(client, ex, "a@example.com", D1).status_code == 201
        assert _join(client, ex, "a@example.com", D2).status_code == 201
        assert _join(client, ex, "a@example.com", D1).status_code == 201  # silent
        assert _active(db, "a@example.com") == [(D1, "registered"), (D2, "registered")]

    def test_a_workshop_without_dates_works_as_before(self, client, db, mail):
        _host, ex = _workshop(db, sessions=None)
        assert _join(client, ex, "a@example.com").status_code == 201
        assert _active(db, "a@example.com") == [(None, "registered")]

    def test_the_emails_name_the_date(self, client, db, mail):
        _host, ex = _workshop(db)
        assert _join(client, ex, "a@example.com", D2, at="10:00").status_code == 201
        visitor = next(m for k, to, m in mail if k == "send_visitor_confirmation")
        owner = next(m for k, to, m in mail if k == "send_owner_new_registration")
        assert (visitor.date_text, visitor.time_text) == (
            day_he(D2),
            "10:00",
        )
        assert owner.session_text == f"{day_he(D2)}, 10:00"


# ---------- the waitlist per date ----------


class TestWaitlistPerDate:
    def test_a_cancel_offers_the_place_to_the_same_date_only(self, client, db, mail):
        _host, ex = _workshop(db)
        assert _join(client, ex, "a@example.com", D1).status_code == 201
        assert _join(client, ex, "b@example.com", D2).status_code == 201
        assert _join(client, ex, "w2@example.com", D2, waitlist=True).json() == {
            "status": "waitlisted"
        }
        assert _join(client, ex, "w1@example.com", D1, waitlist=True).json() == {
            "status": "waitlisted"
        }
        mail.clear()
        a = db.query(Registration).filter_by(email="a@example.com").one()
        res = client.post(f"/registrations/{a.cancel_token}/cancel")
        assert res.status_code == 200
        assert res.json()["event_date"] == D1.isoformat()
        assert [to for k, to, _ in mail if k == "offer"] == ["w1@example.com"]

    def test_a_sign_up_from_before_the_dates_frees_no_place(self, client, db, mail):
        """MEH-4467: the form takes only a date, so there is nothing to offer
        to someone who waits without one."""
        _host, ex = _workshop(db)
        old = _reg(db, ex, "old@example.com", None)
        _reg(db, ex, "waits@example.com", None, status="waitlisted")
        mail.clear()
        res = client.post(f"/registrations/{old.cancel_token}/cancel")
        assert res.status_code == 200
        assert [to for k, to, _ in mail if k == "offer"] == []


# ---------- what is read back ----------


class TestReads:
    def test_the_public_page_lists_upcoming_dates_with_places(self, client, db, mail):
        past = israel_today() - timedelta(days=2)
        _host, ex = _workshop(
            db, max_participants=3, sessions=[_s(past), _s(D1, count=1), _s(D2)]
        )
        assert _join(client, ex, "a@example.com", D1).status_code == 201
        body = client.get(f"/experiences/{ex.id}").json()
        assert body["sessions"] == [
            {
                "date": D1.isoformat(),
                "time": "10:00",
                "participants_count": 1,
                "spots_left": 1,
                "registered": None,
            },
            {
                "date": D2.isoformat(),
                "time": "10:00",
                "participants_count": 0,
                "spots_left": 3,
                "registered": None,
            },
        ]
        assert body["spots_left"] is None  # per date, not one pool

    def test_the_owner_sees_who_each_date_holds_and_a_stranger_does_not(
        self, client, db, mail
    ):
        """MEH-3447: the owner's form asks before removing a date with people
        on it — signed up or waiting, by party size. Nobody else sees it."""
        host, ex = _workshop(db, max_participants=2, sessions=[_s(D1), _s(D2)])
        assert _join(client, ex, "a@example.com", D1, party_size=2).status_code == 201
        assert _join(client, ex, "w@example.com", D1, waitlist=True).status_code == 201
        owner = client.get(f"/experiences/{ex.id}", headers=auth_header(host)).json()
        assert [s["registered"] for s in owner["sessions"]] == [3, 0]
        public = client.get(f"/experiences/{ex.id}").json()
        assert [s["registered"] for s in public["sessions"]] == [None, None]
        listed = client.get("/experiences").json()
        mine = next(e for e in listed if e["id"] == str(ex.id))
        assert [s["registered"] for s in mine["sessions"]] == [None, None]

    def test_the_owner_list_gives_each_sign_up_its_date(self, client, db, mail):
        host, ex = _workshop(db, max_participants=5)
        assert _join(client, ex, "a@example.com", D2).status_code == 201
        rows = client.get(
            f"/experiences/{ex.id}/registrations", headers=auth_header(host)
        ).json()
        assert [(x["session_date"], x["session_time"]) for x in rows] == [
            (D2.isoformat(), "10:00:00")
        ]


def test_the_evening_before_a_date_its_sign_ups_are_reminded(
    client, db, mail, monkeypatch
):
    import app.services.registration_reminders as rr

    tomorrow = israel_today() + timedelta(days=1)
    _host, ex = _workshop(db, max_participants=5, sessions=[_s(tomorrow), _s(D2)])
    assert _join(client, ex, "soon@example.com", tomorrow).status_code == 201
    assert _join(client, ex, "later@example.com", D2).status_code == 201
    got = []
    monkeypatch.setattr(
        rr,
        "send_registration_reminder",
        lambda to, m, test_cause=False: got.append((to, m)),
    )
    assert rr.send_registration_reminders(db) == 1
    assert [to for to, _ in got] == ["soon@example.com"]
    assert got[0][1].date_text == day_he(tomorrow)


# ---------- review round 1: what the dates broke elsewhere ----------


def _reg(db, ex, email, day, **kw):
    from datetime import time as _time

    status = kw.pop("status", "registered")
    at = kw.pop("at", "10:00")

    row = Registration(
        experience_id=ex.id,
        name="דנה כהן",
        phone="0527654321",
        email=email,
        party_size=kw.pop("party_size", 1),
        status=status,
        session_date=day,
        session_time=_time.fromisoformat(at) if day else None,
        cancel_token=secrets.token_urlsafe(16),
        **kw,
    )
    db.add(row)
    db.commit()
    return row


class TestReviewRound1:
    def test_retention_keeps_a_dated_sign_up_until_its_date(self, db):
        from datetime import datetime, timezone

        from app.services.retention_purge import (
            REGISTRATION_RETENTION_DAYS,
            _purge_registrations,
        )

        _host, ex = _workshop(db, max_participants=5)
        old = datetime.now(timezone.utc) - timedelta(
            days=REGISTRATION_RETENTION_DAYS + 5
        )
        _reg(db, ex, "early@example.com", D2, created_at=old)
        _reg(db, ex, "undated@example.com", None, created_at=old)
        past = israel_today() - timedelta(days=REGISTRATION_RETENTION_DAYS + 1)
        _reg(db, ex, "gone@example.com", past)
        _purge_registrations(db, israel_today())
        db.expire_all()
        left = {r.email for r in db.query(Registration).all()}
        assert left == {"early@example.com"}

    def test_a_past_date_holds_no_places_in_the_cap_check(self, client, db, mail):
        host, ex = _workshop(db, max_participants=5)
        _reg(
            db, ex, "past@example.com", israel_today() - timedelta(days=7), party_size=5
        )
        assert _join(client, ex, "a@example.com", D1).status_code == 201
        assert _join(client, ex, "b@example.com", D2).status_code == 201
        # The past date's 5 places would refuse a cap of 1 if it still counted.
        res = client.put(
            f"/experiences/{ex.id}",
            json={"max_participants": 1},
            headers=auth_header(host),
        )
        assert res.status_code == 200, res.text

    def test_the_cap_check_counts_the_fullest_date_not_the_sum(self, client, db, mail):
        host, ex = _workshop(db, max_participants=5)
        for i in range(3):
            assert _join(client, ex, f"d1-{i}@example.com", D1).status_code == 201
        for i in range(3):
            assert _join(client, ex, f"d2-{i}@example.com", D2).status_code == 201
        ok = client.put(
            f"/experiences/{ex.id}",
            json={"max_participants": 3},
            headers=auth_header(host),
        )
        assert ok.status_code == 200, ok.text
        no = client.put(
            f"/experiences/{ex.id}",
            json={"max_participants": 2},
            headers=auth_header(host),
        )
        assert no.status_code == 422

    def test_deactivating_leaves_a_past_date_alone(self, client, db, mail):
        host, ex = _workshop(db, max_participants=5)
        _reg(db, ex, "past@example.com", israel_today() - timedelta(days=7))
        assert _join(client, ex, "a@example.com", D1).status_code == 201
        mail.clear()
        res = client.put(
            f"/experiences/{ex.id}",
            json={"is_active": False},
            headers=auth_header(host),
        )
        assert res.status_code == 200, res.text
        db.expire_all()
        assert _active(db, "past@example.com")[0][1] == "registered"
        assert _active(db, "a@example.com") == [(D1, "cancelled")]
        assert [to for k, to, _ in mail] == ["a@example.com"]

    def test_the_pre_block_count_leaves_a_past_date_out(self, client, db, mail):
        """MEH-3375 x MEH-3441: the admin is shown the set the block cancels,
        and the cancel leaves a past date alone — so the count does too."""
        from app.models.models import Producer
        from app.services.booking_cancellations import count_open_bookings

        host, ex = _workshop(db, max_participants=5)
        _reg(db, ex, "past@example.com", israel_today() - timedelta(days=7))
        assert _join(client, ex, "a@example.com", D1).status_code == 201
        producer = db.get(Producer, host.producer_id)
        assert count_open_bookings(db, producer) == 1

    def test_an_undated_cancel_offers_no_place_to_a_dated_waitlist(
        self, client, db, mail
    ):
        _host, ex = _workshop(db, max_participants=2)
        old = _reg(db, ex, "old@example.com", None)
        assert _join(client, ex, "a@example.com", D1).status_code == 201
        _reg(db, ex, "w1@example.com", D1, status="waitlisted")
        mail.clear()
        assert (
            client.post(f"/registrations/{old.cancel_token}/cancel").status_code == 200
        )
        assert [to for k, to, _ in mail if k == "offer"] == []

    def test_turning_recurring_off_cancels_the_dates(self, client, db, mail):
        host, ex = _workshop(db, max_participants=5)
        assert _join(client, ex, "a@example.com", D1).status_code == 201
        mail.clear()
        res = client.put(
            f"/experiences/{ex.id}",
            json={"is_recurring": False, "cancels_people": 1},
            headers=auth_header(host),
        )
        assert res.status_code == 200, res.text
        db.expire_all()
        assert db.get(Experience, ex.id).sessions is None
        assert _active(db, "a@example.com") == [(D1, "cancelled")]
        assert [(k, to) for k, to, _ in mail] == [
            ("send_registrant_cancelled", "a@example.com")
        ]

    def test_all_dates_passed_is_one_pool_again(self, client, db, mail):
        past = israel_today() - timedelta(days=3)
        _host, ex = _workshop(db, max_participants=1, sessions=[_s(past)])
        _reg(db, ex, "past@example.com", past)
        assert _join(client, ex, "a@example.com").status_code == 201

    @pytest.mark.usefixtures("mail")
    def test_moving_the_first_date_does_not_mail_dated_sign_ups(
        self, client, db, monkeypatch
    ):
        got = []
        monkeypatch.setattr(
            bc, "send_registrant_moved", lambda to, m, test_cause=False: got.append(to)
        )
        host, ex = _workshop(db, max_participants=5)
        assert _join(client, ex, "a@example.com", D1).status_code == 201
        res = client.put(
            f"/experiences/{ex.id}",
            json={"event_date": (israel_today() + timedelta(days=3)).isoformat()},
            headers=auth_header(host),
        )
        assert res.status_code == 200, res.text
        assert got == []

    def test_a_time_with_seconds_finds_the_stored_date(self, client, db, mail):
        _host, ex = _workshop(db)
        assert _join(client, ex, "a@example.com", D1, at="10:00:00").status_code == 201
