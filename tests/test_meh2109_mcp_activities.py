"""MEH-2109: the public MCP server's activity tools — events, group buys,
rescue bags and recipes.

Behaviour only: JSON-RPC to the real /mcp route, reading what an MCP client
reads back. Each tool gets a case that must show up and a case the public
site hides (an unapproved business, a draft, a past date), so a tool that
forgot the site's public filter goes red.
"""

import json
from datetime import datetime, timedelta
from pathlib import Path

import pytest

from app.config import settings
from app.listing_filters import RESCUE_PICKUP_HOURS
from app.models import Event, Experience
from app.models.events import GroupBuy
from app.models.models import (
    Category,
    ProducerCategory,
    ProducerLocation,
    RescueOffer,
)
from app.models.recipes import ProducerRecipe
from app.services.mcp_listing_args import filter_bags
from app.services.rescue_emails import israel_date
from app.utils.clock import israel_today, utc_now
from tests.conftest import make_producer, make_user

SITE = settings.frontend_url.rstrip("/")


def _call(client, name, arguments=None):
    body = {
        "jsonrpc": "2.0",
        "id": 3,
        "method": "tools/call",
        "params": {"name": name, "arguments": arguments or {}},
    }
    resp = client.post("/mcp", json=body)
    assert resp.status_code == 200, resp.text
    return resp.json()["result"]


def _ok(client, name, arguments=None):
    result = _call(client, name, arguments)
    assert result["isError"] is False, result["content"][0]["text"]
    return result["structuredContent"]


def _business(db, name, slug, *, status="approved", city="חיפה"):
    producer = make_producer(db, name=name, city=city, status=status)
    producer.slug = slug
    db.commit()
    return producer


def test_tools_list_adds_the_activity_tools_all_read_only(client):
    resp = client.post("/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"})
    tools = {t["name"]: t for t in resp.json()["result"]["tools"]}
    for name in (
        "search_events",
        "search_experiences",
        "search_group_buys",
        "search_rescue_bags",
        "search_recipes",
    ):
        assert tools[name]["annotations"]["readOnlyHint"] is True
        assert tools[name]["annotations"]["destructiveHint"] is False
        assert tools[name]["inputSchema"]["additionalProperties"] is False


# ---------- events ----------


def _event(db, producer, title, *, days=3, **fields):
    fields = {"city": "חיפה", "category": "שוק", **fields}
    event = Event(
        producer_id=producer.id,
        title=title,
        description="דוכנים של בתי עסק מקומיים",
        event_date=israel_today() + timedelta(days=days),
        price=0,
        is_active=True,
        **fields,
    )
    db.add(event)
    db.commit()
    return event


def test_search_events_lists_upcoming_public_events_with_page_url(client, db):
    live = _business(db, "שוק האיכרים", "farmers-market")
    hidden = _business(db, "עסק ממתין", "pending-biz", status="pending")
    shown = _event(db, live, "שוק חורף")
    _event(db, live, "שוק שעבר", days=-2)
    _event(db, hidden, "אירוע של עסק לא מאושר")

    found = _ok(client, "search_events")["results"]

    assert [e["title"] for e in found] == ["שוק חורף"]
    assert found[0]["url"] == f"{SITE}/events/{shown.id}"
    assert found[0]["business"]["url"] == f"{SITE}/farmers-market"
    assert found[0]["date"] == (israel_today() + timedelta(days=3)).isoformat()


def test_search_events_filters_by_text_city_and_category(client, db):
    biz = _business(db, "חוות הגליל", "galil-farm")
    _event(db, biz, "קטיף תותים", category="קטיף", city="צפת")
    _event(db, biz, "שוק חורף", category="שוק", city="חיפה")

    by_text = _ok(client, "search_events", {"query": "תותים"})["results"]
    by_city = _ok(client, "search_events", {"city": "חיפה"})["results"]
    by_cat = _ok(client, "search_events", {"category": "קטיף"})["results"]

    assert [e["title"] for e in by_text] == ["קטיף תותים"]
    assert [e["title"] for e in by_city] == ["שוק חורף"]
    assert [e["title"] for e in by_cat] == ["קטיף תותים"]


def test_search_events_refuses_an_unknown_category_readably(client, db):
    result = _call(client, "search_events", {"category": "סדנה"})
    assert result["isError"] is True
    assert "קטיף" in result["content"][0]["text"]


def test_search_events_refuses_a_malformed_date(client, db):
    result = _call(client, "search_events", {"from_date": "31/12/2026"})
    assert result["isError"] is True
    assert "YYYY-MM-DD" in result["content"][0]["text"]


def test_search_events_to_date_bounds_the_window(client, db):
    biz = _business(db, "חוות הגליל", "galil-farm")
    _event(db, biz, "קרוב", days=1)
    _event(db, biz, "רחוק", days=40)
    cutoff = (israel_today() + timedelta(days=10)).isoformat()
    found = _ok(client, "search_events", {"to_date": cutoff})["results"]
    assert [e["title"] for e in found] == ["קרוב"]


# ---------- experiences ----------


def _host(db, producer, email):
    user = make_user(db, role="producer", email=email)
    user.producer_id = producer.id
    db.commit()
    return user


def _experience(db, host, title, *, days=5, **fields):
    fields = {"category": "בישול", "status": "approved", "city": "חיפה", **fields}
    ex = Experience(
        host_user_id=host.id,
        title=title,
        description="סדנה בבית העסק",
        event_date=israel_today() + timedelta(days=days),
        is_active=True,
        price_per_person=120,
        **fields,
    )
    db.add(ex)
    db.commit()
    return ex


def test_search_experiences_lists_public_ones_with_page_url(client, db):
    live = _host(db, _business(db, "מטבח הגליל", "galil-kitchen"), "h1@example.com")
    hidden = _host(
        db,
        _business(db, "עסק ממתין", "pending-biz", status="pending"),
        "h2@example.com",
    )
    shown = _experience(db, live, "סדנת פסטה")
    _experience(db, live, "סדנה שעברה", days=-3)
    _experience(db, live, "סדנה בבדיקה", status="pending")
    _experience(db, hidden, "סדנה של עסק לא מאושר")

    found = _ok(client, "search_experiences")["results"]

    assert [e["title"] for e in found] == ["סדנת פסטה"]
    row = found[0]
    assert row["url"] == f"{SITE}/experiences/{shown.id}"
    assert row["business"]["url"] == f"{SITE}/galil-kitchen"
    assert row["price_per_person_ils"] == 120.0
    assert row["date"] == (israel_today() + timedelta(days=5)).isoformat()


def test_search_experiences_filters_by_text_city_and_category(client, db):
    host = _host(db, _business(db, "מטבח הגליל", "galil-kitchen"), "h1@example.com")
    _experience(db, host, "סדנת פסטה", city="חיפה")
    _experience(db, host, "סיור בשוק", city="עכו", category="סיור אוכל")

    by_text = _ok(client, "search_experiences", {"query": "פסטה"})["results"]
    by_city = _ok(client, "search_experiences", {"city": "עכו"})["results"]
    by_cat = _ok(client, "search_experiences", {"category": "סיור אוכל"})["results"]

    assert [e["title"] for e in by_text] == ["סדנת פסטה"]
    assert [e["title"] for e in by_city] == ["סיור בשוק"]
    assert [e["title"] for e in by_cat] == ["סיור בשוק"]


def test_search_experiences_by_arrangement_has_no_date(client, db):
    host = _host(db, _business(db, "מטבח הגליל", "galil-kitchen"), "h1@example.com")
    _experience(db, host, "סדנה בתיאום", by_arrangement=True, is_recurring=True)
    row = _ok(client, "search_experiences")["results"][0]
    assert row["by_arrangement"] is True
    assert row.get("date") is None


def test_search_experiences_refuses_an_unknown_category(client, db):
    result = _call(client, "search_experiences", {"category": "ריקוד"})
    assert result["isError"] is True
    assert "בישול" in result["content"][0]["text"]


# ---------- group buys ----------


def _group_buy(db, producer, title, *, days=7, **fields):
    fields = {"status": "open", "city": "חיפה", **fields}
    gb = GroupBuy(
        producer_id=producer.id,
        title=title,
        description='שק 25 ק"ג',
        product_name="קמח מלא",
        unit="שק",
        price_per_unit_regular=120,
        price_per_unit_group=90,
        min_participants=5,
        deadline=utc_now() + timedelta(days=days),
        **fields,
    )
    db.add(gb)
    db.commit()
    return gb


def test_search_group_buys_lists_open_ones_of_live_businesses(client, db):
    live = _business(db, "טחנת הקמח", "flour-mill")
    hidden = _business(db, "עסק מושהה", "suspended-biz", status="pending")
    open_gb = _group_buy(db, live, "רכישת קמח")
    _group_buy(db, live, "רכישה שנסגרה", status="fulfilled")
    _group_buy(db, live, "רכישה שהדדליין שלה עבר", days=-1)
    _group_buy(db, hidden, "רכישה של עסק לא מאושר")

    found = _ok(client, "search_group_buys")["results"]

    assert [g["title"] for g in found] == ["רכישת קמח"]
    row = found[0]
    assert row["url"] == f"{SITE}/group-buys/{open_gb.id}"
    assert row["business"]["url"] == f"{SITE}/flour-mill"
    assert row["price_per_unit"] == {"regular": 120.0, "group": 90.0, "currency": "ILS"}
    assert row["participants"] == {"joined": 0, "needed": 5}


def test_search_group_buys_filters_by_text_and_city(client, db):
    biz = _business(db, "טחנת הקמח", "flour-mill")
    _group_buy(db, biz, "רכישת קמח", city="חיפה")
    _group_buy(db, biz, "רכישת שמן זית", city="עכו")

    by_text = _ok(client, "search_group_buys", {"query": "זית"})["results"]
    by_city = _ok(client, "search_group_buys", {"city": "חיפה"})["results"]

    assert [g["title"] for g in by_text] == ["רכישת שמן זית"]
    assert [g["title"] for g in by_city] == ["רכישת קמח"]


def test_search_group_buys_status_business_and_text(client, db):
    mill = _business(db, "טחנת הקמח", "flour-mill")
    press = _business(db, "בית הבד", "olive-press", city="עכו")
    _group_buy(db, mill, "רכישת קמח")
    _group_buy(db, mill, "רכישה שהושלמה", status="fulfilled")
    _group_buy(db, press, "רכישת שמן", city="עכו")

    done = _ok(client, "search_group_buys", {"status": "fulfilled"})["results"]
    of_mill = _ok(client, "search_group_buys", {"business": "Flour-Mill"})["results"]
    by_name = _ok(client, "search_group_buys", {"query": "בית הבד"})["results"]

    assert [(g["title"], g["joins_closed"]) for g in done] == [("רכישה שהושלמה", True)]
    assert [g["title"] for g in of_mill] == ["רכישת קמח"]
    assert [g["title"] for g in by_name] == ["רכישת שמן"]
    assert _call(client, "search_group_buys", {"status": "cancelled"})["isError"]


def test_search_events_by_business_name_and_several_categories(client, db):
    farm = _business(db, "חוות הגליל", "galil-farm")
    mill = _business(db, "טחנת הקמח", "flour-mill")
    _event(db, farm, "קטיף", category="קטיף")
    _event(db, mill, "שוק", category="שוק")
    _event(db, mill, "טעימות", category="טעימות")

    by_name = _ok(client, "search_events", {"query": "חוות הגליל"})["results"]
    of_mill = _ok(client, "search_events", {"business": "flour-mill"})["results"]
    both = _ok(client, "search_events", {"categories": ["קטיף", "שוק"]})["results"]

    assert [e["title"] for e in by_name] == ["קטיף"]
    assert {e["title"] for e in of_mill} == {"שוק", "טעימות"}
    assert {e["title"] for e in both} == {"קטיף", "שוק"}


def test_search_experiences_by_date_sees_a_recurring_workshops_next_date(client, db):
    host = _host(db, _business(db, "מטבח הגליל", "galil-kitchen"), "h1@example.com")
    coming = israel_today() + timedelta(days=2)
    weekly = _experience(
        db,
        host,
        "סדנה שבועית",
        days=-14,
        is_recurring=True,
        sessions=[{"date": coming.isoformat(), "time": "09:00"}],
    )
    _experience(db, host, "סדנה רחוקה", days=40)
    _experience(db, host, "סדנה בתיאום", by_arrangement=True, is_recurring=True)
    day = {"from_date": coming.isoformat(), "to_date": coming.isoformat()}

    on_day = _ok(client, "search_experiences", day)["results"]

    assert [e["url"] for e in on_day] == [f"{SITE}/experiences/{weekly.id}"]
    assert on_day[0]["date"] == coming.isoformat()
    assert on_day[0]["start_time"] == "09:00:00"


def test_search_experiences_by_dates_orders_by_the_day_that_matched(client, db):
    host = _host(db, _business(db, "מטבח הגליל", "galil-kitchen"), "h1@example.com")
    later = israel_today() + timedelta(days=4)
    _experience(
        db,
        host,
        "שבועית ותיקה",
        days=-28,
        is_recurring=True,
        sessions=[{"date": later.isoformat(), "time": "09:00"}],
    )
    _experience(db, host, "חד פעמית", days=2)
    week = {"from_date": israel_today().isoformat(), "limit": 1}

    found = _ok(client, "search_experiences", week)

    assert [e["title"] for e in found["results"]] == ["חד פעמית"]
    assert found["total"] == 2


def test_search_experiences_shows_a_recurring_workshops_next_date(client, db):
    host = _host(db, _business(db, "מטבח הגליל", "galil-kitchen"), "h1@example.com")
    coming = israel_today() + timedelta(days=4)
    _experience(
        db,
        host,
        "שבועית ותיקה",
        days=-28,
        is_recurring=True,
        sessions=[{"date": coming.isoformat(), "time": "09:00"}],
    )
    _experience(db, host, "חד פעמית", days=2)

    found = _ok(client, "search_experiences")["results"]

    assert [e["title"] for e in found] == ["חד פעמית", "שבועית ותיקה"]
    assert found[1]["date"] == coming.isoformat()
    assert found[1]["start_time"] == "09:00:00"


def test_search_experiences_finds_the_business_not_the_account_name(client, db):
    """MEH-4467: the name on the host's account is on no screen, so a search for
    it must not answer «this is her workshop»."""
    host = _host(db, _business(db, "מטבח הגליל", "galil-kitchen"), "h1@example.com")
    host.name = "רותם"
    db.commit()
    _experience(db, host, "סדנת פסטה")

    assert _ok(client, "search_experiences", {"query": "רותם"})["total"] == 0
    assert _ok(client, "search_experiences", {"query": "הגליל"})["total"] == 1


# ---------- rescue bags ----------


@pytest.fixture
def rescue_on(monkeypatch):
    monkeypatch.setattr(settings, "rescue_bags_enabled", True, raising=False)
    monkeypatch.setattr(settings, "rescue_bags_cities", "חיפה", raising=False)


def _bag(db, producer, *, city="חיפה", qty_left=3, precision="exact"):
    location = ProducerLocation(
        producer_id=producer.id,
        kind="branch",
        is_primary=True,
        city=city,
        address="הנביאים 10",
        lat=32.794,
        lng=34.9896,
        location_precision=precision,
    )
    db.add(location)
    db.flush()
    now = utc_now()
    offer = RescueOffer(
        producer_location_id=location.id,
        date=israel_today(),
        qty_total=3,
        qty_left=qty_left,
        price_agorot=1500,
        pickup_start=now + timedelta(hours=1),
        pickup_end=now + timedelta(hours=3),
        cancel_until=now + timedelta(minutes=30),
        status="active",
    )
    db.add(offer)
    db.commit()
    return offer


def test_search_rescue_bags_lists_bags_with_stock_in_pilot_towns(client, db, rescue_on):
    live = _business(db, "מאפיית הנביאים", "neviim-bakery")
    hidden = _business(db, "מאפייה ממתינה", "pending-bakery", status="pending")
    bag = _bag(db, live)
    _bag(db, live, qty_left=0)
    _bag(db, hidden)

    payload = _ok(client, "search_rescue_bags")

    assert payload["available"] is True
    found = payload["results"]
    assert len(found) == 1
    assert found[0]["url"] == f"{SITE}/rescue/{bag.id}"
    assert found[0]["business"]["url"] == f"{SITE}/neviim-bakery"
    assert found[0]["price"] == {"amount": 15.0, "currency": "ILS"}
    assert found[0]["pickup"]["city"] == "חיפה"
    # The window is given in Israel time, with its offset, never naive UTC.
    assert found[0]["pickup"]["start"].endswith(("+02:00", "+03:00"))


def test_search_rescue_bags_pin_only_an_exact_pickup_point(client, db, rescue_on):
    # The fullscreen map pins a bag at its pickup point, by the bag page's
    # rule: an approximate (home) point never leaves the API (MEH-829).
    exact = _bag(db, _business(db, "מאפיית הנביאים", "neviim-bakery"))
    home = _bag(db, _business(db, "מטבח הבית", "home-kitchen"), precision="approximate")

    found = {r["url"]: r for r in _ok(client, "search_rescue_bags")["results"]}

    assert (
        found[f"{SITE}/rescue/{exact.id}"]["lat"],
        found[f"{SITE}/rescue/{exact.id}"]["lng"],
    ) == (32.794, 34.9896)
    assert (
        found[f"{SITE}/rescue/{home.id}"].get("lat"),
        found[f"{SITE}/rescue/{home.id}"].get("lng"),
    ) == (None, None)


def test_search_events_carry_the_event_point_for_the_map(client, db):
    biz = _business(db, "שוק האיכרים", "farmers-market")
    _event(db, biz, "שוק חורף", lat=32.7940812, lng=34.989571)
    _event(db, biz, "שוק בלי נקודה")

    found = {e["title"]: e for e in _ok(client, "search_events")["results"]}

    assert (found["שוק חורף"]["lat"], found["שוק חורף"]["lng"]) == (32.79408, 34.98957)
    assert (found["שוק בלי נקודה"].get("lat"), found["שוק בלי נקודה"].get("lng")) == (
        None,
        None,
    )


def test_search_rescue_bags_says_unavailable_while_the_pilot_is_off(
    client, db, monkeypatch
):
    monkeypatch.setattr(settings, "rescue_bags_enabled", False, raising=False)
    _bag(db, _business(db, "מאפיית הנביאים", "neviim-bakery"))

    payload = _ok(client, "search_rescue_bags")

    assert payload["available"] is False
    assert payload["results"] == []


def test_search_rescue_bags_filters_and_sorts_as_the_page_does(client, db, rescue_on):
    bakery = _business(db, "מאפיית הנביאים", "neviim-bakery")
    dairy = _business(db, "מחלבת הכרמל", "carmel-dairy")
    for producer, slug in ((bakery, "bread"), (dairy, "dairy")):
        kind = db.query(Category).filter(Category.slug == slug).first()
        if kind is None:
            kind = Category(name=f"בדיקה {slug}", emoji="🍞", slug=slug)
            db.add(kind)
            db.flush()
        db.add(ProducerCategory(producer_id=producer.id, category_id=kind.id))
    bakery.vegan_scope = "all"
    dairy.kashrut_verified_at = utc_now()
    db.commit()
    bread = _bag(db, bakery)
    cheese = _bag(db, dairy)
    cheese.price_agorot = 1000
    cheese.item_name = "גבינת עיזים"
    db.commit()

    def urls(**arguments):
        found = _ok(client, "search_rescue_bags", arguments)
        assert found["total"] == len(found["results"])
        return [r["url"] for r in found["results"]]

    bread_url, cheese_url = f"{SITE}/rescue/{bread.id}", f"{SITE}/rescue/{cheese.id}"
    assert urls(bag_type=["bakery"]) == [bread_url]
    assert urls(diet=["vegan"]) == [bread_url]
    assert urls(diet=["kosher"]) == [cheese_url]
    assert urls(diet=["kosher", "vegan"]) == []
    assert urls(query="גבינה עיזים") == [cheese_url]
    assert urls(business="carmel-dairy") == [cheese_url]
    assert urls(sort="cheap") == [cheese_url, bread_url]
    assert urls(day="tomorrow") == []
    assert set(urls(day="today")) == {bread_url, cheese_url}
    # Every range together is every bag; a value off the list is refused.
    assert set(urls(pickup_hours=list(RESCUE_PICKUP_HOURS))) == {bread_url, cheese_url}
    assert _call(client, "search_rescue_bags", {"pickup_hours": ["night"]})["isError"]
    assert _call(client, "search_rescue_bags", {"sort": "near"})["isError"]


PICKUP_HOURS_CASES = json.loads(
    (Path(__file__).parent / "fixtures/rescue_pickup_hours_cases.json").read_text()
)


@pytest.mark.parametrize("case", PICKUP_HOURS_CASES, ids=lambda c: c["name"])
def test_a_bag_is_in_the_hours_the_page_shows_it_in(case, monkeypatch):
    """The page is held to the same cases (rescue-filters.test.js)."""
    now = datetime.fromisoformat(case["now"])
    monkeypatch.setattr("app.services.mcp_listing_args.utc_now", lambda: now)
    row = {
        "producer": {},
        "date": israel_date(datetime.fromisoformat(case["start"])),
        "pickup_start": datetime.fromisoformat(case["start"]),
        "pickup_end": datetime.fromisoformat(case["end"]),
    }
    asked = {"day": case["days"]} if case["days"] else {}
    shown = [
        k
        for k in RESCUE_PICKUP_HOURS
        if filter_bags([row], {**asked, "pickup_hours": [k]})
    ]
    assert shown == case["ranges"]


# ---------- recipes ----------


def _recipe(db, producer, title, *, published=True, status="approved"):
    recipe = ProducerRecipe(
        producer_id=producer.id,
        title=title,
        description="מתכון של בעלת העסק",
        ingredients="קמח כוסמין, מים, מלח, מחמצת",
        instructions="ללוש ולאפות",
        prep_time_min=20,
        cook_time_min=45,
        servings=6,
        moderation_status=status,
        published=published,
    )
    db.add(recipe)
    db.commit()
    return recipe


def test_search_recipes_lists_published_approved_recipes(client, db):
    live = _business(db, "מאפיית הכוסמין", "spelt-bakery")
    hidden = _business(db, "עסק ממתין", "pending-biz", status="pending")
    shown = _recipe(db, live, "לחם כוסמין")
    _recipe(db, live, "טיוטה", published=False)
    _recipe(db, live, "ממתין לאישור", status="pending")
    _recipe(db, hidden, "מתכון של עסק לא מאושר")

    found = _ok(client, "search_recipes")["results"]

    assert [r["title"] for r in found] == ["לחם כוסמין"]
    assert found[0]["url"] == f"{SITE}/spelt-bakery/recipes/{shown.id}"
    assert found[0]["business"]["url"] == f"{SITE}/spelt-bakery"
    assert found[0]["total_time_min"] == 65


def test_recipes_of_the_same_moment_keep_their_page(client, db):
    """Refs MEH-4467: rows equal in the sort could repeat on the next page."""
    bakery = _business(db, "מאפיית הכוסמין", "spelt-bakery")
    recipes = [_recipe(db, bakery, f"לחם {n}") for n in range(5)]
    for recipe in recipes:
        recipe.created_at = recipes[0].created_at
    db.commit()
    seen = []
    for offset in (0, 2, 4):
        page = _ok(client, "search_recipes", {"limit": 2, "offset": offset})
        seen += [row["url"].rsplit("/", 1)[1] for row in page["results"]]
    assert seen == sorted(str(recipe.id) for recipe in recipes)


def test_search_recipes_matches_ingredients_and_business(client, db):
    a = _business(db, "מאפיית הכוסמין", "spelt-bakery")
    b = _business(db, "מחלבת ההר", "har-dairy")
    _recipe(db, a, "לחם כוסמין")
    other = _recipe(db, b, "פשטידת גבינות")
    other.ingredients = "גבינה לבנה, ביצים"
    db.commit()

    by_ingredient = _ok(client, "search_recipes", {"query": "ביצים"})["results"]
    by_business = _ok(client, "search_recipes", {"business": "spelt-bakery"})["results"]

    assert [r["title"] for r in by_ingredient] == ["פשטידת גבינות"]
    assert [r["title"] for r in by_business] == ["לחם כוסמין"]


def test_search_recipes_treats_like_wildcards_as_text(client, db):
    _recipe(db, _business(db, "מאפיית הכוסמין", "spelt-bakery"), "לחם כוסמין")
    assert _ok(client, "search_recipes", {"query": "%"})["results"] == []


@pytest.mark.parametrize(
    "tool",
    [
        "search_events",
        "search_experiences",
        "search_group_buys",
        "search_rescue_bags",
        "search_recipes",
    ],
)
def test_every_activity_tool_refuses_an_unknown_argument(client, db, tool):
    result = _call(client, tool, {"near": "חיפה"})
    assert result["isError"] is True
    assert "near" in result["content"][0]["text"]


def test_limit_caps_the_result_count(client, db):
    biz = _business(db, "שוק האיכרים", "farmers-market")
    for i in range(4):
        _event(db, biz, f"שוק {i}", days=i + 1)
    payload = _ok(client, "search_events", {"limit": 2})
    assert payload["returned"] == 2
    assert payload["total"] == 4


# ---------- review round 1 (rule 5a) ----------


def test_search_events_hides_a_test_business_and_links_an_organizer(client, db):
    test_row = _business(db, "עסק בדיקה", "test-biz")
    test_row.is_test = True
    organizer = _business(db, "מארגנת השוק", "market-org")
    organizer.kind = "organizer"
    db.commit()
    _event(db, test_row, "אירוע של עסק בדיקה")
    _event(db, organizer, "שוק של מארגנת")

    found = _ok(client, "search_events")["results"]

    assert [e["title"] for e in found] == ["שוק של מארגנת"]
    assert found[0]["business"]["url"] == f"{SITE}/organizers/market-org"


def test_recurring_experience_past_its_first_date_has_no_date(client, db):
    host = _host(db, _business(db, "מטבח הגליל", "galil-kitchen"), "h1@example.com")
    _experience(
        db,
        host,
        "סדנה שבועית",
        days=-14,
        is_recurring=True,
        recurring_schedule="כל שישי 9:00",
    )
    row = _ok(client, "search_experiences")["results"][0]
    assert row.get("date") is None
    assert row["recurring_schedule"] == "כל שישי 9:00"


def test_search_recipes_skips_a_business_without_a_page(client, db):
    slugless = make_producer(db, name="עסק בלי כתובת", city="חיפה")
    _recipe(db, slugless, "מתכון בלי דף")
    payload = _ok(client, "search_recipes")
    assert payload["total"] == 0


def test_search_rescue_bags_hides_a_bag_outside_the_pilot_towns(client, db, rescue_on):
    _bag(db, _business(db, "מאפייה בעכו", "acre-bakery", city="עכו"), city="עכו")
    assert _ok(client, "search_rescue_bags")["results"] == []


def test_a_nul_character_is_a_tool_error_not_a_crash(client, db):
    result = _call(client, "search_recipes", {"query": "a\x00b"})
    assert result["isError"] is True
    assert "NUL" in result["content"][0]["text"]


def test_every_tool_states_the_three_hints_directory_review_reads(client):
    """ChatGPT's app review needs readOnly, destructive and openWorld explicit
    on every tool; Claude's directory needs a title and readOnly/destructive."""
    resp = client.post("/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"})
    for tool in resp.json()["result"]["tools"]:
        hints = tool["annotations"]
        assert tool["title"], tool["name"]
        assert hints["readOnlyHint"] is True, tool["name"]
        assert hints["destructiveHint"] is False, tool["name"]
        assert hints["openWorldHint"] is False, tool["name"]
