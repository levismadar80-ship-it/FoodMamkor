# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   product_order_export
Purpose:  MEH-3962 — the rows behind «הורדת קבצים»: one Israel month or one
          whole year of a business's orders, whatever became of them (product
          orders, joins of its group buys, reserved surprise bags), and the
          payments it recorded in that time.
Touches:  reads product_orders, product_order_items, product_order_payments,
          group_buys, group_buy_commits, rescue_offers, rescue_orders.
          Writes nothing.
Does NOT: write the file (frontend/lib/order-export.js does, with the site's
          own words for a status), sum anything, or give the customer's phone
          or address: the file is for the books, and it leaves the site. A
          join or a bag carries its pickup code and never a name, as on the
          business's own screens (MEH-1651). Does NOT include sign-ups to
          workshops and events (RegistrationsList has their file), or a join
          the customer left: leaving deletes the row.
Related:  services/product_order_month_report.py (the month's sums; the same
          payment rows and the same month edges)
History:  MEH-3962 follow-up (creation, 25/12/2026) · group buys and surprise
          bags in the same file (25/12/2026)
"""

from typing import Any
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import func
from sqlalchemy.orm import Session, selectinload

from app.api_errors import api_error_detail
from app.models.models import GroupBuy, GroupBuyCommit, ProducerLocation
from app.models.product_order_payments import ProductOrderPayment
from app.models.product_orders import ProductOrder
from app.models.rescue import RescueOffer, RescueOrder
from app.models.utc_datetime import as_utc
from app.services.billing_summary import Month
from app.services.group_buy_pricing import (
    committed_units,
    participant_unit_price,
    priced_at_close,
)
from app.services.product_order_month import _utc_naive
from app.services.product_order_month_report import (
    MAX_ORDERS,
    MAX_PAYMENTS,
    _israel_day,
    _payments,
)
from app.services.product_order_paid import to_pay_agorot

YEAR_CHARS = 4
AGOROT = 100
TOO_MANY_DETAIL = api_error_detail(
    "orders_export_too_many",
    "יש יותר מדי הזמנות לקובץ אחד. אפשר להוריד חודש אחד בכל פעם.",
)


def parse_period(text: str) -> tuple[Month, Month]:
    """`YYYY-MM` or `YYYY` → its first and last month. ValueError otherwise."""
    if len(text) == YEAR_CHARS:
        return Month.parse(f"{text}-01"), Month.parse(f"{text}-12")
    month = Month.parse(text)
    return month, month


def _paid_by_order(db: Session, order_ids: Any) -> dict[Any, int]:
    rows = (
        db.query(
            ProductOrderPayment.order_id, func.sum(ProductOrderPayment.amount_agorot)
        )
        .filter(ProductOrderPayment.order_id.in_(order_ids))
        .group_by(ProductOrderPayment.order_id)
        .all()
    )
    return {order_id: int(total) for order_id, total in rows}


def _group_joins(db: Session, producer_id: UUID, first: Month, last: Month) -> Any:
    """(row, the moment it is filed under) per join. A group with no pickup
    time is filed under its deadline and says no pickup day."""
    due = func.coalesce(GroupBuy.pickup_starts_at, GroupBuy.deadline)
    joins: list[Any] = (
        db.query(GroupBuyCommit)
        .join(GroupBuy, GroupBuyCommit.group_buy_id == GroupBuy.id)
        .options(selectinload(GroupBuyCommit.group_buy).selectinload(GroupBuy.commits))
        .filter(
            GroupBuy.producer_id == producer_id,
            due >= _utc_naive(first.start()),
            due < _utc_naive(last.next().start()),
        )
        .order_by(due, GroupBuyCommit.created_at)
        .limit(MAX_ORDERS + 1)
        .all()
    )
    for join in joins:
        group = join.group_buy
        qty = max(join.quantity or 1, 1)
        price = participant_unit_price(group, committed_units(group.commits), qty)
        # Until a group with tiers closes its price can still drop: no sum yet.
        settled = (
            group.status == "fulfilled"
            or not priced_at_close(group)
            or group.final_price_per_unit is not None
        )
        status_ = group.status
        if join.no_show_at is not None:
            status_ = "no_show"
        elif join.handed_at is not None:
            status_ = "handed"
        yield (
            _reservation(
                kind="group_buy",
                due=group.pickup_starts_at,
                sent=join.created_at,
                code=join.pickup_code,
                status_=status_,
                name=group.product_name,
                qty=qty,
                total=int((price * qty * AGOROT).to_integral_value())
                if settled
                else None,
            ),
            group.pickup_starts_at or group.deadline,
        )


def _bag_reservations(db: Session, producer_id: UUID, first: Month, last: Month) -> Any:
    """(row, the moment it is filed under) per reserved surprise bag."""
    orders: list[Any] = (
        db.query(RescueOrder)
        .join(RescueOffer, RescueOrder.offer_id == RescueOffer.id)
        .join(ProducerLocation, RescueOffer.producer_location_id == ProducerLocation.id)
        .options(selectinload(RescueOrder.offer))
        .filter(
            ProducerLocation.producer_id == producer_id,
            RescueOffer.pickup_start >= _utc_naive(first.start()),
            RescueOffer.pickup_start < _utc_naive(last.next().start()),
        )
        .order_by(RescueOffer.pickup_start, RescueOrder.created_at)
        .limit(MAX_ORDERS + 1)
        .all()
    )
    for order in orders:
        offer = order.offer
        yield (
            _reservation(
                kind="rescue",
                due=offer.pickup_start,
                sent=order.created_at,
                code=order.pickup_code,
                status_=order.status,
                name=offer.item_name,
                qty=order.qty,
                total=offer.price_agorot * order.qty,
            ),
            offer.pickup_start,
        )


def _reservation(  # noqa: PLR0913 - one keyword per column of the file
    *,
    kind: str,
    due: Any,
    sent: Any,
    code: str | None,
    status_: str,
    name: str | None,
    qty: int,
    total: int | None,
) -> dict[str, Any]:
    """A join or a bag as a line of the file. What was paid is not known to the
    site for these, so it is None and never a zero."""
    return {
        "kind": kind,
        "order_day": _israel_day(due) if due is not None else None,
        "ordered_on": _israel_day(sent),
        "customer_name": None,
        "pickup_code": code,
        "status": status_,
        "fulfilment": None,
        "source": "site",
        "items": [{"name": name, "variant_name": None, "qty": qty}],
        "total_agorot": total,
        "paid_agorot": None,
    }


def orders_export(
    db: Session, producer_id: UUID, first: Month, last: Month
) -> dict[str, Any]:
    """Every order due to be handed over in the period, cancelled ones too, and
    every payment recorded in it. An order belongs to the day it is handed over
    and a payment to the day it was paid, as in «סיכום החודש»."""
    in_period = (
        ProductOrder.producer_id == producer_id,
        ProductOrder.slot_start >= _utc_naive(first.start()),
        ProductOrder.slot_start < _utc_naive(last.next().start()),
    )
    orders: list[Any] = (
        db.query(ProductOrder)
        .options(selectinload(ProductOrder.items))
        .filter(*in_period)
        .order_by(ProductOrder.slot_start, ProductOrder.created_at)
        .limit(MAX_ORDERS + 1)
        .all()
    )
    payments = _payments(db, producer_id, first, last)
    others = [
        *_group_joins(db, producer_id, first, last),
        *_bag_reservations(db, producer_id, first, last),
    ]
    # A cut file would pass for a whole one, so past the cap it is refused.
    if len(orders) + len(others) > MAX_ORDERS or len(payments) > MAX_PAYMENTS:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=TOO_MANY_DETAIL
        )
    paid = _paid_by_order(db, db.query(ProductOrder.id).filter(*in_period))
    rows = [
        (
            {
                "kind": "product",
                "order_day": _israel_day(order.slot_start),
                "ordered_on": _israel_day(order.created_at),
                "customer_name": order.customer_name,
                "pickup_code": None,
                "status": order.status,
                "fulfilment": order.fulfilment,
                "source": order.source,
                "items": [
                    {
                        "name": line.name,
                        "variant_name": line.variant_name,
                        "qty": int(line.qty),
                        "price_unit": line.price_unit,
                    }
                    for line in order.items
                ],
                "total_agorot": to_pay_agorot(order),
                # Marked «שולם» with no amount written down: the sum is not known.
                "paid_agorot": paid.get(order.id, None if order.paid_at else 0),
            },
            order.slot_start,
        )
        for order in orders
    ]
    rows += others
    rows.sort(key=lambda row: as_utc(row[1]))
    return {"orders": [row for row, _ in rows], "payments": payments}
