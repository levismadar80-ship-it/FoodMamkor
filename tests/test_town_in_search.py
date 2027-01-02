"""A search by town answers as the order does (MEH-4821, 01/01/2027).

The order knew that a delivery to «תל אביב-יפו» reaches «יפו»; the filter of the
business list did not, and hid businesses that deliver there. Every case of
tests/fixtures/delivery_town_cases.json is asked of the list too.
"""

import json
from datetime import timedelta
from pathlib import Path

import pytest

from app.data.cities import places_within
from app.models.models import DeliveryArea
from app.services.available_on import _answers, _Ask
from app.utils.clock import israel_today, utc_now
from tests.conftest import make_producer

CASES = json.loads(
    (Path(__file__).parent / "fixtures" / "delivery_town_cases.json").read_text(
        encoding="utf-8"
    )
)["cases"]
EVERY_DAY = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי"]


def _business(db, *, days=None, **case):
    shop = make_producer(db, name="המאפייה", city="נצרת")
    shop.offers_delivery = True
    shop.delivery_nationwide = case.get("nationwide", False)
    shop.delivery_excluded_cities = case.get("excluded", [])
    for area in case.get("areas", []):
        db.add(DeliveryArea(producer_id=shop.id, city=area["city"], delivery_days=days))
    db.commit()
    return shop


def _found(client, **asked):
    answer = client.get("/producers", params=asked)
    assert answer.status_code == 200, answer.text
    body = answer.json()
    return [row["id"] for row in (body["items"] if "items" in body else body)]


@pytest.mark.parametrize("case", CASES, ids=lambda case: case["name"])
def test_the_list_agrees_with_the_order_on_a_town(client, db, case):
    shop = _business(db, **case)
    want = [str(shop.id)] if case["served"] else []
    assert _found(client, delivery_city=case["city"]) == want
    assert _found(client, near_city=case["city"]) == want


@pytest.mark.parametrize("case", CASES, ids=lambda case: case["name"])
def test_a_delivery_day_reaches_the_same_towns(client, db, case):
    """Nationwide with no row names no day, so a row is needed here."""
    shop = _business(db, days=EVERY_DAY, **case)
    want = [str(shop.id)] if case["served"] and case["areas"] else []
    asked = {"delivery_city": case["city"], "delivery_days": "שלישי"}
    assert _found(client, **asked) == want

    day = israel_today() + timedelta(days=1)
    town = case["city"]
    ask = _Ask(day, utc_now(), [town], frozenset(places_within(town)))
    # The list asks this only of businesses the town's filter let through.
    if case["served"]:
        assert _answers(shop, "delivery", ask, site_orders=False)


def test_a_neighbourhoods_own_day_is_the_one_that_counts(client, db):
    shop = _business(db, areas=[{"city": "תל אביב-יפו"}], days=["שלישי"])
    asked = {"delivery_city": "יפו", "delivery_days": "שלישי"}
    assert _found(client, **asked) == [str(shop.id)]
    db.add(DeliveryArea(producer_id=shop.id, city="יפו", delivery_days=["שישי"]))
    db.commit()
    assert _found(client, **asked) == []


def test_a_shop_in_a_neighbourhood_is_in_the_town(client, db):
    shop = make_producer(db, name="המאפייה", city="יפו")
    db.commit()
    assert _found(client, near_city="תל אביב") == [str(shop.id)]
    assert _found(client, near_city="חיפה") == []
