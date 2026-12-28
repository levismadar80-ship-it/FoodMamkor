"""A business that gave only a town sits at that town's centre. When the town
is changed, the point follows it.

Found 25/12/2026 by saving the admin form and reading it back: the town read
«חיפה» while the map, «קרוב אליי» and the location row stayed in בנימינה. The
three writers of a town are covered: the admin form, and the locations editor
of the owner and of the admin.
"""

import json
from pathlib import Path

import pytest
from app.models import Producer, ProducerLocation
from app.services.city_centroid import city_centroid
from tests.conftest import auth_header, make_user

OLD, NEW = "חדרה", "חיפה"


@pytest.fixture
def town_only(client, db):
    admin = auth_header(make_user(db, role="admin"))
    made = client.post(
        "/admin/producers",
        json={"name": "עסק לפי עיר", "city": OLD, "by_arrangement": True},
        headers=admin,
    )
    assert made.status_code == 201, made.text
    pid = made.json()["id"]
    row = db.query(ProducerLocation).filter_by(producer_id=pid).one()
    assert (row.lat, row.lng) == city_centroid(db, OLD)
    return admin, pid, row


def _point(db, pid):
    db.expire_all()
    business = db.get(Producer, pid)
    row = db.query(ProducerLocation).filter_by(producer_id=pid).one()
    return (business.city, row.city, (row.lat, row.lng), (business.lat, business.lng))


def test_the_admin_form_moves_it(client, db, town_only):
    admin, pid, _ = town_only
    r = client.put(f"/admin/producers/{pid}", json={"city": NEW}, headers=admin)
    assert r.status_code == 200, r.text
    there = city_centroid(db, NEW)
    assert _point(db, pid) == (NEW, NEW, there, there)


def test_the_admin_form_keeps_a_street_point(client, db, town_only):
    """A point that is not the old town's centre is an address; it stays."""
    admin, pid, _ = town_only
    client.put(
        f"/admin/producers/{pid}", json={"lat": 32.45, "lng": 34.92}, headers=admin
    )
    row = db.query(ProducerLocation).filter_by(producer_id=pid).one()
    row.address = "הרצל 5"
    db.commit()
    client.put(f"/admin/producers/{pid}", json={"city": NEW}, headers=admin)
    assert _point(db, pid) == (NEW, NEW, (32.45, 34.92), (32.45, 34.92))
    assert db.query(ProducerLocation).filter_by(producer_id=pid).one().address


@pytest.mark.parametrize("sends_old_point", [True, False])
def test_the_admin_locations_editor_moves_it(client, db, town_only, sends_old_point):
    admin, pid, row = town_only
    body = {"city": NEW}
    if sends_old_point:
        body |= {"lat": row.lat, "lng": row.lng}
    r = client.put(
        f"/admin/producers/{pid}/locations/{row.id}", json=body, headers=admin
    )
    assert r.status_code == 200, r.text
    assert (r.json()["lat"], r.json()["lng"]) == city_centroid(db, NEW)


def test_the_owner_locations_editor_moves_it(client, db, town_only):
    _, pid, row = town_only
    user = make_user(db, role="producer")
    user.producer_id = pid
    db.commit()
    owner = auth_header(user)
    r = client.put(
        f"/producers/me/locations/{row.id}", json={"city": NEW}, headers=owner
    )
    assert r.status_code == 200, r.text
    assert (r.json()["lat"], r.json()["lng"]) == city_centroid(db, NEW)


def test_two_towns_with_almost_one_name_have_two_points():
    """עופרה (Binyamin) held the point of עופר (Carmel coast): 78 km off."""
    towns = json.loads(
        (
            Path(city_centroid.__code__.co_filename).parents[1]
            / "data"
            / "city_coordinates.json"
        ).read_text()
    )["cities"]
    assert towns["עופרה"] == pytest.approx([31.955, 35.26], abs=0.02)
    assert towns["עופר"] == pytest.approx([32.622, 34.983], abs=0.02)


def test_the_locations_editor_moves_the_business_point_too(client, db, town_only):
    admin, pid, row = town_only
    client.put(
        f"/admin/producers/{pid}/locations/{row.id}", json={"city": NEW}, headers=admin
    )
    there = city_centroid(db, NEW)
    assert _point(db, pid) == (NEW, NEW, there, there)


def test_a_removed_location_is_not_brought_back(client, db, town_only):
    admin, pid, row = town_only
    db.delete(row)
    db.commit()
    r = client.put(f"/admin/producers/{pid}", json={"city": NEW}, headers=admin)
    assert r.status_code == 200, r.text
    assert db.query(ProducerLocation).filter_by(producer_id=pid).count() == 0


NOWHERE = "יישוב שאינו בשום רשימה"


@pytest.mark.parametrize("form", ["business", "locations"])
def test_an_unknown_town_leaves_no_point_and_the_next_one_gives_it(
    client, db, town_only, form
):
    """It stayed in the old town, and the next change left it there for good."""
    admin, pid, row = town_only
    url = f"/admin/producers/{pid}"
    if form == "locations":
        url += f"/locations/{row.id}"
    assert client.put(url, json={"city": NOWHERE}, headers=admin).status_code == 200
    assert _point(db, pid) == (NOWHERE, NOWHERE, (None, None), (None, None))
    assert client.put(url, json={"city": NEW}, headers=admin).status_code == 200
    there = city_centroid(db, NEW)
    assert _point(db, pid) == (NEW, NEW, there, there)


def test_another_spelling_of_the_town_moves_nothing(client, db, town_only):
    admin, pid, _ = town_only
    client.put(f"/admin/producers/{pid}", json={"city": "חדרה "}, headers=admin)
    there = city_centroid(db, OLD)
    assert _point(db, pid)[2:] == (there, there)


def test_the_admin_form_does_not_make_two_unnamed_places_in_one_town(
    client, db, town_only
):
    admin, pid, row = town_only
    db.add(ProducerLocation(producer_id=pid, kind="pickup", city=NEW, lat=32.8, lng=35))
    db.commit()
    r = client.put(f"/admin/producers/{pid}", json={"city": NEW}, headers=admin)
    assert r.status_code == 422, r.text
    assert r.json()["detail"]["code"] == "location_same_city_needs_label"
    db.expire_all()
    assert db.get(Producer, pid).city == OLD
    row.label = "המאפייה"
    db.commit()
    r = client.put(f"/admin/producers/{pid}", json={"city": NEW}, headers=admin)
    assert r.status_code == 200, r.text
