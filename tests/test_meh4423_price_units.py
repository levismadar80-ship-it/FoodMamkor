"""MEH-4423 — six more price units: jar, liter, tray, pan, loaf, person.

The business-types audit (docs/audits/2026-12-business-types-features.md §3)
found eggs, honey, cooked food, oil, bread and catering could not say what
their price is per. One vocabulary (PRODUCT_PRICE_UNITS) feeds the model
CHECKs, the schema Literal, the frontend list, both message files and
revision 9ac559e2a63a; these tests pin them together and show the new units
are counted, not weighed.
"""

import json
import re
import typing
import uuid
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace

import pytest
from sqlalchemy import CheckConstraint

from app.models import Product
from app.models.product_orders import (
    PRODUCT_PRICE_UNITS,
    WEIGHED_PRICE_UNITS,
    ProductOrderItem,
)
from app.schemas.product_order_offer import PriceUnit
from tests.conftest import auth_header, make_producer, make_user

REPO = Path(__file__).resolve().parents[1]
REVISION = (
    REPO / "backend/alembic/versions/20261208_1000_9ac559e2a63a_meh4423_price_units.py"
)
NEW = ("jar", "liter", "tray", "pan", "loaf", "person")


def _quoted(fragment: str) -> tuple[str, ...]:
    return tuple(re.findall(r"'([a-z0-9]+)'", fragment))


def test_the_new_units_are_in_the_vocabulary_and_counted():
    assert PRODUCT_PRICE_UNITS[6:] == NEW
    assert not set(NEW) & set(WEIGHED_PRICE_UNITS)


def test_every_copy_of_the_vocabulary_is_the_model_tuple():
    assert typing.get_args(PriceUnit) == PRODUCT_PRICE_UNITS
    found = re.search(r'^_UNITS = "(.*?)"', REVISION.read_text(encoding="utf-8"), re.M)
    assert found and _quoted(found.group(1)) == PRODUCT_PRICE_UNITS
    for model in (Product, ProductOrderItem):
        checks = [
            str(c.sqltext)
            for c in model.__table__.constraints
            if isinstance(c, CheckConstraint) and "price_unit" in str(c.sqltext)
        ]
        assert len(checks) == 1 and _quoted(checks[0]) == PRODUCT_PRICE_UNITS, model
    source = (REPO / "frontend/lib/server-lists.js").read_text(encoding="utf-8")
    listed = re.search(r"const PRICE_UNITS = .*?\(\[(.*?)\]\)", source)
    assert (
        listed
        and tuple(re.findall(r'"([a-z0-9]+)"', listed.group(1))) == PRODUCT_PRICE_UNITS
    )


@pytest.mark.parametrize("lang", ["he", "en"])
def test_every_unit_has_a_label(lang):
    messages = json.loads(
        (REPO / f"frontend/messages/{lang}.json").read_text(encoding="utf-8")
    )
    assert tuple(messages["price_unit"]) == PRODUCT_PRICE_UNITS


@pytest.mark.parametrize(
    ("raw", "unit"),
    [
        ("צנצנת", "jar"),
        ("לליטר", "liter"),
        ("מגש", "tray"),
        ("לתבנית", "pan"),
        ("כיכר", "loaf"),
        ("לאדם", "person"),
    ],
)
def test_the_import_reads_the_new_words(raw, unit):
    from app.services.product_import import _unit

    assert _unit(raw)[0] == unit


@pytest.mark.parametrize("unit", NEW)
def test_a_rescue_item_takes_a_fixed_price_in_a_new_unit(unit):
    from app.services.rescue_items import regular_price_agorot

    product = SimpleNamespace(
        price_min=Decimal("32"), price_max=None, price_unit=unit, variants=[]
    )
    assert regular_price_agorot(product) == 3200


def test_a_weighed_rescue_item_still_has_no_fixed_price():
    from app.services.rescue_items import regular_price_agorot

    product = SimpleNamespace(
        price_min=Decimal("32"), price_max=None, price_unit="kg", variants=[]
    )
    assert regular_price_agorot(product) is None


@pytest.mark.parametrize("unit", NEW)
def test_the_owner_saves_a_product_in_a_new_unit(client, db, unit):
    producer = make_producer(db, name=f"מאפייה {uuid.uuid4().hex[:6]}")
    owner = make_user(db, role="producer", email=f"o{uuid.uuid4().hex[:8]}@example.com")
    owner.producer_id = producer.id
    owner.is_producer = True
    db.commit()
    res = client.post(
        "/producers/me/products",
        json={"name": "מוצר לבדיקה", "price_min": 32, "price_unit": unit},
        headers=auth_header(owner),
    )
    assert res.status_code in (200, 201), res.text
    assert res.json()["price_unit"] == unit
