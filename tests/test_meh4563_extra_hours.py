"""
Module:   test_meh4563_extra_hours
Purpose:  MEH-4563 «שעות נוספות» (a 24/7 self-service fridge beside the
          opening hours): the shape validator, the owner and admin write paths,
          the list/detail read contract, and get_business over MCP.
Touches:  The test DB through the FastAPI client (PUT /producers/me,
          PUT /admin/producers/{id}, GET /producers, GET /producers/{id},
          POST /mcp).
Does NOT: test the «המקרר פתוח עכשיו» status, which is computed in the
          browser (frontend/__tests__/ExtraHours.test.jsx).
Related:  backend/app/schemas/schemas.py (_extra_hours_validator),
          backend/app/services/producer_owner_update.py (_PRODUCER_WRITABLE_FIELDS).
"""

import uuid
from datetime import datetime
from types import SimpleNamespace
from zoneinfo import ZoneInfo

import pytest

from app.schemas.schemas import EXTRA_HOURS_KINDS, _extra_hours_validator
from app.services import producer_listing
from app.services.chat_business_context import extra_open_now
from app.services.mcp_output_docs import OUTPUT_DOCS
from tests.conftest import auth_header, make_producer, make_user

FRIDGE_24_7 = [{"kind": "self_service", "always_open": True, "hours": None}]
FRIDGE_WEEKDAYS = [
    {
        "kind": "self_service",
        "always_open": False,
        "hours": {"sunday": [{"open": "06:00", "close": "22:00"}]},
    }
]


def _owner(db, name="משתלת המקרר"):
    producer = make_producer(db, name=name)
    user = make_user(db, role="producer")
    user.producer_id = producer.id
    db.commit()
    return user, producer


# ── validator ──────────────────────────────────────────────────────────────


def test_always_open_drops_any_hours_sent_with_it():
    out = _extra_hours_validator(
        [{"kind": "self_service", "always_open": True, "hours": {"sunday": []}}]
    )
    assert out == FRIDGE_24_7


def test_weekday_hours_are_normalised_through_the_order_window_validator():
    legacy_single_dict = [
        {
            "kind": "self_service",
            "always_open": False,
            "hours": {"sunday": {"open": "06:00", "close": "22:00"}},
        }
    ]
    assert _extra_hours_validator(legacy_single_dict) == FRIDGE_WEEKDAYS


def test_two_different_kinds_are_kept_in_order():
    kitchen = {**FRIDGE_WEEKDAYS[0], "kind": "kitchen"}
    assert _extra_hours_validator(FRIDGE_24_7 + [kitchen]) == FRIDGE_24_7 + [kitchen]


def test_empty_list_clears_like_null():
    assert _extra_hours_validator([]) is None
    assert _extra_hours_validator(None) is None


@pytest.mark.parametrize(
    "bad, message",
    [
        ([{"kind": "drive_through", "always_open": True}], "סוג השירות"),
        (FRIDGE_24_7 + FRIDGE_24_7, "פעם אחת"),
        ([{"kind": "self_service", "always_open": False, "hours": None}], "24 שעות"),
        ([{"kind": "self_service", "always_open": False, "hours": {}}], "24 שעות"),
        (
            [
                {
                    "kind": "self_service",
                    "always_open": False,
                    "hours": {"sunday": [{"open": "22:00", "close": "06:00"}]},
                }
            ],
            "שעת הסגירה",
        ),
        ("self_service", "אחד הפרטים לא תקין"),
        (["self_service"], "אחד הפרטים לא תקין"),
    ],
)
def test_bad_shapes_raise_a_hebrew_message(bad, message):
    with pytest.raises(ValueError, match=message):
        _extra_hours_validator(bad)


# ── write paths ────────────────────────────────────────────────────────────


def test_owner_put_saves_and_detail_and_list_carry_it(client, db):
    user, producer = _owner(db)
    producer.status = "approved"
    db.commit()

    resp = client.put(
        "/producers/me", json={"extra_hours": FRIDGE_24_7}, headers=auth_header(user)
    )
    assert resp.status_code == 200, resp.text
    db.refresh(producer)
    assert producer.extra_hours == FRIDGE_24_7

    detail = client.get(f"/producers/{producer.id}")
    assert detail.json()["extra_hours"] == FRIDGE_24_7

    listing = client.get("/producers")
    row = next(p for p in listing.json() if p["id"] == str(producer.id))
    assert row["extra_hours"] == FRIDGE_24_7


def test_owner_put_rejects_a_duplicate_kind_with_422_and_writes_nothing(client, db):
    user, producer = _owner(db)
    resp = client.put(
        "/producers/me",
        json={"extra_hours": FRIDGE_24_7 + FRIDGE_WEEKDAYS},
        headers=auth_header(user),
    )
    assert resp.status_code == 422, resp.text
    db.refresh(producer)
    assert producer.extra_hours is None


def test_owner_put_null_clears_it(client, db):
    user, producer = _owner(db)
    producer.extra_hours = FRIDGE_24_7
    db.commit()
    resp = client.put(
        "/producers/me", json={"extra_hours": None}, headers=auth_header(user)
    )
    assert resp.status_code == 200, resp.text
    db.refresh(producer)
    assert producer.extra_hours is None


def test_admin_put_saves_it(client, db):
    producer = make_producer(db, name="משתלת האדמין")
    admin = make_user(db, role="admin", email=f"a{uuid.uuid4().hex[:8]}@example.com")
    resp = client.put(
        f"/admin/producers/{producer.id}",
        json={"extra_hours": FRIDGE_WEEKDAYS},
        headers=auth_header(admin),
    )
    assert resp.status_code == 200, resp.text
    db.refresh(producer)
    assert producer.extra_hours == FRIDGE_WEEKDAYS


# ── MCP ────────────────────────────────────────────────────────────────────


@pytest.mark.parametrize("value", [FRIDGE_24_7, FRIDGE_WEEKDAYS])
def test_get_business_returns_more_hours(client, db, value):
    producer = make_producer(db, name="משתלת ה-MCP")
    producer.slug = "fridge-nursery"
    producer.extra_hours = value
    db.commit()
    reply = client.post(
        "/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 7,
            "method": "tools/call",
            "params": {"name": "get_business", "arguments": {"slug": "fridge-nursery"}},
        },
    ).json()
    data = reply["result"]["structuredContent"]
    assert data["more_hours"] == value


# ── Review fixes (rule 5a): the filters ignore extra hours; the chat knows ───

FRIDGE_24_7 = [{"kind": "self_service", "always_open": True, "hours": None}]
ISRAEL = ZoneInfo("Asia/Jerusalem")
SUNDAY_1000 = datetime(2026, 6, 7, 10, 0, tzinfo=ISRAEL)


def _closed_business_with_fridge(db, name):
    p = make_producer(db, name=name)
    p.status = "approved"
    p.order_window = {"monday": [{"open": "09:00", "close": "13:00"}]}
    p.extra_hours = FRIDGE_24_7
    db.commit()
    return p


def test_a_247_fridge_does_not_make_a_closed_business_open_now(client, db, monkeypatch):
    monkeypatch.setattr(producer_listing, "israel_now", lambda: SUNDAY_1000)
    _closed_business_with_fridge(db, "סגור עם מקרר")
    r = client.get("/producers", params={"open_for_orders_now": "true"})
    assert r.status_code == 200, r.text
    assert "סגור עם מקרר" not in {row["name"] for row in r.json()}


def test_a_247_fridge_does_not_make_a_business_open_on_saturday(client, db):
    _closed_business_with_fridge(db, "מקרר בלי שבת")
    r = client.get("/producers", params={"open_saturday": "true"})
    assert r.status_code == 200, r.text
    assert "מקרר בלי שבת" not in {row["name"] for row in r.json()}


@pytest.mark.parametrize(
    ("state", "special", "when", "expected"),
    [
        (None, None, SUNDAY_1000, ["self_service", "kitchen"]),
        (None, None, datetime(2026, 6, 7, 21, 0, tzinfo=ISRAEL), ["self_service"]),
        ("on_vacation", None, SUNDAY_1000, []),
        (None, {"2026-06-07": {"ranges": []}}, SUNDAY_1000, []),
        # The business's special hours are not the kitchen's.
        (
            None,
            {"2026-06-07": {"ranges": [{"open": "06:00", "close": "07:00"}]}},
            SUNDAY_1000,
            ["self_service", "kitchen"],
        ),
    ],
)
def test_chat_knows_which_service_is_open_now(state, special, when, expected):
    p = SimpleNamespace(
        extra_hours=[
            *FRIDGE_24_7,
            {
                "kind": "kitchen",
                "always_open": False,
                "hours": {"sunday": [{"open": "09:00", "close": "13:00"}]},
            },
        ],
        special_hours=special,
        availability_state=state,
        vacation_until=None,
        opening_date=None,
    )
    assert extra_open_now(p, state, when) == expected


def test_mcp_doc_names_every_kind():
    doc = OUTPUT_DOCS["get_business"]["more_hours[].kind"]
    for kind in EXTRA_HOURS_KINDS:
        assert kind in doc, kind
