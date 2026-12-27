"""«כרטיסייה ללקוחות»: a gift after a number of orders handed over.

Cells: no card / one stamp / full / a second card · two orders in one day ·
before it was switched on · switched off (30 days, a full card stays) · the
number goes down, not up · the mark, twice, taken back · staff, a stranger ·
the buyer's page and list · an order the business typed in · an AI app reads,
sets and marks.
"""

import importlib
import uuid
from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import TimeoutError as FutureTimeout
from datetime import timedelta

import pytest
from sqlalchemy.exc import IntegrityError

from app.models.product_orders import ProducerOrderSettings, ProductOrder
from app.services import approved_edit_moderation as moderation
from app.services import product_order_punch as punch
from app.utils.clock import utc_now
from tests.conftest import auth_header, make_user
from tests.test_meh3263_order_route import (  # noqa: F401 — fixtures
    PHONE_STORED,
    Shop,
    flag_on,
    stored_order,
)
from tests.test_meh3962_order_paid import _staff
from tests.test_owner_mcp_page_writes import _call, _confirm, _error, _ok, _token

URL = "/producers/me/punch-card"
CARD = {"active": True, "needed": 3, "reward": "לחם מחמצת במתנה"}

pytestmark = pytest.mark.usefixtures("flag_on")


@pytest.fixture(autouse=True)
def checked(monkeypatch):
    """The AI check of the gift's text: what it was asked, always approved."""
    seen = []
    monkeypatch.setattr(
        moderation, "moderate", lambda t, s: seen.append((t, s)) or "APPROVED"
    )
    return seen


def _save(client, shop, headers=None, **change):
    return client.put(URL, json={**CARD, **change}, headers=headers or shop.headers)


def _on(client, db, shop, days_ago=60, **change):
    """Switched on, `days_ago` days ago."""
    assert _save(client, shop, **change).status_code == 200
    row = db.get(ProducerOrderSettings, shop.producer.id)
    db.refresh(row)
    row.punch_card_started_at = utc_now() - timedelta(days=days_ago)
    db.commit()
    return row


def _handed(db, shop, days_ago, **over):
    at = utc_now() - timedelta(days=days_ago)
    over = {"slot_start": at, "slot_end": at + timedelta(hours=1), **over}
    return stored_order(db, shop, "handed", **{"handed_at": at, **over})


def _open(db, shop, **over):
    return stored_order(db, shop, "confirmed", **over)


def _owner_sees(client, shop, order, headers=None):
    rows = client.get(
        "/producers/me/product-orders?limit=50", headers=headers or shop.headers
    ).json()["orders"]
    return next(r for r in rows if r["id"] == str(order.id))


def _gift(client, shop, order_id, headers=None, **body):
    return client.post(
        f"/producers/me/product-orders/{order_id}/punch-gift",
        json=body,
        headers=headers or shop.headers,
    )


# --- the settings -------------------------------------------------------------


def test_never_set_then_saved_then_off(client, db, checked):
    shop = Shop(db)
    empty = client.get(URL, headers=shop.headers).json()
    assert (empty["active"], empty["needed"], empty["reward"]) == (False, None, None)
    on = _save(client, shop, reward="  לחם\n מחמצת   במתנה ").json()
    assert on["active"] is True and on["reward"] == "לחם מחמצת במתנה"
    assert on["started_at"] and on["stopped_at"] is None
    assert checked == [({"reward": "לחם מחמצת במתנה"}, "punch_card_content")]
    off = _save(client, shop, active=False).json()
    assert off["active"] is False and off["stopped_at"]
    # The same text again costs no second check, and coming back resumes.
    back = _save(client, shop).json()
    assert back["started_at"] == on["started_at"] and back["stopped_at"] is None
    assert len(checked) == 1


def test_a_card_needs_both_answers(client, db):
    shop = Shop(db)
    for missing in ({"needed": None}, {"reward": None}, {"reward": "   "}):
        refused = _save(client, shop, **missing)
        assert refused.status_code == 409
        assert refused.json()["detail"]["code"] == "punch_card_incomplete"
    for bad in ({"needed": 1}, {"needed": 21}, {"reward": "א" * 81}):
        assert _save(client, shop, **bad).status_code == 422
    # Switched off, an empty form is fine, and an emptied one keeps the promise.
    assert _save(client, shop, active=False, needed=None, reward=None).is_success
    assert _save(client, shop).is_success
    kept = _save(client, shop, active=False, needed=None, reward=None).json()
    assert (kept["needed"], kept["reward"]) == (3, CARD["reward"])


def test_a_refused_text_changes_nothing(client, db, monkeypatch):
    shop = Shop(db)
    assert _save(client, shop).is_success
    monkeypatch.setattr(moderation, "moderate", lambda *_: "REJECTED")
    assert _save(client, shop, reward="משהו אחר").status_code == 422
    assert client.get(URL, headers=shop.headers).json()["reward"] == CARD["reward"]


def test_while_on_the_number_goes_down_only(client, db):
    shop = Shop(db)
    row = _on(client, db, shop)
    began = row.punch_card_started_at
    up = _save(client, shop, needed=5)
    assert up.status_code == 409
    assert up.json()["detail"]["code"] == "punch_card_raise_while_on"
    for days in (9, 8):
        _handed(db, shop, days)
    assert _save(client, shop, needed=2).json()["gifts_owed"] == 1
    # Off, but someone is still owed her gift: not up either.
    owed = _save(client, shop, active=False, needed=5)
    assert owed.status_code == 409
    assert _save(client, shop, active=False, needed=2).is_success
    owed = _save(client, shop, needed=5)
    assert owed.json()["detail"]["code"] == "punch_card_raise_while_owed"
    filled = db.query(punch.ProductOrder).order_by(ProductOrder.handed_at.desc())
    assert _gift(client, shop, filled.first().id).is_success
    # Every gift given: a dearer card is a new one, and counts from now.
    fresh = _save(client, shop, needed=5).json()
    assert fresh["needed"] == 5 and fresh["gifts_owed"] == 0
    db.refresh(row)
    assert row.punch_card_started_at > began


def test_off_and_dearer_in_one_save_is_a_new_card(client, db):
    shop = Shop(db)
    _on(client, db, shop)
    off = _save(client, shop, active=False, needed=5).json()
    assert (off["active"], off["needed"], off["started_at"]) == (False, 5, None)


def test_what_was_handed_while_off_never_counts(client, db):
    """Off for 20 days and on again: those orders must not fill a card."""
    shop = Shop(db)
    row = _on(client, db, shop)
    before = [_handed(db, shop, 30)]
    assert _save(client, shop, active=False).is_success
    row.punch_card_stopped_at = utc_now() - timedelta(days=25)
    db.commit()
    for days in (20, 15, 10):
        _handed(db, shop, days)
    assert _save(client, shop).json()["gifts_owed"] == 0
    row.punch_card_off_spans = [
        [row.punch_card_off_spans[0][0], (utc_now() - timedelta(days=5)).isoformat()]
    ]
    db.commit()
    after = _handed(db, shop, 2)
    card = _owner_sees(client, shop, after)["punch_card"]
    assert card["stamps"] == len(before) + 1


def test_a_full_card_keeps_the_gift_it_was_promised(client, db):
    """The gift changes twice, with the card off and on in between."""
    shop = Shop(db)
    _on(client, db, shop)
    full = [_handed(db, shop, d) for d in (16, 15, 14)][-1]
    assert _save(client, shop, reward="עוגייה").json()["gifts_owed"] == 1
    assert _save(client, shop, active=False, reward="עוגייה").is_success
    assert _save(client, shop, reward="ריבה").is_success
    now = _open(db, shop)
    assert _owner_sees(client, shop, now)["punch_card"]["reward"] == CARD["reward"]
    rules = punch.rules_by_business(db, [shop.producer.id])
    (card,) = punch.cards(db, rules).values()
    buyer = punch.buyer_card(rules[shop.producer.id], card, utc_now())
    assert (buyer["full"], buyer["reward"]) == (True, CARD["reward"])
    # Given late: the next card is for the gift of today.
    given = _gift(client, shop, full.id).json()
    assert (given["already_given"], given["punch_card"]["reward"]) == (False, "ריבה")
    assert _gift(client, shop, full.id).json()["already_given"] is True


def test_orders_for_two_days_marked_in_one_sitting_are_two_stamps(client, db):
    """And two for one day are one, on whichever day each was marked."""
    shop = Shop(db)
    _on(client, db, shop)
    marked = utc_now() - timedelta(hours=1)
    for days in (6, 5):
        _handed(db, shop, days, handed_at=marked)
    now = _open(db, shop)
    assert _owner_sees(client, shop, now)["punch_card"]["stamps"] == 2
    _handed(db, shop, 5)  # the same day again, marked on the day itself
    assert _owner_sees(client, shop, now)["punch_card"]["stamps"] == 2


def test_only_the_owner_reads_and_saves(client, db):
    shop = Shop(db)
    assert _save(client, shop).is_success
    buyer = auth_header(make_user(db, email=f"b{uuid.uuid4().hex[:6]}@example.com"))
    for who in (buyer, _staff(db, shop)):
        assert client.get(URL, headers=who).status_code == 403
        assert _save(client, shop, headers=who).status_code == 403
    assert client.get(URL).status_code == 401


# --- counting -----------------------------------------------------------------


def test_one_stamp_a_day_from_the_day_it_was_switched_on(client, db):
    shop = Shop(db)
    now = _open(db, shop)
    assert _owner_sees(client, shop, now)["punch_card"] is None
    _on(client, db, shop, days_ago=30)
    _handed(db, shop, 40)  # before it was on
    assert _owner_sees(client, shop, now)["punch_card"] is None
    _handed(db, shop, 9)
    _handed(db, shop, 9)  # the same day
    _handed(db, shop, 5, customer_phone="+972500000001")  # someone else
    stored_order(db, shop, "no_show")
    card = _owner_sees(client, shop, now)["punch_card"]
    assert (card["stamps"], card["needed"], card["gift_order_id"]) == (1, 3, None)
    third = [_handed(db, shop, d) for d in (6, 3)][-1]
    card = _owner_sees(client, shop, now)["punch_card"]
    assert (card["stamps"], card["gift_order_id"]) == (3, str(third.id))


def test_the_gift_starts_the_next_card_and_loses_no_stamp(client, db):
    shop = Shop(db)
    _on(client, db, shop)
    orders = [_handed(db, shop, d) for d in (20, 18, 16, 14)]
    now = _open(db, shop)
    # The fourth order was handed before anyone gave the gift: it stays hers.
    for order in (orders[3], now):
        refused = _gift(client, shop, order.id)
        assert refused.status_code == 409
        assert refused.json()["detail"]["code"] == "punch_card_not_filled"
    given = _gift(client, shop, orders[2].id)
    assert given.status_code == 200 and given.json()["punch_gift_at"]
    assert given.json()["punch_card"]["stamps"] == 1
    again = _gift(client, shop, orders[2].id)  # a double tap
    assert again.json()["punch_gift_at"] == given.json()["punch_gift_at"]
    assert (given.json()["already_given"], again.json()["already_given"]) == (
        False,
        True,
    )
    # A mis-tap is taken back, and the card is full again.
    undone = _gift(client, shop, orders[2].id, given=False).json()
    assert undone["punch_gift_at"] is None
    assert undone["punch_card"]["gift_order_id"] == str(orders[2].id)
    # Two gifts on: only the newest mark can be taken back.
    assert _gift(client, shop, orders[2].id).is_success
    later = [_handed(db, shop, d) for d in (12, 10)][-1]
    assert _gift(client, shop, later.id).is_success
    seen = _owner_sees(client, shop, later)["punch_card"]
    assert seen["last_gift_order_id"] == str(later.id)
    locked = _gift(client, shop, orders[2].id, given=False)
    assert locked.json()["detail"]["code"] == "punch_card_gift_locked"


def test_two_marks_at_once_give_one_gift(client, db):
    """The second mark waits for the first and hears it was already given."""
    shop = Shop(db)
    _on(client, db, shop)
    full = [_handed(db, shop, d) for d in (16, 15, 14)][-1]
    # This session marks first and has not committed yet.
    assert punch.set_gift_given(db, full, True) is True
    db.flush()
    with ThreadPoolExecutor(1) as pool:
        second = pool.submit(_gift, client, shop, full.id)
        with pytest.raises(FutureTimeout):
            second.result(timeout=1)
        db.commit()
        answer = second.result(timeout=20)
    assert answer.status_code == 200 and answer.json()["already_given"] is True


def test_a_stranger_cannot_mark_and_staff_can(client, db):
    shop, other = Shop(db), Shop(db)
    _on(client, db, shop)
    # Closed two weeks ago: staff no longer see that order in their list, and
    # still give the gift when its customer comes back.
    closed = utc_now() - timedelta(days=14)
    full = [_handed(db, shop, d, closed_at=closed) for d in (16, 15, 14)][-1]
    assert _gift(client, other, full.id).status_code == 404
    assert _gift(client, shop, full.id, headers=_staff(db, shop)).is_success


def test_an_erased_account_is_no_ones_card(client, db):
    shop = Shop(db)
    _on(client, db, shop)
    for days in (9, 8, 7):
        _handed(db, shop, days, customer_phone="")
    assert client.get(URL, headers=shop.headers).json()["gifts_owed"] == 0


# --- the buyer ----------------------------------------------------------------


def _buyer(db):
    who = make_user(db, email=f"b{uuid.uuid4().hex[:6]}@example.com")
    return who, auth_header(who)


def _buyer_sees(client, order, headers):
    page = client.post(
        "/product-orders/status", json={"order_id": str(order.id)}, headers=headers
    )
    assert page.status_code == 200, page.text
    listed = client.get("/users/me/product-orders", headers=headers).json()["orders"]
    row = next(o for o in listed if o["id"] == str(order.id))
    assert row["punch_card"] == page.json()["punch_card"]
    return page.json()["punch_card"]


def test_the_buyer_sees_her_card(client, db):
    shop = Shop(db)
    who, headers = _buyer(db)
    now = _open(db, shop, user_id=who.id)
    assert _buyer_sees(client, now, headers) is None
    _on(client, db, shop)
    assert _buyer_sees(client, now, headers) == {
        "stamps": 0,
        "needed": 3,
        "reward": CARD["reward"],
        "full": False,
        "active": True,
    }
    for days in (9, 8, 7):
        _handed(db, shop, days, user_id=who.id)
    card = _buyer_sees(client, now, headers)
    assert card["stamps"] == 3 and card["full"] is True


def test_switched_off_she_sees_it_30_days_and_a_full_one_always(client, db):
    shop = Shop(db)
    row = _on(client, db, shop, days_ago=90)
    who, headers = _buyer(db)
    now = _open(db, shop, user_id=who.id)
    _handed(db, shop, 80)
    assert _save(client, shop, active=False).is_success

    def stopped(days):
        db.refresh(row)
        row.punch_card_stopped_at = utc_now() - timedelta(days=days)
        db.commit()

    stopped(29)
    card = _buyer_sees(client, now, headers)
    assert (card["stamps"], card["active"]) == (1, False)
    _handed(db, shop, 1)  # after it was switched off
    assert _buyer_sees(client, now, headers)["stamps"] == 1
    stopped(31)
    assert _buyer_sees(client, now, headers) is None
    assert _owner_sees(client, shop, now)["punch_card"] is None
    for days in (79, 78):
        _handed(db, shop, days)
    assert _buyer_sees(client, now, headers)["full"] is True
    assert _owner_sees(client, shop, now)["punch_card"]["gift_order_id"]


def test_an_order_the_business_typed_shows_no_card(client, db):
    shop = Shop(db)
    _on(client, db, shop)
    _handed(db, shop, 9)
    who, headers = _buyer(db)
    typed = _open(db, shop, user_id=who.id, source="owner")
    assert _buyer_sees(client, typed, headers) is None
    # The business itself still sees the customer's stamps, and an order it
    # typed in adds none: the card counts orders from the site.
    _handed(db, shop, 8, source="owner")
    assert _owner_sees(client, shop, typed)["punch_card"]["stamps"] == 1


# --- an AI app ----------------------------------------------------------------


def test_an_ai_app_sets_reads_and_marks(client, db, checked):
    shop, token = _token(client, db)
    args = {"active": True, "orders_needed": 3, "reward": CARD["reward"]}
    assert "active" in _error(_call(client, token, "update_punch_card", {}))
    saved = _ok(_confirm(client, token, "update_punch_card", args))
    assert saved["punch_card"] == args and len(checked) == 1
    row = db.get(ProducerOrderSettings, shop.producer.id)
    db.refresh(row)
    row.punch_card_started_at = utc_now() - timedelta(days=60)
    db.commit()
    preview = _ok(_call(client, token, "update_punch_card", {"orders_needed": 9}))
    refused = _call(
        client,
        token,
        "update_punch_card",
        {
            "orders_needed": 9,
            "confirm": True,
            "confirm_token": preview["confirm_token"],
        },
    )
    assert "להוריד" in _error(refused)
    full = [_handed(db, shop, d) for d in (9, 8, 7)][-1]
    now = _open(db, shop)
    got = _ok(_call(client, token, "get_punch_card", {}))
    assert got["gifts_owed"] == 1
    assert got["waiting_for_gift"][0]["gift_order_id"] == str(full.id)
    seen = _ok(_call(client, token, "get_order", {"order_id": str(now.id)}))
    assert seen["punch_card"]["gift_order_id"] == str(full.id)
    listed = _ok(_call(client, token, "list_orders", {}))["orders"][0]
    assert listed["punch_card"]["stamps"] == 3
    done = _ok(_confirm(client, token, "mark_punch_gift", {"order_id": str(full.id)}))
    assert done["given"] is True
    assert _ok(_call(client, token, "get_punch_card", {}))["gifts_owed"] == 0


# --- the database and the migration -------------------------------------------


@pytest.mark.parametrize(
    "values",
    [
        {"punch_card_needed": 1},
        {"punch_card_needed": 21},
        {"punch_card_started_at": utc_now()},
    ],
)
def test_the_database_refuses_a_broken_card(db, values):
    shop = Shop(db)
    row = db.get(ProducerOrderSettings, shop.producer.id)
    for name, value in values.items():
        setattr(row, name, value)
    with pytest.raises(IntegrityError):
        db.commit()
    db.rollback()


def test_the_revision_follows_the_pairs():
    path = "backend/alembic/versions/20261227_0700_e7a2c5f9b1d4_punch_card.py"
    spec = importlib.util.spec_from_file_location("rev", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    assert module.down_revision == "d1b6f8a4c3e7"
