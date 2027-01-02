"""MEH-4611: the owner MCP order tools, fixed after the 11/12 audit.

A day order («השעה בתיאום») can be confirmed from the chat with the agreed
hour, a refused move comes back as its sentence (not a printed dict), and the
order shows the dashboard's Hebrew status, every sum also in agorot, and the
fields that were missing (custom request, paid, pickup code, agreed hour).
"""

import json
import re
import pytest
from datetime import UTC, datetime, time, timedelta
from pathlib import Path

from app.models.product_orders import ProductOrder
from app.services import mcp_owner_orders
from app.services.product_order_parcel import PARCEL_LEFT_TEXT_OWNER
from app.utils.clock import ISRAEL_TZ
from _test_meh3263_order_route__common import stored_order
from test_owner_mcp_oauth import _call
import test_owner_mcp_orders as owner_orders
from test_owner_mcp_orders import _error, _ok, _shop_and_token

flag_on = owner_orders.flag_on

HE_JSON = Path(__file__).resolve().parents[1] / "frontend" / "messages" / "he.json"


def _day_order(db, shop):
    """A day order two days ahead: the slot is the whole Israel day."""
    day = (datetime.now(ISRAEL_TZ) + timedelta(days=2)).date()
    start = datetime.combine(day, time(8, 0), tzinfo=ISRAEL_TZ)
    end = datetime.combine(day, time(20, 0), tzinfo=ISRAEL_TZ)
    return stored_order(
        db,
        shop,
        slot_start=start.astimezone(UTC).replace(tzinfo=None),
        slot_end=end.astimezone(UTC).replace(tzinfo=None),
        time_coordinated=True,
    )


def _confirm(client, token, order, **extra):
    args = {"order_id": str(order.id), **extra}
    preview = _ok(_call(client, token, "confirm_order", args))
    return _call(
        client,
        token,
        "confirm_order",
        {**args, "confirm": True, "confirm_token": preview["confirm_token"]},
    )


def test_a_day_order_without_an_hour_is_refused_in_words(client, db, flag_on):
    shop, token = _shop_and_token(client, db)
    order = _day_order(db, shop)
    args = {"order_id": str(order.id), "handover_to": "19:00"}
    text = _error(_call(client, token, "confirm_order", args))
    assert "שעת מסירה" in text
    assert "'code'" not in text and "order_handover_needed" not in text
    db.expire_all()
    assert db.get(ProductOrder, order.id).handover_start is None


def test_reversed_day_order_proposal_fails_before_a_preview_token(client, db, flag_on):
    shop, token = _shop_and_token(client, db)
    order = _day_order(db, shop)
    args = {
        "order_id": str(order.id),
        "note": "האם השעה נוחה לך?",
        "total_agorot": 6500,
        "handover_from": "14:00",
        "handover_to": "13:00",
    }
    assert "שעת סיום" in _error(_call(client, token, "propose_order_change", args))
    db.expire_all()
    reloaded = db.get(ProductOrder, order.id)
    assert reloaded.status == "pending"
    assert reloaded.handover_start is None


def test_day_preview_and_commit_agree_on_default_end_across_midnight(
    client, db, flag_on
):
    shop, token = _shop_and_token(client, db)
    order = _day_order(db, shop)
    args = {"order_id": str(order.id), "handover_from": "23:30"}
    preview = _ok(_call(client, token, "confirm_order", args))
    will = preview["will_apply"]
    start = datetime.fromisoformat(will["effective_handover_start"])
    end = datetime.fromisoformat(will["effective_handover_end"])
    assert start.time() == time(23, 30)
    assert end.time() == time(0, 30)
    assert end.date() == start.date() + timedelta(days=1)
    assert "handover_to" not in will

    db.expire_all()
    assert db.get(ProductOrder, order.id).handover_start is None
    confirm = {**args, "confirm": True, "confirm_token": preview["confirm_token"]}
    # A caller must repeat the original arguments, not the effective default.
    assert "preview" in _error(
        _call(client, token, "confirm_order", {**confirm, "handover_to": "00:30"})
    )
    done = _ok(_call(client, token, "confirm_order", confirm))["order"]
    assert done["agreed_start"] == will["effective_handover_start"]
    assert done["agreed_end"] == will["effective_handover_end"]


def test_a_day_order_is_confirmed_with_the_agreed_hour(client, db, flag_on):
    shop, token = _shop_and_token(client, db)
    order = _day_order(db, shop)
    preview = _ok(
        _call(
            client,
            token,
            "confirm_order",
            {"order_id": str(order.id), "handover_from": "10:30"},
        )
    )
    assert preview["will_apply"]["handover_from"] == "10:30"
    assert preview["order"]["time_coordinated"] is True
    done = _ok(_confirm(client, token, order, handover_from="10:30"))
    assert done["order"]["status"] == "confirmed"
    assert done["order"]["agreed_start"].endswith(
        ("T10:30:00+02:00", "T10:30:00+03:00")
    )
    db.expire_all()
    assert db.get(ProductOrder, order.id).handover_start is not None


def test_hourly_preview_omits_ignored_handover_but_binds_arguments(client, db, flag_on):
    shop, token = _shop_and_token(client, db)
    order = stored_order(db, shop)
    args = {
        "order_id": str(order.id),
        "handover_from": "16:30",
        "handover_to": "17:30",
    }
    preview = _ok(_call(client, token, "confirm_order", args))
    assert preview["order"]["time_coordinated"] is False
    assert preview["will_apply"] == {"final_total_agorot": None}
    confirmed = {
        **args,
        "confirm": True,
        "confirm_token": preview["confirm_token"],
    }
    error = _error(
        _call(client, token, "confirm_order", {**confirmed, "handover_to": "18:30"})
    )
    assert "preview" in error
    done = _ok(_call(client, token, "confirm_order", confirmed))
    assert done["order"]["status"] == "confirmed"
    assert done["order"]["agreed_start"] is None
    assert done["order"]["agreed_end"] is None
    assert done["order"]["slot_start"] == preview["order"]["slot_start"]
    assert done["order"]["slot_end"] == preview["order"]["slot_end"]


def test_an_hour_that_is_not_hh_mm_is_refused(client, db, flag_on):
    shop, token = _shop_and_token(client, db)
    order = _day_order(db, shop)
    for bad in ("10", "10:3", "ten"):
        text = _error(
            _call(
                client,
                token,
                "confirm_order",
                {"order_id": str(order.id), "handover_from": bad},
            )
        )
        assert "handover_from" in text and "HH:MM" in text


def test_a_proposal_on_a_day_order_carries_the_hour(client, db, flag_on):
    shop, token = _shop_and_token(client, db)
    order = _day_order(db, shop)
    args = {
        "order_id": str(order.id),
        "total_agorot": 6000,
        "note": "המחיר עלה בגלל המשלוח",
        "handover_from": "12:00",
        "handover_to": "13:00",
    }
    preview = _ok(_call(client, token, "propose_order_change", args))
    assert preview["will_apply"]["handover_to"] == "13:00"
    done = _ok(
        _call(
            client,
            token,
            "propose_order_change",
            {**args, "confirm": True, "confirm_token": preview["confirm_token"]},
        )
    )
    assert done["order"]["status"] == "change_proposed"
    assert done["order"]["proposal"]["total_agorot"] == 6000


def test_the_order_shows_hebrew_status_agorot_and_the_missing_fields(
    client, db, flag_on
):
    shop, token = _shop_and_token(client, db)
    order = stored_order(db, shop, pickup_code="1234", is_custom=True, guests=12)
    body = _ok(_call(client, token, "get_order", {"order_id": str(order.id)}))
    assert body["status_text"] == "חדשה"
    # MEH-4821: no price is agreed yet, so no sum is said, 0 included.
    for sum_ in ("total_agorot", "estimated_total_agorot", "final_total_agorot"):
        assert body[sum_] is None, sum_
    assert body["paid"] is False
    assert body["is_custom"] is True and body["guests"] == 12
    assert body["pickup_code_required"] is True
    # The customer's proof stays hers. As a word of its own: an id can hold
    # "1234" by chance.
    assert not re.search(r"(?<![\w-])1234(?![\w-])", json.dumps(body))
    assert body["agreed_start"] is None and body["time_coordinated"] is False
    listed = _ok(_call(client, token, "list_orders"))["orders"][0]
    assert listed["status_text"] == "חדשה" and listed.get("total_agorot") is None


def test_an_ordinary_order_says_its_sums_in_agorot(client, db, flag_on):
    shop, token = _shop_and_token(client, db)
    order = stored_order(db, shop)
    body = _ok(_call(client, token, "get_order", {"order_id": str(order.id)}))
    assert body["total_agorot"] == 5600
    assert body["estimated_total_agorot"] == 5600
    assert body["final_total_agorot"] is None


def test_status_words_are_the_dashboards(client, db):
    dashboard = json.loads(HE_JSON.read_text(encoding="utf-8"))["dashboard"][
        "producer"
    ]["orders"]["status"]
    # MEH-4467: not a status: the word for a handed order that goes by parcel.
    assert dashboard.pop("parcel_left") == PARCEL_LEFT_TEXT_OWNER
    assert mcp_owner_orders.STATUS_TEXT_HE == dashboard
    assert set(mcp_owner_orders.ALL_STATUSES) == set(dashboard)


def test_business_status_text_is_hebrew(client, db, flag_on):
    _, token = _shop_and_token(client, db)
    body = _ok(_call(client, token, "get_my_business"))
    assert any("֐" <= ch <= "׿" for ch in body["status_text"])


def test_get_my_page_sends_the_opening_hours_it_describes(client, db, flag_on):
    shop, token = _shop_and_token(client, db)
    shop.producer.opening_hours = "א׳–ה׳ 8:00–16:00"
    db.commit()
    body = _ok(_call(client, token, "get_my_page"))
    assert body["opening_hours"] == "א׳–ה׳ 8:00–16:00"


@pytest.mark.parametrize("bad", ["10.30", "T1030", "24:00", "9:30", "10:3", 1030])
def test_a_handover_hour_is_read_only_as_hh_mm(bad):
    """«10.30» must not become 10:00:00.3 (MEH-4611 review)."""
    from datetime import time

    from app.services.mcp_directory import ToolInputError
    from app.services.mcp_owner_orders import _handover_hhmm

    assert _handover_hhmm({"x": "09:05"}, "x") == time(9, 5)
    with pytest.raises(ToolInputError):
        _handover_hhmm({"x": bad}, "x")
