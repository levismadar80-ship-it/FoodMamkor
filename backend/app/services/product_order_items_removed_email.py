# guard-ok: backend/pyproject.toml is edit-denied for CC, so this file cannot be added to [tool.mypy].files here
"""
Module:   product_order_items_removed_email
Purpose:  The email that tells a buyer that a product she ordered ran out and
          came off her confirmed order: when it is owed, and its words.
Touches:  product_order_notifications (its own kind, items_removed).
Does NOT: send or commit: product_order_outbox does. Does NOT reach a guest,
          who has no address on file: her order page says it, and the business
          has a ready WhatsApp text. Does NOT cover an order still waiting for
          an answer: its «אושרה» lists what is left.
Related:  app/services/product_order_sold_out.py (what came off) ·
          product_order_no_show_email.py (the same shape)
          product_order_update_message.py (the WhatsApp that goes before it
          once ORDER_UPDATES_LIVE is on, and owes this email while it is off)
History:  MEH-4467 (creation, 27/12/2026)
"""

from datetime import timedelta
from types import SimpleNamespace

from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.models import Producer, User
from app.models.product_orders import (
    PRODUCT_ORDER_ACCEPTED_STATUSES,
    ProductOrder,
    ProductOrderNotification,
)
from app.services import product_order_facts as facts
from app.services import product_order_outbox as outbox
from app.services.outbound_guard import scheduled_send_blocked
from app.services.product_order_copy import order_item_text
from app.services.product_order_paid import to_pay_agorot
from app.services.buyer_language import buyer_words
from app.utils.clock import utc_now
from app.utils.money import shekels_text

KIND = "items_removed"
# Two products that ran out together, marked one after the other: one email.
ITEMS_REMOVED_AFTER = timedelta(minutes=5)


def owe_items_removed(db: Session, order: ProductOrder) -> bool:
    """True when the buyer will be emailed. The email lists all that came off
    so far, so one that already went out is owed again with the new list."""
    if (
        str(order.status) not in PRODUCT_ORDER_ACCEPTED_STATUSES
        or order.source == "owner"
    ):
        return False
    buyer = db.get(User, order.user_id) if order.user_id is not None else None
    if outbox._buyer_address(buyer) is None or scheduled_send_blocked():
        return False
    row = ProductOrderNotification
    fresh = {
        "outcome": "pending",
        "send_after": utc_now() + ITEMS_REMOVED_AFTER,
        "attempts": 0,
        "last_error": None,
        "sent_at": None,
    }
    # Waits for a sender that holds the row, then sees what it left there.
    db.execute(
        pg_insert(row)
        .values(order_id=order.id, kind=KIND, channel="email", **fresh)
        .on_conflict_do_update(
            index_elements=["order_id", "kind", "channel"],
            set_=fresh,
            where=row.outcome != "pending",
        )
    )
    return True


def write_items_removed(
    db: Session, order: ProductOrder, producer: Producer, buyer: User | None, test: bool
) -> outbox._Message | str:
    """What ran out, the new total, and that the rest stands."""
    address, link = outbox._buyer_address(buyer), facts.buyer_link(order)
    if address is None or link is None:
        return "no_address"
    words = buyer_words(order)
    name = facts.wa_param(str(producer.name))
    removed = [
        order_item_text(SimpleNamespace(options=None, **item), words, producer)
        for item in facts.ran_out(order)
    ]
    if order.removed_items and not removed:
        return "nothing_removed"  # the business put it back before this went out
    guessed = order.final_total_agorot is None and any(
        line.price_is_estimate for line in order.items
    )
    total = words.ITEMS_REMOVED_TOTAL.format(
        approx=words.ITEMS_REMOVED_UP_TO if guessed else "",
        total=shekels_text(to_pay_agorot(order)),
    )
    body = words.ITEMS_REMOVED_BODY.format(
        business_name=name,
        removed="\n".join(removed),
        day=facts._day(order.slot_start, words),
        total=total,
        cancel=outbox._cancel_line(db, order, words),
        link=link,
    )
    subject = words.ITEMS_REMOVED_SUBJECT.format(business_name=name)
    return outbox._buyer_mail(
        order, address, (subject, body), test, "order_items_removed"
    )
