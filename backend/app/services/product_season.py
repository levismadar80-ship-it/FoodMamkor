"""
Module:   product_season
Purpose:  The season of a product: `products.available_from` and
          `available_until`, the first and last pickup day it is sold (both
          included, Israel calendar). Refuses an order whose slot falls
          outside, and says whether a season is over.
Touches:  DB read only (products: name and dates of the ordered lines).
Does NOT: hide an ended product from the public reads. Product.on_public_page
          (models/catalog.py) does, in SQL. Does NOT write the dates: the
          owner's product routes do (ProductCreate / ProductUpdate), and the
          owner's AI tools through the same save. Does NOT repeat a season
          next year: a holiday item moves with the Hebrew calendar.
Related:  backend/app/services/product_weekdays.py and product_lead_days.py
          (the other two rules on a product's pickup day),
          frontend/lib/product-weekdays.js (the same rule in the order sheet)
History:  26/12/2026 (creation)
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.models.models import Product
from app.models.utc_datetime import as_utc
from app.utils.clock import ISRAEL_TZ, israel_today


def _day_text(day: date) -> str:
    return f"{day.day}.{day.month}"


def out_of_season_detail(name: str, first: date | None, last: date | None) -> str:
    """The 409 of an order whose pickup day is outside «name»'s season."""
    if first is not None and last is not None:
        when = f"בין {_day_text(first)} ל-{_day_text(last)}"
    elif first is not None:
        when = f"מ-{_day_text(first)}"
    else:
        when = f"עד {_day_text(last)}" if last is not None else ""
    return (
        f"אפשר להזמין את «{name}» רק {when}. צריך לבחור מועד אחר או להסיר אותו מההזמנה"
    )


def in_season(first: date | None, last: date | None, day: date) -> bool:
    """Whether `day` is inside the season; a missing bound does not limit."""
    return (first is None or day >= first) and (last is None or day <= last)


def is_over(product: Any, today: date | None = None) -> bool:
    """The last day has passed: off the page, kept in the dashboard."""
    last = product.available_until
    return last is not None and last < (today or israel_today())


def refuse_out_of_season(db: Session, product_ids: list[Any], start: datetime) -> None:
    """409 with the product's name when the slot's Israel day is outside."""
    day = as_utc(start).astimezone(ISRAEL_TZ).date()
    rows = (
        db.query(
            Product.id, Product.name, Product.available_from, Product.available_until
        )
        .filter(Product.id.in_(product_ids))
        .all()
    )
    by_id = {pid: (name, first, last) for pid, name, first, last in rows}
    # In the order of the lines, so the product named is always the same one.
    for pid in product_ids:
        name, first, last = by_id.get(pid, ("", None, None))
        if not in_season(first, last, day):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=out_of_season_detail(name, first, last),
            )
