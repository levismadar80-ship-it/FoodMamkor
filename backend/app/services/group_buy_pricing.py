"""
Module:   group_buy_pricing
Purpose:  The one owner of "what does a unit cost in this group buy" (slk
          item 2, price tiers). Every money read goes through `group_buy_unit_price`:
          the frozen `final_price_per_unit` once the deadline stamped it,
          else the group price lowered by the highest tier the committed units
          reached. `next_tier` says how many more units unlock the next price.
Touches:  nothing — pure functions over a GroupBuy-like object.
          `committed_units` is the unit count every price reader uses (each
          join at least 1; the capacity cap counts raw quantities);
          `payment_open` says when a tiered group may ask for money (only once
          the price is frozen); `freeze_final_price` stamps it once.
          MEH-4439: `participant_unit_price` lowers it for a big buyer; a
          group with a big-buyer price is priced at close like tiers.
Does NOT: validate tiers on write (schemas/group_buys_requests.PriceTierIn and
          GroupBuyCreate), or run the deadline job (group_buy_expiry).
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


def committed_units(commits: Any) -> int:
    """Units the group has committed: each join counts its quantity, at least 1
    (a join made before quantities existed is one unit)."""
    return sum(max(c.quantity or 1, 1) for c in commits or [])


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


def bulk_of(group_buy: Any) -> tuple[int, Decimal] | None:
    """(min_units, price) of the big-buyer price (MEH-4439), or None. Same
    rounding and same never-raise rule as `tiers_of`."""
    units = getattr(group_buy, "bulk_min_units", None)
    raw = getattr(group_buy, "bulk_price_per_unit", None)
    if units is None or raw is None:
        return None
    try:
        price = Decimal(str(raw))
        if not price.is_finite() or int(units) < 2 or price <= 0:
            return None
        return int(units), price.quantize(_CENT, rounding=ROUND_HALF_UP)
    except (TypeError, ValueError, ArithmeticError):
        return None


def _units_for_the_site(group_buy: Any) -> int | None:
    """The most units the site's joins can reach: the cap less what the
    business took off the site (MEH-4802). None = no cap."""
    cap = getattr(group_buy, "max_units", None)
    if cap is None:
        return None
    return int(cap) - int(getattr(group_buy, "outside_units", None) or 0)


def reachable_bulk(group_buy: Any) -> tuple[int, Decimal] | None:
    """The big-buyer price as the page may promise it: hidden once the unit cap
    (which the business may lower) is below its minimum, like `next_tier`."""
    bulk = bulk_of(group_buy)
    cap = _units_for_the_site(group_buy)
    if bulk is None or (cap is not None and bulk[0] > cap):
        return None
    return bulk


def priced_at_close(group_buy: Any) -> bool:
    """A group whose price can still differ per order or per count until it
    closes (tiers or a big-buyer price): payment opens only once the deadline
    stamped `final_price_per_unit`, when quantities can no longer change
    (MEH-4439 Fable review: a buyer must not pay 10 x bulk, then drop to 9)."""
    return bool(tiers_of(group_buy)) or bulk_of(group_buy) is not None


def participant_unit_price(
    group_buy: Any, committed_units: int, own_quantity: int
) -> Decimal:
    """What one unit costs THIS participant: the group price (frozen or tier),
    lowered to the big-buyer price when her own order reaches its minimum.
    Never above the group price. Every per-participant money read uses this."""
    price = group_buy_unit_price(group_buy, committed_units)
    bulk = bulk_of(group_buy)
    if bulk is not None and max(own_quantity or 1, 1) >= bulk[0] and bulk[1] < price:
        return bulk[1]
    return price


def next_tier(group_buy: Any, committed_units: int) -> NextTier | None:
    """The first tier not yet reached, or None (none left, or price frozen).
    A tier above the group's unit cap (`max_units`, which the business may
    lower after creating) can never be reached, so it is never promised."""
    if group_buy.final_price_per_unit is not None:
        return None
    cap = _units_for_the_site(group_buy)
    current = tier_price(group_buy, committed_units)
    for units, price in tiers_of(group_buy):
        if cap is not None and units > cap:
            continue
        if committed_units < units and price < current:
            return {"units_needed": units - committed_units, "price": price}
    return None


def payment_open(group_buy: Any) -> bool:
    """May the page show the business's payment link? Only a funded group, and
    with tiers only once the price is frozen: before that the price can still
    drop, and a buyer who paid early would be owed the difference (plan, Fable
    review 7/12). Without tiers nothing changes: funded = open."""
    if group_buy.status != "funded":
        return False
    return not priced_at_close(group_buy) or group_buy.final_price_per_unit is not None


def freeze_final_price(group_buy: Any, units: int) -> Decimal | None:
    """Stamp `final_price_per_unit` once, from the tier price at `units`.
    Returns the new price, or None when there is nothing to stamp (no tiers,
    or already stamped: it is never recomputed)."""
    if group_buy.final_price_per_unit is not None or not priced_at_close(group_buy):
        return None
    price = tier_price(group_buy, units)
    group_buy.final_price_per_unit = price
    return price
