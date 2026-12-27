"""MEH-4467 (Sapir 26/12/2026): no page goes live without saying how customers
receive the goods.

The rule itself is held by tests/fixtures/receiving_cases.json, which
frontend/__tests__/ReceivingCasesShared.test.js reads too. Below it: every way
a page reaches the site asks the rule, and a page already there is left alone.
"""

import json
from pathlib import Path
from types import SimpleNamespace

import pytest

from app.models import Producer, ProducerLocation, ProducerOrderSettings, User
from app.services.invite_gate import GAP_RECEIVING, content_gaps
from app.services.submission_gate import (
    MISSING_LOCATION,
    MISSING_RECEIVING,
    declares_receiving,
    submission_missing_items,
)
from _test_producer_owner_invite__common import invite
from conftest import auth_header, make_submit_ready_producer, make_user

CASES = json.loads(
    (Path(__file__).parent / "fixtures" / "receiving_cases.json").read_text(
        encoding="utf-8"
    )
)["cases"]


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_shared_cases(case):
    given = dict(case["producer"])
    workshops = given.pop("workshops")
    row = SimpleNamespace(
        **{
            **given,
            "products": [object()] * given["products"],
            "delivery_areas": [
                SimpleNamespace(city=c) for c in given["delivery_cities"]
            ],
            "locations": [
                SimpleNamespace(**{"city": "חיפה", "address": None, **loc})
                for loc in given["locations"]
            ],
        }
    )
    assert declares_receiving(row, experiences=workshops) is case["declares"]  # type: ignore[arg-type]


def _silent(db, status: str) -> Producer:
    """Complete in every other way: an address, and no word on how to buy."""
    producer, _owner = make_submit_ready_producer(db, status=status)
    producer.slug = "silent-page"
    for loc in producer.locations:
        loc.opening_hours = None
    db.commit()
    db.refresh(producer)
    return producer


def _admin(db):
    return auth_header(make_user(db, role="admin"))


def test_the_submit_gate_names_it_once(db):
    producer = _silent(db, "draft")
    assert submission_missing_items(producer) == [MISSING_RECEIVING]
    # Delivery only, no city: the location row already asks for the cities.
    producer.has_physical_location = False
    producer.offers_delivery = True
    db.flush()
    assert submission_missing_items(producer) == [MISSING_LOCATION]


@pytest.mark.parametrize("answer", ["hours", "arranged"])
def test_approval_waits_for_the_answer(client, db, answer):
    producer = _silent(db, "pending")
    headers = _admin(db)
    url = f"/admin/producers/{producer.id}/approve"
    refused = client.post(url, headers=headers)
    assert refused.status_code == 422, refused.text
    assert refused.json()["detail"]["code"] == "approve_no_receiving"
    db.refresh(producer)
    assert producer.status == "pending"

    if answer == "hours":
        producer.locations[0].opening_hours = "Sun-Thu 09:00-18:00"
    else:
        producer.by_arrangement = True
    db.commit()
    approved = client.post(url, headers=headers)
    assert approved.status_code == 200, approved.text


def test_a_paused_page_comes_back_only_with_the_answer(client, db):
    producer = _silent(db, "inactive")
    url = f"/admin/producers/{producer.id}/toggle-status"
    assert client.post(url, headers=_admin(db)).status_code == 422
    db.refresh(producer)
    assert producer.status == "inactive"


def test_a_live_page_is_not_taken_down(client, db):
    """The four live pages of 26/12: still live, still editable, can be paused."""
    producer = _silent(db, "approved")
    headers = _admin(db)
    assert client.get(f"/producers/{producer.id}").status_code == 200
    edited = client.put(
        f"/admin/producers/{producer.id}", json={"story": None}, headers=headers
    )
    assert edited.status_code == 200, edited.text
    db.refresh(producer)
    assert producer.status == "approved"
    paused = client.post(
        f"/admin/producers/{producer.id}/toggle-status", headers=headers
    )
    assert paused.status_code == 200, paused.text


def test_accepting_an_invite_keeps_a_silent_page_hidden(db):
    producer = _silent(db, "inactive")
    assert content_gaps(db, producer) == [GAP_RECEIVING]
    producer.by_arrangement = True
    db.commit()
    assert content_gaps(db, producer) == []


def test_the_invite_page_promises_to_publish_only_a_complete_page(client, db):
    producer = _silent(db, "inactive")
    db.query(User).filter(User.producer_id == producer.id).update({"producer_id": None})
    db.commit()
    invited, token = invite(client, db, producer)
    assert invited.status_code == 200, invited.text
    url = f"/auth/owner-invite/{token}"
    assert client.get(url).json()["will_publish"] is False
    producer.by_arrangement = True
    db.commit()
    assert client.get(url).json()["will_publish"] is True


def test_site_orders_collected_at_the_address_are_an_answer(client, db):
    """MEH-4786: orders by the day, collected at the main address, no hours
    written. The un-pause and an accepted invite give the same answer."""
    producer = _silent(db, "inactive")
    if not producer.locations:
        db.add(
            ProducerLocation(
                producer_id=producer.id,
                kind="branch",
                is_primary=True,
                city="חיפה",
                address="הרצל 1",
                lat=32.8,
                lng=35.0,
            )
        )
    db.add(
        ProducerOrderSettings(producer_id=producer.id, enabled=True, time_mode="day")
    )
    db.commit()
    assert content_gaps(db, producer) == []
    url = f"/admin/producers/{producer.id}/toggle-status"
    back = client.post(url, headers=_admin(db))
    assert back.status_code == 200, back.text


@pytest.mark.parametrize(
    ("body", "status"),
    [
        ({}, 422),
        ({"as_draft": True}, 201),
        ({"by_arrangement": True}, 201),
        ({"offers_delivery": True, "delivery_area_cities": ["חיפה"]}, 201),
    ],
    ids=["live and silent", "a draft", "by arrangement", "delivers to a city"],
)
def test_a_page_the_admin_creates(client, db, body, status):
    resp = client.post(
        "/admin/producers",
        json={"name": "עסק חדש", "city": "חיפה", "phone": "0521234567", **body},
        headers=_admin(db),
    )
    assert resp.status_code in (status, 200 if status == 201 else status), resp.text
    assert db.query(Producer).count() == (0 if status == 422 else 1)
    assert status != 422 or db.query(ProducerLocation).count() == 0
