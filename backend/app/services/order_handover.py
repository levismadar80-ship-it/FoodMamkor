# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   order_handover
Purpose:  MEH-4232 — one list of orders (a day, and one pickup place or one
          delivery zone) behind a private link, so the owner can hand it to
          the pickup host or the driver without her account or her other
          orders. Makes, replaces, stops and opens that link.
Touches:  DB table order_handover_links; reads product_orders and payments.
Does NOT: change an order. Does NOT send the link: the owner sends it herself.
          Does NOT show the buyer's note, email or other orders to anyone, or
          a phone, surname or address to a pickup host (Sapir 2/12: the host
          sees first name, code and quantity; the driver name, phone and
          address, and since 27/12 the code too, so the buyer's «tell the
          code to whoever brings it» holds).
Related:  routers/order_handover.py, services/order_places.py (the label the
          owner sees), frontend/lib/order-day.js groupDay (the same split)
History:  MEH-4232 (creation, 22/12/2026); MEH-4467 (the driver sees the code, 27/12)

The link dies 24 hours after the last handover on the list. The rows are read
live on each open, so a cancelled, handed or erased order is off the list at
the next refresh.
"""

import uuid
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session, selectinload

from app.models.models import Producer
from app.models.order_handover_links import OrderHandoverLink
from app.models.product_orders import ProductOrder
from app.models.utc_datetime import as_utc
from app.schemas.order_handover import HandoverListIn
from app.services import order_places
from app.services.kashrut_claim_words import public_item_name
from app.services.one_time_secret import new_token, token_hash

# REUSES: services/order_date_filter.py _day_bounds_utc — the Israel day.
from app.services.order_date_filter import _day_bounds_utc
from app.services.product_order_feed import first_name, order_window
from app.services.product_order_gift import is_gift  # MEH-4876
from app.services.product_order_paid import is_owed
from app.services.product_order_payments import payments_by_order
from app.utils.clock import utc_now

# The day sheet's own statuses (frontend loadAcceptedOrders): taken on and not
# yet handed over.
LIST_STATUSES = ("confirmed", "ready")
# A parcel goes with the deliveries, as on the day sheet (MEH-4293).
KINDS = {"pickup": ("pickup",), "delivery": ("delivery", "shipping")}
LIVE_AFTER_LAST_HANDOVER = timedelta(hours=24)


def handover_url(frontend_url: str, raw: str) -> str:
    """The token rides after `#`, so it never reaches a server or a log; the
    page sends it in a POST body (the buyer's order link does the same)."""
    return f"{frontend_url.rstrip('/')}/he/order/handover#t={raw}"


def _place_key(label: str | None, only: str | None) -> str:
    """The place as the day sheet groups it: "" for no place, and for the
    business's only place, which its screens leave unnamed (MEH-4205)."""
    text = (label or "").strip()
    return "" if text == (only or "").strip() else text


def orders_on_list(
    db: Session, producer: Producer, day: Any, fulfilment: str, place: str
) -> list[ProductOrder]:
    """The orders of one list and no other, soonest first. The driving order
    (city, street) is the page's, from the day sheet's own groupDay."""
    start, end = _day_bounds_utc(day)
    rows = db.scalars(
        select(ProductOrder)
        .where(
            ProductOrder.producer_id == producer.id,
            ProductOrder.status.in_(LIST_STATUSES),
            ProductOrder.fulfilment.in_(KINDS[fulfilment]),
            ProductOrder.slot_start >= start,
            ProductOrder.slot_start < end,
        )
        .options(selectinload(ProductOrder.items))
    ).all()
    only = order_places.only_places(db, producer)
    wanted = _place_key(place, only.get(fulfilment))
    found = [
        order
        for order in rows
        # business_view drops the label by the order's own kind, so a parcel
        # keeps it; compared the same way here.
        if _place_key(order.place_label, only.get(str(order.fulfilment)))  # type: ignore[arg-type]
        == wanted
    ]

    return sorted(found, key=lambda o: _handover_hours(o)[0])


def _handover_hours(order: ProductOrder) -> tuple[datetime, datetime]:
    start, end = order_window(order)
    return as_utc(start), as_utc(end)


def _of_list(producer: Producer, wanted: HandoverListIn, place: str) -> list[Any]:
    """The rows of one list. An unnamed list may sit under two labels: "" from
    before the business had its first place, and that place's name since."""
    return [
        OrderHandoverLink.producer_id == producer.id,
        OrderHandoverLink.day == wanted.day,
        OrderHandoverLink.fulfilment == wanted.fulfilment,
        OrderHandoverLink.place_label.in_({place, wanted.place.strip()}),
    ]


def _stored_place(db: Session, producer: Producer, wanted: HandoverListIn) -> str:
    """The label kept on the link. The business's only place is stored by its
    name, so the link still finds its orders if a second place is added."""
    place = wanted.place.strip()
    return place or order_places.only_places(db, producer).get(wanted.fulfilment, "")


def live_link(
    db: Session, producer: Producer, wanted: HandoverListIn
) -> OrderHandoverLink | None:
    place = _stored_place(db, producer, wanted)
    return db.scalars(
        select(OrderHandoverLink).where(
            *_of_list(producer, wanted, place),
            OrderHandoverLink.expires_at > utc_now(),
        )
    ).first()


def make_link(
    db: Session, producer: Producer, wanted: HandoverListIn
) -> tuple[str, datetime] | None:
    """(raw token, expiry) of a new link; an older one for the same list stops
    working. None when the list has no order or its time has passed. The raw
    token exists only in this answer."""
    place = _stored_place(db, producer, wanted)
    orders = orders_on_list(db, producer, wanted.day, wanted.fulfilment, place)
    if not orders:
        return None
    now = utc_now()
    expires_at = max(_handover_hours(o)[1] for o in orders) + LIVE_AFTER_LAST_HANDOVER
    if expires_at <= as_utc(now):
        return None
    raw, stored = new_token()
    fresh = {"token_hash": stored, "expires_at": expires_at, "updated_at": now}
    db.execute(
        delete(OrderHandoverLink).where(
            *_of_list(producer, wanted, place),
            OrderHandoverLink.place_label != place,
        )
    )
    # One statement, so two taps at once leave one row and no error.
    db.execute(
        insert(OrderHandoverLink)
        .values(
            id=uuid.uuid4(),
            producer_id=producer.id,
            day=wanted.day,
            fulfilment=wanted.fulfilment,
            place_label=place,
            created_at=now,
            **fresh,
        )
        .on_conflict_do_update(constraint="uq_order_handover_links_list", set_=fresh)
    )
    db.commit()
    return raw, expires_at


def stop_link(db: Session, producer: Producer, wanted: HandoverListIn) -> None:
    place = _stored_place(db, producer, wanted)
    db.execute(delete(OrderHandoverLink).where(*_of_list(producer, wanted, place)))
    db.commit()


def forget_links(db: Session, producer_id: object) -> None:
    """Delete every link of the business inside the caller's transaction (no
    commit). Owner detach uses it, like product_order_feed.forget_feed."""
    db.execute(
        delete(OrderHandoverLink).where(OrderHandoverLink.producer_id == producer_id)
    )


def _collect(
    order: ProductOrder, logged: list[dict[str, Any]]
) -> tuple[int | None, bool]:
    """(what is left to pay, whether it may still change). A deposit the
    business logged is taken off."""
    # MEH-4876: the buyer pays for a gift, never the person at the door.
    if not is_owed(order) or is_gift(order):
        return None, False
    goods = order.final_total_agorot
    estimate = goods is None and (
        bool(order.is_custom) or any(line.price_is_estimate for line in order.items)
    )
    if goods is None:
        goods = order.estimated_total_agorot
    total = int(goods or 0) + int(order.delivery_fee_agorot or 0)
    left = total - sum(int(p["amount_agorot"]) for p in logged)
    return (left, estimate) if left > 0 else (None, False)


def _holder_view(
    order: ProductOrder, logged: list[dict[str, Any]], *, pickup: bool
) -> dict[str, Any]:
    collect, estimate = _collect(order, logged)
    shared = {
        "fulfilment": order.fulfilment,
        "slot_start": as_utc(order.slot_start),  # type: ignore[arg-type]
        "slot_end": as_utc(order.slot_end),  # type: ignore[arg-type]
        "time_coordinated": bool(order.time_coordinated),
        "handover_start": order.handover_start,
        "handover_end": order.handover_end,
        "items": [
            {
                "name": public_item_name(order.producer, line.name),  # MEH-2572
                "variant_name": line.variant_name,
                "options": [
                    {"name": o["name"], "qty": o.get("qty") or 1}
                    for o in line.options or []
                ],
                "qty": line.qty,
                "price_unit": line.price_unit,
            }
            for line in order.items
        ],
        "is_custom": bool(order.is_custom),
        # The site sends no code to a buyer whose order the business typed
        # in, so neither the host nor the driver may ask her for one.
        "pickup_code": None if order.source == "owner" else order.pickup_code,
        "guests": order.guests,
        "collect_agorot": collect,
        "collect_is_estimate": estimate,
    }
    if pickup:
        return {
            **shared,
            "customer_name": first_name(order),
        }
    return {
        **shared,
        # MEH-4876: a gift goes to its recipient, so the driver gets that name
        # and phone and not the buyer's.
        "is_gift": is_gift(order),
        "customer_name": order.gift_recipient_name or order.customer_name or "",
        "customer_phone": order.gift_recipient_phone or order.customer_phone,
        "delivery_address": order.delivery_address,
        "delivery_city": order.delivery_city,
    }


def open_list(db: Session, raw: str) -> dict[str, Any] | None:
    """What the link's holder sees, or None for an unknown, stopped or expired
    link (the route answers all three alike)."""
    link = db.scalars(
        select(OrderHandoverLink).where(
            OrderHandoverLink.token_hash == token_hash(raw),
            OrderHandoverLink.expires_at > utc_now(),
        )
    ).first()
    producer = db.get(Producer, link.producer_id) if link is not None else None
    if link is None or producer is None:
        return None
    kind = str(link.fulfilment)
    orders = orders_on_list(db, producer, link.day, kind, str(link.place_label))
    payments = payments_by_order(db, [o.id for o in orders])
    return {
        "business_name": producer.name,
        "day": link.day,
        "fulfilment": kind,
        "place_label": link.place_label or None,
        "expires_at": link.expires_at,
        "orders": [
            _holder_view(o, payments.get(str(o.id), []), pickup=kind == "pickup")
            for o in orders
        ],
    }
