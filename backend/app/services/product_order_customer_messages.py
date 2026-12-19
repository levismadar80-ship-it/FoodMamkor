"""
Module:   product_order_customer_messages
Purpose:  «מה הלקוחות מקבלים» — the exact messages a customer gets about an
          order from this business, rendered from the same template bodies and
          builders the sender uses, with a sample order filled in.
Touches:  one read: the business's pickup location (MEH-4337). No send. Builds a transient ProductOrder that
          is never added to a session.
Does NOT: send anything (services/product_order_outbox.py), or hold any copy of
          its own: the text comes from whatsapp_template_bodies.META_BODIES and
          product_order_outbox.REVIEW_REQUEST_BODY, so a change there shows here.
Related:  app/services/product_order_outbox.py (_buyer_template, buyer_link),
          app/routers/product_order_business.py (GET /customer-messages)
History:  MEH-4034 (creation; Shopify «customer notifications» preview);
          MEH-4066 (the «נשלחה» and «closed» emails);
          MEH-4345 (ready/closed emails left out: WhatsApp only)
"""

from __future__ import annotations

from datetime import UTC, datetime, time, timedelta
from typing import TypedDict
from uuid import UUID

from sqlalchemy.orm import Session

from app.models.models import Producer
from app.models.product_orders import ProductOrder
from app.services import product_order_outbox as outbox
from app.services import whatsapp_templates as wt
from app.services.review_invite import review_invite_url
from app.services.whatsapp_template_bodies import META_BODIES, META_BUTTONS
from app.utils.clock import ISRAEL_TZ, israel_today
from app.utils.money import shekels_text

# The order every preview is filled with: pickup tomorrow 10:00–12:00, 120 ₪.
SAMPLE_ORDER_ID = UUID("00000000-0000-4000-8000-000000000000")
SAMPLE_TOTAL_AGOROT = 12000
_SAMPLE_START = time(10, 0)
_SAMPLE_HOURS = 2

# The buyer WhatsApps, in the order an order meets them. Each kind is one the
# outbox sends (outbox._buyer_template raises on any other).
WHATSAPP_KINDS = ("confirmed", "day_before", "ready", "change_proposed", "closed")


class CustomerMessage(TypedDict):
    kind: str
    channel: str
    text: str


def _sample_order(producer_id: object = None) -> ProductOrder:
    day = israel_today() + timedelta(days=1)
    start = datetime.combine(day, _SAMPLE_START, tzinfo=ISRAEL_TZ).astimezone(UTC)
    # Stored slot times are naive UTC (outbox._local adds the zone back).
    start = start.replace(tzinfo=None)
    return ProductOrder(
        id=SAMPLE_ORDER_ID,
        # MEH-4337: the business's own (her pickup address: _preview_place).
        # No status: only product_order_state assigns one (the MEH-3263 probe).
        producer_id=producer_id,
        fulfilment="pickup",
        slot_start=start,
        slot_end=start + timedelta(hours=_SAMPLE_HOURS),
        estimated_total_agorot=SAMPLE_TOTAL_AGOROT,
        delivery_fee_agorot=0,
        idempotency_key=str(SAMPLE_ORDER_ID),
    )


def _preview_place(db: Session, producer: Producer) -> str | None:
    """MEH-4337: the address a confirmed pickup would name (pickup_place),
    read from her primary location, as the sample order has no status."""
    from app.services.product_order_views import primary_pickup_address  # import cycle

    return outbox.one_line(primary_pickup_address(db, producer.id))


def _render(template: wt.WhatsAppTemplate) -> str:
    """The body as Meta shows it: {{n}} is the n-th field of the template."""
    body = META_BODIES[template.name]
    for number, field in enumerate(type(template).model_fields, start=1):
        body = body.replace("{{" + str(number) + "}}", str(getattr(template, field)))
    # The quick-reply buttons (v3 / v4) show under the text, in their order.
    buttons = META_BUTTONS.get(template.name, ())
    return body + "".join(f"\n[{button}]" for button in buttons)


def customer_messages(db: Session, producer: Producer) -> list[CustomerMessage]:
    order = _sample_order(producer.id)
    place = _preview_place(db, producer)
    # MEH-4034: the same flattening the sender applies (product_order_outbox.wa_param)
    name = outbox.wa_param(str(producer.name))
    link = outbox.buyer_link(order) or ""
    rows: list[CustomerMessage] = [
        {
            "kind": kind,
            "channel": "whatsapp",
            "text": _render(
                outbox._buyer_template(  # noqa: SLF001
                    kind,
                    order,
                    name,
                    link,
                    place if kind in ("confirmed", "ready", "day_before") else None,
                )
            ),
        }
        for kind in WHATSAPP_KINDS
    ]
    # DO NOT show the real invite link — its `rt` token lets the holder post a
    # review of this business, and the reader here is the business itself
    # (MEH-4034). The page part of the link is the same; the token is dropped.
    page = review_invite_url(producer).split("?", 1)[0]
    # The email subject (REVIEW_REQUEST_SUBJECT) is not shown: the row is the body only.
    review = outbox.REVIEW_REQUEST_BODY.format(business_name=name, link=page)
    rows.append({"kind": "review_request", "channel": "email", "text": review})
    # MEH-4066: the «נשלחה» email a buyer with an account gets, filled the
    # same way the sender fills it.
    received = outbox.RECEIVED_BODY.format(
        business_name=name,
        fulfilment=outbox._FULFILMENT[str(order.fulfilment)],  # noqa: SLF001
        day=outbox._day(order.slot_start),  # noqa: SLF001
        hours=outbox._hours_text(order),  # noqa: SLF001
        total=shekels_text(SAMPLE_TOTAL_AGOROT),
        items="",
        link=link,
    )
    # First in the list: it is the first message the buyer gets.
    rows.insert(0, {"kind": "received", "channel": "email", "text": received})
    # MEH-4345: «מוכנה» and «בוטלה» go by WhatsApp only. Their emails
    # (ready_email, closed_email) go out only when the WhatsApp cannot reach
    # the buyer, so the preview does not list them as messages she gets.
    return rows
