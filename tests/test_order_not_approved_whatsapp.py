"""
Module:   test_order_not_approved_whatsapp
Purpose:  A buyer whose order was never approved (declined, or left without an
          answer) reads «לא אושרה», and «בוטלה» only when it was cancelled.
Related:  product_order_buyer_whatsapp.py, order_message_register.py
History:  MEH-4467 (a real decline on 30/12/2026 said «בוטלה»)
"""

import pytest

from app.models.product_orders import ProductOrderEvent
from app.services import product_order_outbox as outbox
from app.services import whatsapp
from app.services import whatsapp_templates as wt
from tests.test_meh3263_order_route import Shop
from tests.test_meh3296_order_notifications import due_order, outcome_of, owe_now

DECLINED, CLOSED = "product_order_declined_v1", "product_order_closed_v1"


def _tried(db, monkeypatch, move, refuse=(), status=400, **over):
    """(outcome, [(template, language)]) of the «closed» message."""
    came_from, to_status, actor = move
    tried = []

    def send(to, template, test_cause=False):
        tried.append((template.name, template.send_language))
        ok = tried[-1] not in refuse
        return whatsapp.WhatsAppSendResult(
            outcome="accepted" if ok else "failed",
            ok=ok,
            http_status=200 if ok else status,
        )

    monkeypatch.setattr(outbox.whatsapp, "send_template_result", send)
    order = due_order(db, Shop(db), to_status, **over)
    db.add(
        ProductOrderEvent(
            order_id=order.id, from_status=came_from, to_status=to_status, actor=actor
        )
    )
    row = owe_now(db, order, "closed", "whatsapp")
    outbox.dispatch_due(db)
    return outcome_of(db, row)[0], tried


@pytest.mark.parametrize(
    ("move", "name"),
    [
        (("pending", "declined", "business"), DECLINED),
        (("pending", "expired", "system"), DECLINED),
        # The buyer was the one asked to answer, so nobody refused it.
        (("change_proposed", "expired", "system"), CLOSED),
        (("confirmed", "cancelled", "business"), CLOSED),
        (("pending", "cancelled", "system"), CLOSED),
    ],
)
def test_the_word_is_the_one_that_happened(db, monkeypatch, move, name):
    assert _tried(db, monkeypatch, move) == ("sent", [(name, "he")])


def test_until_meta_approves_it_the_buyer_still_hears(db, monkeypatch):
    move = ("pending", "declined", "business")
    got = _tried(db, monkeypatch, move, refuse=[(DECLINED, "he")])
    assert got == ("sent", [(DECLINED, "he"), (CLOSED, "he")])


def test_a_meta_outage_waits_for_the_true_word(db, monkeypatch):
    move = ("pending", "declined", "business")
    outcome, tried = _tried(
        db, monkeypatch, move, refuse=[(DECLINED, "he")], status=503
    )
    assert outcome != "sent"
    assert tried == [(DECLINED, "he")]


def test_an_english_buyer_reads_it_in_english_first(db, monkeypatch):
    move = ("pending", "declined", "business")
    every = [(n, lang) for lang in ("en", "he") for n in (DECLINED, CLOSED)]
    got = _tried(db, monkeypatch, move, refuse=every[:3], buyer_locale="en")
    assert got == ("sent", every)


def test_both_languages_say_not_approved():
    from app.services.whatsapp_template_bodies import META_BODIES_BY_LANGUAGE as held

    template = wt.ProductOrderDeclinedV1(business_name="מאפייה", link="https://x")
    assert "לא אושרה" in held["he"][template.name]
    assert "was not approved" in held["en"][template.name]
