"""«לעדכן אותי במייל אם יתפנה» — one email when a full order time has room
again (MEH-3216 follow-up, Sapir 15/12/2026; OpenTable / Resy «Notify»).

Cells: a full time → one row, twice → still one (204 both); an open time →
409; a time not on the menu → 404; a business that takes no orders → 404;
signed out → 401; an unverified email → 403; the cap of 10 → 409. GET /mine
lists only her own rows of that business; DELETE takes only her own. The
tick: room again → one email, the row is gone, a second tick sends nothing;
still full → no email, the row stays; a time that has begun → the row is
dropped with no email.
"""

import re
import uuid
from datetime import datetime, timedelta

import pytest

from app.config import settings
from app.models.email_outbox import EmailOutbox
from app.models.product_order_slot_alerts import ProductOrderSlotAlert
from app.models.product_orders import ProducerOrderSettings
from app.services import product_order_slot_alerts as alerts
from app.utils.clock import ISRAEL_TZ, utc_now
from _test_meh3263_order_route__common import (  # noqa: F401 — fixtures
    Shop,
    send,
    sent,
)
from tests.conftest import auth_header, make_producer, make_user


@pytest.fixture
def flag_on(monkeypatch):
    """Ordering on, for the routes and for the tick."""
    monkeypatch.setattr(settings, "product_orders_enabled", True, raising=False)


def _buyer(db, **over):
    return make_user(db, email=f"b{uuid.uuid4().hex[:8]}@example.com", **over)


def _menu(client, shop):
    return client.get(f"/producers/{shop.id}/order-menu").json()


def _full_shop(client, db, sent):
    """A business with a cap of one order per time, and one time filled."""
    shop = Shop(db, auto_confirm=False, auto_confirm_slot_cap=1)
    starts = sorted(
        {
            s["start"]
            for s in _menu(client, shop)["slots"]
            if s["fulfilment"] == "pickup"
        }
    )
    assert send(client, shop, sent, slot_start=starts[1]).status_code == 201
    full = [s for s in _menu(client, shop)["full_slots"] if s["start"] == starts[1]]
    assert len(full) == 1
    return shop, full[0]


def _slot_body(slot):
    out = {"start": slot["start"], "fulfilment": slot["fulfilment"]}
    if slot.get("location_id"):
        out["location_id"] = slot["location_id"]
    if slot.get("zone_name"):
        out["zone_name"] = slot["zone_name"]
    return out


def _ask(client, shop, slot, user):
    return client.put(
        f"/producers/{shop.id}/slot-alert", json=_slot_body(slot), headers=auth_header(user)
    )


def _rows(db):
    db.expire_all()
    return db.query(ProductOrderSlotAlert).all()


def _owed(db):
    db.expire_all()
    return db.query(EmailOutbox).filter_by(kind="slot_freed").all()


def _raise_cap(db, shop):
    row = db.query(ProducerOrderSettings).filter_by(producer_id=shop.producer.id).one()
    row.auto_confirm_slot_cap = 2
    db.commit()


# --- asking -------------------------------------------------------------------


def test_a_full_time_is_kept_once(client, db, flag_on, sent):
    shop, full = _full_shop(client, db, sent)
    buyer = _buyer(db)
    assert _ask(client, shop, full, buyer).status_code == 204
    assert _ask(client, shop, full, buyer).status_code == 204
    rows = _rows(db)
    assert len(rows) == 1
    assert rows[0].user_id == buyer.id and rows[0].fulfilment == "pickup"
    mine = client.get(
        f"/producers/{shop.id}/slot-alerts/mine", headers=auth_header(buyer)
    ).json()["alerts"]
    assert len(mine) == 1 and mine[0]["fulfilment"] == "pickup"


def test_an_open_time_is_refused(client, db, flag_on, sent):
    shop, _full = _full_shop(client, db, sent)
    # The second open time: the first one can begin between the read and the ask
    # (a run at 08:00 did that on 31/12), and then it is rightly off the menu.
    open_slot = [
        s for s in _menu(client, shop)["slots"] if s["fulfilment"] == "pickup"
    ][1]
    res = _ask(client, shop, open_slot, _buyer(db))
    assert res.status_code == 409, res.text
    assert res.json()["detail"]["code"] == "slot_alert_slot_open"
    assert _rows(db) == []


def test_a_time_not_on_the_menu_is_refused(client, db, flag_on, sent):
    shop, full = _full_shop(client, db, sent)
    elsewhere = {**full, "start": "2031-01-01T03:17:00Z"}
    res = _ask(client, shop, elsewhere, _buyer(db))
    assert res.status_code == 404, res.text
    assert res.json()["detail"]["code"] == "slot_alert_not_on_menu"


def test_a_business_without_orders_is_refused(client, db, flag_on):
    producer = make_producer(db, name="משק בלי הזמנות")

    class NoOrders:
        id = str(producer.id)

    slot = {"start": "2031-01-01T08:00:00Z", "fulfilment": "pickup"}
    assert _ask(client, NoOrders, slot, _buyer(db)).status_code == 404


def test_signed_out_and_unverified_cannot_ask(client, db, flag_on, sent):
    shop, full = _full_shop(client, db, sent)
    url = f"/producers/{shop.id}/slot-alert"
    assert client.put(url, json=_slot_body(full)).status_code == 401
    assert _ask(client, shop, full, _buyer(db, email_verified=False)).status_code == 403
    assert _rows(db) == []


def test_the_cap_holds_at_ten(client, db, flag_on, sent):
    shop, full = _full_shop(client, db, sent)
    buyer = _buyer(db)
    base = utc_now().replace(tzinfo=None) + timedelta(days=30)
    for i in range(alerts.MAX_OPEN_SLOT_ALERTS):
        db.add(
            ProductOrderSlotAlert(
                user_id=buyer.id,
                producer_id=shop.producer.id,
                slot_start=base + timedelta(hours=i),
                slot_end=base + timedelta(hours=i + 1),
                fulfilment="pickup",
            )
        )
    db.commit()
    res = _ask(client, shop, full, buyer)
    assert res.status_code == 409, res.text
    assert res.json()["detail"]["code"] == "slot_alert_cap"


def test_delete_takes_only_her_own(client, db, flag_on, sent):
    shop, full = _full_shop(client, db, sent)
    her, other = _buyer(db), _buyer(db)
    assert _ask(client, shop, full, her).status_code == 204
    assert _ask(client, shop, full, other).status_code == 204
    url = f"/producers/{shop.id}/slot-alert"
    res = client.delete(url, params=_slot_body(full), headers=auth_header(her))
    assert res.status_code == 204
    assert [r.user_id for r in _rows(db)] == [other.id]
    assert alerts.waiting_count(db, shop.producer.id) == 1


# --- the tick -----------------------------------------------------------------


def test_room_again_owes_one_email_then_nothing(client, db, flag_on, sent):
    shop, full = _full_shop(client, db, sent)
    buyer = _buyer(db)
    assert _ask(client, shop, full, buyer).status_code == 204
    assert alerts.notify_freed(db) == 0  # still full
    assert len(_rows(db)) == 1 and _owed(db) == []
    _raise_cap(db, shop)
    assert alerts.notify_freed(db) == 1
    owed = _owed(db)
    assert [o.to_email for o in owed] == [buyer.email]
    assert str(shop.producer.name) in owed[0].subject
    assert _rows(db) == []
    assert alerts.notify_freed(db) == 0
    assert len(_owed(db)) == 1


def test_a_time_that_began_is_dropped_without_email(db, flag_on):
    shop = Shop(db, auto_confirm=False, auto_confirm_slot_cap=1)
    buyer = _buyer(db)
    past = utc_now().replace(tzinfo=None) - timedelta(hours=2)
    db.add(
        ProductOrderSlotAlert(
            user_id=buyer.id,
            producer_id=shop.producer.id,
            slot_start=past,
            slot_end=past + timedelta(hours=1),
            fulfilment="pickup",
        )
    )
    db.commit()
    assert alerts.notify_freed(db) == 0
    assert _rows(db) == [] and _owed(db) == []


def test_ordering_off_keeps_the_request_and_sends_nothing(
    client, db, flag_on, sent, monkeypatch
):
    shop, full = _full_shop(client, db, sent)
    buyer = _buyer(db)
    assert _ask(client, shop, full, buyer).status_code == 204
    _raise_cap(db, shop)
    monkeypatch.setattr(settings, "product_orders_enabled", False, raising=False)
    assert alerts.notify_freed(db) == 0
    assert len(_rows(db)) == 1 and _owed(db) == []
    monkeypatch.setattr(settings, "product_orders_enabled", True, raising=False)
    assert alerts.notify_freed(db) == 1


def test_the_owner_sees_how_many_wait(client, db, flag_on, sent):
    shop, full = _full_shop(client, db, sent)
    url = "/producers/me/order-settings"
    assert client.get(url, headers=shop.headers).json()["slot_alerts_waiting"] == 0
    for _ in range(2):
        assert _ask(client, shop, full, _buyer(db)).status_code == 204
    assert client.get(url, headers=shop.headers).json()["slot_alerts_waiting"] == 2


def test_the_email_names_the_time_the_order_form_offers(client, db, flag_on, sent):
    shop, full = _full_shop(client, db, sent)
    assert _ask(client, shop, full, _buyer(db)).status_code == 204
    _raise_cap(db, shop)
    assert alerts.notify_freed(db) == 1
    (slot,) = [
        s
        for s in _menu(client, shop)["slots"]
        if (s["start"], s["fulfilment"]) == (full["start"], "pickup")
    ]
    start, end = (
        datetime.fromisoformat(slot[key].replace("Z", "+00:00"))
        .astimezone(ISRAEL_TZ)
        for key in ("start", "end")
    )
    (mail,) = _owed(db)
    text = re.sub(r"https?://\S+", "", f"{mail.subject}\n{mail.body}")
    assert f"{start.day}.{start.month}, {start:%H:%M}–{end:%H:%M}" in text
    assert re.findall(r"\d{1,2}:\d\d", text) == [f"{start:%H:%M}", f"{end:%H:%M}"]


def test_a_day_business_email_names_the_day_and_no_hour(client, db, flag_on, sent):
    """MEH-4821: buyers pick a day there; its 08:00–20:00 span is no hour."""
    shop, full = _full_shop(client, db, sent)
    assert _ask(client, shop, full, _buyer(db)).status_code == 204
    row = db.query(ProducerOrderSettings).filter_by(producer_id=shop.producer.id).one()
    row.time_mode = "day"
    db.commit()
    waiting = _rows(db)[0]
    day = next(
        s
        for s in alerts.menu_state(db, shop.producer, utc_now())[0]
        if s.fulfilment == "pickup"
    )
    waiting.slot_start, waiting.slot_end = day.start, day.end
    db.commit()
    assert alerts.notify_freed(db) == 1
    body = _owed(db)[0].body
    local = day.start.astimezone(ISRAEL_TZ) if day.start.tzinfo else alerts._slot_local(day.start)
    assert f"{local.day}.{local.month}, איסוף" in body
    assert not re.search(r"\d\d:\d\d", body)
