"""MEH-4232 — a private link to ONE list of orders.

The owner picks a list on the day sheet (one day, one pickup place or one
delivery zone), makes a link and sends it. Whoever opens it, without an
account, sees that list only: a pickup host the first name, the code and the
items; a driver the name, the phone and the address. It dies 24 hours after
the last handover, or when the owner stops it.
"""

from datetime import datetime, time, timedelta

import pytest

from app.models.catalog import ProducerLocation
from app.models.order_handover_links import OrderHandoverLink
from app.models.product_orders import ProductOrderItem
from app.services import order_places
from app.services.one_time_secret import token_hash
from app.services.retention_purge import run_purge
from app.utils.clock import ISRAEL_TZ, israel_today, utc_now
from tests import test_meh3263_order_route as route
from tests._test_meh3263_order_route__common import PHONE_STORED, Shop, stored_order

flag_on = route.flag_on

ME = "/producers/me/orders/handover-link"
OPEN = "/product-orders/handover-list"
DAY = israel_today() + timedelta(days=2)


def _at(hour, day=DAY):
    return datetime.combine(day, time(hour), tzinfo=ISRAEL_TZ)


def _order(db, shop, hour=10, day=DAY, status="confirmed", **over):
    fields = {
        "slot_start": _at(hour, day),
        "slot_end": _at(hour + 1, day),
        "place_label": "קיבוץ הגושרים",
        "pickup_code": None,
    }
    fields.update(over)
    order = stored_order(db, shop, status, **fields)
    db.add(
        ProductOrderItem(
            order_id=order.id,
            name="חלה",
            unit_price_agorot=2800,
            qty=2,
            note="בלי שומשום, אלרגיה",
        )
    )
    db.commit()
    return order


def _list(place="קיבוץ הגושרים", kind="pickup", day=DAY):
    return {"day": str(day), "fulfilment": kind, "place": place}


def _make(client, shop, **which):
    res = client.post(ME, json=_list(**which), headers=shop.headers)
    assert res.status_code == 200, res.text
    return res.json()["url"].split("#t=")[1]


def _open(client, raw):
    return client.post(OPEN, json={"token": raw})


def _delivery(db, shop, **over):
    fields = {
        "fulfilment": "delivery",
        "place_label": "גליל עליון",
        "delivery_city": "חיפה",
        "delivery_address": "הרצל 5",
        "delivery_fee_agorot": 2000,
    }
    fields.update(over)
    return _order(db, shop, **fields)


# --- what each reader sees ------------------------------------------------------


def test_a_pickup_host_sees_first_name_code_and_items_only(client, db, flag_on):
    shop = Shop(db)
    _order(
        db,
        shop,
        customer_name="שירן לוי",
        pickup_code="4821",
        note="שאלה פרטית",
        owner_note="לקוחה ותיקה",
        delivery_address="רחוב סודי 9",
    )
    res = _open(client, _make(client, shop))
    assert res.status_code == 200, res.text
    assert "no-store" in res.headers["Cache-Control"]
    body = res.json()
    assert body["business_name"] == shop.producer.name
    assert body["place_label"] == "קיבוץ הגושרים"
    (order,) = body["orders"]
    assert order["customer_name"] == "שירן"
    assert order["pickup_code"] == "4821"
    assert (order["items"][0]["name"], order["items"][0]["qty"]) == ("חלה", 2)
    assert order["collect_agorot"] == 5600
    for private in ("לוי", PHONE_STORED, "פרטית", "ותיקה", "סודי", "אלרגיה"):
        assert private not in res.text, private


def test_a_driver_sees_name_phone_and_address_but_no_notes(client, db, flag_on):
    shop = Shop(db)
    _delivery(db, shop, note="שאלה פרטית", owner_note="לקוחה ותיקה", pickup_code="4821")
    res = _open(client, _make(client, shop, place="גליל עליון", kind="delivery"))
    (order,) = res.json()["orders"]
    assert order["customer_name"] == "דנה לוי"
    assert order["customer_phone"] == PHONE_STORED
    assert (order["delivery_address"], order["delivery_city"]) == ("הרצל 5", "חיפה")
    assert order["collect_agorot"] == 7600  # the goods and the delivery fee
    # Sapir 27/12: the buyer is told to give the code to whoever brings the
    # order, so the driver can check it.
    assert order["pickup_code"] == "4821"
    for private in ("פרטית", "ותיקה", "אלרגיה"):
        assert private not in res.text, private


def test_a_paid_order_asks_for_nothing_and_a_deposit_is_taken_off(client, db, flag_on):
    from app.models.product_order_payments import ProductOrderPayment

    shop = Shop(db)
    _order(db, shop, hour=9, paid_at=utc_now())
    part = _order(db, shop, hour=11)
    db.add(
        ProductOrderPayment(
            order_id=part.id,
            amount_agorot=2000,
            method="bit",
            paid_on=israel_today(),
        )
    )
    db.commit()
    orders = _open(client, _make(client, shop)).json()["orders"]
    assert [o["collect_agorot"] for o in orders] == [None, 3600]


# --- one list and nothing else --------------------------------------------------


def test_the_link_opens_its_own_list_only(client, db, flag_on):
    shop, other = Shop(db), Shop(db)
    _order(db, shop, customer_name="כן")
    _order(db, shop, place_label="כפר סאלד", customer_name="מקוםאחר")
    _order(db, shop, place_label=None, customer_name="בלימקום")
    _order(db, shop, day=DAY + timedelta(days=1), customer_name="יוםאחר")
    _delivery(db, shop, place_label="קיבוץ הגושרים", customer_name="משלוח")
    _order(db, other, customer_name="עסקאחר")
    for status in ("pending", "change_proposed", "cancelled", "handed", "no_show"):
        _order(db, shop, status=status, customer_name=status)
    names = [
        o["customer_name"] for o in _open(client, _make(client, shop)).json()["orders"]
    ]
    assert names == ["כן"]


def test_the_day_is_the_israel_day(client, db, flag_on):
    shop = Shop(db)
    _order(db, shop, hour=0, customer_name="חצות")  # 22:00 UTC the day before
    orders = _open(client, _make(client, shop)).json()["orders"]
    assert [o["customer_name"] for o in orders] == ["חצות"]


def test_the_only_place_is_unnamed_on_the_sheet_and_still_found(client, db, flag_on):
    """MEH-4205: a business with one pickup point sees its list with no name,
    so the sheet asks for "". A second point added later must not empty it."""
    shop = Shop(db, home=False)
    first = ProducerLocation(
        producer_id=shop.producer.id, label="חצר", city="חיפה", kind="pickup"
    )
    db.add(first)
    db.commit()
    text = order_places.point_text(first)
    _order(db, shop, place_label=text)
    raw = _make(client, shop, place="")
    assert len(_open(client, raw).json()["orders"]) == 1
    db.add(
        ProducerLocation(
            producer_id=shop.producer.id, label="שוק", city="עכו", kind="pickup"
        )
    )
    db.commit()
    assert len(_open(client, raw).json()["orders"]) == 1


def test_a_first_place_added_later_leaves_one_live_link(client, db, flag_on):
    """The unnamed list is stored under "" and then under the new place's name:
    the card must still find, replace and stop the link made before."""
    shop = Shop(db, home=False)
    _order(db, shop, place_label=None)
    old = _make(client, shop, place="")
    db.add(
        ProducerLocation(
            producer_id=shop.producer.id, label="חצר", city="חיפה", kind="pickup"
        )
    )
    db.commit()
    state = client.get(ME, params=_list(place=""), headers=shop.headers).json()
    assert state["active"] is True
    new = _make(client, shop, place="")
    assert _open(client, old).status_code == 404
    assert _open(client, new).status_code == 200
    client.delete(ME, params=_list(place=""), headers=shop.headers)
    assert _open(client, new).status_code == 404
    assert db.query(OrderHandoverLink).count() == 0


def test_a_ready_order_is_listed_and_the_next_midnight_is_not(client, db, flag_on):
    shop = Shop(db)
    _order(db, shop, hour=11, customer_name="מאוחרת")
    _order(db, shop, hour=9, status="ready", customer_name="מוכנה")
    _order(db, shop, hour=0, day=DAY + timedelta(days=1), customer_name="מחר")
    orders = _open(client, _make(client, shop)).json()["orders"]
    assert [o["customer_name"] for o in orders] == ["מוכנה", "מאוחרת"]


def test_a_parcel_goes_with_the_deliveries_of_its_place(client, db, flag_on):
    shop = Shop(db)
    _delivery(db, shop, fulfilment="shipping")
    raw = _make(client, shop, place="גליל עליון", kind="delivery")
    (order,) = _open(client, raw).json()["orders"]
    assert order["fulfilment"] == "shipping"


def test_an_order_the_business_added_shows_no_code(client, db, flag_on):
    """Its buyer got no code from the site, so the host must not ask for one."""
    shop = Shop(db)
    _order(db, shop, pickup_code="4821", source="owner")
    (order,) = _open(client, _make(client, shop)).json()["orders"]
    assert order["pickup_code"] is None


def test_an_agreed_hour_sets_when_the_link_dies(client, db, flag_on):
    shop = Shop(db)
    _order(
        db,
        shop,
        time_coordinated=True,
        handover_start=_at(19),
        handover_end=_at(20),
    )
    _make(client, shop)
    row = db.query(OrderHandoverLink).one()
    assert row.expires_at == _at(20) + timedelta(hours=24)


def test_a_cancelled_order_leaves_the_list_at_once(client, db, flag_on):
    shop = Shop(db)
    order = _order(db, shop)
    raw = _make(client, shop)
    order.status = "cancelled"
    db.commit()
    res = _open(client, raw)
    assert (res.status_code, res.json()["orders"]) == (200, [])


# --- the life of the link ---------------------------------------------------------


def test_only_the_hash_is_kept_and_the_token_rides_after_the_hash_sign(
    client, db, flag_on
):
    shop = Shop(db)
    _order(db, shop)
    res = client.post(ME, json=_list(), headers=shop.headers)
    url = res.json()["url"]
    assert "/order/handover#t=" in url
    raw = url.split("#t=")[1]
    row = db.query(OrderHandoverLink).one()
    assert row.token_hash == token_hash(raw)
    state = client.get(ME, params=_list(), headers=shop.headers)
    assert state.json()["active"] is True
    assert raw not in state.text


def test_the_link_dies_24_hours_after_the_last_handover(client, db, flag_on):
    shop = Shop(db)
    _order(db, shop, hour=9)
    _order(db, shop, hour=17)
    raw = _make(client, shop)
    row = db.query(OrderHandoverLink).one()
    assert row.expires_at == _at(18) + timedelta(hours=24)
    row.expires_at = utc_now() - timedelta(seconds=1)
    db.commit()
    assert _open(client, raw).status_code == 404
    state = client.get(ME, params=_list(), headers=shop.headers).json()
    assert state["active"] is False


def test_a_new_link_replaces_the_old_one_of_that_list_only(client, db, flag_on):
    shop = Shop(db)
    _order(db, shop)
    _order(db, shop, place_label="כפר סאלד")
    old, second = _make(client, shop), _make(client, shop, place="כפר סאלד")
    new = _make(client, shop)
    assert _open(client, old).status_code == 404
    assert _open(client, new).status_code == 200
    assert _open(client, second).status_code == 200


def test_stopping_the_link_closes_it(client, db, flag_on):
    shop = Shop(db)
    _order(db, shop)
    raw = _make(client, shop)
    res = client.delete(ME, params=_list(), headers=shop.headers)
    assert res.status_code == 204
    assert _open(client, raw).status_code == 404


def test_every_dead_link_gets_the_same_answer(client, db, flag_on):
    shop = Shop(db)
    _order(db, shop)
    stopped = _make(client, shop)
    client.delete(ME, params=_list(), headers=shop.headers)
    unknown = _open(client, "x" * 43)
    gone = _open(client, stopped)
    assert (unknown.status_code, gone.status_code) == (404, 404)
    assert unknown.json() == gone.json()


def test_an_empty_or_long_past_list_gets_no_link(client, db, flag_on):
    shop = Shop(db)
    res = client.post(ME, json=_list(), headers=shop.headers)
    assert res.status_code == 409
    past = israel_today() - timedelta(days=5)
    _order(db, shop, day=past)
    res = client.post(ME, json=_list(day=past), headers=shop.headers)
    assert res.status_code == 409
    assert db.query(OrderHandoverLink).count() == 0


def test_an_expired_row_is_purged_and_a_live_one_kept(client, db, flag_on):
    shop = Shop(db)
    _order(db, shop)
    _order(db, shop, place_label="כפר סאלד")
    _make(client, shop)
    _make(client, shop, place="כפר סאלד")
    dead = db.query(OrderHandoverLink).filter_by(place_label="קיבוץ הגושרים").one()
    dead.expires_at = utc_now() - timedelta(minutes=1)
    db.commit()
    assert run_purge(db).handover_links_deleted == 1
    assert db.query(OrderHandoverLink).one().place_label == "כפר סאלד"


# --- who may make one --------------------------------------------------------------


@pytest.mark.parametrize("method", ["get", "post", "delete"])
def test_staff_and_strangers_cannot_touch_the_link(client, db, flag_on, method):
    from app.models.producer_staff import ProducerStaff
    from tests.conftest import auth_header, make_user

    shop = Shop(db)
    _order(db, shop)
    person = make_user(db, email="staff-handover@example.com", name="נועה כהן")
    db.add(
        ProducerStaff(
            producer_id=shop.producer.id,
            user_id=person.id,
            invited_email=person.email,
            expires_at=utc_now() + timedelta(days=7),
            status="active",
        )
    )
    db.commit()
    how = {"json": _list()} if method == "post" else {"params": _list()}
    call = getattr(client, method)
    assert call(ME, headers=auth_header(person), **how).status_code == 403
    assert call(ME, **how).status_code in (401, 403)


def test_an_owner_cannot_reach_another_business(client, db, flag_on):
    shop, other = Shop(db), Shop(db)
    _order(db, other)
    raw = _make(client, other)
    assert client.post(ME, json=_list(), headers=shop.headers).status_code == 409
    client.delete(ME, params=_list(), headers=shop.headers)
    assert _open(client, raw).status_code == 200


def test_it_is_all_dark_while_ordering_is_off(client, db):
    shop = Shop(db)
    _order(db, shop)
    assert client.post(ME, json=_list(), headers=shop.headers).status_code == 404
    assert _open(client, "x" * 43).status_code == 404
