"""One status move, every door that can make it: the same answer, the same
stored status, the same row lock, the same people told.

A business, its AI assistant (the owner MCP), the admin and a bulk button reach
one move by different routes, and a rule one route had was missing from another
(PR #4250, PR #4487). The tables here are written by hand from
docs/STATE_MACHINES.md, and every door is held to them from EVERY status. The
last part reads the code, so a new writer of these statuses must join a table.

Held elsewhere and not repeated: the order table and its messages at the service
(both imported below); the gates of approving, un-pausing, publishing with
consent and accepting an invite (test_admin_approval_transitions,
test_meh2945_unpause_gate, test_producer_draft_preview, test_producer_owner_invite);
an admin's decision on a workshop, which has one door each
(test_admin_decision_from_old_list, test_experiences).
"""

# ruff: noqa: F811 — fixtures reused from other test modules are injected by name.

import ast
import re
from datetime import datetime, time, timedelta
from pathlib import Path

import bcrypt
import pytest
from sqlalchemy import event as sql_event

from app.database import engine
from app.models.email_outbox import EmailOutbox
from app.models.models import (
    Event,
    Experience,
    GroupBuy,
    GroupBuyCommit,
    Producer,
    Registration,
    RescueOffer,
    RescueOrder,
)
from app.models.product_orders import PRODUCT_ORDER_STATUSES, ProductOrder
from app.rate_limit import limiter
from app.services import email as email_module
from app.services.rescue_schedule import save_routine
from app.utils.clock import ISRAEL_TZ, israel_today, utc_now
from conftest import auth_header, make_submit_ready_producer, make_user
from _test_experiences__common import _mock_moderation
from _test_group_buys_api__common import _make_group_buy
from _test_meh3263_order_route__common import Shop, flag_on, stored_order  # noqa: F401
from test_meh3218_product_orders import ALLOWED
from test_meh3227_delist_cascade import _admin, _event, _experience, _signup
from test_meh3296_order_notifications import owed
from test_meh3703_rescue_schedule import _routine
from test_meh4461_staff_hand_over import _staff
from test_order_message_matrix import EXPECTED as OWED
from test_owner_mcp_oauth import _call, _connect
from test_owner_mcp_rescue import _reserve
from test_rescue import _seed_offer, rescue_on  # noqa: F401
from test_rescue import shop as bag_shop  # noqa: F401
from tests import test_meh2109_customer_order_tools as buyer_mcp

REFUSED = {400, 403, 404, 409}


@pytest.fixture(autouse=True)
def _quick(monkeypatch):
    """Each door is tried once per status, more often than one person may; and
    nobody here signs in with a password, so none is really hashed."""
    monkeypatch.setattr(limiter, "enabled", False)
    monkeypatch.setattr(bcrypt, "hashpw", lambda *_: b"unused")


@pytest.fixture
def mails(monkeypatch):
    """Every email that would leave, as (kind, address), whichever module sent it."""
    out: list[tuple] = []

    def deliver(to, *_args, kind=None, **_kw):
        out.append((kind or _args[5], to))
        return "sent"

    monkeypatch.setattr(email_module, "_deliver", deliver)
    return out


@pytest.fixture
def made():
    """made(table, ok): the door's answer, unless it moved the row without
    locking it first (two people pressing at once would both go through)."""
    statements: list[str] = []

    def note(_conn, _cursor, statement, *_rest):
        statements.append(statement)

    def verdict(table, ok):
        lock = re.compile(rf"FROM {table}\b.*FOR (NO KEY )?UPDATE", re.S)
        locked = any(lock.search(s) for s in statements)
        statements.clear()
        return ok if locked or not ok else "made with no row lock"

    sql_event.listen(engine, "before_cursor_execute", note)
    yield verdict
    sql_event.remove(engine, "before_cursor_execute", note)


def _http(response) -> bool:
    assert response.status_code < 300 or response.status_code in REFUSED, (
        response.status_code,
        response.text,
    )
    return response.status_code < 300


def _tool(client, token, name, args, call=_call) -> bool:
    """An assistant's move: the preview, then her yes. False: refused at either."""
    first = call(client, token, name, args).json()["result"]
    if first["isError"]:
        return False
    yes = {
        "confirm": True,
        "confirm_token": first["structuredContent"]["confirm_token"],
    }
    return not call(client, token, name, {**args, **yes}).json()["result"]["isError"]


def _status(db, model, row_id):
    db.expire_all()
    return db.get(model, row_id).status


def _owner_token(client, db, owner):
    owner.email_verified = True
    db.commit()
    return _connect(client, owner)[1]["access_token"]


# --- group buy ----------------------------------------------------------------

GROUP_BUY = ("open", "funded", "fulfilled", "cancelled")
GROUP_BUY_MOVES = {
    ("open", "cancelled"),
    ("funded", "fulfilled"),
    ("funded", "cancelled"),
}


@pytest.mark.parametrize("door", ["owner", "admin", "owner's assistant"])
def test_group_buy(client, db, mails, made, door):
    shop = Shop(db)
    token = _owner_token(client, db, shop.owner)
    admin = auth_header(_admin(db))
    joined = [make_user(db, email=f"joiner{i}@example.com") for i in range(2)]

    def press(gb, to):
        if door == "owner":
            body = {"status": to}
            return _http(
                client.patch(
                    f"/group-buys/{gb}/status", json=body, headers=shop.headers
                )
            )
        if door == "admin":
            return _http(
                client.patch(
                    f"/admin/group-buys/{gb}/status?status={to}", headers=admin
                )
            )
        return _tool(
            client, token, "set_group_buy_status", {"group_buy_id": gb, "status": to}
        )

    got, want = {}, {}
    for src in GROUP_BUY:
        for to in GROUP_BUY:
            gb = _make_group_buy(db, shop.producer, status=src)
            for user in joined:
                db.add(GroupBuyCommit(group_buy_id=gb.id, user_id=user.id, quantity=1))
            db.commit()
            mails.clear()
            ok = made("group_buys", press(str(gb.id), to))
            got[src, to] = (
                ok,
                _status(db, GroupBuy, gb.id),
                sorted(to for _, to in mails),
            )
            allowed = (src, to) in GROUP_BUY_MOVES
            told = (
                sorted(u.email for u in joined) if allowed and to == "cancelled" else []
            )
            want[src, to] = (allowed, to if allowed else src, told)
    assert got == want


# --- on-site order ------------------------------------------------------------

_PROPOSAL = {"total_agorot": 6000, "note": "המחיר עלה השבוע"}
# (where it moves to, who moves it, how): every way to ask for that move.
ORDER_DOORS = [
    tuple(line.split())
    for line in """
    confirmed        business  /confirm
    confirmed        business  bulk:confirm
    confirmed        business  tool:confirm_order
    ready            business  /ready
    ready            business  bulk:ready
    declined         business  /decline
    declined         business  tool:decline_order
    change_proposed  business  /propose-change
    change_proposed  business  tool:propose_order_change
    handed           business  /handed
    no_show          business  /no-show
    cancelled        business  /cancel
    cancelled        customer  /cancel
    cancelled        customer  tool:cancel_my_order
    confirmed        customer  /accept-change
    confirmed        customer  tool:accept_order_change
    """.strip().splitlines()
]


@pytest.mark.parametrize(("to", "who", "how"), ORDER_DOORS, ids="-".join)
def test_order(client, db, flag_on, monkeypatch, made, to, who, how):
    monkeypatch.setenv("MCP_CUSTOMER_ENABLED", "1")
    shop, buyer = Shop(db), make_user(db, email="buyer@example.com")
    kind, _, name = how.rpartition(":")
    args = _PROPOSAL if to == "change_proposed" else {}
    if kind == "tool" and who == "business":
        token, call = _owner_token(client, db, shop.owner), _call
    elif kind == "tool":
        token, call = buyer_mcp._connect(client, buyer), buyer_mcp._call

    def door(order_id):
        ref = {"order_id": order_id}
        if kind == "tool":
            return _tool(client, token, name, {**ref, **args}, call)
        if kind == "bulk":
            body = {"action": name, "order_ids": [order_id]}
            r = client.post(f"{mine}/bulk", json=body, headers=shop.headers)
            return _http(r) and r.json()["skipped"] == 0
        if who == "customer":
            url = f"/product-orders/status{how}"
            return _http(client.post(url, json=ref, headers=auth_header(buyer)))
        return _http(
            client.post(f"{mine}/{order_id}{how}", json=args, headers=shop.headers)
        )

    mine = "/producers/me/product-orders"
    # Noon, three days out: «confirmed» then owes both reminders, as OWED lists.
    noon = datetime.combine(israel_today() + timedelta(days=3), time(12), ISRAEL_TZ)
    start = utc_now() - timedelta(hours=3) if to == "no_show" else noon
    got, want = {}, {}
    for src in PRODUCT_ORDER_STATUSES:
        total = 5000 if src == "change_proposed" else None
        slot = {"slot_start": start, "slot_end": start + timedelta(hours=1)}
        order = stored_order(
            db, shop, src, user_id=buyer.id, proposed_total_agorot=total, **slot
        )
        ok = made("product_orders", door(str(order.id)))
        got[src] = (ok, _status(db, ProductOrder, order.id), owed(db, order.id))
        allowed = who in ALLOWED.get((src, to), ())
        guest, account = OWED[src, to, who] if allowed else (set(), set())
        want[src] = (allowed, to if allowed else src, sorted(guest | account))
    assert got == want


# --- surprise bags ------------------------------------------------------------


def _ended():
    """A pickup window that is over."""
    now = utc_now()
    return {
        "pickup_start": now - timedelta(hours=2),
        "pickup_end": now - timedelta(minutes=1),
    }


@pytest.mark.parametrize(
    "door", ["owner", "admin", "owner's assistant", "skip the day"]
)
def test_bag_offer_cancel(client, db, bag_shop, rescue_on, mails, made, door):
    place, owner = bag_shop["location"], auth_header(bag_shop["owner"])
    token = _owner_token(client, db, bag_shop["owner"])
    admin = auth_header(_admin(db))
    save_routine(place, _routine(), israel_today())
    db.commit()

    def press(offer_id):
        if door == "owner's assistant":
            return _tool(client, token, "cancel_rescue_bag", {"bag_id": offer_id})
        if door == "skip the day":
            url = f"/producers/me/rescue/locations/{place.id}/schedule/skips/{israel_today()}"
            _http(client.put(f"{url}?cancel_reserved=true", headers=owner))
            return None  # a day with no bag to cancel is skipped, not refused
        who = admin if door == "admin" else owner
        return _http(client.post(f"/rescue/offers/{offer_id}/cancel", headers=who))

    cases = {"active": {}, "cancelled": {"status": "cancelled"}, "ended": _ended()}
    got, want = {}, {}
    for case, over in cases.items():
        offer = _seed_offer(db, place, **over)
        buyer = f"{case}-buyer@example.com"
        _reserve(
            db, offer, buyer, status="cancelled" if case == "cancelled" else "reserved"
        )
        mails.clear()
        ok = made("rescue_offers", press(str(offer.id)))
        order = db.query(RescueOrder).filter_by(offer_id=offer.id).one()
        after = (_status(db, RescueOffer, offer.id), _status(db, RescueOrder, order.id))
        got[case] = (ok, after, [to for _, to in mails])
        moved = case == "active"
        want[case] = (
            None if door == "skip the day" else moved,
            ("active", "reserved") if case == "ended" else ("cancelled", "cancelled"),
            [buyer] if moved else [],
        )
        db.delete(order)
        db.delete(db.get(RescueOffer, offer.id))  # one active bag a day
        db.commit()
    assert got == want


@pytest.mark.parametrize("who", ["owner", "admin", "staff", "buyer"])
def test_bag_order(client, db, bag_shop, rescue_on, made, who):
    """Reserved is the only status a bag's order leaves. Its staff hand over
    and nothing else (MEH-4461); only the buyer cancels one reservation."""
    may = {"staff": {"handed"}, "buyer": {"cancelled"}}.get(who, {"handed", "no_show"})
    users = {
        "owner": bag_shop["owner"],
        "admin": _admin(db),
        "staff": _staff(db, bag_shop["producer"].id, "bag-staff@example.com"),
        "buyer": make_user(db, email="bag-buyer@example.com"),
    }
    paths = {"handed": "handed", "no_show": "no-show", "cancelled": "cancel"}
    got, want = {}, {}
    for src in ("reserved", *paths):
        for to, path in paths.items():
            over = _ended() if to == "no_show" else {}
            offer = _seed_offer(db, bag_shop["location"], status="cancelled", **over)
            order = RescueOrder(
                offer_id=offer.id,
                user_id=users["buyer"].id,
                qty=1,
                pickup_code="4321",
                status=src,
            )
            db.add(order)
            db.commit()
            url = f"/rescue/orders/{order.id}/{path}"
            ok = made(
                "rescue_orders",
                _http(client.post(url, headers=auth_header(users[who]))),
            )
            got[src, to] = (ok, _status(db, RescueOrder, order.id))
            allowed = src == "reserved" and to in may
            want[src, to] = (allowed, to if allowed else src)
    assert got == want


# --- events and workshops -----------------------------------------------------

EDIT_DOORS = ["owner", "admin", "owner's assistant"]


def _editor(client, db, owner, door):
    """edit(item, change): change an event or a workshop through this door."""
    who = auth_header(_admin(db) if door == "admin" else owner)
    token = _owner_token(client, db, owner)

    def edit(item, change):
        event = isinstance(item, Event)
        if door == "owner's assistant":
            tool = "update_event" if event else "update_workshop"
            key = "event_id" if event else "workshop_id"
            return _tool(client, token, tool, {key: str(item.id), **change})
        url = f"/{'events' if event else 'experiences'}/{item.id}"
        if door == "admin":
            url, change = f"/admin{url}", {**change, "owner_consent": True}
        return _http(client.put(url, json=change, headers=who))

    return edit


@pytest.mark.parametrize("door", EDIT_DOORS)
@pytest.mark.parametrize("kind", ["event", "workshop"])
def test_event_and_workshop_on_off(client, db, mails, made, kind, door):
    shop = Shop(db)
    edit = _editor(client, db, shop.owner, door)
    got, want = {}, {}
    for src in (True, False):
        for to in (True, False):
            event = kind == "event"
            item = _event(db, shop.producer) if event else _experience(db, shop.owner)
            item.is_active = src
            guest = f"guest-{src}-{to}@example.com".lower()
            signup = _signup(db, item, guest)
            mails.clear()
            table = "events" if event else "experiences"
            ok = made(table, edit(item, {"is_active": to}))
            db.expire_all()
            # A workshop switched off or on is never sent back to review.
            state = "approved" if event else item.status
            after = _status(db, Registration, signup.id)
            got[src, to] = (ok, item.is_active, state, after, [to for _, to in mails])
            off = src and not to
            left = ("cancelled", [guest]) if off else ("registered", [])
            want[src, to] = (True, to, "approved", *left)
    assert got == want


WORKSHOP = ("pending", "approved", "changes_requested", "rejected")


@pytest.mark.parametrize("door", EDIT_DOORS)
@pytest.mark.parametrize("verdict", ["APPROVED", "FLAGGED"])
def test_workshop_text_edit(client, db, monkeypatch, mails, door, verdict):
    """New words are read again: only a page that was up, and that the model
    really approves, stays up. An admin's refusal is hers to lift (MEH-4150)."""
    _mock_moderation(monkeypatch, status=verdict)
    shop = Shop(db)
    edit = _editor(client, db, shop.owner, door)
    got, want = {}, {}
    for src in WORKSHOP:
        ex = _experience(db, shop.owner)
        ex.status = src
        db.commit()
        ok = edit(ex, {"title": "סדנת לחם מחמצת חדשה"})
        got[src] = (ok, _status(db, Experience, ex.id))
        stays = src == "approved" and verdict == "APPROVED"
        want[src] = (True, "approved" if stays else "pending")
    assert got == want
    assert mails == []


# --- business approval --------------------------------------------------------

BUSINESS = ("draft", "pending", "approved", "rejected", "inactive")
# door → {status it is pressed on: (status after, what the owner is told)}.
# A status that is not listed is refused, and nobody is told anything.
# The row lock is not asked for: an admin's decision reads and does not lock, on
# purpose (MEH-2007, MEH-2908; app/api_errors.py refuse_if_decided_since).
BUSINESS_DOORS = {
    # A page that is already on the site: a second press tells her nothing.
    "approve": {
        **dict.fromkeys(BUSINESS[1:], ("approved", ["producer_approved"])),
        "approved": ("approved", []),
    },
    "reject": dict.fromkeys(BUSINESS[1:], ("rejected", ["producer_rejected"])),
    # Un-pausing is not an approval: no «ברוכים הבאים» again (MEH-769), one line
    # that the page is back (MEH-4467).
    "toggle-status": {
        "approved": ("inactive", ["page_hidden"]),
        "inactive": ("approved", ["page_back"]),
    },
    "submit-for-review": {"draft": ("pending", ["submission_received"])},
    "request-review": {"pending": ("pending", []), "rejected": ("pending", ["submission_received"])},
}


@pytest.mark.parametrize("door", BUSINESS_DOORS)
def test_business_approval(client, db, mails, door):
    admin = auth_header(_admin(db))
    got, want = {}, {}
    for i, src in enumerate(BUSINESS):
        producer, owner = make_submit_ready_producer(db, status=src, name=f"Farm {i}")
        mails.clear()
        if door in ("submit-for-review", "request-review"):
            r = client.post(f"/producers/me/{door}", headers=auth_header(owner))
        else:
            r = client.post(f"/admin/producers/{producer.id}/{door}", headers=admin)
        ok = _http(r)
        after = _status(db, Producer, producer.id)
        queued = [
            k for (k,) in db.query(EmailOutbox.kind).filter_by(to_email=owner.email)
        ]
        got[src] = (
            ok,
            after,
            sorted([k for k, to in mails if to == owner.email] + queued),
        )
        status, told = BUSINESS_DOORS[door].get(src, (src, []))
        want[src] = (src in BUSINESS_DOORS[door], status, told)
    assert got == want


@pytest.mark.parametrize("door", ["pause", "reject", "block the owner"])
def test_leaving_the_site_tells_the_same_people(
    client, db, bag_shop, mails, flag_on, door
):
    """However a live business goes off the site, everyone waiting on it is
    told and nothing of theirs stays open."""
    producer, owner = bag_shop["producer"], bag_shop["owner"]
    offer = _seed_offer(db, bag_shop["location"])
    _reserve(db, offer, "bag@example.com")
    _signup(db, _event(db, producer), "event@example.com")
    _signup(db, _experience(db, owner), "workshop@example.com")
    group = _make_group_buy(db, producer, status="funded")
    joiner = make_user(db, email="group@example.com")
    db.add(GroupBuyCommit(group_buy_id=group.id, user_id=joiner.id, quantity=1))
    order = ProductOrder(
        producer_id=producer.id, customer_name="דנה לוי", customer_phone="972501234567",
        fulfilment="pickup", slot_start=utc_now() + timedelta(days=1),
        slot_end=utc_now() + timedelta(days=1, hours=1), estimated_total_agorot=5600,
    )  # fmt: skip
    db.add(order)
    db.commit()
    url = {
        "pause": f"/admin/producers/{producer.id}/toggle-status",
        "reject": f"/admin/producers/{producer.id}/reject",
        "block the owner": f"/admin/users/{owner.id}/block",
    }[door]
    assert _http(client.post(url, headers=auth_header(_admin(db))))
    assert _status(db, Producer, producer.id) == (
        "rejected" if door == "reject" else "inactive"
    )
    left_open = {
        model.__name__: status
        for model in (RescueOffer, RescueOrder, Registration, GroupBuy, ProductOrder)
        for (status,) in db.query(model.status)
        if status != "cancelled"
    }
    assert left_open == {}
    told = sorted(to for _, to in mails if to != owner.email)
    assert told == [
        f"{who}@example.com" for who in ("bag", "event", "group", "workshop")
    ]
    assert owed(db, order.id) == [("closed", "whatsapp")]


# --- no door outside the tables -----------------------------------------------

APP = Path(__file__).resolve().parents[1] / "backend" / "app"
COVERED = set(
    "Producer GroupBuy Event Experience RescueOffer RescueOrder ProductOrder".split()
)
_FIELD = r"(?:status|is_active)\b"
TABLE_NAMES = (
    "producers|group_buys|events|experiences|rescue_offers|rescue_orders|product_orders"
)

# Every function that writes a covered status, as "module.function".
IN_THE_TABLES = """
    group_buy_state.move event_writes.update_event_row
    experience_writes.update_experience_row experience_writes._moderate_again
    admin.toggle_producer_status admin_decisions.reject_producer
    booking_cancellations._cancel_live_bags booking_cancellations.hide_business
    content_publish.publish_experience
    producer_approval._apply_approval_state producer_me_review.request_producer_review
    producer_me_review.submit_for_review product_order_state.apply_transition
    rescue_writes.buyer_cancel rescue_writes.cancel_whole_offer rescue_writes.hand_over
    rescue_writes.record_no_show
""".split()
HELD_ELSEWHERE = {
    "admin_experiences.reject_experience": "test_admin_decision_from_old_list",
    "admin_experiences.request_changes": "test_admin_decision_from_old_list",
    "admin_draft_merge._status_after": "test_meh3865_draft_twin_merge",
    "product_order_state.reopen_no_show": "test_undo_no_show",
    "user_deletion.release_reserved_bags": "test_meh2871_state_combinations",
}
# Rows of another kind: billing, sign-ups, catalog links, social posts, a business's offer line,
# requests for a kashrut badge (test_two_decisions_at_once).
OTHER_ROWS = """
    admin_kashrut.approve_kashrut_request admin_kashrut.reject_kashrut_request
    ai_visibility_runner.running_run billing_ledger.void_reported billing_month.fill_statement
    billing_month.told billing_closing._forgive billing_objection.answer_objection
    billing_month.close_summaries billing_report.lower_statement billing_report.accept_open
    booking_cancellations._cancel_and_queue booking_cancellations._retire_past_signups
    catalog_connections.revoke_catalog_connection
    catalog_connections.run_catalog_connection catalog_daily._update_one oauth_server.__init__
    producer_me_writes._sync_active_offer signup_writes._signup_row social_publisher.close_stuck
""".split()


def _models_of(row: str, code: list[str], models: set[str]) -> set[str]:
    """The models named on the lines that define this local name."""
    defined = [ln for ln in code if re.search(rf"\b{row}\b[^=(]*(?:: | = | in )", ln)]
    return set(re.findall(r"\w+", " ".join(defined))) & models


def _status_writers(app: Path) -> set[str]:
    """Every function that writes a covered status: an attribute, a setattr, a
    query's .update() / .values(), or SQL. A new row is not a move. A business's
    setattr loops copy page fields; its status there is refused
    (test_admin_approval_transitions), so only a literal "status" counts. A row
    whose model cannot be read counts too, and is listed in OTHER_ROWS."""
    trees = {p: ast.parse(p.read_text(encoding="utf-8")) for p in app.rglob("*.py")}
    models = COVERED | {
        n.name for p, t in trees.items() if p.parent.name == "models"
        for n in t.body if isinstance(n, ast.ClassDef)
    }  # fmt: skip
    kinds = ast.FunctionDef | ast.AsyncFunctionDef
    functions = [
        (p.stem, n)
        for p, t in trees.items()
        for n in ast.walk(t)
        if isinstance(n, kinds)
    ]
    covered = rf"\b(?:{'|'.join(COVERED)})\b"
    out = set()
    for module, fn in functions:
        # unparse: one statement a line, no comments; the docstring is dropped.
        body = fn.body[1:] if ast.get_docstring(fn) else fn.body
        code = [ast.unparse(a) for a in ast.walk(fn.args) if isinstance(a, ast.arg)]
        code += "\n".join(ast.unparse(n) for n in body).splitlines()
        for line in code:
            target = line.split(" = ")[0] if " = " in line else ""
            rows = re.findall(rf"(\w+)\.{_FIELD}", target)
            rows += re.findall(rf"setattr\((\w+), '{_FIELD}", line)
            kinds_of = [_models_of(r, code, models) for r in rows]
            loop = re.findall(r"setattr\((\w+), [a-z]\w*,", line)
            hit = any(not held or held & COVERED for held in kinds_of)
            hit |= any(
                _models_of(r, code, models) & (COVERED - {"Producer"}) for r in loop
            )
            bulk = re.search(rf"\.(?:update|values)\(.*{_FIELD}", line) and re.search(
                covered, line
            )
            sql = re.search(rf"UPDATE (?:{TABLE_NAMES}) SET .*{_FIELD} ?=", line, re.I)
            if hit or bulk or sql:
                out.add(f"{module}.{fn.name}")
    return out


def test_every_writer_of_a_status_is_a_known_door():
    known = {*IN_THE_TABLES, *HELD_ELSEWHERE, *OTHER_ROWS}
    found = _status_writers(APP)
    assert found - known == set(), (
        "These write a status that has rules (docs/STATE_MACHINES.md). Another way to make a "
        "move: add it as a door to its table above and to IN_THE_TABLES. A row of another "
        "kind: OTHER_ROWS."
    )
    assert sorted(known - found) == [], (
        "Gone from the code, so the entry is stale: remove it from the lists."
    )


def test_the_reader_sees_each_way_to_write(tmp_path):
    for body in (
        "gb = db.query(GroupBuy).first()\n    gb.status = 'open'",
        "rows = db.query(Event).all()\n    for row in rows:\n        row.is_active = False",
        "row = load(db)\n    row.status, row.note = 'open', None",
        "offer = lock(db)\n    offer.status = 'active'",
        "row = db.get(Producer, 1)\n    setattr(row, 'status', 'x')",
        "row = db.get(Event, 1)\n    setattr(row, field, 'x')",
        "db.query(RescueOrder).update({'status': 'x'})",
        "db.execute(update(ProductOrder).values(status='x'))",
        "db.execute(text(\"UPDATE group_buys SET status = 'open'\"))",
    ):
        source = (
            f"def load(db) -> GroupBuy: ...\n\ndef door(db, lock, field):\n    {body}\n"
        )
        (tmp_path / "probe.py").write_text(source, encoding="utf-8")
        assert _status_writers(tmp_path) == {"probe.door"}, body
