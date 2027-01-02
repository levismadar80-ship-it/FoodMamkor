"""
Module:   product_weekdays
Purpose:  Refuses an order whose slot falls, on the Israel clock, on a day
          one of its products is not made (`products.available_weekdays`,
          the bitmask of app/utils/weekdays.py), or outside the season it is
          sold in (`available_from` / `available_until`, the first and last
          pickup day, both included).
Touches:  DB read only (products: name, mask and dates of the ordered lines).
Does NOT: decide which slots a business offers (product_order_slots) or
          price a line (product_order_create.order_lines). Does NOT write the
          mask or the dates: the owner's product routes do (producer_me,
          through ProductCreate / ProductUpdate). Does NOT hide an ended
          product: Product.on_public_page (models/catalog.py) does, in SQL.
Related:  backend/app/services/product_order_slots.py:80 (israel_weekday, the
          same Sunday-first week), frontend/lib/product-weekdays.js (the same
          rule for the order sheet)
History:  MEH-3618 (creation) · MEH-4881 (the season dates)
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.models.models import Product
from app.services.kashrut_claim_words import public_product_name
from app.services.product_order_slots import israel_weekday
from app.utils.clock import ISRAEL_TZ, israel_today
from app.utils.weekdays import is_open
from app.models.utc_datetime import as_utc


def day_closed_detail(name: str) -> dict[str, Any]:
    """The 409 of an order whose slot is on a day «name» is not made."""
    return api_error_detail(
        "order_product_closed_day",
        '"{name}" לא זמין ביום שנבחר. צריך לבחור מועד אחר או להסיר אותו מההזמנה',
        name=name,
    )


def slot_weekday(start: datetime) -> int:
    """The Israel-clock day of a slot start (naive UTC or aware)."""
    aware = as_utc(start)
    return israel_weekday(aware.astimezone(ISRAEL_TZ).date())


def refuse_closed_day(db: Session, product_ids: list[Any], start: datetime) -> None:
    """409 with the product's name when a line is not made on the slot's day."""
    weekday = slot_weekday(start)
    rows = (
        db.query(Product.id, Product.available_weekdays)
        .filter(Product.id.in_(product_ids))
        .all()
    )
    by_id = {pid: mask for pid, mask in rows}
    # In the order of the lines, so the product named is always the same one.
    for pid in product_ids:
        if not is_open(by_id.get(pid), weekday):
            name = public_product_name(db.get(Product, pid))  # MEH-2572
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT, detail=day_closed_detail(name)
            )


# ---- the season (MEH-4881) ----------------------------------------------------


def out_of_season_detail(name: str, first: date | None, last: date | None) -> str:
    """The 409 of an order whose pickup day is outside «name»'s season."""
    parts = [
        f"{word}{day.day}.{day.month}"
        for word, day in (("מ-", first), ("עד ", last))
        if day is not None
    ]
    return (
        f'"{name}" נמכר רק {" ".join(parts)}. צריך לבחור מועד אחר או להסיר אותו מההזמנה'
    )


def in_season(first: date | None, last: date | None, day: date) -> bool:
    """Whether `day` is inside the season; a missing bound does not limit."""
    return (first is None or day >= first) and (last is None or day <= last)


def season_is_over(product: Any, today: date | None = None) -> bool:
    """The last day has passed: off the page, kept in the dashboard."""
    last = product.available_until
    return last is not None and bool(last < (today or israel_today()))


def refuse_out_of_season(db: Session, product_ids: list[Any], start: datetime) -> None:
    """409 with the product's name when the slot's Israel day is outside."""
    day = as_utc(start).astimezone(ISRAEL_TZ).date()
    rows = (
        db.query(Product.id, Product.available_from, Product.available_until)
        .filter(Product.id.in_(product_ids))
        .all()
    )
    by_id = {pid: (first, last) for pid, first, last in rows}
    # In the order of the lines, so the product named is always the same one.
    for pid in product_ids:
        first, last = by_id.get(pid, (None, None))
        if not in_season(first, last, day):
            name = public_product_name(db.get(Product, pid))  # MEH-2572
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=out_of_season_detail(name, first, last),
            )
