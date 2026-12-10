"""
Module:   product_order_views
Purpose:  Turn an order row into what its two readers may see: the buyer
          (opened with a token: phone masked, no street address, the pickup
          code only while it is usable) and the business (the full contact
          details it needs to hand the order over, never the pickup code).
Touches:  Reads product_orders and its lines; reads the business name and,
          for a confirmed pickup, its primary location. Writes nothing.
Does NOT: decide who may read — the routes resolve the order first.
Related:  app/schemas/product_order_buy.py (BuyerOrderOut, BusinessOrderOut)
History:  MEH-3263 (creation; stage 2b of MEH-3216); MEH-3216 stage 5a
          (pickup_address for the buyer's status page); MEH-4008
          (seller_id_number, the seller's details after the order); MEH-4038
          (owner_note, business_view only)
"""

from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy.orm import Session

from app.models.catalog import ProducerLocation
from app.models.models import Producer
from app.schemas.payment_link import prepay_link as stored_prepay_link  # MEH-4199
from app.models.product_orders import (
    PRODUCT_ORDER_CODE_STATUSES,
    ProductOrder,
    ProductOrderEvent,
)
from app.services.producer_images import first_image  # MEH-4066
from app.services.producer_listing import is_business_row
from app.services.product_order_actions import buyer_can_cancel, cutoff_hours
from app.services.product_order_menu import seller_id_number
from app.services.product_order_paid import is_owed  # MEH-3962
from app.services.review_invite import review_invite_url
from app.utils.clock import utc_now
from app.services.address_line import address_line  # MEH-3959
from app.services import order_places  # MEH-4205
from app.services.product_order_customers import customer_order_counts  # MEH-3962
from app.services.product_order_payments import payments_by_order  # MEH-3962
from app.services.product_order_margin import order_margin  # MEH-3962

# A token never expires on its own, so the page behind it stops answering a
# while after the order closed: it holds a name and a city. Except by id for
# the order's own account (MEH-4122, product_order_buyer_scope.visible_after_close).
BUYER_VIEW_AFTER_CLOSE = timedelta(days=30)

_VISIBLE_PHONE_DIGITS = 2


def _aware(value: datetime | None) -> datetime | None:
    return None if value is None else value.replace(tzinfo=UTC)


def mask_phone(phone: str) -> str:
    """ "972501234567" -> "••••••••••67": enough to recognise one's own number,
    not enough to learn someone else's."""
    if len(phone) <= _VISIBLE_PHONE_DIGITS:
        return "•" * len(phone)
    hidden = len(phone) - _VISIBLE_PHONE_DIGITS
    return "•" * hidden + phone[-_VISIBLE_PHONE_DIGITS:]


def buyer_view_expired(order: ProductOrder, now: datetime) -> bool:
    return bool(
        order.closed_at is not None and order.closed_at < now - BUYER_VIEW_AFTER_CLOSE
    )


def _line_image(line: Any) -> str | None:
    """MEH-4518: the line's product photo as it is now, https only.

    The photo is read live, not stored on the line: a product's picture is not
    part of what was agreed, so the owner and the buyer see the current one.
    The owner's list loads the products with the lines (selectinload); a
    single-order view reads each distinct product once (lazy many-to-one)."""
    product = line.product if line.product_id is not None else None
    url = getattr(product, "image_url", None)
    return url if isinstance(url, str) and url.startswith("https://") else None


def _common(order: ProductOrder) -> dict[str, Any]:
    proposal = None
    if order.status == "change_proposed":
        proposal = {
            "slot_start": _aware(order.proposed_slot_start),  # type: ignore[arg-type]
            "slot_end": _aware(order.proposed_slot_end),  # type: ignore[arg-type]
            "total_agorot": order.proposed_total_agorot,
            "note": order.proposal_note,
        }
    return {
        "id": order.id,
        "producer_id": order.producer_id,
        "status": order.status,
        "fulfilment": order.fulfilment,
        "slot_start": _aware(order.slot_start),  # type: ignore[arg-type]
        "slot_end": _aware(order.slot_end),  # type: ignore[arg-type]
        # MEH-4012: a day order and the hour agreed for it, if any.
        "time_coordinated": bool(order.time_coordinated),
        "handover_start": _aware(order.handover_start),  # type: ignore[arg-type]
        "handover_end": _aware(order.handover_end),  # type: ignore[arg-type]
        "items": [
            {
                "product_id": line.product_id,  # MEH-3764
                "variant_id": line.variant_id,
                "name": line.name,
                "variant_name": line.variant_name,  # MEH-3617
                "note": line.note,  # MEH-4073
                "qty": line.qty,
                "unit_price_agorot": line.unit_price_agorot,
                "price_unit": line.price_unit,
                "price_is_estimate": line.price_is_estimate,
                "contains_alcohol": line.contains_alcohol,
                "image_url": _line_image(line),  # MEH-4518
            }
            for line in order.items
        ],
        "estimated_total_agorot": order.estimated_total_agorot,
        "final_total_agorot": order.final_total_agorot,
        "delivery_fee_agorot": order.delivery_fee_agorot,
        "delivery_city": order.delivery_city,
        "place_label": order.place_label,  # MEH-4180
        "customer_name": order.customer_name,
        "note": order.note,
        "proposal": proposal,
        "created_at": _aware(order.created_at),  # type: ignore[arg-type]
        "expires_at": _aware(order.expires_at),  # type: ignore[arg-type]
        # MEH-3933: "active" / "stopped" for an order of a weekly repeat.
        "repeat": order.repeat.state if order.repeat is not None else None,
        # MEH-4390: a custom request, its guests and the buyer's own photo.
        "is_custom": bool(order.is_custom),
        "guests": order.guests,
        "inspiration_image_url": order.inspiration_image_url,
    }


def pickup_address(db: Session, order: ProductOrder) -> str | None:
    """Where to pick a confirmed order up: the business's primary location,
    as public as she made it. An `approximate` location gives the city only
    (a home business that keeps her street off the site keeps it off here
    too; the buyer can ask her). None for a delivery, or before the order is
    confirmed."""
    if order.fulfilment != "pickup" or order.status not in PRODUCT_ORDER_CODE_STATUSES:
        return None
    # MEH-4180: an order made at a pickup point is picked up there; a point
    # removed since leaves its text on the order.
    if order.pickup_location_id is not None:
        loc = (
            db.query(ProducerLocation)
            .filter(
                ProducerLocation.producer_id == order.producer_id,
                ProducerLocation.id == order.pickup_location_id,
            )
            .first()
        )
        return _location_text(loc)
    if order.place_label:
        return str(order.place_label)
    return primary_pickup_address(db, order.producer_id)


def primary_pickup_address(db: Session, producer_id: object) -> str | None:
    """The business's primary location, as public as she made it (city only
    for an approximate one). MEH-4337: also what the owner's «מה הלקוחות
    מקבלים» preview shows, without a real order behind it."""
    loc = (
        db.query(ProducerLocation)
        .filter(
            ProducerLocation.producer_id == producer_id,
            ProducerLocation.is_primary.is_(True),
        )
        # Deterministic if a business ever ends up with two primary rows.
        .order_by(ProducerLocation.created_at, ProducerLocation.id)
        .first()
    )
    return _location_text(loc)


def _location_text(loc: ProducerLocation | None) -> str | None:
    if loc is None:
        return None
    # Legacy untyped model: read the columns as plain values.
    address: str | None = loc.address  # type: ignore[assignment]
    city: str | None = loc.city  # type: ignore[assignment]
    if loc.location_precision != "exact" or not address:
        return city or None
    return address_line(address, city)


def review_url(producer: Producer | None, order: ProductOrder) -> str | None:
    """MEH-3620: the verified-review link, once the order was handed over and
    only for a live business (the page the link opens exists only then).
    is_business_row(), not a bare status check: a seeded test business has no
    public page either (MEH-2952)."""
    if order.status != "handed" or producer is None or not is_business_row(producer):
        return None
    return review_invite_url(producer)


# MEH-3976: the closes whose note the business writes for the buyer.
_NOTE_TO_BUYER_STATUSES = ("declined", "cancelled")


def business_note(db: Session, order: ProductOrder) -> str | None:
    """The note the business wrote with its decline or cancel. The decline
    dialog asks for «הסיבה, כפי שהלקוח יראה אותה»; a system or buyer close
    shows none."""
    if order.status not in _NOTE_TO_BUYER_STATUSES:
        return None
    event = (
        db.query(ProductOrderEvent)
        .filter(
            ProductOrderEvent.order_id == order.id,
            ProductOrderEvent.to_status == order.status,
        )
        .order_by(ProductOrderEvent.created_at.desc())
        .first()
    )
    # The business's words, or an admin's acting for it through the same
    # dialog. A system note is internal wording, not a message to the buyer.
    if event is None or event.actor not in ("business", "admin"):
        return None
    note = str(event.note or "").strip()
    return note or None


def prepay_timing(info: Any) -> str | None:
    """The stored timing ("advance" / "deposit") that goes with a prepay link."""
    timing = info.get("timing") if isinstance(info, dict) else None
    return timing if isinstance(timing, str) else None


def order_prepay_link(producer: Any, order: ProductOrder) -> str | None:
    """MEH-4199: the business's prepay link on this order, or None. Shown only
    when the business takes payment ahead (payment_link.prepay_link), the
    order is taken on and not marked paid (is_owed), and the amount is final:
    a price still estimated, with no final total, would ask for a wrong sum.
    Read live, as the rescue page does (rescue_reads)."""
    if producer is None or not is_owed(order):
        return None
    # MEH-4390: a custom request has no price until the buyer accepts one.
    estimated = bool(order.is_custom) or any(
        line.price_is_estimate for line in order.items
    )
    if estimated and order.final_total_agorot is None:
        return None
    return stored_prepay_link(producer.payment_info)


def buyer_view(db: Session, order: ProductOrder) -> dict[str, Any]:
    producer = db.query(Producer).filter(Producer.id == order.producer_id).first()
    name = producer.name if producer is not None else None
    link = order_prepay_link(producer, order)  # MEH-4199
    usable = order.status in PRODUCT_ORDER_CODE_STATUSES
    return {
        **_common(order),
        "producer_name": name or "",
        # MEH-4066: the row photo in «ההזמנות שלי» (same pick as the cards).
        "producer_image_url": first_image(producer.images)
        if producer is not None
        else None,
        "review_url": review_url(producer, order),
        "pickup_address": pickup_address(db, order),
        "phone_masked": mask_phone(str(order.customer_phone)),
        "pickup_code": order.pickup_code if usable else None,
        "can_cancel": buyer_can_cancel(order, cutoff_hours(db, order), utc_now()),
        "business_note": business_note(db, order),
        # MEH-4008: the seller's number, behind «פרטי המוכר» on the page.
        "seller_id_number": seller_id_number(db, order.producer_id),
        "prepay_link": link,  # MEH-4199
        "prepay_timing": prepay_timing(producer.payment_info)
        if link and producer
        else None,
    }


def business_view(  # noqa: PLR0913 — a list prefetches counts and payments once for all orders
    db: Session,
    order: ProductOrder,
    only: dict[str, str] | None = None,
    *,
    counts: dict[str, int] | None = None,
    payments: dict[str, list[dict[str, Any]]] | None = None,
    owner: bool = False,
) -> dict[str, Any]:
    """The owner's view. `only` is order_places.only_places for the order's
    business, `counts` product_order_customers.customer_order_counts and
    `payments` product_order_payments.payments_by_order; a list passes all
    three once for all its orders. `owner` is the business owner herself:
    only she gets `margin`, never her order staff (MEH-3962)."""
    if only is None:
        only = order_places.only_places(db, order.producer)
    if counts is None:
        counts = customer_order_counts(
            db, order.producer_id, [str(order.customer_phone)]
        )
    if payments is None:
        payments = payments_by_order(db, [order.id])
    logged = payments.get(str(order.id), [])
    return {
        **_common(order),
        # MEH-4205: not the business's one place of that kind, so the order
        # card and the day sheet name a place only when it tells orders apart.
        "place_label": (
            None
            if order.place_label == only.get(str(order.fulfilment))
            else order.place_label
        ),
        "customer_phone": order.customer_phone,
        "delivery_address": order.delivery_address,
        "age_declared": order.age_declared,
        "has_estimate": any(line.price_is_estimate for line in order.items),
        # MEH-4038: here and nowhere in _common / buyer_view — the buyer never
        # sees the business's private note.
        "owner_note": order.owner_note,
        # MEH-3962; the buyer's view omits both
        "paid_at": _aware(order.paid_at),  # type: ignore[arg-type]
        "owed": is_owed(order),
        # MEH-4200: "owner" = the business added it itself (phone, WhatsApp).
        "source": order.source,
        # Refs MEH-3962: her orders with this business, this one included; the
        # card tags a repeat customer. 0 when the phone was erased.
        "customer_orders": counts.get(str(order.customer_phone), 0),
        # MEH-3962: the business's payment log (a deposit, the balance).
        "payments": logged,
        "paid_agorot": sum(p["amount_agorot"] for p in logged),
        "margin": order_margin(order) if owner else None,  # MEH-3962: «נשאר לכם»
    }
