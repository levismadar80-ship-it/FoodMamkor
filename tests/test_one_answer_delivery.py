"""MEH-4821: delivery terms and allergens, asked of every place that says them.

Each of these facts has two homes: a total for free delivery is in the business's
own terms and in its offer, a minimum is in its delivery terms and in its order
settings, a product's allergens are «מכיל» and «עלול להכיל». A place that read one
home gave a different answer from a place that read the other.
"""

from datetime import timedelta

import pytest

from app.models.catalog import DeliveryArea, ProducerOffer
from app.services import chat_business_context as chat
from app.services import mcp_activities, mcp_directory
from app.services.product_lead_days import site_order_page
from app.services.product_order_menu import takes_site_orders
from app.utils.clock import israel_today
from tests import test_meh3263_order_route as route
from tests.conftest import auth_header
from tests.test_meh3263_order_route import Shop
from tests.test_meh4421_rescue_single_item import _post, _product, _public
from tests.test_rescue import rescue_on, shop  # noqa: F401

flag_on = route.flag_on
CITY = "חדרה"
FEE = 30


def _shop(
    db,
    *,
    offer=None,
    days_left=10,
    own=None,
    area=None,
    minimum=None,
    area_min=None,
    **row,
):
    s = Shop(db, **row)
    p = s.producer
    p.status, p.slug = "approved", "one-answer"
    p.offers_delivery, p.delivery_fee = True, FEE
    p.free_delivery_above, p.delivery_min_order = own, minimum
    db.add(
        DeliveryArea(
            producer_id=p.id,
            city=CITY,
            delivery_fee=FEE,
            free_delivery_above=area,
            min_order=area_min,
        )
    )
    if offer is not None:
        terms = {
            "offer_type": "free_delivery_above",
            "threshold_unit": "ils",
            "expires_at": israel_today() + timedelta(days=days_left),
        }
        db.add(ProducerOffer(producer_id=p.id, **(terms | offer)))
    db.commit()
    db.refresh(p)
    return s


def _amount(text):
    """«100 ₪» as the assistant is told it."""
    return None if text is None else int(float(str(text).split()[0].replace(",", "")))


def _chat_delivery(db, producer):
    takes = takes_site_orders(db, producer)
    extra = site_order_page(db, producer.id) if takes else {}
    return chat.facts(producer, CITY, takes_site_orders=takes, **extra)["delivery"]


def _places(client, db, s):
    """(fee, free from, minimum) for the city, in every place that states them."""
    card = next(
        row for row in client.get("/producers").json() if row["id"] == str(s.id)
    )
    page = client.get("/producers/by-slug/one-answer").json()
    agent = mcp_directory.get_business(db, {"slug": "one-answer"})["delivery"]
    told = _chat_delivery(db, s.producer)
    out = {}
    for name, body in {"card": card, "page": page}.items():
        area = body["delivery_areas"][0]
        fee = area["delivery_fee"]
        out[name] = (
            body["delivery_fee"] if fee is None else fee,
            area.get("free_delivery_above") or body["free_delivery_above"],
            area.get("min_order") or body["delivery_min_order"],
        )
    city = agent["area_details"][0]
    out["outside assistants"] = tuple(
        city.get(key) if city.get(key) is not None else agent.get(key)
        for key in ("fee", "free_above", "min_order")
    )
    asked = told["areas"][0]
    out["our assistant"] = tuple(
        _amount(asked.get(key) or told.get(key))
        for key in ("fee", "free_above", "min_order")
    )
    return out


def _quote(client, s, qty, fulfilment="delivery"):
    return client.post(
        "/product-orders/quote",
        json={
            "producer_id": str(s.id),
            "items": [{"product_id": str(s.bread.id), "qty": qty}],
            "fulfilment": fulfilment,
            "delivery_city": CITY,
        },
    )


FREE_FROM = [
    ("an offer of its own", {"offer": {"threshold_value": 100}}, 100),
    ("the lower of the two", {"offer": {"threshold_value": 100}, "own": 200}, 100),
    (
        "the business's own is lower",
        {"offer": {"threshold_value": 200}, "own": 100},
        100,
    ),
    (
        "lower than the city's own",
        {"offer": {"threshold_value": 100}, "area": 250},
        100,
    ),
    (
        "a total counted in units",
        {"offer": {"threshold_value": 3, "threshold_unit": "units"}},
        None,
    ),
    (
        "words with no total",
        {"offer": {"threshold_unit": None, "headline": "לחברי מועדון"}},
        None,
    ),
    (
        "an offer that ended",
        {"offer": {"threshold_value": 100}, "days_left": -1},
        None,
    ),
    (
        "another kind of offer",
        {"offer": {"offer_type": "gift_above", "threshold_value": 100}},
        None,
    ),
]


@pytest.mark.parametrize(
    ("terms", "want"), [c[1:] for c in FREE_FROM], ids=[c[0] for c in FREE_FROM]
)
def test_free_delivery_from_a_total_in_every_place(client, db, flag_on, terms, want):
    s = _shop(db, **terms)
    for place, (fee, free_from, _minimum) in _places(client, db, s).items():
        assert (fee, free_from) == (FEE, want), place
    listed = client.get("/producers", params={"free_delivery": True}).json()
    assert bool(listed) == (want is not None)
    # Bread is 28 ₪: 3 come to 84, 10 to 280.
    small, big = _quote(client, s, 3).json(), _quote(client, s, 10).json()
    assert small["delivery_fee_agorot"] == FEE * 100
    assert big["delivery_fee_agorot"] == (0 if want else FEE * 100)
    assert big["free_above_agorot"] == (want * 100 if want else None)


def test_an_offer_with_no_total_frees_every_delivery(client, db, flag_on):
    s = _shop(db, offer={"threshold_unit": None}, own=200)
    for place, (fee, free_from, _minimum) in _places(client, db, s).items():
        assert (fee, free_from) == (0, None), place
    assert client.get("/producers", params={"free_delivery": True}).json()
    quote = _quote(client, s, 1).json()
    assert (quote["delivery_fee_agorot"], quote["free_above_agorot"]) == (0, None)


def test_an_offer_with_no_total_waives_only_a_fee_that_was_stated(client, db, flag_on):
    s = _shop(db, offer={"threshold_unit": None})
    s.producer.delivery_fee = None
    s.producer.delivery_areas[0].delivery_fee = None
    db.commit()
    assert _quote(client, s, 10).status_code == 409
    assert client.get("/producers", params={"free_delivery": True}).json() == []


@pytest.mark.parametrize(("value", "small_fee"), [(100, 4000), (None, 0)])
def test_the_offer_covers_a_parcel_too(client, db, flag_on, value, small_fee):
    s = _shop(
        db,
        offer={"threshold_value": value, "threshold_unit": value and "ils"},
        shipping_enabled=True,
        shipping_fee_agorot=4000,
        shipping_transit_days=3,
    )
    s.bread.ships = True
    db.commit()
    menu = client.get(f"/producers/{s.id}/order-menu").json()["shipping"]
    assert menu["fee_agorot"] == small_fee
    assert menu["free_above_agorot"] == (value * 100 if value else None)
    small, big = _quote(client, s, 3, "shipping"), _quote(client, s, 10, "shipping")
    assert small.json()["delivery_fee_agorot"] == small_fee
    assert big.json()["delivery_fee_agorot"] == 0


@pytest.mark.parametrize(
    ("minimum", "area_min", "site", "want"),
    [
        (50, None, 15000, 150),
        (200, None, 15000, 200),
        (50, 80, 15000, 150),
        (50, 180, 15000, 180),
        (None, None, 15000, 150),
        (50, None, None, 50),
        (None, None, 15050, 151),
        (None, None, None, None),
    ],
)
def test_the_least_an_order_may_come_to_in_every_place(
    client, db, flag_on, minimum, area_min, site, want
):
    s = _shop(db, minimum=minimum, area_min=area_min, min_order_agorot=site)
    for place, (_fee, _free, told) in _places(client, db, s).items():
        assert told == want, place
    for qty in (1, 3, 6, 10):
        refused = _quote(client, s, qty).status_code != 200
        assert refused == (want is not None and qty * 28 < want), qty


def test_the_owner_still_edits_what_she_wrote(client, db, flag_on):
    s = _shop(
        db,
        offer={"threshold_value": 100},
        own=200,
        minimum=50,
        min_order_agorot=15000,
    )
    mine = client.get("/producers/me", headers=auth_header(s.owner)).json()
    assert mine["free_delivery_above"] == 200
    assert mine["delivery_min_order"] == 50


@pytest.mark.parametrize(
    "declared",
    [
        {"allergens": ["gluten"], "may_contain": ["peanuts", "sesame"]},
        {"allergens": None, "may_contain": ["peanuts"]},
        {"allergens": ["gluten"], "gluten_detail": "כוסמין"},
        {"no_allergens": True},
        {},
    ],
    ids=["both", "only may contain", "its own words", "none of them", "nothing said"],
)
def test_a_single_item_says_all_its_product_declares(
    client,
    db,
    shop,  # noqa: F811
    rescue_on,  # noqa: F811
    declared,
):
    item = _product(db, shop["producer"], **declared)
    sent = _post(client, shop, product_id=str(item.id), qty_total=3, price_agorot=2000)
    assert sent.status_code == 201, sent.text
    want = {
        "allergens": declared.get("allergens"),
        "may_contain": declared.get("may_contain"),
        "gluten_detail": declared.get("gluten_detail"),
        "no_allergens": declared.get("no_allergens", False),
    }
    row = _public(client)[0]
    page = client.get(f"/rescue/offers/{row['id']}").json()
    for place in (row, page):
        assert {key: place[key] or want[key] for key in want} == want
        assert (place["may_contain"] or None) == want["may_contain"]
    agent = mcp_activities.HANDLERS["search_rescue_bags"](db, {})["results"][0]
    assert (agent.get("may_contain") or None) == want["may_contain"]
    if want["no_allergens"]:
        assert agent["allergens"] == []
    else:
        assert (agent.get("allergens") or None) == want["allergens"]
