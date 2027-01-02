# ruff: noqa: F811 — pytest fixtures imported from the order-route common module
"""MEH-4012 — «יום שלם, השעה בתיאום» and the business's own order horizon.

The cells:
- slots: a day-mode business with no windows offers one pickup per day
  (08:00–20:00 Israel) · with windows, one slot per window spanning it ·
  an observant business loses Shabbat but keeps Friday · the lead time
  goes by the span's start · "slots" mode is untouched.
- horizon: the business's choice (14..60) and a long product lead, whichever
  is further, never past 60.
- settings: time_mode and horizon_days save; 61, 13 and an unknown mode are
  refused; a body that leaves them out keeps what was saved.
- order: a day order is marked time_coordinated and never confirmed
  automatically; confirming it needs an hour, which is stored on the order
  and not on the slot; a past hour and a night hour for alcohol are refused.
- messages: before the hour is agreed they say «השעה בתיאום»; after, the hour.

Unit cases pass `now` in explicitly. Israel is UTC+2 in December.
"""

from datetime import UTC, date, datetime, time, timedelta

import pytest
from fastapi import HTTPException

from app.models.product_orders import ProducerOrderSettings, ProductOrder
from app.services import product_order_handover as handover_service
from app.services import mcp_owner_orders
from app.services import product_order_business_text as business_text
from app.services import product_order_facts as facts
from app.services import product_order_outbox as outbox
from app.services.order_date_filter import producer_ids_open_on
from app.services.product_order_slots import (
    SlotRules,
    compute_slots,
    horizon_days,
    israel_weekday,
)
from app.services.product_order_state import SYSTEM, apply_transition
from app.utils.clock import ISRAEL_TZ, israel_today
from _test_meh3263_order_route__common import (  # noqa: F401 — fixtures
    Shop,
    code_for,
    flag_on,
    send,
    sent,
    valid_order_payload,
)
from tests.conftest import add_main_address, make_producer

SUN, MON, TUE, WED, THU, FRI, SAT = range(7)
# Sunday 13/12/2026, 06:00 Israel (04:00 UTC).
NOW = datetime(2026, 12, 13, 4, 0, tzinfo=UTC)


class W:
    def __init__(self, weekday, start, end, fulfilment="pickup"):
        self.weekday, self.start_time, self.end_time = weekday, start, end
        self.fulfilment = fulfilment


def day_rules(lead=0, shabbat=False) -> SlotRules:
    return SlotRules(
        slot_minutes=60,
        lead_time_hours=lead,
        shabbat_observant=shabbat,
        time_mode="day",
    )


def _israel(slot_time: datetime) -> datetime:
    return slot_time.replace(tzinfo=UTC).astimezone(ISRAEL_TZ)


# --- slots --------------------------------------------------------------------


def test_day_mode_without_windows_offers_one_daytime_pickup_a_day():
    slots = compute_slots([], day_rules(), NOW, horizon=7)
    assert len(slots) == 7
    first = slots[0]
    assert (_israel(first.start).time(), _israel(first.end).time()) == (
        time(8),
        time(20),
    )
    assert {s.fulfilment for s in slots} == {"pickup"}
    assert all(s.alcohol_ok for s in slots)
    assert len({_israel(s.start).date() for s in slots}) == 7


def test_slots_mode_without_windows_still_offers_nothing():
    rules = SlotRules(slot_minutes=60, lead_time_hours=0, shabbat_observant=False)
    assert compute_slots([], rules, NOW, horizon=7) == []


def test_day_mode_with_windows_gives_one_slot_per_window_span():
    windows = [W(MON, time(9), time(13)), W(MON, time(16), time(18), "delivery")]
    slots = compute_slots(windows, day_rules(), NOW, horizon=7)
    spans = [
        (_israel(s.start).time(), _israel(s.end).time(), s.fulfilment) for s in slots
    ]
    assert spans == [(time(9), time(13), "pickup"), (time(16), time(18), "delivery")]
    assert all(israel_weekday(_israel(s.start).date()) == MON for s in slots)


def test_observant_day_mode_drops_shabbat_and_keeps_friday():
    days = {
        israel_weekday(_israel(s.start).date())
        for s in compute_slots([], day_rules(shabbat=True), NOW, horizon=7)
    }
    assert FRI in days
    assert SAT not in days
    everyone = {
        israel_weekday(_israel(s.start).date())
        for s in compute_slots([], day_rules(), NOW, horizon=7)
    }
    assert SAT in everyone


def test_day_mode_lead_time_goes_by_the_span_start():
    # 06:00 now + 24h = Monday 06:00: Monday's 08:00 start is past it.
    days = [
        _israel(s.start).date()
        for s in compute_slots([], day_rules(24), NOW, horizon=3)
    ]
    assert days == [date(2026, 12, 14), date(2026, 12, 15)]
    # + 26h = Monday 08:00 exactly, still in; + 27h drops Monday.
    assert compute_slots([], day_rules(26), NOW, horizon=3)[0].start == datetime(
        2026, 12, 14, 6, 0, tzinfo=UTC
    )
    assert _israel(
        compute_slots([], day_rules(27), NOW, horizon=3)[0].start
    ).date() == date(2026, 12, 15)


def test_two_windows_of_one_day_are_one_day_to_pick():
    windows = [W(MON, time(9), time(13)), W(MON, time(16), time(18))]
    slots = compute_slots(windows, day_rules(), NOW, horizon=7)
    assert [(_israel(s.start).time(), _israel(s.end).time()) for s in slots] == [
        (time(9), time(18))
    ]
    # Hour mode keeps cutting both windows into hours (control).
    hourly = SlotRules(slot_minutes=60, lead_time_hours=0, shabbat_observant=False)
    assert len(compute_slots(windows, hourly, NOW, horizon=7)) == 6


def test_a_day_business_with_only_delivery_windows_still_offers_pickup():
    windows = [W(MON, time(16), time(18), "delivery")]
    slots = compute_slots(windows, day_rules(), NOW, horizon=7)
    assert [s.fulfilment for s in slots].count("delivery") == 1
    assert [s.fulfilment for s in slots].count("pickup") == 7


def test_a_day_span_that_touches_the_night_still_takes_alcohol():
    # The agreed hour is what is checked against 23:00–07:00 (set_handover).
    windows = [W(MON, time(5), time(9))]
    hourly = SlotRules(slot_minutes=60, lead_time_hours=0, shabbat_observant=False)
    assert not all(s.alcohol_ok for s in compute_slots(windows, hourly, NOW, horizon=7))
    assert all(
        s.alcohol_ok for s in compute_slots(windows, day_rules(), NOW, horizon=7)
    )


# --- horizon ------------------------------------------------------------------


@pytest.mark.parametrize(
    ("lead", "chosen", "expected"),
    [
        (None, None, 14),
        (None, 30, 30),
        (None, 60, 60),
        (30, 14, 37),
        (30, 45, 45),
        (53, 60, 60),
        (90, 14, 60),
    ],
)
def test_horizon_is_her_choice_or_the_lead_whichever_is_further(lead, chosen, expected):
    assert horizon_days(lead, chosen) == expected


# --- settings -----------------------------------------------------------------


def _settings_body(**over) -> dict:
    body = {
        "enabled": True,
        "auto_confirm": False,
        "auto_confirm_slot_cap": None,
        "cancel_cutoff_hours": 24,
        "shabbat_observant": False,
        "min_order_agorot": None,
        "slot_minutes": 60,
        "lead_time_hours": 24,
        "business_id_number": "512345679",
    }
    body.update(over)
    return body


def test_settings_save_the_mode_and_horizon_and_refuse_out_of_range(
    client, db, flag_on
):
    shop = Shop(db)
    url = "/producers/me/order-settings"
    saved = client.put(
        url, json=_settings_body(time_mode="day", horizon_days=60), headers=shop.headers
    )
    assert saved.status_code == 200, saved.text
    assert (saved.json()["time_mode"], saved.json()["horizon_days"]) == ("day", 60)
    for bad in ({"horizon_days": 61}, {"horizon_days": 13}, {"time_mode": "week"}):
        refused = client.put(url, json=_settings_body(**bad), headers=shop.headers)
        assert refused.status_code == 422, bad
    # A form from before MEH-4012 leaves both out: what was saved stays.
    old_form = client.put(url, json=_settings_body(), headers=shop.headers)
    assert old_form.status_code == 200
    assert (old_form.json()["time_mode"], old_form.json()["horizon_days"]) == (
        "day",
        60,
    )


def test_a_never_saved_business_reads_slots_and_fourteen(client, db, flag_on):
    shop = Shop(db)
    db.query(ProducerOrderSettings).delete()
    db.commit()
    got = client.get("/producers/me/order-settings", headers=shop.headers).json()
    assert (got["time_mode"], got["horizon_days"]) == ("slots", 14)


# --- menu, order, confirm -----------------------------------------------------


def _day_shop(db, **settings) -> Shop:
    shop = Shop(db, time_mode="day", **settings)
    return shop


def test_the_menu_of_a_day_business_says_so_and_offers_days(client, db, flag_on):
    shop = _day_shop(db, horizon_days=30)
    menu = client.get(f"/producers/{shop.id}/order-menu").json()
    assert menu["time_mode"] == "day"
    pickup_days = {
        _israel(datetime.fromisoformat(s["start"]).replace(tzinfo=None)).date()
        for s in menu["slots"]
        if s["fulfilment"] == "pickup"
    }
    # One 08:00–20:00 window per weekday on the Shop fixture: one slot a day.
    pickups = [s for s in menu["slots"] if s["fulfilment"] == "pickup"]
    assert len(pickups) == len(pickup_days)
    assert max(pickup_days) >= israel_today() + timedelta(days=28)
    assert max(pickup_days) <= israel_today() + timedelta(days=30)


def test_a_day_order_waits_for_an_hour_even_with_auto_confirm(
    client, db, flag_on, sent
):
    shop = _day_shop(db, auto_confirm=True, auto_confirm_slot_cap=5)
    created = send(client, shop, sent)
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["status"] == "pending"
    assert body["time_coordinated"] is True
    assert body["handover_start"] is None
    # An hour business with the same settings confirms on its own (control).
    hourly = Shop(db, auto_confirm=True, auto_confirm_slot_cap=5)
    assert send(client, hourly, sent).json()["status"] == "confirmed"


def test_confirming_a_day_order_needs_an_hour_and_stores_it_beside_the_slot(
    client, db, flag_on, sent
):
    shop = _day_shop(db)
    created = send(client, shop, sent).json()
    url = f"/producers/me/product-orders/{created['id']}/confirm"
    blind = client.post(url, json={}, headers=shop.headers)
    assert blind.status_code == 422
    assert "order_handover_needed" in blind.text
    res = client.post(url, json={"handover_from": "10:30"}, headers=shop.headers)
    assert res.status_code == 200, res.text
    out = res.json()
    assert out["status"] == "confirmed"
    starts = datetime.fromisoformat(out["handover_start"]).astimezone(ISRAEL_TZ)
    ends = datetime.fromisoformat(out["handover_end"]).astimezone(ISRAEL_TZ)
    slot = datetime.fromisoformat(out["slot_start"]).astimezone(ISRAEL_TZ)
    assert (starts.time(), ends.time()) == (time(10, 30), time(11, 30))
    assert starts.date() == slot.date()
    # The slot keeps the day's span: the per-day cap and stock match on it.
    assert slot.time() == time(8)


def test_an_hour_business_confirms_without_an_hour(client, db, flag_on, sent):
    shop = Shop(db)
    created = send(client, shop, sent).json()
    res = client.post(
        f"/producers/me/product-orders/{created['id']}/confirm",
        json={},
        headers=shop.headers,
    )
    assert res.status_code == 200, res.text
    assert res.json()["handover_start"] is None


def _order(slot_day: date, **over) -> ProductOrder:
    start = datetime.combine(slot_day, time(8), tzinfo=ISRAEL_TZ)
    start_utc = start.astimezone(UTC)
    fields = {
        "slot_start": start_utc,
        "slot_end": start_utc + timedelta(hours=12),
        "time_coordinated": True,
        "fulfilment": "pickup",
        "estimated_total_agorot": 5600,
        "delivery_fee_agorot": 0,
        "items": [],
    }
    fields.update(over)
    return ProductOrder(**fields)


def test_a_past_hour_and_an_end_before_the_start_are_refused():
    order = _order(israel_today() + timedelta(days=2))
    with pytest.raises(Exception) as late:
        handover_service.set_handover(order, time(11), time(10), False)
    assert "order_handover_order" in str(late.value.detail)
    past = _order(israel_today() - timedelta(days=1))
    with pytest.raises(Exception) as gone:
        handover_service.set_handover(past, time(10), None, False)
    assert "order_handover_passed" in str(gone.value.detail)


def test_an_alcohol_day_order_is_not_handed_over_at_night(db):
    from app.models.product_orders import ProductOrderItem

    wine = ProductOrderItem(
        name="יין",
        unit_price_agorot=9000,
        price_unit="unit",
        qty=1,
        contains_alcohol=True,
    )
    order = _order(israel_today() + timedelta(days=2), items=[wine])
    with pytest.raises(Exception) as night:
        handover_service.set_handover(order, time(23, 30), None, False)
    assert "order_handover_night" in str(night.value.detail)
    handover_service.set_handover(order, time(18), None, False)
    assert order.handover_start is not None


def test_an_observant_business_cannot_agree_a_shabbat_hour(monkeypatch):
    # Friday 18/12/2026 at 16:00 is inside the 14:00 eve margin. The clock is
    # frozen before it, or the "passed" check answers first from that day on.
    monkeypatch.setattr(handover_service, "utc_now", lambda: NOW)
    order = _order(date(2026, 12, 18))
    with pytest.raises(Exception) as rest:
        handover_service.set_handover(order, time(16), None, True)
    assert "order_handover_rest" in str(rest.value.detail)


def test_a_day_order_can_be_agreed_until_its_span_ends(monkeypatch):
    from app.services import product_order_actions as actions

    order = _order(date(2026, 12, 15))
    # 10:00 Israel: after the 08:00 span start, before its 20:00 end.
    monkeypatch.setattr(actions, "utc_now", lambda: datetime(2026, 12, 15, 8, 0, tzinfo=UTC))
    actions._check_confirmable(order, False, None)  # noqa: SLF001
    # 21:00 Israel: the span ended, so the day order is late too.
    with monkeypatch.context() as later:
        later.setattr(actions, "utc_now", lambda: datetime(2026, 12, 15, 19, 0, tzinfo=UTC))
        with pytest.raises(HTTPException) as over:
            actions._check_confirmable(order, False, None)  # noqa: SLF001
        assert over.value.detail == actions.SLOT_PASSED_DETAIL
    hourly = _order(date(2026, 12, 15), time_coordinated=False)
    with pytest.raises(Exception) as late:
        actions._check_confirmable(hourly, False, None)  # noqa: SLF001
    assert late.value.status_code == 409


def test_the_cancel_cutoff_and_no_show_follow_the_agreed_hour():
    from app.services import product_order_actions as actions

    order = _order(date(2026, 12, 15), status="confirmed")
    order.handover_start = datetime(2026, 12, 15, 16, 0, tzinfo=UTC)  # 18:00 Israel
    order.handover_end = datetime(2026, 12, 15, 17, 0, tzinfo=UTC)
    # 15:00 Israel, cutoff 2 hours: still before 16:00.
    assert actions.buyer_can_cancel(order, 2, datetime(2026, 12, 15, 13, 0, tzinfo=UTC))
    assert not actions.buyer_can_cancel(order, 2, datetime(2026, 12, 15, 14, 30, tzinfo=UTC))
    assert handover_service.agreed_end(order) == datetime(2026, 12, 15, 17, 0, tzinfo=UTC)
    order.handover_start = order.handover_end = None
    # With no hour, the span (08:00) is the cutoff's start (control).
    assert not actions.buyer_can_cancel(order, 2, datetime(2026, 12, 15, 13, 0, tzinfo=UTC))


def test_a_day_order_proposal_carries_the_hour_it_is_confirmed_for(
    client, db, flag_on, sent
):
    shop = _day_shop(db)
    created = send(client, shop, sent).json()
    ref = {"token": created["status_token"]}
    url = f"/producers/me/product-orders/{created['id']}/propose-change"
    blind = client.post(
        url, json={"total_agorot": 100, "note": "חסר במלאי"}, headers=shop.headers
    )
    assert blind.status_code == 422
    assert "order_handover_needed" in blind.text
    res = client.post(
        url,
        json={"total_agorot": 100, "note": "חסר במלאי", "handover_from": "17:00"},
        headers=shop.headers,
    )
    assert res.status_code == 200, res.text
    done = client.post("/product-orders/status/accept-change", json=ref).json()
    assert done["status"] == "confirmed"
    starts = datetime.fromisoformat(done["handover_start"]).astimezone(ISRAEL_TZ)
    slot = datetime.fromisoformat(done["slot_start"]).astimezone(ISRAEL_TZ)
    assert (starts.time(), starts.date()) == (time(17), slot.date())


@pytest.mark.parametrize("ends", ["cancelled", "expired", "accepted"])
def test_an_offered_hour_counts_only_once_she_accepts_it(
    client, db, flag_on, sent, ends
):
    """MEH-4821: another day is offered with its hour. Until she says yes, and
    for good if she never does, the order says its own day and no hour."""
    shop = _day_shop(db)
    created = send(client, shop, sent).json()
    ref = {"token": created["status_token"]}
    days = [
        s["start"]
        for s in client.get(f"/producers/{shop.id}/order-menu").json()["slots"]
        if s["fulfilment"] == "pickup" and s["start"][:10] > created["slot_start"][:10]
    ]
    res = client.post(
        f"/producers/me/product-orders/{created['id']}/propose-change",
        json={"slot_start": days[2], "note": "יום אחר", "handover_from": "17:00"},
        headers=shop.headers,
    )
    assert res.status_code == 200, res.text
    order = db.query(ProductOrder).one()
    db.refresh(order)
    assert "שעה: בתיאום" in facts.order_facts(order)
    assert "17:00" not in facts.order_facts(order)
    offered = mcp_owner_orders._order_detail(order)
    assert offered["agreed_start"] is None
    assert "T17:00" in offered["proposal"]["slot_start"]
    if ends == "accepted":
        client.post("/product-orders/status/accept-change", json=ref)
        db.refresh(order)
        assert "17:00–18:00" in facts.order_facts(order)
        return
    if ends == "cancelled":
        client.post("/product-orders/status/cancel", json=ref)
    else:
        apply_transition(db, order, "expired", SYSTEM)
        db.commit()
    db.refresh(order)
    assert order.status == ends
    assert (order.handover_start, order.handover_end) == (None, None)
    assert "17:00" not in facts.order_facts(order)
    assert "17:00" not in business_text.buyer_cancelled(order, None, 0)[2]


# --- messages -----------------------------------------------------------------


def test_messages_say_coordinated_until_the_hour_is_agreed():
    order = _order(date(2026, 12, 15))
    assert facts._hours_text(order) == facts.COORDINATED_HOURS  # noqa: SLF001
    assert facts.COORDINATED_HOURS in outbox._when_day(order)  # noqa: SLF001
    agreed = datetime(2026, 12, 15, 8, 30, tzinfo=UTC)  # 10:30 Israel
    order.handover_start = agreed
    order.handover_end = agreed + timedelta(hours=1)
    assert facts._hours_text(order) == "10:30–11:30"  # noqa: SLF001
    assert facts.COORDINATED_HOURS not in outbox._when_day(order)  # noqa: SLF001
    template = outbox._buyer_template("confirmed", order, "מאפייה", "https://x")  # noqa: SLF001
    assert (template.starts, template.ends) == ("10:30", "11:30")
    # An hour order never reads as coordinated (control).
    hourly = _order(date(2026, 12, 15), time_coordinated=False)
    assert facts._hours_text(hourly) == "08:00–20:00"  # noqa: SLF001


# --- the «open on date» filter ------------------------------------------------


def test_a_day_business_without_windows_is_open_on_a_weekday(db, monkeypatch):
    from app.config import settings

    monkeypatch.setattr(settings, "product_orders_enabled", True, raising=False)
    producer = make_producer(db, name="מאפיית יום")
    db.add(
        ProducerOrderSettings(
            producer_id=producer.id,
            enabled=True,
            business_id_number="512345679",
            lead_time_hours=0,
            time_mode="day",
        )
    )
    from app.models.models import Product

    db.add(
        Product(producer_id=producer.id, name="עוגה", price_min=80, is_orderable=True)
    )
    add_main_address(db, producer, commit=False)  # MEH-4561: where pickup happens
    db.commit()
    day = israel_today() + timedelta(days=3)
    while israel_weekday(day) == SAT:
        day += timedelta(days=1)
    assert producer.id in producer_ids_open_on(db, day)
    # The same business on "slots" has no window and is not open (control).
    db.query(ProducerOrderSettings).filter_by(producer_id=producer.id).update(
        {"time_mode": "slots"}
    )
    db.commit()
    assert producer.id not in producer_ids_open_on(db, day)
