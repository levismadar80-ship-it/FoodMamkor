"""MEH-4073 — the buyer's note on one dish («בלי כוסברה»).

The note is sent on an order line, stored on product_order_items.note, shown to
the business and to the buyer under that line, carried by a weekly repeat, and
cleared when the buyer deletes her account.

Discrimination: drop `note=line.note` in product_order_create → the round-trip
and business cases go red; drop the "note" key in product_order_views → both
read cases go red; drop the line loop in release_buyer_orders → the privacy case
goes red; raise LINE_NOTE_MAX → the length case goes red.
"""

from app.models.product_order_repeats import ProductOrderRepeat
from app.models.product_orders import LINE_NOTE_MAX, ProductOrder, ProductOrderItem
from app.services import product_order_repeat as rep
from app.services.product_order_privacy import release_buyer_orders
from tests._test_meh3263_order_route__common import (  # noqa: F401 — fixtures
    Shop,
    flag_on,
    send,
    sent,
)
from tests.conftest import auth_header, make_user

ORDERS = "/producers/me/product-orders"
NOTE = "בלי כוסברה"


def _line(shop, note, product=None):
    return {"product_id": str((product or shop.bread).id), "qty": 2, "note": note}


def test_a_line_note_is_stored_trimmed_and_the_business_reads_it(
    client, db, flag_on, sent
):
    shop = Shop(db)
    res = send(
        client,
        shop,
        sent,
        items=[_line(shop, f"  {NOTE}  "), _line(shop, "   ", shop.cheese)],
    )
    assert res.status_code in (200, 201), res.text
    stored = {i.name: i.note for i in db.query(ProductOrderItem).all()}
    assert stored == {"חלה": NOTE, "גבינה": None}  # trimmed; blank → None
    listed = client.get(ORDERS, headers=shop.headers).json()["orders"]
    assert {i["name"]: i["note"] for i in listed[0]["items"]} == stored


def test_a_line_without_a_note_still_orders(client, db, flag_on, sent):
    shop = Shop(db)
    res = send(client, shop, sent)  # the old body, no "note" key
    assert res.status_code in (200, 201), res.text
    assert db.query(ProductOrderItem).one().note is None


def test_a_note_longer_than_the_limit_is_refused(client, db, flag_on, sent):
    shop = Shop(db)
    res = send(client, shop, sent, items=[_line(shop, "א" * (LINE_NOTE_MAX + 1))])
    assert res.status_code == 422
    assert db.query(ProductOrder).count() == 0
    res = send(client, shop, sent, items=[_line(shop, "א" * LINE_NOTE_MAX)])
    assert res.status_code in (200, 201), res.text


def test_deleting_the_buyer_clears_her_line_notes(client, db, flag_on, sent):
    shop = Shop(db)
    buyer = make_user(db, email="buyer4073@example.com")
    send(client, shop, sent, items=[_line(shop, NOTE)])
    order = db.query(ProductOrder).one()
    order.user_id = buyer.id
    db.commit()
    release_buyer_orders(db, buyer.id)
    db.commit()
    db.expire_all()
    assert db.query(ProductOrderItem).one().note is None


def test_a_weekly_repeat_keeps_the_note_and_stopping_it_clears_it(
    client, db, flag_on, sent
):
    shop = Shop(db)
    buyer = make_user(db, email="repeat4073@example.com")
    res = send(
        client,
        shop,
        sent,
        headers=auth_header(buyer),
        items=[_line(shop, NOTE), _line(shop, "", shop.cheese)],
        repeat_weekly=True,
    )
    assert res.status_code in (200, 201), res.text
    repeat = db.query(ProductOrderRepeat).one()
    assert [item.get("note") for item in repeat.items] == [NOTE, None]
    assert "note" not in repeat.items[1]  # an empty note is not stored
    rep._stop(db, repeat, "customer", repeat.created_at)
    db.commit()
    db.expire_all()
    assert all("note" not in item for item in db.query(ProductOrderRepeat).one().items)


def test_the_buyer_reads_her_note_on_her_order_page(client, db, flag_on, sent):
    shop = Shop(db)
    token = send(client, shop, sent, items=[_line(shop, NOTE)]).json()["status_token"]
    res = client.post("/product-orders/status", json={"token": token})
    assert res.status_code == 200, res.text
    assert [line["note"] for line in res.json()["items"]] == [NOTE]
