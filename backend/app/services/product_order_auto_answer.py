# guard-ok: backend/pyproject.toml is edit-denied for CC, so this file cannot be added to [tool.mypy].files here
"""
Module:   product_order_auto_answer
Purpose:  A buyer with an open order who writes to our WhatsApp number is told
          at once that the business does not read it, and gets the link to the
          order, where the business can be reached.
Touches:  product_orders (read); inbound_messages (the automatic-answer
          columns); WhatsApp, one free-form reply inside the 24-hour window.
Does NOT: answer a button tap (product_order_arrival.py), an opt-out word or a
          destination code (routers/whatsapp_webhook.py answers those), or a
          person with no open order (auto_reply_watchdog.py, as before).
Related:  app/routers/whatsapp_webhook.py (_maybe_answer_buyer)
History:  MEH-4467 (creation; wording approved by Sapir 29/12/2026)
"""

from __future__ import annotations

import logging
from datetime import timedelta
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.models import InboundMessage
from app.models.product_orders import PRODUCT_ORDER_OPEN_STATUSES, ProductOrder
from app.services import whatsapp
from app.services.auto_reply_watchdog import answered_lately
from app.services.buyer_language import buyer_words
from app.services.product_order_facts import buyer_link
from app.utils.clock import utc_now
from app.utils.phone import canonical_il_msisdn

log = logging.getLogger(__name__)

# What inbound_messages.bot_template_sent holds for this answer.
ANSWER_NAME = "product_order_auto_answer"
# What a person says something with. Not a reaction, a sticker or a tap.
_SAYS_SOMETHING = frozenset({"text", "audio", "image", "video", "document"})
# Only the business closes a confirmed order, and some never do: an order whose
# time passed longer ago than this is not what she is writing about.
_STILL_HERS_FOR = timedelta(days=3)


def orders_she_may_mean(db: Session, phone: str) -> list[ProductOrder]:
    """Her open orders made on the site whose time has not long passed."""
    return (
        db.query(ProductOrder)
        .filter(
            ProductOrder.customer_phone == phone,
            ProductOrder.status.in_(PRODUCT_ORDER_OPEN_STATUSES),
            ProductOrder.source == "site",
            ProductOrder.slot_end > utc_now() - _STILL_HERS_FOR,
        )
        .all()
    )


def _open_order(db: Session, phone: str) -> ProductOrder | None:
    """The one whose time is nearest, or None when she has none or has some at
    two businesses: the answer names one business, and it could be the wrong
    one."""
    now = utc_now()
    orders = orders_she_may_mean(db, phone)
    if len({order.producer_id for order in orders}) != 1:
        return None
    return min(orders, key=lambda order: abs(order.slot_start - now))


def answer(db: Session, message: dict[str, Any]) -> str:
    """Handle one inbound message. Returns what happened, for logs and tests:
    not_a_message, no_open_order, answered_lately, sent, failed."""
    if message.get("type") not in _SAYS_SOMETHING:
        return "not_a_message"
    sender = str(message.get("from"))
    # Meta sends the full number. One that only becomes Israeli by adding the
    # country code is a foreign phone, and the link is not for it.
    ours = canonical_il_msisdn(sender) == sender
    order = _open_order(db, sender) if ours else None
    link = buyer_link(order) if order is not None else None
    if order is None or link is None:
        return "no_open_order"
    # Imported here: product_order_outbox imports modules that send WhatsApp.
    from app.services.product_order_outbox import order_people

    # Two messages in one second arrive as two requests: the second waits here
    # until the first has claimed the answer.
    db.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:k, 0))"),
        {"k": f"{ANSWER_NAME}:{sender}"},
    )
    now = utc_now()
    lately = answered_lately(db, sender, ANSWER_NAME, now)
    # Marked before the send, as the watchdog does: one try, and its «we are
    # closed now» does not follow this answer.
    row = db.query(InboundMessage).filter_by(meta_message_id=message.get("id"))
    row.update(
        {
            "bot_replied": True,
            "bot_replied_at": now,
            "bot_template_sent": None if lately else ANSWER_NAME,
        }
    )
    db.commit()
    if lately:
        return "answered_lately"
    _, _, test = order_people(db, order.producer, order)
    body = buyer_words(order).AUTO_ANSWER.format(
        business_name=" ".join(str(order.producer.name).split()), link=link
    )
    if not whatsapp.send_text(sender, body, test_cause=test):
        # Not remembered as an answer, so her next message gets one.
        row.update({"bot_template_sent": None})
        db.commit()
        return "failed"
    return "sent"
