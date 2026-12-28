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
STAND_ONLY_PUT = {"has_physical_location": False, "offers_delivery": False, "sells_at_markets": True}


def test_owner_can_switch_to_stand_only_once_a_stand_exists(client, db):
    producer, user = make_submit_ready_producer(db)
    _add_stand(db, producer)
    resp = client.put("/producers/me", json=STAND_ONLY_PUT, headers=auth_header(user))
    assert resp.status_code == 200, resp.text
    db.refresh(producer)
    assert producer.sells_at_markets is True
    assert resp.json()["sells_at_markets"] is True


def test_switching_to_stand_only_with_no_stand_row_is_422(client, db):
    """Review F1: the flag and the rows are one fact — a stand-only business
    with no stand would have no way for anyone to reach it."""
    producer, user = make_submit_ready_producer(db)
    resp = client.put("/producers/me", json=STAND_ONLY_PUT, headers=auth_header(user))
    assert resp.status_code == 422, resp.text
    assert resp.json()["detail"]["code"] == "market_stand_required"
    db.refresh(producer)
    assert producer.sells_at_markets is False
    assert producer.has_physical_location is True


def test_add_place_delete_last_stand_remove_place_ends_in_422(client, db):
    producer, user = _stand_only(db)
    stand = _add_stand(db, producer)
    hdr = auth_header(user)
    assert client.put("/producers/me", json={"has_physical_location": True}, headers=hdr).status_code == 200
    assert client.delete(f"/producers/me/locations/{stand.id}", headers=hdr).status_code == 204
    resp = client.put("/producers/me", json={"has_physical_location": False}, headers=hdr)
    assert resp.status_code == 422, resp.text
    assert resp.json()["detail"]["code"] == "market_stand_required"
    db.refresh(producer)
    assert producer.has_physical_location is True


def test_partner_stores_cleared_with_the_stand_flag_absent_reads_the_stored_flag(client, db):
    """Review F8: sells_at_markets not in the body → the stored value decides."""
    producer, user = _stand_only(db)
    _add_stand(db, producer)
    resp = client.put(
        "/producers/me",
        json={"has_physical_location": False, "offers_delivery": False, "partner_stores": []},
        headers=auth_header(user),
    )
    assert resp.status_code == 200, resp.text


def test_partner_stores_cleared_with_the_stand_flag_sent_false_is_422(client, db):
    producer, user = _stand_only(db)
    _add_stand(db, producer)
    resp = client.put(
        "/producers/me",
        json={
            "has_physical_location": False,
            "offers_delivery": False,
            "partner_stores": [],
            "sells_at_markets": False,
        },
        headers=auth_header(user),
    )
    assert resp.status_code == 422, resp.text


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
        "market_stands": [STAND],
    }
    resp = client.post("/admin/producers", json=body, headers=auth_header(admin))
    assert resp.status_code == 201, resp.text
    assert resp.json()["sells_at_markets"] is True
    stands = (
        db.query(ProducerLocation)
        .filter_by(producer_id=resp.json()["id"], kind="market_stand")
        .all()
    )
    assert [s.label for s in stands] == [STAND["label"]]


def test_admin_create_stand_only_with_no_stand_is_422_and_writes_nothing(client, db):
    """The flag and the stand rows are one fact (review F1), on admin create too:
    a stand-only business with no stand would say «דוכן בשוק» and show no market."""
    admin = make_user(db, email="admin4423nostand@example.com", role="admin")
    cat = make_category(db, name="גבינות 4423 ב")
    body = {
        "name": "גבינות בלי דוכן",
        "city": "חיפה",
        "category_ids": [cat.id],
        "has_physical_location": False,
        "offers_delivery": False,
        "sells_at_markets": True,
    }
    resp = client.post("/admin/producers", json=body, headers=auth_header(admin))
    assert resp.status_code == 422, resp.text
    assert "הוסיפו לפחות שוק אחד" in resp.text
    assert db.query(Producer).filter_by(name="גבינות בלי דוכן").count() == 0


def test_admin_create_drops_stands_sent_without_the_flag(client, db):
    admin = make_user(db, email="admin4423noflag@example.com", role="admin")
    cat = make_category(db, name="גבינות 4423 ג")
    body = {
        "name": "גבינות עם משלוח",
        "city": "חיפה",
        "category_ids": [cat.id],
        "has_physical_location": False,
        "offers_delivery": True,
        "delivery_area_cities": ["חיפה"],
        "market_stands": [STAND],
    }
    resp = client.post("/admin/producers", json=body, headers=auth_header(admin))
    assert resp.status_code == 201, resp.text
    pid = resp.json()["id"]
    assert db.query(ProducerLocation).filter_by(producer_id=pid, kind="market_stand").count() == 0


def test_admin_create_a_stand_in_an_unknown_town_is_422(client, db):
    admin = make_user(db, email="admin4423town@example.com", role="admin")
    cat = make_category(db, name="גבינות 4423 ד")
    body = {
        "name": "גבינות עיר לא ידועה",
        "city": "חיפה",
        "category_ids": [cat.id],
        "has_physical_location": False,
        "offers_delivery": False,
        "sells_at_markets": True,
        "market_stands": [STAND | {"city": "עיר שלא קיימת"}],
    }
    resp = client.post("/admin/producers", json=body, headers=auth_header(admin))
    assert resp.status_code == 422, resp.text
    assert db.query(Producer).filter_by(name="גבינות עיר לא ידועה").count() == 0


def _admin(db, email="admin4423put@example.com"):
    return make_user(db, email=email, role="admin")


def test_admin_put_switches_to_stand_only_when_a_stand_exists(client, db):
    producer, _ = make_submit_ready_producer(db)
    _add_stand(db, producer)
    resp = client.put(
        f"/admin/producers/{producer.id}", json=STAND_ONLY_PUT, headers=auth_header(_admin(db))
    )
    assert resp.status_code == 200, resp.text
    db.refresh(producer)
    assert producer.sells_at_markets is True and producer.has_physical_location is False


def test_admin_put_stand_only_with_no_stand_is_422(client, db):
    producer, _ = make_submit_ready_producer(db)
    resp = client.put(
        f"/admin/producers/{producer.id}", json=STAND_ONLY_PUT, headers=auth_header(_admin(db))
    )
    assert resp.status_code == 422, resp.text
    assert resp.json()["detail"]["code"] == "market_stand_required"


@pytest.mark.parametrize("who", ["owner", "admin"])
def test_sells_at_markets_null_is_422(client, db, who):
    producer, user = make_submit_ready_producer(db)
    if who == "owner":
        resp = client.put("/producers/me", json={"sells_at_markets": None}, headers=auth_header(user))
    else:
        resp = client.put(
            f"/admin/producers/{producer.id}",
            json={"sells_at_markets": None},
            headers=auth_header(_admin(db)),
        )
    assert resp.status_code == 422, resp.text
    assert "null is not allowed" in resp.text


# ── admin locations (review F2) ──────────────────────────────────────────────
def test_admin_deleting_the_last_stand_of_a_stand_only_business_is_409(client, db):
    producer, _ = _stand_only(db)
    stand = _add_stand(db, producer)
    resp = client.delete(
        f"/admin/producers/{producer.id}/locations/{stand.id}", headers=auth_header(_admin(db))
    )
    assert resp.status_code == 409, resp.text
    assert resp.json()["detail"]["code"] == "last_market_stand"
    assert db.get(ProducerLocation, stand.id) is not None


def test_admin_re_kinding_the_last_stand_is_409(client, db):
    producer, _ = _stand_only(db)
    stand = _add_stand(db, producer)
    resp = client.put(
        f"/admin/producers/{producer.id}/locations/{stand.id}",
        json={"kind": "pickup"},
        headers=auth_header(_admin(db)),
    )
    assert resp.status_code == 409, resp.text
    db.refresh(stand)
    assert stand.kind == "market_stand"


def test_admin_may_delete_one_of_two_stands(client, db):
    producer, _ = _stand_only(db)
    stand = _add_stand(db, producer)
    _add_stand(db, producer, label="שוק הנמל")
    resp = client.delete(
        f"/admin/producers/{producer.id}/locations/{stand.id}", headers=auth_header(_admin(db))
    )
    assert resp.status_code == 204, resp.text


# ── the stand's point (review F3) ────────────────────────────────────────────
def test_the_stand_row_sits_at_the_towns_centre_marked_approximate(client, db):
    resp = client.post("/auth/register/producer", json=_register_body(**STAND_ONLY))
    assert resp.status_code == 200, resp.text
    _producer, rows = _stands_of(db, "גבינות השוק")
    (row,) = rows
    assert row.lat is not None and row.lng is not None
    assert row.location_precision == "approximate"


def test_a_stand_in_an_unknown_town_is_422_and_writes_nothing(client, db):
    stand = STAND | {"city": "כפר שאינו בשום רשימה"}
    body = _register_body(**(STAND_ONLY | {"market_stands": [stand]}))
    resp = client.post("/auth/register/producer", json=body)
    assert resp.status_code == 422, resp.text
    assert "כפר שאינו בשום רשימה" in resp.text
    assert db.query(Producer).filter(Producer.name == "גבינות השוק").count() == 0


# ── merges (review F1, F5) ───────────────────────────────────────────────────
from tests.test_meh3865_draft_twin_merge import (  # noqa: E402
    _merge as _draft_merge,
    _ownerless_draft,
    no_emails,  # noqa: F401
)
from tests.test_meh3885_owned_merge import (  # noqa: E402
    _merge as _owned_merge,
    _pair,
    emails,  # noqa: F401
)


def _kinds(db, producer_id) -> list[str]:
    return sorted(
        k for (k,) in db.query(ProducerLocation.kind).filter(ProducerLocation.producer_id == producer_id)
    )


def test_draft_merge_her_stand_is_appended_beside_the_drafts_branch(client, db, no_emails):  # noqa: F811
    admin = _admin(db)
    draft = _ownerless_draft(db)
    db.add(ProducerLocation(producer_id=draft.id, kind="branch", is_primary=True, city="תל אביב", lat=32.0, lng=34.8))
    db.commit()
    owned, _ = make_submit_ready_producer(db, status="pending", name="גבינות השוק")
    db.query(ProducerLocation).filter(ProducerLocation.producer_id == owned.id).delete()
    db.commit()
    _add_stand(db, owned)
    owned.sells_at_markets = True
    db.commit()
    draft_id = draft.id
    resp = _draft_merge(client, admin, draft, owned)
    assert resp.status_code == 200, resp.text
    db.expire_all()
    assert _kinds(db, draft_id) == ["branch", "market_stand"]
    assert db.get(Producer, draft_id).sells_at_markets is True


def test_draft_merge_her_branch_replaces_the_drafts_and_the_drafts_stand_stays(client, db, no_emails):  # noqa: F811
    admin = _admin(db)
    draft = _ownerless_draft(db)
    db.add(ProducerLocation(producer_id=draft.id, kind="branch", is_primary=True, city="תל אביב", lat=32.0, lng=34.8))
    db.add(ProducerLocation(producer_id=draft.id, kind="market_stand", label="שוק הנמל", city="תל אביב"))
    draft.sells_at_markets = True
    db.commit()
    owned, _ = make_submit_ready_producer(db, status="pending", name="גבינות השוק")
    draft_id = draft.id
    resp = _draft_merge(client, admin, draft, owned)
    assert resp.status_code == 200, resp.text
    db.expire_all()
    rows = db.query(ProducerLocation).filter(ProducerLocation.producer_id == draft_id).all()
    assert sorted(r.kind for r in rows) == ["branch", "market_stand"]
    assert [r.city for r in rows if r.kind == "branch"] != ["תל אביב"], "her branch won"
    assert db.get(Producer, draft_id).sells_at_markets is True


def test_draft_merge_a_flag_with_no_stand_row_on_either_side_is_dropped(client, db, no_emails):  # noqa: F811
    admin = _admin(db)
    draft = _ownerless_draft(db)
    owned, _ = make_submit_ready_producer(db, status="pending", name="גבינות השוק")
    owned.sells_at_markets = True  # a stale flag: no market_stand row
    db.commit()
    draft_id = draft.id
    resp = _draft_merge(client, admin, draft, owned)
    assert resp.status_code == 200, resp.text
    db.expire_all()
    assert db.get(Producer, draft_id).sells_at_markets is False


def test_owned_merge_the_others_stand_moves_and_sets_the_flag(client, db, emails):  # noqa: F811
    keep, _ko, other, _oo = _pair(db)
    _add_stand(db, other)
    other.sells_at_markets = True
    db.commit()
    keep_id = keep.id
    resp = _owned_merge(client, _admin(db), keep, other)
    assert resp.status_code == 200, resp.text
    db.expire_all()
    assert "market_stand" in _kinds(db, keep_id)
    assert "branch" in _kinds(db, keep_id), "the kept page's own branch stays"
    assert db.get(Producer, keep_id).sells_at_markets is True


def test_owned_merge_a_flag_with_no_stand_row_is_dropped(client, db, emails):  # noqa: F811
    keep, _ko, other, _oo = _pair(db)
    other.sells_at_markets = True
    db.commit()
    keep_id = keep.id
    resp = _owned_merge(client, _admin(db), keep, other)
    assert resp.status_code == 200, resp.text
    db.expire_all()
    assert db.get(Producer, keep_id).sells_at_markets is False


# ── MEH-4467: «נמכר דרך חנויות אחרות», the fifth way, at sign-up ─────────────
STORES_ONLY = {
    "has_physical_location": False,
    "offers_delivery": False,
    "partner_stores": [" פארמרים ", "פארמרים", "עלה הביתה"],
}


@pytest.mark.parametrize("signed_in", [False, True])
def test_a_business_sold_only_by_other_stores_can_register(client, db, signed_in):
    body, headers = _register_body(**STORES_ONLY), {}
    if signed_in:
        headers = auth_header(make_user(db, email="stores-up@example.com", role="consumer"))
        for field in ("email", "name", "password"):
            body.pop(field, None)
    resp = client.post("/auth/register/producer", json=body, headers=headers)
    assert resp.status_code == 200, resp.text
    producer, rows = _stands_of(db, "גבינות השוק")
    assert producer.partner_stores == ["פארמרים", "עלה הביתה"]
    assert (producer.has_physical_location, producer.offers_delivery) == (False, False)
    assert rows == []
    assert MISSING_LOCATION not in submission_missing_items(producer)


def test_a_store_list_of_blanks_is_no_answer(client, db):
    body = _register_body(**(STORES_ONLY | {"partner_stores": [" ", ""]}))
    assert client.post("/auth/register/producer", json=body).status_code == 422


def test_an_organizer_keeps_no_store_names():
    data = ProducerRegister(**_register_body(kind="organizer", partner_stores=["פארמרים"]))
    assert data.partner_stores == []
