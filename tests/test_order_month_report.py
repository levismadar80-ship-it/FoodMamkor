"""MEH-3962 — «סיכום החודש»: GET /producers/me/product-orders/month.

One Israel month of the owner's orders summed, and the payments recorded in
it for the accountant's file. Owner only: order staff never see the cost.
"""

from datetime import UTC, date, datetime, timedelta

from app.models.product_order_payments import ProductOrderPayment
from app.models.product_orders import ProductOrderItem
from app.services.billing_summary import Month
from app.utils.clock import ISRAEL_TZ, utc_now
from tests import test_meh3263_order_route as route
from tests._test_meh3263_order_route__common import Shop, stored_order

flag_on = route.flag_on

MONTH = "/producers/me/product-orders/month"


def _at(day: date, hour: int) -> datetime:
    """An Israel wall-clock hour, as the naive UTC the columns store."""
    local = datetime(day.year, day.month, day.day, hour, tzinfo=ISRAEL_TZ)
    return local.astimezone(UTC).replace(tzinfo=None)


def _order(db, shop, day, hour=10, status="confirmed", **over):
    start = _at(day, hour)
    return stored_order(
        db, shop, status, slot_start=start, slot_end=start + timedelta(hours=1), **over
    )


def _line(db, order, price, qty=1, materials=None, labour=None):
    db.add(
        ProductOrderItem(
            order_id=order.id,
            name="עוגיות",
            unit_price_agorot=price,
            qty=qty,
            unit_materials_agorot=materials,
            unit_labour_agorot=labour,
        )
    )
    db.commit()


def _pay(db, order, amount, day, method="bit"):
    db.add(
        ProductOrderPayment(
            order_id=order.id,
            amount_agorot=amount,
            method=method,
            paid_on=day,
            created_at=utc_now(),
        )
    )
    db.commit()


# --- the month's days -----------------------------------------------------------


def test_december_runs_into_january():
    assert Month.parse("2026-12").next().label() == "2027-01"


# --- through the route ------------------------------------------------------------


def test_the_month_sums_its_own_orders(client, db, flag_on):
    shop = Shop(db)
    # Two cookie orders with a cost, one with none, in December.
    a = _order(db, shop, date(2026, 12, 3), estimated_total_agorot=12000)
    _line(db, a, 12000, materials=3000, labour=2000)
    b = _order(
        db,
        shop,
        date(2026, 12, 10),
        estimated_total_agorot=6000,
        delivery_fee_agorot=1500,
    )
    _line(db, b, 6000, materials=1000, labour=1000)
    c = _order(db, shop, date(2026, 12, 20), estimated_total_agorot=4000)
    _line(db, c, 4000)
    # Not counted: refused, a no-show, and an order of November.
    _order(db, shop, date(2026, 12, 5), status="declined")
    _order(db, shop, date(2026, 12, 6), status="no_show")
    _order(db, shop, date(2026, 11, 28))

    res = client.get(MONTH, params={"month": "2026-12"}, headers=shop.headers)
    assert res.status_code == 200, res.text
    got = res.json()
    assert got["month"] == "2026-12"
    assert got["orders"] == 3
    assert got["total_agorot"] == 12000 + 6000 + 1500 + 4000
    assert got["cost_agorot"] == 3000 + 2000 + 1000 + 1000
    assert got["left_agorot"] == (12000 - 5000) + (6000 - 2000)
    assert got["without_cost"] == 1


def test_an_order_late_on_the_last_evening_is_in_that_month(client, db, flag_on):
    # 23:30 Israel on 30/11 is 21:30 UTC on 30/11; 00:30 on 1/12 is 22:30 UTC
    # on 30/11. The Israel day decides, not the UTC one.
    shop = Shop(db)
    _order(db, shop, date(2026, 11, 30), hour=23)
    _order(db, shop, date(2026, 12, 1), hour=0)
    nov = client.get(MONTH, params={"month": "2026-11"}, headers=shop.headers).json()
    dec = client.get(MONTH, params={"month": "2026-12"}, headers=shop.headers).json()
    assert (nov["orders"], dec["orders"]) == (1, 1)


def test_payments_count_by_the_day_they_were_paid(client, db, flag_on):
    # A deposit in November for a December cake is November's income.
    shop = Shop(db)
    cake = _order(
        db, shop, date(2026, 12, 4), estimated_total_agorot=30000, customer_name="שירן"
    )
    _pay(db, cake, 10000, date(2026, 11, 25), method="bit")
    _pay(db, cake, 20000, date(2026, 12, 4), method="cash")

    nov = client.get(MONTH, params={"month": "2026-11"}, headers=shop.headers).json()
    dec = client.get(MONTH, params={"month": "2026-12"}, headers=shop.headers).json()
    assert nov["received_agorot"] == 10000
    assert nov["orders"] == 0
    assert nov["payments"] == [
        {
            "paid_on": "2026-11-25",
            "customer_name": "שירן",
            "order_day": "2026-12-04",
            "method": "bit",
            "amount_agorot": 10000,
        }
    ]
    assert dec["received_agorot"] == 20000
    assert [p["method"] for p in dec["payments"]] == ["cash"]


def test_an_empty_month_has_no_cost_figure(client, db, flag_on):
    shop = Shop(db)
    got = client.get(MONTH, params={"month": "2026-12"}, headers=shop.headers).json()
    assert got["orders"] == 0
    assert got["cost_agorot"] is None
    assert got["left_agorot"] is None
    assert got["payments"] == []


def test_another_business_is_never_in_my_month(client, db, flag_on):
    mine, theirs = Shop(db), Shop(db)
    _order(db, theirs, date(2026, 12, 3))
    got = client.get(MONTH, params={"month": "2026-12"}, headers=mine.headers).json()
    assert got["orders"] == 0


def test_order_staff_cannot_read_the_month(client, db, flag_on):
    from app.models.producer_staff import ProducerStaff
    from tests.conftest import auth_header, make_user

    shop = Shop(db)
    person = make_user(db, email="staff-month@example.com", name="נועה כהן")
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
    res = client.get(MONTH, params={"month": "2026-12"}, headers=auth_header(person))
    assert res.status_code == 403, res.text


def test_a_malformed_month_is_refused(client, db, flag_on):
    shop = Shop(db)
    for bad in ("2026-13", "26-12", "2026-1", "2019-12"):
        res = client.get(MONTH, params={"month": bad}, headers=shop.headers)
        assert res.status_code == 422, bad


def test_the_month_is_dark_while_ordering_is_off(client, db):
    shop = Shop(db)
    res = client.get(MONTH, params={"month": "2026-12"}, headers=shop.headers)
    assert res.status_code == 404, res.text


def test_no_one_signed_out_reads_a_month(client, db, flag_on):
    res = client.get(MONTH, params={"month": "2026-12"})
    assert res.status_code in (401, 403), res.text


def test_the_month_is_never_cached(client, db, flag_on):
    shop = Shop(db)
    res = client.get(MONTH, params={"month": "2026-12"}, headers=shop.headers)
    assert res.headers["Cache-Control"] == "no-store"


def test_money_received_on_a_cancelled_order_is_still_received(client, db, flag_on):
    # Cash basis: the deposit came in, so it is income that month, even if the
    # order was cancelled later (a refund is the business's own entry).
    shop = Shop(db)
    gone = _order(
        db, shop, date(2026, 12, 8), status="cancelled", estimated_total_agorot=20000
    )
    _pay(db, gone, 5000, date(2026, 12, 2))
    got = client.get(MONTH, params={"month": "2026-12"}, headers=shop.headers).json()
    assert got["orders"] == 0
    assert got["received_agorot"] == 5000


def test_the_month_the_clocks_go_back_keeps_its_edges(client, db, flag_on):
    # Israel leaves summer time on 25/10/2026: October has a 25-hour day, and
    # its first and last evenings sit at different UTC offsets.
    shop = Shop(db)
    _order(db, shop, date(2026, 10, 1), hour=0)
    _order(db, shop, date(2026, 10, 31), hour=23)
    _order(db, shop, date(2026, 9, 30), hour=23)
    _order(db, shop, date(2026, 11, 1), hour=0)
    got = client.get(MONTH, params={"month": "2026-10"}, headers=shop.headers).json()
    assert got["orders"] == 2


def test_a_month_past_the_cap_is_refused_not_cut(client, db, flag_on, monkeypatch):
    from app.services import product_order_month_report as report

    monkeypatch.setattr(report, "MAX_ORDERS", 1)
    shop = Shop(db)
    _order(db, shop, date(2026, 12, 3))
    _order(db, shop, date(2026, 12, 4))
    res = client.get(MONTH, params={"month": "2026-12"}, headers=shop.headers)
    assert res.status_code == 409, res.text
