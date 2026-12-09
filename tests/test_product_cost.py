"""
Module:   test_product_cost
Purpose:  MEH-3962 — a business enters what one unit of a product costs it
          (materials and packaging, and her own work), so the order card can
          show «נשאר לכם». The cost is hers: never on a public read.
Touches:  products.cost_materials_agorot, products.cost_labour_agorot
          (revision c6d3c555b20c).
Cells:    no cost by default · create with a cost · edit, and clear with null ·
          negative or over 10,000 ₪ refused on create and edit · the public
          page never carries it · only the owner schemas do · the CHECK holds
          without the schema.
"""

import pytest
from sqlalchemy.exc import IntegrityError

from app.models.models import Product
from conftest import auth_header
from test_meh2662_product_ingredients_allergens import _create, _owner

COST = {"cost_materials_agorot": 1250, "cost_labour_agorot": 800}


def _mine(client, user, pid):
    rows = client.get("/producers/me/products", headers=auth_header(user)).json()
    return next(p for p in rows if p["id"] == pid)


def test_a_new_product_has_no_cost(client, db):
    user, _ = _owner(db)
    r = _create(client, user)
    assert r.status_code == 201, r.text
    assert (r.json()["cost_materials_agorot"], r.json()["cost_labour_agorot"]) == (
        None,
        None,
    )


def test_the_owner_sets_edits_and_clears_the_cost(client, db):
    user, _ = _owner(db)
    pid = _create(client, user, **COST).json()["id"]
    assert _mine(client, user, pid)["cost_materials_agorot"] == 1250
    r = client.put(
        f"/producers/me/products/{pid}",
        json={"cost_labour_agorot": None, "cost_materials_agorot": 1400},
        headers=auth_header(user),
    )
    assert r.status_code == 200, r.text
    mine = _mine(client, user, pid)
    assert (mine["cost_materials_agorot"], mine["cost_labour_agorot"]) == (1400, None)
    # A save that leaves the cost out keeps it (exclude_unset).
    client.put(
        f"/producers/me/products/{pid}",
        json={"name": "לחם מחמצת שיפון"},
        headers=auth_header(user),
    )
    assert _mine(client, user, pid)["cost_materials_agorot"] == 1400


@pytest.mark.parametrize("field", ["cost_materials_agorot", "cost_labour_agorot"])
@pytest.mark.parametrize("bad", [-1, 1_000_001])
def test_a_cost_out_of_range_is_refused_on_create_and_edit(client, db, field, bad):
    user, _ = _owner(db)
    assert _create(client, user, **{field: bad}).status_code == 422
    pid = _create(client, user).json()["id"]
    r = client.put(
        f"/producers/me/products/{pid}", json={field: bad}, headers=auth_header(user)
    )
    assert r.status_code == 422, r.text


def test_the_top_of_the_range_is_kept(client, db):
    user, _ = _owner(db)
    r = _create(client, user, cost_materials_agorot=1_000_000)
    assert r.status_code == 201, r.text
    assert r.json()["cost_materials_agorot"] == 1_000_000


def test_the_public_page_never_shows_the_cost(client, db):
    user, producer = _owner(db)
    pid = _create(client, user, **COST).json()["id"]
    page = client.get(f"/producers/{producer.id}")
    assert page.status_code == 200, page.text
    product = next(p for p in page.json()["products"] if p["id"] == pid)
    assert "cost_materials_agorot" not in product
    assert "cost_labour_agorot" not in product


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("cost_labour_agorot", -5),
        ("cost_labour_agorot", 1_000_001),
        ("cost_materials_agorot", -5),
        ("cost_materials_agorot", 1_000_001),
    ],
)
def test_the_database_refuses_a_cost_out_of_range(db, field, value):
    _, producer = _owner(db)
    db.add(Product(producer_id=producer.id, name="ריבת תות", **{field: value}))
    with pytest.raises(IntegrityError, match=f"products_{field}_check"):
        db.commit()
    db.rollback()


# The schemas that may carry a cost. A public read that inherits one of these
# fields (or a new response that adds them) turns this red.
COST_SCHEMAS = {"OwnerProductOut", "ProductCreate", "ProductUpdate", "MenuProductIn"}


def test_only_the_owner_schemas_carry_the_cost():
    from app.main import app

    schemas = app.openapi()["components"]["schemas"]
    carriers = {
        name
        for name, schema in schemas.items()
        if {"cost_materials_agorot", "cost_labour_agorot"}
        & set(schema.get("properties", {}))
    }
    assert carriers, "control: no schema carries the cost, so this check reads nothing"
    assert carriers <= COST_SCHEMAS, carriers - COST_SCHEMAS
