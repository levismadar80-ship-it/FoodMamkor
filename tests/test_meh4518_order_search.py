"""Order search — the business finds an order by the customer's name or phone,
closed orders included (Sapir 09/12, from the mysweetorders.app comparison).

`GET /producers/me/product-orders?q=` narrows the business's own list. Built
on the MEH-3263 fixtures (Shop, stored_order) and MEH-3962's staff helper.
"""

from datetime import timedelta

from app.utils.clock import utc_now
from tests import test_meh3263_order_route as route
from tests.test_meh3263_order_route import Shop, stored_order
from tests.test_meh3962_order_paid import _staff

flag_on = route.flag_on
URL = "/producers/me/product-orders"


def _ids(client, shop, q, headers=None):
    res = client.get(URL, params={"q": q, "limit": 50}, headers=headers or shop.headers)
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["total"] == len(body["orders"])
    return [o["id"] for o in body["orders"]]


def test_search_by_name_none_one_many(client, db, flag_on):
    shop = Shop(db)
    # 0: no order yet matches.
    assert _ids(client, shop, "רותם") == []

    one = stored_order(db, shop, "confirmed", customer_name="רותם כהן")
    stored_order(db, shop, "confirmed", customer_name="דנה לוי")
    # 1, by part of the name.
    assert _ids(client, shop, "רותם") == [str(one.id)]

    # many, closed ones included, the newest slot first.
    now = utc_now()
    old = stored_order(
        db, shop, "handed", customer_name="רותם אבן",
        slot_start=now - timedelta(days=120), slot_end=now - timedelta(days=120, hours=-1),
        handed_at=now - timedelta(days=120), closed_at=now - timedelta(days=120),
    )
    gone = stored_order(db, shop, "cancelled", customer_name="רותם שני",
                        slot_start=now + timedelta(days=3), slot_end=now + timedelta(days=3, hours=1))
    assert _ids(client, shop, "רותם") == [str(gone.id), str(one.id), str(old.id)]


def test_search_name_ignores_case_and_spaces(client, db, flag_on):
    shop = Shop(db)
    order = stored_order(db, shop, customer_name="Noa Ben David")
    assert _ids(client, shop, "  ben dav ") == [str(order.id)]


def test_search_by_phone_in_any_form(client, db, flag_on):
    shop = Shop(db)
    order = stored_order(db, shop, customer_phone="972541234567")
    stored_order(db, shop, customer_phone="972529999999")
    assert _ids(client, shop, "054-123-4567") == [str(order.id)]
    assert _ids(client, shop, "+972 54 1234567") == [str(order.id)]
    # The country code and the trunk 0 together.
    assert _ids(client, shop, "+972 054 123 4567") == [str(order.id)]
    # The tail of the number is enough.
    assert _ids(client, shop, "4567") == [str(order.id)]


def test_search_wildcards_are_plain_text(client, db, flag_on):
    shop = Shop(db)
    stored_order(db, shop, customer_name="דנה לוי")
    assert _ids(client, shop, "%%") == []
    assert _ids(client, shop, "__") == []


def test_blank_padding_finds_nothing(client, db, flag_on):
    shop = Shop(db)
    stored_order(db, shop, customer_name="דנה לוי")
    assert _ids(client, shop, "  ") == []
    assert _ids(client, shop, "ד ") == []


def test_search_is_bounded(client, db, flag_on):
    shop = Shop(db)
    for q in ("א", "א" * 61):
        res = client.get(URL, params={"q": q}, headers=shop.headers)
        assert res.status_code == 422, q


def test_search_sees_only_this_business(client, db, flag_on):
    shop, other = Shop(db), Shop(db)
    stored_order(db, other, customer_name="רותם כהן")
    assert _ids(client, shop, "רותם") == []


def test_staff_search_keeps_the_staff_window(client, db, flag_on):
    shop = Shop(db)
    headers = _staff(db, shop)
    now = utc_now()
    recent = stored_order(db, shop, "confirmed", customer_name="רותם כהן")
    stored_order(db, shop, "handed", customer_name="רותם ישן",
                 handed_at=now - timedelta(days=200), closed_at=now - timedelta(days=200))
    assert _ids(client, shop, "רותם", headers=headers) == [str(recent.id)]


def test_search_by_a_phone_pasted_with_hidden_marks(client, db, flag_on):
    # Copied from a contact card: direction marks around it, other dashes in it.
    shop = Shop(db)
    order = stored_order(db, shop, customer_phone="972541234567", customer_name="נועה")
    for pasted in (
        "\u202a+972 54-123-4567\u202c",
        "\u2066054\u2011123\u20114567\u2069",
        "054\u2013123\u20134567\u200f",
        "\ufeff0541234567",
    ):
        assert _ids(client, shop, pasted) == [str(order.id)], ascii(pasted)
    assert _ids(client, shop, "\u200fנועה ") == [str(order.id)]
