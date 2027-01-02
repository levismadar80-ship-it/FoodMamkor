"""MEH-4478 — a business declares what a visitor finds at each of its places.

A closed list (app.constants.PLACE_FEATURES): seating, takeaway, outdoor
seating, kids, dogs and three accessibility features. Saved per location on
the owner's locations CRUD, read back by the owner and on the public page.
"""

from app.constants import PLACE_FEATURES
from app.models.models import Producer
from tests.conftest import auth_header, make_producer, make_user


def _owner(db):
    producer = make_producer(db, name="מסעדת המאפיינים")
    user = make_user(db, role="producer")
    user.producer_id = producer.id
    db.commit()
    return user, producer


def _create(client, user, **fields):
    body = {"kind": "branch", "city": "חיפה", "lat": 32.79, "lng": 34.98, **fields}
    return client.post("/producers/me/locations", json=body, headers=auth_header(user))


def test_owner_saves_features_in_the_lists_order_once_each(client, db):
    user, _ = _owner(db)
    resp = _create(
        client, user, place_features=["accessible_entrance", "dine_in", "dine_in"]
    )
    assert resp.status_code == 201, resp.text
    assert resp.json()["place_features"] == ["dine_in", "accessible_entrance"]


def test_an_unknown_feature_is_422_and_nothing_is_saved(client, db):
    user, producer = _owner(db)
    resp = _create(client, user, place_features=["dine_in", "rooftop_bar"])
    assert resp.status_code == 422, resp.text
    db.refresh(producer)
    assert producer.locations == []


def test_an_empty_list_clears_and_a_put_without_the_field_keeps(client, db):
    user, _ = _owner(db)
    loc = _create(client, user, place_features=["takeaway"]).json()
    kept = client.put(
        f"/producers/me/locations/{loc['id']}",
        json={"label": None},
        headers=auth_header(user),
    )
    assert kept.status_code == 200, kept.text
    assert kept.json()["place_features"] == ["takeaway"]
    cleared = client.put(
        f"/producers/me/locations/{loc['id']}",
        json={"place_features": []},
        headers=auth_header(user),
    )
    assert cleared.status_code == 200, cleared.text
    assert cleared.json()["place_features"] == []


def test_the_public_page_reads_the_features(client, db):
    user, producer = _owner(db)
    _create(
        client,
        user,
        place_features=["outdoor_seating", "dogs_allowed"],
        location_precision="exact",
    )
    db.query(Producer).filter(Producer.id == producer.id).update({"status": "approved"})
    db.commit()
    resp = client.get(f"/producers/{producer.id}")
    assert resp.status_code == 200, resp.text
    (loc,) = resp.json()["locations"]
    assert loc["place_features"] == ["outdoor_seating", "dogs_allowed"]


def test_the_list_is_eight_features_with_three_for_accessibility():
    assert len(PLACE_FEATURES) == 8
    assert [f for f in PLACE_FEATURES if f.startswith("accessible_")] == [
        "accessible_entrance",
        "accessible_parking",
        "accessible_restroom",
    ]


def test_an_approximate_point_publishes_no_features(client, db):
    # MEH-4478 review: a home point has no public place to describe, and a
    # row that turned approximate must not keep showing its old list.
    user, producer = _owner(db)
    loc = _create(client, user, place_features=["dine_in"]).json()
    client.put(
        f"/producers/me/locations/{loc['id']}",
        json={"location_precision": "approximate"},
        headers=auth_header(user),
    )
    db.query(Producer).filter(Producer.id == producer.id).update({"status": "approved"})
    db.commit()
    page = client.get(f"/producers/{producer.id}")
    assert page.status_code == 200, page.text
    assert [l.get("place_features") for l in page.json()["locations"]] == [None]
