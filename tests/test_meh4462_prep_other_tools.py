"""MEH-4462 — «מה להכין» also lists the day's group buys and surprise bags.

Cells: a day with only a group buy / only bags still shows · units summed
from commits · a group buy still collecting people is told apart (funded
False) · cancelled / delivered group buys and cancelled bags are left out ·
no pickup time = no day · another business's are never listed · no buyer
identity or pickup code. Each guard was shown red (PR body).
"""

# ruff: noqa: F811 — the flag_on fixture is injected by name.
from datetime import datetime, time, timedelta, timezone

import pytest

from app.models.models import GroupBuyCommit, ProducerLocation, RescueOffer
from app.utils.clock import ISRAEL_TZ, israel_today
from _test_meh3263_order_route__common import Shop, flag_on  # noqa: F401
from _test_group_buys_api__common import _make_group_buy
from tests.conftest import make_producer, make_user


def _prep(client, shop):
    res = client.get("/producers/me/orders/prep", headers=shop.headers)
    assert res.status_code == 200, res.text
    return res.json()["days"]


def _at(days_ahead, hour=10):
    """Naive UTC of an Israel wall-clock hour, days ahead of today."""
    local = datetime.combine(
        israel_today() + timedelta(days=days_ahead), time(hour), tzinfo=ISRAEL_TZ
    )
    return local.astimezone(timezone.utc).replace(tzinfo=None)


def _group(db, producer, days_ahead, status="funded", units=(2, 3)):
    gb = _make_group_buy(db, producer, status=status, min_participants=1)
    if days_ahead is not None:
        gb.pickup_starts_at = _at(days_ahead)
        gb.pickup_ends_at = _at(days_ahead, 12)
    for n, qty in enumerate(units):
        buyer = make_user(db, email=f"gb{gb.id.hex[:6]}{n}@example.com")
        db.flush()
        db.add(
            GroupBuyCommit(
                group_buy_id=gb.id,
                user_id=buyer.id,
                quantity=qty,
                pickup_code=f"9{n}{n}{n}",
            )
        )
    db.commit()
    return gb


def _location(db, producer):
    loc = ProducerLocation(
        producer_id=producer.id,
        kind="branch",
        is_primary=True,
        city="חיפה",
        address="הנביאים 10",
        lat=32.79,
        lng=34.98,
    )
    db.add(loc)
    db.commit()
    return loc


def _bags(db, loc, days_ahead, status="active", total=5, left=2):
    offer = RescueOffer(
        producer_location_id=loc.id,
        date=israel_today() + timedelta(days=days_ahead),
        qty_total=total,
        qty_left=left,
        price_agorot=1500,
        pickup_start=_at(days_ahead, 18),
        pickup_end=_at(days_ahead, 19),
        cancel_until=_at(days_ahead, 16),
        status=status,
    )
    db.add(offer)
    db.commit()
    return offer


def test_a_day_with_only_a_group_buy_shows_its_units(client, db, flag_on):
    shop = Shop(db)
    _group(db, shop.producer, 2, units=(2, 3))
    (day,) = _prep(client, shop)
    assert day["day"] == (israel_today() + timedelta(days=2)).isoformat()
    assert day["lines"] == [] and day["bags"] == []
    (gb,) = day["group_buys"]
    assert (gb["title"], gb["unit"], gb["units"], gb["funded"]) == (
        "רכש קמח מלא",
        "שק",
        5,
        True,
    )


def test_a_group_still_collecting_is_told_apart(client, db, flag_on):
    shop = Shop(db)
    _group(db, shop.producer, 1, status="open", units=(1,))
    (day,) = _prep(client, shop)
    assert [g["funded"] for g in day["group_buys"]] == [False]


def test_finished_or_undated_group_buys_are_not_work(client, db, flag_on):
    shop = Shop(db)
    _group(db, shop.producer, 1, status="cancelled")
    _group(db, shop.producer, 1, status="fulfilled")
    _group(db, shop.producer, None)
    _group(db, shop.producer, 9)  # past the week
    assert _prep(client, shop) == []


def test_bags_of_the_day_count_reserved(client, db, flag_on):
    shop = Shop(db)
    loc = _location(db, shop.producer)
    _bags(db, loc, 0, total=5, left=2)
    _bags(db, loc, 0, status="cancelled")
    (day,) = _prep(client, shop)
    (bag,) = day["bags"]
    assert (bag["qty_total"], bag["reserved"]) == (5, 3)


def test_another_business_is_never_listed(client, db, flag_on):
    shop = Shop(db)
    other = make_producer(db, name="מאפיית השכנה")
    _group(db, other, 1)
    _bags(db, _location(db, other), 1)
    assert _prep(client, shop) == []


def test_no_buyer_or_code_in_the_list(client, db, flag_on):
    shop = Shop(db)
    gb = _group(db, shop.producer, 1, units=(4,))
    days = _prep(client, shop)
    body = str(days)
    # A substring "900" also matches a random UUID or a timestamp (flaky in CI,
    # PR #6469): look for the codes as whole values instead.
    codes = {c.pickup_code for c in gb.commits}
    assert codes and not codes & set(_leaf_values(days))
    assert "pickup_code" not in body and "user_id" not in body
    assert str(gb.commits[0].user_id) not in body


def _leaf_values(node):
    if isinstance(node, dict):
        for value in node.values():
            yield from _leaf_values(value)
    elif isinstance(node, list):
        for value in node:
            yield from _leaf_values(value)
    else:
        yield str(node)


@pytest.mark.parametrize("on_site,total", [((2,), 9), ((), 7)])
def test_units_sold_off_the_site_are_prepared_too(client, db, flag_on, on_site, total):
    shop = Shop(db)
    gb = _group(db, shop.producer, 1, units=on_site)
    gb.outside_units = 7
    db.commit()
    (day,) = _prep(client, shop)
    assert day["group_buys"][0]["units"] == total


def test_nobody_joined_or_reserved_is_no_line(client, db, flag_on):
    shop = Shop(db)
    _group(db, shop.producer, 1, units=())
    _bags(db, _location(db, shop.producer), 1, total=4, left=4)
    assert _prep(client, shop) == []


def test_a_late_evening_pickup_is_on_its_israel_day(client, db, flag_on):
    """23:30 Israel is already the next UTC date in neither season, but
    00:30 Israel is the previous UTC date: it must stay on its Israel day."""
    shop = Shop(db)
    gb = _group(db, shop.producer, 2, units=(1,))
    gb.pickup_starts_at = _at(2, 0) + timedelta(minutes=30)
    db.commit()
    (day,) = _prep(client, shop)
    assert day["day"] == (israel_today() + timedelta(days=2)).isoformat()
