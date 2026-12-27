"""
MEH-4571: «נפתח בקרוב» — a business can be on the site before it opens.

`producers.opening_date` (nullable Date). Until that Israel day the page says
«נפתח ב־…» and the business takes no site orders; from that day on nothing
changes by itself being set (no job, the read compares with israel_today()).
"""

from datetime import date, timedelta
from types import SimpleNamespace

from app.services import availability_validation
from app.services.availability_validation import opening_soon
from app.services.product_order_menu import takes_orders
from app.utils.clock import israel_today
from tests.conftest import auth_header, make_producer, make_user


def _owner(db):
    producer = make_producer(db, name="מאפיית הפתיחה")
    user = make_user(db, role="producer")
    user.producer_id = producer.id
    db.commit()
    return user, producer


def test_owner_sets_and_clears_the_opening_date(client, db):
    user, producer = _owner(db)
    opens = israel_today() + timedelta(days=20)
    resp = client.put(
        "/producers/me",
        json={"opening_date": opens.isoformat()},
        headers=auth_header(user),
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["opening_date"] == opens.isoformat()
    db.refresh(producer)
    assert producer.opening_date == opens

    resp = client.put(
        "/producers/me", json={"opening_date": None}, headers=auth_header(user)
    )
    assert resp.status_code == 200, resp.text
    db.refresh(producer)
    assert producer.opening_date is None


def test_dashboard_carries_the_opening_date(client, db):
    user, producer = _owner(db)
    opens = israel_today() + timedelta(days=5)
    producer.opening_date = opens
    db.commit()
    body = client.get("/producers/me/dashboard", headers=auth_header(user)).json()
    assert body["producer"]["opening_date"] == opens.isoformat()


def test_public_detail_shows_the_opening_date(client, db):
    _, producer = _owner(db)
    opens = israel_today() + timedelta(days=9)
    producer.opening_date = opens
    db.commit()
    body = client.get(f"/producers/{producer.id}").json()
    assert body["opening_date"] == opens.isoformat()


def test_admin_put_writes_the_opening_date(client, db):
    _, producer = _owner(db)
    admin = make_user(db, role="admin")
    opens = israel_today() + timedelta(days=3)
    resp = client.put(
        f"/admin/producers/{producer.id}",
        json={"opening_date": opens.isoformat()},
        headers=auth_header(admin),
    )
    assert resp.status_code == 200, resp.text
    db.refresh(producer)
    assert producer.opening_date == opens


def test_opening_soon_until_the_opening_day(monkeypatch):
    monkeypatch.setattr(
        availability_validation, "israel_today", lambda: date(2027, 1, 12)
    )
    assert opening_soon(SimpleNamespace(opening_date=date(2027, 1, 13))) is True
    # The opening day itself is open: the state ends by itself.
    assert opening_soon(SimpleNamespace(opening_date=date(2027, 1, 12))) is False
    assert opening_soon(SimpleNamespace(opening_date=date(2027, 1, 1))) is False
    assert opening_soon(SimpleNamespace(opening_date=None)) is False


def test_no_site_orders_before_the_opening_day(db, monkeypatch):
    _, producer = _owner(db)
    row = SimpleNamespace(enabled=True, business_id_number="123456789")
    # Control: the same business and settings take orders with no opening date.
    assert takes_orders(producer, row) is True  # type: ignore[arg-type]
    producer.opening_date = israel_today() + timedelta(days=1)
    assert takes_orders(producer, row) is False  # type: ignore[arg-type]
    producer.opening_date = israel_today()
    assert takes_orders(producer, row) is True  # type: ignore[arg-type]


def test_admin_create_keeps_the_opening_date(client, db):
    """A page built before the business opens (the admin builds most pages)."""
    admin = make_user(db, role="admin")
    opens = israel_today() + timedelta(days=30)
    body = {
        "name": "מאפיית הפתיחה החדשה",
        "opening_date": opens.isoformat(),
        "by_arrangement": True,
    }
    resp = client.post("/admin/producers", json=body, headers=auth_header(admin))
    assert resp.status_code == 201, resp.text
    assert resp.json()["opening_date"] == opens.isoformat()
