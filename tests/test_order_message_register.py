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
from app.services import product_order_whatsapp_buttons
from app.services.product_order_customer_messages import _render
from app.services.product_order_news import (
    _ANSWER_BOUND,
    _SLOT_BOUND,
    _TELLS_OF,
    business_news,
    still_relevant,
)
from app.services.product_order_state import TERMINAL_STATUSES, TRANSITIONS
from app.utils.clock import ISRAEL_TZ, utc_now
from tests._test_order_messages__common import order_messages_on  # noqa: F401
from tests.conftest import make_user
from tests.order_message_register import (
    BY_HAND,
    JOB_STEPS,
    MESSAGES,
    NOT_URGENT,
    ON_ITS_WAY,
    OUTSIDE,
    OWED_ON,
    QUESTIONS,
    ROUTES,
    SHOPIFY,
    STILL_TRUE,
    TOO_LATE,
    URGENT,
    WAITING,
    WRITERS,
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
    assert set(TRANSITIONS) == set(PRODUCT_ORDER_STATUSES)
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


APP = STARTUP.parent


def _calls(tree):
    """(name, call) of every call in a file, `module.name(...)` included."""
    for node in ast.walk(tree):
        if isinstance(node, ast.Call):
            yield getattr(node.func, "id", getattr(node.func, "attr", "")), node


def _strings(node):
    return {
        n.value
        for n in ast.walk(node)
        if isinstance(n, ast.Constant) and isinstance(n.value, str)
    }


def _files():
    """By name. A route file and its service may share one: both are read."""
    found: dict[str, ast.Module] = {}
    for path in _paths():
        tree = ast.parse(path.read_text(encoding="utf-8"))
        found.setdefault(path.stem, ast.Module([], [])).body.extend(tree.body)
    return found


def _paths():
    return [*(APP / "services").glob("*.py"), *(APP / "routers").glob("*.py")]


def _channels(node, function):
    """The channels of one `_owe` call; a variable is read where it is set."""
    if isinstance(node, ast.Tuple):
        return set().union(*(_channels(one, function) for one in node.elts))
    if isinstance(node, ast.Call):  # the switch decides: read what it says now
        return set(getattr(outbox, node.func.id)())
    if not isinstance(node, ast.Name):
        return _strings(node)
    found = set()
    for line in ast.walk(function):
        targets = getattr(line, "targets", [getattr(line, "target", None)])
        if isinstance(line, ast.Assign | ast.AnnAssign) and any(
            isinstance(t, ast.Name) and t.id == node.id for t in targets
        ):
            found |= {c for c in _strings(line.value) if c in ("whatsapp", "email")}
    return found


def _insert_values():
    """The channel owe_items_removed writes."""
    tree = _files()["product_order_items_removed_email"]
    (values,) = [call for name, call in _calls(tree) if name == "values"]
    return next(k.value for k in values.keywords if k.arg == "channel")


def _asked_of_owe_update():
    """The kinds every caller of owe_update(db, order, kind, …) names."""
    kinds = set()
    for tree in _files().values():
        for name, call in _calls(tree):
            if name == "owe_update":
                assert isinstance(call.args[2], ast.Constant), ast.unparse(call)
                kinds.add(call.args[2].value)
    return kinds


def _owed_on():
    """kind -> channels, from every `_owe(db, order, kind, channels, when)`."""
    owed: dict[str, set[str]] = {}
    # Written with its own insert, because a second one is owed again.
    owed["items_removed"] = _strings(_insert_values())
    for tree in _files().values():
        for function in ast.walk(tree):
            if not isinstance(function, ast.FunctionDef):
                continue
            for name, call in _calls(function):
                if name != "_owe":
                    continue
                kind, channels = call.args[2], call.args[3]
                if isinstance(kind, ast.Constant):
                    kinds = {kind.value}
                elif kind.id == "news":
                    kinds = {
                        business_news(a, b) for a, to in TRANSITIONS.items() for b in to
                    } - {None}
                elif kind.id == "kind":  # whatever asks owe_update to tell her
                    assert function.name == "owe_update", ast.unparse(call)
                    kinds = _asked_of_owe_update()
                else:  # _owe_instead: the email a WhatsApp falls back to
                    assert kind.id == "email_kind", ast.dump(kind)
                    kinds = {k.email_instead for k in outbox.KINDS.values()} - {None}
                    channels = ast.Constant("instead")
                for one in kinds:
                    on = _channels(channels, function)
                    assert on, f"{one}: cannot read {ast.unparse(channels)}"
                    owed.setdefault(one, set()).update(on)
    return owed


def test_the_channels_on_the_list_are_the_ones_the_code_owes():
    assert _owed_on() == {kind: set(on) for kind, on in OWED_ON.items()}
    assert set(OWED_ON) == set(outbox.KINDS)


def test_every_channel_a_message_goes_out_on_is_read_too():
    read = {(m.kind, m.channel) for m in MESSAGES.values()}
    owed = {
        (kind, "email" if channel == "instead" else channel)
        for kind, on in OWED_ON.items()
        for channel in on
    }
    assert read == owed


@pytest.mark.parametrize("kind", sorted(URGENT))
def test_an_urgent_message_goes_by_whatsapp(kind):
    by_whatsapp = "whatsapp" in OWED_ON[kind]
    assert by_whatsapp != isinstance(URGENT[kind], Gap), (
        f"{kind}: goes by WhatsApp is {by_whatsapp}, and the list says "
        f"{URGENT[kind]!r}. A closed gap comes off the list."
    )


# Moves an order, owes a message, or writes the row of one with its own insert.
_MOVES = {"apply_transition", "reopen_no_show", "record_created", "ProductOrderEvent"}
_OWES = {"_owe", "owe_items_removed", "owe_no_show", "owe_buyer_thanks"}
_OWES |= {"owe_buyer_cant_come", "owe_update", "owe_handed", "pg_insert"}


def test_every_file_that_changes_an_order_is_on_the_list():
    found = set()
    for name, tree in _files().items():
        called = {call for call, _ in _calls(tree)}
        about = "ProductOrderNotification" in ast.dump(tree)
        if called & (_MOVES | _OWES - {"pg_insert"}) or (
            about and "pg_insert" in called
        ):
            found.add(name)
    # The extra copies and their list: `staff copies` in BY_HAND.
    assert found - {"order_destination_outbox"} == set(WRITERS)


def test_every_message_about_orders_outside_the_outbox_is_on_the_list():
    found = set()
    for name, tree in _files().items():
        imported = {
            word
            for node in ast.walk(tree)
            if isinstance(node, ast.ImportFrom)
            for word in (node.module or "", *(a.name for a in node.names))
        }
        about = any("product_order" in w or "ProductOrder" in w for w in imported)
        sends = {"enqueue_email", "send_email", "send_text", "send_template"}
        if about and sends & {call for call, _ in _calls(tree)}:
            found.add(name)
    assert found == set(OUTSIDE)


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
    if facts.pop("parcel", False):
        over["fulfilment"] = "shipping"
    if facts.pop("removed", False):
        over["removed_items"] = [
            {"name": "עוגה", "qty": 1, "price_unit": None, "variant_name": None}
        ]
    if facts.pop("asked", False):
        asked = start + timedelta(days=1)
        over["change_asked_at"] = utc_now()
        over["asked_slot_start"] = asked
        over["asked_slot_end"] = asked + timedelta(hours=1)
    if facts.pop("answered", False):
        over["change_answer"] = "accepted"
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
        # «לא מסתדר לי» is what buyer_cant_come is about; it stops day_of.
        arrival_cant_at=NOW if kind == "buyer_cant_come" else None,
        thanked_at=NOW,
        # What each of these messages tells of (product_order_news._TELLS_OF).
        change_asked_at=NOW,
        change_answer="accepted",
        late_from_start=NOW,
        fulfilment="pickup",
        removed_items=[{"name": "חלה", "qty": 1}],
    )
    vars(order).update(over)
    # The question here is the order; the switch has a test of its own
    # (test_order_whatsapp_buttons.py).
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(
            product_order_whatsapp_buttons, "change_reminder_on", lambda: True
        )
        return still_relevant(SimpleNamespace(kind=kind, channel=channel), order, NOW)


@pytest.mark.parametrize("channel", ["whatsapp", "email"])
@pytest.mark.parametrize("kind", sorted(outbox.KINDS))
def test_a_message_goes_out_only_while_it_is_true(kind, channel):
    true_in = STILL_TRUE[kind]
    expected = PRODUCT_ORDER_STATUSES if isinstance(true_in, str) else true_in
    sent_in = [s for s in PRODUCT_ORDER_STATUSES if _still_sent(kind, channel, s)]
    assert sorted(sent_in) == sorted(expected)


@pytest.mark.parametrize("kind", sorted(outbox.KINDS))
def test_a_change_is_still_news_while_the_order_is_on_its_way(kind):
    at_pickup = _still_sent(kind, "email", "handed")
    on_its_way = _still_sent(kind, "email", "handed", fulfilment="shipping")
    assert on_its_way == (at_pickup or kind in ON_ITS_WAY)


@pytest.mark.parametrize("kind", sorted(_TELLS_OF))
def test_a_message_goes_only_while_what_it_tells_of_stands(kind):
    assert _still_sent(kind, "email", "confirmed")
    assert not _still_sent(kind, "email", "confirmed", **{_TELLS_OF[kind]: None})


def test_a_product_that_was_put_back_is_not_news():
    assert not _still_sent("items_removed", "email", "confirmed", removed_items=[])


@pytest.mark.parametrize("kind", sorted(TOO_LATE))
def test_a_message_that_names_a_time_is_dropped_once_it_passed(kind):
    status = STILL_TRUE[kind][0]
    passed = {TOO_LATE[kind]: NOW - timedelta(minutes=1)}
    assert _still_sent(kind, "whatsapp", status)
    assert not _still_sent(kind, "whatsapp", status, **passed)


def test_every_message_bound_to_a_time_is_on_the_list():
    assert set(TOO_LATE) == {*_SLOT_BOUND, *_ANSWER_BOUND, "day_before"}


def test_the_business_does_not_hear_what_the_buyer_took_back():
    assert _still_sent("buyer_cant_come", "email", "confirmed")
    assert not _still_sent(
        "buyer_cant_come", "email", "confirmed", arrival_cant_at=None
    )


CELLS = [(name, question) for name in MESSAGES for question in QUESTIONS]


def test_every_message_answers_every_question():
    for name, message in MESSAGES.items():
        assert set(message.says) == set(QUESTIONS), name


@pytest.mark.parametrize("name", sorted(MESSAGES))
def test_the_message_says_what_the_list_says(
    db,
    monkeypatch,
    name,
    order_messages_on,  # noqa: F811
):
    message = MESSAGES[name]
    text = _text(db, monkeypatch, message)
    wrong = []
    for question, answer in message.says.items():
        if isinstance(answer, str) and answer not in text:
            wrong.append(f"{question}: \"{answer}\" is not in the message")
        if isinstance(answer, Gap) and answer.words in text:
            wrong.append(f"{question}: the gap is closed, take it off the list")
    assert not wrong, f"{name}\n" + "\n".join(wrong) + f"\n---\n{text}"


def test_a_kind_named_on_the_list_exists():
    named = {k for r in ROUTES.values() if isinstance(r, Says) for k in r.kinds}
    named |= {k for k in SHOPIFY.values() if isinstance(k, str)}
    assert named <= set(outbox.KINDS)


def test_a_gap_that_names_a_message_is_still_open():
    """Words of a Gap that is a message to add: once it is there, the row says
    so. BY_HAND has no such check (see the top of the list)."""
    waits = [a for _who, *rest in WAITING.values() for a in rest]
    rows = [*ROUTES.values(), *waits, *SHOPIFY.values()]
    closed = [a.words for a in rows if isinstance(a, Gap) and a.words in outbox.KINDS]
    assert closed == []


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
    rows = [a for m in MESSAGES.values() for a in m.says.values()]
    rows += [*ROUTES.values(), *SHOPIFY.values(), *BY_HAND.values()]
    rows += [a for _who, *rest in WAITING.values() for a in rest]
    assert all(a.why.strip() for a in rows if isinstance(a, No))
    assert all(why.strip() for why in (*JOB_STEPS.values(), *OUTSIDE.values()))
    # An empty answer would be «found» in every message.
    assert all(a.strip() for a in rows if isinstance(a, str))
    # `pytest -s -k say_why` prints the line to report: how many of how many.
    print(f"\n{total - len(gaps)} of {total} answered; missing:")
    for where, why in gaps:
        print(f"  {where}: {why}")
