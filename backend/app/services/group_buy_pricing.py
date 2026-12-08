"""
Module:   group_buy_pricing
Purpose:  The one owner of "what does a unit cost in this group buy" (slk
          item 2, price tiers). Every money read goes through `group_buy_unit_price`:
          the frozen `final_price_per_unit` once the deadline stamped it,
          else the group price lowered by the highest tier the committed units
          reached. `next_tier` says how many more units unlock the next price.
Touches:  nothing — pure functions over a GroupBuy-like object.
Does NOT: validate tiers on write (stage B adds the writer), freeze the price at the
          deadline, or decide when payment opens.
Related:  backend/app/models/events.py GroupBuy.price_tiers /
          final_price_per_unit (revision 46f93af4b4ae) ·
          /mnt/project-files/slk-features/group-buy-tiers-plan.md (the plan
          and its Fable review).
"""

from __future__ import annotations

from decimal import ROUND_HALF_UP, Decimal
from typing import Any, TypedDict


_CENT = Decimal("0.01")


class NextTier(TypedDict):
    units_needed: int
    price: Decimal


def tiers_of(group_buy: Any) -> list[tuple[int, Decimal]]:
    """(min_units, price) sorted by min_units. Malformed rows are skipped:
    the write path validates, this read never raises on stored data."""
    out: list[tuple[int, Decimal]] = []
    for row in group_buy.price_tiers or []:
        try:
            units = int(row["min_units"])
            price = Decimal(str(row["price"]))
            if not price.is_finite() or units <= 0 or price <= 0:
                continue
            # Two places, half-up — the ledger's rounding — so the ledger and
            # the refund note can never read two different prices.
            price = price.quantize(_CENT, rounding=ROUND_HALF_UP)
        except (KeyError, TypeError, ValueError, ArithmeticError):
            continue
        out.append((units, price))
    return sorted(out)


def tier_price(group_buy: Any, committed_units: int) -> Decimal:
    """The group price lowered by the highest tier `committed_units` reached.
    Never above `price_per_unit_group`, never rises as units grow."""
    price = Decimal(str(group_buy.price_per_unit_group))
    for units, tier in tiers_of(group_buy):
        if committed_units >= units and tier < price:
            price = tier
    return price


def group_buy_unit_price(group_buy: Any, committed_units: int) -> Decimal:
    """What one unit costs now: the frozen price once set, else the tier price."""
    if group_buy.final_price_per_unit is not None:
        return Decimal(str(group_buy.final_price_per_unit))
    return tier_price(group_buy, committed_units)


def next_tier(group_buy: Any, committed_units: int) -> NextTier | None:
    """The first tier not yet reached, or None (none left, or price frozen)."""
    if group_buy.final_price_per_unit is not None:
        return None
    current = tier_price(group_buy, committed_units)
    for units, price in tiers_of(group_buy):
        if committed_units < units and price < current:
            return {"units_needed": units - committed_units, "price": price}
    return None
