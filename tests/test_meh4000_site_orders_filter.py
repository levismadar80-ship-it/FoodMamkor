"""MEH-4000 — the «הזמנה במהמקור» filter: businesses that take orders on the site.

`?site_orders=true` on GET /producers keeps exactly the businesses whose page
offers «הוספה» (product_order_menu.takes_orders), and every card on the list
says the same thing in `takes_site_orders`. The mirror test below is what
holds the SQL filter and the per-card answer together.
"""

import uuid

import pytest

from app.config import settings
from app.models.product_orders import ProducerOrderSettings
from app.services.product_order_menu import takes_orders
from tests.conftest import make_producer


@pytest.fixture
def flag_on(monkeypatch):
    monkeypatch.setattr(settings, "product_orders_enabled", True, raising=False)


@pytest.fixture
def flag_off(monkeypatch):
    monkeypatch.setattr(settings, "product_orders_enabled", False, raising=False)


def _business(  # noqa: PLR0913 — one knob per shape
    db,
    *,
    enabled,
    business_id_number="512345678",
    is_test=False,
    status="approved",
    kind="producer",
):
    producer = make_producer(db, name=f"מאפייה {uuid.uuid4().hex[:6]}", status=status)
    producer.is_test = is_test
    producer.kind = kind
    if enabled is not None:
        db.add(
            ProducerOrderSettings(
                producer_id=producer.id,
                enabled=enabled,
                business_id_number=business_id_number,
            )
        )
    db.commit()
    return producer


def _shapes(db):
    """Every way a business can answer, by name."""
    return {
        "takes_orders": _business(db, enabled=True),
        "switched_off": _business(db, enabled=False),
        "never_set": _business(db, enabled=None),
        "no_business_number": _business(db, enabled=True, business_id_number=None),
    }


def _ids(res):
    assert res.status_code == 200, res.text
    return {row["id"] for row in res.json()}


def test_the_filter_keeps_only_the_business_that_takes_orders(client, db, flag_on):
    shapes = _shapes(db)
    got = _ids(client.get("/producers", params={"site_orders": "true"}))
    assert got == {str(shapes["takes_orders"].id)}


def test_the_filter_and_the_card_flag_agree_for_every_shape(client, db, flag_on):
    shapes = _shapes(db)
    filtered = _ids(client.get("/producers", params={"site_orders": "true"}))
    listing = client.get("/producers").json()
    flags = {row["id"]: row["takes_site_orders"] for row in listing}
    for name, producer in shapes.items():
        pid = str(producer.id)
        assert flags[pid] == (pid in filtered), name


def test_the_card_flag_equals_the_business_page_answer(client, db, flag_on):
    shapes = _shapes(db)
    listing = {row["id"]: row for row in client.get("/producers").json()}
    for name, producer in shapes.items():
        page = client.get(f"/producers/{producer.id}").json()
        assert listing[str(producer.id)]["takes_site_orders"] == page[
            "takes_site_orders"
        ], name


def test_x_total_count_counts_the_filtered_rows(client, db, flag_on):
    _shapes(db)
    _business(db, enabled=True)
    res = client.get("/producers", params={"site_orders": "true"})
    assert res.headers["X-Total-Count"] == "2"
    assert len(res.json()) == 2


def test_a_test_business_is_never_in_the_filter(client, db, flag_on):
    hidden = _business(db, enabled=True, is_test=True)
    shown = _business(db, enabled=True)
    got = _ids(client.get("/producers", params={"site_orders": "true"}))
    assert str(shown.id) in got
    assert str(hidden.id) not in got


def test_a_business_not_public_on_the_site_is_never_in_the_filter(
    client, db, flag_on
):
    """Pending and organizer rows with ordering switched on: the SQL filter and
    takes_orders must both say no (they are not on the public listing)."""
    shown = _business(db, enabled=True)
    hidden = {
        "pending": _business(db, enabled=True, status="pending"),
        "organizer": _business(db, enabled=True, kind="organizer"),
    }
    got = _ids(client.get("/producers", params={"site_orders": "true"}))
    assert str(shown.id) in got
    for name, producer in hidden.items():
        row = db.query(ProducerOrderSettings).filter_by(producer_id=producer.id).one()
        assert not takes_orders(producer, row), name
        assert str(producer.id) not in got, name


def test_with_the_site_flag_off_nothing_matches_and_no_card_says_yes(
    client, db, flag_off
):
    _shapes(db)
    assert _ids(client.get("/producers", params={"site_orders": "true"})) == set()
    assert all(not row["takes_site_orders"] for row in client.get("/producers").json())


def test_without_the_param_the_listing_is_unfiltered(client, db, flag_on):
    shapes = _shapes(db)
    got = _ids(client.get("/producers"))
    assert {str(p.id) for p in shapes.values()} <= got


def test_the_filter_is_anded_with_another_filter(client, db, flag_on):
    takes = _business(db, enabled=True)
    takes.city = "חיפה"
    other = _business(db, enabled=True)
    other.city = "אילת"
    db.commit()
    got = _ids(client.get("/producers", params={"site_orders": "true", "city": "חיפה"}))
    assert got == {str(takes.id)}
