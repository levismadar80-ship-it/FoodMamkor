"""MEH-4467 — what a business page states about ordering holds on the site too.

Two terms a customer reads at the top of a shop were displayed and not held:
«מזמינים לפחות שבועיים מראש» (the site stopped at a week) and the delivery
minimum of a business that sends parcels to the whole country.
"""

from datetime import date, datetime, time, timedelta

import pytest

from app.models.catalog import DeliveryArea
from app.models.product_orders import ProducerOrderSettings
from app.models.utc_datetime import as_utc
from app.schemas.product_order_buy import OrderQuoteIn
from app.services import holiday_order_by, product_lead_days
from app.services.order_date_filter import producer_ids_open_on
from app.services.product_order_quote import quote_order
from app.services.product_order_slots import ClosedDays, Slot, horizon_days
from app.utils.clock import ISRAEL_TZ, israel_today, utc_now
from tests import test_meh3263_order_route as route
from tests.test_meh3263_order_route import Shop, code_for, valid_order_payload
from tests.test_meh4293_shipping import FEE, _menu, _ship, _shipping_shop

flag_on = route.flag_on
sent = route.sent

WEEK_HOURS = 168


def _states(db, shop, days):
    shop.producer.order_lead_days = days
    db.commit()


def _first_slot(client, shop):
    starts = [s["start"] for s in _menu(client, shop)["slots"]]
    return min(starts)


# --- more than a week ahead ------------------------------------------------------


@pytest.mark.parametrize("days", [8, 14, 30])
def test_no_time_is_offered_sooner_than_the_page_says(client, db, flag_on, days):
    shop = Shop(db, lead_time_hours=WEEK_HOURS)
    _states(db, shop, days)
    menu = _menu(client, shop)
    earliest = utc_now() + timedelta(days=days)
    assert menu["slots"], "a long notice must leave days to choose from"
    assert min(s["start"] for s in menu["slots"]) >= earliest.isoformat()[:16]
    # The sheet counts «להזמין עד» from this number.
    assert menu["lead_time_hours"] == days * 24


def test_an_order_for_next_week_is_refused_when_the_page_says_two(
    client, db, flag_on, sent
):
    shop = Shop(db, lead_time_hours=WEEK_HOURS)
    slot = _first_slot(client, shop)  # a week and a bit from now
    _states(db, shop, 14)
    body = valid_order_payload(shop, slot, code_for(client, shop, sent))
    assert client.post("/product-orders", json=body).status_code == 409


@pytest.mark.parametrize(
    ("days", "hours", "held"),
    [
        (None, 24, 24),
        (None, WEEK_HOURS, WEEK_HOURS),
        (7, WEEK_HOURS, WEEK_HOURS),
        (14, WEEK_HOURS, 14 * 24),
        # A finer notice than a week is the business's own choice for the site.
        (2, 36, 36),
        (14, 48, 48),
    ],
)
def test_the_notice_a_buyer_is_held_to(db, days, hours, held):
    shop = Shop(db, lead_time_hours=hours)
    _states(db, shop, days)
    row = db.get(ProducerOrderSettings, shop.producer.id)
    assert product_lead_days.site_lead_hours(shop.producer, row) == held


def test_the_date_search_agrees_with_the_order_sheet(db, flag_on):
    shop = Shop(db, lead_time_hours=WEEK_HOURS)
    soon, far = israel_today() + timedelta(days=9), israel_today() + timedelta(days=17)
    assert shop.producer.id in producer_ids_open_on(db, soon, "pickup")
    _states(db, shop, 14)
    assert shop.producer.id not in producer_ids_open_on(db, soon, "pickup")
    assert shop.producer.id in producer_ids_open_on(db, far, "pickup")


def test_the_holiday_page_reads_the_same_notice():
    assert holiday_order_by.site_lead_hours is product_lead_days.site_lead_hours


def test_a_month_ahead_still_leaves_a_week_to_choose():
    assert horizon_days(product_lead_days.lead_with_notice(None, 30 * 24), 14) == 37
    assert horizon_days(product_lead_days.lead_with_notice(21, 48), 14) == 28


# --- the delivery minimum of a parcel --------------------------------------------


def _nationwide(db, shop, minimum, nationwide=True):
    shop.producer.offers_delivery = True
    shop.producer.delivery_nationwide = nationwide
    shop.producer.delivery_min_order = minimum
    db.commit()


def test_a_parcel_under_the_page_minimum_is_refused(client, db, flag_on, sent):
    shop = _shipping_shop(db)
    _nationwide(db, shop, 100)
    items = [{"product_id": str(shop.bread.id), "qty": 1}]  # 28 ₪
    quote = client.post(
        "/product-orders/quote",
        json={
            "producer_id": shop.id,
            "items": items,
            "fulfilment": "shipping",
            "delivery_city": "אילת",
        },
    )
    order = _ship(client, shop, sent, items)
    for answer in (quote, order):
        assert answer.status_code == 409
        assert answer.json()["detail"]["code"] == "order_delivery_minimum"


def test_a_parcel_at_the_page_minimum_is_taken(client, db, flag_on, sent):
    shop = _shipping_shop(db)
    _nationwide(db, shop, 56)
    items = [{"product_id": str(shop.bread.id), "qty": 2}]  # 56 ₪
    assert _ship(client, shop, sent, items).status_code == 201


def test_a_minimum_for_her_own_round_does_not_bind_a_parcel(client, db, flag_on, sent):
    shop = _shipping_shop(db)
    _nationwide(db, shop, 100, nationwide=False)
    items = [{"product_id": str(shop.bread.id), "qty": 1}]
    assert _ship(client, shop, sent, items).status_code == 201


def test_the_business_adding_a_parcel_itself_is_not_held(client, db, flag_on):
    shop = _shipping_shop(db)
    _nationwide(db, shop, 100)
    body = OrderQuoteIn(
        producer_id=shop.producer.id,
        items=[{"product_id": shop.bread.id, "qty": 1}],
        fulfilment="shipping",
        delivery_city="אילת",
    )
    assert quote_order(db, body, for_owner=True).delivery_fee_agorot == FEE


# --- a delivery to the whole country, but not there --------------------------------


def test_a_city_left_out_of_the_whole_country_gets_no_delivery(client, db, flag_on):
    shop = Shop(db)
    _nationwide(db, shop, None)
    shop.producer.delivery_fee = 30
    shop.producer.delivery_excluded_cities = ["אילת"]
    db.commit()

    def quote(city):
        return client.post(
            "/product-orders/quote",
            json={
                "producer_id": shop.id,
                "items": [{"product_id": str(shop.bread.id), "qty": 1}],
                "fulfilment": "delivery",
                "delivery_city": city,
            },
        )

    assert quote("חיפה").status_code == 200
    refused = quote("אילת")
    assert refused.status_code == 409
    assert refused.json()["detail"]["code"] == "city_not_served"


def _parcel_quote(client, shop, city, qty=1):
    return client.post(
        "/product-orders/quote",
        json={
            "producer_id": shop.id,
            "items": [{"product_id": str(shop.bread.id), "qty": qty}],
            "fulfilment": "shipping",
            "delivery_city": city,
        },
    )


def test_a_city_left_out_of_the_whole_country_gets_no_parcel(client, db, flag_on, sent):
    shop = _shipping_shop(db)
    _nationwide(db, shop, None)
    shop.producer.delivery_excluded_cities = ["אילת"]
    db.commit()
    assert _parcel_quote(client, shop, "חיפה").status_code == 200
    items = [{"product_id": str(shop.bread.id), "qty": 1}]
    for answer in (
        _parcel_quote(client, shop, "אילת"),
        _ship(client, shop, sent, items, delivery_city="אילת"),
    ):
        assert answer.status_code == 409
        assert answer.json()["detail"]["code"] == "city_not_served"


@pytest.mark.parametrize(
    ("page", "its_own", "status"), [(100, 20, 200), (None, 200, 409), (100, None, 409)]
)
def test_a_parcel_is_held_to_the_minimum_the_page_shows_for_that_city(
    client, db, flag_on, page, its_own, status
):
    shop = _shipping_shop(db)
    _nationwide(db, shop, page)
    db.add(DeliveryArea(producer_id=shop.producer.id, city="חיפה", min_order=its_own))
    db.commit()
    assert _parcel_quote(client, shop, "חיפה").status_code == status  # 28 ₪


# --- shorter hours on one date ---------------------------------------------------

USUAL = {"open": "09:00", "close": "17:00"}


def _short_day(db, shop, day, ranges, usual=USUAL):
    shop.producer.order_window = {day.strftime("%A").lower(): [usual]}
    shop.producer.special_hours = {day.isoformat(): {"ranges": ranges}}
    db.commit()


def _hours_of(client, shop, day):
    local = [
        as_utc(datetime.fromisoformat(s["start"])).astimezone(ISRAEL_TZ)
        for s in _menu(client, shop)["slots"]
    ]
    return [s.hour for s in local if s.date() == day]


def _open_day(client, shop):
    """A day a few days ahead with its full hours."""
    starts = sorted(s["start"] for s in _menu(client, shop)["slots"])
    first = as_utc(datetime.fromisoformat(starts[0])).astimezone(ISRAEL_TZ).date()
    return first + timedelta(days=2)


def test_an_order_after_the_shorter_hours_of_a_date_is_refused(
    client, db, flag_on, sent
):
    shop = Shop(db)
    day = _open_day(client, shop)
    offered = [s["start"] for s in _menu(client, shop)["slots"]]
    before = _hours_of(client, shop, day)
    late = next(
        s
        for s in reversed(offered)
        if as_utc(datetime.fromisoformat(s)).astimezone(ISRAEL_TZ).date() == day
    )
    noon = before[0] + 1  # open for its first hour only
    code = code_for(client, shop, sent)
    _short_day(
        db,
        shop,
        day,
        [{"open": "00:00", "close": f"{noon:02d}:00"}],
        usual={"open": "00:00", "close": "23:59"},
    )
    # special_hours: the page says the business closes early on that date.
    after = _hours_of(client, shop, day)
    assert len(before) > 1 and after == before[:1]
    assert _hours_of(client, shop, day + timedelta(days=1)), "other days stay"
    refused = client.post("/product-orders", json=valid_order_payload(shop, late, code))
    assert refused.status_code == 409


def _slot(day, starts, ends):
    at = lambda hour: datetime.combine(day, time(hour), tzinfo=ISRAEL_TZ)  # noqa: E731
    return Slot(at(starts), at(ends), "pickup", True)


@pytest.mark.parametrize(
    ("that_day", "starts", "ends", "cut"),
    [
        ((9, 12), 10, 12, False),
        ((9, 12), 11, 13, True),
        ((9, 12), 16, 18, True),  # its usual part, 16 to 17, is closed
        ((9, 12), 18, 20, False),  # evening round, never in the usual hours
        ((9, 17), 16, 18, False),  # the usual hours, confirmed for the holiday
        ((12, 17), 9, 10, True),
    ],
)
def test_only_the_hours_the_date_lost_are_cut(that_day, starts, ends, cut):
    day = date(2026, 12, 31)
    hours = tuple(time(h) for h in that_day)
    closed = ClosedDays(short={day: (((time(9), time(17)),), (hours,))})
    assert closed.cuts(_slot(day, starts, ends)) is cut
