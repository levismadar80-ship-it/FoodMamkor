"""MEH-4467 — «שכפול» of a product: POST /producers/me/products with `copy_of`.

What the form shows arrives in the body; the server adds what it does not show
(options, add-ons, group, ordering rules) and leaves behind what belongs to the
first product alone. Another business's product can never be the source.
"""

import uuid

import pytest
from fastapi import HTTPException

from app.models import Product
from app.models.catalog import ProductOptionGroup, ProductOptionLink, ProductVariant
from app.utils.clock import utc_now
from tests.conftest import auth_header, make_producer, make_user


@pytest.fixture
def cake(db):
    producer = make_producer(db)
    owner = make_user(db, role="producer")
    owner.producer_id = producer.id
    other = Product(producer_id=producer.id, name="קפה", price_min=12)
    db.add(other)
    db.flush()
    product = Product(
        producer_id=producer.id,
        name="עוגת גבינה",
        price_min=120,
        image_url="https://res.cloudinary.com/demo/image/upload/mehamakor/"
        + "a" * 32
        + ".jpg",
        group_id="g1",
        lead_days=2,
        daily_limit=5,
        min_order_qty=2,
        order_qty_step=2,
        pairs_with=[other.id],
        contains_alcohol=True,
        ships=False,
        in_stock=False,
        sale_price_agorot=9900,
        sale_started_at=utc_now(),
        packaging_supervisor="בד״ץ",
        packaging_stamp_status="approved",
        external_id="sku-1",
    )
    db.add(product)
    db.flush()
    group = ProductOptionGroup(
        producer_id=producer.id,
        name="תוספות",
        options=[{"id": str(uuid.uuid4()), "name": "פירות יער", "price_agorot": 500}],
    )
    db.add_all(
        [
            ProductVariant(
                product_id=product.id,
                name="גדולה",
                price_agorot=18000,
                cost_agorot=6000,
                daily_limit=3,
                in_stock=False,
                position=0,
                external_id="v-1",
            ),
            ProductVariant(product_id=product.id, name="קטנה", position=1),
            group,
        ]
    )
    db.flush()
    db.add(ProductOptionLink(product_id=product.id, group_id=group.id, position=0))
    db.commit()
    return owner, product, group


def _copy(client, owner, source_id, **body):
    return client.post(
        "/producers/me/products",
        params={"copy_of": str(source_id)},
        headers=auth_header(owner),
        json={
            "name": "עוגת שוקולד",
            "price_min": 130,
            **body,
        },
    )


def test_the_copy_takes_options_addons_and_ordering(client, db, cake):
    owner, source, group = cake
    res = _copy(client, owner, source.id, image_url=source.image_url)
    assert res.status_code == 201, res.text
    body = res.json()
    assert [v["name"] for v in body["variants"]] == ["גדולה", "קטנה"]
    assert [g["id"] for g in body["option_groups"]] == [str(group.id)]
    new = db.get(Product, uuid.UUID(body["id"]))
    assert (new.name, float(new.price_min)) == ("עוגת שוקולד", 130)
    for column in (
        "image_url", "group_id", "lead_days", "daily_limit", "min_order_qty",
        "order_qty_step", "pairs_with", "contains_alcohol",
    ):  # fmt: skip
        assert getattr(new, column) == getattr(source, column), column
    big = new.variants[0]
    assert (big.price_agorot, big.cost_agorot, big.daily_limit) == (18000, 6000, 3)


def test_what_belongs_to_the_first_product_stays_with_it(client, db, cake):
    owner, source, _ = cake
    new = db.get(Product, uuid.UUID(_copy(client, owner, source.id).json()["id"]))
    assert new.in_stock and new.variants[0].in_stock
    for column in (
        "sale_price_agorot", "sale_started_at", "packaging_supervisor",
        "packaging_stamp_status", "external_id", "connection_id",
    ):  # fmt: skip
        assert getattr(new, column) is None, column
    assert new.variants[0].external_id is None
    db.refresh(source)
    assert [v.name for v in source.variants] == ["גדולה", "קטנה"]
    assert len(source.option_links) == 1


def test_another_business_product_is_never_a_source(client, db, cake):
    _, source, _ = cake
    hers = make_producer(db, name="אחרת")
    stranger = make_user(db, role="producer")
    stranger.producer_id = hers.id
    db.commit()
    res = _copy(client, stranger, source.id, image_url=source.image_url)
    assert res.status_code == 404
    assert db.query(Product).filter(Product.producer_id == hers.id).count() == 0


def test_a_photo_that_is_not_the_source_s_is_still_refused(client, cake):
    owner, source, _ = cake
    res = _copy(
        client,
        owner,
        source.id,
        image_url="https://res.cloudinary.com/demo/image/upload/mehamakor/"
        + "b" * 32
        + ".jpg",
    )
    assert res.status_code == 403


def test_a_product_the_admin_hid_is_no_way_back(client, db, cake):
    owner, source, _ = cake
    source.hidden_by_admin_at = utc_now()
    db.commit()
    assert _copy(client, owner, source.id).status_code == 404


def test_what_she_could_not_take_off_the_copy_is_not_copied(client, db, cake):
    owner, source, _ = cake
    source.is_low_carb = True
    source.source_producer_id = make_producer(db, name="המשק").id
    source.price_min, source.price_range = None, "לפי משקל"
    db.commit()
    res = _copy(client, owner, source.id, price_min=None)
    new = db.get(Product, uuid.UUID(res.json()["id"]))
    assert not new.is_low_carb and new.source_producer_id is None
    assert new.price_range == "לפי משקל"


def test_a_quantity_rule_of_her_own_is_not_mixed_with_the_source_s(client, db, cake):
    owner, source, _ = cake
    res = _copy(client, owner, source.id, min_order_qty=3)
    assert res.status_code == 201, res.text
    new = db.get(Product, uuid.UUID(res.json()["id"]))
    assert (new.min_order_qty, new.order_qty_step, new.daily_limit) == (3, None, None)
    assert [v.daily_limit for v in new.variants] == [None, None]


def test_another_unit_leaves_the_options_and_the_rule_behind(client, db, cake):
    """«גדולה, 180 ₪» and «at least 2» were written for one whole cake."""
    owner, source, _ = cake
    res = _copy(client, owner, source.id, price_unit="kg")
    assert res.status_code == 201, res.text
    assert res.json()["variants"] == [] and res.json()["option_groups"] == []
    new = db.get(Product, uuid.UUID(res.json()["id"]))
    assert (new.min_order_qty, new.order_qty_step, new.daily_limit) == (None,) * 3
    assert new.lead_days == 2 and new.contains_alcohol


def test_a_new_price_leaves_the_old_label_and_a_size_without_a_price_follows_it(
    client, db, cake
):
    owner, source, _ = cake
    source.price_range = "120 ₪"
    db.commit()
    body = _copy(client, owner, source.id, price_min=95).json()
    new = db.get(Product, uuid.UUID(body["id"]))
    assert new.price_range is None
    source.price_min, source.price_range = None, "40 לקילו"
    db.commit()
    other = _copy(client, owner, source.id, price_min=None, price_unit="kg").json()
    assert db.get(Product, uuid.UUID(other["id"])).price_range is None
    assert [v.price_agorot for v in new.variants] == [18000, None]


def test_the_source_changed_while_the_form_was_open(client, db, cake):
    """The form was opened on the old product; the save reads it as it is now."""
    owner, source, _ = cake
    source.variants[0].price_agorot = 21000
    db.delete(source.variants[1])
    gone = source.pairs_with[0]
    db.query(Product).filter(Product.id == gone).delete()
    db.commit()
    new = db.get(Product, uuid.UUID(_copy(client, owner, source.id).json()["id"]))
    assert [(v.name, v.price_agorot) for v in new.variants] == [("גדולה", 21000)]
    assert new.pairs_with is None
    # The unit moved under her: what she sees is per unit, so no size of a kilo.
    source.price_unit = "kg"
    db.commit()
    late = _copy(client, owner, source.id, price_unit="unit").json()
    assert late["variants"] == [] and late["price_unit"] == "unit"


def test_a_failure_while_copying_saves_nothing(client, db, cake, monkeypatch):
    owner, source, _ = cake
    before = db.query(Product).count()

    def broken(*_, **__):
        raise HTTPException(status_code=409, detail="x")

    monkeypatch.setattr("app.services.product_copy._copy_options", broken)
    assert _copy(client, owner, source.id).status_code == 409
    db.rollback()
    assert db.query(Product).count() == before


def test_a_draft_or_missing_source_is_404(client, db, cake):
    owner, source, _ = cake
    source.is_draft = True
    db.commit()
    assert _copy(client, owner, source.id).status_code == 404
    assert _copy(client, owner, uuid.uuid4()).status_code == 404


def test_without_a_source_nothing_is_added(client, cake):
    owner, _, _ = cake
    res = client.post(
        "/producers/me/products", headers=auth_header(owner), json={"name": "לחם"}
    )
    assert res.status_code == 201, res.text
    assert res.json()["variants"] == []
