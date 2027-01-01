"""MEH-4799: people who signed up off the site are counted per date on a
workshop with dates.

Before: the workshop-wide number was saved with a check mark and read by
nothing once the workshop had dates, so the site went on selling places that
were taken. Dates sent without a number (the owner's AI assistant) also reset
the numbers already kept for them.
"""

from datetime import time, timedelta

from app.models.models import Experience, User
from app.utils.clock import israel_today

from conftest import auth_header, make_user
from test_meh3441_session_signups import D1, D2, _join, _put, _s, _workshop
from tests.test_meh3227_delist_cascade import _signup
from test_owner_mcp_workshops import _confirm, _row, _setup
from test_owner_mcp_oauth import _call
from test_owner_mcp_orders import _error, _ok

PAST = israel_today() - timedelta(days=3)


def _edit(client, user, ex, **body):
    return client.put(f"/experiences/{ex.id}", json=body, headers=auth_header(user))


def _counts(db, ex):
    db.expire_all()
    stored = db.get(Experience, ex.id).sessions or []
    return {s["date"]: s["participants_count"] for s in stored}


class TestTheWorkshopWideNumber:
    def test_refused_while_dates_are_open(self, client, db):
        host, ex = _workshop(db, max_participants=5)
        r = _edit(client, host, ex, participants_count=3)
        assert r.status_code == 422, r.text
        assert r.json()["detail"]["code"] == "workshop_count_per_date"
        db.expire_all()
        assert not db.get(Experience, ex.id).participants_count

    def test_refused_when_the_same_edit_adds_the_dates(self, client, db):
        host, ex = _workshop(db, max_participants=5, sessions=None)
        r = _edit(client, host, ex, participants_count=3, sessions=[_s(D1)])
        assert r.status_code == 422, r.text
        assert _counts(db, ex) == {}

    def test_zero_is_allowed(self, client, db):
        host, ex = _workshop(db, max_participants=5, participants_count=3)
        r = _edit(client, host, ex, participants_count=0)
        assert r.status_code == 200, r.text
        assert r.json()["participants_count"] == 0

    def test_allowed_without_dates_and_after_the_last_one(self, client, db):
        for sessions in (None, [_s(PAST)]):
            host, ex = _workshop(db, max_participants=5, sessions=sessions)
            r = _edit(client, host, ex, participants_count=3)
            assert r.status_code == 200, r.text
            assert r.json()["spots_left"] == 2
            db.query(Experience).delete()
            db.query(User).filter(User.id == host.id).delete()
            db.commit()

    def test_allowed_when_the_same_edit_ends_the_dates(self, client, db):
        host, ex = _workshop(db, max_participants=5)
        r = _edit(client, host, ex, participants_count=3, is_recurring=False)
        assert r.status_code == 200, r.text
        assert r.json()["spots_left"] == 2

    def test_refused_from_the_admin_edit_too(self, client, db):
        host, ex = _workshop(db, max_participants=5)
        admin = make_user(db, role="admin", email="admin4799@example.com")
        r = client.put(
            f"/admin/experiences/{ex.id}",
            json={"participants_count": 3, "owner_consent": True},
            headers=auth_header(admin),
        )
        assert r.status_code == 422, r.text
        assert r.json()["detail"]["code"] == "workshop_count_per_date"

    def test_another_edit_goes_through_with_an_old_number_kept(self, client, db):
        """The number she typed before the dates existed is left as it is."""
        host, ex = _workshop(db, max_participants=5, participants_count=3)
        r = _edit(client, host, ex, is_active=False)
        assert r.status_code == 200, r.text
        assert r.json()["participants_count"] == 3


class TestTheNumberPerDate:
    def test_it_takes_places_on_its_date_only(self, client, db):
        host, ex = _workshop(db, max_participants=2)
        r = _put(client, host, ex, [_s(D1, count=2), _s(D2)])
        assert [s["spots_left"] for s in r.json()["sessions"]] == [0, 2]
        assert _join(client, ex, "a@example.com", D1).status_code == 409
        assert _join(client, ex, "a@example.com", D2).status_code == 201

    def test_dates_sent_without_a_number_keep_theirs(self, client, db):
        host, ex = _workshop(
            db, max_participants=5, sessions=[_s(D1, count=3), _s(D2, count=1)]
        )
        bare = [{"date": d.isoformat(), "time": "10:00"} for d in (D1, D2)]
        new = {"date": (D2 + timedelta(days=7)).isoformat(), "time": "10:00"}
        assert _put(client, host, ex, [*bare, new]).status_code == 200
        assert list(_counts(db, ex).values()) == [3, 1, 0]

    def test_an_explicit_zero_sets_zero(self, client, db):
        host, ex = _workshop(db, max_participants=5, sessions=[_s(D1, count=3)])
        assert _put(client, host, ex, [_s(D1, count=0)]).status_code == 200
        assert _counts(db, ex) == {D1.isoformat(): 0}


class TestASmallerCap:
    """MEH-4467: the off-site sign-ups hold places too, so the cap cannot go
    below both together, as on an event (MEH-4800)."""

    def test_one_pool_counts_the_site_and_the_owners_number(self, client, db):
        host, ex = _workshop(
            db, max_participants=8, sessions=None, participants_count=3
        )
        _signup(db, ex, "a@example.com")
        _signup(db, ex, "b@example.com")
        r = _edit(client, host, ex, max_participants=4)
        assert r.status_code == 422, r.text
        assert r.json()["detail"].startswith("כבר נרשמו 5,")
        db.expire_all()
        kept = db.get(Experience, ex.id)
        assert (kept.max_participants, kept.participants_count) == (8, 3)
        assert _edit(client, host, ex, max_participants=5).status_code == 200

    def test_a_first_cap_beside_a_minimum_does_not_trim_her_number(self, client, db):
        """With a minimum and no cap her list shows the number too."""
        host, ex = _workshop(
            db,
            max_participants=None,
            min_participants=4,
            sessions=None,
            participants_count=12,
        )
        r = _edit(client, host, ex, max_participants=8)
        assert r.status_code == 422, r.text
        assert r.json()["detail"].startswith("כבר נרשמו 12,")
        assert _edit(client, host, ex, max_participants=12).status_code == 200

    def test_with_dates_the_fullest_date_decides(self, client, db):
        host, ex = _workshop(
            db, max_participants=8, sessions=[_s(D1, count=3), _s(D2, count=1)]
        )
        assert _join(client, ex, "a@example.com", D1).status_code == 201
        r = _edit(client, host, ex, max_participants=3)
        assert r.status_code == 422, r.text
        assert r.json()["detail"].startswith("כבר נרשמו 4,")
        assert list(_counts(db, ex).values()) == [3, 1]
        assert _edit(client, host, ex, max_participants=4).status_code == 200

    def test_a_lower_number_in_the_same_save_makes_room(self, client, db):
        host, ex = _workshop(db, max_participants=8, sessions=[_s(D1, count=3)])
        r = _edit(client, host, ex, max_participants=2, sessions=[_s(D1, count=2)])
        assert r.status_code == 200, r.text

    def test_a_number_she_cannot_reach_is_trimmed_not_refused(self, client, db):
        host, ex = _workshop(
            db, max_participants=8, sessions=None, participants_count=3
        )
        ex.status = "pending"
        db.commit()
        r = _edit(client, host, ex, max_participants=2)
        assert r.status_code == 200, r.text
        assert r.json()["participants_count"] == 2

    def test_it_is_trimmed_to_the_places_the_site_left(self, client, db):
        host, ex = _workshop(
            db, max_participants=8, sessions=None, participants_count=3
        )
        _signup(db, ex, "a@example.com")
        _signup(db, ex, "b@example.com")
        ex.status = "pending"
        db.commit()
        r = _edit(client, host, ex, max_participants=3)
        assert r.status_code == 200, r.text
        assert r.json()["participants_count"] == 1

    def test_a_date_is_trimmed_the_same_way(self, client, db):
        host, ex = _workshop(
            db, max_participants=8, sessions=[_s(D1, count=3), _s(D2, count=1)]
        )
        for who in ("a@example.com", "b@example.com"):
            assert _join(client, ex, who, D1).status_code == 201
        ex.status = "pending"
        db.commit()
        assert _edit(client, host, ex, max_participants=3).status_code == 200
        assert list(_counts(db, ex).values()) == [1, 1]

    def test_the_save_that_opens_the_dates_counts_who_moves_to_one(self, client, db):
        """adopt_undated puts the sign-ups with no date, and her number, on the
        workshop's own day: a lower cap in that save is checked against them."""
        host, ex = _workshop(
            db,
            max_participants=8,
            sessions=None,
            participants_count=3,
            event_date=D1,
            event_time=time(10, 0),
        )
        _signup(db, ex, "a@example.com")
        _signup(db, ex, "b@example.com")
        dates = {"is_recurring": True, "sessions": [_s(D1), _s(D2)]}
        r = _edit(client, host, ex, max_participants=4, **dates)
        assert r.status_code == 422, r.text
        assert r.json()["detail"].startswith("כבר נרשמו 5,")
        r = _edit(client, host, ex, max_participants=5, **dates)
        assert r.status_code == 200, r.text
        assert list(_counts(db, ex).values()) == [3, 0]


class TestHerAssistant:
    def _dated(self, client, db, monkeypatch):
        _, ex, token = _setup(client, db, monkeypatch)
        ex.is_recurring = True
        ex.max_participants = 5
        ex.sessions = [_s(D1, count=3)]
        db.commit()
        return ex, token

    def test_the_preview_already_refuses_the_wide_number(self, client, db, monkeypatch):
        ex, token = self._dated(client, db, monkeypatch)
        args = {"workshop_id": str(ex.id), "participants_count": 4}
        assert "sessions" in _error(_call(client, token, "update_workshop", args))

    def test_adding_a_date_keeps_the_numbers_of_the_others(
        self, client, db, monkeypatch
    ):
        ex, token = self._dated(client, db, monkeypatch)
        dates = [{"date": d.isoformat(), "time": "10:00"} for d in (D1, D2)]
        args = {"workshop_id": str(ex.id), "sessions": dates}
        _ok(_confirm(client, token, "update_workshop", args))
        kept = [s["participants_count"] for s in _row(db, ex.id).sessions]
        assert kept == [3, 0]

    def test_the_preview_says_how_many_people_the_save_cancels(
        self, client, db, monkeypatch
    ):
        from test_meh3441_session_signups import _reg

        ex, token = self._dated(client, db, monkeypatch)
        _reg(db, ex, "a@example.com", D1)
        dates = [{"date": D2.isoformat(), "time": "10:00"}]
        args = {"workshop_id": str(ex.id), "sessions": dates}
        shown = _ok(_call(client, token, "update_workshop", args))
        assert "told by email: 1)" in shown["action"]

        # One more signs up before her yes: the old preview no longer holds.
        _reg(db, ex, "b@example.com", D1)
        yes = {**args, "confirm": True, "confirm_token": shown["confirm_token"]}
        assert _error(_call(client, token, "update_workshop", yes))
        assert len(_row(db, ex.id).sessions) == 1

        _ok(_confirm(client, token, "update_workshop", args))
        assert _row(db, ex.id).sessions[0]["date"] == D2.isoformat()
