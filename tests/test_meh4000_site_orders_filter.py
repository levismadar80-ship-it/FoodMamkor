"""MEH-4000 — the «הזמנה במהמקור» filter: businesses that take orders on the site.

`?site_orders=true` on GET /producers keeps exactly the businesses whose page
offers «הוספה» (product_order_menu.takes_orders), and every card on the list
says the same thing in `takes_site_orders`. The mirror test below is what
holds the SQL filter and the per-card answer together.

Follow-up (29/11): a business also needs one product the order menu lists
(not a draft, orderable, priced, and no alcohol unless licensed), or its
«להזמנה» would lead to a list with nothing to add.
"""

import uuid
from datetime import time, timedelta

import pytest

from app.config import settings
from app.models.catalog import Product
from app.models.product_orders import ProducerOrderSettings, ProducerOrderWindow
from app.services import product_order_menu
from app.services.product_order_menu import takes_orders
from app.utils.clock import israel_today
from tests.conftest import make_producer


@pytest.fixture
def flag_on(monkeypatch):
    monkeypatch.setattr(settings, "product_orders_enabled", True, raising=False)


@pytest.fixture
def flag_off(monkeypatch):
    monkeypatch.setattr(settings, "product_orders_enabled", False, raising=False)


def _business(  # noqa: PLR0913 — one knob per shape
    db,
    *,
    enabled,
    business_id_number="512345678",
    is_test=False,
    status="approved",
    kind="producer",
    products=({},),
    alcohol_licensed=False,
    windows=("delivery",),
):
    """`products`: one dict of Product overrides per product; the default is
    one product the order menu lists. `windows`: the fulfilment of each weekly
    window (MEH-4561: no window, no way to hand an order over)."""
    producer = make_producer(db, name=f"מאפייה {uuid.uuid4().hex[:6]}", status=status)
    producer.is_test = is_test
    producer.kind = kind
    if enabled is not None:
        db.add(
            ProducerOrderSettings(
                producer_id=producer.id,
                enabled=enabled,
                business_id_number=business_id_number,
                alcohol_licensed=alcohol_licensed,
            )
        )
        if "delivery" in windows:
            _priced_delivery(producer)
        for fulfilment in windows:
            db.add(
                ProducerOrderWindow(
                    producer_id=producer.id,
                    weekday=0,
                    start_time=time(10, 0),
                    end_time=time(12, 0),
                    fulfilment=fulfilment,
                )
            )
    for i, overrides in enumerate(products):
        fields = {"price_min": 20, **overrides}
        db.add(Product(producer_id=producer.id, name=f"לחם {i}", **fields))
    db.commit()
    return producer


def _priced_delivery(producer, fee=20):
    """MEH-3970/MEH-4561: delivery counts only when a fee can be quoted."""
    producer.offers_delivery = True
    producer.delivery_fee = fee
    producer.delivery_nationwide = True
    return producer


def _opening_soon(producer, db, days=1):
    producer.opening_date = israel_today() + timedelta(days=days)
    db.commit()
    return producer


def _shapes(db):
    """Every way a business can answer, by name."""
    return {
        "takes_orders": _business(db, enabled=True),
        "switched_off": _business(db, enabled=False),
        "never_set": _business(db, enabled=None),
        "no_business_number": _business(db, enabled=True, business_id_number=None),
        # MEH-4571: «נפתח בקרוב» — ordering on, but not open until tomorrow.
        "opening_soon": _opening_soon(_business(db, enabled=True), db),
        # …and the opening day itself is open.
        "opens_today": _opening_soon(_business(db, enabled=True), db, days=0),
    }


def _ids(res):
    assert res.status_code == 200, res.text
    return {row["id"] for row in res.json()}


def test_the_filter_keeps_only_the_business_that_takes_orders(client, db, flag_on):
    shapes = _shapes(db)
    got = _ids(client.get("/producers", params={"site_orders": "true"}))
    assert got == {str(shapes["takes_orders"].id), str(shapes["opens_today"].id)}


def test_the_filter_and_the_card_flag_agree_for_every_shape(client, db, flag_on):
    shapes = _shapes(db)
    filtered = _ids(client.get("/producers", params={"site_orders": "true"}))
    listing = client.get("/producers").json()
    flags = {row["id"]: row["takes_site_orders"] for row in listing}
    for name, producer in shapes.items():
        pid = str(producer.id)
        assert flags[pid] == (pid in filtered), name


def test_the_card_flag_equals_the_business_page_answer(client, db, flag_on):
    shapes = _shapes(db)
    listing = {row["id"]: row for row in client.get("/producers").json()}
    for name, producer in shapes.items():
        page = client.get(f"/producers/{producer.id}").json()
        assert (
            listing[str(producer.id)]["takes_site_orders"] == page["takes_site_orders"]
        ), name


def test_x_total_count_counts_the_filtered_rows(client, db, flag_on):
    _shapes(db)
    _business(db, enabled=True)
    res = client.get("/producers", params={"site_orders": "true"})
    # takes_orders + opens_today (MEH-4571) + the one above.
    assert res.headers["X-Total-Count"] == "3"
    assert len(res.json()) == 3


def test_a_test_business_is_never_in_the_filter(client, db, flag_on):
    hidden = _business(db, enabled=True, is_test=True)
    shown = _business(db, enabled=True)
    got = _ids(client.get("/producers", params={"site_orders": "true"}))
    assert str(shown.id) in got
    assert str(hidden.id) not in got


def test_a_business_not_public_on_the_site_is_never_in_the_filter(client, db, flag_on):
    """Pending and organizer rows with ordering switched on: the SQL filter and
    takes_orders must both say no (they are not on the public listing)."""
    shown = _business(db, enabled=True)
    hidden = {
        "pending": _business(db, enabled=True, status="pending"),
        "organizer": _business(db, enabled=True, kind="organizer"),
    }
    got = _ids(client.get("/producers", params={"site_orders": "true"}))
    assert str(shown.id) in got
    for name, producer in hidden.items():
        row = db.query(ProducerOrderSettings).filter_by(producer_id=producer.id).one()
        assert not takes_orders(producer, row), name
        assert str(producer.id) not in got, name


def test_with_the_site_flag_off_nothing_matches_and_no_card_says_yes(
    client, db, flag_off
):
    _shapes(db)
    assert _ids(client.get("/producers", params={"site_orders": "true"})) == set()
    assert all(not row["takes_site_orders"] for row in client.get("/producers").json())


def test_without_the_param_the_listing_is_unfiltered(client, db, flag_on):
    shapes = _shapes(db)
    got = _ids(client.get("/producers"))
    assert {str(p.id) for p in shapes.values()} <= got


def test_the_filter_is_anded_with_another_filter(client, db, flag_on):
    takes = _business(db, enabled=True)
    takes.city = "חיפה"
    other = _business(db, enabled=True)
    other.city = "אילת"
    db.commit()
    got = _ids(client.get("/producers", params={"site_orders": "true", "city": "חיפה"}))
    assert got == {str(takes.id)}


# --- Follow-up (29/11): only a business with a product on its order menu ---

NOT_ON_THE_MENU = {
    "draft_only": {"is_draft": True},
    "not_orderable": {"is_orderable": False},
    "no_price": {"price_min": None},
    "alcohol_unlicensed": {"contains_alcohol": True},
}


def _menu_shapes(db):
    """Ordering is on for every row; only the products differ."""
    shapes = {
        name: _business(db, enabled=True, products=(overrides,))
        for name, overrides in NOT_ON_THE_MENU.items()
    }
    shapes["no_products"] = _business(db, enabled=True, products=())
    shapes["one_on_the_menu"] = _business(db, enabled=True)
    shapes["many_one_on_the_menu"] = _business(
        db, enabled=True, products=({"is_draft": True}, {"price_min": None}, {})
    )
    shapes["alcohol_licensed"] = _business(
        db, enabled=True, products=({"contains_alcohol": True},), alcohol_licensed=True
    )
    return shapes


ON_THE_MENU = {"one_on_the_menu", "many_one_on_the_menu", "alcohol_licensed"}


def test_the_filter_needs_a_product_on_the_order_menu(client, db, flag_on):
    shapes = _menu_shapes(db)
    got = _ids(client.get("/producers", params={"site_orders": "true"}))
    for name, producer in shapes.items():
        assert (str(producer.id) in got) == (name in ON_THE_MENU), name


def test_card_filter_and_page_agree_on_every_menu_shape(client, db, flag_on):
    shapes = _menu_shapes(db)
    filtered = _ids(client.get("/producers", params={"site_orders": "true"}))
    listing = {row["id"]: row for row in client.get("/producers").json()}
    for name, producer in shapes.items():
        pid = str(producer.id)
        page = client.get(f"/producers/{pid}").json()
        assert listing[pid]["takes_site_orders"] == (pid in filtered), name
        assert page["takes_site_orders"] == (pid in filtered), name
        # The chat (routers/chat.py) says «אפשר להזמין באתר» from this answer.
        chat = product_order_menu.takes_site_orders(db, producer)
        assert chat == (pid in filtered), name


def test_the_order_menu_still_answers_with_no_product_on_it(client, db, flag_on):
    """The menu route keeps takes_orders alone: ordering on, nothing to list
    is an empty menu, not a 404."""
    producer = _business(db, enabled=True, products=({"is_draft": True},))
    res = client.get(f"/producers/{producer.id}/order-menu")
    assert res.status_code == 200, res.text
    assert res.json()["products"] == []


def test_favorites_cards_carry_the_site_orders_answer(client, db, flag_on):
    """MEH-4222: /favorites renders the same ProducerCard, whose green
    «הזמנה במהמקור» line reads `takes_site_orders`; the favorites payload must
    carry it like GET /producers does (review finding)."""
    from tests.conftest import auth_header, make_user

    taker = _business(db, enabled=True)
    other = _business(db, enabled=False)
    user = make_user(db)
    headers = auth_header(user)
    for p in (taker, other):
        assert (
            client.post(f"/users/me/favorites/{p.id}", headers=headers).status_code
            == 201
        )
    rows = client.get("/users/me/favorites", headers=headers).json()
    answer = {r["producer"]["id"]: r["producer"]["takes_site_orders"] for r in rows}
    assert answer == {str(taker.id): True, str(other.id): False}


# --- MEH-4561 / MEH-4261: only a business with a way to hand an order over ---


def _pickup_point(db, producer, kind="pickup"):
    from app.models.catalog import ProducerLocation

    db.add(
        ProducerLocation(
            producer_id=producer.id, kind=kind, label="צרכניית כרמל", city="חיפה"
        )
    )
    db.commit()
    return producer


def _with_main_address(db, producer):
    from tests.conftest import add_main_address

    add_main_address(db, producer)
    return producer


def _settings(db, producer, **fields):
    row = db.query(ProducerOrderSettings).filter_by(producer_id=producer.id).one()
    for key, value in fields.items():
        setattr(row, key, value)
    db.commit()
    return producer


def _no_fee(db, producer):
    producer.delivery_fee = None
    db.commit()
    return producer


def _handover_shapes(db):
    """Ordering on, a business number, a product on the menu for every row;
    only the way to hand an order over differs."""

    def business(windows=()):
        return _business(db, enabled=True, windows=windows)

    return {
        # Out: nothing set, pickup with nowhere to pick up from, or delivery
        # hours with no fee to charge (the menu offers no delivery slot).
        "no_windows": business(),
        "pickup_with_no_place": business(("pickup",)),
        "day_mode_with_no_place": _settings(db, business(), time_mode="day"),
        "delivery_with_no_fee": _no_fee(db, business(("delivery",))),
        # In: each way to hand over on its own.
        "delivery_window": business(("delivery",)),
        "pickup_at_the_main_address": _with_main_address(db, business(("pickup",))),
        "pickup_at_a_point": _pickup_point(db, business(("pickup",))),
        "pickup_at_a_market_stall": _pickup_point(
            db, business(("pickup",)), kind="market_stand"
        ),
        "day_mode_at_a_point": _settings(
            db, _pickup_point(db, business()), time_mode="day"
        ),
        "personal_requests_only": _settings(db, business(), custom_requests=True),
        "both_kinds": business(("pickup", "delivery")),
    }


HANDS_OVER = {
    "delivery_window",
    "pickup_at_the_main_address",
    "pickup_at_a_point",
    "pickup_at_a_market_stall",
    "day_mode_at_a_point",
    "personal_requests_only",
    "both_kinds",
}


def test_the_filter_needs_a_way_to_hand_the_order_over(client, db, flag_on):
    shapes = _handover_shapes(db)
    got = _ids(client.get("/producers", params={"site_orders": "true"}))
    for name, producer in shapes.items():
        assert (str(producer.id) in got) == (name in HANDS_OVER), name


def test_card_filter_page_and_chat_agree_on_every_handover_shape(
    client, db, flag_on
):
    shapes = _handover_shapes(db)
    filtered = _ids(client.get("/producers", params={"site_orders": "true"}))
    listing = {row["id"]: row for row in client.get("/producers").json()}
    for name, producer in shapes.items():
        pid = str(producer.id)
        page = client.get(f"/producers/{pid}").json()
        assert listing[pid]["takes_site_orders"] == (pid in filtered), name
        # MEH-4261: «להזמנה» and «הזמנה מראש» both read this answer
        # (OrderBar.takesSiteOrdersFirst).
        assert page["takes_site_orders"] == (pid in filtered), name
        assert product_order_menu.takes_site_orders(db, producer) == (
            pid in filtered
        ), name


def test_a_business_with_no_hours_still_has_its_order_menu(client, db, flag_on):
    """The menu route keeps takes_orders alone: the owner's preview and the
    assistant read an empty week as «no open time», not a 404."""
    producer = _business(db, enabled=True, windows=())
    res = client.get(f"/producers/{producer.id}/order-menu")
    assert res.status_code == 200, res.text
    assert res.json()["slots"] == []


def test_pickup_hours_with_nowhere_to_pick_up_offer_no_pickup_time(
    client, db, flag_on
):
    """MEH-4561 part 2: a pickup slot with no point is picked up at the main
    address; with none, the menu offers no pickup time and tells the owner's
    preview why (pickup_needs_place). A pickup point or the address brings
    the times back."""
    bare = _business(db, enabled=True, windows=("pickup",))
    home = _with_main_address(db, _business(db, enabled=True, windows=("pickup",)))
    point = _pickup_point(db, _business(db, enabled=True, windows=("pickup",)))

    def offered(producer):
        res = client.get(f"/producers/{producer.id}/order-menu")
        assert res.status_code == 200, res.text
        menu = res.json()
        return {s["fulfilment"] for s in menu["slots"]}, menu["pickup_needs_place"]

    assert offered(bare) == (set(), True)
    assert offered(home) == ({"pickup"}, False)
    assert offered(point) == ({"pickup"}, False)


def test_a_card_carries_the_minimum_of_an_order_on_the_site(client, db, flag_on):
    taking = _business(db, enabled=True)
    settings = db.query(ProducerOrderSettings).filter_by(producer_id=taking.id).one()
    settings.min_order_agorot = 15000
    db.commit()
    rows = {r["id"]: r for r in client.get("/producers").json()}
    assert rows[str(taking.id)]["takes_site_orders"] is True
    assert rows[str(taking.id)]["site_order_minimum_agorot"] == 15000
