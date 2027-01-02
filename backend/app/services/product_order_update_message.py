# guard-ok: backend/pyproject.toml is edit-denied for CC, so this file cannot be added to [tool.mypy].files here
"""
Module:   product_order_update_message
Purpose:  The buyer hears that her confirmed order changed: the business runs
          late, a product ran out and came off, the business edited the order,
          or it answered her request to move it. One WhatsApp template
          (product_order_updated_v1) with one sentence per change, and the
          email of an edit or an answer for a buyer the WhatsApp cannot reach.
          While ORDER_UPDATES_LIVE is off only the emails that were there
          before go out: a delay, and a product that came off.
Touches:  product_order_notifications (through product_order_outbox._owe).
Does NOT: send or commit: product_order_outbox does. Does NOT hold the email of
          a delay (product_order_late) or of a sold-out product
          (product_order_items_removed_email). Does NOT reach the buyer of an
          order the business added itself: she gave her number to the business.
Related:  app/services/product_order_news.py (while each one is still news)
History:  MEH-4467 (creation; Sapir 29/12/2026, instead of «no template» 26/12)
"""

from __future__ import annotations

from datetime import datetime, timedelta
from types import ModuleType
from typing import Any, cast

from sqlalchemy.orm import Session

from app.models import Producer, User
from app.models.product_orders import PRODUCT_ORDER_ACCEPTED_STATUSES, ProductOrder
from app.models.utc_datetime import as_utc
from app.services import product_order_facts as facts
from app.services import product_order_moved as moved
from app.services import product_order_outbox as outbox
from app.services import whatsapp_templates as wt
from app.services.buyer_language import buyer_words
from app.services.outbound_guard import scheduled_send_blocked
from app.services.product_order_copy import PRICE_CHANGED_NOTE, _no_links
from app.services.product_order_handover import agreed_end, agreed_start
from app.services.product_order_paid import to_pay_agorot
from app.utils.clock import utc_now
from app.utils.money import shekels_text

# The WhatsApp about a changed order, and the email of an edit. Off: new order
# messages wait for Sapir's word. Turn on once Meta approved
# product_order_updated_v1, and run scripts/shared_constants.py: the screens
# read it (order_updates_live).
ORDER_UPDATES_LIVE = False
# Changes made one after the other (two products that ran out, an edit fixed at
# once) reach the buyer as one message.
SETTLES_AFTER = timedelta(minutes=5)
# An edit of the products this close before the last change belongs to it.
_SAME_EDIT = timedelta(hours=1)
# Of the 200 characters Meta's parameter gets, the sum keeps its place.
_ITEMS_MAX_LEN = 130


def owe_update(
    db: Session, order: ProductOrder, kind: str, after: timedelta = SETTLES_AFTER
) -> bool:
    """True when the buyer will be told. The message says the order as it is
    when it is sent, so one that already went out is owed again."""
    if moved.held_back(kind):
        return False
    if kind not in moved.MOVE_KINDS and not ORDER_UPDATES_LIVE:
        return _owe_email_as_before(db, order, kind)
    if (
        str(order.status) not in PRODUCT_ORDER_ACCEPTED_STATUSES
        or str(order.source) != "site"
        or not order.customer_phone
        or scheduled_send_blocked()
    ):
        return False
    outbox._owe(db, order, kind, ("whatsapp",), utc_now() + after, again=True)
    return True


def _owe_email_as_before(db: Session, order: ProductOrder, kind: str) -> bool:
    """An edit has no email of its own while the switch is off."""
    from app.services import product_order_items_removed_email as removed_email
    from app.services import product_order_late as late_message  # import cycle

    if kind == "items_removed":
        return removed_email.owe_items_removed(db, order)
    if kind == "late":
        return late_message.owe_late_email(db, order)
    return False


def refusal(*_facts: object) -> str | None:
    return None if ORDER_UPDATES_LIVE else outbox.SWITCHED_OFF


def _new_total_text(order: ProductOrder, words: ModuleType) -> str:
    if order.paid_at is not None:
        return ""  # a sum beside «שולם» reads as asking for it again
    guessed = order.final_total_agorot is None and any(
        line.price_is_estimate for line in order.items
    )
    return str(
        words.ORDER_UPDATE_TOTAL.format(
            approx=words.ITEMS_REMOVED_UP_TO if guessed else "",
            total=shekels_text(to_pay_agorot(order)),
        )
    )


def _item_name(item: dict[str, Any]) -> str:
    # As the email says it: a link in a name never becomes a button.
    name, size = _no_links(str(item["name"])), item.get("variant_name")
    return f"{name} · {_no_links(str(size))}" if size else name


def late(
    order: ProductOrder, name: str, link: str, _place: str | None, words: ModuleType
) -> wt.WhatsAppTemplate:
    from app.services.product_order_late import late_from  # import cycle

    now = (agreed_start(order), agreed_end(order))
    was = late_from(order) or now
    update = words.ORDER_UPDATE_LATE.format(
        starts=facts._hhmm(now[0]),
        ends=facts._hhmm(now[1]),
        was_starts=facts._hhmm(was[0]),
        was_ends=facts._hhmm(was[1]),
    )
    return wt.ProductOrderUpdatedV1(business_name=name, update=update, link=link)


def items_removed(
    order: ProductOrder, name: str, link: str, _place: str | None, words: ModuleType
) -> wt.WhatsAppTemplate:
    removed = cast("list[dict[str, Any]]", order.removed_items or [])
    # One product in two lines (with and without a topping) is named once, and
    # the last to run out comes first: a long list is cut at its end.
    items = ", ".join(dict.fromkeys(_item_name(item) for item in reversed(removed)))
    update = words.ORDER_UPDATE_REMOVED.format(
        items=wt.flatten_wa_param(items, _ITEMS_MAX_LEN)
    ) + _new_total_text(order, words)
    return wt.ProductOrderUpdatedV1(business_name=name, update=update, link=link)


def _what_was_edited(order: ProductOrder) -> str:
    """«items» or «price»: a change of the products says more than the price
    that moved with it, also when the price was set again a moment later."""
    from app.services.product_order_late import LATE_NOTE  # import cycle

    said_already = (LATE_NOTE, moved.MOVED_NOTE)
    edits = [
        (as_utc(cast(datetime, event.created_at)), str(event.note or ""))
        for event in order.events
        if event.from_status == event.to_status
        and not str(event.note or "").startswith(said_already)
    ]
    if not edits:
        return "items"
    last = max(at for at, _ in edits)
    recent = [note for at, note in edits if at >= last - _SAME_EDIT]
    only_price = all(note.startswith(PRICE_CHANGED_NOTE) for note in recent)
    return "price" if only_price else "items"


def edited(
    order: ProductOrder, name: str, link: str, _place: str | None, words: ModuleType
) -> wt.WhatsAppTemplate:
    said = {"items": words.ORDER_UPDATE_ITEMS, "price": words.ORDER_UPDATE_PRICE}
    update = said[_what_was_edited(order)] + _new_total_text(order, words)
    return wt.ProductOrderUpdatedV1(business_name=name, update=update, link=link)


def write_edited(
    db: Session, order: ProductOrder, producer: Producer, buyer: User | None, test: bool
) -> outbox._Message | str:
    """The order as it is now."""
    if not ORDER_UPDATES_LIVE:
        return outbox.SWITCHED_OFF
    address, link = outbox._buyer_address(buyer), facts.buyer_link(order)
    if address is None or link is None:
        return "no_address"
    words = buyer_words(order)
    name = facts.wa_param(str(producer.name))
    body = words.EDITED_BODY[_what_was_edited(order)].format(
        business_name=name,
        facts=facts.order_facts(order, words=words, total_line=words.EDITED_TOTAL_LINE),
        cancel=outbox._cancel_line(db, order, words),
        link=link,
    )
    subject = words.EDITED_SUBJECT.format(business_name=name)
    return outbox._buyer_mail(order, address, (subject, body), test, "order_edited")


def answered(
    order: ProductOrder, name: str, link: str, _place: str | None, words: ModuleType
) -> wt.WhatsAppTemplate:
    update = words.ORDER_UPDATE_ANSWERED[order.change_answer == "accepted"]
    return wt.ProductOrderUpdatedV1(business_name=name, update=update, link=link)


def write_answered(
    db: Session, order: ProductOrder, producer: Producer, buyer: User | None, test: bool
) -> outbox._Message | str:
    """What the business answered to her request, and the order as it stands."""
    address, link = outbox._buyer_address(buyer), facts.buyer_link(order)
    if address is None or link is None:
        return "no_address"
    words, accepted = buyer_words(order), order.change_answer == "accepted"
    name = facts.wa_param(str(producer.name))
    body = words.ANSWERED_BODY.format(
        update=words.ORDER_UPDATE_ANSWERED[accepted],
        facts=facts.order_facts(order, words=words),
        cancel=outbox._cancel_line(db, order, words),
        link=link,
    )
    subject = words.ANSWERED_SUBJECT[accepted].format(business_name=name)
    return outbox._buyer_mail(order, address, (subject, body), test, "order_answered")
