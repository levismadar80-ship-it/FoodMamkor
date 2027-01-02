"""MEH-4019 (parent MEH-4018): a workshop «בתיאום מראש» — no fixed date.

The owner saves it with no date; «אני רוצה להשתתף» stores an 'interested'
row that holds no place; the first date the owner opens emails each of them
once; the «הסרה» link removes one; an interest is kept 180 days.
"""

import secrets
from datetime import time, timedelta

import pytest

from app.models.email_outbox import EmailOutbox
from app.models.models import Experience, Registration
from app.services import billing_ledger
from app.services.experience_interest import INTEREST_MAX, notify_date_opened
from app.services.retention_purge import _purge_registrations
from app.utils.clock import israel_today

from tests.conftest import auth_header, israel_days_ago, make_user
from test_meh2763_registrations import _experience, _owner, _signup

D1 = israel_today() + timedelta(days=7)
D2 = israel_today() + timedelta(days=14)


def _s(day, at="10:00"):
    return {"date": day.isoformat(), "time": at, "participants_count": 0}


def _workshop(db, **kw):
    host = _owner(db, email="host@example.com")
    ex = _experience(
        db,
        host,
        by_arrangement=True,
        is_recurring=True,
        event_date=israel_today(),
        **kw,
    )
    return host, ex


def _join(client, ex, email, **body):
    return client.post(
        f"/experiences/{ex.id}/registrations", json={**_signup(email=email), **body}
    )


def _put(client, host, ex, **body):
    return client.put(f"/experiences/{ex.id}", json=body, headers=auth_header(host))


def _mails(db, kind):
    return [
        (m.to_email, m.subject)
        for m in db.query(EmailOutbox).filter_by(kind=kind).order_by(EmailOutbox.id)
    ]


def _interest_row(db, ex, email, **kw):
    reg = Registration(
        experience_id=ex.id,
        name="דנה כהן",
        phone="0527654321",
        email=email,
        cancel_token=secrets.token_urlsafe(32),
        status="interested",
        **kw,
    )
    db.add(reg)
    db.commit()
    return reg


@pytest.fixture(autouse=True)
def _no_ai(monkeypatch):
    import app.services.experience_writes as exr

    monkeypatch.setattr(
        exr, "validate_experience", lambda payload: {"status": "APPROVED"}
    )


# ---------- the owner saves it ----------


class TestOwnerSaves:
    def _create(self, client, host, **kw):
        body = {
            "title": "סדנת לחם במשק",
            "description": "סדנה מעשית ללישה ואפייה של לחם מחמצת בתנור עצים",
            "location_type": "public",
            "city": "חדרה",
            **kw,
        }
        return client.post("/experiences", json=body, headers=auth_header(host))

    def test_no_date_is_needed_and_the_api_sets_the_rest(self, client, db):
        host = _owner(db, email="host@example.com")
        res = self._create(
            client,
            host,
            by_arrangement=True,
            event_date=(israel_today() + timedelta(days=40)).isoformat(),
            sessions=[_s(D1)],
            recurring_schedule="שישי בבוקר",
        )
        assert res.status_code == 201, res.text
        out = res.json()
        assert out["by_arrangement"] is True
        ex = db.get(Experience, out["id"])
        assert ex.event_date == israel_today()  # placeholder, not the sent date
        assert ex.is_recurring is True
        assert ex.sessions is None
        assert ex.recurring_schedule == "שישי בבוקר"

    def test_a_dated_workshop_still_needs_its_date(self, client, db):
        host = _owner(db, email="host@example.com")
        res = self._create(client, host)
        assert res.status_code == 422
        assert [e["type"] for e in res.json()["detail"]] == ["missing"]

    def test_switching_on_is_not_a_content_edit(self, client, db):
        host = _owner(db, email="host@example.com")
        ex = _experience(db, host, is_recurring=True)
        res = _put(
            client,
            host,
            ex,
            by_arrangement=True,
            event_date=(israel_today() + timedelta(days=30)).isoformat(),
        )
        assert res.status_code == 200, res.text
        db.expire_all()
        got = db.get(Experience, ex.id)
        assert got.by_arrangement is True
        assert got.status == "approved"  # no re-moderation
        assert got.event_date == israel_today() + timedelta(days=7)  # date ignored

    def test_a_one_off_switched_on_is_not_sent_to_moderation(self, client, db):
        # Review finding 3: the keys «בתיאום מראש» sets by itself
        # (is_recurring) are scheduling, not content.
        host = _owner(db, email="host@example.com")
        ex = _experience(db, host)  # one-off, approved
        assert _put(client, host, ex, by_arrangement=True).status_code == 200
        db.expire_all()
        got = db.get(Experience, ex.id)
        assert (got.by_arrangement, got.is_recurring) == (True, True)
        assert got.status == "approved"

    def test_switching_off_needs_a_real_date(self, client, db):
        # Review finding 5: else the placeholder would show as the date.
        host, ex = _workshop(db)
        res = _put(client, host, ex, by_arrangement=False)
        assert res.status_code == 422
        assert "בחרו תאריך עתידי." in res.text
        res = _put(client, host, ex, by_arrangement=False, sessions=[_s(D1)])
        assert res.status_code == 200, res.text
        db.expire_all()
        assert db.get(Experience, ex.id).by_arrangement is False

    def test_by_arrangement_cannot_be_made_one_off(self, client, db):
        host, ex = _workshop(db)
        assert _put(client, host, ex, is_recurring=False).status_code == 200
        db.expire_all()
        assert db.get(Experience, ex.id).is_recurring is True

    def test_the_feed_lists_it_after_the_dated_ones(self, client, db):
        host, ex = _workshop(db, title="סדנה בתיאום מראש")
        dated = _experience(db, host, event_date=israel_today() + timedelta(days=60))
        ids = [x["id"] for x in client.get("/experiences").json()]
        assert ids == [str(dated.id), str(ex.id)]


# ---------- «אני רוצה להשתתף» ----------


class TestInterest:
    def test_it_is_stored_as_interested_and_holds_no_place(self, client, db):
        _host, ex = _workshop(db, max_participants=1)
        calls = []
        orig = billing_ledger.record_experience_registration
        billing_ledger.record_experience_registration = lambda *a, **k: calls.append(a)
        try:
            for email in ("a@example.com", "b@example.com"):
                res = _join(client, ex, email, party_size=3)
                assert res.status_code == 201, res.text
                assert res.json() == {"status": "interested"}
        finally:
            billing_ledger.record_experience_registration = orig
        rows = db.query(Registration).filter_by(experience_id=ex.id).all()
        assert sorted((r.email, r.status, r.party_size) for r in rows) == [
            ("a@example.com", "interested", 3),
            ("b@example.com", "interested", 3),
        ]
        db.expire_all()
        assert db.get(Experience, ex.id).participants_count == 0
        assert calls == []  # never a billing_ledger row
        page = client.get(f"/experiences/{ex.id}").json()
        assert page["registered_count"] == 0
        assert page["spots_left"] == 1

    def test_the_owner_is_mailed_once_per_new_interest(self, client, db):
        _host, ex = _workshop(db)
        assert _join(client, ex, "a@example.com").status_code == 201
        assert _join(client, ex, "a@example.com").json() == {"status": "interested"}
        assert _mails(db, "owner_new_interest") == [
            ("host@example.com", f"מתעניין חדש ב{ex.title}")
        ]
        assert db.query(Registration).filter_by(experience_id=ex.id).count() == 1
        assert _mails(db, "visitor_confirmation") == []

    def test_fifty_is_the_ceiling(self, client, db):
        _host, ex = _workshop(db)
        for i in range(INTEREST_MAX - 1):
            _interest_row(db, ex, f"v{i}@example.com")
        assert _join(client, ex, "last@example.com").status_code == 201
        res = _join(client, ex, "over@example.com")
        assert res.status_code == 409
        assert res.json()["detail"]["code"] == "interest_full"
        assert "אין יותר מקומות" in res.text
        n = db.query(Registration).filter_by(experience_id=ex.id).count()
        assert n == INTEREST_MAX

    def test_mailed_rows_do_not_hold_the_ceiling(self, client, db):
        # Review finding 4: once a list was mailed, new visitors still fit.
        _host, ex = _workshop(db)
        for i in range(INTEREST_MAX):
            _interest_row(
                db, ex, f"v{i}@example.com", interest_notified_at=ex.created_at
            )
        res = _join(client, ex, "v0@example.com")
        assert res.json() == {"status": "interested"}
        waiting = (
            db.query(Registration)
            .filter_by(experience_id=ex.id, interest_notified_at=None)
            .all()
        )
        assert [r.email for r in waiting] == ["v0@example.com"]

    def test_with_a_date_open_it_is_a_plain_sign_up(self, client, db):
        _host, ex = _workshop(db, sessions=[_s(D1)])
        body = {"session_date": D1.isoformat(), "session_time": "10:00"}
        res = _join(client, ex, "a@example.com", **body)
        assert res.json() == {"status": "registered"}

    def test_a_dated_workshop_takes_no_interest(self, client, db):
        host = _owner(db, email="host@example.com")
        ex = _experience(db, host)
        assert _join(client, ex, "a@example.com").json() == {"status": "registered"}

    def test_the_owner_alone_sees_how_many_wait(self, client, db):
        # MEH-4821: «מחכים למועד (N)» on her manage page.
        host, ex = _workshop(db)
        empty = client.get("/experiences/mine", headers=auth_header(host)).json()[0]
        assert (empty["waiting_count"], empty["signup_rows"]) == (0, 0)
        _interest_row(db, ex, "a@example.com")
        _interest_row(db, ex, "b@example.com", interest_notified_at=ex.created_at)
        mine = client.get("/experiences/mine", headers=auth_header(host)).json()[0]
        assert mine["registered_count"] == 0
        # b was already mailed a date, so only a still waits; both rows open.
        assert (mine["waiting_count"], mine["signup_rows"]) == (1, 2)
        page = client.get(f"/experiences/{ex.id}").json()
        assert "waiting_count" not in page and "signup_rows" not in page


# ---------- the owner opens a date ----------


class TestDateOpened:
    def test_every_interested_visitor_is_mailed_once(self, client, db):
        host, ex = _workshop(db)
        for email in ("a@example.com", "b@example.com"):
            assert _join(client, ex, email).status_code == 201
        assert _put(client, host, ex, sessions=[_s(D1)]).status_code == 200
        got = _mails(db, "interest_date_opened")
        assert sorted(got) == [
            ("a@example.com", f"נפתח מועד ל\"{ex.title}\""),
            ("b@example.com", f"נפתח מועד ל\"{ex.title}\""),
        ]
        body = db.query(EmailOutbox).filter_by(kind="interest_date_opened").first()
        assert D1.strftime("%d.%m.%Y") in body.body
        assert "/registration/" in body.body  # the «הסרה» link
        assert "להרשמה" in body.html

        # a second date mails nobody again
        assert _put(client, host, ex, sessions=[_s(D1), _s(D2)]).status_code == 200
        assert len(_mails(db, "interest_date_opened")) == 2

    def test_one_date_of_its_own_opens_a_date_too(self, client, db):
        """MEH-4467 (7): only a workshop that listed dates mailed them."""
        host, ex = _workshop(db, max_participants=5)
        assert _join(client, ex, "a@example.com").status_code == 201
        res = _put(
            client,
            host,
            ex,
            by_arrangement=False,
            is_recurring=False,
            event_date=D1.isoformat(),
            event_time="10:00",
        )
        assert res.status_code == 200, res.text
        got = _mails(db, "interest_date_opened")
        assert got == [("a@example.com", f"נפתח מועד ל\"{ex.title}\"")]
        body = db.query(EmailOutbox).filter_by(kind="interest_date_opened").one()
        assert D1.strftime("%d.%m.%Y") in body.body

    def test_removed_and_added_again_mails_nobody_twice(self, client, db):
        host, ex = _workshop(db)
        assert _join(client, ex, "a@example.com").status_code == 201
        assert _put(client, host, ex, sessions=[_s(D1)]).status_code == 200
        assert _put(client, host, ex, sessions=[]).status_code == 200
        assert _put(client, host, ex, sessions=[_s(D1)]).status_code == 200
        assert len(_mails(db, "interest_date_opened")) == 1

    def test_switched_to_one_date_mails_the_interested(self, client, db):
        # MEH-4467: a single date is a date too, once, and not a past one.
        host, ex = _workshop(db)
        assert _join(client, ex, "a@example.com").status_code == 201
        res = _put(
            client,
            host,
            ex,
            by_arrangement=False,
            is_recurring=False,
            event_date=D1.isoformat(),
            event_time="10:00",
        )
        assert res.status_code == 200, res.text
        assert len(_mails(db, "interest_date_opened")) == 1
        body = db.query(EmailOutbox).filter_by(kind="interest_date_opened").one()
        assert D1.strftime("%d.%m.%Y") in body.body
        assert _put(client, host, ex, min_participants=4).status_code == 200
        assert len(_mails(db, "interest_date_opened")) == 1

    def test_one_date_already_past_mails_nobody(self, client, db):
        host, ex = _workshop(db)
        assert _join(client, ex, "a@example.com").status_code == 201
        ex.by_arrangement, ex.is_recurring = False, False
        ex.event_date = israel_today() - timedelta(days=1)
        db.flush()
        assert notify_date_opened(db, ex) == 0
        ex.event_date, ex.event_time = israel_today(), time(0, 0)  # began at midnight
        db.flush()
        assert notify_date_opened(db, ex) == 0

    def test_an_edit_without_a_new_date_mails_nobody(self, client, db):
        host, ex = _workshop(db)
        assert _join(client, ex, "a@example.com").status_code == 201
        assert _put(client, host, ex, min_participants=4).status_code == 200
        assert _mails(db, "interest_date_opened") == []

    def test_a_cancelled_workshop_mails_nobody_until_it_is_back(self, client, db):
        # Review finding 2: the moment is not lost — reactivating sends it.
        host, ex = _workshop(db)
        assert _join(client, ex, "a@example.com").status_code == 201
        res = _put(client, host, ex, is_active=False, sessions=[_s(D1)])
        assert res.status_code == 200
        assert _mails(db, "interest_date_opened") == []
        assert _put(client, host, ex, is_active=True).status_code == 200
        assert len(_mails(db, "interest_date_opened")) == 1

    def test_a_page_back_in_moderation_mails_nobody_until_approved(
        self, client, db, monkeypatch
    ):
        # Review finding 1: no «להרשמה» link to a page that is down.
        host, ex = _workshop(db)
        # MEH-4150: a real APPROVED re-publishes at once; FLAGGED keeps the
        # page in moderation, which is the case this test is about.
        import app.services.experience_writes as exr

        monkeypatch.setattr(
            exr, "validate_experience", lambda payload: {"status": "FLAGGED"}
        )
        assert _join(client, ex, "a@example.com").status_code == 201
        res = _put(client, host, ex, title="סדנת לחם חדשה", sessions=[_s(D1)])
        assert res.status_code == 200
        db.expire_all()
        assert db.get(Experience, ex.id).status == "pending"
        assert _mails(db, "interest_date_opened") == []
        admin = make_user(db, role="admin", email="admin@example.com")
        res = client.post(
            f"/admin/experiences/{ex.id}/approve", headers=auth_header(admin)
        )
        assert res.status_code == 200, res.text
        assert len(_mails(db, "interest_date_opened")) == 1


# ---------- «הסרה» and retention ----------


class TestRemoveAndRetention:
    def test_the_remove_link_takes_her_off_the_list(self, client, db):
        host, ex = _workshop(db)
        assert _join(client, ex, "a@example.com").status_code == 201
        reg = db.query(Registration).filter_by(email="a@example.com").one()
        res = client.post(f"/registrations/{reg.cancel_token}/cancel")
        assert res.status_code == 200
        assert res.json()["status"] == "cancelled"
        assert _put(client, host, ex, sessions=[_s(D1)]).status_code == 200
        assert _mails(db, "interest_date_opened") == []

    def test_kept_180_days_not_30(self, db):
        host, ex = _workshop(db)
        kept = _interest_row(db, ex, "kept@example.com")
        kept.created_at = israel_days_ago(100).replace(tzinfo=None)
        old = _interest_row(db, ex, "old@example.com")
        old.created_at = israel_days_ago(181).replace(tzinfo=None)
        db.commit()
        _purge_registrations(db, israel_today())
        left = [r.email for r in db.query(Registration).filter_by(experience_id=ex.id)]
        assert left == ["kept@example.com"]
