"""MEH-4423 (business types, T9): a business that sells only at a market stand.

A cheese maker at the Friday market has no place customers come to, does not
deliver and is not sold through other stores. Registration demanded one of
those, so she could not register honestly. Now «דוכן בשוק» is a fourth way to
reach customers: producers.sells_at_markets, its stands as producer_locations
rows (kind='market_stand'), the widened CHECK producer_location_mode, the
submit gate, and a refusal to delete the last stand of a stand-only business.
"""

import pytest
from pydantic import ValidationError
from sqlalchemy.exc import IntegrityError

from app.models import Producer, ProducerLocation
from app.models.models import User
from app.schemas.registration import ProducerRegister
from app.services.submission_gate import MISSING_LOCATION, submission_missing_items
from tests.conftest import (
    auth_header,
    make_category,
    make_submit_ready_producer,
    make_user,
    valid_producer_register_payload,
)

STAND = {"label": "שוק האיכרים", "city": "חיפה", "opening_hours": "שישי 8:00–13:00"}
STAND_ONLY = {
    "has_physical_location": False,
    "offers_delivery": False,
    "sells_at_markets": True,
    "market_stands": [STAND],
}


def _register_body(**kw) -> dict:
    body = valid_producer_register_payload() | {
        "producer_name": "גבינות השוק",
        "phone": "0541234567",
    }
    body.update(kw)
    return body


# ── schema ───────────────────────────────────────────────────────────────────
def test_schema_accepts_a_stand_only_business():
    data = ProducerRegister(**_register_body(**STAND_ONLY))
    assert data.sells_at_markets is True
    assert [s.label for s in data.market_stands] == ["שוק האיכרים"]


def test_schema_refuses_none_of_the_four():
    body = _register_body(has_physical_location=False, offers_delivery=False)
    with pytest.raises(ValidationError) as exc:
        ProducerRegister(**body)
    assert "דוכן בשוק" in str(exc.value)


def test_schema_refuses_market_flag_without_a_stand():
    body = _register_body(**(STAND_ONLY | {"market_stands": []}))
    with pytest.raises(ValidationError) as exc:
        ProducerRegister(**body)
    assert "שוק" in str(exc.value)


def test_schema_refuses_a_stand_name_without_letters():
    body = _register_body(**(STAND_ONLY | {"market_stands": [STAND | {"label": "12 !"}]}))
    with pytest.raises(ValidationError) as exc:
        ProducerRegister(**body)
    assert "שם השוק" in str(exc.value)


def test_schema_refuses_a_stand_without_a_city():
    body = _register_body(**(STAND_ONLY | {"market_stands": [STAND | {"city": " "}]}))
    with pytest.raises(ValidationError) as exc:
        ProducerRegister(**body)
    assert "העיר של השוק" in str(exc.value)


def test_schema_caps_stands_at_five_in_hebrew():
    stands = [STAND | {"label": f"שוק מספר {i}"} for i in range(6)]
    body = _register_body(**(STAND_ONLY | {"market_stands": stands}))
    with pytest.raises(ValidationError) as exc:
        ProducerRegister(**body)
    assert "עד 5" in str(exc.value)


# ── registration writes the stands ───────────────────────────────────────────
def _stands_of(db, name: str) -> tuple[Producer, list[ProducerLocation]]:
    producer = db.query(Producer).filter(Producer.name == name).one()
    rows = (
        db.query(ProducerLocation)
        .filter(ProducerLocation.producer_id == producer.id)
        .all()
    )
    return producer, rows


def test_new_email_registration_creates_the_stand_rows(client, db):
    resp = client.post("/auth/register/producer", json=_register_body(**STAND_ONLY))
    assert resp.status_code == 200, resp.text
    producer, rows = _stands_of(db, "גבינות השוק")
    assert producer.sells_at_markets is True
    assert producer.has_physical_location is False
    assert [(r.kind, r.label, r.city, r.opening_hours, r.is_primary) for r in rows] == [
        ("market_stand", "שוק האיכרים", "חיפה", "שישי 8:00–13:00", False)
    ]


def test_upgrade_registration_creates_the_stand_rows(client, db):
    user = make_user(db, email="stand-upgrade@example.com", role="consumer")
    body = _register_body(**STAND_ONLY)
    for field in ("email", "name", "password"):
        body.pop(field, None)
    resp = client.post("/auth/register/producer", json=body, headers=auth_header(user))
    assert resp.status_code == 200, resp.text
    _producer, rows = _stands_of(db, "גבינות השוק")
    assert [r.kind for r in rows] == ["market_stand"]


def test_a_shop_that_also_has_a_stand_keeps_its_branch(client, db):
    body = _register_body(sells_at_markets=True, market_stands=[STAND])
    resp = client.post("/auth/register/producer", json=body)
    assert resp.status_code == 200, resp.text
    _producer, rows = _stands_of(db, "גבינות השוק")
    assert sorted(r.kind for r in rows) == ["branch", "market_stand"]


# ── the DB CHECK ─────────────────────────────────────────────────────────────
def _bare(**kw) -> Producer:
    return Producer(name="דוכן בדיקה", city="חיפה", status="draft", **kw)


def test_check_accepts_a_stand_only_row(db):
    row = _bare(has_physical_location=False, offers_delivery=False, sells_at_markets=True)
    db.add(row)
    db.commit()
    stored = db.get(Producer, row.id)
    assert stored is not None and stored.sells_at_markets is True


def test_check_refuses_none_of_the_four(db):
    db.add(_bare(has_physical_location=False, offers_delivery=False, sells_at_markets=False))
    with pytest.raises(IntegrityError):
        db.commit()
    db.rollback()


# ── submit gate ──────────────────────────────────────────────────────────────
def _stand_only(db) -> tuple[Producer, User]:
    producer, user = make_submit_ready_producer(db)
    db.query(ProducerLocation).filter(ProducerLocation.producer_id == producer.id).delete()
    producer.has_physical_location = False
    producer.offers_delivery = False
    producer.sells_at_markets = True
    db.commit()
    db.refresh(producer)
    return producer, user


def _add_stand(db, producer, label="שוק האיכרים", city="תל אביב") -> ProducerLocation:
    row = ProducerLocation(producer_id=producer.id, kind="market_stand", label=label, city=city)
    db.add(row)
    db.commit()
    db.refresh(producer)
    return row


def test_control_stand_only_with_no_stand_is_missing_the_location(db):
    producer, _ = _stand_only(db)
    assert submission_missing_items(producer) == [MISSING_LOCATION]


def test_a_stand_with_a_city_is_the_location(db):
    producer, _ = _stand_only(db)
    _add_stand(db, producer)
    assert submission_missing_items(producer) == []


# ── owner dashboard ──────────────────────────────────────────────────────────
def test_owner_can_switch_to_stand_only(client, db):
    producer, user = make_submit_ready_producer(db)
    resp = client.put(
        "/producers/me",
        json={"has_physical_location": False, "offers_delivery": False, "sells_at_markets": True},
        headers=auth_header(user),
    )
    assert resp.status_code == 200, resp.text
    db.refresh(producer)
    assert producer.sells_at_markets is True
    assert resp.json()["sells_at_markets"] is True


def test_owner_cannot_switch_off_the_last_way_to_reach_customers(client, db):
    producer, user = _stand_only(db)
    resp = client.put(
        "/producers/me", json={"sells_at_markets": False}, headers=auth_header(user)
    )
    assert resp.status_code == 422, resp.text
    assert "location_mode_required" in resp.text
    db.refresh(producer)
    assert producer.sells_at_markets is True


def test_deleting_the_last_stand_of_a_stand_only_business_is_refused(client, db):
    producer, user = _stand_only(db)
    stand = _add_stand(db, producer)
    resp = client.delete(f"/producers/me/locations/{stand.id}", headers=auth_header(user))
    assert resp.status_code == 409, resp.text
    assert resp.json()["detail"]["code"] == "last_market_stand"
    assert db.get(ProducerLocation, stand.id) is not None


def test_deleting_one_of_two_stands_is_allowed(client, db):
    producer, user = _stand_only(db)
    stand = _add_stand(db, producer)
    _add_stand(db, producer, label="שוק הנמל")
    resp = client.delete(f"/producers/me/locations/{stand.id}", headers=auth_header(user))
    assert resp.status_code == 204, resp.text


def test_re_kinding_the_last_stand_is_refused(client, db):
    producer, user = _stand_only(db)
    stand = _add_stand(db, producer)
    resp = client.put(
        f"/producers/me/locations/{stand.id}", json={"kind": "pickup"}, headers=auth_header(user)
    )
    assert resp.status_code == 409, resp.text


def test_a_shop_may_delete_its_only_stand(client, db):
    producer, user = make_submit_ready_producer(db)
    stand = _add_stand(db, producer)
    resp = client.delete(f"/producers/me/locations/{stand.id}", headers=auth_header(user))
    assert resp.status_code == 204, resp.text


# ── admin ────────────────────────────────────────────────────────────────────
def test_admin_create_stand_only_is_201(client, db):
    admin = make_user(db, email="admin4423stand@example.com", role="admin")
    cat = make_category(db, name="גבינות 4423")
    body = {
        "name": "גבינות השוק",
        "city": "חיפה",
        "category_ids": [cat.id],
        "has_physical_location": False,
        "offers_delivery": False,
        "sells_at_markets": True,
    }
    resp = client.post("/admin/producers", json=body, headers=auth_header(admin))
    assert resp.status_code == 201, resp.text
    assert resp.json()["sells_at_markets"] is True
