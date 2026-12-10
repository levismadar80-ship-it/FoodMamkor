"""MEH-4572 — dish options: add-ons and removals a buyer picks per line.

The owner writes a dish's groups (PUT /products/{id}/options); the order menu
and the product carry them; an order line names options by id, the server
checks each group's min / max and adds the owner's prices to one unit, and
the line keeps a copy of what was picked.
"""

from app.models.product_orders import ProductOrder
from tests import test_meh3263_order_route as route
from tests._test_meh3263_order_route__common import Shop, send

flag_on = route.flag_on
sent = route.sent

GROUPS = {
    "groups": [
        {
            "name": "תוספות",
            "min_select": 0,
            "max_select": 2,
            "options": [
                {"name": "גבינה", "price_agorot": 500},
                {"name": "זיתים", "price_agorot": 300},
                {"name": "פטריות", "price_agorot": 400},
            ],
        },
        {
            "name": "לחם",
            "min_select": 1,
            "max_select": 1,
            "options": [{"name": "לבן"}, {"name": "מלא", "price_agorot": 200}],
        },
    ]
}


def _put(client, shop, body=GROUPS, headers=None):
    return client.put(
        f"/products/{shop.bread.id}/options", json=body, headers=headers or shop.headers
    )


def _ids(client, shop) -> dict[str, str]:
    groups = _put(client, shop).json()["groups"]
    return {o["name"]: o["id"] for g in groups for o in g["options"]}


def _line(ids, *names, qty=1):
    return {"product_id": None, "qty": qty, "option_ids": [ids[n] for n in names]}


def _order(client, shop, sent, *lines):
    items = [{**line, "product_id": str(shop.bread.id)} for line in lines]
    return send(client, shop, sent, items=items)


def test_the_owner_saves_groups_and_ids_survive_a_second_save(client, db):
    shop = Shop(db)
    first = _put(client, shop).json()["groups"]
    assert [g["name"] for g in first] == ["תוספות", "לחם"]
    assert first[0]["options"][0] == {
        "id": first[0]["options"][0]["id"], "name": "גבינה", "price_agorot": 500, "in_stock": True
    }
    again = {"groups": [{**GROUPS["groups"][0], "id": first[0]["id"], "options": [
        {**o, "id": first[0]["options"][i]["id"]} for i, o in enumerate(GROUPS["groups"][0]["options"])
    ]}]}
    second = _put(client, shop, again).json()["groups"]
    assert second[0]["id"] == first[0]["id"]
    assert second[0]["options"][0]["id"] == first[0]["options"][0]["id"]


def test_an_empty_list_clears_them(client, db):
    shop = Shop(db)
    _put(client, shop)
    assert _put(client, shop, {"groups": []}).json() == {"groups": []}
    db.refresh(shop.bread)
    assert shop.bread.option_groups is None


def test_someone_elses_dish_is_404(client, db):
    shop, other = Shop(db), Shop(db)
    assert _put(client, shop, headers=other.headers).status_code == 404


def test_a_group_that_asks_more_than_it_holds_is_refused(client, db):
    shop = Shop(db)
    bad = {"groups": [{"name": "רוטב", "min_select": 2, "max_select": 2, "options": [{"name": "טחינה"}]}]}
    assert _put(client, shop, bad).status_code == 422


def test_the_menu_carries_the_groups(client, db, flag_on):
    shop = Shop(db)
    _put(client, shop)
    menu = client.get(f"/producers/{shop.id}/order-menu").json()
    bread = next(p for p in menu["products"] if p["id"] == str(shop.bread.id))
    assert [g["name"] for g in bread["option_groups"]] == ["תוספות", "לחם"]


def test_an_order_line_adds_the_option_prices_and_keeps_a_copy(client, db, flag_on, sent):
    shop = Shop(db)
    ids = _ids(client, shop)
    res = _order(client, shop, sent, _line(ids, "גבינה", "זיתים", "מלא", qty=2))
    assert res.status_code in (200, 201), res.text
    item = db.query(ProductOrder).one().items[0]
    assert item.unit_price_agorot == 2800 + 500 + 300 + 200
    assert item.options == [
        {"group": "תוספות", "name": "גבינה", "price_agorot": 500},
        {"group": "תוספות", "name": "זיתים", "price_agorot": 300},
        {"group": "לחם", "name": "מלא", "price_agorot": 200},
    ]


def test_a_required_group_left_empty_is_refused(client, db, flag_on, sent):
    shop = Shop(db)
    ids = _ids(client, shop)
    res = _order(client, shop, sent, _line(ids, "גבינה"))
    assert res.status_code == 422, res.text


def test_more_than_the_group_allows_is_refused(client, db, flag_on, sent):
    shop = Shop(db)
    ids = _ids(client, shop)
    res = _order(client, shop, sent, _line(ids, "גבינה", "זיתים", "פטריות", "לבן"))
    assert res.status_code == 422, res.text


def test_an_option_of_another_dish_or_out_of_stock_is_refused(client, db, flag_on, sent):
    shop = Shop(db)
    ids = _ids(client, shop)
    other = Shop(db)
    other_ids = {o["name"]: o["id"] for g in _put(client, other).json()["groups"] for o in g["options"]}
    assert _order(client, shop, sent, _line({**ids, "x": other_ids["לבן"]}, "לבן", "x")).status_code == 409
    out = {"groups": [{**GROUPS["groups"][1], "options": [{"name": "לבן", "in_stock": False}, {"name": "מלא"}]}]}
    groups = _put(client, shop, out).json()["groups"]
    white = groups[0]["options"][0]["id"]
    assert _order(client, shop, sent, {"qty": 1, "option_ids": [white]}).status_code == 409


def test_the_same_dish_with_other_options_is_another_line(client, db, flag_on, sent):
    shop = Shop(db)
    ids = _ids(client, shop)
    res = _order(client, shop, sent, _line(ids, "לבן"), _line(ids, "מלא", "גבינה"))
    assert res.status_code in (200, 201), res.text
    twice = _order(client, shop, sent, _line(ids, "לבן"), _line(ids, "לבן"))
    assert twice.status_code == 422


def test_a_dish_with_no_options_orders_as_before(client, db, flag_on, sent):
    shop = Shop(db)
    res = send(client, shop, sent)
    assert res.status_code in (200, 201), res.text
    assert db.query(ProductOrder).one().items[0].options is None


def test_the_buyer_sees_her_options_on_the_order(client, db, flag_on, sent):
    shop = Shop(db)
    ids = _ids(client, shop)
    out = _order(client, shop, sent, _line(ids, "מלא")).json()
    lines = out.get("items") or out["order"]["items"]
    assert lines[0]["options"] == [{"group": "לחם", "name": "מלא", "price_agorot": 200}]



def test_one_id_sent_twice_in_a_save_is_stored_once(client, db):
    shop = Shop(db)
    first = _put(client, shop).json()["groups"]
    cheese = first[0]["options"][0]["id"]
    twice = {"groups": [{"name": "תוספות", "max_select": 2, "options": [
        {"id": cheese, "name": "גבינה", "price_agorot": 500},
        {"id": cheese, "name": "זיתים", "price_agorot": 300},
    ]}]}
    ids = [o["id"] for o in _put(client, shop, twice).json()["groups"][0]["options"]]
    assert ids[0] == cheese and ids[1] != cheese


def test_an_id_from_another_dish_is_not_borrowed(client, db):
    shop, other = Shop(db), Shop(db)
    foreign = _put(client, other).json()["groups"][0]["options"][0]["id"]
    body = {"groups": [{"name": "תוספות", "options": [{"id": foreign, "name": "גבינה"}]}]}
    stored = _put(client, shop, body).json()["groups"][0]["options"][0]["id"]
    assert stored != foreign


def test_the_quote_prices_the_options_like_the_order(client, db, flag_on):
    shop = Shop(db)
    ids = _ids(client, shop)
    res = client.post("/product-orders/quote", json={
        "producer_id": shop.id,
        "items": [{"product_id": str(shop.bread.id), "qty": 1, "option_ids": [ids["גבינה"], ids["לבן"]]}],
        "fulfilment": "pickup",
    })
    assert res.status_code == 200, res.text
    assert res.json()["subtotal_agorot"] == 2800 + 500 + 0


def test_the_business_message_names_the_picks(client, db, flag_on, sent):
    from app.services.product_order_outbox import items_block

    shop = Shop(db)
    ids = _ids(client, shop)
    _order(client, shop, sent, _line(ids, "גבינה", "מלא"))
    assert "גבינה, מלא" in items_block(db.query(ProductOrder).one())
