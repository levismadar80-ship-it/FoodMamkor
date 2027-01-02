"""
Module:   product_daily_stock
Purpose:  Daily stock: how many units of a product (all its variants) or of
          one variant were already ordered for a pickup day, how many are
          left, the refusal of an order that would go past the limit, and the
          owner's prep list («מה להכין») per day. Also how many units one
          order may ask for: a product's minimum and its step.
Touches:  DB read only (product_orders, product_order_items, products,
          product_variants).
Does NOT: write a limit — the owner's ordering route does
          (routers/product_order_offer.py::put_product_ordering). Does NOT
          lock anything: create_order already holds the business row lock
          when it calls refuse_over_limit, so two orders for the last unit
          are counted one after the other.
Related:  app/services/product_order_create.py (the order), app/services/
          product_weekdays.py (the same Israel day of a slot),
          app/services/product_order_outbox.py (the «אזל» line in the
          new-order email), frontend/lib/daily-stock.js (the order sheet)
History:  Daily stock (Fischgrund bakery, 27/11/2026; creation)
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from typing import Any, Iterable

from fastapi import HTTPException, status
from sqlalchemy import true
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.models.catalog import Product, ProductVariant
from app.models.product_orders import (
    PRODUCT_ORDER_ACCEPTED_STATUSES,
    PRODUCT_ORDER_MAX_QTY_PER_ITEM,
    PRODUCT_ORDER_OPEN_STATUSES,
    PRODUCT_ORDER_WAITING_STATUSES,
    ProductOrder,
    ProductOrderItem,
)
from app.services.order_scope import ALL_ORDERS, OrderScope
from app.services.kashrut_claim_words import public_product_name  # MEH-2572
from app.services import prep_done  # MEH-4821
from app.services import prep_other_tools  # MEH-4462
from app.utils.clock import ISRAEL_TZ, utc_now
from app.models.utc_datetime import as_utc

# Every order that still holds its units: waiting, confirmed, ready, or
# already handed over. Declined / cancelled / expired / no-show give them back.
COUNTED_STATUSES: tuple[str, ...] = (*PRODUCT_ORDER_OPEN_STATUSES, "handed")
# The two halves of the prep list: confirmed by the business, and waiting.
# A handed order still holds its units (COUNTED_STATUSES) but is not on the
# prep list: it was already made and given.
CONFIRMED_STATUSES = PRODUCT_ORDER_ACCEPTED_STATUSES
WAITING_STATUSES = PRODUCT_ORDER_WAITING_STATUSES
PREP_STATUSES = (*WAITING_STATUSES, *CONFIRMED_STATUSES)
# The buyer sees «נשארו N» at or below this (Shopify / Amazon show a low-stock
# line only near the end).
LOW_STOCK_AT = 3
# The prep list's horizon: today and the next six days.
PREP_DAYS = 7
LIMIT_MIN = 1
LIMIT_MAX = 999


def sold_out_detail(name: str) -> dict[str, Any]:
    """409: nothing left of «name» on the slot's day."""
    return api_error_detail(
        "order_product_sold_out",
        "«{name}» אזל ליום שנבחר. אפשר לבחור יום אחר או להסיר אותו מההזמנה",
        name=name,
    )


def only_left_detail(name: str, left: int) -> dict[str, Any]:
    """409: fewer left of «name» on the slot's day than the order asks for."""
    return api_error_detail(
        "order_product_only_left",
        "מ«{name}» אפשר להזמין עד {left} ליום שנבחר. צריך להקטין כמות או לבחור יום אחר",
        name=name,
        left=left,
    )


def israel_day(start: datetime) -> date:
    """The Israel-clock day of a slot start (naive UTC or aware)."""
    aware = as_utc(start)
    return aware.astimezone(ISRAEL_TZ).date()


def _utc_bounds(first: date, last: date) -> tuple[datetime, datetime]:
    """Naive-UTC [start of `first`, start of the day after `last`) in Israel."""
    lo = datetime.combine(first, time.min, tzinfo=ISRAEL_TZ)
    hi = datetime.combine(last + timedelta(days=1), time.min, tzinfo=ISRAEL_TZ)
    return (
        lo.astimezone(UTC),
        hi.astimezone(UTC),
    )


@dataclass
class Booked:
    """Units ordered per (day, product) and per (day, variant)."""

    product: dict[tuple[date, Any], int]
    variant: dict[tuple[date, Any], int]


def booked(
    db: Session,
    producer_id: Any,
    days: Iterable[date],
    statuses: tuple[str, ...] = COUNTED_STATUSES,
    exclude_order: Any = None,
) -> Booked:
    """Units already ordered from this business on each of `days`, leaving
    out `exclude_order` (an order being moved to another slot)."""
    wanted = set(days)
    out = Booked(defaultdict(int), defaultdict(int))
    if not wanted:
        return out
    lo, hi = _utc_bounds(min(wanted), max(wanted))
    rows = (
        db.query(
            ProductOrder.slot_start,
            ProductOrderItem.product_id,
            ProductOrderItem.variant_id,
            ProductOrderItem.qty,
        )
        .join(ProductOrderItem, ProductOrderItem.order_id == ProductOrder.id)
        .filter(
            ProductOrder.producer_id == producer_id,
            ProductOrder.status.in_(statuses),
            ProductOrder.slot_start >= lo,
            ProductOrder.slot_start < hi,
            ProductOrderItem.product_id.isnot(None),
            ProductOrder.id != exclude_order if exclude_order is not None else true(),
        )
        .all()
    )
    for start, product_id, variant_id, qty in rows:
        day = israel_day(start)
        if day not in wanted:
            continue
        out.product[(day, product_id)] += int(qty)
        if variant_id is not None:
            out.variant[(day, variant_id)] += int(qty)
    return out


def _limit_of(row: Product | ProductVariant) -> int | None:
    """The row's daily_limit as a plain int (the column is typed Column[int])."""
    value: Any = row.daily_limit
    return None if value is None else int(value)


def left_of(limit: int | None, used: int) -> int | None:
    """Units left under `limit`; None = no limit."""
    return None if limit is None else max(int(limit) - used, 0)


def _variant_label(name: str, variant: ProductVariant) -> str:
    return f"{name} – {variant.name}"


def refuse_over_limit(
    db: Session,
    producer_id: Any,
    lines: list[ProductOrderItem],
    start: datetime,
    exclude_order: Any = None,
) -> None:
    """409 naming the first line (in the buyer's order) that would take its
    product or variant past the day's limit. Call under the business lock.
    `exclude_order`: an existing order moving to `start` — its own units are
    not counted twice (a proposed or accepted change of slot)."""
    day = israel_day(start)
    # MEH-4518: a line with no product (the owner's free line, or a product
    # since deleted) has no limit to check.
    lines = [line for line in lines if line.product_id is not None]
    ids = {line.product_id for line in lines}
    products = {p.id: p for p in db.query(Product).filter(Product.id.in_(ids)).all()}
    if not any(
        p.daily_limit is not None or any(v.daily_limit is not None for v in p.variants)
        for p in products.values()
    ):
        return
    taken = booked(db, producer_id, [day], exclude_order=exclude_order)
    asked_product: dict[Any, int] = defaultdict(int)
    asked_variant: dict[Any, int] = defaultdict(int)
    for line in lines:
        asked_product[line.product_id] += int(line.qty)
        if line.variant_id is not None:
            asked_variant[line.variant_id] += int(line.qty)
    for line in lines:
        product = products[line.product_id]
        _refuse_one(
            public_product_name(product),  # MEH-2572
            _limit_of(product),
            taken.product[(day, product.id)],
            asked_product[product.id],
        )
        variant = next((v for v in product.variants if v.id == line.variant_id), None)
        if variant is not None:
            _refuse_one(
                _variant_label(public_product_name(product), variant),
                variant.daily_limit,
                taken.variant[(day, variant.id)],
                asked_variant[variant.id],
            )


def _refuse_one(name: str, limit: int | None, used: int, asked: int) -> None:
    left = left_of(limit, used)
    if left is None or asked <= left:
        return
    detail = sold_out_detail(name) if left == 0 else only_left_detail(name, left)
    raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=detail)


# ---- how many units one order may ask for -------------------------------------


def _int_or_none(value: Any) -> int | None:
    return None if value is None else int(value)


def smallest_order(product: Any) -> int:
    """The fewest units one order may take: the minimum, else one step, else 1."""
    return int(product.min_order_qty or product.order_qty_step or 1)


QUANTITY_RULE_FIELDS = ("min_order_qty", "order_qty_step", "daily_limit")


def _most_a_day(
    product: Any, daily_limit: Any, size_limits: dict[Any, int | None]
) -> int | None:
    """What can be ordered in a day: the product's own limit, or less when
    every size has one. `size_limits` are the ones about to be saved."""
    sizes = [size_limits.get(v.id, v.daily_limit) for v in product.variants]
    tops = [] if daily_limit is None else [int(daily_limit)]
    limits = [int(limit) for limit in sizes if limit is not None]
    if limits and len(limits) == len(sizes):
        tops.append(sum(limits))
    return min(tops, default=None)


def _nearest_minimum(minimum: int, step: int) -> int:
    """A whole number of steps to offer: the next one up, or the one below it
    when that is past what one order line takes."""
    up = step * (minimum // step + 1)
    return (
        up if up <= PRODUCT_ORDER_MAX_QTY_PER_ITEM else step * max(1, minimum // step)
    )


def refuse_quantity_rule(
    product: Any,
    change: dict[str, Any],
    size_limits: dict[Any, int | None] | None = None,
) -> None:
    """422 for a rule nobody could order by: a minimum that is not a whole
    number of steps, or one above what the business makes in a day. Checks the
    row as it will be, and only when `change` touches the rule or the limits."""
    if not size_limits and not any(name in change for name in QUANTITY_RULE_FIELDS):
        return
    minimum, step, daily_limit = (
        change.get(name, getattr(product, name)) for name in QUANTITY_RULE_FIELDS
    )
    if minimum is not None and step is not None and int(minimum) % int(step):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=api_error_detail(
                "product_min_not_in_steps",
                "המינימום צריך להתחלק ב-{step}, למשל {example}",
                step=int(step),
                example=_nearest_minimum(int(minimum), int(step)),
            ),
        )
    least = int(minimum or step or 1)
    most = _most_a_day(product, daily_limit, size_limits or {})
    # With no rule there is nothing to refuse: a limit of 0 is not ours.
    if least > 1 and most is not None and least > most:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=api_error_detail(
                "product_min_above_daily",
                "המינימום להזמנה, {least}, גדול ממה שאפשר להזמין ביום, {limit}",
                least=least,
                limit=most,
            ),
        )


def _quantity_words(qty: int, price_unit: Any) -> int | str:
    """The count as it reads: 3 of a «ל-100 גרם» product is «300 גרם»
    (frontend/lib/order-basics.js weighedAmount)."""
    if price_unit == "100g":
        grams = qty * 100
        return f"{grams} גרם" if grams < 1000 else f"{grams / 1000:g} ק״ג"
    return f"{qty} ק״ג" if price_unit == "kg" else qty


def refuse_wrong_quantity(db: Session, lines: list[ProductOrderItem]) -> None:
    """409 naming the first product ordered below its minimum or off its step.
    All its lines (sizes, flavours, add-ons) are counted together."""
    ids = {line.product_id for line in lines if line.product_id is not None}
    asked: dict[Any, int] = defaultdict(int)
    for line in lines:
        asked[line.product_id] += int(line.qty)
    products = {p.id: p for p in db.query(Product).filter(Product.id.in_(ids)).all()}
    # In the order of the lines, so the product named is always the same one.
    for product_id, qty in asked.items():
        product = products.get(product_id)
        if product is None:
            continue
        least = smallest_order(product)
        step = _int_or_none(product.order_qty_step)
        if qty < least:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=api_error_detail(
                    "order_below_product_min",
                    "את «{name}» מזמינים לפחות {least}, ובהזמנה יש {qty}",
                    name=public_product_name(product),  # MEH-2572
                    least=_quantity_words(least, product.price_unit),
                    qty=_quantity_words(qty, product.price_unit),
                ),
            )
        if step is not None and qty % step:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=api_error_detail(
                    "order_off_product_step",
                    "את «{name}» מזמינים בכפולות של {step}, ובהזמנה יש {qty}",
                    name=public_product_name(product),  # MEH-2572
                    step=_quantity_words(step, product.price_unit),
                    qty=_quantity_words(qty, product.price_unit),
                ),
            )


def filled_by(db: Session, order: ProductOrder) -> list[str]:
    """The products / variants this order took to exactly zero left on its
    day — the «אזל» line of the new-order email. Empty when none."""
    day = israel_day(order.slot_start)  # type: ignore[arg-type]
    taken = booked(db, order.producer_id, [day])
    names: list[str] = []
    seen: set[Any] = set()
    for line in order.items:
        product = line.product
        if product is None:
            continue
        if product.id not in seen and product.daily_limit is not None:
            seen.add(product.id)
            if left_of(product.daily_limit, taken.product[(day, product.id)]) == 0:
                names.append(str(product.name))
        variant = next((v for v in product.variants if v.id == line.variant_id), None)
        if (
            variant is not None
            and variant.id not in seen
            and variant.daily_limit is not None
        ):
            seen.add(variant.id)
            if left_of(variant.daily_limit, taken.variant[(day, variant.id)]) == 0:
                names.append(_variant_label(str(product.name), variant))
    return names


def menu_stock(
    db: Session, producer_id: Any, products: list[Product], days: Iterable[date]
) -> list[dict[str, Any]]:
    """For the order menu: units left per offered day, only for the products
    and variants that have a limit. One row per (day, product, variant)."""
    limited = [
        p
        for p in products
        if p.daily_limit is not None
        or any(v.daily_limit is not None for v in p.variants)
    ]
    day_list = sorted(set(days))
    if not limited or not day_list:
        return []
    taken = booked(db, producer_id, day_list)
    rows: list[dict[str, Any]] = []
    for day in day_list:
        for product in limited:
            if product.daily_limit is not None:
                rows.append(
                    {
                        "day": day,
                        "product_id": product.id,
                        "variant_id": None,
                        "left": left_of(
                            _limit_of(product), taken.product[(day, product.id)]
                        ),
                    }
                )
            for variant in product.variants:
                if variant.daily_limit is not None:
                    rows.append(
                        {
                            "day": day,
                            "product_id": product.id,
                            "variant_id": variant.id,
                            "left": left_of(
                                variant.daily_limit, taken.variant[(day, variant.id)]
                            ),
                        }
                    )
    return rows


def _count_options(
    into: dict[tuple[str, str], dict[str, int]], options: Any, units: int, bucket: str
) -> None:
    """Add one order line's add-ons to a prep line's count, confirmed apart
    from waiting like the line itself: each option's count on one unit
    (none = 1) times the line's units (MEH-4572). Lines from before add-ons
    existed have no options and add nothing."""
    for opt in options or []:
        if not isinstance(opt, dict):
            continue
        each = opt.get("qty") or 1
        k = (str(opt.get("group", "")), str(opt.get("name", "")))
        cell = into.setdefault(k, {"confirmed": 0, "waiting": 0})
        cell[bucket] += int(each) * units


def prep_list(
    db: Session, producer_id: Any, today: date, scope: OrderScope = ALL_ORDERS
) -> list[dict[str, Any]]:
    """The owner's «מה להכין»: per day from today, per product and variant,
    units confirmed and units still waiting for her answer, with the limit,
    and the day's group buys and surprise bags (MEH-4462). Only days that
    have one of the three."""
    days = [today + timedelta(days=n) for n in range(PREP_DAYS)]
    lo, hi = _utc_bounds(days[0], days[-1])
    rows = scope.narrow(
        db.query(
            ProductOrder.slot_start,
            ProductOrder.slot_end,
            ProductOrder.status,
            ProductOrderItem.product_id,
            ProductOrderItem.variant_id,
            ProductOrderItem.name,
            ProductOrderItem.variant_name,
            ProductOrderItem.qty,
            ProductOrderItem.options,
            ProductOrderItem.price_unit,
        )
        .join(ProductOrderItem, ProductOrderItem.order_id == ProductOrder.id)
        .filter(
            ProductOrder.producer_id == producer_id,
            ProductOrder.status.in_(PREP_STATUSES),
            ProductOrder.slot_start >= lo,
            ProductOrder.slot_start < hi,
        )
    ).all()
    # MEH-3962: the unit is part of the key. A weighed line counts 100 g
    # steps or kilos, not pieces, and the screen prints the weight; orders
    # taken before an owner changed a product's unit stay on their own line
    # instead of adding kilos to 100 g steps.
    lines: dict[tuple[date, Any, Any, str, str | None, str], dict[str, int]] = {}
    # MEH-4572: per prep line, units of each add-on («מלא 3, ביצה 4»).
    picked: dict[
        tuple[date, Any, Any, str, str | None, str],
        dict[tuple[str, str], dict[str, int]],
    ] = {}
    # The first pickup or delivery of each line that is not over yet.
    now = utc_now()
    next_at: dict[tuple[date, Any, Any, str, str | None, str], datetime] = {}
    for start, end, state, pid, vid, name, vname, qty, options, unit in rows:
        key = (israel_day(start), pid, vid, str(name), vname, str(unit or "unit"))
        cell = lines.setdefault(key, {"confirmed": 0, "waiting": 0})
        ahead = prep_other_tools.still_ahead(start, end, now)
        if ahead is not None:
            next_at[key] = min(next_at.get(key, ahead), ahead)
        cell["confirmed" if state in CONFIRMED_STATUSES else "waiting"] += int(qty)
        bucket = "confirmed" if state in CONFIRMED_STATUSES else "waiting"
        _count_options(picked.setdefault(key, {}), options, int(qty), bucket)
    limits = _limits(db, {k[1] for k in lines if k[1] is not None})
    by_day: dict[date, list[dict[str, Any]]] = defaultdict(list)
    for (day, pid, vid, name, vname, unit), cell in sorted(
        lines.items(), key=lambda kv: (kv[0][0], kv[0][3], kv[0][4] or "")
    ):
        by_day[day].append(
            {
                "product_id": pid,
                "variant_id": vid,
                "name": name,
                "variant_name": vname,
                "confirmed": cell["confirmed"],
                "waiting": cell["waiting"],
                "price_unit": unit,
                "next_at": next_at.get((day, pid, vid, name, vname, unit)),
                # The variant's own limit on a variant line, else the
                # product's; product_limit always (the screen sums variants).
                "limit": limits.get(vid) if vid is not None else limits.get(pid),
                "product_limit": limits.get(pid),
                # Not «options»: that name on a line means «per unit» to
                # orderLineName (lib/product-variants.js); these are totals.
                "add_ons": [
                    {"group": g, "name": n, **counts}
                    for (g, n), counts in picked.get(
                        (day, pid, vid, name, vname, unit), {}
                    ).items()
                ],
            }
        )
    # MEH-4462: the day's group buys and surprise bags beside its products,
    # so a day with only those still shows.
    group_buys = prep_other_tools.group_buys_by_day(
        db, producer_id, days, lo, hi, scope, now
    )
    bags = prep_other_tools.bags_by_day(db, producer_id, days, scope, now)
    every_day = set(by_day) | set(group_buys) | set(bags)
    out = [
        {
            "day": day,
            "lines": by_day.get(day, []),
            "group_buys": group_buys.get(day, []),
            "bags": bags.get(day, []),
        }
        for day in sorted(every_day)
    ]
    prep_done.add_marks(db, producer_id, out, scope)
    return out


def _limits(db: Session, product_ids: set[Any]) -> dict[Any, int | None]:
    """daily_limit of each product and of each of its variants, by id."""
    if not product_ids:
        return {}
    out: dict[Any, int | None] = {}
    for product in db.query(Product).filter(Product.id.in_(product_ids)).all():
        out[product.id] = _limit_of(product)
        for variant in product.variants:
            out[variant.id] = variant.daily_limit
    return out
