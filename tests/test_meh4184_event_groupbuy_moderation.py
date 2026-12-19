"""MEH-4184 — events and group buys of an approved business went live with no
AI check at all. They now get the same text check as products (MEH-3261):

| who / what                          | AI check        | result                      |
|-------------------------------------|-----------------|-----------------------------|
| owner creates an event, APPROVED    | title + text    | saved, no admin line        |
| owner creates an event, FLAGGED     | yes             | saved, one admin line       |
| owner creates an event, REJECTED    | yes             | 422, no row                 |
| owner edits an event, same text     | no              | saved                       |
| owner edits an event, REJECTED      | yes             | 422, row unchanged          |
| AI fail-open (None)                 | yes             | saved, no admin line        |
| pending business                    | no              | (admin reads it at approval)|
| admin creates an event for a business | no            | she wrote it herself        |
| owner opens a group buy, FLAGGED    | every text field| saved, one admin line       |
| owner opens a group buy, REJECTED   | yes             | 422, no row                 |
"""

from __future__ import annotations

from datetime import date, timedelta
from unittest.mock import patch
from uuid import uuid4

import pytest

from app.config import settings
from app.models.email_outbox import EmailOutbox
from app.models.models import Event, GroupBuy
from app.services import admin_digest
from app.utils.clock import utc_now
from conftest import auth_header, make_producer, make_user
from app.api_errors import detail_text

MODERATE = "app.services.approved_edit_moderation.moderate"
NOTIFY = "app.services.approved_edit_moderation.notify_admin_content_edit"


@pytest.fixture(autouse=True)
def _admin(monkeypatch):
    # The digest is written only when there is an admin to send it to.
    monkeypatch.setattr(settings, "admin_email", "admin@example.com")


def _owner(db, status="approved"):
    producer = make_producer(db, name="משק האירועים", status=status)
    user = make_user(db, role="producer", email=f"o4184-{uuid4().hex[:6]}@example.com")
    user.producer_id = producer.id
    db.commit()
    db.refresh(user)
    return producer, user


def _event(**overrides):
    payload = {
        "title": "יום פתוח במאפייה",
        "description": "בואו לראות איך אופים לחם שאור",
        "event_date": date(2099, 1, 1).isoformat(),
        "category": "שוק",
        "city": "תל אביב",
    }
    payload.update(overrides)
    return payload


def _group_buy(**overrides):
    payload = {
        "title": "רכש שמן זית",
        "product_name": "שמן זית",
        "unit": "ליטר",
        "price_per_unit_regular": 80,
        "price_per_unit_group": 60,
        "min_participants": 3,
        "deadline": (utc_now() + timedelta(days=10)).isoformat(),
        "city": "חיפה",
        "fulfillment_note": "איסוף מהמשק ביום שישי",
    }
    payload.update(overrides)
    return payload


def _digest_lines(db) -> list[str]:
    db.expire_all()
    return [
        str(r.body)
        for r in db.query(EmailOutbox).filter(
            EmailOutbox.kind == admin_digest.DIGEST_KIND
        )
    ]


def _post_event(client, user, **overrides):
    return client.post("/events", json=_event(**overrides), headers=auth_header(user))


class TestEventCreate:
    def test_approved_text_is_checked_saved_and_not_pinged(self, client, db):
        _, user = _owner(db)
        with patch(MODERATE, return_value="APPROVED") as ai, patch(NOTIFY) as ping:
            resp = _post_event(client, user)
        assert resp.status_code == 201, resp.text
        ai.assert_called_once_with(
            {
                "title": "יום פתוח במאפייה",
                "description": "בואו לראות איך אופים לחם שאור",
                "city": "תל אביב",
            },
            "event_content",
        )
        ping.assert_not_called()

    def test_flagged_text_is_saved_with_one_admin_line(self, client, db):
        _, user = _owner(db)
        with patch(MODERATE, return_value="FLAGGED"), patch(NOTIFY) as ping:
            resp = _post_event(client, user)
        assert resp.status_code == 201, resp.text
        ping.assert_called_once()
        assert ping.call_args.args[1] == ["events"]
        assert db.query(Event).count() == 1

    def test_rejected_text_is_422_and_no_event_is_saved(self, client, db):
        _, user = _owner(db)
        with patch(MODERATE, return_value="REJECTED"), patch(NOTIFY) as ping:
            resp = _post_event(client, user)
        assert resp.status_code == 422, resp.text
        assert "הנחיות הקהילה" in detail_text(resp.json()["detail"])
        assert db.query(Event).count() == 0
        ping.assert_not_called()

    def test_location_is_checked_too(self, client, db):
        _, user = _owner(db)
        with patch(MODERATE, return_value="APPROVED") as ai, patch(NOTIFY):
            resp = _post_event(client, user, location="חצר המאפייה")
        assert resp.status_code == 201, resp.text
        assert ai.call_args.args[0]["location"] == "חצר המאפייה"

    def test_fail_open_saves_without_a_line(self, client, db):
        _, user = _owner(db)
        with patch(MODERATE, return_value=None), patch(NOTIFY) as ping:
            resp = _post_event(client, user)
        assert resp.status_code == 201, resp.text
        ping.assert_not_called()

    def test_pending_business_is_not_checked(self, client, db):
        _, user = _owner(db, status="pending")
        with patch(MODERATE, return_value="REJECTED") as ai, patch(NOTIFY):
            resp = _post_event(client, user)
        ai.assert_not_called()
        assert resp.status_code == 201, resp.text

    def test_admin_creating_for_a_business_is_not_checked(self, client, db):
        producer, _ = _owner(db)
        admin = make_user(db, role="admin", email="a4184@example.com")
        with patch(MODERATE, return_value="REJECTED") as ai, patch(NOTIFY):
            resp = client.post(
                f"/admin/producers/{producer.id}/events",
                json=_event(owner_consent=True),
                headers=auth_header(admin),
            )
        assert resp.status_code == 201, resp.text
        ai.assert_not_called()

    def test_a_rejected_weekly_repeat_saves_no_event(self, client, db):
        _, user = _owner(db)
        with patch(MODERATE, return_value="REJECTED"), patch(NOTIFY):
            resp = _post_event(
                client, user, repeat_weekly_until=date(2099, 1, 29).isoformat()
            )
        assert resp.status_code == 422, resp.text
        assert db.query(Event).count() == 0

    def test_a_test_business_adds_no_digest_line(self, client, db):
        producer, user = _owner(db)
        producer.is_test = True
        db.commit()
        with patch(MODERATE, return_value="FLAGGED"):
            resp = _post_event(client, user)
        assert resp.status_code == 201, resp.text
        assert _digest_lines(db) == []

    def test_a_test_owner_adds_no_digest_line(self, client, db):
        _, user = _owner(db)
        user.is_test = True
        db.commit()
        with patch(MODERATE, return_value="FLAGGED"):
            resp = _post_event(client, user)
        assert resp.status_code == 201, resp.text
        assert _digest_lines(db) == []

    def test_a_real_business_flagged_adds_a_digest_line(self, client, db):
        # Control for the two tests above: the same save on a real business
        # does write the line, so their empty result is the test flag's doing.
        _, user = _owner(db)
        with patch(MODERATE, return_value="FLAGGED"):
            resp = _post_event(client, user)
        assert resp.status_code == 201, resp.text
        assert _digest_lines(db) == ["משק האירועים עדכן תוכן (סומן ע״י AI)"]


class TestEventUpdate:
    def _created(self, client, db):
        _, user = _owner(db)
        with patch(MODERATE, return_value="APPROVED"), patch(NOTIFY):
            resp = _post_event(client, user)
        assert resp.status_code == 201, resp.text
        return user, resp.json()["id"]

    def _put(self, client, user, event_id, body):
        return client.put(f"/events/{event_id}", json=body, headers=auth_header(user))

    def test_same_title_resent_makes_no_ai_call(self, client, db):
        user, event_id = self._created(client, db)
        with patch(MODERATE, return_value="REJECTED") as ai, patch(NOTIFY):
            resp = self._put(client, user, event_id, {"title": "יום פתוח במאפייה"})
        assert resp.status_code == 200, resp.text
        ai.assert_not_called()

    def test_changed_description_is_checked(self, client, db):
        user, event_id = self._created(client, db)
        with patch(MODERATE, return_value="APPROVED") as ai, patch(NOTIFY):
            resp = self._put(client, user, event_id, {"description": "תיאור חדש"})
        assert resp.status_code == 200, resp.text
        ai.assert_called_once_with({"description": "תיאור חדש"}, "event_content")

    def test_rejected_edit_is_422_and_the_event_is_unchanged(self, client, db):
        user, event_id = self._created(client, db)
        with patch(MODERATE, return_value="REJECTED"), patch(NOTIFY):
            resp = self._put(client, user, event_id, {"title": "כותרת פוגענית"})
        assert resp.status_code == 422, resp.text
        db.expire_all()
        assert db.query(Event).one().title == "יום פתוח במאפייה"

    def test_flagged_edit_adds_one_line(self, client, db):
        user, event_id = self._created(client, db)
        with patch(MODERATE, return_value="FLAGGED"), patch(NOTIFY) as ping:
            resp = self._put(client, user, event_id, {"title": "כותרת אחרת"})
        assert resp.status_code == 200, resp.text
        ping.assert_called_once()


class TestGroupBuyCreate:
    def _post(self, client, user, **overrides):
        return client.post(
            "/group-buys", json=_group_buy(**overrides), headers=auth_header(user)
        )

    def test_every_public_text_field_is_checked(self, client, db):
        _, user = _owner(db)
        with patch(MODERATE, return_value="APPROVED") as ai, patch(NOTIFY) as ping:
            resp = self._post(
                client,
                user,
                description="שמן כתית מעולה",
                pickup_note="ליד השער",
                delivery_note="משלוח עד הבית",
            )
        assert resp.status_code == 201, resp.text
        ai.assert_called_once_with(
            {
                "title": "רכש שמן זית",
                "description": "שמן כתית מעולה",
                "product_name": "שמן זית",
                "unit": "ליטר",
                "city": "חיפה",
                "fulfillment_note": "איסוף מהמשק ביום שישי",
                "pickup_note": "ליד השער",
                "delivery_note": "משלוח עד הבית",
            },
            "group_buy_content",
        )
        ping.assert_not_called()

    def test_flagged_is_saved_with_one_admin_line(self, client, db):
        _, user = _owner(db)
        with patch(MODERATE, return_value="FLAGGED"), patch(NOTIFY) as ping:
            resp = self._post(client, user)
        assert resp.status_code == 201, resp.text
        ping.assert_called_once()
        assert ping.call_args.args[1] == ["group_buys"]

    def test_rejected_is_422_and_no_group_buy_is_saved(self, client, db):
        _, user = _owner(db)
        with patch(MODERATE, return_value="REJECTED"), patch(NOTIFY) as ping:
            resp = self._post(client, user)
        assert resp.status_code == 422, resp.text
        assert db.query(GroupBuy).count() == 0
        ping.assert_not_called()

    def test_a_test_business_adds_no_digest_line(self, client, db):
        producer, user = _owner(db)
        producer.is_test = True
        db.commit()
        with patch(MODERATE, return_value="FLAGGED"):
            resp = self._post(client, user)
        assert resp.status_code == 201, resp.text
        assert _digest_lines(db) == []

    def test_a_real_business_flagged_adds_a_digest_line(self, client, db):
        _, user = _owner(db)
        with patch(MODERATE, return_value="FLAGGED"):
            resp = self._post(client, user)
        assert resp.status_code == 201, resp.text
        assert _digest_lines(db) == ["משק האירועים עדכן תוכן (סומן ע״י AI)"]
