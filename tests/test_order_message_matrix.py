"""
Module:   test_order_message_matrix
Purpose:  The whole message matrix of an order, in one table: for every move in
          product_order_state.TRANSITIONS, every actor allowed to make it, and
          a buyer with an account or a guest, exactly which messages
          (kind, channel) the move owes. A new move, a new actor or a new
          message fails here until the table says what it sends — the per-kind
          tests (MEH-3296, MEH-3624, MEH-4008, MEH-4066, MEH-4113) cover the
          wording; this covers that nothing is sent twice or forgotten.
Related:  backend/app/services/product_order_outbox.py (on_status),
          backend/app/services/product_order_state.py (TRANSITIONS)
History:  MEH-4113 (creation; the buyer journey research asked for one table);
          MEH-4467 (a parcel, a changed order, a guest asked by WhatsApp)
"""

import re
from datetime import datetime, time, timedelta
from importlib import import_module
from pathlib import Path

import pytest

from app.services import product_order_outbox as outbox
from app.services.product_order_state import (
    TRANSITIONS,
    Actor,
    apply_transition,
    record_created,
)
from app.services.product_order_update_message import owe_update
from app.utils.clock import ISRAEL_TZ, utc_now
from tests._test_order_messages__common import order_messages_on  # noqa: F401 — fixture
from tests.conftest import make_user
from tests.test_meh3263_order_route import Shop
from tests.test_meh3296_order_notifications import due_order, owed

WA, MAIL = "whatsapp", "email"
# Each entry: what the move owes a guest, and what it owes on top for a buyer
# with an account (an email address on file).
CONFIRMED = (
    {("confirmed", WA), ("day_before", WA), ("day_of", WA)},  # day_of: MEH-4772
    {("confirmed", MAIL)},
)
# MEH-4345: «closed» and «ready» are WhatsApp only; their emails are a fallback.
CLOSED = ({("closed", WA)}, set())
# The buyer with an account gets her own record too (Sapir 1/1/2027).
BUYER_CANCELLED = ({("buyer_cancelled", MAIL)}, {("closed_email", MAIL)})
READY = ({("ready", WA)}, set())
HANDED = (set(), {("review_request", MAIL)})  # MEH-3624


def _with(messages, kind):
    """The same messages, and an email of this kind to the business."""
    guest, extra = messages
    return guest | {(kind, MAIL)}, extra


NOTHING = (set(), set())

EXPECTED = {
    ("pending", "confirmed", "business"): CONFIRMED,
    ("pending", "confirmed", "admin"): CONFIRMED,
    ("pending", "confirmed", "system"): CONFIRMED,
    ("pending", "change_proposed", "business"): ({("change_proposed", WA)}, set()),
    ("pending", "change_proposed", "admin"): ({("change_proposed", WA)}, set()),
    ("pending", "declined", "business"): CLOSED,
    ("pending", "declined", "admin"): CLOSED,
    ("pending", "cancelled", "customer"): BUYER_CANCELLED,
    ("pending", "cancelled", "system"): CLOSED,
    ("pending", "expired", "system"): _with(CLOSED, "expired"),
    ("change_proposed", "confirmed", "customer"): _with(CONFIRMED, "change_accepted"),
    ("change_proposed", "cancelled", "customer"): BUYER_CANCELLED,
    ("change_proposed", "cancelled", "business"): CLOSED,
    ("change_proposed", "cancelled", "admin"): CLOSED,
    ("change_proposed", "cancelled", "system"): CLOSED,
    ("change_proposed", "expired", "system"): _with(CLOSED, "change_unanswered"),
    ("confirmed", "ready", "business"): READY,
    ("confirmed", "ready", "admin"): READY,
    ("confirmed", "handed", "business"): HANDED,
    ("confirmed", "handed", "admin"): HANDED,
    ("confirmed", "cancelled", "customer"): BUYER_CANCELLED,
    ("confirmed", "cancelled", "business"): CLOSED,
    ("confirmed", "cancelled", "admin"): CLOSED,
    ("confirmed", "cancelled", "system"): CLOSED,
    ("confirmed", "no_show", "business"): NOTHING,
    ("confirmed", "no_show", "admin"): NOTHING,
    ("ready", "handed", "business"): HANDED,
    ("ready", "handed", "admin"): HANDED,
    ("ready", "cancelled", "business"): CLOSED,
    ("ready", "cancelled", "admin"): CLOSED,
    ("ready", "cancelled", "system"): CLOSED,
    ("ready", "no_show", "business"): NOTHING,
    ("ready", "no_show", "admin"): NOTHING,
}

MOVES = sorted(
    (src, dst, actor)
    for src, moves in TRANSITIONS.items()
    for dst, actors in moves.items()
    for actor in actors
)


def test_the_table_names_every_move_and_actor_once():
    # A move added to TRANSITIONS without a row here (or a row for a move that
    # is gone) fails before any message is checked.
    assert sorted(EXPECTED) == MOVES


def _order(db, status, account):
    buyer = (
        make_user(db, email=f"matrix-{utc_now().timestamp()}@example.com")
        if account
        else None
    )
    # Three days out: far enough that «confirmed» also owes the day-before
    # reminder (DAY_BEFORE_MIN_NOTICE is 26 hours).
    # At noon in Israel: a window that opens early owes no pickup-day reminder.
    day = (utc_now() + timedelta(days=3)).astimezone(ISRAEL_TZ).date()
    start = datetime.combine(day, time(12), ISRAEL_TZ)
    return due_order(
        db,
        Shop(db),
        status,
        user_id=buyer.id if buyer is not None else None,
        slot_start=start,
        slot_end=start + timedelta(hours=1),
    )


@pytest.mark.parametrize("account", [False, True], ids=["guest", "account"])
@pytest.mark.parametrize("move", MOVES, ids=lambda m: "-".join(m))
def test_each_move_owes_exactly_its_messages(db, move, account):
    src, dst, actor = move
    order = _order(db, src, account)
    apply_transition(db, order, dst, Actor(actor))
    db.commit()
    guest, extra = EXPECTED[move]
    # Sorted lists, not sets: a message owed twice shows up as a duplicate.
    assert sorted(owed(db, order.id)) == sorted(guest | extra if account else guest)


# MEH-4467: what follows is owed once the new messages are on; what goes out
# while they are off is in tests/test_order_after_hand_over.py.
@pytest.mark.parametrize("src", ["confirmed", "ready"])
def test_a_guest_is_asked_how_it_was_by_whatsapp(db, order_messages_on, src):  # noqa: F811
    order = _order(db, src, False)
    apply_transition(db, order, "handed", Actor("business"))
    db.commit()
    assert owed(db, order.id) == [("review_request", WA)]


@pytest.mark.parametrize("account", [False, True], ids=["guest", "account"])
@pytest.mark.parametrize("src", ["confirmed", "ready"])
def test_a_parcel_that_leaves_also_says_so(db, order_messages_on, src, account):  # noqa: F811
    order = _order(db, src, account)
    order.fulfilment = "shipping"
    apply_transition(db, order, "handed", Actor("business"))
    db.commit()
    said = {("shipped", WA), ("review_request", WA)}
    if account:
        said = {("shipped", WA), ("shipped", MAIL), ("review_request", MAIL)}
    assert sorted(owed(db, order.id)) == sorted(said)


# A change to a confirmed order moves no status, so it is not in the table
# above: {kind: the email a buyer with an account gets if the WhatsApp fails}.
CHANGES = {
    "late": "late_email",
    "items_removed": "items_removed",
    "edited": "edited_email",
    "change_answered": "answered_email",
}


@pytest.mark.parametrize("account", [False, True], ids=["guest", "account"])
@pytest.mark.parametrize("kind", list(CHANGES))
def test_a_change_after_approval_is_one_whatsapp(db, order_messages_on, kind, account):  # noqa: F811
    order = _order(db, "confirmed", account)
    assert owe_update(db, order, kind) is True
    db.commit()
    assert owed(db, order.id) == [(kind, WA)]
    assert outbox.KINDS[kind].email_instead == CHANGES[kind]


@pytest.mark.parametrize(
    "over",
    [{"source": "owner"}, {"status": "pending"}, {"status": "handed"}],
    ids=lambda o: "-".join(o.values()),
)
def test_a_change_the_buyer_is_not_told_of(db, order_messages_on, over):  # noqa: F811
    order = _order(db, "confirmed", True)
    for field, value in over.items():
        setattr(order, field, value)
    assert owe_update(db, order, "edited") is False
    db.commit()
    assert owed(db, order.id) == []


def test_every_message_written_in_another_module_is_there():
    """_written_in imports at send time: a renamed writer would fail only then."""
    source = Path(outbox.__file__).read_text(encoding="utf-8")
    names = {"_HANDED": outbox._HANDED, "_UPDATE": outbox._UPDATE}
    targets = re.findall(r'_written_in\(\s*("?\w+"?),\s*"(\w+)"\s*\)', source)
    assert len(targets) == source.count("_written_in(") - 1  # less the def
    for module, function in targets:
        where = names.get(module) or module.strip('"')
        assert callable(getattr(import_module(f"app.services.{where}"), function))


@pytest.mark.parametrize("account", [False, True], ids=["guest", "account"])
def test_a_new_order_owes_the_business_twice_and_the_buyer_once(db, account):
    order = _order(db, "pending", account)
    record_created(db, order, Actor("customer"))
    db.commit()
    business = {
        ("new_order", WA),
        ("new_order", MAIL),
        ("business_reminder", WA),
        ("business_reminder", MAIL),
    }
    assert sorted(owed(db, order.id)) == sorted(
        business | {("received", MAIL if account else WA)}
    )


@pytest.mark.parametrize("src", ["pending", "change_proposed", "confirmed", "ready"])
def test_an_account_deletion_cancel_tells_the_business_not_the_buyer(db, src):
    order = _order(db, src, True)
    apply_transition(
        db, order, "cancelled", Actor("system"), outbox.ACCOUNT_DELETED_NOTE
    )
    db.commit()
    assert sorted(owed(db, order.id)) == [("buyer_cancelled", MAIL)]
