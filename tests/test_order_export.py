"""MEH-3962 follow-up — «הורדת קבצים»: GET /producers/me/product-orders/export.

Every order of a month or a year, whatever became of it (product orders, joins
of group buys, surprise bags), and the payments
recorded in that time. The owner's own business only; never a phone or address.
"""

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import pytest
from app.models.models import GroupBuyCommit, ProducerLocation, RescueOrder
from app.models.producer_staff import ProducerStaff
from app.utils.clock import utc_now

from tests import test_meh3263_order_route as route
from tests._test_meh3263_order_route__common import Shop
from tests.conftest import auth_header, make_user
from tests.test_group_buys_api import _make_group_buy
from tests.test_order_month_report import _line, _order, _pay
from tests.test_rescue import _seed_offer

flag_on = route.flag_on

EXPORT = "/producers/me/product-orders/export"


def _get(client, shop, period):
    return client.get(EXPORT, params={"period": period}, headers=shop.headers)


def test_a_year_holds_every_order_with_what_became_of_it(client, db, flag_on):
    shop = Shop(db)
    done = _order(db, shop, date(2026, 1, 1), status="handed")
    _line(db, done, 3000, qty=2)
    _pay(db, done, 2000, date(2026, 1, 1))
    _pay(db, done, 1500, date(2026, 2, 3))
    _order(db, shop, date(2026, 12, 31), hour=23, status="cancelled")
    _order(db, shop, date(2025, 12, 31), hour=23)
    _order(db, shop, date(2027, 1, 1), hour=0)

    body = _get(client, shop, "2026").json()

    assert [(o["order_day"], o["status"]) for o in body["orders"]] == [
        ("2026-01-01", "handed"),
        ("2026-12-31", "cancelled"),
    ]
    assert body["orders"][0]["paid_agorot"] == 3500
    assert body["orders"][1]["paid_agorot"] == 0
    assert body["orders"][0]["items"] == [
        {"name": "עוגיות", "variant_name": None, "qty": 2, "price_unit": "unit"}
    ]
    assert [p["paid_on"] for p in body["payments"]] == ["2026-01-01", "2026-02-03"]


def test_an_order_marked_paid_without_a_sum_is_not_written_as_zero(client, db, flag_on):
    shop = Shop(db)
    marked = _order(db, shop, date(2026, 1, 1), status="handed")
    marked.paid_at = utc_now()
    owed = _order(db, shop, date(2026, 1, 2), status="handed")
    assert owed.paid_at is None
    db.commit()

    body = _get(client, shop, "2026").json()

    assert [o["paid_agorot"] for o in body["orders"]] == [None, 0]


def test_a_month_holds_only_its_own_orders_and_payments(client, db, flag_on):
    shop = Shop(db)
    order = _order(db, shop, date(2026, 11, 30), hour=23)
    _pay(db, order, 1000, date(2026, 12, 1))
    _order(db, shop, date(2026, 12, 1), hour=0)

    november = _get(client, shop, "2026-11").json()

    assert [o["order_day"] for o in november["orders"]] == ["2026-11-30"]
    assert november["payments"] == []


def test_the_file_has_no_phone_and_no_address(client, db, flag_on):
    shop = Shop(db)
    order = _order(db, shop, date(2026, 11, 5))
    answer = _get(client, shop, "2026")
    assert set(answer.json()["orders"][0]) == {
        "kind", "order_day", "ordered_on", "customer_name", "pickup_code",
        "status", "fulfilment", "source", "items", "total_agorot", "paid_agorot",
    }  # fmt: skip
    assert order.customer_phone not in answer.text


def test_another_business_is_never_in_my_file(client, db, flag_on):
    mine, other = Shop(db), Shop(db)
    order = _order(db, other, date(2026, 11, 5))
    _pay(db, order, 1000, date(2026, 11, 5))
    assert _get(client, mine, "2026").json() == {"orders": [], "payments": []}


@pytest.mark.parametrize(
    "period", ["", "26", "2026-13", "2026-1", "20266", "1999", "٢٠٢٦"]
)
def test_a_malformed_period_is_refused(client, db, flag_on, period):
    assert _get(client, Shop(db), period).status_code == 422


def test_order_staff_cannot_read_the_file(client, db, flag_on):
    shop = Shop(db)
    person = make_user(db, email="staff-export@example.com", name="נועה כהן")
    db.add(
        ProducerStaff(
            producer_id=shop.producer.id,
            user_id=person.id,
            invited_email=person.email,
            expires_at=utc_now() + timedelta(days=7),
            status="active",
        )
    )
    db.commit()
    answer = client.get(EXPORT, params={"period": "2026"}, headers=auth_header(person))
    assert answer.status_code == 403


def test_no_one_signed_out_reads_the_file(client, db, flag_on):
    assert client.get(EXPORT, params={"period": "2026"}).status_code == 401


def test_the_file_is_dark_while_ordering_is_off(client, db):
    assert _get(client, Shop(db), "2026").status_code == 404


def test_the_file_is_never_cached(client, db, flag_on):
    assert _get(client, Shop(db), "2026").headers["cache-control"] == "no-store"


def test_past_the_cap_the_file_is_refused_not_cut(client, db, flag_on, monkeypatch):
    monkeypatch.setattr("app.services.product_order_export.MAX_ORDERS", 1)
    shop = Shop(db)
    _order(db, shop, date(2026, 11, 5))
    assert _get(client, shop, "2026").status_code == 200
    _order(db, shop, date(2026, 10, 5))
    answer = _get(client, shop, "2026")
    assert answer.status_code == 409
    assert "חודש אחד" in str(answer.json()["detail"])


# ---------- group buys and surprise bags in the same file ----------


def _at(year, month, day, hour=10):
    return datetime(year, month, day, hour, tzinfo=UTC)


def _join(db, shop, code, *, pickup=None, deadline=None, qty=2, group=None, **marks):
    if group is None:
        group = _make_group_buy(
            db, shop.producer, status="funded", deadline=deadline or _at(2026, 11, 1)
        )
        group.pickup_starts_at = pickup
        group.pickup_ends_at = pickup + timedelta(hours=2) if pickup else None
    person = make_user(db, email=f"join{code}@example.com", name="נועה כהן")
    db.add(
        GroupBuyCommit(
            group_buy_id=group.id,
            user_id=person.id,
            quantity=qty,
            pickup_code=code,
            created_at=_at(2026, 10, 1),
            **marks,
        )
    )
    db.commit()
    return group


def _bag(db, shop, code, pickup, *, status="reserved"):
    place = ProducerLocation(
        producer_id=shop.producer.id, kind="branch", city="חיפה", address="הנביאים 10",
        lat=32.79, lng=34.98, location_precision="exact",
    )  # fmt: skip
    db.add(place)
    db.commit()
    offer = _seed_offer(
        db, place, date=pickup.date(), pickup_start=pickup,
        pickup_end=pickup + timedelta(hours=2), cancel_until=pickup,
    )  # fmt: skip
    person = make_user(db, email=f"bag{code}@example.com", name="דנה לוי")
    db.add(
        RescueOrder(
            offer_id=offer.id, user_id=person.id, qty=2, pickup_code=code,
            status=status, created_at=pickup - timedelta(hours=3),
        )
    )  # fmt: skip
    db.commit()


def test_joins_and_bags_sit_among_the_orders_by_day(client, db, flag_on):
    shop = Shop(db)
    _order(db, shop, date(2026, 11, 20))
    _join(db, shop, "0431", pickup=_at(2026, 11, 10))
    _bag(db, shop, "7702", _at(2026, 11, 15), status="cancelled")

    answer = _get(client, shop, "2026-11")
    rows = answer.json()["orders"]

    assert [(o["kind"], o["order_day"], o["status"]) for o in rows] == [
        ("group_buy", "2026-11-10", "funded"),
        ("rescue", "2026-11-15", "cancelled"),
        ("product", "2026-11-20", rows[2]["status"]),
    ]
    join, bag = rows[0], rows[1]
    assert (join["total_agorot"], bag["total_agorot"]) == (2 * 9000, 2 * 1500)
    assert join["items"] == [{"name": "קמח מלא", "variant_name": None, "qty": 2, "price_unit": None}]
    assert bag["items"] == [{"name": None, "variant_name": None, "qty": 2, "price_unit": None}]
    assert join["ordered_on"] == "2026-10-01"
    # What was paid is not known here: never a zero.
    assert join["paid_agorot"] is None and bag["paid_agorot"] is None


def test_a_join_or_a_bag_shows_its_code_and_never_a_name(client, db, flag_on):
    shop = Shop(db)
    _join(db, shop, "0431", pickup=_at(2026, 11, 10))
    _bag(db, shop, "7702", _at(2026, 11, 15))
    answer = _get(client, shop, "2026")
    assert [
        (o["customer_name"], o["pickup_code"]) for o in answer.json()["orders"]
    ] == [
        (None, "0431"),
        (None, "7702"),
    ]
    assert "נועה" not in answer.text and "דנה" not in answer.text


def test_the_mark_on_a_join_wins_over_the_state_of_its_group(client, db, flag_on):
    shop = Shop(db)
    group = _join(db, shop, "0001", pickup=_at(2026, 11, 10), handed_at=utc_now())
    _join(db, shop, "0002", group=group, no_show_at=utc_now())
    _join(db, shop, "0003", group=group)
    rows = _get(client, shop, "2026").json()["orders"]
    assert {o["pickup_code"]: o["status"] for o in rows} == {
        "0001": "handed",
        "0002": "no_show",
        "0003": "funded",
    }


def test_a_join_pays_the_price_its_group_reached(client, db, flag_on):
    shop = Shop(db)
    group = _join(db, shop, "0001", pickup=_at(2026, 11, 10), qty=3)
    group.final_price_per_unit = Decimal("75.50")
    db.commit()
    rows = _get(client, shop, "2026").json()["orders"]
    assert rows[0]["total_agorot"] == 3 * 7550


def test_a_price_that_can_still_drop_is_not_a_sum(client, db, flag_on):
    shop = Shop(db)
    group = _join(db, shop, "0001", pickup=_at(2026, 11, 10), qty=3)
    group.price_tiers = [{"min_units": 5, "price": "80.00"}]
    db.commit()
    assert _get(client, shop, "2026").json()["orders"][0]["total_agorot"] is None
    group.final_price_per_unit = Decimal("80.00")
    db.commit()
    assert _get(client, shop, "2026").json()["orders"][0]["total_agorot"] == 3 * 8000


def test_a_group_with_no_pickup_time_is_filed_by_its_deadline(client, db, flag_on):
    shop = Shop(db)
    _join(db, shop, "0001", deadline=_at(2026, 9, 30))
    assert _get(client, shop, "2026-10").json()["orders"] == []
    rows = _get(client, shop, "2026-09").json()["orders"]
    assert [o["order_day"] for o in rows] == [None]


def test_joins_and_bags_keep_the_year_edges_of_israel(client, db, flag_on):
    shop = Shop(db)
    # 22:30 UTC on 31/12 is already 1/1 in Israel.
    _bag(db, shop, "0001", _at(2025, 12, 31, 22) + timedelta(minutes=30))
    _bag(db, shop, "0002", _at(2026, 12, 31, 22) + timedelta(minutes=30))
    _join(db, shop, "0003", pickup=_at(2026, 12, 31, 21))
    rows = _get(client, shop, "2026").json()["orders"]
    assert [o["pickup_code"] for o in rows] == ["0001", "0003"]


def test_joins_and_bags_of_another_business_are_never_in_my_file(client, db, flag_on):
    mine, other = Shop(db), Shop(db)
    _join(db, other, "0001", pickup=_at(2026, 11, 10))
    _bag(db, other, "0002", _at(2026, 11, 15))
    assert _get(client, mine, "2026").json()["orders"] == []


def test_the_cap_counts_joins_and_bags_too(client, db, flag_on, monkeypatch):
    monkeypatch.setattr("app.services.product_order_export.MAX_ORDERS", 1)
    shop = Shop(db)
    _order(db, shop, date(2026, 11, 5))
    _bag(db, shop, "0001", _at(2026, 11, 15))
    assert _get(client, shop, "2026").status_code == 409


def test_the_month_says_if_the_business_ever_had_a_join_or_a_bag(client, db, flag_on):
    def told(shop):
        url = "/producers/me/product-orders/month?month=2026-12"
        return client.get(url, headers=shop.headers).json()["has_reservations"]

    groups, bags, neither = Shop(db), Shop(db), Shop(db)
    _join(db, groups, "0001", pickup=_at(2026, 3, 10))
    _bag(db, bags, "7702", _at(2026, 3, 15))
    assert (told(groups), told(bags), told(neither)) == (True, True, False)
