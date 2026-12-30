"""MEH-4572 — dish options: a business's add-on groups, shared by its dishes.

The owner creates a group once («רטבים») and links it to dishes, from the
group's side or the dish's. The order menu and the product carry a dish's
groups; an order line names options by id (an id may repeat up to the
group's max_per_option), the server checks each group's min / max, prices
each option for the line's size, and keeps a copy of what was picked.
"""

import uuid

import pytest

from app import limits
from app.models.catalog import ProductOptionGroup, ProductOptionLink
from app.models.product_orders import ProductOrder
from tests import test_meh3263_order_route as route
from tests.conftest import auth_header, make_user
from tests._test_meh3263_order_route__common import Shop, send
from app.api_errors import detail_text

flag_on = route.flag_on
sent = route.sent

EXTRAS = {
    "name": "תוספות",
    "min_select": 0,
    "max_select": 2,
    "options": [
        {"name": "גבינה", "price_agorot": 500},
        {"name": "זיתים", "price_agorot": 300},
        {"name": "פטריות", "price_agorot": 400},
    ],
}
BREAD = {
    "name": "לחם",
    "min_select": 1,
    "max_select": 1,
    "options": [{"name": "לבן", "is_default": True}, {"name": "מלא", "price_agorot": 200}],
}
GROUPS_URL = "/producers/me/option-groups"


def _create(client, shop, body, headers=None):
    return client.post(GROUPS_URL, json=body, headers=headers or shop.headers)


def _link(client, shop, product, group_ids, headers=None):
    return client.put(
        f"/products/{product.id}/option-groups",
        json={"group_ids": group_ids},
        headers=headers or shop.headers,
    )


def _setup(client, shop) -> dict[str, str]:
    """Both groups on the bread; the option ids by name."""
    groups = [_create(client, shop, EXTRAS).json(), _create(client, shop, BREAD).json()]
    assert _link(client, shop, shop.bread, [g["id"] for g in groups]).status_code == 200
    return {o["name"]: o["id"] for g in groups for o in g["options"]} | {
        "_extras": groups[0]["id"],
        "_bread": groups[1]["id"],
    }


def _line(ids, *names, qty=1, variant_id=None):
    line = {"qty": qty, "option_ids": [ids[n] for n in names]}
    if variant_id:
        line["variant_id"] = variant_id
    return line


def _order(client, shop, sent, *lines):
    items = [{**line, "product_id": str(shop.bread.id)} for line in lines]
    return send(client, shop, sent, items=items)


# --- The owner's library ------------------------------------------------------


def test_the_owner_creates_a_group_and_ids_survive_an_edit(client, db):
    shop = Shop(db)
    first = _create(client, shop, EXTRAS)
    assert first.status_code == 201, first.text
    group = first.json()
    assert group["product_ids"] == []
    assert group["options"][0] == {
        "id": group["options"][0]["id"],
        "name": "גבינה",
        "price_agorot": 500,
        "in_stock": True,
        "is_default": False,
        "size_prices": {},
    }
    edit = {**EXTRAS, "options": [{**o, "id": group["options"][i]["id"]} for i, o in enumerate(EXTRAS["options"])]}
    second = client.put(f"{GROUPS_URL}/{group['id']}", json=edit, headers=shop.headers).json()
    assert [o["id"] for o in second["options"]] == [o["id"] for o in group["options"]]
    listed = client.get(GROUPS_URL, headers=shop.headers).json()
    assert [g["name"] for g in listed] == ["תוספות"]


def test_one_group_on_many_dishes_from_the_groups_side(client, db, flag_on):
    shop = Shop(db)
    group = _create(client, shop, BREAD).json()
    both = [str(shop.bread.id), str(shop.cheese.id)]
    res = client.put(f"{GROUPS_URL}/{group['id']}/products", json={"product_ids": both}, headers=shop.headers)
    assert res.status_code == 200, res.text
    assert sorted(res.json()["product_ids"]) == sorted(both)
    menu = client.get(f"/producers/{shop.id}/order-menu").json()
    named = {p["id"]: [g["name"] for g in p["option_groups"]] for p in menu["products"]}
    assert named[str(shop.bread.id)] == named[str(shop.cheese.id)] == ["לחם"]
    only_bread = client.put(
        f"{GROUPS_URL}/{group['id']}/products", json={"product_ids": [str(shop.bread.id)]}, headers=shop.headers
    ).json()
    assert only_bread["product_ids"] == [str(shop.bread.id)]


def test_a_group_on_a_dish_now_a_draft_still_saves_and_keeps_that_link(client, db):
    """MEH-4467 bug 17: a dish taken off the menu (a draft) stayed in the
    group's list, and sending that list back was refused as not found."""
    shop = Shop(db)
    group = _create(client, shop, BREAD).json()
    url = f"{GROUPS_URL}/{group['id']}/products"
    both = [str(shop.bread.id), str(shop.cheese.id)]
    assert client.put(url, json={"product_ids": both}, headers=shop.headers).status_code == 200
    shop.cheese.is_draft = True
    db.commit()
    listed = next(g for g in client.get(GROUPS_URL, headers=shop.headers).json() if g["id"] == group["id"])
    assert listed["product_ids"] == [str(shop.bread.id)]
    for sent_ids in (listed["product_ids"], both):  # the list as shown, and an older tab's
        res = client.put(url, json={"product_ids": sent_ids}, headers=shop.headers)
        assert res.status_code == 200, res.text
        assert res.json()["product_ids"] == [str(shop.bread.id)]
    # A tab opened before the dish became a draft saw it, and drops the other dish.
    stale = client.put(url, json={"product_ids": [str(shop.cheese.id)], "seen": {"product_ids": both}},
                       headers=shop.headers)
    assert stale.status_code == 200, stale.text
    assert stale.json()["product_ids"] == []
    db.expire_all()
    kept = db.query(ProductOptionLink).filter_by(group_id=uuid.UUID(group["id"]), product_id=shop.cheese.id).count()
    assert kept == 1, "the draft keeps its group for when it is back on the menu"


def test_a_dish_shows_its_groups_in_its_order_and_can_drop_them(client, db, flag_on):
    shop = Shop(db)
    ids = _setup(client, shop)
    flipped = _link(client, shop, shop.bread, [ids["_bread"], ids["_extras"]]).json()
    assert [g["name"] for g in flipped] == ["לחם", "תוספות"]
    assert _link(client, shop, shop.bread, []).json() == []
    db.expire_all()
    assert shop.bread.option_groups == []


def test_one_out_of_stock_mark_reaches_every_dish(client, db, flag_on, sent):
    shop = Shop(db)
    ids = _setup(client, shop)
    _link(client, shop, shop.cheese, [ids["_bread"]])
    res = client.put(
        f"{GROUPS_URL}/{ids['_bread']}/options/{ids['לבן']}/stock", json={"in_stock": False}, headers=shop.headers
    )
    assert res.status_code == 200, res.text
    menu = client.get(f"/producers/{shop.id}/order-menu").json()
    bread_groups = [g for p in menu["products"] for g in p["option_groups"] if g["name"] == "לחם"]
    assert len(bread_groups) == 2
    assert all(g["options"][0]["in_stock"] is False for g in bread_groups)
    assert _order(client, shop, sent, _line(ids, "לבן")).status_code == 409


@pytest.mark.parametrize("per_option, open_", [(1, False), (2, True)])
def test_a_group_that_asks_more_picks_than_are_in_stock_shows_the_dish_out(client, db, flag_on, per_option, open_):
    """MEH-4467 R5: «pick 2» with one sauce left could never be ordered, yet
    the dish showed open. Twice of one option counts when the group allows it."""
    shop = Shop(db)
    body = {"name": "רטבים", "min_select": 2, "max_select": 2, "max_per_option": per_option,
            "options": [{"name": "טחינה"}, {"name": "עמבה"}]}
    group = _create(client, shop, body).json()
    assert _link(client, shop, shop.bread, [group["id"]]).status_code == 200
    gone = group["options"][1]["id"]
    res = client.put(f"{GROUPS_URL}/{group['id']}/options/{gone}/stock", json={"in_stock": False}, headers=shop.headers)
    assert res.status_code == 200, res.text
    menu = client.get(f"/producers/{shop.id}/order-menu").json()
    bread = next(p for p in menu["products"] if p["id"] == str(shop.bread.id))
    assert bread["in_stock"] is open_


def test_another_business_cannot_reach_a_group_or_dish(client, db):
    shop, other = Shop(db), Shop(db)
    ids = _setup(client, shop)
    mine = ids["_extras"]
    assert client.put(f"{GROUPS_URL}/{mine}", json=EXTRAS, headers=other.headers).status_code == 404
    assert client.delete(f"{GROUPS_URL}/{mine}", headers=other.headers).status_code == 404
    # Their own dish, my group: the group is not theirs.
    assert _link(client, other, other.bread, [mine]).status_code == 404
    # Their group, my dish: the dish is not theirs.
    theirs = _create(client, other, EXTRAS).json()["id"]
    assert _link(client, other, shop.bread, [theirs]).status_code == 404
    res = client.put(
        f"{GROUPS_URL}/{theirs}/products", json={"product_ids": [str(shop.bread.id)]}, headers=other.headers
    )
    assert res.status_code == 404


def test_a_group_that_asks_more_than_it_holds_is_refused(client, db):
    shop = Shop(db)
    bad = {"name": "רוטב", "min_select": 2, "max_select": 2, "options": [{"name": "טחינה"}]}
    assert _create(client, shop, bad).status_code == 422
    # Twice of one option fills a min of two.
    twice = {**bad, "max_per_option": 2}
    assert _create(client, shop, twice).status_code == 201


def test_more_defaults_than_the_group_allows_is_refused(client, db):
    shop = Shop(db)
    bad = {**BREAD, "options": [{"name": "לבן", "is_default": True}, {"name": "מלא", "is_default": True}]}
    assert _create(client, shop, bad).status_code == 422


@pytest.mark.parametrize(
    ("group", "default", "code"),
    [
        (EXTRAS, {"price_agorot": 500}, 422),
        (EXTRAS, {"size_prices": {"משפחתית": 800}}, 422),
        (EXTRAS, {}, 201),
        # A required group too, whether or not a free choice stands beside it.
        (BREAD, {"price_agorot": 200}, 422),
        (BREAD, {"size_prices": {"משפחתית": 800}}, 422),
        (BREAD, {}, 201),
    ],
)
def test_a_paid_option_is_never_ticked_in_advance(client, db, group, default, code):
    shop = Shop(db)
    options = [{"name": "ראשונה", "is_default": True, **default}, {"name": "שנייה"}]
    assert _create(client, shop, {**group, "options": options}).status_code == code


def test_a_paid_tick_saved_before_the_rule_is_never_charged_unless_picked(client, db, flag_on, sent):
    """The quote and the order price only the option ids that were sent."""
    shop = Shop(db)
    ids = _setup(client, shop)
    for group in db.query(ProductOptionGroup):
        group.options = [{**o, "is_default": o.get("price_agorot", 0) > 0} for o in group.options]
    db.commit()
    shown = client.get(GROUPS_URL, headers=shop.headers).json()
    assert not any(o["is_default"] for g in shown for o in g["options"])

    def quoted(*names):
        return client.post("/product-orders/quote", json={
            "producer_id": shop.id,
            "items": [{**_line(ids, *names), "product_id": str(shop.bread.id)}],
            "fulfilment": "pickup",
        }).json()["subtotal_agorot"]

    assert quoted("לבן") == 2800
    assert quoted("מלא", "גבינה") == 2800 + 200 + 500
    # Nothing picked in the required group: refused, not filled in for her.
    assert _order(client, shop, sent, _line(ids)).status_code == 422
    assert _order(client, shop, sent, _line(ids, "לבן")).status_code in (200, 201)
    assert db.query(ProductOrder).one().items[0].unit_price_agorot == 2800


def test_deleting_a_group_takes_it_off_every_dish_and_orders_keep_their_copy(client, db, flag_on, sent):
    shop = Shop(db)
    ids = _setup(client, shop)
    assert _order(client, shop, sent, _line(ids, "מלא")).status_code in (200, 201)
    assert client.delete(f"{GROUPS_URL}/{ids['_bread']}", headers=shop.headers).status_code == 204
    db.expire_all()
    assert [g["name"] for g in shop.bread.option_groups] == ["תוספות"]
    assert db.query(ProductOrder).one().items[0].options[0]["name"] == "מלא"


def test_the_business_cap_refuses_the_next_group_in_hebrew(client, db, monkeypatch):
    shop = Shop(db)
    monkeypatch.setitem(limits.CAPS, "option_groups", 1)
    assert _create(client, shop, EXTRAS).status_code == 201
    res = _create(client, shop, BREAD)
    assert res.status_code == 409
    assert "קבוצות תוספות" in detail_text(res.json()["detail"])


def test_one_id_sent_twice_in_a_save_is_stored_once(client, db):
    shop = Shop(db)
    group = _create(client, shop, EXTRAS).json()
    cheese = group["options"][0]["id"]
    twice = {"name": "תוספות", "max_select": 2, "options": [
        {"id": cheese, "name": "גבינה", "price_agorot": 500},
        {"id": cheese, "name": "זיתים", "price_agorot": 300},
    ]}
    ids = [o["id"] for o in client.put(f"{GROUPS_URL}/{group['id']}", json=twice, headers=shop.headers).json()["options"]]
    assert ids[0] == cheese and ids[1] != cheese


def test_an_id_from_another_group_is_not_borrowed(client, db):
    shop = Shop(db)
    foreign = _create(client, shop, EXTRAS).json()["options"][0]["id"]
    body = {"name": "רוטב", "options": [{"id": foreign, "name": "טחינה"}]}
    stored = _create(client, shop, body).json()["options"][0]["id"]
    assert stored != foreign


# --- Ordering -----------------------------------------------------------------


def test_an_order_line_adds_the_option_prices_and_keeps_a_copy(client, db, flag_on, sent):
    shop = Shop(db)
    ids = _setup(client, shop)
    res = _order(client, shop, sent, _line(ids, "גבינה", "זיתים", "מלא", qty=2))
    assert res.status_code in (200, 201), res.text
    item = db.query(ProductOrder).one().items[0]
    assert item.unit_price_agorot == 2800 + 500 + 300 + 200
    assert item.options == [
        {"id": ids["גבינה"], "group": "תוספות", "name": "גבינה", "price_agorot": 500, "qty": 1},
        {"id": ids["זיתים"], "group": "תוספות", "name": "זיתים", "price_agorot": 300, "qty": 1},
        {"id": ids["מלא"], "group": "לחם", "name": "מלא", "price_agorot": 200, "qty": 1},
    ]


def test_twice_of_one_option_counts_twice_up_to_its_limit(client, db, flag_on, sent):
    shop = Shop(db)
    ids = _setup(client, shop)
    client.put(f"{GROUPS_URL}/{ids['_extras']}", json={**EXTRAS, "max_select": 3, "max_per_option": 2, "options": [
        {**o, "id": ids[o["name"]]} for o in EXTRAS["options"]
    ]}, headers=shop.headers)
    res = _order(client, shop, sent, _line(ids, "גבינה", "גבינה", "לבן"))
    assert res.status_code in (200, 201), res.text
    item = db.query(ProductOrder).one().items[0]
    assert item.unit_price_agorot == 2800 + 2 * 500
    assert item.options[0] == {"id": ids["גבינה"], "group": "תוספות", "name": "גבינה", "price_agorot": 500, "qty": 2}
    three = _order(client, shop, sent, _line(ids, "גבינה", "גבינה", "גבינה", "לבן"))
    assert three.status_code == 422, three.text


def test_a_size_pays_its_own_option_price(client, db, flag_on, sent):
    shop = Shop(db)
    ids = _setup(client, shop)
    sizes = client.put(f"/products/{shop.bread.id}/variants", json={"variants": [
        {"name": "אישית"}, {"name": "משפחתית", "price_agorot": 5000},
    ]}, headers=shop.headers).json()["variants"]
    by_name = {v["name"]: v["id"] for v in sizes}
    client.put(f"{GROUPS_URL}/{ids['_extras']}", json={**EXTRAS, "options": [
        {**EXTRAS["options"][0], "id": ids["גבינה"], "size_prices": {"משפחתית": 800}},
        *[{**o, "id": ids[o["name"]]} for o in EXTRAS["options"][1:]],
    ]}, headers=shop.headers)
    res = _order(
        client, shop, sent,
        _line(ids, "גבינה", "לבן", variant_id=by_name["משפחתית"]),
        _line(ids, "גבינה", "לבן", variant_id=by_name["אישית"]),
    )
    assert res.status_code in (200, 201), res.text
    family, personal = db.query(ProductOrder).one().items
    assert family.unit_price_agorot == 5000 + 800
    assert personal.unit_price_agorot == 2800 + 500


def _sizes(client, shop, product, *variants):
    res = client.put(f"/products/{product.id}/variants", json={"variants": list(variants)}, headers=shop.headers)
    assert res.status_code == 200, res.text
    return {v["name"]: v["id"] for v in res.json()["variants"]}


def _cheese_size_prices(client, shop):
    groups = client.get(GROUPS_URL, headers=shop.headers).json()
    extras = next(g for g in groups if g["name"] == EXTRAS["name"])
    return next(o for o in extras["options"] if o["name"] == "גבינה")["size_prices"]


def test_renaming_a_size_keeps_the_add_on_price_of_that_size(client, db, flag_on, sent):
    """MEH-4467 bug 15: the add-on price was keyed by the old name and lost."""
    shop = Shop(db)
    ids = _setup(client, shop)
    by_name = _sizes(client, shop, shop.bread, {"name": "אישית"}, {"name": "משפחתית", "price_agorot": 5000})
    client.put(f"{GROUPS_URL}/{ids['_extras']}", json={**EXTRAS, "options": [
        {**EXTRAS["options"][0], "id": ids["גבינה"], "size_prices": {"משפחתית": 800}},
        *[{**o, "id": ids[o["name"]]} for o in EXTRAS["options"][1:]],
    ]}, headers=shop.headers)
    renamed = _sizes(client, shop, shop.bread, {"id": by_name["אישית"], "name": "אישית"},
                     {"id": by_name["משפחתית"], "name": "גדולה", "price_agorot": 5000})
    assert _cheese_size_prices(client, shop) == {"גדולה": 800}
    res = _order(client, shop, sent, _line(ids, "גבינה", "לבן", variant_id=renamed["גדולה"]))
    assert res.status_code in (200, 201), res.text
    assert db.query(ProductOrder).one().items[0].unit_price_agorot == 5000 + 800


def test_a_rename_on_one_dish_leaves_the_old_size_price_for_another(client, db):
    shop = Shop(db)
    ids = _setup(client, shop)
    assert _link(client, shop, shop.cheese, [ids["_extras"]]).status_code == 200
    by_name = _sizes(client, shop, shop.bread, {"name": "משפחתית", "price_agorot": 5000})
    _sizes(client, shop, shop.cheese, {"name": "משפחתית", "price_agorot": 4000})
    client.put(f"{GROUPS_URL}/{ids['_extras']}", json={**EXTRAS, "options": [
        {**EXTRAS["options"][0], "id": ids["גבינה"], "size_prices": {"משפחתית": 800}},
        *[{**o, "id": ids[o["name"]]} for o in EXTRAS["options"][1:]],
    ]}, headers=shop.headers)
    _sizes(client, shop, shop.bread, {"id": by_name["משפחתית"], "name": "גדולה", "price_agorot": 5000})
    assert _cheese_size_prices(client, shop) == {"משפחתית": 800, "גדולה": 800}


def test_two_sizes_that_swap_names_swap_their_add_on_prices(client, db):
    shop = Shop(db)
    ids = _setup(client, shop)
    by_name = _sizes(client, shop, shop.bread, {"name": "קטנה"}, {"name": "גדולה", "price_agorot": 5000})
    client.put(f"{GROUPS_URL}/{ids['_extras']}", json={**EXTRAS, "options": [
        {**EXTRAS["options"][0], "id": ids["גבינה"], "size_prices": {"קטנה": 100, "גדולה": 900}},
        *[{**o, "id": ids[o["name"]]} for o in EXTRAS["options"][1:]],
    ]}, headers=shop.headers)
    _sizes(client, shop, shop.bread, {"id": by_name["קטנה"], "name": "גדולה"},
           {"id": by_name["גדולה"], "name": "קטנה", "price_agorot": 5000})
    assert _cheese_size_prices(client, shop) == {"גדולה": 100, "קטנה": 900}


def test_a_rename_onto_a_size_another_dish_has_keeps_that_dish_price(client, db):
    """Review of MEH-4467: the prices are shared, so another dish's size wins."""
    shop = Shop(db)
    ids = _setup(client, shop)
    assert _link(client, shop, shop.cheese, [ids["_extras"]]).status_code == 200
    by_name = _sizes(client, shop, shop.bread, {"name": "בינונית", "price_agorot": 4000})
    _sizes(client, shop, shop.cheese, {"name": "גדולה", "price_agorot": 6000})
    client.put(f"{GROUPS_URL}/{ids['_extras']}", json={**EXTRAS, "options": [
        {**EXTRAS["options"][0], "id": ids["גבינה"], "size_prices": {"בינונית": 800, "גדולה": 1200}},
        *[{**o, "id": ids[o["name"]]} for o in EXTRAS["options"][1:]],
    ]}, headers=shop.headers)
    _sizes(client, shop, shop.bread, {"id": by_name["בינונית"], "name": "גדולה", "price_agorot": 4000})
    assert _cheese_size_prices(client, shop) == {"גדולה": 1200}


def test_a_size_with_no_add_on_price_renamed_onto_a_deleted_one_drops_its_price(client, db):
    """Review of MEH-4467: delete «גדולה» and rename «קטנה» to it in one save."""
    shop = Shop(db)
    ids = _setup(client, shop)
    by_name = _sizes(client, shop, shop.bread, {"name": "קטנה"}, {"name": "גדולה", "price_agorot": 5000})
    client.put(f"{GROUPS_URL}/{ids['_extras']}", json={**EXTRAS, "options": [
        {**EXTRAS["options"][0], "id": ids["גבינה"], "size_prices": {"גדולה": 900}},
        *[{**o, "id": ids[o["name"]]} for o in EXTRAS["options"][1:]],
    ]}, headers=shop.headers)
    _sizes(client, shop, shop.bread, {"id": by_name["קטנה"], "name": "גדולה", "price_agorot": 3000})
    assert _cheese_size_prices(client, shop) == {}


def test_a_required_group_left_empty_is_refused(client, db, flag_on, sent):
    shop = Shop(db)
    ids = _setup(client, shop)
    assert _order(client, shop, sent, _line(ids, "גבינה")).status_code == 422


def test_more_than_the_group_allows_is_refused(client, db, flag_on, sent):
    shop = Shop(db)
    ids = _setup(client, shop)
    res = _order(client, shop, sent, _line(ids, "גבינה", "זיתים", "פטריות", "לבן"))
    assert res.status_code == 422, res.text


def test_an_option_of_a_group_this_dish_does_not_use_is_refused(client, db, flag_on, sent):
    shop = Shop(db)
    ids = _setup(client, shop)
    loose = _create(client, shop, {"name": "רוטב", "options": [{"name": "טחינה"}]}).json()
    ids["טחינה"] = loose["options"][0]["id"]
    assert _order(client, shop, sent, _line(ids, "לבן", "טחינה")).status_code == 409


def test_the_same_dish_with_other_options_is_another_line(client, db, flag_on, sent):
    shop = Shop(db)
    ids = _setup(client, shop)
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
    ids = _setup(client, shop)
    out = _order(client, shop, sent, _line(ids, "מלא")).json()
    lines = out.get("items") or out["order"]["items"]
    assert lines[0]["options"] == [{"id": ids["מלא"], "group": "לחם", "name": "מלא", "price_agorot": 200, "qty": 1}]


def test_the_quote_prices_the_options_like_the_order(client, db, flag_on):
    shop = Shop(db)
    ids = _setup(client, shop)
    res = client.post("/product-orders/quote", json={
        "producer_id": shop.id,
        "items": [{"product_id": str(shop.bread.id), "qty": 1, "option_ids": [ids["גבינה"], ids["לבן"]]}],
        "fulfilment": "pickup",
    })
    assert res.status_code == 200, res.text
    assert res.json()["subtotal_agorot"] == 2800 + 500 + 0


def test_the_business_message_names_the_picks_with_their_counts(client, db, flag_on, sent):
    from app.services.product_order_facts import items_block

    shop = Shop(db)
    ids = _setup(client, shop)
    client.put(f"{GROUPS_URL}/{ids['_extras']}", json={**EXTRAS, "max_per_option": 2, "options": [
        {**o, "id": ids[o["name"]]} for o in EXTRAS["options"]
    ]}, headers=shop.headers)
    _order(client, shop, sent, _line(ids, "גבינה", "גבינה", "מלא"))
    assert "2 × גבינה, מלא" in items_block(db.query(ProductOrder).one())


# --- Review round (rule 5a) --------------------------------------------------


def test_another_business_cannot_mark_stock_or_see_the_list(client, db):
    shop, other = Shop(db), Shop(db)
    ids = _setup(client, shop)
    url = f"{GROUPS_URL}/{ids['_bread']}/options/{ids['לבן']}/stock"
    assert client.put(url, json={"in_stock": False}, headers=other.headers).status_code == 404
    assert client.get(GROUPS_URL, headers=other.headers).json() == []
    assert len(client.get(GROUPS_URL, headers=shop.headers).json()) == 2


def test_an_option_id_not_in_the_group_is_404_on_stock(client, db):
    shop = Shop(db)
    ids = _setup(client, shop)
    url = f"{GROUPS_URL}/{ids['_bread']}/options/{ids['גבינה']}/stock"
    assert client.put(url, json={"in_stock": False}, headers=shop.headers).status_code == 404


def test_an_admin_links_groups_on_a_dish_and_a_customer_cannot(client, db):
    shop = Shop(db)
    group = _create(client, shop, BREAD).json()["id"]
    admin = make_user(db, role="admin", email="a4572@example.com")
    assert _link(client, shop, shop.bread, [group], headers=auth_header(admin)).status_code == 200
    customer = make_user(db, role="consumer", email="c4572@example.com")
    assert _link(client, shop, shop.bread, [group], headers=auth_header(customer)).status_code == 404
    assert client.get(GROUPS_URL, headers=auth_header(customer)).status_code == 403


def test_a_ninth_group_on_one_dish_is_refused_from_either_side(client, db):
    shop = Shop(db)
    groups = [_create(client, shop, {**BREAD, "name": f"לחם {i}", "min_select": 0}).json()["id"] for i in range(9)]
    assert _link(client, shop, shop.bread, groups).status_code == 422
    assert _link(client, shop, shop.bread, groups[:8]).status_code == 200
    res = client.put(f"{GROUPS_URL}/{groups[8]}/products", json={"product_ids": [str(shop.bread.id)]}, headers=shop.headers)
    assert res.status_code == 409


def test_a_dish_that_asks_more_picks_than_a_line_carries_is_refused(client, db):
    shop = Shop(db)
    many = {"name": "תוספות", "min_select": 20, "max_select": 20, "max_per_option": 2,
            "options": [{"name": f"תוספת {i}"} for i in range(10)]}
    first = _create(client, shop, many).json()["id"]
    second = _create(client, shop, {**many, "name": "עוד"}).json()["id"]
    third = _create(client, shop, {**many, "name": "ועוד"}).json()["id"]
    assert _link(client, shop, shop.bread, [first, second]).status_code == 200
    assert _link(client, shop, shop.bread, [first, second, third]).status_code == 409
    assert _create(client, shop, {**many, "name": "הרבה", "min_select": 21, "max_select": 21}).status_code == 422


def test_a_new_link_goes_last_even_after_a_gap(client, db):
    from app.models.catalog import ProductOptionLink

    shop = Shop(db)
    a, b, c, d = (_create(client, shop, {**BREAD, "name": n, "min_select": 0}).json()["id"] for n in ("א", "ב", "ג", "ד"))
    _link(client, shop, shop.bread, [a, b, c])
    client.put(f"{GROUPS_URL}/{a}/products", json={"product_ids": []}, headers=shop.headers)
    client.put(f"{GROUPS_URL}/{d}/products", json={"product_ids": [str(shop.bread.id)]}, headers=shop.headers)
    positions = [row.position for row in db.query(ProductOptionLink).filter_by(product_id=shop.bread.id)]
    assert len(set(positions)) == len(positions) == 3
    db.expire_all()
    assert [g["name"] for g in shop.bread.option_groups] == ["ב", "ג", "ד"]


def test_a_draft_dish_cannot_be_linked_from_the_groups_side(client, db):
    shop = Shop(db)
    group = _create(client, shop, BREAD).json()["id"]
    shop.bread.is_draft = True
    db.commit()
    res = client.put(f"{GROUPS_URL}/{group}/products", json={"product_ids": [str(shop.bread.id)]}, headers=shop.headers)
    assert res.status_code == 404


def test_an_id_from_another_group_is_not_borrowed_on_edit(client, db):
    shop = Shop(db)
    a = _create(client, shop, EXTRAS).json()
    b = _create(client, shop, BREAD).json()
    foreign = a["options"][0]["id"]
    body = {**BREAD, "options": [{"id": foreign, "name": "לבן"}, {"name": "מלא"}]}
    stored = client.put(f"{GROUPS_URL}/{b['id']}", json=body, headers=shop.headers).json()
    assert stored["options"][0]["id"] != foreign


def test_two_size_prices_that_differ_only_in_case_are_refused(client, db):
    shop = Shop(db)
    body = {**EXTRAS, "options": [{"name": "גבינה", "size_prices": {"Large": 800, "large ": 900}}]}
    assert _create(client, shop, body).status_code == 422


def test_a_required_group_with_nothing_in_stock_shows_the_dish_as_out(client, db, flag_on):
    shop = Shop(db)
    ids = _setup(client, shop)
    for name in ("לבן", "מלא"):
        client.put(f"{GROUPS_URL}/{ids['_bread']}/options/{ids[name]}/stock", json={"in_stock": False}, headers=shop.headers)
    menu = client.get(f"/producers/{shop.id}/order-menu").json()
    bread = next(p for p in menu["products"] if p["id"] == str(shop.bread.id))
    assert bread["in_stock"] is False


# --- «מה להכין» counts the add-ons -------------------------------------------


def test_the_prep_list_counts_each_add_on_over_the_lines(client, db, flag_on, sent):
    shop = Shop(db)
    ids = _setup(client, shop)
    client.put(f"{GROUPS_URL}/{ids['_extras']}", json={**EXTRAS, "max_select": 3, "max_per_option": 2, "options": [
        {**o, "id": ids[o["name"]]} for o in EXTRAS["options"]
    ]}, headers=shop.headers)
    res = _order(
        client, shop, sent,
        _line(ids, "גבינה", "גבינה", "מלא", qty=2),
        _line(ids, "גבינה", "לבן", qty=3),
    )
    assert res.status_code in (200, 201), res.text
    days = client.get("/producers/me/orders/prep", headers=shop.headers).json()["days"]
    lines = [line for day in days for line in day["lines"] if line["product_id"] == str(shop.bread.id)]
    assert len(lines) == 1, lines
    assert lines[0]["waiting"] == 5
    got = {(o["group"], o["name"]): o["waiting"] for o in lines[0]["add_ons"]}
    assert all(o["confirmed"] == 0 for o in lines[0]["add_ons"])
    # cheese: 2 per unit × 2 + 1 × 3 = 7; dark bread 2; white bread 3
    assert got == {("תוספות", "גבינה"): 7, ("לחם", "מלא"): 2, ("לחם", "לבן"): 3}


def test_the_prep_list_splits_each_add_on_into_confirmed_and_waiting(client, db, flag_on, sent):
    shop = Shop(db)
    ids = _setup(client, shop)
    first = _order(client, shop, sent, _line(ids, "גבינה", "מלא", qty=2))
    assert first.status_code in (200, 201), first.text
    db.query(ProductOrder).filter(ProductOrder.id == first.json()["id"]).update({"status": "confirmed"})
    db.commit()
    second = _order(client, shop, sent, _line(ids, "גבינה", "לבן", qty=3))
    assert second.status_code in (200, 201), second.text
    days = client.get("/producers/me/orders/prep", headers=shop.headers).json()["days"]
    lines = [line for day in days for line in day["lines"] if line["product_id"] == str(shop.bread.id)]
    got = {(o["group"], o["name"]): (o["confirmed"], o["waiting"]) for o in lines[0]["add_ons"]}
    assert got == {("תוספות", "גבינה"): (2, 3), ("לחם", "מלא"): (2, 0), ("לחם", "לבן"): (0, 3)}


def test_a_prep_line_without_add_ons_has_none(client, db, flag_on, sent):
    shop = Shop(db)
    res = send(client, shop, sent, items=[{"product_id": str(shop.bread.id), "qty": 2}])
    assert res.status_code in (200, 201), res.text
    days = client.get("/producers/me/orders/prep", headers=shop.headers).json()["days"]
    assert [line["add_ons"] for day in days for line in day["lines"]] == [[]]


# --- AI readers (MCP) ---------------------------------------------------------


def _mcp(client, name, arguments):
    body = {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": name, "arguments": arguments}}
    res = client.post("/mcp", json=body)
    assert res.status_code == 200, res.text
    return res.json()["result"]


def test_an_ai_reader_sees_the_groups_and_quotes_with_option_ids(client, db, flag_on):
    shop = Shop(db)
    shop.producer.slug = "bakery-options"
    db.commit()
    ids = _setup(client, shop)
    menu = _mcp(client, "get_order_menu", {"slug": "bakery-options"})["structuredContent"]
    bread = next(p for p in menu["products"] if p["id"] == str(shop.bread.id))
    names = {g["name"]: g for g in bread["option_groups"]}
    assert names["לחם"]["min_select"] == 1
    assert {o["name"]: o["price_ils"] for o in names["תוספות"]["options"]}["גבינה"] == 5.0
    line = {"product_id": str(shop.bread.id), "qty": 2, "option_ids": [ids["גבינה"], ids["מלא"]]}
    quote = _mcp(client, "quote_order", {"slug": "bakery-options", "items": [line], "fulfilment": "pickup"})
    assert quote["isError"] is False, quote["content"][0]["text"]
    assert quote["structuredContent"]["goods_ils"] == 2 * (28 + 5 + 2)
    # A dish whose required group is left empty is refused, in Hebrew.
    bare = _mcp(client, "quote_order", {"slug": "bakery-options", "items": [{"product_id": str(shop.bread.id), "qty": 1}], "fulfilment": "pickup"})
    assert bare["isError"] is True
    assert any("֐" <= ch <= "׿" for ch in bare["content"][0]["text"])
    # Input outside the schema is refused before any lookup.
    for bad in ("not-a-list", ["not-a-uuid"], [ids["גבינה"]] * 41):
        res = _mcp(client, "quote_order", {"slug": "bakery-options", "items": [{**line, "option_ids": bad}], "fulfilment": "pickup"})
        assert res["isError"] is True, bad


# --- Chunk E: a decline for «אזל» marks what ran out ---------------------------

ORDERS = "/producers/me/product-orders"


def _group_stock(client, shop):
    groups = client.get(GROUPS_URL, headers=shop.headers).json()
    return {o["name"]: o["in_stock"] for g in groups for o in g["options"]}


def test_the_line_copy_keeps_each_option_id(client, db, flag_on, sent):
    shop = Shop(db)
    ids = _setup(client, shop)
    res = _order(client, shop, sent, _line(ids, "גבינה", "מלא"))
    assert res.status_code in (200, 201), res.text
    order = db.get(ProductOrder, res.json()["id"])
    assert {o["id"] for o in order.items[0].options} == {ids["גבינה"], ids["מלא"]}


def test_a_decline_marks_the_named_dish_and_add_on_sold_out(client, db, flag_on, sent):
    shop = Shop(db)
    ids = _setup(client, shop)
    res = _order(client, shop, sent, _line(ids, "גבינה", "מלא"))
    order_id = res.json()["id"]
    listed = client.get(ORDERS, headers=shop.headers).json()["orders"]
    assert next(o for o in listed if o["id"] == order_id)["can_mark_sold_out"] is True
    out = client.post(
        f"{ORDERS}/{order_id}/decline",
        json={"note": "אזל המלאי", "sold_out_product_ids": [str(shop.bread.id)], "sold_out_option_ids": [ids["גבינה"]]},
        headers=shop.headers,
    )
    assert out.status_code == 200, out.text
    assert out.json()["status"] == "declined"
    db.expire_all()
    assert shop.bread.in_stock is False
    stock = _group_stock(client, shop)
    assert stock["גבינה"] is False
    assert stock["מלא"] is True  # not named: left alone


def test_a_decline_touches_nothing_outside_the_order(client, db, flag_on, sent):
    shop, other = Shop(db), Shop(db)
    ids = _setup(client, shop)
    other_ids = _setup(client, other)
    res = _order(client, shop, sent, _line(ids, "מלא"))
    out = client.post(
        f"{ORDERS}/{res.json()['id']}/decline",
        json={
            # another business's dish and add-on, and an add-on of hers not in this order
            "sold_out_product_ids": [str(other.bread.id)],
            "sold_out_option_ids": [other_ids["מלא"], ids["גבינה"]],
        },
        headers=shop.headers,
    )
    assert out.status_code == 200, out.text
    db.expire_all()
    assert other.bread.in_stock is True and shop.bread.in_stock is True
    assert all(_group_stock(client, other).values())
    assert all(_group_stock(client, shop).values())


def test_a_decline_with_too_many_ids_is_refused(client, db, flag_on, sent):
    shop = Shop(db)
    res = send(client, shop, sent, items=[{"product_id": str(shop.bread.id), "qty": 1}])
    out = client.post(
        f"{ORDERS}/{res.json()['id']}/decline",
        json={"sold_out_product_ids": [str(uuid.uuid4()) for _ in range(500)]},
        headers=shop.headers,
    )
    assert out.status_code == 422
