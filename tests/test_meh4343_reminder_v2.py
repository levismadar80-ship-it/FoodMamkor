"""
Module:   test_meh4343_reminder_v2
Purpose:  The day-before WhatsApp is product_order_tomorrow_v2: no «לא מסתדר?
          אפשר לבטל כאן», and it is not sent once «מוכנה» went out (that
          message already said when to come).
Related:  backend/app/services/product_order_outbox.py (_buyer_template),
          product_order_news.py (still_relevant), backend/app/services/whatsapp_template_bodies.py
History:  MEH-4343 (creation; Sapir 05/12)
"""

from app.services import product_order_outbox as outbox
from app.services import whatsapp_templates as wt
from app.services.whatsapp_template_bodies import META_BODIES
from app.services.whatsapp_template_lint import lint
from tests.test_meh3263_order_route import Shop
from tests.test_meh3296_order_notifications import Wire, due_order, outcome_of, owe_now


def test_the_v2_body_invites_no_cancel_and_passes_metas_rules():
    body = META_BODIES["product_order_tomorrow_v2"]
    assert "לבטל" not in body and "לא מסתדר" not in body
    assert lint(body) == []
    assert body.count("{{") == len(wt.ProductOrderTomorrowV2.model_fields)


def test_a_confirmed_pickup_order_gets_the_v4_reminder(db, monkeypatch):
    wire = Wire(monkeypatch)
    order = due_order(db, Shop(db), "confirmed")
    row = owe_now(db, order, "day_before", "whatsapp")
    outbox.dispatch_due(db)
    assert outcome_of(db, row) == ("sent", None, 0)
    ((_, template, _),) = wire.wa
    # Sapir 15-16/12: a pickup order now gets v4 (v2 + «אני מגיע/ה לאסוף» +
    # «לא מסתדר לי», tests/test_pickup_arrival_confirm.py). It still invites
    # no cancel: «לא מסתדר לי» asks the business to call, it cancels nothing.
    assert isinstance(template, wt.ProductOrderTomorrowV4)
    body = META_BODIES[template.name]
    assert "לבטל" not in body


def test_no_reminder_after_ready(db, monkeypatch):
    wire = Wire(monkeypatch)
    order = due_order(db, Shop(db), "ready")
    row = owe_now(db, order, "day_before", "whatsapp")
    outbox.dispatch_due(db)
    assert outcome_of(db, row) == ("skipped", "not_relevant", 0)
    assert wire.wa == []
