"""MEH-2109: the activity fields the agent was given after the parity check
(test_meh2109_mcp_activity_parity.py) named them undecided.

Behaviour only: seed a row the way the site stores it, call the real /mcp
route, and read the field back the way an MCP client reads it.
"""

from datetime import timedelta
from decimal import Decimal

import pytest
from app.models import Product
from app.models.events import Registration
from app.schemas.producer import ProducerUpdate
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
        "phone": None,
    }
    # The default: the event's own page carries the form, so no extra link.
    assert rows["שוק אביב"]["sign_up"] == {
        "method": "site_form",
        "url": None,
        "phone": None,
    }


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
    # The page's WhatsApp button dials the host business; the agent gets it too.
    assert row["sign_up"]["method"] == "whatsapp"
    assert row["sign_up"]["url"] is None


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


# ---------- the six fields left undecided on 14/12 (decided 20/12) ----------


def test_whatsapp_or_phone_sign_up_gives_the_business_number(client, db):
    live = _business(db, "משק הזיתים", "olive-farm")
    live.phone = "0501234567"
    db.commit()
    _event(db, live, "מסיק", registration_method="whatsapp")
    _event(db, live, "סיור", registration_method="phone", days=4)
    _event(db, live, "טעימה", days=5)

    rows = {r["title"]: r for r in _ok(client, "search_events")["results"]}

    assert rows["מסיק"]["sign_up"]["phone"] == "0501234567"
    assert rows["סיור"]["sign_up"]["phone"] == "0501234567"
    # The on-site form needs no number; the page shows none there either.
    assert rows["טעימה"]["sign_up"]["phone"] is None


@pytest.mark.parametrize("kind", ["events", "experiences"])
@pytest.mark.parametrize(
    ("phone", "full", "expected_method", "expected_phone"),
    [
        ("0501234567", False, "whatsapp", "0501234567"),
        ("04-8123456", False, "phone", "04-8123456"),
        # The producer write projection preserves a stray leading plus.
        ("+0501234567", False, "whatsapp", "+0501234567"),
        # Historical unprojected rows count extension digits just like the page.
        ("0501234567 ext 42", False, "phone", "0501234567 ext 42"),
        ("+972501234567", False, "whatsapp", "+972501234567"),
        ("00972501234567", False, "whatsapp", "00972501234567"),
        ("invalid", False, "whatsapp", None),
        ("0501234567", True, "whatsapp", None),
    ],
)
def test_signup_phone_follows_public_action(
    client, db, kind, phone, full, expected_method, expected_phone
):
    business = _business(db, "עסק לבדיקה", "signup-test")
    if phone.startswith("+0"):
        # A reachable row: the owner can edit the business phone without
        # changing an existing activity's configured registration method.
        assert ProducerUpdate(phone=phone).phone == phone
    business.phone = phone
    db.commit()
    if kind == "events":
        ev = _event(
            db,
            business,
            "אירוע לבדיקה",
            registration_method="whatsapp",
            max_participants=1,
        )
        if full:
            db.add(
                Registration(
                    event_id=ev.id,
                    name="Test",
                    phone="0000000000",
                    email="test@example.com",
                    cancel_token="example-registration-fixture",
                )
            )
            db.commit()
    else:
        host = _host(db, business, "signup-test@example.com")
        _experience(
            db,
            host,
            "חוויה לבדיקה",
            registration_method="whatsapp",
            max_participants=1,
            participants_count=int(full),
        )

    row = _ok(client, f"search_{kind}")["results"][0]

    assert row["spots_left"] == (0 if full else 1)
    assert row["sign_up"] == {
        "method": expected_method,
        "url": None,
        "phone": expected_phone,
    }


def test_full_or_unusable_signup_gives_no_contact(client, db):
    business = _business(db, "עסק מלא", "full-signup")
    business.phone = "0501"
    db.commit()
    ev = _event(
        db,
        business,
        "אירוע מלא",
        registration_method="external_url",
        registration_url="https://tickets.example.com/full",
        max_participants=1,
    )
    db.add(
        Registration(
            event_id=ev.id,
            name="Test",
            phone="0000000000",
            email="full@example.com",
            cancel_token="example-full-fixture",
        )
    )
    db.commit()
    _event(db, business, "סיור טלפוני", registration_method="phone", days=4)

    rows = {r["title"]: r for r in _ok(client, "search_events")["results"]}

    # The page shows "full", not the ticket link, for a full off-site event.
    assert rows["אירוע מלא"]["sign_up"] == {
        "method": "external_url",
        "url": None,
        "phone": None,
    }
    # Too few digits to call: the page shows no number, nor does the agent.
    assert rows["סיור טלפוני"]["sign_up"] == {
        "method": "phone",
        "url": None,
        "phone": None,
    }


def test_course_gives_its_meetings(client, db):
    host = _host(db, _business(db, "בית ספר לאפייה", "baking-school"), "c@example.com")
    first = utc_now().date() + timedelta(days=10)
    second = first + timedelta(days=7)
    _experience(
        db,
        host,
        "קורס מחמצת",
        course_meetings=[
            {"date": first.isoformat(), "time": "18:00"},
            {"date": second.isoformat(), "time": "18:00"},
        ],
    )
    _experience(db, host, "סדנת לחם")

    rows = {r["title"]: r for r in _ok(client, "search_experiences")["results"]}

    assert rows["קורס מחמצת"]["course_meetings"] == [
        {"date": first.isoformat(), "time": "18:00"},
        {"date": second.isoformat(), "time": "18:00"},
    ]
    assert rows["סדנת לחם"]["course_meetings"] == []


def test_group_buy_gives_price_tiers_and_the_next_one(client, db):
    live = _business(db, "טחנת הגליל", "galil-mill")
    _group_buy(
        db,
        live,
        "קמח במדרגות",
        price_tiers=[
            {"min_units": 20, "price": "70"},
            {"min_units": 10, "price": "80"},
        ],
    )
    _group_buy(db, live, "קמח בלי מדרגות")

    rows = {r["title"]: r for r in _ok(client, "search_group_buys")["results"]}

    tiered = rows["קמח במדרגות"]
    assert tiered["price_tiers"] == [
        {"min_units": 10, "price": 80.0},
        {"min_units": 20, "price": 70.0},
    ]
    # Nobody joined yet: ten more units bring the first step.
    assert tiered["next_tier"] == {"units_needed": 10, "price": 80.0}
    plain = rows["קמח בלי מדרגות"]
    assert plain["price_tiers"] is None
    assert plain["next_tier"] is None


def test_recipe_names_the_products_its_page_links(client, db):
    live = _business(db, "מאפיית השיפון", "rye-bakery")
    recipe = _recipe(db, live, "לחם שיפון")
    shown = Product(producer_id=live.id, name="קמח שיפון", price_min=Decimal("20"))
    draft = Product(producer_id=live.id, name="מחמצת", is_draft=True)
    hidden = Product(
        producer_id=live.id, name="מוצר מוסתר", hidden_by_admin_at=utc_now()
    )
    recipe.products.extend([shown, draft, hidden])
    db.commit()

    row = _ok(client, "search_recipes")["results"][0]

    # A draft or admin-hidden product has no public card, so the page does not link it.
    assert row["products"] == ["קמח שיפון"]
