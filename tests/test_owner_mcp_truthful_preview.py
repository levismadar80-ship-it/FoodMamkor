"""
Module:   test_owner_mcp_truthful_preview
Purpose:  What the owner's assistant shows before her yes is what her page will
          hold: a value the save drops or clears is shown that way, and what the
          save refuses is refused at the preview, before any token.
Touches:  the test database; the AI text check is faked.
Related:  backend/app/services/mcp_dry_run.py · mcp_owner_events.py ·
          mcp_owner_workshops.py · mcp_owner_group_buys.py · mcp_owner_rescue.py ·
          tests/test_admin_mcp_truthful_preview.py (the admin's tools).
History:  Refs MEH-4467 (27/12/2026).
"""

# ruff: noqa: F811 — fixtures reused from test_rescue.py are injected by name.

from __future__ import annotations

from datetime import timedelta
from unittest import mock

import pytest

from app.models import Event, Experience
from app.models.models import GroupBuy, RescueOffer
from app.routers import experiences as experience_routes
from app.utils.clock import utc_now
from tests import test_owner_mcp_events as events
from tests import test_owner_mcp_group_buys as group_buys
from tests import test_owner_mcp_rescue as rescue
from tests import test_owner_mcp_workshops as workshops
from tests.test_owner_mcp_oauth import _call
from tests.test_owner_mcp_orders import _error, _ok
from tests.test_rescue import rescue_on, shop  # noqa: F401


def _event(**over):
    return {
        "title": "טעימות גבינות",
        "category": "טעימות",
        "event_date": events._day(12),
        "event_time": "10:00",
        "city": "חדרה",
        **over,
    }


def _workshop(**over):
    return {
        "title": "סדנת גבינות ביתיות",
        "description": "מכינים יחד שלוש גבינות רכות ולוקחים הביתה.",
        "location_type": "public",
        "city": "חדרה",
        "event_date": workshops._day(14),
        "event_time": "18:00",
        "registration_method": "site_form",
        **over,
    }


def test_a_new_event_without_sign_up_shows_no_cap(client, db):
    _, _, token = events._setup(client, db)
    args = _event(max_participants=20, registration_method="none")
    preview = _ok(_call(client, token, "create_event", args))
    assert preview["after"]["max_participants"] is None
    assert "max_participants" in preview["note"]
    assert db.query(Event).count() == 1  # the preview left nothing behind
    out = _ok(events._confirm(client, token, "create_event", args))
    assert out["event"]["max_participants"] is None


def test_control_a_new_event_that_is_kept_as_given_has_no_note(client, db):
    _, _, token = events._setup(client, db)
    args = _event(max_participants=20, registration_method="site_form", price=30)
    preview = _ok(_call(client, token, "create_event", args))
    assert "note" not in preview
    assert (preview["after"]["max_participants"], preview["after"]["price"]) == (20, 30)


def test_no_sign_up_shows_the_stored_cap_and_link_going(client, db):
    _, event, token = events._setup(client, db)
    event.registration_method = "external_url"
    event.registration_url = "https://example.com/signup"
    event.max_participants = 15
    db.commit()
    args = {"event_id": str(event.id), "registration_method": "none"}
    preview = _ok(_call(client, token, "update_event", args))
    assert preview["before"]["max_participants"] == 15
    assert preview["after"] == {
        "registration_method": "none",
        "max_participants": None,
        "registration_url": None,
    }
    row = events._row(db, event.id)
    assert (row.max_participants, row.registration_method) == (15, "external_url")
    _ok(events._confirm(client, token, "update_event", args))
    assert events._row(db, event.id).max_participants is None


def test_a_past_event_is_refused_at_the_preview(client, db):
    _, _, token = events._setup(client, db)
    args = _event(event_date=events._day(-2))
    assert "confirm_token" not in _error(_call(client, token, "create_event", args))


def test_a_workshop_with_price_on_request_shows_no_price(client, db, monkeypatch):
    _, ex, token = workshops._setup(client, db, monkeypatch)
    args = _workshop(price_per_person=120, price_on_request=True)
    preview = _ok(_call(client, token, "create_workshop", args))
    assert preview["after"]["price_per_person"] is None
    assert "price_per_person" in preview["note"]
    change = {"workshop_id": str(ex.id), "price_on_request": True}
    preview = _ok(_call(client, token, "update_workshop", change))
    assert preview["before"]["price_per_person"] == 150.0
    assert preview["after"] == {"price_per_person": None, "price_on_request": True}
    assert workshops._row(db, ex.id).price_per_person == 150


@pytest.mark.parametrize("tool", ["create_workshop", "update_workshop"])
def test_an_inverted_range_is_refused_at_the_preview(client, db, monkeypatch, tool):
    _, ex, token = workshops._setup(client, db, monkeypatch)
    sizes = {"min_participants": 20, "max_participants": 5}
    new = tool == "create_workshop"
    args = _workshop(**sizes) if new else {"workshop_id": str(ex.id), **sizes}
    assert "confirm_token" not in _error(_call(client, token, tool, args))
    assert db.query(Experience).count() == 1


def test_a_preview_asks_no_ai_and_tells_no_one(client, db, monkeypatch):
    _, ex, token = workshops._setup(client, db, monkeypatch)
    ask, tell, cancel = mock.Mock(), mock.Mock(), mock.Mock()
    monkeypatch.setattr(experience_routes, "validate_experience", ask)
    monkeypatch.setattr(experience_routes, "notify_admin_new_submission", tell)
    monkeypatch.setattr(experience_routes, "cancel_session_signups", cancel)
    _ok(_call(client, token, "create_workshop", _workshop()))
    change = {"workshop_id": str(ex.id), "description": "תיאור חדש וארוך של הסדנה"}
    _ok(_call(client, token, "update_workshop", change))
    assert not (ask.called or tell.called or cancel.called)


@pytest.mark.parametrize(
    "wrong",
    [
        {"price_per_unit_group": 60},
        {"deadline": (utc_now() - timedelta(days=1)).isoformat()},
    ],
)
def test_a_group_buy_the_save_refuses_gets_no_preview(client, db, wrong):
    _, _, token = group_buys._setup(client, db)
    args = group_buys._new(**wrong)
    assert "confirm_token" not in _error(_call(client, token, "create_group_buy", args))
    assert db.query(GroupBuy).count() == 1


def test_a_bag_at_a_point_without_an_address_gets_no_preview(
    client, db, shop, rescue_on
):
    token = rescue._token(client, db, shop)
    shop["location"].location_precision = "approximate"
    db.commit()
    assert "כתובת" in _error(
        _call(client, token, "create_rescue_bag", rescue._new(shop))
    )
    assert db.query(RescueOffer).count() == 0
