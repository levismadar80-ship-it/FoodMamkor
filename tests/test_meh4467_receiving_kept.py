"""MEH-4467: a live page may change how customers receive the goods, not lose it.

Every save that writes a way (hours, «בתיאום מראש», delivery, stores, places)
is tried here, the owner's and the admin's. A page that is already live
without an answer, and a page that is not live, go on saving.
"""

import pytest

from app.models import DeliveryArea, Producer, ProducerLocation
from conftest import auth_header, make_submit_ready_producer, make_user

OWNER = "/producers/me"


def _page(db, *, status: str = "approved", **ways) -> tuple[Producer, dict, dict]:
    """A page with exactly the ways named: columns, `city` (delivery) or
    `point` (a pickup point). Returns it with the owner's and admin's headers."""
    producer, owner = make_submit_ready_producer(db, status=status)
    producer.opening_hours = None
    for loc in producer.locations:
        loc.opening_hours = None
    city, point = ways.pop("city", None), ways.pop("point", False)
    for field, value in ways.items():
        setattr(producer, field, value)
    if city:
        producer.offers_delivery = True
        db.add(DeliveryArea(producer_id=producer.id, city=city))
    if point:
        db.add(
            ProducerLocation(
                producer_id=producer.id, kind="pickup", city="חיפה", label="הדואר"
            )
        )
    db.commit()
    db.refresh(producer)
    return producer, auth_header(owner), auth_header(make_user(db, role="admin"))


def _refused(resp) -> None:
    assert resp.status_code == 422, resp.text
    assert resp.json()["detail"]["code"] == "receiving_required"


REMOVALS = [
    ({"by_arrangement": True}, {"by_arrangement": False}),
    ({"partner_stores": ["המעדנייה"]}, {"partner_stores": []}),
    ({"city": "חיפה"}, {"offers_delivery": False, "delivery_areas": []}),
]


@pytest.mark.parametrize("who", ["owner", "admin"])
@pytest.mark.parametrize(("ways", "body"), REMOVALS, ids=["arranged", "store", "city"])
def test_the_last_way_stays(client, db, who, ways, body):
    producer, owner, admin = _page(db, **ways)
    url, headers = (
        (OWNER, owner) if who == "owner" else (f"/admin/producers/{producer.id}", admin)
    )
    _refused(
        client.put(url, json={**body, "short_description": "לחם"}, headers=headers)
    )
    db.refresh(producer)
    # The whole save is dropped, not only the removal.
    assert producer.short_description != "לחם"
    assert producer.by_arrangement or producer.partner_stores or producer.delivery_areas

    # Swapped for another way in the same save.
    swap = {**body, "delivery_nationwide": True, "offers_delivery": True}
    saved = client.put(url, json=swap, headers=headers)
    assert saved.status_code == 200, saved.text


@pytest.mark.parametrize("who", ["owner", "admin"])
@pytest.mark.parametrize("how", ["delete", "hours"])
def test_the_last_place_stays(client, db, who, how):
    producer, owner, admin = _page(db, point=how == "delete")
    if how == "delete":
        loc = next(x for x in producer.locations if x.kind == "pickup")
    else:
        loc = next(x for x in producer.locations if x.is_primary)
        loc.opening_hours = "Sun-Thu 09:00-18:00"
        db.commit()
    base, headers = (
        (f"{OWNER}/locations", owner)
        if who == "owner"
        else (f"/admin/producers/{producer.id}/locations", admin)
    )

    def remove():
        url = f"{base}/{loc.id}"
        if how == "delete":
            return client.delete(url, headers=headers)
        return client.put(url, json={"opening_hours": None}, headers=headers)

    _refused(remove())
    db.expire_all()
    assert db.get(ProducerLocation, loc.id) is not None
    producer.by_arrangement = True
    db.commit()
    assert remove().status_code in (200, 204)


@pytest.mark.parametrize("who", ["owner", "admin"])
def test_a_live_page_without_an_answer_still_saves(client, db, who):
    """The pages that went live before the rule: any other change is saved."""
    producer, owner, admin = _page(db)
    url, headers = (
        (OWNER, owner) if who == "owner" else (f"/admin/producers/{producer.id}", admin)
    )
    body = {"short_description": "לחם מחמצת", "by_arrangement": False}
    saved = client.put(url, json=body, headers=headers)
    assert saved.status_code == 200, saved.text
    assert saved.json()["short_description"] == "לחם מחמצת"


@pytest.mark.parametrize("status", ["draft", "inactive"])
def test_a_page_that_is_not_live_may_drop_it(client, db, status):
    """The way back to the site asks again (submit, approve, un-pause)."""
    _producer, owner, _admin = _page(db, status=status, by_arrangement=True)
    saved = client.put(OWNER, json={"by_arrangement": False}, headers=owner)
    assert saved.status_code == 200, saved.text
