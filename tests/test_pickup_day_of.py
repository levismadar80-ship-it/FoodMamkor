"""
Module:   test_pickup_day_of
Purpose:  The pickup-day reminder (product_order_today_v1): when it is due, and
          that only a buyer who was asked on an earlier day and tapped neither
          button gets it. Meta refusing it sends nothing else.
Related:  backend/app/services/product_order_outbox.py (_day_of_at),
          product_order_news.py (_awaits_day_of) · tests/test_pickup_cant_come.py (the day before) ·
          tests/test_order_message_matrix.py (which moves owe it)
History:  MEH-4772 (creation; Sapir 22/12/2026)
"""

from __future__ import annotations

from datetime import datetime, time, timedelta

import pytest
from app.models.product_orders import ProductOrderNotification
from app.services import product_order_outbox as outbox
from app.services import whatsapp
from app.services import whatsapp_templates as wt
from app.services.whatsapp_template_bodies import META_BODIES, META_BUTTONS
from app.services.whatsapp_template_lint import lint
from app.utils.clock import ISRAEL_TZ, utc_now

from tests.test_meh3263_order_route import Shop
from tests.test_meh3296_order_notifications import Wire, due_order, outcome_of


def _at(hour: int, minute: int = 0, days: int = 0) -> datetime:
    """An Israel wall-clock time on the pickup day (or days off it)."""
    day = (utc_now().astimezone(ISRAEL_TZ) + timedelta(days=2 + days)).date()
    return datetime.combine(day, time(hour, minute), ISRAEL_TZ)


def _order(db, start=None, status="confirmed", **over):
    start = start or _at(14)
    over.setdefault("arrival_asked_at", _at(14, days=-1))
    return due_order(
        db,
        Shop(db),
        status,
        slot_start=start,
        slot_end=start + timedelta(hours=1),
        **over,
    )


def _dispatch(db, order, now=None):
    now = now or _at(11)
    row = ProductOrderNotification(
        order_id=order.id, kind="day_of", channel="whatsapp", send_after=now
    )
    db.add(row)
    db.commit()
    outbox.dispatch_due(db, now)
    return outcome_of(db, row)


def test_the_body_and_buttons_pass_metas_rules_and_say_today():
    body = META_BODIES["product_order_today_v1"]
    assert lint(body) == []
    assert "היום" in body and "מחר" not in body
    assert (
        META_BUTTONS["product_order_today_v1"]
        == META_BUTTONS["product_order_tomorrow_v4"]
    )
    for button in META_BUTTONS["product_order_today_v1"]:
        assert f"\"{button}\"" in body


@pytest.mark.parametrize(
    ("start", "due"),
    [
        ((14, 0), (11, 0)),  # three hours before
        ((10, 30), (8, 0)),  # never before 08:00
        ((10, 0), (8, 0)),  # two hours left, the least
        ((9, 59), None),
        ((7, 0), None),
    ],
)
def test_when_it_is_due(db, start, due):
    order = _order(db, _at(*start))
    assert outbox._day_of_at(order) == (_at(*due) if due else None)


def test_a_delivery_has_none(db):
    order = _order(
        db,
        fulfilment="delivery",
        delivery_address="הרצל 1",
        delivery_city="חיפה",
    )
    assert outbox._day_of_at(order) is None


def test_an_unanswered_buyer_gets_it_with_both_payloads(db, monkeypatch):
    wire = Wire(monkeypatch)
    order = _order(db)
    assert _dispatch(db, order) == ("sent", None, 0)
    ((_, template, _),) = wire.wa
    assert isinstance(template, wt.ProductOrderTodayV1)
    assert (template.starts, template.ends) == ("14:00", "15:00")
    body, confirm, cant = template.to_components()
    assert len(body["parameters"]) == 5
    assert confirm["parameters"][0]["payload"] == f"arrive:{order.id}"
    assert cant["parameters"][0]["payload"] == f"cant:{order.id}"


@pytest.mark.parametrize(
    "over",
    [
        {"arrival_confirmed_at": "asked"},
        {"arrival_cant_at": "asked"},
        {"arrival_asked_at": None},
        {"arrival_asked_at": "today"},
        {"status": "ready"},
        {"status": "cancelled"},
    ],
    ids=["coming", "cannot", "never-asked", "asked-today", "ready", "cancelled"],
)
def test_nobody_else_gets_it(db, monkeypatch, over):
    wire = Wire(monkeypatch)
    times = {"asked": _at(15, days=-1), "today": _at(9)}
    order = _order(db, **{k: times.get(v, v) for k, v in over.items()})
    assert _dispatch(db, order)[:2] == ("skipped", "not_relevant")
    assert wire.wa == []


@pytest.mark.parametrize("now", [(13, 1), (14, 1)])
def test_a_late_send_is_dropped(db, monkeypatch, now):
    wire = Wire(monkeypatch)
    assert _dispatch(db, _order(db), _at(*now))[:2] == ("skipped", "not_relevant")
    assert wire.wa == []


def test_meta_refusing_it_sends_nothing_else(db, monkeypatch):
    wire = Wire(monkeypatch, wa_outcome=whatsapp.OUTCOME_FAILED, http_status=400)
    assert _dispatch(db, _order(db))[0] == "failed"
    assert [type(t) for _, t, _ in wire.wa] == [wt.ProductOrderTodayV1]
