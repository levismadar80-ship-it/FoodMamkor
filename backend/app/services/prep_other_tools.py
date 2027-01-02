"""
Module:   prep_other_tools
Purpose:  The group buys and surprise bags that land on each day of the
          owner's «מה להכין» week, so the orders tab is one place for the
          day's work (MEH-4462, Barn2Door / Local Line: one pick list for
          every kind of sale).
Touches:  group_buys, group_buy_commits, rescue_offers, producer_locations
          (SELECT only).
Does NOT: name a buyer or carry a pickup code — counts only, because staff
          read «מה להכין» too and the codes stay on each tool's own screen
          (MEH-1651). Does NOT place a group buy with no pickup time on a day,
          nor list a group buy nobody joined or bags nobody reserved. Units
          count every commit, handed or not: they were all prepared.
Related:  services/product_daily_stock.py::prep_list (merges these in),
          frontend/components/dashboard/orders/OrderPrepList.jsx
History:  MEH-4462 (creation)
"""

from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime
from typing import Any

from sqlalchemy.orm import Session, selectinload

from app.models.models import GroupBuy, ProducerLocation, RescueOffer
from app.models.utc_datetime import as_utc
from app.services.order_scope import OrderScope
from app.constants import GROUP_BUY_LIVE_STATUSES

# A group buy still collecting people may yet reach its goal, so it is shown
# apart («עוד לא הגיעה ליעד»); a cancelled or delivered one is not work.
GROUP_BUY_PREP_STATUSES = GROUP_BUY_LIVE_STATUSES


def still_ahead(starts: Any, ends: Any, now: datetime) -> Any:
    """When this pickup starts, or None once it is over: the day's work is
    listed by it, and what is over goes last (Sapir 01/01/2027)."""
    return starts if as_utc(ends or starts) > now else None


def group_buys_by_day(  # noqa: PLR0913 — the week as days and as bounds
    db: Session,
    producer_id: Any,
    days: list[date],
    lo: Any,
    hi: Any,
    scope: OrderScope,
    now: datetime,
) -> dict[date, list[dict[str, Any]]]:
    """Group buys whose pickup starts on one of `days`, with units committed.

    `lo` / `hi` are the naive-UTC bounds of the week (product_daily_stock
    `_utc_bounds`); `israel_day` places each pickup on its Israel day.
    """
    from app.services.product_daily_stock import israel_day

    rows = (
        db.query(GroupBuy)
        .options(selectinload(GroupBuy.commits))
        .filter(
            GroupBuy.producer_id == producer_id,
            GroupBuy.status.in_(GROUP_BUY_PREP_STATUSES),
            GroupBuy.pickup_starts_at >= lo,
            GroupBuy.pickup_starts_at < hi,
        )
        .order_by(GroupBuy.pickup_starts_at.asc())
        .all()
    )
    out: dict[date, list[dict[str, Any]]] = defaultdict(list)
    wanted = set(days)
    for gb in rows:
        day = israel_day(gb.pickup_starts_at)  # type: ignore[arg-type]
        # MEH-4802: units the business sold off the site are prepared too.
        units = sum(c.quantity or 0 for c in gb.commits) + (gb.outside_units or 0)
        # Nobody joined: nothing to prepare, so no «0 ×» line.
        if day not in wanted or units == 0:
            continue
        if not scope.covers_pickup_at(gb.pickup_location_id):
            continue
        out[day].append(
            {
                "id": gb.id,
                "title": gb.title,
                "product_name": gb.product_name,
                "unit": gb.unit,
                "units": units,
                "funded": gb.status == "funded",
                "next_at": still_ahead(gb.pickup_starts_at, gb.pickup_ends_at, now),
            }
        )
    return out


def bags_by_day(
    db: Session, producer_id: Any, days: list[date], scope: OrderScope, now: datetime
) -> dict[date, list[dict[str, Any]]]:
    """The business's live surprise-bag offers on each of `days`."""
    rows = (
        db.query(RescueOffer)
        .join(ProducerLocation, RescueOffer.producer_location_id == ProducerLocation.id)
        .filter(
            ProducerLocation.producer_id == producer_id,
            RescueOffer.status == "active",
            RescueOffer.date.between(days[0], days[-1]),
        )
        .order_by(RescueOffer.pickup_start.asc())
        .all()
    )
    out: dict[date, list[dict[str, Any]]] = defaultdict(list)
    for offer in rows:
        # Nothing reserved: nothing to hand over, so no «0 ×» line.
        if offer.qty_total == offer.qty_left:
            continue
        if not scope.covers_pickup_at(offer.producer_location_id):
            continue
        out[offer.date].append(  # type: ignore[index]
            {
                "id": offer.id,
                "item_name": offer.item_name,
                "qty_total": offer.qty_total,
                "reserved": offer.qty_total - offer.qty_left,
                "pickup_start": offer.pickup_start,
                "pickup_end": offer.pickup_end,
                "next_at": still_ahead(offer.pickup_start, offer.pickup_end, now),
            }
        )
    return out
