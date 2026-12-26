"""MEH-3962 persona days: backend/scripts/seed_persona_demos.py, a step of the
shared seed chain (start-local-backend.sh and reset_staging.SEED_CHAIN), makes
the farm that sells by weight, the cake maker that takes custom requests, and
buyers whose phones need no code. Specs 75 and 76 read all three.
"""

import importlib.util
import sys
from pathlib import Path

import pytest

from app.config import settings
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
    monkeypatch.setattr(settings, "product_orders_enabled", True)
    for producer in (farm, cake):
        assert product_order_menu.takes_site_orders(db, producer) is True

    units = {
        p.name: p.price_unit for p in db.query(Product).filter_by(producer_id=farm.id)
    }
    assert sorted(units.values()) == ["100g", "kg", "unit"]
    cake_settings = db.query(ProducerOrderSettings).filter_by(producer_id=cake.id).one()
    assert cake_settings.custom_requests is True
    assert cake_settings.custom_lead_days == seed.CAKE_LEAD_DAYS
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


# Append to tests/test_seed_persona_demos.py after applying the hardening transform
# This is a replay of the previously exercised test set. Run pinned Ruff format/check.


def _setup_local_entry(seed, monkeypatch):
    from types import SimpleNamespace
    from sqlalchemy.engine import make_url

    db_url = "postgresql://test@127.0.0.1:5432/qa_persona"
    monkeypatch.setattr(seed, "engine", SimpleNamespace(url=make_url(db_url)))
    monkeypatch.setattr(
        seed,
        "settings",
        SimpleNamespace(
            env="test", database_url_production="", database_url_staging=""
        ),
    )
    for key in (
        "RAILWAY_ENVIRONMENT",
        "PGHOST",
        "PGHOSTADDR",
        "PGPORT",
        "PGDATABASE",
        "PGSERVICE",
        "PGSERVICEFILE",
    ):
        monkeypatch.delenv(key, raising=False)
    monkeypatch.setenv(seed.OWNER_PASSWORD_ENV, "test-owner")
    monkeypatch.setenv(seed.BUYER_PASSWORD_ENV, "test-buyer")


@pytest.mark.parametrize(
    "case",
    (
        "remote",
        "no-port",
        "query-override",
        "production",
        "staging",
        "railway",
        "same-production",
        "same-staging",
        "same-staging-ipv6",
        "ambiguous-protected-routing",
        "inherited-hostaddr",
        "libpq-service",
    ),
)
def test_entry_point_rejects_nonlocal_or_ambiguous_config_before_opening_session(
    monkeypatch, case
):
    from sqlalchemy.engine import make_url

    seed = _load()
    _setup_local_entry(seed, monkeypatch)

    def unexpected_session():
        pytest.fail("seed opened a database session despite an unsafe address")

    monkeypatch.setattr(seed, "SessionLocal", unexpected_session)
    if case == "remote":
        seed.engine.url = seed.engine.url.set(host="not-local.invalid")
    elif case == "no-port":
        seed.engine.url = make_url("postgresql://test@127.0.0.1/qa_persona")
    elif case == "query-override":
        seed.engine.url = seed.engine.url.update_query_dict({"hostaddr": "192.0.2.1"})
    elif case in {"production", "staging"}:
        seed.settings.env = case
    elif case == "railway":
        monkeypatch.setenv("RAILWAY_ENVIRONMENT", "staging")
    elif case in {"same-production", "same-staging"}:
        field = (
            "database_url_production"
            if case == "same-production"
            else "database_url_staging"
        )
        setattr(seed.settings, field, "postgresql://different@localhost/qa_persona")
    elif case == "same-staging-ipv6":
        seed.settings.database_url_staging = "postgresql://different@[::1]/qa_persona"
    elif case == "ambiguous-protected-routing":
        seed.settings.database_url_production = (
            "postgresql://different@not-local.invalid/qa_persona?hostaddr=127.0.0.1"
        )
    elif case == "inherited-hostaddr":
        monkeypatch.setenv("PGHOSTADDR", "192.0.2.1")
    elif case == "libpq-service":
        monkeypatch.setenv("PGSERVICE", "unapproved")
    seed.main()


def test_entry_point_accepts_explicit_local_fixture_config(monkeypatch):
    seed = _load()
    _setup_local_entry(seed, monkeypatch)
    calls = []

    class Session:
        def close(self):
            calls.append("closed")

    session = Session()
    monkeypatch.setattr(seed, "SessionLocal", lambda: session)
    monkeypatch.setattr(seed, "seed_persona_demos", lambda *args: calls.append(args))
    seed.main()
    assert calls == [(session, "test-owner", "test-buyer"), "closed"]


def test_seed_refuses_existing_account_that_is_not_its_fixture(db, categories):
    seed = _load()
    account = User(
        email=seed.buyer_email(0),
        name="Not a persona fixture",
        role="admin",
        password_hash="keep-existing-hash",
    )
    db.add(account)
    db.commit()
    with pytest.raises(ValueError, match="non-persona account"):
        seed.seed_persona_demos(db, "pw-owner-x", "pw-buyer-x")
    db.rollback()
    assert (
        db.query(User).filter_by(email=seed.buyer_email(0)).one().password_hash
        == "keep-existing-hash"
    )
    assert db.query(Producer).filter_by(slug=seed.FARM_SLUG).count() == 0


def test_seed_refuses_same_slug_without_an_existing_persona_marker(db, categories):
    seed = _load()
    seed.seed_persona_demos(db, "pw-owner-x", "pw-buyer-x")
    existing = db.query(Producer).filter_by(slug=seed.FARM_SLUG).one()
    existing.admin_notes = "Not owned by persona seeding"
    db.commit()
    with pytest.raises(ValueError, match="non-persona business"):
        seed.seed_persona_demos(db, "pw-owner-y", "pw-buyer-y")
    db.rollback()
