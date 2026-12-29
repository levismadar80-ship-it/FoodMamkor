# guard-ok: backend/pyproject.toml is edit-denied for CC, so this file cannot be added to [tool.mypy].files here
"""
Module:   product_order_no_show_email
Purpose:  The email that tells a buyer she is marked «לא הגיע» and where to say
          it is wrong: when it is owed, when it is no longer owed, its words.
Touches:  product_order_notifications (its own kind, no_show_email).
Does NOT: send or commit: product_order_outbox does. Does NOT read her answer
          (product_order_buyer_answer.py).
Related:  app/services/product_order_outbox.py · product_order_state.py (the
          undo) · tests/test_meh3180_buyer_answer.py
History:  MEH-3180 (taken out of product_order_outbox, 2026-12-25)
"""

from datetime import timedelta

from sqlalchemy.orm import Session

from app import pricing
from app.models import Producer, User
from app.models.product_orders import ProductOrder, ProductOrderNotification
from app.services import product_order_facts as facts
from app.services import product_order_outbox as outbox
from app.services.product_order_copy import no_show_text
from app.services.buyer_language import buyer_words
from app.utils.clock import utc_now

# Time for the business to undo a «לא הגיע» tapped by mistake.
NO_SHOW_EMAIL_AFTER = timedelta(hours=1)


def owe_no_show(db: Session, order: ProductOrder) -> None:
    """MEH-3180: she hears that she is marked «לא הגיע». By email only, so not
    a guest, who has no address on file: her order page says it.
    Nor on an order the business added itself (MEH-4200): the site sends her
    nothing about it."""
    if (
        pricing.BUYER_REPORTS_OPEN
        and order.source != "owner"
        and order.user_id is not None
    ):
        due = utc_now() + NO_SHOW_EMAIL_AFTER
        outbox._owe(db, order, "no_show_email", ("email",), due)


def forget_no_show(db: Session, order: ProductOrder) -> None:
    """The mark was undone: its email is not owed, and a later mark owes a new
    one an hour after itself (one row per order and kind). One that was already
    sent stays: she knows, and the page says the rest."""
    db.query(ProductOrderNotification).filter(
        ProductOrderNotification.order_id == order.id,
        ProductOrderNotification.kind == "no_show_email",
        ProductOrderNotification.outcome != "sent",
    ).delete(synchronize_session=False)


def write_no_show(
    db: Session, order: ProductOrder, producer: Producer, buyer: User | None, test: bool
) -> outbox._Message | str:
    """MEH-3180: she is marked «לא הגיע», and where to say it is wrong."""
    # Imported here: product_order_create -> product_order_state -> the outbox.
    from app.services.product_order_buyer_answer import contests_no_show
    from app.services.product_order_no_show import NO_SHOW_LIMIT, NO_SHOW_WINDOW

    if not pricing.BUYER_REPORTS_OPEN:  # closed since the mark
        return "switched_off"
    if contests_no_show(order):
        return "answered"
    address, link = outbox._buyer_address(buyer), facts.buyer_link(order)
    if address is None or link is None:
        return "no_address"
    words = buyer_words(order)
    name = facts.wa_param(str(producer.name))
    day = facts._day(order.slot_start, words)
    to_her = str(order.fulfilment) == "delivery"
    subject, body = no_show_text(
        name, day, link, NO_SHOW_LIMIT, NO_SHOW_WINDOW.days, to_her, words
    )
    return outbox._buyer_mail(order, address, (subject, body), test, "order_no_show")
