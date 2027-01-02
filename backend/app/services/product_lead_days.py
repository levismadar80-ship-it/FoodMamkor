"""
Module:   product_lead_days
Purpose:  Refuses an order whose pickup day, on the Israel clock, is sooner
          than a product's `products.lead_days` allows: the pickup's day must
          be at least today + lead_days (MEH-3932, Fischgrund bakery 27/11).
          Also the business's own days ahead (MEH-4145): one fact held in
          two places, producers.order_lead_days (the page, any channel) and
          producer_order_settings.lead_time_hours (orders on the site). The
          functions at the end keep them saying the same thing.
Touches:  DB read of products; writes producers.order_lead_days and
          producer_order_settings.lead_time_hours (the caller commits).
Does NOT: replace the business's `lead_time_hours` (product_order_slots
          drops the slots inside it, for every product); this rule is per
          product, in whole Israel days. Does NOT check a time the business
          proposes herself (ProposeChangeIn): that is her own call, as for
          the days a product is made (product_weekdays).
Related:  backend/app/services/product_weekdays.py (the same shape, by day of
          week), frontend/lib/product-weekdays.js `slotsForProducts` (the same
          rule for the order sheet)
History:  MEH-3932 (creation, 27/11/2026); MEH-4145 (the business's own days);
          MEH-4467 (more than a week on the page holds on the site too)
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy import inspect
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.models.models import Producer, Product
from app.models.product_orders import (
    PRODUCT_ORDER_DEFAULT_LEAD_HOURS,
    PRODUCT_ORDER_MAX_LEAD_HOURS,
    ProducerOrderSettings,
)
from app.services.kashrut_claim_words import public_product_name
from app.services.product_daily_stock import israel_day


def too_soon_detail(name: str, days: int) -> dict[str, Any]:
    """The 409 of an order whose pickup is sooner than «name» allows."""
    ahead = "יום אחד" if days == 1 else ("יומיים" if days == 2 else f"{days} ימים")
    return api_error_detail(
        "order_product_too_soon",
        'את "{name}" צריך להזמין לפחות {ahead} מראש. '
        "צריך לבחור מועד מאוחר יותר או להסיר אותו מההזמנה",
        name=name,
        days=days,
        ahead=ahead,
    )


def days_ahead(start: datetime, now: datetime) -> int:
    """Whole Israel days from today to the slot's day (0 = today)."""
    return (israel_day(start) - israel_day(now)).days


def refuse_too_soon(
    db: Session, product_ids: list[Any], start: datetime, now: datetime
) -> None:
    """409 with the product's name when the slot is sooner than its lead."""
    ahead = days_ahead(start, now)
    rows = (
        db.query(Product.id, Product.lead_days)
        .filter(Product.id.in_(product_ids), Product.lead_days.isnot(None))
        .all()
    )
    by_id = {pid: lead for pid, lead in rows}
    # In the order of the lines, so the product named is always the same one.
    for pid in product_ids:
        lead = by_id.get(pid)
        if lead is not None and ahead < lead:
            name = public_product_name(db.get(Product, pid))  # MEH-2572
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=too_soon_detail(name, int(lead)),
            )


# ------------------------------------------- the business's own days (MEH-4145)

_DAY_HOURS = 24


def _hours_of(days: int) -> int:
    """Her days as the stored notice, whose column stops at a week. What the
    site holds buyers to is `site_lead_hours`."""
    return min(days * _DAY_HOURS, PRODUCT_ORDER_MAX_LEAD_HOURS)


def site_lead_hours(producer: Producer, row: ProducerOrderSettings) -> int:
    """The notice a buyer on the site is held to, in hours.

    # MEH-4467: the page says «מזמינים לפחות שבועיים מראש» for up to 30 days,
    # and lead_time_hours stops at 168. A page that states more than a week
    # beside a full week of notice means her days, so an order for next week is
    # not taken while the page says two weeks. Read `lead_time_hours` through
    # this function wherever buyers are held to it."""
    hours = int(row.lead_time_hours)
    days = producer.order_lead_days
    if days is None or hours < PRODUCT_ORDER_MAX_LEAD_HOURS:
        return hours
    return max(hours, int(days) * _DAY_HOURS)


def lead_with_notice(product_lead: int | None, notice_hours: int) -> int:
    """The longer of a product's days and the business's own, for how far
    ahead the calendar opens (product_order_slots.horizon_days)."""
    return max(product_lead or 0, -(-notice_hours // _DAY_HOURS))


def starting_lead_hours(db: Session, producer_id: Any) -> int:
    """The notice a business starts with when it first opens site orders."""
    days = (
        db.query(Producer.order_lead_days).filter(Producer.id == producer_id).scalar()
    )
    return PRODUCT_ORDER_DEFAULT_LEAD_HOURS if days is None else _hours_of(int(days))


def order_settings_follow_page(db: Session, producer: Producer) -> None:
    """She changed the days on her page: site orders ask for the same. Nothing
    to do when she cleared them, or never saved order settings. Called before
    the flush: the change is read from the row's own history."""
    days = producer.order_lead_days
    changed = inspect(producer).attrs.order_lead_days.history.has_changes()
    if days is None or not changed:
        return
    db.query(ProducerOrderSettings).filter(
        ProducerOrderSettings.producer_id == producer.id
    ).update({"lead_time_hours": _hours_of(int(days))}, synchronize_session="fetch")


def whole_days(hours: int) -> int | None:
    """A notice in whole days, rounded up; None under a day."""
    return -(-hours // _DAY_HOURS) if hours >= _DAY_HOURS else None


def attach_site_order_days(db: Session, result: Any, producer_id: Any) -> None:
    """MEH-4821: with site orders on, the notice is set on the orders page
    only. A page that stated no days shows that notice, read each time and not
    stored, so switching orders on is enough and switching them off undoes it."""
    if result.order_lead_days is None:
        result.order_lead_days = site_order_days(db, producer_id)


def site_order_days(db: Session, producer_id: Any) -> int | None:
    """The notice of site orders in whole days, for a page that stated none."""
    hours = (
        db.query(ProducerOrderSettings.lead_time_hours)
        .filter(ProducerOrderSettings.producer_id == producer_id)
        .scalar()
    )
    return whole_days(int(hours or 0))


def site_order_page(db: Session, producer_id: Any) -> dict[str, Any]:
    """What site orders add to the page, for chat_business_context.facts: the
    chat and the FAQ check say what the page shows (producer_detail)."""
    from app.services import order_places  # heavy: emails and reservations

    return {
        "point_days": order_places.point_days(db, producer_id),
        "delivery_hours": order_places.delivery_hour_days(db, producer_id),
        "site_order_days": site_order_days(db, producer_id),
        "site_minimum_agorot": db.query(ProducerOrderSettings.min_order_agorot)
        .filter(ProducerOrderSettings.producer_id == producer_id)
        .scalar(),
    }


def page_days_after(days: int | None, hours: int) -> int | None:
    """What a page that states `days` says once site orders ask for `hours`:
    the whole days, rounded up; nothing under a day, and nothing when it
    stated nothing. 14 days beside the one-week ceiling stay 14."""
    if days is None or hours == _hours_of(days):
        return days
    return whole_days(hours)


def page_follows_order_settings(db: Session, row: ProducerOrderSettings) -> None:
    """She changed the notice for site orders: a page that states days states
    the new number. Called before the flush, like the one above: a save that
    left the notice alone leaves the page alone."""
    if not inspect(row).attrs.lead_time_hours.history.has_changes():
        return
    producer = db.get(Producer, row.producer_id)
    if producer is not None:
        _page_takes(producer, int(row.lead_time_hours))


def _page_takes(producer: Producer, hours: int) -> None:
    days = page_days_after(producer.order_lead_days, hours)  # type: ignore[arg-type]
    producer.order_lead_days = days  # type: ignore[assignment]


def agree_after_merge(db: Session, producer: Producer) -> None:
    """An admin merge can put one page's days beside another's order settings.
    A notice customers already order by wins; settings that are off take the
    page's days."""
    row = (
        db.query(ProducerOrderSettings)
        .filter(ProducerOrderSettings.producer_id == producer.id)
        .first()
    )
    if row is None or producer.order_lead_days is None:
        return
    hours, days = int(row.lead_time_hours), int(producer.order_lead_days)
    if row.enabled:
        _page_takes(producer, hours)
    elif page_days_after(days, hours) != days:
        row.lead_time_hours = _hours_of(days)  # type: ignore[assignment]
