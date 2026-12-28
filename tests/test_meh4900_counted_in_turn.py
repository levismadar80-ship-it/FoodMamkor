"""MEH-4900: how much one buyer may reserve, what the business gets back after a
mark, which orders a helper adds, and one waiting line per piece of news."""

from datetime import timedelta

import pytest

from app.models import ProducerLocation
from app.models.rescue import RescueOrder
from app.services import admin_digest
from app.services.rescue_writes import (
    MAX_OPEN_PLACES,
    MAX_RESERVATIONS_PER_DAY,
    MAX_TIMES_PER_OFFER,
)
from app.utils.clock import utc_now
from tests import test_meh3824_offer_filters as offers
from tests import test_rescue as bags
from tests.conftest import auth_header, make_user

shop = bags.shop
rescue_on = bags.rescue_on


def _reserve(client, offer, headers):
    return client.post(
        "/rescue/orders", json={"offer_id": str(offer.id), "qty": 1}, headers=headers
    )


def _buyer(db, email="steady@example.com"):
    buyer = make_user(db, email=email)
    db.commit()
    return buyer, auth_header(buyer)


def _place(db, shop, n):
    spot = ProducerLocation(
        producer_id=shop["producer"].id, kind="pickup", city="חיפה", label=f"נקודה {n}"
    )
    db.add(spot)
    db.flush()
    return spot


def test_a_buyer_has_bags_waiting_at_five_places_and_not_six(
    client, db, shop, rescue_on
):
    _, headers = _buyer(db)
    found = [
        bags._seed_offer(db, _place(db, shop, n)) for n in range(MAX_OPEN_PLACES + 1)
    ]
    second_item = bags._seed_offer(db, found[0].location)
    db.commit()
    for offer in found[:-1]:
        assert _reserve(client, offer, headers).status_code == 201
    refused = _reserve(client, found[-1], headers)
    assert refused.status_code == 409
    assert refused.json()["detail"]["code"] == "rescue_too_many_reservations"
    # One more thing from a place she already goes to is one trip, not a new one.
    assert _reserve(client, second_item, headers).status_code == 201
    # Another buyer still gets the sixth place's bag.
    _, other = _buyer(db, "second@example.com")
    assert _reserve(client, found[-1], other).status_code == 201


def test_the_same_bag_is_not_reserved_and_dropped_without_end(
    client, db, shop, rescue_on
):
    _, headers = _buyer(db)
    offer = bags._seed_offer(db, shop["location"])
    db.commit()
    for _ in range(MAX_TIMES_PER_OFFER):
        made = _reserve(client, offer, headers)
        assert made.status_code == 201
        dropped = client.post(
            f"/rescue/orders/{made.json()['id']}/cancel", headers=headers
        )
        assert dropped.status_code == 200, dropped.text
    assert _reserve(client, offer, headers).status_code == 409


@pytest.mark.parametrize(("hours_ago", "status"), [(1, 409), (25, 201)])
def test_a_day_has_twenty_reservations(client, db, shop, rescue_on, hours_ago, status):
    buyer, headers = _buyer(db)
    for n in range(MAX_RESERVATIONS_PER_DAY):
        past = bags._seed_offer(db, shop["location"])
        db.add(
            RescueOrder(
                offer_id=past.id,
                user_id=buyer.id,
                qty=1,
                pickup_code=f"{n:04d}",
                status="cancelled",
                cancelled_at=utc_now(),
                created_at=utc_now() - timedelta(hours=hours_ago),
            )
        )
    offer = bags._seed_offer(db, shop["location"])
    db.commit()
    assert _reserve(client, offer, headers).status_code == status


def test_a_no_show_mark_never_tells_the_business_who(client, db, shop, rescue_on):
    _, headers = _buyer(db)
    offer = bags._seed_offer(db, shop["location"])
    db.commit()
    made = _reserve(client, offer, headers).json()
    offer.pickup_start = utc_now() - timedelta(hours=3)
    offer.pickup_end = utc_now() - timedelta(hours=1)
    db.commit()
    marked = client.post(
        f"/rescue/orders/{made['id']}/no-show", headers=auth_header(shop["owner"])
    )
    assert marked.status_code == 200, marked.text
    assert marked.json()["status"] == "no_show"
    assert "user_id" not in marked.json()


def test_the_same_news_twice_waits_as_one_line(db, monkeypatch):
    from app.config import settings
    from app.models.email_outbox import EmailOutbox

    monkeypatch.setattr(settings, "admin_email", "admin@example.com")
    for line in ("מתכון חדש: א", "מתכון חדש: א ", "מתכון חדש: ב"):
        admin_digest.defer_in(db, admin_digest.APPROVE, line)
        db.commit()
    rows = db.query(EmailOutbox).filter_by(kind=admin_digest.DIGEST_KIND).all()
    assert sorted(r.body for r in rows) == ["מתכון חדש: א", "מתכון חדש: ב"]


def test_a_past_tab_is_its_latest_groups_and_the_open_tab_the_nearest(
    client, db, monkeypatch
):
    from app.routers import group_buys

    monkeypatch.setattr(group_buys, "PUBLIC_LIST_LIMIT", 2)
    business = offers._business(db, "טחנת הקמח")
    for status in ("open", "completed"):
        for days in (3, 1, 2):
            offers._group_buy(
                db,
                business,
                title=f"{days}",
                status=status,
                deadline=utc_now() + timedelta(days=days),
            )

    def titles(status):
        got = client.get("/group-buys", params={"status": status})
        assert got.status_code == 200, got.text
        return [g["title"] for g in got.json()]

    assert titles("open") == ["1", "2"]
    assert titles("completed") == ["2", "3"]
