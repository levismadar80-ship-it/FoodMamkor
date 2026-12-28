"""
Module:   test_meh4345_whatsapp_only_ready_closed
Purpose:  «מוכנה» and «בוטלה» reach the buyer by WhatsApp only (Sapir 06/12).
          A buyer with an account still gets the email when the WhatsApp
          cannot reach her (opted out, WhatsApp not set up, refused by Meta),
          and not when it went out or was only skipped as a test.
Related:  backend/app/services/product_order_outbox.py (_owe_ready, _owe_closed,
          _fall_back_to_email)
History:  MEH-4345 (creation)
"""

import pytest

from app.services import product_order_outbox as outbox
from app.services import whatsapp
from app.services.product_order_state import Actor, apply_transition
from tests.conftest import make_user
from tests.test_meh3263_order_route import Shop
from tests.test_meh3296_order_notifications import Wire, due_order, owed

BUSINESS = Actor("business")
# (start status, move, the WhatsApp kind, the email kind behind it)
MOVES = [
    ("confirmed", "ready", "ready", "ready_email"),
    ("pending", "declined", "closed", "closed_email"),
    ("confirmed", "cancelled", "closed", "closed_email"),
]


def _move_and_send(db, monkeypatch, start, to, email, buyer=True, **wire):  # noqa: PLR0913
    wire = Wire(monkeypatch, **wire)
    user = make_user(db, email=email) if buyer else None
    order = due_order(db, Shop(db), start, user_id=user.id if user else None)
    apply_transition(db, order, to, BUSINESS)
    db.commit()
    for row in db.query(outbox.ProductOrderNotification).filter_by(order_id=order.id):
        row.send_after = outbox.utc_now() - outbox.timedelta(minutes=1)
    db.commit()
    outbox.dispatch_due(db)
    return wire, order


@pytest.mark.parametrize(("start", "to", "wa_kind", "mail_kind"), MOVES)
def test_a_delivered_whatsapp_is_the_only_message(  # noqa: PLR0913
    db, monkeypatch, start, to, wa_kind, mail_kind
):
    email = f"wa-ok-{to}-4345@example.com"
    wire, order = _move_and_send(db, monkeypatch, start, to, email)
    assert [t for t in wire.wa if not t[2]], "the WhatsApp was not sent"
    assert [m for m in wire.mail if m[0] == email] == []
    assert (mail_kind, "email") not in owed(db, order.id)


@pytest.mark.parametrize(
    "wa_outcome", [whatsapp.OUTCOME_OPTED_OUT, whatsapp.OUTCOME_UNCONFIGURED]
)
@pytest.mark.parametrize(("start", "to", "wa_kind", "mail_kind"), MOVES)
def test_a_whatsapp_that_cannot_reach_her_falls_back_to_the_email(  # noqa: PLR0913
    db, monkeypatch, start, to, wa_kind, mail_kind, wa_outcome
):
    email = f"wa-{wa_outcome}-{to}-4345@example.com"
    wire, order = _move_and_send(
        db, monkeypatch, start, to, email, wa_outcome=wa_outcome
    )
    assert (mail_kind, "email") in owed(db, order.id)
    assert len([m for m in wire.mail if m[0] == email]) == 1


@pytest.mark.parametrize(("start", "to", "wa_kind", "mail_kind"), MOVES)
def test_a_whatsapp_meta_refused_falls_back_to_the_email(  # noqa: PLR0913
    db, monkeypatch, start, to, wa_kind, mail_kind
):
    email = f"wa-refused-{to}-4345@example.com"
    wire, order = _move_and_send(
        db, monkeypatch, start, to, email, wa_outcome="failed", http_status=400
    )
    assert len([m for m in wire.mail if m[0] == email]) == 1


def test_a_whatsapp_that_will_be_retried_does_not_send_the_email_yet(db, monkeypatch):
    email = "wa-retry-4345@example.com"
    wire, order = _move_and_send(
        db,
        monkeypatch,
        "confirmed",
        "ready",
        email,
        wa_outcome="failed",
        http_status=503,
    )
    assert ("ready_email", "email") not in owed(db, order.id)
    assert [m for m in wire.mail if m[0] == email] == []


@pytest.mark.parametrize(
    "wa_outcome", [whatsapp.OUTCOME_BLOCKED_NON_PROD, whatsapp.OUTCOME_SKIPPED_TEST]
)
def test_a_skipped_whatsapp_is_not_a_reason_to_email(db, monkeypatch, wa_outcome):
    """A test or non-production skip says nothing about whether she can be
    reached: no email, or every staging move would send one."""
    email = f"wa-{wa_outcome}-4345@example.com"
    wire, order = _move_and_send(
        db, monkeypatch, "confirmed", "ready", email, wa_outcome=wa_outcome
    )
    assert ("ready_email", "email") not in owed(db, order.id)
    assert [m for m in wire.mail if m[0] == email] == []


def test_a_whatsapp_no_longer_relevant_is_not_a_reason_to_email(db, monkeypatch):
    """The order moved on before the «מוכנה» WhatsApp went out: nothing to say."""
    email = "wa-moved-on-4345@example.com"
    wire = Wire(monkeypatch, wa_outcome=whatsapp.OUTCOME_OPTED_OUT)
    user = make_user(db, email=email)
    order = due_order(db, Shop(db), "confirmed", user_id=user.id)
    apply_transition(db, order, "ready", BUSINESS)
    apply_transition(db, order, "handed", BUSINESS)
    db.commit()
    for row in db.query(outbox.ProductOrderNotification).filter_by(order_id=order.id):
        row.send_after = outbox.utc_now() - outbox.timedelta(minutes=1)
    db.commit()
    outbox.dispatch_due(db)
    assert ("ready_email", "email") not in owed(db, order.id)
    assert [m for m in wire.mail if m[0] == email and "מוכנה" in m[1]] == []


def test_a_guest_has_no_email_to_fall_back_to(db, monkeypatch):
    wire, order = _move_and_send(
        db,
        monkeypatch,
        "confirmed",
        "ready",
        "unused-4345@example.com",
        buyer=False,
        wa_outcome=whatsapp.OUTCOME_OPTED_OUT,
    )
    assert ("ready_email", "email") not in owed(db, order.id)
    assert wire.mail == []
