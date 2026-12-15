"""MEH-3962 persona days: backend/scripts/seed_persona_demos.py, a step of the
shared seed chain (start-local-backend.sh and reset_staging.SEED_CHAIN), makes
the farm that sells by weight, the cake maker that takes custom requests, and
buyers whose phones need no code. Specs 75 and 76 read all three.
"""

import importlib.util
import sys
from pathlib import Path

import pytest

from app.models import Category, Producer, Product, User
from app.models.product_orders import ProducerOrderSettings
from app.services import product_order_menu

SCRIPT = Path(__file__).resolve().parents[1] / "backend/scripts/seed_persona_demos.py"


def _load():
    spec = importlib.util.spec_from_file_location("seed_persona_demos", SCRIPT)
    mod = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = mod
    spec.loader.exec_module(mod)
    return mod


@pytest.fixture
def categories(db):
    seed = _load()
    for business in seed.BUSINESSES:
        name = business["category"]
        if db.query(Category).filter(Category.name == name).first() is None:
            db.add(Category(name=name))
    db.commit()


def test_both_take_orders_with_the_shapes_the_specs_read(db, categories, monkeypatch):
    seed = _load()
    farm, cake = seed.seed_persona_demos(db, "pw-owner-x", "pw-buyer-x")
    monkeypatch.setattr(product_order_menu.settings, "product_orders_enabled", True)
    for producer in (farm, cake):
        assert product_order_menu.takes_site_orders(db, producer) is True

    units = {
        p.name: p.price_unit for p in db.query(Product).filter_by(producer_id=farm.id)
    }
    assert sorted(units.values()) == ["100g", "kg", "unit"]
    settings = db.query(ProducerOrderSettings).filter_by(producer_id=cake.id).one()
    assert settings.custom_requests is True
    assert settings.custom_lead_days == seed.CAKE_LEAD_DAYS
    farm_settings = db.query(ProducerOrderSettings).filter_by(producer_id=farm.id).one()
    assert farm_settings.custom_requests is False

    for producer, email in ((farm, seed.FARM_OWNER), (cake, seed.CAKE_OWNER)):
        assert (
            db.query(User).filter(User.email == email).one().producer_id == producer.id
        )
    phones = set()
    for n in range(seed.BUYERS):
        buyer = db.query(User).filter(User.email == seed.buyer_email(n)).one()
        assert buyer.phone_verified is True
        assert buyer.role == "consumer"
        phones.add(buyer.phone)
    assert len(phones) == seed.BUYERS  # one codeless budget each


def test_a_second_run_creates_nothing_new(db, categories):
    seed = _load()
    farm, cake = seed.seed_persona_demos(db, "pw-owner-x", "pw-buyer-x")
    again = seed.seed_persona_demos(db, "pw-owner-y", "pw-buyer-y")
    assert (again[0].id, again[1].id) == (farm.id, cake.id)
    slugs = [seed.FARM_SLUG, seed.CAKE_SLUG]
    assert db.query(Producer).filter(Producer.slug.in_(slugs)).count() == 2
    assert db.query(Product).filter(Product.producer_id == farm.id).count() == len(
        seed.FARM_PRODUCTS
    )
