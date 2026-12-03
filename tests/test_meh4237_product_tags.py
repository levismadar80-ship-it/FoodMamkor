"""
Module:   test_meh4237_product_tags
Purpose:  MEH-4237 §6 part A — one closed list of diet tags (app/diet_tags.py)
          and a `product_tags` row per tag on a product, recording who set it.
          Part A only writes the rows; nothing reads them yet.
Touches:  POST/PUT /producers/me/products · POST /admin/producers/{id}/products
          · alembic 4237a1d0c9e2 (backfill).
Cells:    tags 0 / 1 / many on create · tick / untick / untouched on update ·
          an existing row keeps its source · an untouched tick with no row
          is `unknown` · the source CHECK and the unique pair hold · admin draft writes none ·
          deleting the product removes its rows · backfill marks every
          existing tick `unknown` and skips the withdrawn low-carb flag.
"""

import importlib.util
import uuid
from pathlib import Path

import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.diet_tags import DIET_TAGS, TAG_SOURCES, tag_for_column
from app.models.models import Product, ProductTag, User
from conftest import auth_header, make_producer, make_user

ROOT = Path(__file__).resolve().parents[1]
MIGRATION = next(
    (ROOT / "backend/alembic/versions").glob("*_4237a1d0c9e2_*.py")
)


def _owner(db):
    producer = make_producer(db)
    user = User(
        email=f"p{uuid.uuid4().hex[:8]}@test.com",
        name="Producer User",
        password_hash="hash",
        role="producer",
        is_producer=True,
        producer_id=producer.id,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user, producer


def _create(client, user, **flags):
    return client.post(
        "/producers/me/products",
        json={"name": "עוגיות טחינה", "price_min": 32, **flags},
        headers=auth_header(user),
    )


def _tags(db, product_id) -> dict[str, ProductTag]:
    db.expire_all()
    rows = db.query(ProductTag).filter(ProductTag.product_id == product_id).all()
    return {r.code: r for r in rows}


# --- the registry ---------------------------------------------------------


def test_every_registry_tag_names_a_real_product_column():
    columns = {c.name for c in Product.__table__.columns}
    assert len({t.code for t in DIET_TAGS}) == len(DIET_TAGS)
    for tag in DIET_TAGS:
        assert tag.column in columns, tag
        assert tag.claim in ("medical", "lifestyle"), tag


def test_low_carb_was_withdrawn_and_is_not_a_tag():
    # MEH-2047 withdrew «דל פחמימות» as a claim; the column outlives it.
    assert tag_for_column("is_low_carb") is None
    assert "is_low_carb" in {c.name for c in Product.__table__.columns}


def test_gluten_and_lactose_are_medical_vegan_is_lifestyle():
    claims = {t.code: t.claim for t in DIET_TAGS}
    assert claims["gluten_free"] == "medical"
    assert claims["lactose_free"] == "medical"
    assert claims["vegan"] == "lifestyle"
    assert claims["vegetarian"] == "lifestyle"


# --- create ---------------------------------------------------------------


def test_create_with_no_tag_writes_no_row(client, db):
    user, _ = _owner(db)
    r = _create(client, user)
    assert r.status_code == 201, r.text
    assert _tags(db, r.json()["id"]) == {}


def test_create_with_one_tag_records_the_owner(client, db):
    user, _ = _owner(db)
    r = _create(client, user, is_vegan=True)
    assert r.status_code == 201, r.text
    tags = _tags(db, r.json()["id"])
    assert set(tags) == {"vegan"}
    assert tags["vegan"].source == "owner"
    assert tags["vegan"].confirmed_by == user.id
    assert tags["vegan"].confirmed_at is not None


def test_create_with_many_tags_writes_one_row_each(client, db):
    user, _ = _owner(db)
    r = _create(
        client, user, is_vegan=True, is_gluten_free=True, is_no_added_sugar=True
    )
    assert r.status_code == 201, r.text
    assert set(_tags(db, r.json()["id"])) == {"vegan", "gluten_free", "no_added_sugar"}


def test_low_carb_tick_still_saves_the_column_but_writes_no_tag(client, db):
    user, _ = _owner(db)
    r = _create(client, user, is_low_carb=True)
    assert r.status_code == 201, r.text
    assert _tags(db, r.json()["id"]) == {}


# --- update ---------------------------------------------------------------


def test_untick_removes_the_row_and_tick_adds_one(client, db):
    user, _ = _owner(db)
    pid = _create(client, user, is_vegan=True).json()["id"]
    r = client.put(
        f"/producers/me/products/{pid}",
        json={"is_vegan": False, "is_lactose_free": True},
        headers=auth_header(user),
    )
    assert r.status_code == 200, r.text
    tags = _tags(db, pid)
    assert set(tags) == {"lactose_free"}
    assert tags["lactose_free"].source == "owner"


def test_an_update_that_leaves_a_tag_alone_keeps_its_source(client, db):
    # A row from the backfill says «we don't know who set this». Saving the
    # product name must not turn it into the owner's declaration: she never
    # looked at the box. Only part B's confirm step may do that.
    user, producer = _owner(db)
    product = Product(producer_id=producer.id, name="ממרח", is_vegan=True)
    db.add(product)
    db.flush()
    db.add(ProductTag(product_id=product.id, code="vegan", source="unknown"))
    db.commit()
    r = client.put(
        f"/producers/me/products/{product.id}",
        json={"name": "ממרח תמרים", "is_vegan": True},
        headers=auth_header(user),
    )
    assert r.status_code == 200, r.text
    tags = _tags(db, product.id)
    assert tags["vegan"].source == "unknown"
    assert tags["vegan"].confirmed_by is None


def test_an_untouched_tick_with_no_row_is_recorded_unknown_not_owner(client, db):
    # A tick saved by old code after the backfill, or by a seed, has no row.
    # Saving only the name must not turn it into her medical declaration.
    user, producer = _owner(db)
    product = Product(producer_id=producer.id, name="לחם", is_gluten_free=True)
    db.add(product)
    db.commit()
    r = client.put(
        f"/producers/me/products/{product.id}",
        json={"name": "לחם כוסמין"},
        headers=auth_header(user),
    )
    assert r.status_code == 200, r.text
    tags = _tags(db, product.id)
    assert tags["gluten_free"].source == "unknown"
    assert tags["gluten_free"].confirmed_by is None


def test_deleting_the_product_removes_its_tags(client, db):
    user, _ = _owner(db)
    pid = _create(client, user, is_vegan=True, is_gluten_free=True).json()["id"]
    r = client.delete(f"/producers/me/products/{pid}", headers=auth_header(user))
    assert r.status_code == 204, r.text
    assert _tags(db, pid) == {}


# --- the admin never declares a diet ----------------------------------------


def test_admin_draft_product_gets_no_tag(client, db):
    draft = make_producer(db, status="draft")
    admin = make_user(db, role="admin")
    r = client.post(
        f"/admin/producers/{draft.id}/products",
        json={"name": "לחם", "price_min": "20", "is_gluten_free": True, "is_vegan": True},
        headers=auth_header(admin),
    )
    assert r.status_code == 201, r.text
    assert _tags(db, r.json()["id"]) == {}


# --- the backfill -----------------------------------------------------------


def _backfill_sql() -> str:
    spec = importlib.util.spec_from_file_location("m4237", MIGRATION)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module.BACKFILL_SQL


def test_backfill_marks_every_existing_tick_unknown(db):
    producer = make_producer(db)
    both = Product(
        producer_id=producer.id, name="א", is_vegan=True, is_gluten_free=True
    )
    none = Product(producer_id=producer.id, name="ב")
    low_carb_only = Product(producer_id=producer.id, name="ג", is_low_carb=True)
    db.add_all([both, none, low_carb_only])
    db.commit()

    db.execute(text(_backfill_sql()))
    db.commit()

    assert {c: t.source for c, t in _tags(db, both.id).items()} == {
        "vegan": "unknown",
        "gluten_free": "unknown",
    }
    assert _tags(db, none.id) == {}
    assert _tags(db, low_carb_only.id) == {}


def test_backfill_twice_writes_nothing_new(db):
    producer = make_producer(db)
    p = Product(producer_id=producer.id, name="א", is_vegetarian=True)
    db.add(p)
    db.commit()
    db.execute(text(_backfill_sql()))
    db.execute(text(_backfill_sql()))
    db.commit()
    assert list(_tags(db, p.id)) == ["vegetarian"]


def _bare_product(db):
    producer = make_producer(db)
    p = Product(producer_id=producer.id, name="א")
    db.add(p)
    db.commit()
    return p


def test_every_source_in_the_registry_is_accepted_by_the_check(db):
    p = _bare_product(db)
    for i, source in enumerate(TAG_SOURCES):
        db.add(ProductTag(product_id=p.id, code=f"tag{i}", source=source))
    db.commit()
    assert sorted(t.source for t in _tags(db, p.id).values()) == sorted(TAG_SOURCES)


def test_a_source_outside_the_list_is_refused(db):
    p = _bare_product(db)
    db.add(ProductTag(product_id=p.id, code="vegan", source="ai"))
    with pytest.raises(IntegrityError) as exc:
        db.commit()
    assert "product_tags_source_check" in str(exc.value)
    db.rollback()


def test_the_same_tag_twice_on_one_product_is_refused(db):
    p = _bare_product(db)
    db.add(ProductTag(product_id=p.id, code="vegan", source="owner"))
    db.commit()
    db.add(ProductTag(product_id=p.id, code="vegan", source="unknown"))
    with pytest.raises(IntegrityError) as exc:
        db.commit()
    assert "uq_product_tags_product_code" in str(exc.value)
    db.rollback()
