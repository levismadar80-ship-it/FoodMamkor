"""A customer's «לא הגיעו» of the last year on the owner's order card and in «הלקוחות
שלכם» (MEH-4769).

Only this business's own orders count, and the card and the list show the same
number.
"""

from datetime import timedelta

from app.utils.clock import utc_now
from tests import test_meh3263_order_route as route
from tests.test_meh3263_order_route import Shop, stored_order

flag_on = route.flag_on
URL = "/producers/me/product-orders"
OTHER_PHONE = "972509998877"


def _by_id(res):
    assert res.status_code == 200, res.text
    return {o["id"]: o for o in res.json()["orders"]}


def test_no_earlier_no_show_is_zero(client, db, flag_on):
    shop = Shop(db)
    stored_order(db, shop, "handed")
    order = stored_order(db, shop, "pending")
    got = _by_id(client.get(f"{URL}?limit=50", headers=shop.headers))
    assert got[str(order.id)]["customer_no_shows"] == 0


def test_two_earlier_no_shows_show_on_the_new_order(client, db, flag_on):
    shop = Shop(db)
    first = stored_order(db, shop, "no_show")
    stored_order(db, shop, "no_show")
    order = stored_order(db, shop, "pending")
    other = stored_order(db, shop, "pending", customer_phone=OTHER_PHONE)
    got = _by_id(client.get(f"{URL}?limit=50", headers=shop.headers))
    assert got[str(order.id)]["customer_no_shows"] == 2
    assert got[str(first.id)]["customer_no_shows"] == 2
    assert got[str(other.id)]["customer_no_shows"] == 0


def test_a_no_show_older_than_a_year_no_longer_counts(client, db, flag_on):
    shop = Shop(db)
    for days in (364, 366):
        slot = utc_now() - timedelta(days=days)
        stored_order(
            db, shop, "no_show", slot_start=slot, slot_end=slot + timedelta(hours=1)
        )
    order = stored_order(db, shop, "pending")
    got = _by_id(client.get(f"{URL}?limit=50", headers=shop.headers))
    assert got[str(order.id)]["customer_no_shows"] == 1
    res = client.get(f"{URL}/customers", headers=shop.headers)
    (row,) = res.json()["customers"]
    assert row["no_show_count"] == 1


def test_another_business_no_show_never_counts(client, db, flag_on):
    shop, other = Shop(db), Shop(db)
    stored_order(db, other, "no_show")  # same phone, someone else's business
    mine = stored_order(db, shop, "pending")
    got = _by_id(client.get(f"{URL}?limit=50", headers=shop.headers))
    assert got[str(mine.id)]["customer_no_shows"] == 0
    res = client.get(f"{URL}/customers", headers=shop.headers)
    (row,) = res.json()["customers"]
    assert row["no_show_count"] == 0


def test_a_mark_the_customer_contests_is_not_counted(client, db, flag_on):
    shop = Shop(db)
    closed = utc_now() - timedelta(days=2)
    after = closed + timedelta(hours=1)
    for said in ("came", "not_received", None):
        stored_order(
            db,
            shop,
            "no_show",
            closed_at=closed,
            buyer_answer=said,
            buyer_answer_at=after if said else None,
        )
    order = stored_order(db, shop, "pending")
    got = _by_id(client.get(f"{URL}?limit=50", headers=shop.headers))
    assert got[str(order.id)]["customer_no_shows"] == 2
    (row,) = client.get(f"{URL}/customers", headers=shop.headers).json()["customers"]
    assert row["no_show_count"] == 2


def test_a_single_order_answer_carries_it(client, db, flag_on):
    shop = Shop(db)
    stored_order(db, shop, "no_show")
    order = stored_order(db, shop, "pending")
    res = client.post(f"{URL}/{order.id}/confirm", json={}, headers=shop.headers)
    assert res.status_code == 200, res.text
    assert res.json()["customer_no_shows"] == 1


def test_customers_list_counts_no_shows(client, db, flag_on):
    shop = Shop(db)
    stored_order(db, shop, "no_show")
    stored_order(db, shop, "no_show")
    stored_order(db, shop, "handed")
    stored_order(db, shop, "handed", customer_phone=OTHER_PHONE)
    res = client.get(f"{URL}/customers", headers=shop.headers)
    assert res.status_code == 200, res.text
    rows = {r["phone"]: r for r in res.json()["customers"]}
    assert rows[OTHER_PHONE]["no_show_count"] == 0
    (mine,) = [r for p, r in rows.items() if p != OTHER_PHONE]
    assert mine["no_show_count"] == 2
    assert mine["order_count"] == 3


def test_a_page_counts_no_shows_with_one_query(client, db, flag_on, monkeypatch):
    """The list asks once for the whole page; a per-order fallback in
    business_view would ask once per order (four here)."""
    from app.routers import product_order_business as router_mod
    from app.services import product_order_views as views_mod

    calls = []
    real = router_mod.customer_no_show_counts

    def spy(*args, **kwargs):
        calls.append(1)
        return real(*args, **kwargs)

    monkeypatch.setattr(router_mod, "customer_no_show_counts", spy)
    monkeypatch.setattr(views_mod, "customer_no_show_counts", spy)
    shop = Shop(db)
    for phone in (None, None, OTHER_PHONE, "972501112233"):
        stored_order(
            db, shop, "pending", **({"customer_phone": phone} if phone else {})
        )
    got = _by_id(client.get(f"{URL}?limit=50", headers=shop.headers))
    assert len(got) == 4
    assert len(calls) == 1
