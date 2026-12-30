"""MEH-4467 — one price change for several products: what the owner sees is
what is saved, every price of a product moves, and a product whose new price
would be out of bounds stays as it is."""

import uuid
from datetime import timedelta

import pytest

from app.models.catalog import Product, ProductVariant
from app.models.catalog_sync import CatalogConnection
from app.schemas.product_bulk_price import BulkPriceIn
from app.services.product_bulk_price import new_price
from app.utils.clock import utc_now
from tests.conftest import auth_header, make_producer, make_user

URL = "/producers/me/product-prices"


@pytest.fixture
def shop(db):
    producer = make_producer(db)
    owner = make_user(db, role="producer")
    owner.producer_id = producer.id
    db.commit()

    def add(name="לחם", price_min=27, sizes=(), **more):
        p = Product(producer_id=producer.id, name=name, price_min=price_min, **more)
        db.add(p)
        db.flush()
        for i, (size, agorot) in enumerate(sizes):
            db.add(
                ProductVariant(
                    product_id=p.id, name=size, price_agorot=agorot, position=i
                )
            )
        db.commit()
        db.refresh(p)
        return p

    return owner, add


def _ask(client, owner, products, **change):
    body = {"product_ids": [str(p.id) for p in products], "direction": "up", **change}
    res = client.post(f"{URL}/preview", headers=auth_header(owner), json=body)
    return body, res


def _save(client, owner, body, seen):
    return client.put(URL, headers=auth_header(owner), json={**body, "seen": seen})


def _after(res):
    return [[p["after_agorot"] for p in r["prices"]] for r in res.json()["rows"]]


@pytest.mark.parametrize(
    ("change", "expected"),
    [
        ({"percent": 5}, 2840),  # 28.35, half a coin up
        ({"percent": 5, "direction": "down"}, 2570),  # 25.65 → 25.70
        ({"percent": 90}, 5130),
        ({"percent": 90, "direction": "down"}, 270),
        ({"amount_agorot": 199}, 2899),  # an amount is exact
        ({"amount_agorot": 200, "direction": "down"}, 2500),
    ],
)
def test_how_a_price_moves(client, shop, change, expected):
    owner, add = shop
    _, res = _ask(client, owner, [add()], **change)
    assert res.status_code == 200, res.text
    assert _after(res) == [[expected]]


def test_the_preview_saves_nothing_and_the_save_writes_it(client, db, shop):
    owner, add = shop
    bread = add()
    cake = add("עוגה", 100, [("גדולה", 18000), ("קטנה", None)], price_max=150)
    other = add("קפה", 12)
    body, res = _ask(client, owner, [cake, bread], percent=10)
    assert _after(res) == [[11000, 16500, 19800], [2970]]
    db.expire_all()
    assert (float(bread.price_min), cake.variants[0].price_agorot) == (27, 18000)

    saved = _save(client, owner, body, res.json()["seen"])
    assert saved.status_code == 200, saved.text
    assert [p["id"] for p in saved.json()] == [str(cake.id), str(bread.id)]
    db.expire_all()
    assert (float(cake.price_min), float(cake.price_max)) == (110, 165)
    assert [v.price_agorot for v in cake.variants] == [19800, None]
    assert (float(bread.price_min), float(other.price_min)) == (29.7, 12)


def test_a_product_that_cannot_change_stays_and_says_why(client, db, shop):
    owner, add = shop
    cheap = add("שקית", 1.5)
    # One size out of bounds holds the whole product.
    mixed = add("מארז", 50, [("קטן", 150)])
    no_price = add("עוגה בהזמנה", None)
    fine = add()
    body, res = _ask(
        client,
        owner,
        [cheap, mixed, no_price, fine],
        amount_agorot=100,
        direction="down",
    )
    assert [r["problem"] for r in res.json()["rows"]] == [
        "out_of_range",
        "out_of_range",
        "no_price",
        None,
    ]
    saved = _save(client, owner, body, res.json()["seen"])
    assert [p["id"] for p in saved.json()] == [str(fine.id)]
    db.expire_all()
    assert (float(cheap.price_min), float(mixed.price_min)) == (1.5, 50)
    assert no_price.price_min is None

    _, res = _ask(client, owner, [cheap], percent=1)
    assert res.json()["rows"][0]["problem"] == "same"


def test_a_price_that_changed_since_the_preview_is_not_overwritten(client, db, shop):
    owner, add = shop
    bread = add()
    body, res = _ask(client, owner, [bread], percent=10)
    bread.price_min = 30
    db.commit()
    saved = _save(client, owner, body, res.json()["seen"])
    assert saved.status_code == 409
    assert saved.json()["detail"]["code"] == "product_prices_changed"
    db.expire_all()
    assert float(bread.price_min) == 30
    # The same tap twice: the second one is not a second raise.
    body, res = _ask(client, owner, [bread], percent=10)
    assert _save(client, owner, body, res.json()["seen"]).status_code == 200
    assert _save(client, owner, body, res.json()["seen"]).status_code == 409
    db.expire_all()
    assert float(bread.price_min) == 33


def test_a_running_sale_ends_and_the_row_says_so(client, db, shop):
    owner, add = shop
    now = utc_now()
    on_sale = add(
        sale_price_agorot=2000,
        sale_started_at=now - timedelta(days=1),
        sale_ends_at=now + timedelta(days=5),
    )
    deal = add("עוגיות", 40, multi_buy_qty=3, multi_buy_price_agorot=10000)
    body, res = _ask(client, owner, [on_sale, deal], percent=20, direction="down")
    rows = res.json()["rows"]
    assert [(r["ends_sale"], r["hides_deal"]) for r in rows] == [
        (True, False),
        (False, True),
    ]
    assert rows[1]["multi_buy"] is None
    saved = _save(client, owner, body, res.json()["seen"]).json()
    assert saved[0]["sale"] is None and saved[1]["multi_buy"] is None


def test_a_hidden_quantity_deal_that_comes_back_is_shown_first(client, db, shop):
    owner, add = shop
    # 3 for 100 is no deal at 30 each, and is one again at 36.
    hidden = add(price_min=30, multi_buy_qty=3, multi_buy_price_agorot=10000)
    kept = add("עוגיות", 40, multi_buy_qty=3, multi_buy_price_agorot=10000)
    still = add("עוגה", 20, multi_buy_qty=3, multi_buy_price_agorot=10000)
    body, res = _ask(client, owner, [hidden, kept, still], percent=20)
    deal = {"qty": 3, "price_agorot": 10000}
    assert [
        (r["multi_buy"], r["shows_deal"], r["hides_deal"]) for r in res.json()["rows"]
    ] == [(deal, True, False), (deal, False, False), (None, False, False)]
    saved = _save(client, owner, body, res.json()["seen"])
    assert [p["multi_buy"] for p in saved.json()] == [deal, deal, None]


def test_a_range_that_becomes_one_price_can_have_its_deal_again(client, shop):
    owner, add = shop
    # 1.20 to 1.25 less 10%: both ends are 1.10.
    bread = add(
        price_min=1.2, price_max=1.25, qty_discounts=[{"min_qty": 3, "percent": 10}]
    )
    body, res = _ask(client, owner, [bread], percent=10, direction="down")
    row = res.json()["rows"][0]
    assert (row["shows_deal"], row["qty_discounts"][0]["percent"]) == (True, 10)
    saved = _save(client, owner, body, res.json()["seen"]).json()[0]
    assert saved["qty_discounts"] == row["qty_discounts"]


def test_a_deal_that_changed_since_the_preview_is_shown_again(client, db, shop):
    owner, add = shop
    bread = add(price_min=30, multi_buy_qty=3, multi_buy_price_agorot=10000)
    body, res = _ask(client, owner, [bread], percent=20)
    bread.multi_buy_price_agorot = 9500
    db.commit()
    assert _save(client, owner, body, res.json()["seen"]).status_code == 409
    db.expire_all()
    assert float(bread.price_min) == 30

    _, res = _ask(client, owner, [bread], percent=20)
    assert res.json()["rows"][0]["multi_buy"]["price_agorot"] == 9500
    # Still hidden either way: the offer is the same, and so is the preview.
    _, before = _ask(client, owner, [bread], percent=1)
    bread.multi_buy_price_agorot = 9900
    db.commit()
    _, after = _ask(client, owner, [bread], percent=1)
    assert before.json()["seen"] == after.json()["seen"]


@pytest.mark.parametrize(
    "deal",
    [
        {"multi_buy_qty": 3, "multi_buy_price_agorot": 7000},
        {"qty_discounts": [{"min_qty": 3, "percent": 10}]},
    ],
)
def test_the_end_of_a_sale_brings_the_quantity_deal_back(client, db, shop, deal):
    owner, add = shop
    now = utc_now()
    bread = add(
        sale_price_agorot=2000,
        sale_started_at=now - timedelta(days=1),
        sale_ends_at=now + timedelta(days=5),
        **deal,
    )
    body, res = _ask(client, owner, [bread], percent=10)
    row = res.json()["rows"][0]
    assert (row["ends_sale"], row["shows_deal"]) == (True, True)
    saved = _save(client, owner, body, res.json()["seen"]).json()[0]
    for field in ("multi_buy", "qty_discounts"):
        assert saved[field] == row[field]


def test_a_price_from_a_sheet_stays_hers(client, db, shop):
    owner, add = shop
    bread = add()
    row = CatalogConnection(
        producer_id=owner.producer_id,
        kind="sheet",
        source_key="k",
        source_url="https://x",
        consent_at=utc_now(),
    )
    db.add(row)
    db.flush()
    bread.connection_id = row.id
    db.commit()
    body, res = _ask(client, owner, [bread], percent=10)
    assert _save(client, owner, body, res.json()["seen"]).status_code == 200
    db.expire_all()
    assert bread.owner_edited_fields == ["price_min"]


def test_only_her_own_published_products(client, db, shop):
    owner, add = shop
    mine, draft = add(), add("טיוטה", is_draft=True)
    hers = Product(producer_id=make_producer(db, name="אחרת").id, name="x", price_min=9)
    db.add(hers)
    db.commit()
    for bad in (draft, hers):
        body, res = _ask(client, owner, [mine, bad], percent=10)
        assert res.status_code == 404
        assert _save(client, owner, body, "x").status_code == 404
    db.expire_all()
    assert (float(mine.price_min), float(hers.price_min)) == (27, 9)


@pytest.mark.parametrize(
    ("agorot", "direction"), [(199, "down"), (399, "down"), (101, "up")]
)
def test_rounding_never_turns_the_change_around(agorot, direction):
    change = BulkPriceIn(product_ids=[uuid.uuid4()], direction=direction, percent=1)
    assert new_price(agorot, change) == agorot


@pytest.mark.parametrize(
    "change",
    [
        {},
        {"percent": 5, "amount_agorot": 100},
        {"percent": 0},
        {"percent": 91},
        {"amount_agorot": 0},
        {"percent": 5, "product_ids": []},
        {"percent": 5, "product_ids": [str(uuid.uuid4())] * 101},
    ],
)
def test_a_change_that_says_nothing_is_refused(client, shop, change):
    owner, add = shop
    _, res = _ask(client, owner, [add()], **change)
    assert res.status_code == 422
