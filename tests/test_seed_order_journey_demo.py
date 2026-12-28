"""MEH-4084: the PR E2E backend's order-taking business. The seed is a step of
the shared seed chain (start-local-backend.sh and reset_staging.SEED_CHAIN), so
the property that keeps staging safe is tested here: on a host that is not
local it writes nothing and returns. On a local DB the business takes orders
and has a menu (what flows/57-order-journey needs), and a second run creates
nothing new.
"""

import importlib.util
import sys
from pathlib import Path

import pytest

from app.config import settings
from app.models import Category, Product, Producer, User
from app.models.product_orders import ProducerOrderSettings, ProducerOrderWindow
from app.services import product_order_menu

SCRIPT = (
    Path(__file__).resolve().parents[1] / "backend/scripts/seed_order_journey_demo.py"
)


def _load():
    spec = importlib.util.spec_from_file_location("seed_order_journey_demo", SCRIPT)
    mod = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = mod
    spec.loader.exec_module(mod)
    return mod


@pytest.fixture
def category(db):
    seed = _load()
    found = db.query(Category).filter(Category.name == seed.CATEGORY_NAME).first()
    if found is None:
        found = Category(name=seed.CATEGORY_NAME)
        db.add(found)
        db.commit()
    return found


def test_the_business_takes_orders_and_has_a_menu(db, category, monkeypatch):
    seed = _load()
    producer = seed.seed_order_journey(db, "pw-4084-x")
    monkeypatch.setattr(settings, "product_orders_enabled", True)
    assert product_order_menu.takes_site_orders(db, producer) is True
    assert db.query(ProducerOrderWindow).filter_by(producer_id=producer.id).count() == 7
    owner = db.query(User).filter(User.email == seed.OWNER_EMAIL).one()
    assert owner.producer_id == producer.id


def test_a_second_run_creates_nothing_new(db, category):
    seed = _load()
    first = seed.seed_order_journey(db, "pw-4084-x")
    again = seed.seed_order_journey(db, "pw-4084-y")
    assert again.id == first.id
    assert db.query(Producer).filter(Producer.slug == seed.ORDER_SLUG).count() == 1
    assert db.query(Product).filter(Product.producer_id == first.id).count() == len(
        seed.PRODUCTS
    )
    assert db.query(ProducerOrderSettings).filter_by(producer_id=first.id).count() == 1
    assert db.query(User).filter(User.email == seed.OWNER_EMAIL).count() == 1


@pytest.mark.parametrize("host", ["staging-db.railway.internal", ""])
def test_on_a_host_that_is_not_local_it_writes_nothing(db, monkeypatch, capsys, host):
    seed = _load()
    monkeypatch.setattr(seed, "_db_host", lambda: host)
    monkeypatch.delenv(
        seed.PASSWORD_ENV, raising=False
    )  # no exit for a missing password either

    def no_session():
        raise AssertionError("opened a DB session on a non-local host")

    monkeypatch.setattr(seed, "SessionLocal", no_session)
    seed.main()
    assert "skipped" in capsys.readouterr().out
    assert db.query(Producer).filter(Producer.slug == seed.ORDER_SLUG).count() == 0
