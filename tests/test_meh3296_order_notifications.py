"""MEH-3296 — stage 3 of on-site ordering: the Hebrew calendar, the clock that
stops on Shabbat and the festivals, the message outbox, and expiry.

Festival dates are pinned from outside this code (the published Israeli
calendar for 5785–5789), never computed by the module under test.
"""

import re
import uuid
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import pytest
from alembic.script import ScriptDirectory
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.models.product_orders import (
    ProductOrderItem,
    PRODUCT_ORDER_NOTICE_CHANNELS,
    PRODUCT_ORDER_NOTICE_KINDS,
    PRODUCT_ORDER_NOTICE_STATUSES,
    ProductOrder,
    ProductOrderNotification,
)
from app.services import hebrew_calendar as cal
from app.services import product_order_copy as order_copy
from app.services import product_order_outbox as outbox
from app.services import product_order_sweeper as sweeper
from app.services import whatsapp
from app.services.product_order_clock import active_deadline, rest_end_if_inside
from app.services.product_order_create import status_token_for
from app.services.product_order_slots import is_rest_time
from app.services.product_order_sweeper import expire_due
from app.services.product_order_privacy import release_buyer_orders
from app.utils.clock import ISRAEL_TZ, utc_now
from app.utils.money import shekels_text
from tests.conftest import auth_header, make_user
from tests import test_meh3263_order_route as route
from tests.test_meh3263_order_route import PHONE_STORED, Shop, send, stored_order

# The stage-2b fixtures, shared rather than copied.
flag_on = route.flag_on
sent = route.sent

REVISION = (
    Path(__file__).resolve().parents[1]
    / "backend/alembic/versions/20261115_0900_a8d2c6f4e1b7_meh3296_order_notifications.py"
)
# MEH-3624: a later revision may widen the kind CHECK. The model's KINDS must
# equal the LAST revision in the chain that defines KINDS. Not the latest file
# name: a revision that was moved to follow a later one keeps its old date.
KINDS_REVISION = next(
    path
    for path in (
        Path(script.path)
        for script in ScriptDirectory(
            str(Path(__file__).resolve().parents[1] / "backend/alembic")
        ).walk_revisions()  # from the head down
    )
    if re.search(r"^KINDS = \(", path.read_text(encoding="utf-8"), re.M)
)

# --- the calendar ------------------------------------------------------------

# The Israeli festival days, typed from the published calendar (one day each,
# Rosh Hashana two): RH ×2, Yom Kippur, Sukkot, Shemini Atzeret, Pesach,
# 7th of Pesach, Shavuot.
PUBLISHED = {
    2025: ["2025-04-13", "2025-04-19", "2025-06-02", "2025-09-23", "2025-09-24",
           "2025-10-02", "2025-10-07", "2025-10-14"],
    2026: ["2026-04-02", "2026-04-08", "2026-05-22", "2026-09-12", "2026-09-13",
           "2026-09-21", "2026-09-26", "2026-10-03"],
    2027: ["2027-04-22", "2027-04-28", "2027-06-11", "2027-10-02", "2027-10-03",
           "2027-10-11", "2027-10-16", "2027-10-23"],
    2028: ["2028-04-11", "2028-04-17", "2028-05-31", "2028-09-21", "2028-09-22",
           "2028-09-30", "2028-10-05", "2028-10-12"],
}  # fmt: skip


@pytest.mark.parametrize("year", sorted(PUBLISHED))
def test_the_festival_days_match_the_published_calendar(year):
    assert sorted(cal.festival_days(year)) == [
        date.fromisoformat(d) for d in PUBLISHED[year]
    ]


def test_rosh_hashana_into_shabbat_is_one_closed_stretch():
    # 5789: Rosh Hashana Thursday–Friday 21–22 Sep 2028, then Shabbat.
    windows = cal.rest_windows(date(2028, 9, 20), date(2028, 9, 23))
    assert windows == [
        (datetime(2028, 9, 20, 14), datetime(2028, 9, 23, 21)),
    ]


def test_a_window_crosses_the_new_year():
    # Shabbat 1 Jan 2028: the window opens on Friday 31 Dec 2027.
    assert (datetime(2027, 12, 31, 14), datetime(2028, 1, 1, 21)) in cal.rest_windows(
        date(2027, 12, 31), date(2028, 1, 1)
    )


def _il(y, m, d, h, mi=0):
    return datetime(y, m, d, h, mi, tzinfo=ISRAEL_TZ)


def test_a_slot_on_yom_kippur_is_rest_time_and_the_day_after_is_not():
    assert is_rest_time(_il(2026, 9, 21, 10), _il(2026, 9, 21, 11))  # Monday
    assert is_rest_time(_il(2026, 9, 20, 15), _il(2026, 9, 20, 16))  # the eve
    assert not is_rest_time(_il(2026, 9, 22, 10), _il(2026, 9, 22, 11))
    assert not is_rest_time(_il(2026, 9, 20, 12), _il(2026, 9, 20, 13))


def test_the_answer_clock_stops_for_shabbat():
    # Thursday 19 Nov 2026 15:00 Israel (13:00 UTC): 23 hours to the window,
    # then the last hour after Saturday 21:00.
    start = datetime(2026, 11, 19, 13)
    assert active_deadline(start, 24) == datetime(2026, 11, 21, 20, tzinfo=UTC)
    assert active_deadline(start, 23) == datetime(2026, 11, 20, 12, tzinfo=UTC)


def test_the_answer_clock_counts_real_hours_across_the_clock_change():
    # Sunday 25 Oct 2026 01:00 Israel (DST, 22:00 UTC Saturday): the clock goes
    # back at 02:00. 24 real hours, nothing to skip.
    start = datetime(2026, 10, 24, 22)
    assert active_deadline(start, 24) == datetime(2026, 10, 25, 22, tzinfo=UTC)


def test_a_start_inside_a_window_counts_from_its_end():
    inside = datetime(2026, 9, 12, 9)  # Rosh Hashana, Saturday
    end = rest_end_if_inside(inside)
    assert end == datetime(2026, 9, 13, 18, tzinfo=UTC)  # Sunday 21:00 Israel (IDT)
    assert active_deadline(inside, 24) == end + timedelta(hours=24)
    assert rest_end_if_inside(datetime(2026, 9, 14, 9)) is None


# --- the table ---------------------------------------------------------------


def test_the_revision_literals_match_the_model():
    def literal(name, path=REVISION):
        source = path.read_text(encoding="utf-8")
        block = re.search(rf"^{name} = \((.*?)\)$", source, re.S | re.M).group(1)
        return tuple(re.findall(r'"([a-z_]+)"', block))

    assert literal("KINDS", KINDS_REVISION) == PRODUCT_ORDER_NOTICE_KINDS
    assert literal("CHANNELS") == PRODUCT_ORDER_NOTICE_CHANNELS
    assert literal("STATUSES") == PRODUCT_ORDER_NOTICE_STATUSES


# --- what each move owes -----------------------------------------------------


def owed(db, order_id=None):
    db.expire_all()
    q = db.query(ProductOrderNotification)
    if order_id is not None:
        q = q.filter_by(order_id=order_id)
    return sorted((n.kind, n.channel) for n in q)


def test_a_new_order_owes_the_business_a_message_and_a_reminder_and_the_buyer_a_word(
    client, db, flag_on, sent
):
    shop = Shop(db)
    assert send(client, shop, sent).status_code == 201
    order = db.query(ProductOrder).one()
    assert owed(db) == [
        ("business_reminder", "email"),
        ("business_reminder", "whatsapp"),
        ("new_order", "email"),
        ("new_order", "whatsapp"),
        ("received", "whatsapp"),  # MEH-4467: a guest hears it went out
    ]
    reminder = (
        db.query(ProductOrderNotification).filter_by(kind="business_reminder").first()
    )
    assert reminder.send_after == active_deadline(order.created_at, 4) or (
        abs(reminder.send_after - active_deadline(order.created_at, 4))
        < timedelta(seconds=5)
    )


def test_confirming_owes_the_buyer_a_message_and_a_day_before_reminder(
    client, db, flag_on, sent
):
    shop = Shop(db, lead_time_hours=48)
    created = send(client, shop, sent).json()
    res = client.post(
        f"/producers/me/product-orders/{created['id']}/confirm",
        json={},
        headers=shop.headers,
    )
    assert res.status_code == 200, res.text
    assert ("confirmed", "whatsapp") in owed(db)
    tomorrow = db.query(ProductOrderNotification).filter_by(kind="day_before").one()
    order = db.query(ProductOrder).one()
    assert tomorrow.send_after == order.slot_start - outbox.DAY_BEFORE


def test_an_order_confirmed_close_to_its_slot_gets_no_separate_reminder(
    client, db, flag_on, sent
):
    shop = Shop(db)  # lead time 0: the slot is today
    created = send(client, shop, sent).json()
    client.post(
        f"/producers/me/product-orders/{created['id']}/confirm",
        json={},
        headers=shop.headers,
    )
    assert ("confirmed", "whatsapp") in owed(db)
    assert ("day_before", "whatsapp") not in owed(db)


@pytest.mark.parametrize(
    ("action", "body", "kind"),
    [
        ("decline", {"note": "אזל המלאי"}, ("closed", "whatsapp")),
        (
            "propose-change",
            {"total_agorot": 5000, "note": "חסרה חלה"},
            ("change_proposed", "whatsapp"),
        ),
    ],
)
def test_a_business_answer_owes_the_buyer_a_message(
    client, db, flag_on, sent, action, body, kind
):
    shop = Shop(db)
    created = send(client, shop, sent).json()
    res = client.post(
        f"/producers/me/product-orders/{created['id']}/{action}",
        json=body,
        headers=shop.headers,
    )
    assert res.status_code == 200, res.text
    assert kind in owed(db)


def test_a_buyer_cancelling_owes_the_business_an_email(client, db, flag_on, sent):
    shop = Shop(db)
    created = send(client, shop, sent).json()
    client.post(
        "/product-orders/status/cancel", json={"token": created["status_token"]}
    )
    assert ("buyer_cancelled", "email") in owed(db)
    assert ("closed", "whatsapp") not in owed(db)


def test_a_deleted_account_owes_the_buyer_nothing_and_tells_the_business(
    client, db, flag_on
):
    shop = Shop(db)
    buyer = make_user(db, email="buyer@example.com")
    order = stored_order(db, shop, "pending", user_id=buyer.id)
    assert (
        client.post(
            "/auth/me/delete",
            json={"password": "Zx7Yp9Mq2Lr4"},
            headers=auth_header(buyer),
        ).status_code
        == 200
    )
    assert owed(db, order.id) == [("buyer_cancelled", "email")]


# --- sending -----------------------------------------------------------------


class Wire:
    """Everything the outbox hands to the two senders, captured."""

    def __init__(
        self, monkeypatch, wa_outcome="accepted", http_status=200, mail="sent"
    ):
        self.wa, self.mail = [], []

        def fake_wa(to, template, test_cause=False):
            self.wa.append((to, template, test_cause))
            if test_cause:
                return whatsapp.WhatsAppSendResult(
                    outcome=whatsapp.OUTCOME_SKIPPED_TEST, ok=False
                )
            return whatsapp.WhatsAppSendResult(
                outcome=wa_outcome, ok=wa_outcome == "accepted", http_status=http_status
            )

        self.headers = []

        def fake_mail(  # noqa: PLR0913 — the signature of send_email_result
            to,
            subject,
            body,
            html=None,
            reply_to=None,
            test_cause=False,
            kind=None,
            headers=None,
        ):
            self.mail.append((to, subject, body, test_cause))
            self.headers.append(headers)
            return "skipped_test" if test_cause else mail

        monkeypatch.setattr(outbox.whatsapp, "send_template_result", fake_wa)
        monkeypatch.setattr(outbox.email_service, "send_email_result", fake_mail)


def due_order(db, shop, status="pending", **over):
    order = stored_order(db, shop, status, idempotency_key=str(uuid.uuid4()), **over)
    return order


def owe_now(db, order, kind, channel):
    row = ProductOrderNotification(
        order_id=order.id,
        kind=kind,
        channel=channel,
        send_after=utc_now() - timedelta(minutes=1),
    )
    db.add(row)
    db.commit()
    return row


def outcome_of(db, row):
    db.expire_all()
    fresh = db.get(ProductOrderNotification, row.id)
    return fresh.outcome, fresh.last_error, fresh.attempts


def test_a_due_message_is_sent_once_with_the_buyer_link_in_the_fragment(
    db, monkeypatch
):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    order = due_order(db, shop, "confirmed")
    row = owe_now(db, order, "confirmed", "whatsapp")
    assert outbox.dispatch_due(db) == 1
    assert outcome_of(db, row) == ("sent", None, 0)
    to, template, test = wire.wa[0]
    assert to == f"+{PHONE_STORED}" and test is False
    token = status_token_for(str(order.idempotency_key))
    assert template.link.endswith(f"/he/order/{order.id}#t={token}")
    assert outbox.dispatch_due(db) == 0  # nothing left: sent once
    assert len(wire.wa) == 1


def test_a_test_business_is_skipped_not_retried(db, monkeypatch):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    shop.producer.is_test = True
    db.commit()
    row = owe_now(db, due_order(db, shop), "new_order", "email")
    outbox.dispatch_due(db)
    assert wire.mail[0][3] is True
    assert outcome_of(db, row) == ("skipped", "skipped_test", 0)


def test_a_provider_hiccup_is_retried_later_and_a_refusal_is_final(db, monkeypatch):
    shop = Shop(db)
    Wire(monkeypatch, wa_outcome="failed", http_status=503)
    hiccup = owe_now(db, due_order(db, shop, "confirmed"), "confirmed", "whatsapp")
    outbox.dispatch_due(db)
    db.expire_all()
    again = db.get(ProductOrderNotification, hiccup.id)
    assert (again.outcome, again.attempts) == ("pending", 1)
    assert again.send_after > utc_now()

    Wire(monkeypatch, wa_outcome="failed", http_status=400)  # e.g. unknown template
    refused = owe_now(db, due_order(db, shop, "confirmed"), "confirmed", "whatsapp")
    outbox.dispatch_due(db)
    assert outcome_of(db, refused) == ("failed", "provider", 1)


def test_the_fifth_failure_is_the_last(db, monkeypatch):
    Wire(monkeypatch, wa_outcome="failed", http_status=503)
    shop = Shop(db)
    row = owe_now(db, due_order(db, shop, "confirmed"), "confirmed", "whatsapp")

    def tick():
        db.query(ProductOrderNotification).update(
            {"send_after": utc_now() - timedelta(seconds=1)}
        )
        db.commit()
        outbox.dispatch_due(db)

    for _ in range(4):  # the number is the spec: five tries, not the constant
        tick()
    assert outcome_of(db, row) == ("pending", "provider", 4)
    tick()
    assert outcome_of(db, row) == ("failed", "provider", 5)


def test_a_reminder_that_no_longer_fits_is_dropped(db, monkeypatch):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    row = owe_now(db, due_order(db, shop, "confirmed"), "business_reminder", "whatsapp")
    outbox.dispatch_due(db)
    assert outcome_of(db, row) == ("skipped", "not_relevant", 0)
    assert wire.wa == []


def test_a_message_hours_late_is_dropped_not_sent(db, monkeypatch):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    row = owe_now(db, due_order(db, shop, "confirmed"), "confirmed", "whatsapp")
    row.send_after = utc_now() - outbox.STALE_AFTER - timedelta(minutes=1)
    db.commit()
    outbox.dispatch_due(db)
    assert outcome_of(db, row) == ("skipped", "stale", 0)
    assert wire.wa == []


def test_an_observant_business_sends_nothing_during_shabbat(db, monkeypatch):
    wire = Wire(monkeypatch)
    shop = Shop(db, shabbat_observant=True)
    row = owe_now(db, due_order(db, shop, "confirmed"), "confirmed", "whatsapp")
    shabbat = datetime(2026, 11, 21, 10)  # Saturday noon, Israel
    row.send_after = shabbat - timedelta(minutes=1)
    db.commit()
    outbox.dispatch_due(db, now=shabbat)
    db.expire_all()
    held = db.get(ProductOrderNotification, row.id)
    assert (held.outcome, held.attempts) == ("pending", 0)
    assert held.send_after == datetime(
        2026, 11, 21, 19, tzinfo=UTC
    )  # Saturday 21:00 Israel
    assert wire.wa == []


def test_a_buyer_without_a_phone_or_a_link_gets_nothing(db, monkeypatch):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    order = stored_order(db, shop, "confirmed", customer_phone="")
    row = owe_now(db, order, "confirmed", "whatsapp")
    outbox.dispatch_due(db)
    assert outcome_of(db, row) == ("skipped", "no_address", 0)
    assert wire.wa == []


def test_the_business_gets_the_approved_new_order_text_by_email(db, monkeypatch):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    owe_now(db, due_order(db, shop), "new_order", "email")
    outbox.dispatch_due(db)
    to, subject, body, _ = wire.mail[0]
    assert to == shop.owner.email
    assert subject.startswith(
        f"{shop.producer.name}: {order_copy.NEW_ORDER_SUBJECT} · "
    )
    assert "₪" in subject  # email-structure doc 13/12: the sum in the inbox line
    assert body.startswith("הזמנה חדשה ממהמקור מחכה לאישור שלכם")
    assert "\nלקוח: דנה לוי\nטלפון: " in body and "\nלתשלום: " in body
    assert "לאישור או לדחייה: " in body
    assert "/he/producer/dashboard/orders" in body


# --- expiry --------------------------------------------------------------------


def test_an_unanswered_request_expires_and_the_buyer_is_told(db):
    shop = Shop(db)
    late = due_order(db, shop, "pending", expires_at=utc_now() - timedelta(minutes=1))
    fresh = due_order(db, shop, "pending", expires_at=utc_now() + timedelta(hours=1))
    agreed = due_order(
        db, shop, "confirmed", expires_at=utc_now() - timedelta(minutes=1)
    )
    assert expire_due(db) == 1
    db.expire_all()
    assert [db.get(ProductOrder, o.id).status for o in (late, fresh, agreed)] == [
        "expired",
        "pending",
        "confirmed",
    ]
    # MEH-4467: and the business, by email (test_order_answer_emails).
    assert owed(db, late.id) == [("closed", "whatsapp"), ("expired", "email")]


def test_an_order_that_cannot_be_closed_does_not_hold_back_the_rest(
    db, monkeypatch, caplog
):
    """MEH-4467: the oldest goes first, so one that raises stopped the sweep
    before every later order, again on each tick. The fault is reported, and
    the log names the order that is stuck."""
    shop = Shop(db)
    stuck, late = (
        due_order(db, shop, "pending", expires_at=utc_now() - timedelta(minutes=ago))
        for ago in (9, 1)
    )
    stuck_id = stuck.id
    close = sweeper.apply_transition

    def fail_one(session, order, *args):
        if order.id == stuck_id:
            raise RuntimeError("cannot close")
        return close(session, order, *args)

    monkeypatch.setattr(sweeper, "apply_transition", fail_one)
    told = []
    monkeypatch.setattr(
        sweeper, "capture_background_exception", lambda exc, task: told.append(exc)
    )
    assert expire_due(db) == 1
    assert [str(exc) for exc in told] == ["cannot close"]
    (line,) = [r for r in caplog.records if r.levelname == "ERROR"]
    assert str(stuck_id) in line.getMessage()
    assert line.exc_info[1] is told[0]
    db.expire_all()
    assert db.get(ProductOrder, stuck_id).status == "pending"
    assert db.get(ProductOrder, late.id).status == "expired"


def test_one_sweep_closes_the_oldest_up_to_its_limit(db):
    shop, now = Shop(db), utc_now()
    ids = [
        due_order(db, shop, "pending", expires_at=now - timedelta(minutes=ago)).id
        for ago in (1, 9, 5)
    ]
    assert expire_due(db, limit=2) == 2
    db.expire_all()
    status = [db.get(ProductOrder, oid).status for oid in ids]
    assert status == ["pending", "expired", "expired"]


def test_an_order_answered_or_held_since_the_read_is_left(db):
    """The business may be confirming it at this very moment."""
    shop, now = Shop(db), utc_now()
    past = now - timedelta(minutes=1)
    answered = due_order(db, shop, "confirmed", expires_at=past).id
    held = due_order(db, shop, "pending", expires_at=past).id
    assert sweeper._expire_one(db, answered, now) is False
    with Session(db.get_bind()) as business:
        business.query(ProductOrder).filter_by(id=held).with_for_update().one()
        db.execute(text("SET lock_timeout = '2s'"))  # waiting for it would raise
        db.commit()
        assert sweeper._expire_one(db, held, now) is False
        db.execute(text("RESET lock_timeout"))
        db.commit()
    assert sweeper._expire_one(db, held, now) is True


def test_an_observant_business_takes_no_order_during_a_festival(
    client, db, flag_on, sent, monkeypatch
):
    from app.services import product_order_clock as clock
    from app.services import product_order_create as create_module

    shop = Shop(db, shabbat_observant=True)
    monkeypatch.setattr(clock, "rest_end_if_inside", lambda now: now)
    res = send(client, shop, sent)
    assert res.status_code == 409
    assert res.json()["detail"] == create_module.RESTING_DETAIL
    assert db.query(ProductOrder).count() == 0


@pytest.mark.parametrize("observant", [True, False])
def test_the_menu_says_when_an_observant_business_opens_again(
    client, db, flag_on, monkeypatch, observant
):
    """MEH-4467: the buyer filled the whole form and was refused only on send.
    The menu now carries the same rule, so the form says it first."""
    from app.services import product_order_clock as clock

    opens = utc_now() + timedelta(hours=5)
    monkeypatch.setattr(clock, "rest_end_if_inside", lambda now: opens)
    shop = Shop(db, shabbat_observant=observant)
    menu = client.get(f"/producers/{shop.id}/order-menu")
    assert menu.status_code == 200, menu.text
    resting = menu.json()["resting_until"]
    if observant:
        assert datetime.fromisoformat(resting) == opens
    else:
        assert resting is None


# --- review fixes ----------------------------------------------------------------


def test_accepting_a_new_slot_times_the_reminder_off_the_new_slot(db):
    from app.services.product_order_actions import buyer_accept_change
    from app.services.product_order_state import Actor

    shop = Shop(db)
    now = utc_now()
    new_start = now + timedelta(days=3)
    order = stored_order(
        db,
        shop,
        "change_proposed",
        slot_start=now + timedelta(hours=5),
        slot_end=now + timedelta(hours=6),
        proposed_slot_start=new_start,
        proposed_slot_end=new_start + timedelta(hours=1),
    )
    buyer_accept_change(db, order, Actor("customer"))
    db.commit()
    tomorrow = (
        db.query(ProductOrderNotification)
        .filter_by(order_id=order.id, kind="day_before")
        .one()
    )
    assert tomorrow.send_after == new_start - outbox.DAY_BEFORE


def test_the_business_whatsapp_goes_to_the_international_number(db, monkeypatch):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    shop.producer.phone = "0501234567"
    db.commit()
    owe_now(db, due_order(db, shop), "new_order", "whatsapp")
    outbox.dispatch_due(db)
    assert wire.wa[0][0] == "+972501234567"


def test_a_business_with_a_landline_only_gets_no_whatsapp(db, monkeypatch):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    shop.producer.phone = "046123456"
    db.commit()
    row = owe_now(db, due_order(db, shop), "new_order", "whatsapp")
    outbox.dispatch_due(db)
    assert outcome_of(db, row) == ("skipped", "no_address", 0)
    assert wire.wa == []


def test_a_landline_business_gets_the_whatsapp_on_the_owners_verified_mobile(
    db, monkeypatch
):
    # MEH-3965: a shop's public number is often its landline. The owner's
    # verified mobile carries the «new order» message instead of email alone.
    wire = Wire(monkeypatch)
    shop = Shop(db)
    shop.producer.phone = "046123456"
    shop.owner.phone = "052-765-4321"
    shop.owner.phone_verified_at = utc_now()
    shop.owner.whatsapp_consent_at = utc_now()
    db.commit()
    owe_now(db, due_order(db, shop), "new_order", "whatsapp")
    outbox.dispatch_due(db)
    assert [to for to, *_ in wire.wa] == ["+972527654321"]


def test_an_owners_unverified_mobile_is_not_used(db, monkeypatch):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    shop.producer.phone = "046123456"
    shop.owner.phone = "0527654321"
    shop.owner.phone_verified_at = None
    db.commit()
    row = owe_now(db, due_order(db, shop), "new_order", "whatsapp")
    outbox.dispatch_due(db)
    assert outcome_of(db, row) == ("skipped", "no_address", 0)
    assert wire.wa == []


@pytest.mark.parametrize(
    "phone, verified, consent",
    [
        ("0527654321", True, False),  # verified, but she sent «הסר»
        ("046123456", True, True),  # her own number is a landline too
    ],
)
def test_no_owner_mobile_to_fall_back_to_means_no_whatsapp(
    db, monkeypatch, phone, verified, consent
):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    shop.producer.phone = "046123456"
    shop.owner.phone = phone
    shop.owner.phone_verified_at = utc_now() if verified else None
    shop.owner.whatsapp_consent_at = utc_now() if consent else None
    db.commit()
    row = owe_now(db, due_order(db, shop), "new_order", "whatsapp")
    outbox.dispatch_due(db)
    assert outcome_of(db, row) == ("skipped", "no_address", 0)
    assert wire.wa == []


def test_a_landline_shop_with_no_linked_account_gets_no_whatsapp(db, monkeypatch):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    shop.producer.phone = "046123456"
    shop.owner.producer_id = None
    db.commit()
    row = owe_now(db, due_order(db, shop), "new_order", "whatsapp")
    outbox.dispatch_due(db)
    assert outcome_of(db, row) == ("skipped", "no_address", 0)
    assert wire.wa == []


def test_a_business_mobile_wins_over_the_owners(db, monkeypatch):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    shop.producer.phone = "0501234567"
    shop.owner.phone = "0527654321"
    shop.owner.phone_verified_at = utc_now()
    shop.owner.whatsapp_consent_at = utc_now()
    db.commit()
    owe_now(db, due_order(db, shop), "new_order", "whatsapp")
    outbox.dispatch_due(db)
    assert wire.wa[0][0] == "+972501234567"


def test_an_auto_confirmed_order_is_not_announced_as_waiting(db, monkeypatch):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    order = due_order(db, shop, "confirmed")
    wa = owe_now(db, order, "new_order", "whatsapp")
    owe_now(db, order, "new_order", "email")
    outbox.dispatch_due(db)
    assert outcome_of(db, wa) == ("skipped", "auto_confirmed", 0)
    assert wire.wa == []
    _, subject, body, _ = wire.mail[0]
    assert subject.startswith(
        f"{shop.producer.name}: {order_copy.NEW_ORDER_AUTO_SUBJECT} · "
    )
    assert "לאישור" not in body and "לפרטי ההזמנה: " in body
    assert body.startswith(order_copy.NEW_ORDER_AUTO_OPENING)


def test_a_business_typing_the_deletion_note_still_tells_the_buyer(db):
    from app.services.product_order_state import Actor, apply_transition

    shop = Shop(db)
    order = due_order(db, shop, "confirmed")
    apply_transition(
        db, order, "cancelled", Actor("business"), outbox.ACCOUNT_DELETED_NOTE
    )
    db.commit()
    assert owed(db, order.id) == [("closed", "whatsapp")]


def test_the_buyer_cancelled_email_reads_about_the_order_not_a_person(db, monkeypatch):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    owe_now(db, due_order(db, shop, "cancelled"), "buyer_cancelled", "email")
    outbox.dispatch_due(db)
    _, subject, body, _ = wire.mail[0]
    assert subject == f"{shop.producer.name}: הזמנה בוטלה"
    assert body.startswith("ההזמנה של דנה לוי ל")
    assert " בוטלה לבקשת הלקוח.\nלפרטי ההזמנה: " in body


@pytest.mark.parametrize(
    ("over", "link", "line"),
    [
        (
            {"confirmed_at": utc_now()},
            "deposit",
            "אם המקדמה כבר התקבלה, ההחזר הוא באחריותכם, לפי תנאי הביטול שלכם ולפי החוק.",
        ),
        ({}, "advance", None),  # never confirmed: the pay link was not shown
        ({"confirmed_at": utc_now()}, None, None),  # pays at pickup
        (
            {"confirmed_at": utc_now()},
            "advance",
            "אם התשלום מראש כבר התקבל, ההחזר הוא באחריותכם, לפי תנאי הביטול שלכם ולפי החוק.",
        ),
        (
            {"confirmed_at": utc_now(), "paid_at": utc_now()},
            None,
            "סימנתם שהתקבל תשלום. ההחזר הוא באחריותכם, לפי תנאי הביטול שלכם ולפי החוק.",
        ),
    ],
)
def test_the_buyer_cancelled_email_says_what_to_return(
    db, monkeypatch, over, link, line
):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    if link:
        shop.producer.payment_info = {
            "methods": ["bit"],
            "timing": link,
            "note": None,
            "link": "https://www.bitpay.co.il/app/me/ABCDEF",
        }
    owe_now(db, due_order(db, shop, "cancelled", **over), "buyer_cancelled", "email")
    outbox.dispatch_due(db)
    body = wire.mail[0][2]
    if line is None:
        assert "החזר" not in body
    else:
        assert body.endswith(f"\n{line}")


def test_inside_a_three_day_stretch_the_end_is_the_stretch_end():
    # Rosh Hashana 2028 runs Thursday-Friday into Shabbat.
    def utc(at):
        return at.astimezone(UTC)

    assert rest_end_if_inside(utc(_il(2028, 9, 20, 15))) == utc(_il(2028, 9, 23, 21))


def test_a_row_that_crashes_is_marked_and_the_batch_goes_on(db, monkeypatch):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    bad = owe_now(db, due_order(db, shop, "confirmed"), "confirmed", "whatsapp")
    good = owe_now(db, due_order(db, shop, "confirmed"), "confirmed", "whatsapp")
    real = outbox._handle

    def handle(db_, row, now):
        if row.id == bad.id:
            raise RuntimeError("boom")
        real(db_, row, now)

    monkeypatch.setattr(outbox, "_handle", handle)
    assert outbox.dispatch_due(db) == 2
    assert outcome_of(db, bad) == ("failed", "error", 0)
    assert outcome_of(db, good)[0] == "sent"
    assert len(wire.wa) == 1


def test_a_new_order_closed_before_it_went_out_tells_the_business_nothing(
    db, monkeypatch
):
    # MEH-3768: a business taken off the site cancels its pending orders; the
    # «new order» email still owed for one of them must not go out.
    wire = Wire(monkeypatch)
    shop = Shop(db)
    closed = owe_now(db, due_order(db, shop, "cancelled"), "new_order", "email")
    # Control: an auto-confirmed order still gets its email.
    confirmed = owe_now(db, due_order(db, shop, "confirmed"), "new_order", "email")
    outbox.dispatch_due(db)
    assert outcome_of(db, closed)[0] == "skipped"
    assert outcome_of(db, confirmed)[0] == "sent"
    assert len(wire.mail) == 1


def test_a_deleted_account_cancel_says_which_order_and_nothing_about_her(
    db, monkeypatch
):
    """The name is gone by the time the email is written (release_buyer_orders),
    so the items and the sum are what tells the business what to refund."""
    wire = Wire(monkeypatch)
    shop = Shop(db)
    buyer = make_user(db, email=f"d{uuid.uuid4().hex[:8]}@example.com")
    order = due_order(
        db,
        shop,
        "confirmed",
        user_id=buyer.id,
        confirmed_at=utc_now(),
        paid_at=utc_now(),
        fulfilment="delivery",
        delivery_address="הרצל 5",
        delivery_city="חיפה",
        note="קומה שלישית",
        delivery_fee_agorot=3000,
    )
    order.items.append(
        ProductOrderItem(
            product_id=shop.bread.id, name="חלה", qty=2, unit_price_agorot=2800
        )
    )
    db.commit()
    name, phone = str(order.customer_name), str(order.customer_phone)
    release_buyer_orders(db, buyer.id)
    db.commit()
    outbox.dispatch_due(db)
    body = next(m[2] for m in wire.mail if m[1].endswith("הזמנה בוטלה"))
    assert "מה הוזמן:\n" in body
    assert "חלה" in body
    total = shekels_text(order.estimated_total_agorot + order.delivery_fee_agorot)
    assert f"\nסה״כ: {total} ₪\n" in body
    assert "סימנתם שהתקבל תשלום." in body
    for personal in (name, phone, phone[-7:], "הרצל", "חיפה", "קומה"):
        assert personal not in body
