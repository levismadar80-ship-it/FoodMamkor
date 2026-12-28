"""MEH-4074 — GET /producers?free_delivery=true: «משלוח חינם».

A business matches when a delivery can cost nothing: a fee of 0, or free from an
order total it states. With a delivery city, the terms of that city decide.

Discrimination: read only `producers.free_delivery_above` and the zone cases go
red; drop the «no row of its own» half and the paid-zone case goes red; drop
`offers_delivery` and the switched-off case goes red.
"""

import pytest

from app.models import DeliveryArea
from app.services.mcp_directory import search_businesses as mcp_search
from app.services.listing_extra_filters import _asked_cities
from app.services.product_order_delivery import facts_for, quote
from tests.conftest import make_producer

HAIFA, AKKO = "חיפה", "עכו"


def _shop(db, name, *areas, **terms):
    terms.setdefault("offers_delivery", True)
    shop = make_producer(db, name=name, city="אילת")
    for key, value in terms.items():
        setattr(shop, key, value)
    for city, row in areas:
        db.add(DeliveryArea(producer_id=shop.id, city=city, **row))
    db.commit()
    return shop


def _names(client, **params):
    resp = client.get("/producers", params={"free_delivery": "true", **params})
    assert resp.status_code == 200, resp.text
    names = {row["name"] for row in resp.json()}
    assert resp.headers["X-Total-Count"] == str(len(names))
    return names


@pytest.mark.parametrize(
    ("terms", "row", "matches"),
    [
        ({"delivery_fee": 0}, {}, True),
        ({"delivery_fee": 30, "free_delivery_above": 250}, {}, True),
        ({"free_delivery_above": 300}, {}, True),  # a total and no fee stated
        ({"delivery_fee": 30}, {"delivery_fee": 0}, True),
        ({"delivery_fee": 30}, {"free_delivery_above": 200}, True),
        ({"delivery_fee": 30}, {}, False),
        ({}, {}, False),  # nothing stated is not «free»
        ({"delivery_fee": 0}, {"delivery_fee": 40}, False),  # the city's fee wins
        ({"delivery_fee": 0, "offers_delivery": False}, {}, False),
    ],
)
@pytest.mark.parametrize("params", [{}, {"delivery_city": HAIFA}, {"near_city": HAIFA}])
def test_terms(client, db, terms, row, matches, params):
    _shop(db, "מאפייה", (HAIFA, row), **terms)
    assert _names(client, **params) == ({"מאפייה"} if matches else set())


def test_the_terms_of_the_asked_city_decide(client, db):
    _shop(db, "חינם לעכו", (HAIFA, {"delivery_fee": 40}), (AKKO, {"delivery_fee": 0}))
    assert _names(client) == {"חינם לעכו"}
    assert _names(client, delivery_city=AKKO) == {"חינם לעכו"}
    assert _names(client, delivery_city=HAIFA) == set()
    assert _names(client, delivery_cities=[HAIFA, AKKO]) == {"חינם לעכו"}


def test_nationwide_business_with_one_paid_zone(client, db):
    shop = _shop(
        db,
        "לכל הארץ",
        (HAIFA, {"delivery_fee": 40}),
        delivery_nationwide=True,
        delivery_fee=0,
    )
    assert _names(client) == {"לכל הארץ"}
    assert _names(client, delivery_city=AKKO) == {"לכל הארץ"}
    assert _names(client, delivery_city=HAIFA) == set()
    # the same answer the order itself gives
    assert quote(facts_for(db, shop, AKKO), AKKO, 100) == 0
    assert quote(facts_for(db, shop, HAIFA), HAIFA, 100) == 4000


def test_an_excluded_city_is_not_free(client, db):
    _shop(
        db,
        "לא לאילת",
        delivery_nationwide=True,
        delivery_fee=0,
        delivery_excluded_cities=[AKKO],
    )
    assert _names(client, delivery_city=AKKO) == set()


def test_region_cities_follow_the_list(client, db):
    """The list drops the region when a day is asked, and reads 40 of its
    cities; the free terms must not still narrow by what the list dropped."""
    _shop(
        db,
        "שלישי",
        (HAIFA, {"delivery_fee": 40, "delivery_day": "שלישי", "delivery_days": ["שלישי"]}),
        (AKKO, {"delivery_fee": 0}),
    )
    assert _names(client, delivery_day="שלישי") == {"שלישי"}
    assert _names(client, delivery_day="שלישי", delivery_cities=[HAIFA]) == {"שלישי"}
    assert _names(client, delivery_cities=[HAIFA]) == set()
    far = [f"עיר {i}" for i in range(40)] + [AKKO]
    assert _asked_cities({"delivery_cities": far}) == far[:40]


def test_false_or_absent_does_not_filter(client, db):
    _shop(db, "בתשלום", (HAIFA, {}), delivery_fee=30)
    assert _names(client, free_delivery="false") == {"בתשלום"}


def test_the_agent_tool_takes_it_too(db):
    _shop(db, "חינם", (HAIFA, {"delivery_fee": 0}))
    _shop(db, "בתשלום", (HAIFA, {"delivery_fee": 40}))
    found = mcp_search(db, {"free_delivery": True, "city": HAIFA})
    assert [row["name"] for row in found["results"]] == ["חינם"]
