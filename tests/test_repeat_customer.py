"""A returning customer on the owner's order card, and what each customer's
orders came to (Refs MEH-3962, after Cake it's «לקוחה קבועה»).

`customer_orders` on every business order view counts the buyer's orders with
this business as «הלקוחות שלכם» counts them, so the card and the list agree.
"""

from tests import test_meh3263_order_route as route
from tests.test_meh3263_order_route import Shop, stored_order

flag_on = route.flag_on
URL = "/producers/me/product-orders"
OTHER_PHONE = "972509998877"


def _by_id(res):
    assert res.status_code == 200, res.text
    return {o["id"]: o for o in res.json()["orders"]}


def test_each_order_carries_the_buyers_count(client, db, flag_on):
    shop = Shop(db)
    first = stored_order(db, shop, "handed")
    second = stored_order(db, shop, "pending")
    stored_order(db, shop, "declined")  # not a purchase: not counted
    once = stored_order(db, shop, "pending", customer_phone=OTHER_PHONE)

    got = _by_id(client.get(f"{URL}?limit=50", headers=shop.headers))
    assert got[str(first.id)]["customer_orders"] == 2
    assert got[str(second.id)]["customer_orders"] == 2
    assert got[str(once.id)]["customer_orders"] == 1


def test_another_business_does_not_count(client, db, flag_on):
    shop, other = Shop(db), Shop(db)
    mine = stored_order(db, shop, "pending")
    stored_order(db, other, "handed")  # same phone, someone else's business
    got = _by_id(client.get(f"{URL}?limit=50", headers=shop.headers))
    assert got[str(mine.id)]["customer_orders"] == 1


def test_an_action_answer_keeps_the_count(client, db, flag_on):
    shop = Shop(db)
    stored_order(db, shop, "handed")
    order = stored_order(db, shop, "pending")
    res = client.post(f"{URL}/{order.id}/confirm", json={}, headers=shop.headers)
    assert res.status_code == 200, res.text
    assert res.json()["customer_orders"] == 2


def test_customers_list_sums_what_she_paid(client, db, flag_on):
    shop = Shop(db)
    stored_order(
        db, shop, "handed", estimated_total_agorot=5000, final_total_agorot=6200
    )
    stored_order(
        db, shop, "confirmed", estimated_total_agorot=3000, delivery_fee_agorot=1500
    )
    stored_order(db, shop, "no_show", estimated_total_agorot=9900)  # counted, paid 0
    stored_order(db, shop, "cancelled", estimated_total_agorot=7700)  # not counted

    res = client.get(f"{URL}/customers", headers=shop.headers)
    assert res.status_code == 200, res.text
    (row,) = res.json()["customers"]
    assert row["order_count"] == 3
    assert row["total_agorot"] == 6200 + 3000 + 1500


def test_a_page_counts_with_one_grouped_query(client, db, flag_on, monkeypatch):
    """The list asks once for every phone on the page; a per-order fallback
    would ask once per order (five here)."""
    from app.routers import product_order_business as router_mod
    from app.services import product_order_views as views_mod

    calls = []
    real = router_mod.customer_order_counts

    def spy(*args, **kwargs):
        calls.append(1)
        return real(*args, **kwargs)

    monkeypatch.setattr(router_mod, "customer_order_counts", spy)
    monkeypatch.setattr(views_mod, "customer_order_counts", spy)
    shop = Shop(db)
    for phone in (None, None, OTHER_PHONE, OTHER_PHONE, "972501112233"):
        stored_order(
            db, shop, "pending", **({"customer_phone": phone} if phone else {})
        )

    got = _by_id(client.get(f"{URL}?limit=50", headers=shop.headers))
    assert len(got) == 5
    assert len(calls) == 1


def test_an_erased_phone_is_no_customer(client, db, flag_on):
    shop = Shop(db)
    stored_order(db, shop, "handed", customer_phone="")
    erased = stored_order(db, shop, "handed", customer_phone="")
    got = _by_id(client.get(f"{URL}?limit=50", headers=shop.headers))
    assert got[str(erased.id)]["customer_orders"] == 0


def test_a_no_show_pays_no_delivery_and_customers_stay_apart(client, db, flag_on):
    shop = Shop(db)
    stored_order(
        db, shop, "no_show", estimated_total_agorot=4000, delivery_fee_agorot=1500
    )
    stored_order(db, shop, "handed", estimated_total_agorot=2000)
    stored_order(
        db, shop, "handed", customer_phone=OTHER_PHONE, estimated_total_agorot=800
    )

    res = client.get(f"{URL}/customers", headers=shop.headers)
    assert res.status_code == 200, res.text
    rows = {r["order_count"]: r["total_agorot"] for r in res.json()["customers"]}
    assert rows == {2: 2000, 1: 800}
