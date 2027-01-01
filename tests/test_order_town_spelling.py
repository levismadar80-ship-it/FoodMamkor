"""A delivery is priced, refused and stored by the town, not by how the buyer
spelled it: the quote, the order and the custom request read one rule
(services/product_order_delivery.py buyer_city, app/data/cities.py
town_keys)."""

import pytest

from app.config import settings
from app.models.models import DeliveryArea
from app.models.product_orders import ProductOrder
from app.services import product_order_delivery as delivery
from tests.test_meh3216_order_quote import quote
from tests.test_meh3263_order_route import (  # noqa: F401
    Shop,
    send,
    sent,
)


@pytest.fixture(autouse=True)
def flag_on(monkeypatch):
    monkeypatch.setattr(settings, "product_orders_enabled", True, raising=False)


def delivering(db, *towns, nationwide=False, excluded=(), fee=30):
    shop = Shop(db)
    shop.producer.offers_delivery = True
    shop.producer.delivery_nationwide = nationwide
    shop.producer.delivery_excluded_cities = list(excluded)
    shop.producer.delivery_fee = fee
    for town in towns:
        name, own_fee = town if isinstance(town, tuple) else (town, None)
        db.add(
            DeliveryArea(producer_id=shop.producer.id, city=name, delivery_fee=own_fee)
        )
    db.commit()
    return shop


def to(client, shop, town):
    return quote(client, shop, fulfilment="delivery", delivery_city=town)


@pytest.mark.parametrize(
    "listed,typed",
    [
        ("הרצליה", "הרצלייה"),
        ("נהריה", "נהרייה"),
        ("זכרון יעקב", "זיכרון יעקב"),
        ("תל אביב-יפו", "יפו"),
        ("חיפה", "Haifa"),
        ("חיפה", "חיפה."),
        ("מג'דל שמס", "מג’דל שמס"),
    ],
)
def test_a_served_town_is_served_in_every_spelling(client, db, listed, typed):
    shop = delivering(db, listed)
    res = to(client, shop, typed)
    assert res.status_code == 200, res.text
    assert res.json()["delivery_fee_agorot"] == 3000


@pytest.mark.parametrize("typed", ["Eilat", "אילת.", "\u200fאילת"])
def test_an_excluded_town_stays_excluded_in_every_spelling(client, db, typed):
    shop = delivering(db, nationwide=True, excluded=["אילת"])
    res = to(client, shop, typed)
    assert res.status_code == 409, res.text
    assert res.json()["detail"]["code"] == "city_not_served"


def test_a_town_with_a_fee_of_its_own_is_charged_that_fee(client, db):
    shop = delivering(db, ("הרצליה", 55), "חיפה")
    assert to(client, shop, "הרצלייה").json()["delivery_fee_agorot"] == 5500


def test_the_row_of_the_neighbourhood_wins_over_its_town(client, db):
    shop = delivering(db, ("תל אביב-יפו", 20), ("יפו", 40))
    assert to(client, shop, "יפו").json()["delivery_fee_agorot"] == 4000
    assert to(client, shop, "תל אביב").json()["delivery_fee_agorot"] == 2000


def test_an_excluded_neighbourhood_is_not_reached_through_its_town(client, db):
    shop = delivering(db, "תל אביב-יפו", nationwide=True, excluded=["יפו"])
    assert to(client, shop, "יפו").status_code == 409
    assert to(client, shop, "תל אביב").status_code == 200


def test_a_town_in_no_list_is_asked_for_from_the_list(client, db):
    shop = delivering(db, nationwide=True)
    res = to(client, shop, "עיר שאין כזאת")
    assert res.status_code == 409
    assert res.json()["detail"] == {
        "code": "city_unknown",
        "message": delivery.CITY_UNKNOWN_DETAIL["message"],
        "params": {},
    }


def test_an_order_nobody_can_pick_a_town_for_takes_it_as_written(client, db):
    # The business writes the order itself, or a week of a repeat order is made.
    shop = delivering(db, nationwide=True)
    place = "מקום שלא ברשימה"
    with pytest.raises(delivery.DeliveryRefused):
        delivery.buyer_city(db, shop.producer, place)
    assert delivery.buyer_city(db, shop.producer, place, as_typed=True) == place


def test_a_place_the_business_itself_listed_is_accepted(client, db):
    shop = delivering(db, "שכונת הפרדסים")
    assert to(client, shop, "שכונת הפרדסים").status_code == 200


def test_a_place_only_the_official_table_knows_is_accepted(client, db):
    from app.models.models import City

    db.add(City(name_he="יישוב חדש לגמרי"))
    shop = delivering(db, nationwide=True)
    assert to(client, shop, "יישוב חדש לגמרי").status_code == 200


def test_a_business_that_stopped_delivering_says_that_first(client, db):
    shop = delivering(db)
    shop.producer.offers_delivery = False
    db.commit()
    res = to(client, shop, "עיר שאין כזאת")
    assert res.json()["detail"] == delivery.NO_DELIVERY_DETAIL


def test_the_order_is_stored_under_the_towns_own_name(client, db, sent):  # noqa: F811
    shop = delivering(db, "חיפה")
    res = send(
        client,
        shop,
        sent,
        fulfilment="delivery",
        delivery_city="Haifa",
        delivery_address="הרצל 1",
    )
    assert res.status_code == 201, res.text
    order = db.query(ProductOrder).one()
    assert (order.delivery_city, order.delivery_fee_agorot) == ("חיפה", 3000)
