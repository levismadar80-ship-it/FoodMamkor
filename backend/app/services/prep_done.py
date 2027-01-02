# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   prep_done
Purpose:  «הוכן» on a line of «מה להכין»: how many were ready when the business
          marked it. A later order raises the line's quantity past the mark, so
          the line opens again and the screen says how many were added.
Touches:  DB table prep_done_marks (write on `mark`, which also deletes the
          business's marks of past days).
Does NOT: change an order or its status, or tell a customer anything.
Related:  services/product_daily_stock.py::prep_list (the lines),
          routers/product_order_offer.py (the route), models/prep_done.py
History:  MEH-4821 (creation, Sapir 01/01/2027)
"""

import hashlib
import json
from datetime import date
from typing import Any

from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.models.prep_done import PrepDoneMark
from app.services.order_scope import OrderScope
from app.utils.clock import utc_now


def prep_line_key(scope: OrderScope, kind: str, *parts: Any) -> str:
    """The line's identity. The reader's scope is part of it: a helper at one
    branch counts only its orders, so «5 ready» there is not 5 of the total."""
    who = [scope.kind, str(scope.point_id or "")]
    raw = json.dumps([*who, kind, *(str(p or "") for p in parts)], ensure_ascii=False)
    return hashlib.sha256(raw.encode()).hexdigest()


def add_marks(
    db: Session, producer_id: Any, days: list[dict[str, Any]], scope: OrderScope
) -> None:
    """Put `key` and `done` on every line, group buy and bag of `days`."""
    marks: dict[tuple[Any, str], Any] = {
        (row.day, str(row.line_key)): row.qty
        for row in db.query(PrepDoneMark).filter(
            PrepDoneMark.producer_id == producer_id,
            PrepDoneMark.day.in_([d["day"] for d in days]),
        )
    }
    for day in days:
        keyed = [
            *(
                (
                    line,
                    prep_line_key(
                        scope,
                        "line",
                        line["product_id"],
                        line["variant_id"],
                        line["name"],
                        line["variant_name"],
                        line["price_unit"],
                    ),
                )
                for line in day["lines"]
            ),
            *(
                (gb, prep_line_key(scope, "group_buy", gb["id"]))
                for gb in day["group_buys"]
            ),
            *((bag, prep_line_key(scope, "bags", bag["id"])) for bag in day["bags"]),
        ]
        for item, key in keyed:
            item["key"] = key
            item["done"] = marks.get((day["day"], key), 0)


def line_keys_on(days: list[dict[str, Any]], day: date) -> set[str]:
    """The keys `add_marks` put on one day of the list."""
    return {
        item["key"]
        for d in days
        if d["day"] == day
        for item in (*d["lines"], *d["group_buys"], *d["bags"])
    }


def save_mark(  # noqa: PLR0913 — one row's columns, and today for the sweep
    db: Session, producer_id: Any, day: date, key: str, qty: int, today: date
) -> None:
    """Save the mark; 0 takes it off. The last tap wins. The caller commits."""
    db.query(PrepDoneMark).filter(
        PrepDoneMark.producer_id == producer_id, PrepDoneMark.day < today
    ).delete(synchronize_session=False)
    if qty == 0:
        db.query(PrepDoneMark).filter(
            PrepDoneMark.producer_id == producer_id,
            PrepDoneMark.day == day,
            PrepDoneMark.line_key == key,
        ).delete(synchronize_session=False)
        return
    row = insert(PrepDoneMark).values(
        producer_id=producer_id, day=day, line_key=key, qty=qty
    )
    db.execute(
        row.on_conflict_do_update(
            constraint="uq_prep_done_marks_line",
            set_={"qty": qty, "updated_at": utc_now()},
        )
    )
