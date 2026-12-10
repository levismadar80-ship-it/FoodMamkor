"""MEH-4186: the PR E2E backend's delivery-days businesses. The seed is a step
of the shared seed chain (start-local-backend.sh and reset_staging.SEED_CHAIN),
so the property that keeps staging safe is tested here: on a host that is not
local it writes nothing and returns. On a local DB the two-point business
offers each point its own hours and each zone its own, the one-point business
offers the shared week at its point (what flows/60-63 read), and a second run
creates nothing new.
"""

import importlib.util
import sys
from pathlib import Path

import pytest

from app.models import Category, Producer, User
from app.models.product_orders import ProducerOrderWindow
from app.services import product_order_menu

SCRIPT = (
    Path(__file__).resolve().parents[1] / "backend/scripts/seed_delivery_days_demo.py"
)


def _load():
    spec = importlib.util.spec_from_file_location("seed_delivery_days_demo", SCRIPT)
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


def _windows(db, producer):
    return db.query(ProducerOrderWindow).filter_by(producer_id=producer.id).all()


def test_both_businesses_take_orders_with_their_places(db, category, monkeypatch):
    seed = _load()
    many, one = seed.seed_delivery_days(db, "pw-4186-x")
    monkeypatch.setattr(product_order_menu.settings, "product_orders_enabled", True)
    for producer in (many, one):
        assert product_order_menu.takes_site_orders(db, producer) is True

    rows = _windows(db, many)
    assert len({r.location_id for r in rows if r.location_id}) == len(seed.POINTS)
    assert {r.zone_name for r in rows if r.zone_name} == {
        z["name"] for z in seed.ZONES if z.get("own")
    }
    # The one-point business keeps the shared week (no point rows): what her
    # hours card writes with one point, so her card shows no points section.
    assert all(r.location_id is None for r in _windows(db, one))

    for producer, email in ((many, seed.MANY_OWNER), (one, seed.ONE_OWNER)):
        owner = db.query(User).filter(User.email == email).one()
        assert owner.producer_id == producer.id


def test_a_second_run_creates_nothing_new(db, category):
    seed = _load()
    many, one = seed.seed_delivery_days(db, "pw-4186-x")
    count = len(_windows(db, many)) + len(_windows(db, one))
    again = seed.seed_delivery_days(db, "pw-4186-y")
    assert (again[0].id, again[1].id) == (many.id, one.id)
    assert (
        db.query(Producer)
        .filter(Producer.slug.in_([seed.MANY_SLUG, seed.ONE_SLUG]))
        .count()
        == 2
    )
    assert len(_windows(db, many)) + len(_windows(db, one)) == count


@pytest.mark.parametrize("host", ["staging-db.railway.internal", ""])
def test_on_a_host_that_is_not_local_it_writes_nothing(db, monkeypatch, capsys, host):
    seed = _load()
    monkeypatch.setattr(seed, "_db_host", lambda: host)
    monkeypatch.delenv(seed.PASSWORD_ENV, raising=False)

    def no_session():
        raise AssertionError("opened a DB session on a non-local host")

    monkeypatch.setattr(seed, "SessionLocal", no_session)
    seed.main()
    assert "skipped" in capsys.readouterr().out
    assert db.query(Producer).filter(Producer.slug == seed.MANY_SLUG).count() == 0


def test_the_orders_flows_61_and_62_read_are_seeded_once(db, category, monkeypatch):
    """flows/61 adds two orders a run and flows/62 none; they read these four,
    so a burn-in stays under the add route's 60 an hour per IP."""
    from datetime import timedelta

    from app.models.product_orders import ProductOrder
    from app.utils.clock import ISRAEL_TZ, israel_today

    monkeypatch.setattr(product_order_menu.settings, "product_orders_enabled", True)
    seed = _load()
    many, _ = seed.seed_delivery_days(db, "pw-4186-x")
    seed.seed_delivery_days(db, "pw-4186-y")
    day = israel_today() + timedelta(days=seed.SEEDED_ORDERS_AHEAD)
    rows = db.query(ProductOrder).filter_by(producer_id=many.id).all()
    by_name = {r.customer_name: r for r in rows}
    assert len(rows) == 4
    a, b = (
        by_name[n.format(day=day)] for n in (seed.SEEDED_PICKUP, seed.SEEDED_PICKUP_B)
    )
    carmel, krayot = (
        by_name[n.format(day=day)] for n in (seed.SEEDED_DELIVERY, seed.SEEDED_KRAYOT)
    )
    assert {r.status for r in rows} == {"confirmed"}
    assert (a.fulfilment, b.fulfilment, carmel.fulfilment, krayot.fulfilment) == (
        "pickup",
        "pickup",
        "delivery",
        "delivery",
    )
    assert a.pickup_location_id != b.pickup_location_id
    assert (carmel.delivery_zone_name, krayot.delivery_zone_name) == (None, "הקריות")
    assert {r.slot_start.astimezone(ISRAEL_TZ).date() for r in rows} == {day}
    # flows/62 reads these as they are (SEEDED_PRODUCT, the driver's address).
    assert {i.name for r in rows for i in r.items} == {seed.PRODUCTS[0]["name"]}
    assert carmel.delivery_address == "הנביאים 3"


def test_a_set_an_older_seed_left_half_made_is_completed(db, category, monkeypatch):
    """A local DB seeded earlier the same day by the two-order seed holds only
    the first pair; the next seed adds the other two, not nothing."""
    from datetime import timedelta

    from app.models.product_orders import ProductOrder
    from app.utils.clock import israel_today

    monkeypatch.setattr(product_order_menu.settings, "product_orders_enabled", True)
    seed = _load()
    many, _ = seed.seed_delivery_days(db, "pw-4186-x")
    day = israel_today() + timedelta(days=seed.SEEDED_ORDERS_AHEAD)
    for name in (seed.SEEDED_PICKUP_B, seed.SEEDED_KRAYOT):
        db.query(ProductOrder).filter_by(customer_name=name.format(day=day)).delete()
    db.commit()
    seed.seed_delivery_days(db, "pw-4186-y")
    assert db.query(ProductOrder).filter_by(producer_id=many.id).count() == 4
