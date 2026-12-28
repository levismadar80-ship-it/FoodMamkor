"""MEH-4467 — four filters of GET /producers, and the counts beside them:
«משלוח לכל הארץ», «כניסה נגישה», «דירוג 4 ומעלה», «מחיר».

Each says only what the data says: a business that marked nothing is «not
known» and stays out. Discrimination: drop the review minimum, the draft check or the 100-gram rule and one named case goes red.
"""

import json
from datetime import datetime

import pytest

from app.models import Product, ProducerLocation
from tests.conftest import make_producer


def _shop(db, name="מאפייה", products=(), places=(), **fields):
    shop = make_producer(db, name=name)
    for key, value in fields.items():
        setattr(shop, key, value)
    for row in products:
        db.add(Product(producer_id=shop.id, name="לחם", **row))
    for i, features in enumerate(places):
        db.add(
            ProducerLocation(
                producer_id=shop.id,
                kind="branch",
                city="חיפה",
                label=f"סניף {i}",
                place_features=features,
            )
        )
    db.commit()
    return shop


def _names(client, **params):
    resp = client.get("/producers", params=params)
    assert resp.status_code == 200, resp.text
    names = {row["name"] for row in resp.json()}
    assert resp.headers["X-Total-Count"] == str(len(names))
    return names


CASES = [
    ("delivery_nationwide", {"offers_delivery": True, "delivery_nationwide": True}, 1),
    ("delivery_nationwide", {"offers_delivery": True}, 0),
    ("accessible_entrance", {"places": [["accessible_entrance"]]}, 1),
    ("accessible_entrance", {"places": [None, ["accessible_entrance"]]}, 1),
    ("accessible_entrance", {"places": [["accessible_parking"]]}, 0),
    ("accessible_entrance", {"places": [None]}, 0),
    ("accessible_entrance", {}, 0),
    ("well_rated", {"avg_rating": 5, "reviews_count": 3}, 1),
    ("well_rated", {"avg_rating": 3.95, "reviews_count": 3}, 1),  # shown as 4.0
    ("well_rated", {"avg_rating": 3.9, "reviews_count": 9}, 0),
    ("well_rated", {"avg_rating": 5, "reviews_count": 2}, 0),  # too few to say
    ("well_rated", {}, 0),
]


@pytest.mark.parametrize(("param", "terms", "matches"), CASES)
def test_yes_no_filters(client, db, param, terms, matches):
    _shop(db, **terms)
    assert len(_names(client, **{param: "true"})) == matches
    assert len(_names(client, **{param: "false"})) == 1  # only `true` filters


@pytest.mark.parametrize(
    ("product", "matches"),
    [
        ({"price_min": 30}, True),
        ({"price_min": 20, "price_max": 90}, True),
        ({"price_min": 30.5}, False),
        ({}, False),  # no price is not «cheap»
        ({"price_min": 0}, False),
        ({"price_min": 28, "price_unit": "kg"}, True),
        ({"price_min": 25, "price_unit": "100g"}, False),  # 250 for a kilo
        ({"price_min": 3, "price_unit": "100g"}, True),
        ({"price_min": 20, "is_draft": True}, False),
        ({"price_min": 20, "hidden_by_admin_at": datetime(2026, 12, 1)}, False),
    ],
)
def test_price(client, db, product, matches):
    _shop(db, products=[product])
    assert bool(_names(client, price_up_to=30)) is matches


def test_price_reads_any_product_and_only_the_two_limits(client, db):
    _shop(db, products=[{"price_min": 45}, {"price_min": 200}])
    assert _names(client, price_up_to=50) == {"מאפייה"}
    assert _names(client, price_up_to=30) == set()
    assert client.get("/producers", params={"price_up_to": 40}).status_code == 422


def _counts(client, **params):
    resp = client.get("/producers", params={"facets": "true", **params})
    assert resp.status_code == 200, resp.text
    return json.loads(resp.headers["X-Facet-Counts"])


def test_a_count_equals_the_list_the_option_opens(client, db):
    _shop(
        db,
        name="א",
        products=[{"price_min": 20, "no_allergens": True}],
        places=[["accessible_entrance"]],
        offers_delivery=True,
        delivery_nationwide=True,
        avg_rating=5,
        reviews_count=4,
    )
    _shop(db, name="ב", products=[{"price_min": 45, "allergens": ["sesame"]}])
    _shop(db, name="ג", products=[{"price_min": 25, "allergens": ["milk"]}])
    counts = _counts(client)
    for key in ("delivery_nationwide", "accessible_entrance", "well_rated"):
        assert counts[key] == len(_names(client, **{key: "true"})) == 1, key
    for limit, n in ((30, 2), (50, 3)):
        assert counts[f"price_up_to:{limit}"] == n
        assert len(_names(client, price_up_to=limit)) == n
    assert counts["allergen_free:sesame"] == 2
    assert _names(client, allergen_free="sesame") == {"א", "ג"}
    # Beside one that is on, the next one narrows: one product free of both.
    assert _counts(client, allergen_free="sesame")["allergen_free:milk"] == 1


def test_an_agent_can_ask_for_the_same(client, db):
    from tests.test_meh2109_mcp_orders import _call, _ok

    _shop(db, products=[{"price_min": 20}], avg_rating=5, reviews_count=3)
    _shop(db, name="אחר", products=[{"price_min": 80}])
    asked = {"price_up_to": 30, "well_rated": True}
    assert _ok(client, "search_businesses", asked)["total"] == 1
    assert _call(client, "search_businesses", {"price_up_to": 40})["isError"] is True
