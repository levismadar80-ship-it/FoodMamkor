"""«מתאים גם»: up to three of her own products the owner names beside one.

Cells: none / one / three / four · her own, itself, another business's · saved,
kept when not sent, cleared · on the buyer's menu only while the other product
is sold there · an AI app reads, sets and clears it.
"""

import uuid
from datetime import date

import pytest
from sqlalchemy.exc import IntegrityError

from app.models.models import Product, ProductVariant
from tests.conftest import auth_header, make_user
from tests.test_meh3263_order_route import Shop, flag_on  # noqa: F401 — fixtures
from tests.test_owner_mcp_page_writes import _call, _confirm, _error, _ok, _token


def _more(db, shop, *names, **fields):
    rows = [
        Product(
            producer_id=shop.bread.producer_id,
            name=name,
            price_min=20,
            is_orderable=True,
            **fields,
        )
        for name in names
    ]
    db.add_all(rows)
    db.commit()
    return rows


def _put(client, shop, headers=None, **change):
    body = {"is_orderable": True, "in_stock": True, "contains_alcohol": False}
    return client.put(
        f"/producers/me/products/{shop.bread.id}/ordering",
        json={**body, **change},
        headers=headers if headers is not None else shop.headers,
    )


def _ids(*products):
    return [str(p.id) for p in products]


def _on_menu(client, shop):
    menu = client.get(f"/producers/{shop.bread.producer_id}/order-menu").json()
    row = next(p for p in menu["products"] if p["id"] == str(shop.bread.id))
    return row["pairs_with"]


def test_the_owner_sets_keeps_and_clears_them(client, db, flag_on):  # noqa: F811
    shop = Shop(db)
    jam, cheese, oil = _more(db, shop, "ריבה", "גבינה", "שמן")
    # In her order, and one named twice is kept once.
    saved = _put(client, shop, pairs_with=_ids(oil, jam, oil))
    assert saved.status_code == 200, saved.text
    assert saved.json()["pairs_with"] == _ids(oil, jam)
    # An orders tab loaded before this field existed does not send it.
    assert _put(client, shop).json()["pairs_with"] == _ids(oil, jam)
    listed = client.get("/producers/me/products/ordering", headers=shop.headers).json()
    row = next(p for p in listed["products"] if p["id"] == str(shop.bread.id))
    assert row["pairs_with"] == _ids(oil, jam)
    assert _on_menu(client, shop) == _ids(oil, jam)
    assert _put(client, shop, pairs_with=_ids(jam, cheese, oil)).status_code == 200
    assert not _put(client, shop, pairs_with=[]).json()["pairs_with"]
    assert _on_menu(client, shop) == []


def test_only_other_products_of_the_same_business(client, db, flag_on):  # noqa: F811
    shop, other = Shop(db), Shop(db)
    extra = _more(db, shop, "א", "ב", "ג", "ד")
    for bad in (_ids(shop.bread), _ids(other.bread), [str(uuid.uuid4())]):
        refused = _put(client, shop, pairs_with=bad)
        assert refused.status_code == 422
        assert refused.json()["detail"]["code"] == "product_pair_not_own"
    assert _put(client, shop, pairs_with=_ids(*extra)).status_code == 422
    stranger = make_user(db)
    assert (
        _put(
            client, shop, headers=auth_header(stranger), pairs_with=_ids(extra[0])
        ).status_code
        == 403
    )
    db.expire_all()
    assert shop.bread.pairs_with is None


@pytest.mark.parametrize("gone", ["closed", "draft", "deleted"])
def test_a_product_that_is_not_sold_here_is_not_offered(client, db, flag_on, gone):  # noqa: F811
    shop = Shop(db)
    jam, cheese = _more(db, shop, "ריבה", "גבינה")
    both = _ids(jam, cheese)
    _put(client, shop, pairs_with=both)
    if gone == "deleted":
        db.delete(jam)
    elif gone == "draft":
        jam.is_draft = True
    else:
        jam.is_orderable = False
    db.commit()
    assert _on_menu(client, shop) == _ids(cheese)
    # A screen that still shows it saves with no refusal; a gone one drops out.
    again = _put(client, shop, pairs_with=both)
    assert again.status_code == 200, again.text
    assert again.json()["pairs_with"] == (both if gone == "closed" else both[1:])


def test_the_list_says_which_can_be_offered(client, db, flag_on):  # noqa: F811
    shop = Shop(db)
    _more(db, shop, "ריבה")
    _more(db, shop, "יין", contains_alcohol=True)
    _more(db, shop, "נגמר", available_until=date(2020, 1, 1))
    _more(db, shop, "טיוטה", is_draft=True)
    (cake,) = _more(db, shop, "עוגה")
    db.add_all(
        ProductVariant(product_id=cake.id, name=n, position=i)
        for i, n in enumerate(("קטנה", "גדולה"))
    )
    db.commit()
    listed = client.get("/producers/me/products/ordering", headers=shop.headers).json()
    names = {p["name"]: p["can_pair"] for p in listed["products"]}
    assert "טיוטה" not in names
    assert {n: names[n] for n in ("ריבה", "יין", "נגמר", "עוגה")} == {
        "ריבה": True,
        "יין": False,
        "נגמר": False,
        "עוגה": False,
    }


def test_the_product_form_writes_them_by_the_same_rule(client, db):
    shop = Shop(db)
    (jam,) = _more(db, shop, "ריבה")
    url = f"/producers/me/products/{shop.bread.id}"
    pid = shop.bread.id

    def put(**body):
        return client.put(url, json=body, headers=shop.headers)

    def stored():
        db.expire_all()
        return db.get(Product, pid).pairs_with

    assert put(pairs_with=_ids(jam)).status_code == 200
    assert stored() == [jam.id]
    # A form that does not know the field leaves it as it was.
    assert put(name="לחם כפרי").status_code == 200
    assert stored() == [jam.id]
    assert put(pairs_with=[str(pid)]).status_code == 422
    assert put(pairs_with=[]).status_code == 200
    assert stored() is None


def test_the_database_holds_three(db):
    shop = Shop(db)
    shop.bread.pairs_with = [uuid.uuid4() for _ in range(4)]
    with pytest.raises(IntegrityError):
        db.commit()
    db.rollback()


def test_an_ai_app_of_the_owner_reads_sets_and_clears_them(client, db):
    shop, token = _token(client, db)
    pid = str(shop.bread.id)
    (jam,) = _more(db, shop, "ריבה")
    saved = _ok(
        _confirm(
            client,
            token,
            "update_product",
            {"product_id": pid, "goes_with": _ids(jam)},
        )
    )
    assert saved["product"]["goes_with"] == _ids(jam)
    # A partner she deleted since is not named.
    shop.bread.pairs_with = [*_ids(jam), str(uuid.uuid4())]
    db.commit()
    listed = _ok(_call(client, token, "list_my_products", {}))["products"]
    assert next(p for p in listed if p["id"] == pid)["goes_with"] == _ids(jam)
    # Refused at the preview, before anything is asked of her.
    _error(
        _call(client, token, "update_product", {"product_id": pid, "goes_with": [pid]})
    )
    _ok(
        _confirm(
            client, token, "update_product", {"product_id": pid, "clear": ["goes_with"]}
        )
    )
    listed = _ok(_call(client, token, "list_my_products", {}))["products"]
    assert not next(p for p in listed if p["id"] == pid).get("goes_with")
    # A new product has no partners yet.
    _error(
        _call(client, token, "create_product", {"name": "חדש", "goes_with": _ids(jam)})
    )
