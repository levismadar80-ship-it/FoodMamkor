# guard-ok: backend/pyproject.toml is edit-denied in threads; its [tool.mypy].files line goes in with the pyproject batch Sapir commits (Refs MEH-4467).
"""
Module:   product_order_arrival
Purpose:  The buyer taps a button on the day-before WhatsApp of a pickup order
          (product_order_tomorrow_v3/v4): «אני מגיע/ה לאסוף» marks the order
          «אישרו בוואטסאפ שיגיעו לאסוף» for the business, like Ontopo's
          day-before arrival confirmation; «לא מסתדר לי» (v4) marks it for the
          business to call back and emails the business at once.
Touches:  product_orders.arrival_confirmed_at / arrival_cant_at (written here
          only; the latest tap wins and clears the other);
          product_order_notifications (one buyer_cant_come email);
          inbound_messages.bot_replied (so the after-hours auto-reply skips a
          tap); one free-form WhatsApp reply inside the 24-hour window.
Does NOT: send the reminder (services/product_order_outbox.py builds it with
          `payload_for`), verify Meta's signature (routers/whatsapp_webhook.py
          does, before anything here runs), or change the order's status: a
          confirmation is a fact the business reads, not a transition.
Related:  services/whatsapp_templates.py:ProductOrderTomorrowV3 ·
          services/product_order_views.py:business_view ·
          tests/test_pickup_arrival_confirm.py
History:  Sapir 15/12/2026 («כן מאשרת», thread «Tell customers when orders
          confirm automatically»); 16/12 «לא מסתדר לי» (Sapir picked
          «רשימה + כפתור לא מסתדר לי», texts «מאשרת» 00:57); Refs MEH-4467.
"""

from __future__ import annotations

import logging
import uuid
from typing import Any

from sqlalchemy.orm import Session

from app.models import InboundMessage
from app.models.product_orders import ProductOrder
from app.services import whatsapp
from app.utils.clock import utc_now
from app.utils.phone import canonical_il_msisdn

log = logging.getLogger(__name__)

PAYLOAD_PREFIX = "arrive:"
CANT_PREFIX = "cant:"
_PREFIXES = {PAYLOAD_PREFIX: "arrive", CANT_PREFIX: "cant"}
# An order the buyer can still come for: taken on, not yet handed or closed.
_OPEN = ("confirmed", "ready")

THANKS_TEXT = "תודה, בית העסק {business_name} יודע שאתם מגיעים."
CANT_TEXT = (
    "קיבלנו. ההזמנה עדיין שמורה, ובית העסק {business_name} יחזור אליכם "
    "כדי לתאם מועד אחר."
)
NOT_OPEN_TEXT = "ההזמנה שלכם מבית העסק {business_name} כבר לא פעילה. לכל הפרטים: {link}"


def payload_for(order: ProductOrder) -> str:
    """The quick-reply payload that names the order. Not a secret: a tap is
    accepted only from the order's own phone (see `confirm_from_tap`)."""
    return f"{PAYLOAD_PREFIX}{order.id}"


def cant_payload_for(order: ProductOrder) -> str:
    """The «לא מסתדר לי» button's payload (v4); same rules as `payload_for`."""
    return f"{CANT_PREFIX}{order.id}"


def _parse_tap_payload(payload: str) -> tuple[str, uuid.UUID] | None:
    for prefix, kind in _PREFIXES.items():
        if payload.startswith(prefix):
            try:
                return kind, uuid.UUID(payload[len(prefix) :])
            except ValueError:
                return None
    return None


def _quiet_watchdog(db: Session, message_id: str) -> None:
    # A tap is not a question: without this the after-hours auto-reply
    # (services/auto_reply_watchdog.py) answers it with «נחזור אלייך».
    db.query(InboundMessage).filter(
        InboundMessage.meta_message_id == message_id
    ).update({InboundMessage.bot_replied: True})


def confirm_from_tap(db: Session, message: dict[str, Any]) -> str:
    """Handle one inbound `button` message. Returns what happened, for logs
    and tests: not_ours, unknown_order, wrong_phone, not_open, already,
    confirmed, cant."""
    payload = str((message.get("button") or {}).get("payload") or "")
    parsed = _parse_tap_payload(payload)
    if parsed is None:
        return "not_ours"
    kind, order_id = parsed
    _quiet_watchdog(db, str(message.get("id") or ""))
    sender = canonical_il_msisdn(message.get("from"))
    order = db.get(ProductOrder, order_id)
    if order is None:
        db.commit()
        return "unknown_order"
    # DO NOT drop the phone check: the payload is only the order id, and a
    # tap must come from the phone the reminder went to.
    if sender is None or sender != canonical_il_msisdn(str(order.customer_phone or "")):
        db.commit()
        return "wrong_phone"
    outcome = _mark(order) if kind == "arrive" else _mark_cant(db, order)
    db.commit()
    _reply(db, order, outcome, str(message.get("from")))
    return outcome


def _mark(order: ProductOrder) -> str:
    if str(order.status) not in _OPEN:
        return "not_open"
    if order.arrival_confirmed_at is not None:
        return "already"  # a second tap: same answer, the first time stays
    # The latest tap wins: a «לא מסתדר לי» before it no longer holds.
    order.arrival_confirmed_at, order.arrival_cant_at = utc_now(), None
    return "confirmed"


def _mark_cant(db: Session, order: ProductOrder) -> str:
    # Imported here: product_order_outbox imports this module for payload_for.
    from app.services.product_order_outbox import owe_buyer_cant_come

    if str(order.status) not in _OPEN:
        return "not_open"
    if order.arrival_cant_at is not None:
        return "already_cant"
    now = utc_now()
    order.arrival_cant_at, order.arrival_confirmed_at = now, None
    # DO NOT wait for the business to open its list: the pickup is tomorrow.
    owe_buyer_cant_come(db, order, now)
    return "cant"


def _reply(db: Session, order: ProductOrder, outcome: str, to: str) -> None:
    # Imported here: product_order_outbox imports this module for payload_for.
    from app.services.product_order_facts import buyer_link
    from app.services.product_order_outbox import order_people

    _, _, test = order_people(db, order.producer, order)
    if outcome in ("confirmed", "already"):
        body = THANKS_TEXT.format(business_name=order.producer.name)
    elif outcome in ("cant", "already_cant"):
        body = CANT_TEXT.format(business_name=order.producer.name)
    else:
        link = buyer_link(order)
        if link is None:
            return
        body = NOT_OPEN_TEXT.format(business_name=order.producer.name, link=link)
    try:
        # Inside the 24-hour window: she has just written to us.
        whatsapp.send_text(to, body, test_cause=test)
    except Exception as exc:  # noqa: BLE001 — the mark is saved; a reply is a courtesy
        log.warning("[ARRIVAL] reply failed: %s", exc)
