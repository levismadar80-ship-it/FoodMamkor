"""
Module:   price_on_request
Purpose:  MEH-4423 — «מחיר בפנייה» on a workshop or an event: keep the flag
          and the price from saying two things at once. A row with the flag
          has no price (CHECK in revision 2bfca0f512a7), so a write that sets
          the flag clears the price, and a write that sets a fixed price
          without naming the flag turns it off.
Touches:  the caller's change dict only. Pure: no query, no write.
Does NOT: touch the ledger. A sign-up for a price-on-request item is
          counted like a free one (services/billing_ledger.py writes its row
          with amount 0, unchanged by MEH-4423).
Related:  routers/events.py (create_event_for, update_event_row) ·
          routers/experiences.py (submit_experience_for, update_experience_row)
History:  MEH-4423 (creation)
"""

from __future__ import annotations

from decimal import Decimal
from typing import Any, TypeVar

_Price = TypeVar("_Price", int, Decimal)

FLAG = "price_on_request"
NEGATIVE_PRICE_DETAIL = "מחיר לא יכול להיות שלילי"


def refuse_negative_price(value: _Price | None) -> _Price | None:
    """Schema validator for a price field: None and 0 pass, below 0 is a 422."""
    if value is not None and value < 0:
        raise ValueError(NEGATIVE_PRICE_DETAIL)
    return value


def reconcile(changes: dict[str, Any], price_key: str, cleared: Any) -> None:
    """Normalise a create body or a partial update in place.

    `cleared` is what the price holds when it is on request: 0 for an event
    (its column defaults to 0 = free), None for a workshop.
    """
    if FLAG in changes and changes[FLAG] is None:
        changes.pop(FLAG)  # NOT NULL column — null = unchanged
    if changes.get(FLAG):
        changes[price_key] = cleared
    elif FLAG not in changes and changes.get(price_key):  # any non-zero price
        changes[FLAG] = False
