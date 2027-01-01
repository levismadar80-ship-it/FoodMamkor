"""
Module:   product_group_hours
Purpose:  MEH-4572 chunk D — a menu group can have serving hours («ארוחת
          בוקר» 07:00–12:00, Israel clock). Its dishes take a slot only when
          the slot starts inside them; this module reads the hours and refuses
          an order that breaks them.
Touches:  DB read only (products.group_id of the ordered lines).
Does NOT: write the hours (services/product_organize.replace_groups) or
          offer slots (product_order_slots). A «day» business (MEH-4012)
          agrees the hour later, so nothing is refused for it.
Related:  frontend/lib/product-weekdays.js (takesSlot, the same rule in the
          order sheet), services/product_weekdays.py (the same shape for days)
History:  MEH-4572 chunk D (creation)
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.models.models import Product, Producer
from app.services.kashrut_claim_words import public_item_name
from app.utils.clock import ISRAEL_TZ
from app.models.utc_datetime import as_utc


def hours_by_group(producer: Producer) -> dict[str, dict[str, str]]:
    """Group id → {"start", "end"} for the groups that have hours."""
    raw: Any = producer.product_groups or []
    return {
        str(g["id"]): g["hours"]
        for g in raw
        if isinstance(g, dict)
        and g.get("id")
        and isinstance(g.get("hours"), dict)
        and isinstance(g["hours"].get("start"), str)
        and isinstance(g["hours"].get("end"), str)
    }


def outside_detail(name: str, hours: dict[str, str]) -> dict[str, Any]:
    """The 409 of an order whose slot is outside a dish's serving hours."""
    return api_error_detail(
        "order_product_outside_hours",
        "«{name}» מוגש רק בין {start} ל-{end}. "
        "צריך לבחור מועד אחר או להסיר אותו מההזמנה",
        name=name,
        start=hours["start"],
        end=hours["end"],
    )


def slot_hhmm(start: datetime) -> str:
    """The Israel-clock HH:MM of a slot start (naive UTC or aware)."""
    aware = as_utc(start)
    return aware.astimezone(ISRAEL_TZ).strftime("%H:%M")


def takes(hours: dict[str, str] | None, start: datetime) -> bool:
    """True when the slot starts inside the hours (end not included)."""
    if not hours:
        return True
    return hours["start"] <= slot_hhmm(start) < hours["end"]


def refuse_outside_hours(
    db: Session,
    producer: Producer,
    product_ids: list[Any],
    start: datetime,
    *,
    day_mode: bool,
) -> None:
    """409 with the dish's name when a line's group is not served at the
    slot's start. Nothing to check for a «day» business or a business whose
    groups have no hours."""
    by_group = hours_by_group(producer)
    if day_mode or not by_group or not product_ids:
        return
    rows = (
        db.query(Product.id, Product.name, Product.group_id)
        .filter(Product.id.in_(product_ids))
        .all()
    )
    by_id = {pid: (name, group_id) for pid, name, group_id in rows}
    # In the order of the lines, so the dish named is always the same one.
    for pid in product_ids:
        name, group_id = by_id.get(pid, ("", None))
        hours = by_group.get(str(group_id)) if group_id else None
        if not takes(hours, start):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=outside_detail(
                    public_item_name(producer, name) or "",  # MEH-2572
                    hours or {},
                ),
            )
