"""
Module:   test_meh4467_private_pickup_address
Purpose:  A home business's private pickup address reaches only the buyer of
          a pickup order that a person at the business confirmed, at a point
          that is still approximate. Everything else (pending, auto-confirmed,
          called off, delivery, an exact point, another business's point, a
          removed point, the public payload, the owner preview, the customer
          AI tool) keeps what it showed before.
Related:  backend/app/services/product_order_views.py (private_address),
          backend/app/services/product_order_views.py (_BuyerFacts.pickup_row)
History:  MEH-4467 (Sapir's card 02/01/2027 11:15 IL)
"""

import pytest

from app.models.catalog import ProducerLocation
from app.models.product_orders import ProductOrderEvent
from app.services import product_order_views as views
from app.services.mcp_customer_orders import _order_out as mcp_order_out
from tests.conftest import auth_header
from tests.test_meh3263_order_route import Shop
from tests.test_meh3296_order_notifications import due_order

SECRET = "רחוב הסוד 7, דירה 3"
# What the buyer reads: it replaces the town, so the town is in it.
SHOWN = f"{SECRET}, רחובות"


def _home(db, shop, precision="approximate", private=SECRET):
    db.query(ProducerLocation).filter_by(producer_id=shop.producer.id).delete()
    loc = ProducerLocation(
        producer_id=shop.producer.id,
        kind="branch",
        is_primary=True,
        address="הרצל 12",
        city="רחובות",
        location_precision=precision,
        private_pickup_address=private,
    )
    db.add(loc)
    db.commit()
    return loc


def _event(db, order, before, after, actor):
    db.add(
        ProductOrderEvent(
            order_id=order.id, from_status=before, to_status=after, actor=actor
        )
    )
    db.commit()


def _confirmed_by(db, order, actor):
    _event(db, order, "pending", "confirmed", actor)


def _view(db, order):
    db.expire_all()
    return views.buyer_view(db, order)


def _order(db, status="confirmed", actor="business", **over):
    shop = Shop(db, home=False)
    loc = _home(
        db, shop, **{k: over.pop(k) for k in ("precision", "private") if k in over}
    )
    order = due_order(db, shop, status, **over)
    if actor:
        _confirmed_by(db, order, actor)
    return shop, loc, order


@pytest.mark.parametrize("status", ["confirmed", "ready"])
@pytest.mark.parametrize("actor", ["business", "admin"])
def test_a_buyer_the_business_confirmed_gets_the_address(db, status, actor):
    _, _, order = _order(db, status, actor)
    view = _view(db, order)
    assert view["pickup_private_address"] == SHOWN
    # The public line stays the town: the address is its own field.
    assert view["pickup_address"] == "רחובות"
    assert views.order_private_pickup_address(db, order) == SHOWN


def test_a_town_she_wrote_herself_is_not_said_twice(db):
    _, _, order = _order(db, private=SHOWN)
    assert _view(db, order)["pickup_private_address"] == SHOWN


def test_an_order_confirmed_automatically_does_not_get_it(db):
    _, _, order = _order(db, "confirmed", "system")
    assert _view(db, order)["pickup_private_address"] is None
    assert views.order_private_pickup_address(db, order) is None


@pytest.mark.parametrize(
    "status",
    [
        "pending",
        "change_proposed",
        "declined",
        "cancelled",
        "expired",
        "no_show",
        "handed",
    ],
)
def test_an_order_that_is_not_accepted_does_not_get_it(db, status):
    _, _, order = _order(db, status, "business")
    assert _view(db, order)["pickup_private_address"] is None


def test_a_delivery_does_not_get_it(db):
    _, _, order = _order(db, "confirmed", "business", fulfilment="delivery")
    assert _view(db, order)["pickup_private_address"] is None


def test_an_exact_point_adds_nothing_private(db):
    _, _, order = _order(db, "confirmed", "business", precision="exact")
    view = _view(db, order)
    assert view["pickup_private_address"] is None
    assert SECRET not in str(view)


def test_an_empty_field_leaves_the_buyer_with_what_she_had(db):
    _, _, order = _order(db, "confirmed", "business", private="   ")
    view = _view(db, order)
    assert view["pickup_private_address"] is None
    assert view["pickup_address"] == "רחובות"


def test_a_removed_point_reveals_nothing(db):
    _, _, order = _order(db, "confirmed", "business")
    order.place_label = "נקודה שנמחקה, רחובות"
    order.pickup_location_id = None
    db.commit()
    assert _view(db, order)["pickup_private_address"] is None


def test_another_businesss_point_reveals_nothing(db):
    _, _, order = _order(db, "confirmed", "business")
    other = Shop(db, home=False)
    point = ProducerLocation(
        producer_id=other.producer.id,
        kind="pickup",
        city="חיפה",
        location_precision="approximate",
        private_pickup_address="שדרות הזר 9",
    )
    db.add(point)
    db.commit()
    order.pickup_location_id = point.id
    db.commit()
    # Her own primary answers, as for the note (pickup_row); never the other's.
    assert _view(db, order)["pickup_private_address"] == SHOWN


def test_the_address_stays_off_every_other_surface(client, db):
    shop, _, order = _order(db, "confirmed", "business")
    # The owner's «מה הלקוחות מקבלים» preview and the town line.
    assert views.primary_pickup_address(db, shop.producer.id) == "רחובות"
    assert views.pickup_address(db, order) == "רחובות"
    # The public business payload.
    res = client.get(f"/producers/{shop.producer.id}")
    assert res.status_code == 200, res.text
    assert SECRET not in res.text
    # The customer's AI tool.
    assert SECRET not in str(mcp_order_out(db, order, _view(db, order)))


def test_the_owner_writes_and_clears_it(client, db):
    shop = Shop(db, home=False)
    loc = _home(db, shop, private=None)
    url = f"/producers/me/locations/{loc.id}"
    head = auth_header(shop.owner)
    res = client.put(
        url, json={"private_pickup_address": f"  {SECRET}  "}, headers=head
    )
    assert res.status_code == 200, res.text
    assert res.json()["private_pickup_address"] == SECRET
    res = client.put(url, json={"private_pickup_address": ""}, headers=head)
    assert res.status_code == 200, res.text
    assert res.json()["private_pickup_address"] is None


def test_the_order_page_route_carries_it(client, db, monkeypatch):
    """The response model would drop a key it does not declare."""
    from app.config import settings
    from app.services.product_order_create import status_token_for, token_hash

    monkeypatch.setattr(settings, "product_orders_enabled", True, raising=False)
    _, _, order = _order(db, "confirmed", "business")
    token = status_token_for(str(order.idempotency_key))
    order.status_token_hash = token_hash(token)
    db.commit()
    res = client.post("/product-orders/status", json={"token": token})
    assert res.status_code == 200, res.text
    assert res.json()["pickup_private_address"] == SHOWN
    assert res.json()["pickup_address"] == "רחובות"


def _dispatch(db, monkeypatch, kind, channel, actor, private=SECRET):
    from app.services import product_order_outbox as outbox
    from tests.conftest import make_user
    from tests.test_meh3296_order_notifications import Wire, outcome_of, owe_now

    wire = Wire(monkeypatch)
    shop = Shop(db, home=False)
    _home(db, shop, private=private)
    buyer = make_user(db, email=f"{kind}-{channel}-4467@example.com")
    status = "ready" if kind.startswith("ready") else "confirmed"
    order = due_order(db, shop, status, user_id=buyer.id, fulfilment="pickup")
    if actor:
        _confirmed_by(db, order, actor)
    row = owe_now(db, order, kind, channel)
    outbox.dispatch_due(db)
    assert outcome_of(db, row) == ("sent", None, 0)
    return wire


@pytest.mark.parametrize("kind", ["confirmed", "ready_email"])
def test_the_email_names_the_address_in_place_of_the_town(db, monkeypatch, kind):
    wire = _dispatch(db, monkeypatch, kind, "email", "business")
    ((_, _, body, _),) = wire.mail
    assert f"\nכתובת לאיסוף: {SHOWN}\n" in body


def test_an_automatic_confirmation_email_keeps_the_town(db, monkeypatch):
    wire = _dispatch(db, monkeypatch, "confirmed", "email", "system")
    ((_, _, body, _),) = wire.mail
    assert "\nכתובת לאיסוף: רחובות\n" in body
    assert SECRET not in body


def test_the_whatsapp_keeps_the_town(db, monkeypatch):
    wire = _dispatch(db, monkeypatch, "confirmed", "whatsapp", "business")
    ((_, template, _),) = wire.wa
    assert SECRET not in str(template)


# An order confirmed automatically, then touched by the business in a way that
# is not a yes to the order: a corrected item or «late» is logged from a status
# to the same one, and a reopened no-show returns to where it was.
@pytest.mark.parametrize(
    "moves",
    [
        [("confirmed", "confirmed")],
        [("confirmed", "no_show"), ("no_show", "confirmed")],
    ],
)
def test_touching_an_automatic_order_is_not_confirming_it(db, moves):
    _, _, order = _order(db, "confirmed", "system")
    for before, after in moves:
        _event(db, order, before, after, "business")
    assert _view(db, order)["pickup_private_address"] is None


def test_ready_marked_by_the_business_reveals_an_automatic_order(db):
    _, _, order = _order(db, "ready", "system")
    _event(db, order, "confirmed", "ready", "business")
    assert _view(db, order)["pickup_private_address"] == SHOWN


def test_a_proposal_she_sent_and_the_buyer_accepted_is_a_yes(db):
    _, _, order = _order(db, "confirmed", None)
    _event(db, order, "pending", "change_proposed", "business")
    _event(db, order, "change_proposed", "confirmed", "customer")
    assert _view(db, order)["pickup_private_address"] == SHOWN


def test_a_link_in_the_address_does_not_reach_the_email(db, monkeypatch):
    wire = _dispatch(
        db, monkeypatch, "confirmed", "email", "business", f"{SECRET} https://x.co/a"
    )
    ((_, _, body, _),) = wire.mail
    assert f"\nכתובת לאיסוף: {SHOWN}\n" in body
    assert "x.co" not in body


@pytest.mark.parametrize(
    ("body", "kept"),
    [
        ({"city": "חיפה"}, None),
        ({"city": "חיפה", "private_pickup_address": SECRET}, SECRET),
        ({"city": "רחובות", "phone": "0501234567"}, SECRET),
    ],
)
def test_a_new_town_drops_the_old_private_street(client, db, body, kept):
    """Unless the same save says the street: «old street, new town» is a lie."""
    shop = Shop(db, home=False)
    loc = _home(db, shop)
    url = f"/producers/me/locations/{loc.id}"
    res = client.put(url, json=body, headers=auth_header(shop.owner))
    assert res.status_code == 200, res.text
    assert res.json()["private_pickup_address"] == kept


@pytest.mark.parametrize("with_point", [False, True])
def test_an_admins_new_town_drops_it_too(client, db, with_point):
    from tests.conftest import make_user

    shop = Shop(db, home=False)
    loc = _home(db, shop)
    shop.producer.city = "רחובות"
    db.commit()
    body = {"city": "חיפה"} | ({"lat": 32.8, "lng": 34.98} if with_point else {})
    admin = make_user(db, email="admin-4467@example.com", role="admin")
    res = client.put(
        f"/admin/producers/{shop.producer.id}", json=body, headers=auth_header(admin)
    )
    assert res.status_code == 200, res.text
    db.expire_all()
    assert (loc.city, loc.private_pickup_address) == ("חיפה", None)


def _spot(address="הרצל 12", private="", exact=False, town="רחובות"):
    from app.services.address_line import address_line
    from app.services.order_places import Spot

    return Spot(address_line(address, town), town, exact, private)


@pytest.mark.parametrize(
    ("was", "now", "told"),
    [
        (_spot(private=SECRET), _spot(private="האלון 3"), True),
        (_spot(private=SECRET), _spot(private=SECRET), False),
        # Writing it for the first time, or taking it off, moves nobody.
        (_spot(), _spot(private=SECRET), False),
        (_spot(private=SECRET), _spot(), False),
        (_spot(address=""), _spot(address="", private=SECRET), False),
        # From «everyone» to «only buyers I confirmed», the street moved fields.
        (_spot(exact=True), _spot(address="", private="הרצל 12"), False),
        # An exact point that really moved, as before.
        (_spot(exact=True), _spot(address="האלון 3", exact=True), True),
    ],
)
def test_a_waiting_buyer_is_told_when_the_private_place_moved(was, now, told):
    from app.services.order_places import _spot_news

    news = _spot_news(was, now)
    assert bool(news) is told
    assert SECRET not in news
    assert ("האלון" in news) is (told and now.exact)


def test_the_spots_carry_the_private_address_of_an_area_point_only(db):
    from app.services.order_places import pickup_spots

    shop = Shop(db, home=False)
    _home(db, shop)
    assert pickup_spots(db, shop.producer.id)[None].private == SECRET
    _home(db, shop, precision="exact")
    assert pickup_spots(db, shop.producer.id)[None].private == ""
