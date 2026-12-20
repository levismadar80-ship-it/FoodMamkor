"""MEH-2109: the activity fields the agent was given after the parity check
(test_meh2109_mcp_activity_parity.py) named them undecided.

Behaviour only: seed a row the way the site stores it, call the real /mcp
route, and read the field back the way an MCP client reads it.
"""

from datetime import timedelta

from app.utils.clock import utc_now
from tests.test_meh2109_mcp_activities import (
    SITE,
    _bag,
    _business,
    _event,
    _experience,
    _group_buy,
    _host,
    _ok,
    _recipe,
    rescue_on,  # noqa: F401 (a fixture, used by name)
)


def test_event_says_how_to_sign_up(client, db):
    live = _business(db, "שוק האיכרים", "farmers-market")
    _event(
        db,
        live,
        "שוק חורף",
        registration_method="external_url",
        registration_url="https://tickets.example.com/winter",
    )
    _event(db, live, "שוק אביב", days=5)

    rows = {r["title"]: r for r in _ok(client, "search_events")["results"]}

    assert rows["שוק חורף"]["sign_up"] == {
        "method": "external_url",
        "url": "https://tickets.example.com/winter",
    }
    # The default: the event's own page carries the form, so no extra link.
    # A null url is dropped from read-only tool answers (_compact, MEH-2109).
    assert rows["שוק אביב"]["sign_up"] == {"method": "site_form"}


def test_experience_gives_minimum_place_kind_and_sign_up(client, db):
    host = _host(db, _business(db, "מטבח הגליל", "galil-kitchen"), "h@example.com")
    _experience(
        db,
        host,
        "סדנת פסטה",
        min_participants=4,
        location_type="public",
        registration_method="whatsapp",
    )

    row = _ok(client, "search_experiences")["results"][0]

    assert row["min_participants"] == 4
    assert row["place_kind"] == "public"
    assert row["sign_up"] == {"method": "whatsapp"}  # null url dropped (_compact)


def test_group_buy_gives_allergens_pickup_and_delivery_notes(client, db):
    live = _business(db, "טחנת הקמח", "flour-mill")
    _group_buy(
        db,
        live,
        "רכישת קמח",
        allergens=["gluten"],
        pickup_note="איסוף מהשער האחורי",
        delivery_note="משלוח לחיפה בלבד",
        pickup_starts_at=utc_now() + timedelta(days=9),
        pickup_ends_at=utc_now() + timedelta(days=9, hours=3),
    )
    _group_buy(db, live, "רכישת שיבולת שועל")

    rows = {r["title"]: r for r in _ok(client, "search_group_buys")["results"]}

    flour = rows["רכישת קמח"]
    assert flour["allergens"] == ["gluten"]
    assert flour["delivery_note"] == "משלוח לחיפה בלבד"
    assert flour["pickup"]["note"] == "איסוף מהשער האחורי"
    # Israel time with its offset, never naive UTC.
    assert flour["pickup"]["start"].endswith(("+02:00", "+03:00"))
    # A buy with no pickup details says so with null, not an empty object.
    assert rows["רכישת שיבולת שועל"]["pickup"] is None


def test_rescue_item_says_what_it_is_and_why_it_was_left(client, db, rescue_on):  # noqa: F811
    live = _business(db, "מאפיית הנביאים", "neviim-bakery")
    item = _bag(db, live)
    item.item_name = "עוגת שמרים"
    item.item_description = "שלמה, מהבוקר"
    item.reason = "cancelled_order"
    _bag(db, live)
    db.commit()

    rows = {r["url"]: r for r in _ok(client, "search_rescue_bags")["results"]}

    found = rows[f"{SITE}/rescue/{item.id}"]
    assert found["item"] == {"name": "עוגת שמרים", "description": "שלמה, מהבוקר"}
    assert found["why_left"] == "cancelled_order"
    assert found["cancel_until"].endswith(("+02:00", "+03:00"))
    # A surprise bag is not an item.
    others = [r for url, r in rows.items() if url != f"{SITE}/rescue/{item.id}"]
    assert [r["item"] for r in others] == [None]


def test_recipe_gives_its_instructions(client, db):
    live = _business(db, "מאפיית הכוסמין", "spelt-bakery")
    _recipe(db, live, "לחם כוסמין")

    row = _ok(client, "search_recipes")["results"][0]

    assert row["instructions"] == "ללוש ולאפות"
