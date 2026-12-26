# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   billing_signals
Purpose:  The admin's list of things worth a look before a commission is
          charged: orders a business cancelled after accepting them, those it then
          entered itself for the same customer, orders whose delivery fee is
          higher than the goods (the commission is on the goods), «לא הגיע»
          marks and how many the customer contests, what customers answered,
          events and workshops called off with sign-ups on them, and businesses
          that share a phone or an email and both sell through the site.
Touches:  reads product_orders, product_order_events, billable_events and the
          businesses' contact details (through identity_nightly_scan).
Does NOT: decide anything: no charge, block, message or ranking reads this.
          Every line here has an innocent explanation as well. It names
          businesses and counts, never a customer. Test businesses are left out.
Related:  app/routers/billing.py (GET /admin/billing/signals) ·
          frontend/components/admin/BillingSignals.jsx ·
          tests/test_meh3180_billing_signals.py
History:  MEH-3180 (Sapir, 24/12/2026).
"""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import case, func
from sqlalchemy.orm import Session, aliased

from app.models.billing import BillableEvent
from app.models.models import Producer
from app.models.product_orders import ProductOrder, ProductOrderEvent
from app.services.business_identity import EMAIL, PHONE
from app.services.identity_nightly_scan import find_pairs
from app.services.product_order_buyer_answer import uncontested
from app.utils.clock import utc_now

WINDOW_DAYS = 90
# How close to the cancel the business entered an order for the same phone.
REENTERED_WITHIN = timedelta(days=7)
_SIGN_UPS = ("event_registration", "experience_registration")
# What puts a business on the list, and the order of the list: most first.
_COUNTS = (
    "cancelled_orders",
    "reentered_orders",
    "high_delivery_fee",
    "no_shows",
    "not_received",
    "paid_more",
    "received_though_cancelled",
    "called_off_items",
)


def _count_if(condition: Any) -> Any:
    return func.coalesce(func.sum(case((condition, 1), else_=0)), 0)


def _order_counts(db: Session, since: datetime) -> dict[Any, dict[str, int]]:
    """Per business, the site orders it accepted whose time fell in the window."""
    by_business = (
        db.query(ProductOrderEvent.id)
        .filter(
            ProductOrderEvent.order_id == ProductOrder.id,
            ProductOrderEvent.to_status == "cancelled",
            ProductOrderEvent.actor == "business",
        )
        .exists()
    )
    # One the customer had said she can't come to is not the business's doing.
    cancelled = (
        (ProductOrder.status == "cancelled")
        & by_business
        & ProductOrder.arrival_cant_at.is_(None)
    )
    # Its own order for the same phone, entered around the cancel: before it or
    # after it. An owner's order carries no commission.
    own = aliased(ProductOrder)
    reentered = (
        db.query(own.id)
        .filter(
            own.producer_id == ProductOrder.producer_id,
            own.customer_phone == ProductOrder.customer_phone,
            own.customer_phone != "",  # a deleted customer
            own.source == "owner",
            own.status != "cancelled",
            own.created_at >= ProductOrder.closed_at - REENTERED_WITHIN,
            own.created_at <= ProductOrder.closed_at + REENTERED_WITHIN,
        )
        .exists()
    )
    no_show = ProductOrder.status == "no_show"
    goods = func.coalesce(
        ProductOrder.final_total_agorot, ProductOrder.estimated_total_agorot
    )
    high_fee = ProductOrder.status.notin_(("cancelled", "no_show")) & (
        ProductOrder.delivery_fee_agorot > goods
    )
    answer = ProductOrder.buyer_answer
    rows = (
        db.query(
            ProductOrder.producer_id,
            func.count(ProductOrder.id).label("accepted_orders"),
            _count_if(cancelled).label("cancelled_orders"),
            _count_if(cancelled & reentered).label("reentered_orders"),
            _count_if(high_fee).label("high_delivery_fee"),
            _count_if(no_show).label("no_shows"),
            _count_if(no_show & ~uncontested()).label("contested_no_shows"),
            _count_if(answer == "not_received").label("not_received"),
            _count_if(answer == "paid_more").label("paid_more"),
            _count_if(cancelled & (answer == "received")).label(
                "received_though_cancelled"
            ),
        )
        .join(Producer, Producer.id == ProductOrder.producer_id)
        .filter(
            Producer.is_test.is_(False),
            ProductOrder.source == "site",
            ProductOrder.confirmed_at.isnot(None),
            ProductOrder.slot_start >= since,
            ProductOrder.slot_start < utc_now(),
        )
        .group_by(ProductOrder.producer_id)
    )
    return {
        row.producer_id: {
            key: int(value)
            for key, value in row._mapping.items()
            if key != "producer_id"
        }
        for row in rows
    }


def _called_off_items(db: Session, since: datetime) -> dict[Any, dict[str, int]]:
    """Per business, the events and workshops cancelled or deleted before they
    took place with sign-ups on them. `cancel_item_signups` voids all rows of
    the item in one statement, so they carry the very same `voided_at`; a
    sign-up cancelled by itself is a row alone, and so is every one when the
    site takes a business off. Not told apart: an item called off with a single
    sign-up (not listed), and one an admin called off for the business."""
    rows = (
        db.query(BillableEvent.producer_id, func.count(BillableEvent.id))
        .join(Producer, Producer.id == BillableEvent.producer_id)
        .filter(
            Producer.is_test.is_(False),
            BillableEvent.kind.in_(_SIGN_UPS),
            BillableEvent.status == "voided",
            BillableEvent.voided_at >= since,
        )
        .group_by(
            BillableEvent.producer_id, BillableEvent.kind, BillableEvent.voided_at
        )
        .having(func.count(BillableEvent.id) > 1)
    )
    found: dict[Any, dict[str, int]] = defaultdict(
        lambda: {"called_off_items": 0, "called_off_sign_ups": 0}
    )
    for producer_id, sign_ups in rows:
        found[producer_id]["called_off_items"] += 1
        found[producer_id]["called_off_sign_ups"] += int(sign_ups)
    return dict(found)


def _shared(db: Session, since: datetime) -> dict[Any, list[str]]:
    """Businesses with one phone or email that BOTH sold through the site: the
    monthly amount a charge starts from is per business, so two pages of one
    owner can each stay under it. Two pages where only one sells are the
    nightly duplicate email's, not this list's."""
    sellers = {
        producer_id
        for (producer_id,) in db.query(BillableEvent.producer_id)
        .filter(
            BillableEvent.producer_id.isnot(None),
            BillableEvent.status == "counted",
            BillableEvent.occurred_at >= since,
        )
        .distinct()
    }
    found: dict[Any, list[str]] = defaultdict(list)
    if len(sellers) < 2:  # noqa: PLR2004 — a pair needs two
        return found
    for pair in find_pairs(db, among=sellers):
        first, second = pair.ids
        if {PHONE, EMAIL} & set(pair.reasons):
            found[first].append(pair.names[1])
            found[second].append(pair.names[0])
    return found


def signals(db: Session) -> dict[str, Any]:
    """Every business with at least one of these in the last WINDOW_DAYS."""
    since = utc_now() - timedelta(days=WINDOW_DAYS)
    orders, deleted, shared = (
        _order_counts(db, since),
        _called_off_items(db, since),
        _shared(db, since),
    )
    empty = {
        **dict.fromkeys(_COUNTS, 0),
        "accepted_orders": 0,
        "contested_no_shows": 0,
        "called_off_sign_ups": 0,
    }
    rows = [
        {
            "producer_id": producer_id,
            **empty,
            **orders.get(producer_id, {}),
            **deleted.get(producer_id, {}),
            "shares_contact_with": sorted(shared.get(producer_id, [])),
        }
        for producer_id in {*orders, *deleted, *shared}
    ]
    rows = [r for r in rows if r["shares_contact_with"] or any(r[c] for c in _COUNTS)]
    listed = [r["producer_id"] for r in rows]
    names: dict[Any, str] = {
        producer_id: name
        for producer_id, name in db.query(Producer.id, Producer.name).filter(
            Producer.id.in_(listed)
        )
    }
    for row in rows:
        row["name"] = names[row["producer_id"]]
    rows.sort(
        key=lambda r: (
            -sum(r[c] for c in _COUNTS) - len(r["shares_contact_with"]),
            r["name"],
        )
    )
    return {"days": WINDOW_DAYS, "rows": rows}
