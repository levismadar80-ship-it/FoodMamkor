"""
Module:   price_on_request
Purpose:  MEH-4423 — «מחיר בפנייה» on a workshop or an event: keep the flag
          and the price from saying two things at once. A row with the flag
          has no price (CHECK in revision 2bfca0f512a7), so a write that sets
          the flag clears the price, and a write that sets a fixed price
          without naming the flag turns it off.
Touches:  the caller's change dict only. Pure: no query, no write.
Does NOT: decide whether a sign-up is billable (services/billing_ledger.py
          skips a price-on-request item: its amount is unknown, not 0).
Related:  routers/events.py (create_event_for, update_event_row) ·
          routers/experiences.py (submit_experience_for, update_experience_row)
History:  MEH-4423 (creation)
"""

from __future__ import annotations

from typing import Any

FLAG = "price_on_request"


def reconcile(changes: dict[str, Any], price_key: str, cleared: Any) -> None:
    """Normalise a create body or a partial update in place.

    `cleared` is what the price holds when it is on request: 0 for an event
    (its column defaults to 0 = free), None for a workshop.
    """
    if FLAG in changes and changes[FLAG] is None:
        changes.pop(FLAG)  # NOT NULL column — null = unchanged
    if changes.get(FLAG):
        changes[price_key] = cleared
    elif FLAG not in changes and (changes.get(price_key) or 0) > 0:
        changes[FLAG] = False
