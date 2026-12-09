"""The owner orders board by date (day / week / month view, Refs MEH-3962).

`from` / `to` on GET /producers/me/product-orders keep the orders whose slot
starts on those Israel days, both ends included.
"""

from datetime import datetime, timedelta

from tests import test_meh3263_order_route as route
from tests.test_meh3263_order_route import Shop, stored_order

flag_on = route.flag_on
URL = "/producers/me/product-orders"


def _at(db, shop, utc: datetime):
    return stored_order(
        db, shop, "confirmed", slot_start=utc, slot_end=utc + timedelta(hours=1)
    )


def _ids(res):
    assert res.status_code == 200, res.text
    return {o["id"] for o in res.json()["orders"]}


def test_days_are_israel_days_both_ends_included(client, db, flag_on):
    shop = Shop(db)
    # 9/12 is winter, UTC+2: Israel midnight of 10/12 is 22:00 UTC on 9/12.
    before = _at(db, shop, datetime(2026, 12, 9, 21, 59))  # 9/12 23:59 IL
    first = _at(db, shop, datetime(2026, 12, 9, 22, 0))  # 10/12 00:00 IL
    last = _at(db, shop, datetime(2026, 12, 11, 21, 59))  # 11/12 23:59 IL
    after = _at(db, shop, datetime(2026, 12, 11, 22, 0))  # 12/12 00:00 IL

    got = _ids(
        client.get(
            f"{URL}?from=2026-12-10&to=2026-12-11&limit=50", headers=shop.headers
        )
    )
    assert got == {str(first.id), str(last.id)}
    assert str(before.id) not in got
    assert str(after.id) not in got


def test_summer_day_starts_at_21_utc(client, db, flag_on):
    shop = Shop(db)
    # 1/7 is summer, UTC+3: Israel midnight of 2/7 is 21:00 UTC on 1/7.
    inside = _at(db, shop, datetime(2026, 7, 1, 21, 0))
    outside = _at(db, shop, datetime(2026, 7, 1, 20, 59))
    got = _ids(client.get(f"{URL}?from=2026-07-02&to=2026-07-02", headers=shop.headers))
    assert got == {str(inside.id)}
    assert str(outside.id) not in got


def test_a_range_across_the_october_clock_change(client, db, flag_on):
    shop = Shop(db)
    # Israel leaves summer time on 25/10/2026, a 25-hour day: 24/10 starts at
    # 21:00 UTC (UTC+3) and 26/10 at 22:00 UTC (UTC+2). A fixed offset loses
    # the last hour of 25/10.
    first = _at(db, shop, datetime(2026, 10, 23, 21, 0))  # 24/10 00:00 IL
    last_hour = _at(db, shop, datetime(2026, 10, 25, 21, 30))  # 25/10 23:30 IL
    after = _at(db, shop, datetime(2026, 10, 25, 22, 0))  # 26/10 00:00 IL
    got = _ids(client.get(f"{URL}?from=2026-10-24&to=2026-10-25", headers=shop.headers))
    assert got == {str(first.id), str(last_hour.id)}
    assert str(after.id) not in got


def test_no_range_lists_everything_as_before(client, db, flag_on):
    shop = Shop(db)
    a = _at(db, shop, datetime(2026, 12, 1, 10, 0))
    b = _at(db, shop, datetime(2027, 1, 1, 10, 0))
    assert _ids(client.get(f"{URL}?limit=50", headers=shop.headers)) == {
        str(a.id),
        str(b.id),
    }


def test_one_end_only_or_reversed_is_refused(client, db, flag_on):
    shop = Shop(db)
    for query in (
        "from=2026-12-10",
        "to=2026-12-10",
        "from=2026-12-11&to=2026-12-10",
        "from=9999-12-31&to=9999-12-31",  # no next day: 422, not a 500
    ):
        res = client.get(f"{URL}?{query}", headers=shop.headers)
        assert res.status_code == 422, query
        assert res.json()["detail"]["code"] == "orders_range_invalid"


def test_a_range_over_six_weeks_is_refused(client, db, flag_on):
    shop = Shop(db)
    ok = client.get(
        f"{URL}?from=2026-11-01&to=2026-12-12", headers=shop.headers
    )  # 42 days
    assert ok.status_code == 200
    res = client.get(
        f"{URL}?from=2026-11-01&to=2026-12-13", headers=shop.headers
    )  # 43 days
    assert res.status_code == 422
    assert res.json()["detail"]["params"] == {"days": 42}


def test_another_business_orders_stay_out(client, db, flag_on):
    mine, other = Shop(db), Shop(db)
    _at(db, other, datetime(2026, 12, 10, 10, 0))
    assert (
        _ids(client.get(f"{URL}?from=2026-12-10&to=2026-12-10", headers=mine.headers))
        == set()
    )
