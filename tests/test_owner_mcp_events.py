"""Owner MCP: list, add, change and cancel the business's events, preview then
confirm, through the dashboard's own event paths (refs MEH-2109; Sapir
13/12/2026 «שבית העסק יוכל לעשות הכל דרך הmcp»)."""

import uuid
from datetime import time, timedelta

from app.models import Event
from app.utils.clock import israel_today
from conftest import make_producer
from _test_meh3263_order_route__common import Shop
from test_owner_mcp_oauth import _call, _connect
from test_owner_mcp_orders import _error, _ok


def _day(n):
    return (israel_today() + timedelta(days=n)).isoformat()


def _setup(client, db):
    shop = Shop(db)
    shop.owner.email_verified = True
    event = Event(
        producer_id=shop.producer.id,
        title="יום קטיף תותים",
        event_date=israel_today() + timedelta(days=10),
        event_time=time(9, 0),
        city="חדרה",
        category="קטיף",
        price=40,
        registration_method="whatsapp",
    )
    db.add(event)
    db.commit()
    _, tokens = _connect(client, shop.owner)
    return shop, event, tokens["access_token"]


def _row(db, event_id):
    db.expire_all()
    return db.get(Event, event_id)


def _confirm(client, token, tool, args):
    preview = _ok(_call(client, token, tool, args))
    assert preview["preview"] is True and preview["applied"] is False
    return _call(
        client,
        token,
        tool,
        {**args, "confirm": True, "confirm_token": preview["confirm_token"]},
    )


def test_list_shows_her_events_with_their_ids(client, db):
    _, event, token = _setup(client, db)
    out = _ok(_call(client, token, "list_my_events", {}))
    assert [e["event_id"] for e in out["events"]] == [str(event.id)]
    first = out["events"][0]
    assert first["title"] == "יום קטיף תותים" and first["price"] == 40
    assert first["url"].endswith(f"/events/{event.id}")


def test_an_edit_is_saved_only_after_confirm(client, db):
    _, event, token = _setup(client, db)
    args = {"event_id": str(event.id), "price": 55, "event_time": "10:30"}
    preview = _ok(_call(client, token, "update_event", args))
    assert preview["before"] == {"price": 40, "event_time": "09:00:00"}
    assert _row(db, event.id).price == 40
    out = _ok(_confirm(client, token, "update_event", args))
    assert out["event"]["price"] == 55
    row = _row(db, event.id)
    assert row.price == 55 and row.event_time == time(10, 30)


def test_cancel_sets_it_inactive_and_says_so(client, db):
    _, event, token = _setup(client, db)
    args = {"event_id": str(event.id), "is_active": False}
    preview = _ok(_call(client, token, "update_event", args))
    assert preview["action"].startswith("Cancel the event")
    _ok(_confirm(client, token, "update_event", args))
    assert _row(db, event.id).is_active is False


def test_clear_empties_a_field(client, db):
    _, event, token = _setup(client, db)
    _ok(
        _confirm(
            client,
            token,
            "update_event",
            {"event_id": str(event.id), "clear": ["event_time"]},
        )
    )
    assert _row(db, event.id).event_time is None


def test_a_past_date_is_refused_by_the_dashboards_rule(client, db):
    _, event, token = _setup(client, db)
    args = {"event_id": str(event.id), "event_date": _day(-3)}
    assert _error(_call(client, token, "update_event", args))  # at the preview
    assert _row(db, event.id).event_date == israel_today() + timedelta(days=10)


def test_a_token_dies_when_the_event_changed_in_the_dashboard(client, db):
    _, event, token = _setup(client, db)
    args = {"event_id": str(event.id), "price": 60}
    preview = _ok(_call(client, token, "update_event", args))
    event.title = "שונה בלוח הבקרה"
    db.commit()
    assert "does not match" in _error(
        _call(
            client,
            token,
            "update_event",
            {**args, "confirm": True, "confirm_token": preview["confirm_token"]},
        )
    )
    assert _row(db, event.id).price == 40


def test_create_adds_one_event_after_confirm(client, db):
    shop, _, token = _setup(client, db)
    args = {
        "title": "שוק איכרים בחווה",
        "event_date": _day(14),
        "event_time": "08:00",
        "city": "חדרה",
        "category": "שוק",
        "registration_method": "none",
    }
    preview = _ok(_call(client, token, "create_event", args))
    assert preview["before"] == {"events": 1}
    assert db.query(Event).filter_by(producer_id=shop.producer.id).count() == 1
    out = _ok(_confirm(client, token, "create_event", args))
    assert out["created_count"] == 1 and out["event"]["title"] == "שוק איכרים בחווה"
    assert db.query(Event).filter_by(producer_id=shop.producer.id).count() == 2


def test_create_repeats_weekly(client, db):
    shop, _, token = _setup(client, db)
    args = {
        "title": "שוק שישי",
        "event_date": _day(2),
        "city": "חדרה",
        "category": "שוק",
        "registration_method": "none",
        "repeat_weekly_until": _day(16),
    }
    out = _ok(_confirm(client, token, "create_event", args))
    assert out["created_count"] == 3
    assert (
        db.query(Event)
        .filter_by(producer_id=shop.producer.id, title="שוק שישי")
        .count()
        == 3
    )


def test_create_needs_a_verified_email(client, db):
    shop, _, token = _setup(client, db)
    shop.owner.email_verified = False
    db.commit()
    args = {
        "title": "טעימה",
        "event_date": _day(5),
        "city": "חדרה",
        "category": "טעימות",
    }
    assert "not verified" in _error(_call(client, token, "create_event", args))


def test_a_photo_cannot_be_set(client, db):
    _, event, token = _setup(client, db)
    assert "image_url" in _error(
        _call(
            client,
            token,
            "update_event",
            {
                "event_id": str(event.id),
                "image_url": "https://res.cloudinary.com/x/y.jpg",
            },
        )
    )


def test_another_business_event_is_unreachable(client, db):
    _, _, token = _setup(client, db)
    other = Event(
        producer_id=make_producer(db, name="משק אחר").id,
        title="אחר",
        event_date=israel_today() + timedelta(days=4),
        city="עכו",
        category="אחר",
    )
    db.add(other)
    db.commit()
    for target in (str(other.id), str(uuid.uuid4())):
        assert "No event" in _error(
            _call(client, token, "update_event", {"event_id": target, "price": 1})
        )


def test_the_outside_signups_are_shown_and_saved(client, db):
    # MEH-4800: people who signed up off the site take places here too.
    _, event, token = _setup(client, db)
    event.registration_method = "site_form"
    event.max_participants = 10
    db.commit()
    args = {"event_id": str(event.id), "participants_count": 6}
    preview = _ok(_call(client, token, "update_event", args))
    assert preview["before"] == {"participants_count": 0}
    out = _ok(_confirm(client, token, "update_event", args))
    assert out["event"]["participants_count"] == 6 and out["event"]["spots_left"] == 4
