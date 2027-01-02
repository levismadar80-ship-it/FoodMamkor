"""
Module:   test_meh3224_past_date
Purpose:  MEH-3224 (D6) — an event or experience cannot be created with, or
          moved to, a date before today (Israel). Today is allowed, and an
          edit that leaves a past event's stored date alone still saves.
Touches:  Postgres test DB via TestClient; experience moderation mocked.
Related:  backend/app/services/date_rules.py · routers/events.py ·
          routers/experiences.py
History:  MEH-3224 (creation)
"""

from datetime import time, timedelta

import pytest

from app.models.models import Event
from app.services.date_rules import PAST_DATE_DETAIL, PAST_TIME_DETAIL
from app.utils.clock import israel_today
from conftest import auth_header
from test_events import _approved_producer_user, _payload as _event_payload
from test_experiences import _make_experience, _make_host, _payload as _ex_payload
from app.api_errors import detail_text


pytestmark = pytest.mark.usefixtures("noon_in_israel")


def _yesterday() -> str:
    return (israel_today() - timedelta(days=1)).isoformat()


@pytest.fixture(autouse=True)
def _quiet_side_effects(monkeypatch):
    import app.services.experience_writes as ex_router
    import app.services.experience_moderation as ex_mod

    verdict = {"status": "APPROVED", "reason": None, "suggestion": None}
    monkeypatch.setattr(ex_mod, "validate_experience", lambda _: verdict)
    monkeypatch.setattr(ex_router, "validate_experience", lambda _: verdict)
    monkeypatch.setattr("app.services.alert_sends.fire_alerts", lambda *a, **k: None)


class TestAnHourThatPassedToday:
    """MEH-4467: today was allowed whatever the hour, so an event could be
    published after its own start and announced to every follower."""

    def _event(self, client, user, **over):
        return client.post(
            "/events", json=_event_payload(**over), headers=auth_header(user)
        )

    def test_events(self, client, db):
        user = _approved_producer_user(db, "hour1@example.com")
        today = israel_today().isoformat()
        resp = self._event(client, user, event_date=today, event_time="00:00")
        assert resp.status_code == 422
        assert detail_text(resp.json()["detail"]) == PAST_TIME_DETAIL
        assert db.query(Event).count() == 0

        ahead = (israel_today() + timedelta(days=2)).isoformat()
        event_id = self._event(
            client, user, event_date=ahead, event_time="00:00"
        ).json()["id"]
        resp = client.put(
            f"/events/{event_id}", json={"event_date": today}, headers=auth_header(user)
        )
        assert resp.status_code == 422
        assert detail_text(resp.json()["detail"]) == PAST_TIME_DETAIL

    def test_an_event_that_started_can_still_be_corrected(self, client, db):
        user = _approved_producer_user(db, "hour2@example.com")
        ahead = (israel_today() + timedelta(days=2)).isoformat()
        event_id = self._event(client, user, event_date=ahead).json()["id"]
        event = db.query(Event).filter(Event.id == event_id).one()
        event.event_date, event.event_time = israel_today(), time(0, 0)
        event.end_time = None
        db.commit()
        resp = client.put(
            f"/events/{event_id}",
            json={"title": "יום קטיף פתוח", "event_time": "00:01"},
            headers=auth_header(user),
        )
        assert resp.status_code == 200, resp.text

    def test_experiences(self, client, db):
        host = _make_host(db, role="producer", email="hour3@example.com")
        today = israel_today().isoformat()
        body = _ex_payload(event_date=today, event_time="00:00")
        resp = client.post("/experiences", json=body, headers=auth_header(host))
        assert resp.status_code == 422
        assert detail_text(resp.json()["detail"]) == PAST_TIME_DETAIL
        # A weekly workshop that already met today goes on next week.
        body = {**body, "is_recurring": True, "recurring_schedule": "כל שבוע"}
        resp = client.post("/experiences", json=body, headers=auth_header(host))
        assert resp.status_code == 201, resp.text

    def test_an_hour_sent_with_an_offset_is_the_same_hour(self, client, db):
        # "00:00+02:00" reached the comparison as an aware time and was a 500.
        host = _make_host(db, role="producer", email="hour4@example.com")
        body = {**_ex_payload(), "event_date": israel_today().isoformat()}
        body["event_time"] = "00:00+02:00"
        resp = client.post("/experiences", json=body, headers=auth_header(host))
        assert resp.status_code == 422, resp.text
        assert detail_text(resp.json()["detail"]) == PAST_TIME_DETAIL

        ex = _make_experience(db, host)
        resp = client.put(
            f"/experiences/{ex.id}",
            json={
                "event_date": israel_today().isoformat(),
                "event_time": "00:00+02:00",
            },
            headers=auth_header(host),
        )
        assert resp.status_code == 422, resp.text


class TestEvents:
    def test_create_yesterday_is_refused(self, client, db):
        user = _approved_producer_user(db, "past1@example.com")
        resp = client.post(
            "/events",
            json=_event_payload(event_date=_yesterday()),
            headers=auth_header(user),
        )
        assert resp.status_code == 422
        assert detail_text(resp.json()["detail"]) == PAST_DATE_DETAIL
        assert db.query(Event).count() == 0

    def test_create_today_is_allowed(self, client, db):
        user = _approved_producer_user(db, "past2@example.com")
        resp = client.post(
            "/events",
            json=_event_payload(event_date=israel_today().isoformat()),
            headers=auth_header(user),
        )
        assert resp.status_code == 201

    def test_moving_an_event_into_the_past_is_refused(self, client, db):
        user = _approved_producer_user(db, "past3@example.com")
        created = client.post(
            "/events", json=_event_payload(), headers=auth_header(user)
        ).json()
        resp = client.put(
            f"/events/{created['id']}",
            json={"event_date": _yesterday()},
            headers=auth_header(user),
        )
        assert resp.status_code == 422
        assert detail_text(resp.json()["detail"]) == PAST_DATE_DETAIL

    def test_editing_a_past_event_without_moving_it_still_saves(self, client, db):
        user = _approved_producer_user(db, "past4@example.com")
        past = israel_today() - timedelta(days=3)
        event = Event(
            producer_id=user.producer_id,
            title="שוק ישן",
            event_date=past,
            category="שוק",
            city="תל אביב",
        )
        db.add(event)
        db.commit()
        resp = client.put(
            f"/events/{event.id}",
            # the dashboard form re-sends the stored date with every save
            json={"title": "שוק ישן — תיקון", "event_date": past.isoformat()},
            headers=auth_header(user),
        )
        assert resp.status_code == 200


class TestExperiences:
    def test_create_yesterday_is_refused(self, client, db):
        host = _make_host(db, role="producer", email="h1@example.com")
        resp = client.post(
            "/experiences",
            json=_ex_payload(event_date=_yesterday()),
            headers=auth_header(host),
        )
        assert resp.status_code == 422
        assert detail_text(resp.json()["detail"]) == PAST_DATE_DETAIL

    def test_create_today_is_allowed(self, client, db):
        host = _make_host(db, role="producer", email="h2@example.com")
        resp = client.post(
            "/experiences",
            json=_ex_payload(event_date=israel_today().isoformat(), event_time="23:59"),
            headers=auth_header(host),
        )
        assert resp.status_code == 201

    def test_moving_into_the_past_is_refused(self, client, db):
        host = _make_host(db, role="producer", email="h3@example.com")
        ex = _make_experience(db, host)
        resp = client.put(
            f"/experiences/{ex.id}",
            json={"event_date": _yesterday()},
            headers=auth_header(host),
        )
        assert resp.status_code == 422
        assert detail_text(resp.json()["detail"]) == PAST_DATE_DETAIL

    def test_a_past_experience_keeps_saving_when_its_date_is_untouched(
        self, client, db
    ):
        host = _make_host(db, role="producer", email="h4@example.com")
        past = israel_today() - timedelta(days=3)
        ex = _make_experience(db, host, event_date=past)
        resp = client.put(
            f"/experiences/{ex.id}",
            json={"is_active": False, "event_date": past.isoformat()},
            headers=auth_header(host),
        )
        assert resp.status_code == 200
