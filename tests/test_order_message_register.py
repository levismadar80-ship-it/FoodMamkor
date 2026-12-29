"""
Module:   test_order_message_register
Purpose:  Checks order_message_register.py, the one list of what can happen to
          an order, against the code. Nothing can be added to orders (a route, a
          job step, a kind of message, a status that waits) without a line that
          says who hears of it, and every message is composed for real and read
          for the words that answer each question.
Related:  test_order_message_matrix.py (every status move: exactly which
          messages), order_message_register.py (the list, and how to add to it)
History:  MEH-4467 (creation; Sapir 29/12/2026: «תתקן הכל מהשורש»)
"""

import ast
from datetime import datetime, time, timedelta
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.routing import APIRoute

from app import pricing
from app.main import app
from app.models.product_orders import (
    PRODUCT_ORDER_NOTICE_KINDS,
    PRODUCT_ORDER_STATUSES,
    ProductOrderEvent,
    ProductOrderItem,
    ProductOrderNotification,
)
from app.services import product_order_outbox as outbox
from app.services.product_order_customer_messages import _render
from app.services.product_order_news import still_relevant
from app.services.product_order_state import TERMINAL_STATUSES, TRANSITIONS
from app.utils.clock import ISRAEL_TZ, utc_now
from tests.conftest import make_user
from tests.order_message_register import (
    BY_HAND,
    JOB_STEPS,
    MESSAGES,
    NOT_URGENT,
    QUESTIONS,
    ROUTES,
    SHOPIFY,
    STILL_TRUE,
    TOO_LATE,
    URGENT,
    WAITING,
    Gap,
    No,
    Says,
)
from tests.test_meh3263_order_route import Shop
from tests.test_meh3296_order_notifications import Wire, due_order

STARTUP = Path(__file__).resolve().parents[1] / "backend/app/startup.py"
WRITES = {"POST", "PUT", "PATCH", "DELETE"}


def _order_routes():
    """Every route that writes and whose code lives with the orders."""
    found = set()

    def walk(routes):
        # The app holds each router whole; its routes are one level down.
        for route in routes:
            if hasattr(route, "original_router"):
                yield from walk(route.original_router.routes)
            elif isinstance(route, APIRoute):
                yield route

    for route in walk(app.routes):
        module, path = route.endpoint.__module__, route.path
        if "rescue" in path or path.startswith("/upload"):
            continue
        if "order" not in module.rsplit(".", 1)[-1] and "product-orders" not in path:
            continue
        found |= {f"{verb} {path}" for verb in route.methods & WRITES}
    return found


def test_every_route_that_writes_about_an_order_says_who_hears():
    assert sorted(ROUTES) == sorted(_order_routes())


def test_every_step_of_the_order_job_is_on_the_list():
    tree = ast.parse(STARTUP.read_text(encoding="utf-8"))
    job = next(
        node
        for node in tree.body
        if isinstance(node, ast.FunctionDef) and node.name == "_run_product_order_jobs"
    )
    imported = {
        alias.name
        for node in ast.walk(job)
        if isinstance(node, ast.ImportFrom)
        for alias in node.names
    }
    assert sorted(imported - {"SessionLocal", "scheduled_job"}) == sorted(JOB_STEPS)


def test_every_status_an_order_can_wait_in_says_what_happens_with_no_answer():
    assert set(WAITING) == set(TRANSITIONS) - set(TERMINAL_STATUSES)
    for status, (_who, reminder, end) in WAITING.items():
        if isinstance(reminder, str):
            assert reminder in outbox.KINDS
        if isinstance(end, str):
            assert end in TRANSITIONS[status]


def test_every_kind_of_message_is_read_and_has_an_urgency():
    kinds = set(PRODUCT_ORDER_NOTICE_KINDS)
    assert set(outbox.KINDS) == kinds
    assert {m.kind for m in MESSAGES.values()} == kinds
    assert set(URGENT) | set(NOT_URGENT) == kinds
    assert not set(URGENT) & set(NOT_URGENT)


@pytest.mark.parametrize("kind", sorted(URGENT))
def test_an_urgent_message_goes_by_whatsapp(kind):
    row = outbox.KINDS[kind]
    by_whatsapp = row.buyer_whatsapp is not None or (
        row.to_business is not None and kind not in _BUSINESS_BY_EMAIL_ALONE
    )
    assert by_whatsapp != isinstance(URGENT[kind], Gap), (
        f"{kind}: goes by WhatsApp is {by_whatsapp}, and the list says "
        f"{URGENT[kind]!r}. A closed gap comes off the list."
    )


# What on_status and the rest owe the business by email alone, read from the
# source: the channels tuple of every _owe call.
def _owed_channels():
    source = Path(outbox.__file__).read_text(encoding="utf-8")
    owed: dict[str, set[str]] = {}
    for node in ast.walk(ast.parse(source)):
        if not (isinstance(node, ast.Call) and getattr(node.func, "id", "") == "_owe"):
            continue
        kind, channels = node.args[2], node.args[3]
        if isinstance(kind, ast.Constant) and isinstance(channels, ast.Tuple):
            names = {c.value for c in channels.elts if isinstance(c, ast.Constant)}
            owed.setdefault(kind.value, set()).update(names)
    return owed


_OWED = _owed_channels()
_BUSINESS_BY_EMAIL_ALONE = {
    kind
    for kind, row in outbox.KINDS.items()
    if row.to_business is not None and _OWED.get(kind, {"email"}) == {"email"}
} - {"new_order", "business_reminder"}  # their channels are a variable


def _text(db, monkeypatch, message):
    """The message as its reader gets it."""
    wire = Wire(monkeypatch)
    monkeypatch.setattr(pricing, "BUYER_REPORTS_OPEN", True)
    shop = Shop(db)
    shop.producer.phone = "0501234567"
    if message.prepay:
        shop.producer.payment_info = {
            "methods": ["bit"],
            "timing": "advance",
            "note": None,
            "link": "https://www.bitpay.co.il/app/me/ABCDEF",
        }
    buyer = make_user(db, email=f"register-{utc_now().timestamp()}@example.com")
    buyer.email_verified = True
    day = (utc_now() + timedelta(days=3)).astimezone(ISRAEL_TZ).date()
    start = datetime.combine(day, time(12), ISRAEL_TZ)
    facts = dict(message.order)
    over = {"expires_at": utc_now() + timedelta(hours=20)}
    if facts.pop("confirmed", False):
        over["confirmed_at"] = utc_now()
    if facts.pop("handed", False):
        over["handed_at"] = utc_now()
    if facts.pop("late", False):
        over["late_from_start"] = start
        over["handover_start"] = start + timedelta(minutes=30)
        over["handover_end"] = start + timedelta(hours=1, minutes=30)
    assert not facts, f"unknown order facts: {facts}"
    order = due_order(
        db,
        shop,
        message.status,
        user_id=buyer.id,
        slot_start=start,
        slot_end=start + timedelta(hours=1),
        **over,
    )
    db.add(
        ProductOrderItem(order_id=order.id, name="חלה", qty=2, unit_price_agorot=2800)
    )
    _log(db, order, message)
    db.commit()
    row = ProductOrderNotification(
        order_id=order.id, kind=message.kind, channel=message.channel
    )
    sent = outbox._compose(db, row, order, shop.producer, utc_now())
    assert not isinstance(sent, str), f"nothing is sent: {sent}"
    sent.send()
    if message.channel == "whatsapp":
        return _render(wire.wa[0][1])
    return f"{wire.mail[0][1]}\n{wire.mail[0][2]}"


def _log(db, order, message):
    if message.actor:
        db.add(
            ProductOrderEvent(
                order_id=order.id,
                from_status=message.came_from,
                to_status=message.status,
                actor=message.actor,
            )
        )


# Midday, so «today» and «two hours from now» are one Israeli day.
NOW = datetime(2030, 1, 7, 10, tzinfo=ISRAEL_TZ)


def _still_sent(kind, channel, status, **over):
    """Would the row go out now, for an order in `status`?"""
    order = SimpleNamespace(
        status=status,
        slot_start=NOW + timedelta(hours=2),
        slot_end=NOW + timedelta(hours=3),
        handover_start=None,
        handover_end=None,
        expires_at=NOW + timedelta(hours=1),
        arrival_asked_at=NOW - timedelta(days=1),
        arrival_confirmed_at=None,
        arrival_cant_at=None,
        thanked_at=NOW,
    )
    vars(order).update(over)
    return still_relevant(SimpleNamespace(kind=kind, channel=channel), order, NOW)


@pytest.mark.parametrize("channel", ["whatsapp", "email"])
@pytest.mark.parametrize("kind", sorted(outbox.KINDS))
def test_a_message_goes_out_only_while_it_is_true(kind, channel):
    true_in = STILL_TRUE[kind]
    expected = PRODUCT_ORDER_STATUSES if isinstance(true_in, str) else true_in
    sent_in = [s for s in PRODUCT_ORDER_STATUSES if _still_sent(kind, channel, s)]
    assert sorted(sent_in) == sorted(expected)


@pytest.mark.parametrize("kind", sorted(TOO_LATE))
def test_a_message_that_names_a_time_is_dropped_once_it_passed(kind):
    status = STILL_TRUE[kind][0]
    passed = {TOO_LATE[kind]: NOW - timedelta(minutes=1)}
    assert _still_sent(kind, "whatsapp", status)
    assert not _still_sent(kind, "whatsapp", status, **passed)


CELLS = [(name, question) for name in MESSAGES for question in QUESTIONS]


def test_every_message_answers_every_question():
    for name, message in MESSAGES.items():
        assert set(message.says) == set(QUESTIONS), name


@pytest.mark.parametrize("name", sorted(MESSAGES))
def test_the_message_says_what_the_list_says(db, monkeypatch, name):
    message = MESSAGES[name]
    text = _text(db, monkeypatch, message)
    wrong = []
    for question, answer in message.says.items():
        if isinstance(answer, str) and answer not in text:
            wrong.append(f"{question}: «{answer}» is not in the message")
        if isinstance(answer, Gap) and answer.words in text:
            wrong.append(f"{question}: the gap is closed, take it off the list")
    assert not wrong, f"{name}\n" + "\n".join(wrong) + f"\n---\n{text}"


def test_a_kind_named_on_the_list_exists():
    named = {k for r in ROUTES.values() if isinstance(r, Says) for k in r.kinds}
    named |= {k for k in SHOPIFY.values() if isinstance(k, str)}
    assert named <= set(outbox.KINDS)


def open_gaps():
    """(where, why) of everything the list says is missing."""
    cells = [
        *((f"{n}: {q}", MESSAGES[n].says[q]) for n, q in CELLS),
        *ROUTES.items(),
        *((f"no answer in {s}: reminder", w[1]) for s, w in WAITING.items()),
        *((f"no answer in {s}: the end", w[2]) for s, w in WAITING.items()),
        *((f"by WhatsApp: {k}", v) for k, v in URGENT.items()),
        *((f"Shopify: {k}", v) for k, v in SHOPIFY.items()),
        *BY_HAND.items(),
    ]
    return len(cells), [(where, a.why) for where, a in cells if isinstance(a, Gap)]


def test_a_gap_and_a_no_say_why():
    total, gaps = open_gaps()
    assert all(why.strip() for _, why in gaps)
    noes = [a for m in MESSAGES.values() for a in m.says.values() if isinstance(a, No)]
    assert all(a.why.strip() for a in noes)
    # `pytest -s -k say_why` prints the line to report: how many of how many.
    print(f"\n{total - len(gaps)} of {total} answered; missing:")
    for where, why in gaps:
        print(f"  {where}: {why}")
