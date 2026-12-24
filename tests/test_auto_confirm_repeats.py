"""A business that approves by hand may let the site approve only its weekly
orders (Refs MEH-4467, Sapir 24/12/2026).

The cells: off (nothing changes) · on, never approved by the business (waits) ·
on, approved once (the next weeks go on) · on, but the price changed, a weighed
product, a day-only business, or a week she declined or cancelled (waits) · a one-time order (always
waits, and the menu still says so) · an older form keeps the saved value.
"""

import pytest

from _test_meh3263_order_route__common import Shop, flag_on, sent  # noqa: F401
from app.models.product_orders import ProducerOrderSettings
from app.models.product_order_repeats import ProductOrderRepeat
from app.services import product_order_repeat as rep
from app.services.product_order_menu import auto_confirms
from app.services.product_order_state import Actor, apply_transition
from test_meh3218_product_orders import auth_header, valid_settings_payload
from test_meh3933_order_repeats import (  # noqa: F401 — autouse fixtures
    _a_buyer,
    _one_clock,
    _order,
    _orders,
)
from test_repeat_price_change import _next_week, _price, _started


def _hand_shop(db, on=True, **settings):
    return Shop(db, auto_confirm=False, auto_confirm_repeats=on, **settings)


def _approved(db, order, actor="business"):
    apply_transition(db, order, "confirmed", Actor(actor))
    db.commit()


@pytest.mark.parametrize(("on", "status"), [(True, "confirmed"), (False, "pending")])
def test_after_one_approval_the_next_weeks_go_on(client, db, flag_on, sent, on, status):  # noqa: F811
    shop = _hand_shop(db, on)
    first = _started(client, db, shop, sent)
    assert first.status == "pending"  # the first one always waits
    _approved(db, first)
    assert _next_week(db, shop).status == status
    # And again: the site's own approval is not needed to be the business's.
    if on:
        assert _next_week(db, shop).status == "confirmed"


def test_never_approved_by_the_business_waits(client, db, flag_on, sent):  # noqa: F811
    shop = _hand_shop(db)
    _started(client, db, shop, sent)
    assert _next_week(db, shop).status == "pending"


def test_approved_by_the_site_is_not_approved_by_the_business(
    client, db, flag_on, sent
):  # noqa: F811
    """She switched full automatic approval off and kept the weekly one on."""
    shop = Shop(
        db, auto_confirm=True, auto_confirm_slot_cap=5, auto_confirm_repeats=True
    )
    assert _started(client, db, shop, sent).status == "confirmed"
    db.get(ProducerOrderSettings, shop.producer.id).auto_confirm = False
    db.commit()
    assert _next_week(db, shop).status == "pending"


def _dearer(db, shop):
    _price(db, shop.bread, 30)


def _by_weight(db, shop):
    shop.bread.price_unit = "kg"
    db.commit()


@pytest.mark.parametrize("change", [_dearer, _by_weight])
def test_what_still_waits(client, db, flag_on, sent, change):  # noqa: F811
    shop = _hand_shop(db)
    _approved(db, _started(client, db, shop, sent))
    change(db, shop)
    assert _next_week(db, shop).status == "pending"


def test_a_week_she_cancelled_makes_the_next_one_wait(client, db, flag_on, sent):  # noqa: F811
    shop = _hand_shop(db)
    _approved(db, _started(client, db, shop, sent))
    second = _next_week(db, shop)
    assert second.status == "confirmed"
    apply_transition(db, second, "cancelled", Actor("business"), note="אין השבוע")
    db.commit()
    third = _next_week(db, shop)
    assert third.status == "pending"
    _approved(db, third)  # her yes turns it on again
    assert _next_week(db, shop).status == "confirmed"


def test_an_undone_no_show_is_not_her_approval(client, db, flag_on, sent):  # noqa: F811
    from app.models.product_orders import ProductOrderEvent

    shop = _hand_shop(db)
    first = _started(client, db, shop, sent)
    db.add(
        ProductOrderEvent(
            order_id=first.id,
            from_status="no_show",
            to_status="confirmed",
            actor="business",
        )
    )
    db.commit()
    assert _next_week(db, shop).status == "pending"


def test_a_yes_to_another_weekly_order_does_not_count(client, db, flag_on, sent):  # noqa: F811
    shop = _hand_shop(db)
    other = _started(client, db, shop, sent)
    _approved(db, other)
    row = db.get(ProducerOrderSettings, shop.producer.id)
    this_week = _next_week(db, shop)
    assert rep.confirms_repeat(db, row, this_week) is True
    this_week.repeat_id = None
    db.flush()
    assert rep.confirms_repeat(db, row, this_week) is False
    started = db.get(ProductOrderRepeat, other.repeat_id)
    mine = ProductOrderRepeat(
        **{
            c.key: getattr(started, c.key)
            for c in ProductOrderRepeat.__table__.columns
            if c.key not in ("id", "created_at", "updated_at")
        }
    )
    db.add(mine)
    db.flush()
    this_week.repeat_id = mine.id
    db.flush()
    assert rep.confirms_repeat(db, row, this_week) is False


def test_a_cap_she_set_still_holds(db):
    """The number is checked as for every automatic approval; none set = no limit."""
    from app.services import product_order_create as create

    class _Load:
        def taken(self, *_):
            return 1

    order = type(
        "O",
        (),
        dict.fromkeys(
            (
                "producer_id",
                "slot_start",
                "fulfilment",
                "pickup_location_id",
                "delivery_zone_name",
            ),
        )
        | {"time_coordinated": False},
    )()
    row = type("R", (), {"auto_confirm_slot_cap": 1})()
    with pytest.MonkeyPatch.context() as mp:
        mp.setattr(create, "auto_confirms", lambda _row: False)
        mp.setattr(create, "_repeat_confirms", lambda *_: True)
        mp.setattr(create, "_repeat_price_changed", lambda *_: False)
        mp.setattr(create.order_places, "load_between", lambda *_: _Load())
        mp.setattr(create.order_places, "place_key", lambda *_: None)
        assert create._may_auto_confirm(db, row, order, False) is False
        row.auto_confirm_slot_cap = None
        assert create._may_auto_confirm(db, row, order, False) is True


def test_a_day_only_business_waits_and_the_menu_promises_nothing(db):
    row = ProducerOrderSettings(
        auto_confirm=False, auto_confirm_repeats=True, time_mode="day"
    )
    assert rep.repeats_confirm(row) is False
    row.time_mode = "slots"
    assert rep.repeats_confirm(row) is True
    assert auto_confirms(row) is False  # the buyer's menu still says «waits»


def test_the_form_saves_it_and_an_older_form_leaves_it(client, db, flag_on):  # noqa: F811
    from test_meh3218_product_orders import _owner

    owner, _ = _owner(db)
    url, auth = "/producers/me/order-settings", auth_header(owner)
    body = valid_settings_payload()
    body.pop("auto_confirm_repeats", None)
    on = client.put(url, json=body | {"auto_confirm_repeats": True}, headers=auth)
    assert on.status_code == 200 and on.json()["auto_confirm_repeats"] is True
    assert (
        client.put(url, json=body, headers=auth).json()["auto_confirm_repeats"] is True
    )
