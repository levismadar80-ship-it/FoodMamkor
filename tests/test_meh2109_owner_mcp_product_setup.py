"""Owner MCP: how a product is sold (refs MEH-2109).

Sizes, ordering limits and add-on groups, through the dashboard's own rules:
the preview is what the save leaves, nothing is written before the yes, a yes
is good for what she saw and once, and only her own rows are reached.
"""

import uuid

import pytest

from app.config import settings
from app.models.catalog import Product, ProductOptionGroup, ProductVariant
from app.services import approved_edit_moderation, owner_assistant_tools
from _test_meh3263_order_route__common import Shop
from test_owner_mcp_oauth import _call
from test_owner_mcp_orders import _error, _ok, _shop_and_token, flag_on  # noqa: F401


@pytest.fixture
def setup(client, db, flag_on):  # noqa: F811
    shop, token = _shop_and_token(client, db)
    product = db.query(Product).filter(Product.producer_id == shop.producer.id).first()

    class S:
        pass

    s = S()
    s.shop, s.token, s.product, s.db = shop, token, product, db
    s.pid = str(product.id)
    s.call = lambda tool, args: _call(client, token, tool, args)
    return s


def _do(s, tool, args):
    preview = _ok(s.call(tool, args))
    assert preview["preview"] is True and preview["applied"] is False
    sent = {**args, "confirm": True, "confirm_token": preview["confirm_token"]}
    done = _ok(s.call(tool, sent))
    assert done["applied"] is True
    s.db.expire_all()
    assert "does not match" in _error(s.call(tool, sent)) or tool.startswith("delete")
    return preview, done


# --- update_product_settings


def test_the_limits_are_set_and_cleared(setup):
    s = setup
    args = {
        "product_ids": [s.pid],
        "days_ahead": 2,
        "per_day": 12,
        "sale_days": ["friday", "sunday"],
        "can_order": False,
        "ships": True,
    }
    preview, done = _do(s, "update_product_settings", args)
    row = s.db.get(Product, s.product.id)
    assert (row.lead_days, row.daily_limit, row.available_weekdays) == (2, 12, 33)
    assert row.is_orderable is False and row.ships is True
    assert preview["after"]["products"] == done["products"]
    assert done["products"][0]["sale_days"] == ["sunday", "friday"]
    clear = {"product_ids": [s.pid], "clear": ["days_ahead", "per_day", "sale_days"]}
    _, done = _do(s, "update_product_settings", clear)
    row = s.db.get(Product, s.product.id)
    assert (row.lead_days, row.daily_limit, row.available_weekdays) == (None,) * 3
    assert len(done["products"][0]["sale_days"]) == 7
    assert row.ships is True  # not named: kept


def test_the_smallest_order_and_its_step(setup):
    s = setup
    args = {"product_ids": [s.pid], "min_order_qty": 6, "order_qty_step": 3}
    _, done = _do(s, "update_product_settings", args)
    row = s.db.get(Product, s.product.id)
    assert (row.min_order_qty, row.order_qty_step) == (6, 3)
    assert done["products"][0]["min_order_qty"] == 6
    clear = {"product_ids": [s.pid], "clear": ["min_order_qty", "order_qty_step"]}
    _do(s, "update_product_settings", clear)
    row = s.db.get(Product, s.product.id)
    assert (row.min_order_qty, row.order_qty_step) == (None, None)


def test_what_the_dashboard_skips_in_silence_is_refused(setup):
    s = setup
    s.product.contains_alcohol = True
    s.db.commit()
    args = {"product_ids": [s.pid], "ships": True}
    assert "Alcohol" in _error(s.call("update_product_settings", args))
    s.product.price_min = s.product.price_max = None
    s.db.commit()
    args = {"product_ids": [s.pid], "can_order": True}
    assert "Needs a price" in _error(s.call("update_product_settings", args))


@pytest.mark.parametrize(
    ("change", "words"),
    [
        ({}, "Nothing to change"),
        ({"sale_days": []}, "sale_days"),
        ({"sale_days": ["someday"]}, "sale_days"),
        ({"per_day": 0}, "per_day"),
        ({"days_ahead": True}, "days_ahead"),
        ({"min_order_qty": 1}, "min_order_qty"),
        ({"can_order": "no"}, "can_order"),
        ({"clear": ["ships"]}, "not one of"),
    ],
)
def test_a_wrong_setting_is_refused(setup, change, words):
    args = {"product_ids": [setup.pid], **change}
    assert words in _error(setup.call("update_product_settings", args))


def test_a_setting_changed_since_the_preview_needs_a_new_yes(setup):
    s = setup
    args = {"product_ids": [s.pid], "per_day": 5}
    signed = _ok(s.call("update_product_settings", args))["confirm_token"]
    s.product.daily_limit = 40
    s.db.commit()
    sent = {**args, "confirm": True, "confirm_token": signed}
    assert "does not match" in _error(s.call("update_product_settings", sent))
    s.db.expire_all()
    assert s.product.daily_limit == 40


# --- set_product_sizes


def test_sizes_are_added_changed_and_removed(setup):
    s = setup
    first = {
        "product_id": s.pid,
        "sizes": [{"name": "קטן", "price_ils": 18.5}, {"name": "גדול", "per_day": 4}],
    }
    _, done = _do(s, "set_product_sizes", first)
    small, big = done["sizes"]
    assert small["price_ils"] == "18.5" and big["price_ils"] is None
    assert big["per_day"] == 4
    read = _ok(s.call("get_product_settings", {"product_id": s.pid}))

    def said(sizes):  # a read tool may leave out a field with no value
        return [{k: v for k, v in z.items() if v is not None} for z in sizes]

    assert said(read["sizes"]) == said(done["sizes"])
    # The name alone finds the size she has, and what is not sent stays.
    second = {"product_id": s.pid, "sizes": [{"name": "גדול", "in_stock": False}]}
    preview, done = _do(s, "set_product_sizes", second)
    assert "\"קטן\"" in preview["effect"]
    assert done["sizes"] == [{**big, "in_stock": False}]
    back = {"name": "גדול", "clear": ["per_day"]}
    _do(s, "set_product_sizes", {"product_id": s.pid, "sizes": [back]})
    rows = s.db.query(ProductVariant).filter_by(product_id=s.product.id).all()
    assert [(str(r.id), r.daily_limit) for r in rows] == [(big["size_id"], None)]


@pytest.mark.parametrize(
    "sizes",
    [
        [{"name": "קטן"}, {"name": "קטן"}],
        [{"name": ""}],
        [{"name": "קטן", "price_ils": 0}],
        [{"name": "קטן", "per_day": 0}],
        [{"name": "קטן", "size_id": str(uuid.uuid4())}],
        [{"name": "קטן", "cost": 1}],
        [{"name": f"גודל {i}"} for i in range(11)],
    ],
)
def test_a_wrong_size_list_is_refused_at_the_preview(setup, sizes):
    _error(setup.call("set_product_sizes", {"product_id": setup.pid, "sizes": sizes}))
    setup.db.expire_all()
    assert setup.db.query(ProductVariant).count() == 0


def test_with_ordering_closed_a_daily_limit_neither_sets_nor_clears(setup, monkeypatch):
    s = setup
    sizes = [{"name": "קטן", "per_day": 4}, {"name": "גדול"}]
    _do(s, "set_product_sizes", {"product_id": s.pid, "sizes": sizes})
    monkeypatch.setattr(settings, "product_orders_enabled", False)
    for change in ({"per_day": 5}, {"clear": ["per_day"]}):
        args = {"product_id": s.pid, "sizes": [{"name": "קטן", **change}]}
        assert "not open yet" in _error(s.call("set_product_sizes", args))
    s.db.expire_all()
    limits = {v.name: v.daily_limit for v in s.db.query(ProductVariant)}
    assert limits == {"קטן": 4, "גדול": None}
    # The size's own details are the page's, and its limit stays.
    small = _ok(s.call("get_product_settings", {"product_id": s.pid}))["sizes"][0]
    renamed = {"size_id": small["size_id"], "name": "קטנה", "price_ils": 20}
    _do(s, "set_product_sizes", {"product_id": s.pid, "sizes": [renamed]})
    row = s.db.query(ProductVariant).one()
    assert (row.name, row.price_agorot, row.daily_limit) == ("קטנה", 2000, 4)


# --- add-on groups

SAUCES = {
    "name": "רטבים",
    "max_select": 2,
    "options": [
        {"name": "טחינה"},
        {
            "name": "חריף",
            "price_ils": 2.5,
            "size_prices": [{"size": "גדול", "price_ils": 4}],
        },
    ],
}


def test_a_group_is_added_changed_and_deleted(setup):
    s = setup
    preview, done = _do(s, "save_addon_group", {**SAUCES, "product_ids": [s.pid]})
    assert preview["before"]["group"] is None
    assert preview["after"]["group"]["group_id"] is None
    group = done["group"]
    assert group["products"] == [{"product_id": s.pid, "name": s.product.name}]
    assert group["options"][1]["size_prices"] == [{"size": "גדול", "price_ils": "4"}]
    listed = _ok(s.call("list_addon_groups", {}))
    assert listed["addon_groups"] == [group] and listed["total"] == 1
    # A new name for the group: the add-ons, their ids and products stay.
    gid = group["group_id"]
    _, done = _do(s, "save_addon_group", {"group_id": gid, "name": "תוספות"})
    assert done["group"] == {**group, "name": "תוספות"}
    # One add-on dropped, one kept by its name with its price.
    change = {"group_id": gid, "options": [{"name": "חריף"}], "product_ids": []}
    _, done = _do(s, "save_addon_group", change)
    assert done["group"]["options"] == [group["options"][1]]
    assert done["group"]["products"] == []
    preview, _ = _do(s, "delete_addon_group", {"group_id": gid})
    assert "cannot be undone" in preview["effect"]
    assert s.db.query(ProductOptionGroup).count() == 0


def test_a_preview_of_a_group_writes_nothing(setup):
    s = setup
    _ok(s.call("save_addon_group", {**SAUCES, "product_ids": [s.pid]}))
    s.db.expire_all()
    assert s.db.query(ProductOptionGroup).count() == 0


def test_an_add_on_runs_out_and_is_back(setup):
    s = setup
    _, done = _do(s, "save_addon_group", {**SAUCES, "product_ids": [s.pid]})
    group = done["group"]
    ids = {
        "group_id": group["group_id"],
        "option_id": group["options"][0]["option_id"],
    }
    preview, _ = _do(s, "set_addon_stock", {**ids, "in_stock": False})
    assert "1 product" in preview["effect"]
    options = s.db.query(ProductOptionGroup).one().options
    assert [o["in_stock"] for o in options] == [False, True]
    assert options[1]["price_agorot"] == 250


@pytest.mark.parametrize(
    "change",
    [
        {"min_select": 3, "max_select": 2},
        {"options": []},
        {"options": [{"name": "א"}, {"name": "א"}]},
        {"product_ids": [str(uuid.uuid4())]},
        {"options": [{"name": "א", "price_ils": -1}]},
        {"group_id": str(uuid.uuid4())},
    ],
)
def test_a_wrong_group_is_refused_at_the_preview(setup, change):
    _error(setup.call("save_addon_group", {**SAUCES, **change}))
    setup.db.expire_all()
    assert setup.db.query(ProductOptionGroup).count() == 0


# --- who and what


def test_another_business_is_never_reached(setup):
    s = setup
    other = Shop(s.db)
    theirs = (
        s.db.query(Product).filter(Product.producer_id == other.producer.id).first()
    )
    group = ProductOptionGroup(
        producer_id=other.producer.id,
        name="שלהם",
        options=[{"id": str(uuid.uuid4()), "name": "א"}],
    )
    s.db.add(group)
    s.db.commit()
    pid, gid = str(theirs.id), str(group.id)
    option = group.options[0]["id"]
    for tool, args in (
        ("get_product_settings", {"product_id": pid}),
        ("update_product_settings", {"product_ids": [s.pid, pid], "per_day": 3}),
        ("set_product_sizes", {"product_id": pid, "sizes": []}),
        ("save_addon_group", {"group_id": gid, "name": "שלי"}),
        ("save_addon_group", {**SAUCES, "product_ids": [pid]}),
        (
            "set_addon_stock",
            {"group_id": gid, "option_id": option, "in_stock": False},
        ),
        ("delete_addon_group", {"group_id": gid}),
    ):
        _error(s.call(tool, args))
    assert _ok(s.call("list_addon_groups", {}))["addon_groups"] == []


@pytest.mark.parametrize(
    ("tool", "args", "kind"),
    [
        ("set_product_sizes", {"sizes": [{"name": "קטן"}]}, "variants"),
        ("save_addon_group", SAUCES, "option_groups"),
    ],
)
def test_a_new_name_goes_through_the_text_check(setup, monkeypatch, tool, args, kind):
    s = setup
    seen = []

    def check(_tasks, _producer, before, after, asked, _test):
        seen.append((before, after, asked))

    monkeypatch.setattr(approved_edit_moderation, "check_list", check)
    if tool == "set_product_sizes":
        args = {**args, "product_id": s.pid}
    _do(s, tool, args)
    assert [k for *_, k in seen] == [kind]


def test_a_refused_name_writes_nothing(setup, monkeypatch):
    s = setup
    s.shop.producer.status = "approved"
    s.db.commit()
    monkeypatch.setattr(approved_edit_moderation, "moderate", lambda *_: "REJECTED")
    for tool, args in (
        ("set_product_sizes", {"product_id": s.pid, "sizes": [{"name": "קטן"}]}),
        ("save_addon_group", SAUCES),
    ):
        signed = _ok(s.call(tool, args))["confirm_token"]
        _error(s.call(tool, {**args, "confirm": True, "confirm_token": signed}))
    s.db.expire_all()
    assert s.db.query(ProductVariant).filter_by(product_id=s.product.id).count() == 0
    assert s.db.query(ProductOptionGroup).count() == 0


@pytest.mark.parametrize("tool", ["set_product_sizes", "save_addon_group"])
def test_a_dashboard_edit_after_the_preview_needs_a_new_yes(setup, tool):
    s = setup
    _, done = _do(s, "save_addon_group", {**SAUCES, "product_ids": [s.pid]})
    sizes = {"product_id": s.pid, "sizes": [{"name": "קטן"}, {"name": "גדול"}]}
    _do(s, "set_product_sizes", sizes)
    if tool == "save_addon_group":
        args = {"group_id": done["group"]["group_id"], "name": "אחר"}
        row = s.db.query(ProductOptionGroup).one()
    else:
        args = {"product_id": s.pid, "sizes": [{"name": "גדול"}]}
        row = s.db.query(ProductVariant).filter_by(name="גדול").one()
    signed = _ok(s.call(tool, args))["confirm_token"]
    row.name = "שם חדש"
    s.db.commit()
    sent = {**args, "confirm": True, "confirm_token": signed}
    assert "does not match" in _error(s.call(tool, sent))
    s.db.expire_all()
    assert row.name == "שם חדש"


def test_an_edit_during_the_text_check_is_not_overwritten(setup, monkeypatch):
    s = setup
    args = {"product_id": s.pid, "sizes": [{"name": "קטן"}]}
    signed = _ok(s.call("set_product_sizes", args))["confirm_token"]

    def meanwhile(*_):
        s.db.add(ProductVariant(product_id=s.product.id, name="מהלוח", position=0))
        s.db.commit()

    monkeypatch.setattr(approved_edit_moderation, "check_list", meanwhile)
    sent = {**args, "confirm": True, "confirm_token": signed}
    assert "does not match" in _error(s.call("set_product_sizes", sent))
    s.db.expire_all()
    rows = s.db.query(ProductVariant).filter_by(product_id=s.product.id)
    assert [r.name for r in rows] == ["מהלוח"]


# --- what else a size takes with it


def test_a_renamed_size_says_which_add_on_price_it_drops(setup):
    s = setup
    sizes = {"product_id": s.pid, "sizes": [{"name": "גדול"}]}
    _, done = _do(s, "set_product_sizes", sizes)
    size_id = done["sizes"][0]["size_id"]
    preview = _ok(s.call("save_addon_group", {**SAUCES, "product_ids": [s.pid]}))
    assert "do nothing" not in preview["effect"]
    _do(s, "save_addon_group", {**SAUCES, "product_ids": [s.pid]})
    rename = {"product_id": s.pid, "sizes": [{"size_id": size_id, "name": "ענק"}]}
    assert "\"חריף\" (גדול)" in _ok(s.call("set_product_sizes", rename))["effect"]


def test_an_add_on_price_for_a_size_nobody_has_is_said(setup):
    preview = _ok(
        setup.call("save_addon_group", {**SAUCES, "product_ids": [setup.pid]})
    )
    assert "do nothing: גדול" in preview["effect"]


def test_a_size_named_by_id_wins_over_a_new_one_with_its_name(setup):
    s = setup
    _, done = _do(
        s, "set_product_sizes", {"product_id": s.pid, "sizes": [{"name": "גדול"}]}
    )
    old = done["sizes"][0]["size_id"]
    both = [{"name": "גדול"}, {"size_id": old, "name": "ענק"}]
    _, done = _do(s, "set_product_sizes", {"product_id": s.pid, "sizes": both})
    assert [z["size_id"] == old for z in done["sizes"]] == [False, True]


# --- the product card's new fields


def test_vegan_and_milk_are_never_left_together(setup):
    s = setup
    _do(s, "update_product", {"product_id": s.pid, "vegan": True})
    args = {"product_id": s.pid, "allergens": ["milk"]}
    assert "vegan" in _error(s.call("update_product", args))
    _do(s, "update_product", {**args, "vegan": False})
    new = {"name": "סלט טונה", "vegetarian": True, "allergens": ["fish"]}
    assert "vegetarian" in _error(s.call("create_product", new))


def test_gluten_is_not_added_to_a_product_ticked_gluten_free(setup):
    s = setup
    s.product.is_gluten_free = True
    s.db.commit()
    args = {"product_id": s.pid, "allergens": ["gluten"]}
    assert "gluten free" in _error(s.call("update_product", args))


def test_a_change_too_long_to_describe_gets_no_button(monkeypatch):
    huge = {"confirm_token": "t", "after": {"x": "א" * 50_000}}
    monkeypatch.setattr(owner_assistant_tools, "_call_tool", lambda *_: (huge, False))
    text, is_error, change = owner_assistant_tools.run_for_model(
        None, "update_product_settings", {}
    )
    assert is_error is True and change is None and "smaller parts" in text


def test_the_grain_is_kept_only_beside_gluten(setup):
    s = setup
    args = {"product_id": s.pid, "allergens": ["gluten"], "gluten_detail": "כוסמין"}
    _, done = _do(s, "update_product", args)
    assert done["product"]["gluten_detail"] == "כוסמין"


def test_the_dashboard_assistant_has_these_tools():
    names = {t["name"] for t in owner_assistant_tools.model_tools()}
    assert {"set_product_sizes", "save_addon_group", "get_product_settings"} <= names
