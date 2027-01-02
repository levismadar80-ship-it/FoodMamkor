"""
Module:   product_order_customers
Purpose:  «הלקוחות שלכם» — who ordered from a business through the site, one
          row per customer: the name on their latest order, the phone, how many
          orders, what they came to, and when the last one was. The business
          downloads it as CSV. Also how many orders one phone has placed, for
          the «לקוח חוזר» tag on each order card (customer_order_counts),
          and in the business's new-order email (orders_so_far). Also how
          many of them the business marked «לא הגיעו»
          in the last year (customer_no_show_counts), seen by this business only.
Touches:  DB read only (product_orders, producer_customer_notes).
Does NOT: count an order the business never took — declined, expired, or
          cancelled (CUSTOMER_EXCLUDED_STATUSES). Does NOT join users: a guest
          order has no account, so a customer is a phone number, as the
          business already sees it on each order card. Does NOT list a buyer
          who deleted her account: her orders keep no phone.
Related:  app/routers/product_order_business.py (GET …/customers);
          frontend/components/dashboard/orders/OrderCustomersCard.jsx
History:  MEH-3561 (creation); MEH-4038 (each row carries the business's note);
          Refs MEH-3962 (9/12/2026, Cake it: the sum per customer, and the
          count per phone on the order card); Refs MEH-3962 (21/12/2026,
          the same tag in the new-order email, orders_so_far); MEH-4769 (no-shows
          of the last year, on the list and the order card)
"""

from collections.abc import Iterable
from datetime import datetime, time, timedelta
from typing import Any, TypedDict
from uuid import UUID

from sqlalchemy import and_, case, func, or_
from sqlalchemy.dialects.postgresql import aggregate_order_by
from sqlalchemy.orm import Session

from app.models.product_order_notes import ProducerCustomerNote
from app.models.product_orders import (
    PRODUCT_ORDER_CALLED_OFF_STATUSES,
    ProductOrder,
)
from app.models.utc_datetime import as_utc
from app.utils.clock import ISRAEL_TZ, israel_today, utc_now

# MEH-3561: an order she declined, that expired unanswered, or that was
# cancelled is not a purchase; it does not make anyone a customer.
CUSTOMER_EXCLUDED_STATUSES = PRODUCT_ORDER_CALLED_OFF_STATUSES
# The list is for a small business; a cap keeps one response bounded.
MAX_CUSTOMERS = 2000
# MEH-4769: a no-show older than a year no longer follows a customer. The copy
# says «בשנה האחרונה» and /privacy promises it, so all three change together.
NO_SHOW_HISTORY = timedelta(days=365)


class CustomerRow(TypedDict):
    name: str
    phone: str
    order_count: int
    total_agorot: int
    last_order_at: datetime
    note: str | None
    # MEH-4769: her orders with this business
    # the business marked «לא הגיעו». This business's orders only: another
    # business's marks never show here.
    no_show_count: int


def list_customers(db: Session, producer_id: UUID) -> list[CustomerRow]:
    """The business's customers, the most recent buyer first.

    One GROUP BY in the database, so a long-lived business never ships every
    order it ever took into Python; the cap is a LIMIT on customers.
    """
    last = func.max(ProductOrder.created_at)
    latest_name = func.array_agg(
        aggregate_order_by(ProductOrder.customer_name, ProductOrder.created_at.desc())
    )[1]
    # What she pays: the final price once set, else the estimate, plus
    # delivery (frontend lib/product-orders.js toPayAgorot). A no-show
    # counts as an order but paid nothing.
    paid_for = case(
        (ProductOrder.status == "no_show", 0),
        else_=func.coalesce(
            ProductOrder.final_total_agorot, ProductOrder.estimated_total_agorot
        )
        + ProductOrder.delivery_fee_agorot,
    )
    rows = (
        db.query(
            ProductOrder.customer_phone,
            latest_name,
            func.count(ProductOrder.id),
            last,
            func.sum(paid_for),
            func.count(ProductOrder.id).filter(*_recent_no_show()),
        )
        .filter(*_customer_orders_filter(producer_id))
        .group_by(ProductOrder.customer_phone)
        .order_by(last.desc())
        .limit(MAX_CUSTOMERS)
        .all()
    )
    # MEH-4038: the business's notes, one query for the whole list.
    notes: dict[str, str] = {
        str(phone): str(note)
        for phone, note in db.query(
            ProducerCustomerNote.phone, ProducerCustomerNote.note
        )
        .filter(ProducerCustomerNote.producer_id == producer_id)
        .all()
    }
    # created_at is stored as naive UTC; sent with its zone, so the browser
    # does not read it as local time and show the day before (review, MEH-3561).
    return [
        {
            "name": str(name),
            "phone": str(phone),
            "order_count": int(count),
            "total_agorot": int(total or 0),
            "last_order_at": as_utc(when),
            "note": notes.get(phone),
            "no_show_count": int(no_shows or 0),
        }
        for phone, name, count, when, total, no_shows in rows
    ]


def _quiet_before(quiet_days: int) -> datetime:
    """A last order before this is «not for a while», in Israel calendar days."""
    return datetime.combine(
        israel_today() - timedelta(days=quiet_days - 1), time.min, ISRAEL_TZ
    )


def customer_numbers(db: Session, producer_id: UUID, quiet_days: int) -> dict[str, int]:
    """How many customers, with nothing about any one of them (refs MEH-2109:
    what an AI agent may know). A customer is what list_customers calls one.
    «Quiet» is someone who ordered at least twice, not in the last quiet_days,
    counted in Israel calendar days."""
    now = utc_now()
    month = now - timedelta(days=30)
    per_customer = (
        db.query(
            func.count(ProductOrder.id).label("orders"),
            func.min(ProductOrder.created_at).label("first"),
            func.max(ProductOrder.created_at).label("last"),
        )
        .filter(*_customer_orders_filter(producer_id))
        .group_by(ProductOrder.customer_phone)
        .subquery()
    )
    c = per_customer.c
    counted = (
        db.query(
            func.count(),
            func.count().filter(c.orders >= 2),
            func.count().filter(c["last"] >= month),
            func.count().filter(c["first"] >= month),
            func.count().filter(c.orders >= 2, c["last"] < _quiet_before(quiet_days)),
        )
        .select_from(per_customer)
        .one()
    )
    total, returning, recent, new, quiet = (int(n) for n in counted)
    return {
        "customers": total,
        "ordered_more_than_once": returning,
        "ordered_last_30_days": recent,
        "first_order_last_30_days": new,
        "came_back_last_30_days": recent - new,
        "quiet_customers": quiet,
    }


def customer_names(
    db: Session,
    producer_id: UUID,
    *,
    since: datetime,
    quiet_days: int | None,
    page: tuple[int, int],
) -> tuple[list[dict[str, Any]], int]:
    """A page of customers for an AI agent, the latest buyer first: the name,
    how many orders and the day of the last one, never the phone that tells
    them apart. Orders before `since` are not read at all (refs MEH-2109).
    With quiet_days, only the quiet ones, as customer_numbers counts them.
    `page` is (offset, limit)."""
    last = func.max(ProductOrder.created_at)
    latest_name = func.array_agg(
        aggregate_order_by(ProductOrder.customer_name, ProductOrder.created_at.desc())
    )[1]
    query = (
        db.query(latest_name, func.count(ProductOrder.id), last)
        .filter(*_customer_orders_filter(producer_id), ProductOrder.created_at >= since)
        .group_by(ProductOrder.customer_phone)
    )
    if quiet_days is not None:
        query = query.having(
            func.count(ProductOrder.id) >= 2, last < _quiet_before(quiet_days)
        )
    rows = (
        query.order_by(last.desc(), ProductOrder.customer_phone)
        .offset(page[0])
        .limit(page[1])
        .all()
    )
    return [
        {
            "name": str(name),
            "orders": int(count),
            "last_order_date": as_utc(when).astimezone(ISRAEL_TZ).date().isoformat(),
        }
        for name, count, when in rows
    ], query.count()


def _customer_orders_filter(producer_id: UUID) -> tuple[Any, ...]:
    """The orders that make someone a customer of this business."""
    return (
        ProductOrder.producer_id == producer_id,
        ProductOrder.status.notin_(CUSTOMER_EXCLUDED_STATUSES),
        # A buyer who deleted her account left orders with no phone
        # (services/product_order_privacy.py); she is no one's customer.
        ProductOrder.customer_phone != "",
    )


def _recent_no_show() -> tuple[Any, ...]:
    """An order of the last year that the business marked «לא הגיעו». A mark
    the customer answered with «הגעתי» is left out, as in the phone block: the
    order page and the dialog say that this time is not counted (MEH-3180)."""
    # Imported here: the answer's module reaches this one through the outbox.
    from app.services.product_order_buyer_answer import uncontested

    return (
        ProductOrder.status == "no_show",
        uncontested(),
        ProductOrder.slot_start >= utc_now() - NO_SHOW_HISTORY,
    )


def customer_order_counts(
    db: Session, producer_id: UUID, phones: Iterable[str]
) -> dict[str, int]:
    """How many orders each phone placed with the business, counted as the
    customers list counts them, so the card and the list agree. One query for
    a whole page of orders."""
    wanted = {phone for phone in phones if phone}
    if not wanted:
        return {}
    rows = (
        db.query(ProductOrder.customer_phone, func.count(ProductOrder.id))
        .filter(
            *_customer_orders_filter(producer_id),
            ProductOrder.customer_phone.in_(wanted),
        )
        .group_by(ProductOrder.customer_phone)
        .all()
    )
    return {str(phone): int(count) for phone, count in rows}


def orders_so_far(db: Session, order: ProductOrder) -> int:
    """How many orders this order's phone has placed with the business, up to
    and including this one, counted as the order card counts them
    (customer_order_counts). The new-order email names a returning customer
    with it. Orders placed after this one are left out, so a mail that goes
    out late (Shabbat hold, retry) says what was true when the order came in."""
    phone = str(order.customer_phone or "")
    if not phone:
        return 0
    count = (
        db.query(func.count(ProductOrder.id))
        .filter(
            *_customer_orders_filter(order.producer_id),
            ProductOrder.customer_phone == phone,
            # A tie on created_at (a double submit) counts the lower id
            # first, so the earlier mail never counts the later order.
            or_(
                ProductOrder.created_at < order.created_at,
                and_(
                    ProductOrder.created_at == order.created_at,
                    ProductOrder.id <= order.id,
                ),
            ),
        )
        .scalar()
    )
    return int(count or 0)


def customer_no_show_counts(
    db: Session, producer_id: UUID, phones: Iterable[str]
) -> dict[str, int]:
    """How many of each phone's orders with the business were marked «לא
    הגיעו» in the last year, for the order card. Counted as the customers list counts them
    (no_show_count), so the card and the list agree; a phone with none is
    left out. One query for a whole page of orders."""
    wanted = {phone for phone in phones if phone}
    if not wanted:
        return {}
    rows = (
        db.query(ProductOrder.customer_phone, func.count(ProductOrder.id))
        .filter(
            *_customer_orders_filter(producer_id),
            ProductOrder.customer_phone.in_(wanted),
            *_recent_no_show(),
        )
        .group_by(ProductOrder.customer_phone)
        .all()
    )
    return {str(phone): int(count) for phone, count in rows}
