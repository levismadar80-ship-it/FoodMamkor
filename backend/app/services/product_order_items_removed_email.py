# guard-ok: backend/pyproject.toml is edit-denied for CC, so this file cannot be added to [tool.mypy].files here
"""
Module:   product_order_items_removed_email
Purpose:  The email that tells a buyer that a product she ordered ran out and
          came off her confirmed order: its words.
Touches:  nothing.
Does NOT: send or commit: product_order_outbox does, and only when the WhatsApp
          about it (product_order_update_message) cannot reach her. Does NOT cover an order still waiting for
          an answer: its «אושרה» lists what is left.
Related:  app/services/product_order_sold_out.py (what came off) ·
          product_order_no_show_email.py (the same shape)
History:  MEH-4467 (creation, 27/12/2026; the WhatsApp first, 29/12/2026)
"""

from types import SimpleNamespace
from typing import Any, cast

from sqlalchemy.orm import Session

from app.models import Producer, User
from app.models.product_orders import ProductOrder
from app.services import product_order_facts as facts
from app.services import product_order_outbox as outbox
from app.services.product_order_copy import order_item_text
from app.services.buyer_language import buyer_words
from app.utils.money import shekels_text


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
        order_item_text(SimpleNamespace(options=None, **item), words)
        for item in cast("list[dict[str, Any]]", order.removed_items or [])
    ]
    guessed = order.final_total_agorot is None and any(
        line.price_is_estimate for line in order.items
    )
    total = words.ITEMS_REMOVED_TOTAL.format(
        approx=words.ITEMS_REMOVED_UP_TO if guessed else "",
        total=shekels_text(facts._to_pay(order)),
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
