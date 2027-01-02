"""
Module:   test_workshop_edit_review
Purpose:  Which edits send a workshop that is up back to the check. With the AI
          down, adding places or moving the date took the page off the site,
          answered 404 to new sign-ups, and told nobody.
Touches:  Postgres test DB via TestClient; the AI verdict is mocked to the
          fail-open one, nothing is sent.
Does NOT: cover what a real verdict publishes (test_meh4150_auto_publish.py).
Related:  backend/app/services/experience_writes.py _needs_review.
"""

from datetime import timedelta

import pytest

import app.services.experience_writes as writes
from _test_experiences__common import _make_experience, _make_host
from app.services.moderation_common import approved
from app.utils.clock import israel_today
from conftest import auth_header

NEW_TEXT = "תיאור חדש וארוך דיו שמכיל יותר מעשרים תווים."


@pytest.fixture
def told(monkeypatch):
    """The AI is down (fail-open verdict); titles the admin was told about."""
    monkeypatch.setattr(writes, "validate_experience", lambda _: approved())
    titles = []
    monkeypatch.setattr(
        writes,
        "notify_admin_edit_waiting",
        lambda title, **_: titles.append(title),
        raising=False,
    )
    return titles


def _put(client, host, ex, body):
    res = client.put(f"/experiences/{ex.id}", json=body, headers=auth_header(host))
    assert res.status_code == 200, res.text
    return res.json()


@pytest.mark.parametrize(
    "body",
    [
        {"max_participants": 12},
        {"event_date": (israel_today() + timedelta(days=30)).isoformat()},
        {"event_time": "19:30"},
        {"price_per_person": 180},
        {"duration_minutes": 90},
        {"lat": 32.5, "lng": 34.9},
    ],
    ids=lambda b: next(iter(b)),
)
def test_a_number_or_a_date_keeps_the_page_up(client, db, told, body):
    host = _make_host(db)
    ex = _make_experience(db, host, status="approved", max_participants=8)
    assert _put(client, host, ex, body)["status"] == "approved"
    assert client.get(f"/experiences/{ex.id}").status_code == 200
    assert told == []


def test_the_whole_form_with_the_same_text_keeps_the_page_up(client, db, told):
    """The form sends every field on each save."""
    host = _make_host(db)
    ex = _make_experience(db, host, status="approved", max_participants=8)
    body = {
        "title": ex.title,
        "description": ex.description,
        "requirements": ex.requirements or "",
        "address": ex.address,
        "max_participants": 12,
    }
    assert _put(client, host, ex, body)["status"] == "approved"
    assert told == []


@pytest.mark.parametrize(
    "body",
    [
        {"title": "כותרת חדשה לגמרי"},
        {"description": NEW_TEXT},
        {"requirements": "להביא סינר"},
        {"included": "כל חומרי הגלם וקפה"},
        {"registration_url": "https://example.com/new"},
    ],
    ids=lambda b: next(iter(b)),
)
def test_new_text_waits_and_the_admin_hears(client, db, told, body):
    host = _make_host(db)
    ex = _make_experience(db, host, status="approved")
    assert _put(client, host, ex, body)["status"] == "pending"
    db.refresh(ex)
    assert told == [ex.title]


def test_a_page_sent_back_returns_to_the_queue_on_a_price(client, db, told):
    """The price can be the fix the admin asked for. It was not up, so there
    is no «off the site» line."""
    host = _make_host(db)
    ex = _make_experience(db, host, status="changes_requested")
    assert _put(client, host, ex, {"price_per_person": 180})["status"] == "pending"
    assert told == []


def test_the_line_goes_to_the_morning_digest(monkeypatch):
    from app.services import admin_digest
    from app.services.experience_notifications import notify_admin_edit_waiting

    lines = []
    monkeypatch.setattr(admin_digest, "defer", lambda *a: lines.append(a))
    notify_admin_edit_waiting("סדנת\nלחם")
    notify_admin_edit_waiting("בדיקה", test_cause=True)
    [(section, line)] = lines
    assert section == admin_digest.APPROVE
    assert "\n" not in line and "לחם" in line
