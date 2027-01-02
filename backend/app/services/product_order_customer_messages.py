"""
Module:   product_order_customer_messages
Purpose:  «מה הלקוחות מקבלים» — the exact messages a customer gets about an
          order from this business, rendered from the same template bodies and
          builders the sender uses, with a sample order filled in.
Touches:  one read: the business's pickup location (MEH-4337). No send. Builds a transient ProductOrder that
          is never added to a session.
Does NOT: send anything (services/product_order_outbox.py), or hold any copy of
          its own: the text comes from whatsapp_template_bodies.META_BODIES and
          product_order_copy.REVIEW_REQUEST_BODY, so a change there shows here.
Related:  app/services/product_order_outbox.py (_buyer_template, buyer_link),
          app/routers/product_order_business.py (GET /customer-messages)
History:  MEH-4034 (creation; Shopify «customer notifications» preview);
          MEH-4066 (the «נשלחה» and «closed» emails);
          MEH-4345 (ready/closed emails left out: WhatsApp only);
          MEH-4467 (a changed order, the parcel, «איך הייתה»)
"""

from __future__ import annotations

from datetime import UTC, datetime, time, timedelta
from typing import Any, TypedDict
from uuid import UUID

from sqlalchemy.orm import Session

from app.models.models import Producer
from app.models.product_orders import ProductOrder
from app.models.utc_datetime import as_utc
from app.schemas.payment_link import prepay_link
from app.services import product_order_copy
from app.services import product_order_facts as facts
from app.services import product_order_handed_message as handed_message
from app.services import product_order_moved as moved
from app.services import product_order_outbox as outbox
from app.services import product_order_update_message as update_message
from app.services import whatsapp_templates as wt
from app.services import whatsapp_button_bodies as button_bodies
from app.services.hour_ranges import text_ranges_ltr
from app.services.product_order_whatsapp_buttons import with_buttons
from app.services.product_order_guards import order_settings
from app.services.product_order_shipping import offers_shipping
from app.services.review_invite import review_invite_url
from app.services.whatsapp_template_bodies import META_BODIES, META_BUTTONS
from app.utils.clock import ISRAEL_TZ, israel_today, utc_now

# The order every preview is filled with: pickup tomorrow 10:00–12:00, 120 ₪.
SAMPLE_ORDER_ID = UUID("00000000-0000-4000-8000-000000000000")
SAMPLE_TOTAL_AGOROT = 12000
SAMPLE_ITEMS = "2 × חלה"
SAMPLE_PICKUP_CODE = "1234"
_SAMPLE_START = time(10, 0)
_SAMPLE_HOURS = 2

# The buyer WhatsApps, in the order an order meets them. Each kind is one the
# outbox sends (outbox._buyer_template raises on any other).
WHATSAPP_KINDS = (
    "received",  # MEH-4467: a buyer with no email on file
    "confirmed",
    "day_before",
    "day_of",
    "ready",
    "change_proposed",
    "late",
    "items_removed",
    "edited",
    "change_answered",
    "closed",
    "shipped",
    "review_request",  # MEH-4467: a buyer with no email on file
)
_UPDATES = ("late", "items_removed", "edited")
_ABOUT_A_CHANGE = (*_UPDATES, "change_answered")
_SAMPLE_LATE = timedelta(hours=1)
_SAMPLE_PRODUCT = "שם המוצר"


class CustomerMessage(TypedDict):
    kind: str
    channel: str
    text: str


def _sample_order(producer_id: object = None) -> ProductOrder:
    day = israel_today() + timedelta(days=1)
    start = datetime.combine(day, _SAMPLE_START, tzinfo=ISRAEL_TZ).astimezone(UTC)
    return ProductOrder(
        id=SAMPLE_ORDER_ID,
        # MEH-4337: the business's own (her pickup address: _preview_place).
        # No status: only product_order_state assigns one (the MEH-3263 probe).
        producer_id=producer_id,
        fulfilment="pickup",
        pickup_code=SAMPLE_PICKUP_CODE,
        slot_start=start,
        slot_end=start + timedelta(hours=_SAMPLE_HOURS),
        expires_at=start - timedelta(hours=_SAMPLE_HOURS),
        estimated_total_agorot=SAMPLE_TOTAL_AGOROT,
        delivery_fee_agorot=0,
        idempotency_key=str(SAMPLE_ORDER_ID),
    )


def _preview_place(db: Session, producer: Producer) -> str | None:
    """MEH-4337: the address a confirmed pickup would name (pickup_place),
    read from her primary location, as the sample order has no status."""
    from app.services.product_order_views import primary_pickup_address  # import cycle

    return facts.one_line(primary_pickup_address(db, producer.id))


def _preview_cancel(db: Session, order: ProductOrder) -> str:
    """«אפשר לבטל עד …» by the business's own notice, as outbox._cancel_line:
    the sample order has no status to read it from."""
    from app.services.product_order_actions import (  # import cycle
        cancel_deadline,
        cutoff_hours,
    )

    start = as_utc(order.slot_start)  # type: ignore[arg-type]
    until = cancel_deadline(start, cutoff_hours(db, order))
    return outbox.cancel_text(until) if utc_now() <= until else ""


def _with_the_news(order: ProductOrder) -> ProductOrder:
    """The sample order after the business ran an hour late and a product ran
    out: what the messages about a changed order are written from."""
    start, end = as_utc(order.slot_start), as_utc(order.slot_end)  # type: ignore[arg-type]  # legacy Column annotation
    order.late_from_start = start  # type: ignore[assignment]  # legacy Column annotation
    order.handover_start = start + _SAMPLE_LATE  # type: ignore[assignment]  # legacy Column annotation
    order.handover_end = end + _SAMPLE_LATE  # type: ignore[assignment]  # legacy Column annotation
    removed: Any = [
        {"name": _SAMPLE_PRODUCT, "variant_name": None, "qty": 1, "price_unit": "unit"}
    ]
    order.removed_items = removed
    order.change_accepted = True  # type: ignore[assignment]  # legacy Column annotation
    return order


def _whatsapp_kinds(db: Session, producer: Producer) -> list[str]:
    """Without the kinds whose switch is off (MEH-4467), and without «החבילה
    יצאה» for a business that sends no parcels."""
    off: set[str] = set()
    if not update_message.ORDER_UPDATES_LIVE:
        off.update(_UPDATES)
    off.update(kind for kind in moved.MOVE_KINDS if moved.held_back(kind))
    if not handed_message.REVIEW_WHATSAPP_LIVE:
        off.add("review_request")
    if not handed_message.SHIPPED_MESSAGES_LIVE or not offers_shipping(
        order_settings(db, producer.id)
    ):
        off.add("shipped")
    return [kind for kind in WHATSAPP_KINDS if kind not in off]


def _render(template: wt.WhatsAppTemplate) -> str:
    """The body as Meta shows it: {{n}} is the n-th field of the template."""
    body = META_BODIES[template.name]
    for number, field in enumerate(type(template).model_fields, start=1):
        body = body.replace("{{" + str(number) + "}}", str(getattr(template, field)))
    if template.name in button_bodies.BODIES:
        header = button_bodies.HEADERS[template.name]  # empty when it is a map
        parts = (header, body, button_bodies.FOOTER)
        body = "\n".join(part for part in parts if part)
    # The buttons show under the text, in their order.
    buttons = {**META_BUTTONS, **button_bodies.BUTTONS}.get(template.name, ())
    return body + "".join(f"\n[{button}]" for button in buttons)


def _first_choice_text(
    db: Session, order: ProductOrder, producer: Producer, usual: wt.WhatsAppTemplate
) -> str:
    """The text a buyer gets first, buttons included once they are on."""
    first = with_buttons(db, order, producer, (usual,), sample=True)[0]
    if "items" in type(first).model_fields:  # the sample order has no items
        first = first.model_copy(update={"items": SAMPLE_ITEMS})
    return _render(first)


def customer_messages(db: Session, producer: Producer) -> list[CustomerMessage]:
    from app.services.product_order_views import prepay_timing  # import cycle

    order = _sample_order(producer.id)
    changed = _with_the_news(_sample_order(producer.id))
    place = _preview_place(db, producer)
    # MEH-4034: the same flattening the sender applies (product_order_facts.wa_param)
    name = facts.wa_param(str(producer.name))
    link = facts.buyer_link(order) or ""
    rows: list[CustomerMessage] = [
        {
            "kind": kind,
            "channel": "whatsapp",
            "text": _first_choice_text(
                db,
                order,
                producer,
                outbox._buyer_template(
                    kind,
                    changed if kind in _ABOUT_A_CHANGE else order,
                    name,
                    link,
                    place if outbox.KINDS[kind].names_place else None,
                ),
            ),
        }
        for kind in _whatsapp_kinds(db, producer)
    ]
    # DO NOT show the real invite link — its `rt` token lets the holder post a
    # review of this business, and the reader here is the business itself
    # (MEH-4034). The page part of the link is the same; the token is dropped.
    page = review_invite_url(producer).split("?", 1)[0]
    # The email subject (REVIEW_REQUEST_SUBJECT) is not shown: the row is the body only.
    review = product_order_copy.REVIEW_REQUEST_BODY.format(
        business_name=name, link=page
    )
    rows.append({"kind": "review_request", "channel": "email", "text": review})
    # MEH-4066: the «נשלחה» email a buyer with an account gets, by the
    # sender's own builder.
    # The owner reads it on a page, not through the email frame.
    seller = (
        product_order_copy.RETURN_TERMS
        + product_order_copy.SELLER_LINE_NO_NUMBER.format(name=name, city="")
    )
    received = text_ranges_ltr(outbox.received_body(order, name, link))
    # MEH-4467: a buyer with an account gets the confirmation by email as well.
    confirmed = text_ranges_ltr(
        outbox.confirmed_body(
            name,
            link,
            seller,
            facts.order_facts(order, place),
            _preview_cancel(db, order),
            # The sample has no status, so pays_all_ahead cannot be asked.
            pay_ahead=prepay_link(producer.payment_info) is not None
            and prepay_timing(producer.payment_info) == "advance",
        )
    )
    after = next(i for i, row in enumerate(rows) if row["kind"] == "confirmed") + 1
    rows.insert(
        after, {"kind": "confirmed_email", "channel": "email", "text": confirmed}
    )
    # Beside the WhatsApp a buyer with no email gets instead, which is first.
    rows.insert(1, {"kind": "received", "channel": "email", "text": received})
    # MEH-4345: «מוכנה» and «בוטלה» go by WhatsApp only. Their emails
    # (ready_email, closed_email) go out only when the WhatsApp cannot reach
    # the buyer, so the preview does not list them as messages she gets.
    return rows
