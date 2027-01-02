"""
Module:   test_order_answer_emails
Purpose:  The business hears, by email, about a move it did not make: the buyer
          accepted its change or price, or the order expired (its own missing
          answer, or the buyer's). The buyer with an account hears of a
          proposed change by email when the WhatsApp cannot reach her.
Related:  backend/app/services/product_order_news.py (business_news),
          product_order_outbox.py (_change_proposal_email, KINDS), order_destination_outbox.owe_news,
          product_order_copy (ORDER_NEWS, CHANGE_EMAIL)
History:  MEH-4467 (creation; the skills sweep found that the business learned
          of these only by opening its orders screen)
"""

from __future__ import annotations

import re
from datetime import timedelta
from pathlib import Path

import pytest
from app.models.order_destinations import ORDER_DESTINATION_DELIVERY_KINDS
from app.models.product_orders import PRODUCT_ORDER_NOTICE_KINDS
from app.services import order_destination_outbox as lane
from app.services import product_order_copy as copy
from app.services import product_order_facts as facts
from app.services import product_order_outbox as outbox
from app.services import whatsapp
from app.services.product_order_state import Actor, apply_transition

from tests.conftest import make_user
from tests.test_meh3263_order_route import Shop
from tests.test_meh3296_order_notifications import Wire, due_order, outcome_of, owe_now
from tests.test_meh4424_order_destinations import add_destination, deliveries
from tests.test_meh4424_order_destinations import owe_now as owe_copy_now

REVISION = Path(
    "backend/alembic/versions/20270102_0930_c3f8a2d7e6b1_meh4467_order_change_request.py"
)
MOVES = {
    "change_accepted": ("change_proposed", "confirmed", "customer"),
    "expired": ("pending", "expired", "system"),
    "change_unanswered": ("change_proposed", "expired", "system"),
}


def _send_all(db, order):
    for row in db.query(outbox.ProductOrderNotification).filter_by(order_id=order.id):
        row.send_after = outbox.utc_now() - timedelta(minutes=1)
    db.commit()
    outbox.dispatch_due(db)
    outbox.dispatch_due(db)  # a fallback is owed by the first pass


def _custom(order):
    order.is_custom = True
    order.guests = 12
    order.note = "עוגה לשתי קומות"


@pytest.mark.parametrize("custom", [False, True], ids=["order", "custom"])
@pytest.mark.parametrize("kind", MOVES)
def test_the_business_gets_one_email_with_the_approved_words(
    db, monkeypatch, kind, custom
):
    src, dst, actor = MOVES[kind]
    wire = Wire(monkeypatch)
    shop = Shop(db)
    order = due_order(db, shop, src, customer_name="נועה כהן https://evil.example")
    if custom:
        _custom(order)
    apply_transition(db, order, dst, Actor(actor))
    db.commit()
    _send_all(db, order)
    (mail,) = [m for m in wire.mail if m[0] == shop.owner.email]
    subject, text = copy.ORDER_NEWS[kind]["custom" if custom else "order"]
    assert mail[1] == f"{shop.producer.name}: {subject}"
    assert mail[2] == text.format(
        customer="נועה כהן",  # a link in the buyer's name never becomes a button
        day=outbox._day(order.slot_start),
        link=facts.business_link(),
    )


def test_an_accepted_change_cancelled_before_the_email_is_not_told(db, monkeypatch):
    wire = Wire(monkeypatch)
    order = due_order(db, Shop(db), "cancelled")
    row = owe_now(db, order, "change_accepted", "email")
    outbox.dispatch_due(db)
    assert outcome_of(db, row)[:2] == ("skipped", "not_relevant")
    assert wire.mail == []


@pytest.mark.parametrize("kind", MOVES)
def test_an_extra_address_that_got_the_order_hears_what_became_of_it(db, kind):
    src, dst, actor = MOVES[kind]
    shop = Shop(db)
    told = add_destination(db, shop)
    order = due_order(db, shop, src)
    owe_copy_now(db, order, told).outcome = "sent"
    db.commit()
    apply_transition(db, order, dst, Actor(actor))
    db.commit()
    assert sorted(r.kind for r in deliveries(db, order.id)) == sorted(
        ["new_order", kind]
    )


def test_an_extra_address_gets_the_words_the_owner_gets(db, monkeypatch):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    order = due_order(db, shop, "expired")
    row = owe_copy_now(db, order, add_destination(db, shop))
    row.kind = "expired"
    db.commit()
    lane.dispatch_copies_due(db)
    ((_, subject, body, *_),) = wire.mail
    assert copy.ORDER_NEWS["expired"]["order"][0] in subject
    assert "לא נענתה בזמן" in body


def test_an_extra_address_never_gets_cancelled_words_for_an_unknown_kind(db):
    """The fallback said «הזמנה בוטלה» for any kind it did not know."""
    order = due_order(db, Shop(db), "confirmed")
    with pytest.raises(ValueError):
        outbox._business_text("some_new_kind", order, outbox.utc_now())


def test_the_new_business_emails_hold_a_name_so_a_resend_checks_the_account():
    from app.services.email_log import CUSTOMER_DETAIL_KINDS

    assert {f"order_{kind}" for kind in copy.ORDER_NEWS} <= CUSTOMER_DETAIL_KINDS
    # The mail after a customer is blocked names them and their orders.
    assert "blocked_orders_business" in CUSTOMER_DETAIL_KINDS


# --- the buyer ------------------------------------------------------------------


def _propose(db, monkeypatch, custom=False, buyer_email=None, **wire):  # noqa: PLR0913
    wire = Wire(monkeypatch, **wire)
    shop = Shop(db)
    user = make_user(db, email=buyer_email) if buyer_email else None
    order = due_order(db, shop, "pending", user_id=user.id if user else None)
    if custom:
        _custom(order)
    apply_transition(db, order, "change_proposed", Actor("business"), "אפשר בחמישי?")
    order.expires_at = outbox.utc_now() + timedelta(hours=20)
    db.commit()
    _send_all(db, order)
    return wire, shop, order


@pytest.mark.parametrize("custom", [False, True], ids=["order", "custom"])
def test_a_buyer_whatsapp_cannot_reach_gets_the_change_by_email(
    db, monkeypatch, custom
):
    email = f"change-{custom}-4467@example.com".lower()
    wire, shop, order = _propose(
        db, monkeypatch, custom, email, wa_outcome=whatsapp.OUTCOME_OPTED_OUT
    )
    (mail,) = [m for m in wire.mail if m[0] == email]
    subject, _ = copy.CHANGE_EMAIL["custom" if custom else "order"]
    assert mail[1] == subject.format(business_name=shop.producer.name)
    deadline = f"{outbox._day(order.expires_at)} בשעה {outbox._hhmm(order.expires_at)}"
    assert deadline in mail[2]
    assert f"/order/{order.id}" in mail[2]


def test_a_delivered_change_whatsapp_sends_no_email(db, monkeypatch):
    email = "change-ok-4467@example.com"
    wire, _, _ = _propose(db, monkeypatch, buyer_email=email)
    assert [m for m in wire.mail if m[0] == email] == []


@pytest.mark.parametrize("kind", ["change_proposed", "change_email"])
def test_a_change_whose_deadline_passed_is_not_told(db, monkeypatch, kind):
    wire = Wire(monkeypatch)
    order = due_order(db, Shop(db), "change_proposed")
    order.expires_at = outbox.utc_now() - timedelta(minutes=1)
    channel = "email" if kind == "change_email" else "whatsapp"
    row = owe_now(db, order, kind, channel)
    outbox.dispatch_due(db)
    assert outcome_of(db, row)[:2] == ("skipped", "not_relevant")
    assert wire.mail == []


def test_a_guest_whatsapp_cannot_reach_owes_no_email(db, monkeypatch):
    wire, _, _ = _propose(db, monkeypatch, wa_outcome=whatsapp.OUTCOME_OPTED_OUT)
    assert wire.mail == []


# --- what stops the next one ------------------------------------------------------


def test_every_whatsapp_that_costs_the_buyer_her_order_has_an_email_behind_it():
    """A buyer WhatsApp that cannot go out is silence. Each kind either has an
    email twin or a reason here; a new kind fails until it is decided."""
    # Both channels from the start (MEH-4008; MEH-4467: the parcel left).
    twin_owed_at_once = {"confirmed", "shipped"}
    # MEH-4467: it is itself what goes to a buyer with no proven address, and
    # her order stands whether she reads it or not.
    # The same for «איך היה?» (MEH-4467).
    no_address = {"received", "review_request"}
    reminder_only = {"day_before", "day_of"}  # she already has the confirmation
    assert set(outbox.KINDS) == set(PRODUCT_ORDER_NOTICE_KINDS)
    buyer_whatsapp = {k for k, row in outbox.KINDS.items() if row.buyer_whatsapp}
    has_twin = {k for k, row in outbox.KINDS.items() if row.email_instead}
    assert buyer_whatsapp == (has_twin | twin_owed_at_once | reminder_only | no_address)


def test_the_revision_and_the_model_name_the_same_destination_kinds():
    source = (Path(__file__).resolve().parents[1] / REVISION).read_text("utf-8")
    block = re.search(r"^DESTINATION_KINDS = \((.*?)\)$", source, re.S | re.M).group(1)
    assert tuple(re.findall(r'"([a-z_]+)"', block)) == ORDER_DESTINATION_DELIVERY_KINDS
