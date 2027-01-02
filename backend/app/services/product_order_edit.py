"""
Module:   product_order_edit
Purpose:  «עריכת ההזמנה» (26/12/2026, from Shopify's order edit): the business
          changes what an open order holds after the buyer sent it — a
          quantity, a line taken off, a menu line or a free line added — and
          the total moves by exactly what changed. One event row records it.
Touches:  product_orders / product_order_items (the order row locked, after the
          business row, the same order of locks as order creation);
          product_order_events (one row, the status unchanged).
Does NOT: re-price a line that stays: it keeps the price the buyer was quoted.
          Does NOT write the buyer's message (product_order_update_message;
          Sapir 29/12/2026: the site tells her). Does NOT check the weekday, the lead time or
          the serving hours of an added product: the business chose to add it
          (the same as an order it adds by hand); the daily stock IS checked.
          Does NOT check the minimum order, nor raise the delivery fee: an
          order that shrinks keeps the fee it was sent with. One that grows
          past the sum delivery is free from stops paying it (MEH-4821).
          Does NOT edit an order waiting for the buyer's answer to a proposed
          change (its proposed total was priced with these lines), nor one
          still waiting for the business («להציע שינוי» covers it), nor a
          closed one. Does NOT commit: the route does.
Related:  app/services/product_order_sold_out.py (a line off many orders at
          once, the same arithmetic), app/services/product_order_create.py
          order_lines (how an added menu line is priced),
          app/routers/product_order_edit.py
History:  Created 26/12/2026 (Shopify ideas thread, Sapir's go 26/12 22:23 IL);
          MEH-4467 (the buyer is told, 29/12/2026)
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass
from types import SimpleNamespace
from typing import Any, cast

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.market import MARKET
from app.models.catalog import Product
from app.models.models import Producer
from app.models.product_orders import (
    PRODUCT_ORDER_ACCEPTED_STATUSES,
    PRODUCT_ORDER_MAX_LINES,
    ProductOrder,
    ProductOrderEvent,
    ProductOrderItem,
)
from app.schemas.product_order_edit import OrderEditIn
from app.services import product_daily_stock
from app.services import product_multi_buy  # «3 ב-100»: the one line sum
from app.services import product_order_actions as actions
from app.services import product_order_delivery as delivery
from app.services import product_order_payments as payments
from app.services import product_order_shipping as shipping
from app.services import product_order_update_message as update_message
from app.services.product_order_create import (
    MAX_ORDER_TOTAL_AGOROT,
    TOO_LARGE_DETAIL,
    order_lines,
)
from app.services.product_order_free_lines import free_lines
from app.services.product_order_copy import PRICE_CHANGED_NOTE
from app.services.product_order_guards import order_settings
from app.services.product_order_paid import to_pay_agorot
from app.services.product_order_state import Actor
from app.utils.clock import utc_now
from app.utils.money import shekels_text

# Taken on and not handed over. Not a waiting order: «להציע שינוי» changes it
# and asks the buyer, and an edit would pass over that.
EDITABLE_STATUSES = PRODUCT_ORDER_ACCEPTED_STATUSES
MAX_EDITS_PER_ORDER = 20  # one event row each; the history shows them all
NOTE_MAX = 500  # product_order_events.note (ck_product_order_events_note_len)

CLOSED_DETAIL = api_error_detail(
    "order_edit_closed",
    "אי אפשר לשנות את המוצרים בהזמנה הזאת עכשיו",
)
LINE_GONE_DETAIL = api_error_detail(
    "order_edit_line_gone",
    "ההזמנה השתנתה בינתיים. רעננו את הדף ונסו שוב",
)
EMPTY_DETAIL = api_error_detail(
    "order_edit_empty",
    "צריך להשאיר לפחות מוצר אחד. אפשר גם לבטל את ההזמנה כולה",
)
TOO_MANY_LINES_DETAIL = api_error_detail(
    "order_edit_too_many_lines",
    "אפשר עד {max} מוצרים שונים בהזמנה אחת",
    max=PRODUCT_ORDER_MAX_LINES,
)
TWIN_DETAIL = api_error_detail(
    "order_edit_twin_line",
    "המוצר הזה כבר בהזמנה. אפשר לשנות את הכמות שלו",
)
NEEDS_FINAL_DETAIL = api_error_detail(
    "order_edit_needs_final_total",
    "יש מוצר במחיר משוער, לכן צריך לכתוב את המחיר הסופי החדש",
)

TOO_MANY_EDITS_DETAIL = api_error_detail(
    "order_edit_too_many_edits",
    "ההזמנה כבר שונתה {max} פעמים, ואי אפשר לשנות אותה שוב",
    max=MAX_EDITS_PER_ORDER,
)
ALCOHOL_DETAIL = api_error_detail(
    "order_edit_alcohol",
    "אי אפשר להוסיף אלכוהול בלי הצהרת גיל. הלקוח צריך להזמין אותו בעצמו באתר",
)
DAY_LIMIT_DETAIL = api_error_detail(
    "order_edit_day_limit",
    "הכמות עוברת את המגבלה היומית שקבעתם לאחד המוצרים. צריך להקטין אותה",
)


def _edit_refused(detail: Any) -> HTTPException:
    return HTTPException(status_code=status.HTTP_409_CONFLICT, detail=detail)


@dataclass
class _Plan:
    """What the edit does to the order's lines, before it is applied."""

    kept: dict[Any, int]  # line id → new qty
    removed: list[ProductOrderItem]
    added: list[ProductOrderItem]
    touches_estimate: bool  # a changed, removed or added line is an estimate


def _line_identity(line: ProductOrderItem) -> tuple[Any, Any, tuple[str, ...]]:
    """A menu line's identity: the product, the size and the picked options,
    counts included («פעמיים גבינה» is another line)."""
    picked: Any = line.options or []
    options = tuple(sorted(f"{o.get('id')}x{o.get('qty', 1)}" for o in picked))
    return (line.product_id, line.variant_id, options)


def _added_lines(
    db: Session, order: ProductOrder, body: OrderEditIn
) -> list[ProductOrderItem]:
    if not body.items and not body.free_items:
        return []
    row = order_settings(db, order.producer_id)
    licensed = bool(row.alcohol_licensed) if row is not None else False
    # order_lines reads only `producer_id` and `items` of an order body.
    wanted = SimpleNamespace(producer_id=order.producer_id, items=body.items)
    menu = order_lines(db, wanted, licensed) if body.items else []  # type: ignore[arg-type]
    # The age declaration is the buyer's: the business cannot make it for them.
    if any(line.contains_alcohol for line in menu) and not order.age_declared:
        raise _edit_refused(ALCOHOL_DETAIL)
    if str(order.fulfilment) == "shipping" and menu:
        shipping.refuse_unshippable(db, [line.product_id for line in menu])
    return [*menu, *free_lines(body.free_items)]


def _plan(db: Session, order: ProductOrder, body: OrderEditIn) -> _Plan:
    by_id = {str(line.id): line for line in order.items}
    seen = {str(line.line_id): line.qty for line in body.seen}
    if seen != {lid: int(line.qty) for lid, line in by_id.items()}:
        raise _edit_refused(LINE_GONE_DETAIL)
    kept = {str(k.line_id): k.qty for k in body.keep}
    if any(line_id not in by_id for line_id in kept):
        raise _edit_refused(LINE_GONE_DETAIL)
    removed = [line for lid, line in by_id.items() if lid not in kept]
    added = _added_lines(db, order, body)
    if not kept and not added:
        raise _edit_refused(EMPTY_DETAIL)
    if len(kept) + len(added) > PRODUCT_ORDER_MAX_LINES:
        raise _edit_refused(TOO_MANY_LINES_DETAIL)
    staying = {
        _line_identity(by_id[lid]) for lid in kept if by_id[lid].product_id is not None
    }
    if any(
        line.product_id is not None and _line_identity(line) in staying
        for line in added
    ):
        raise _edit_refused(TWIN_DETAIL)
    requantified = [by_id[lid] for lid, qty in kept.items() if qty != by_id[lid].qty]
    touched = [*removed, *added, *requantified]
    return _Plan(
        kept=kept,
        removed=removed,
        added=added,
        touches_estimate=any(bool(line.price_is_estimate) for line in touched),
    )


def _line_label(line: ProductOrderItem) -> str:
    return f"{line.name} · {line.variant_name}" if line.variant_name else str(line.name)


def _edit_note(plan: _Plan, order: ProductOrder) -> str:
    """The event note, in the words of the order's history."""
    by_id = {str(line.id): line for line in order.items}
    parts = [f"נוסף: {_line_label(line)}, כמות {line.qty}" for line in plan.added]
    parts += [f"הוסר: {_line_label(line)}" for line in plan.removed]
    parts += [
        f"{_line_label(by_id[lid])}: כמות {qty} במקום {by_id[lid].qty}"
        for lid, qty in plan.kept.items()
        if qty != by_id[lid].qty
    ]
    return "; ".join(parts)[:NOTE_MAX]


def _price_note(body: OrderEditIn) -> str:
    """The same products at another final price."""
    price = shekels_text(body.final_total_agorot or 0)
    return f"{PRICE_CHANGED_NOTE} {price} {MARKET.currency_symbol}"


def _units(order: ProductOrder) -> Counter[Any]:
    """Units per product and per size: what the day's limits count."""
    units: Counter[Any] = Counter()
    for line in order.items:
        for key in (line.product_id, line.variant_id):
            if key is not None:
                units[key] += int(line.qty)
    return units


def _refuse_over_the_day(
    db: Session, order: ProductOrder, before: Counter[Any]
) -> None:
    """The day's limit, for the products this edit takes more of. One that
    stays or goes down is let through even when the day is already full."""
    now = _units(order)
    more = {
        line.product_id
        for line in order.items
        if now[line.product_id] > before[line.product_id]
        or now[line.variant_id] > before[line.variant_id]
    }
    try:
        product_daily_stock.refuse_over_limit(
            db,
            order.producer_id,
            [line for line in order.items if line.product_id in more],
            order.slot_start,  # type: ignore[arg-type]
            exclude_order=order.id,
        )
    except HTTPException:  # its words offer the buyer another day
        raise _edit_refused(DAY_LIMIT_DETAIL) from None


def _changes_nothing(plan: _Plan, order: ProductOrder) -> bool:
    by_id = {str(line.id): line for line in order.items}
    return (
        not plan.added
        and not plan.removed
        and all(by_id[lid].qty == qty for lid, qty in plan.kept.items())
    )


def _apply_plan(db: Session, order: ProductOrder, plan: _Plan) -> None:
    changed = {line.product_id for line in [*plan.removed, *plan.added]}
    changed |= {
        line.product_id
        for line in order.items
        if plan.kept.get(str(line.id), line.qty) != line.qty
    }
    for line in plan.removed:
        order.items.remove(line)  # delete-orphan: the row goes with it
    for line in order.items:
        line.qty = plan.kept[str(line.id)]
    for line in plan.added:
        order.items.append(line)
    _put_back(order, plan.added)
    _reprice_deals(db, order, changed)


def _put_back(order: ProductOrder, added: list[ProductOrderItem]) -> None:
    """A product that ran out and is in the order again did not «come off»:
    the order page and the message about it stop naming it (MEH-4467)."""
    names = {(line.name, line.variant_name) for line in added}
    still_off: Any = [
        item
        for item in cast("list[dict[str, Any]]", order.removed_items or [])
        if (item["name"], item.get("variant_name")) not in names
    ]
    if len(still_off) != len(order.removed_items or []):
        order.removed_items = still_off or None  # type: ignore[assignment]  # legacy Column annotation


def _reprice_deals(db: Session, order: ProductOrder, changed: set[Any]) -> None:
    """«3 ב-100» counts a product's units over the whole order, so a product
    whose quantity moved gets the deal it has today, never on top of a lower
    price its line was sold at; one the edit did not touch keeps what it saved
    when it was ordered."""
    products = {
        product.id: product
        for product in db.query(Product).filter(
            Product.id.in_([pid for pid in changed if pid is not None])
        )
    }
    # A free line, or one whose product was deleted, has no product to price
    # it by: it keeps the saving it was sold with.
    product_multi_buy.apply(
        [line for line in order.items if line.product_id in products], products
    )


def _new_totals(
    order: ProductOrder, plan: _Plan, body: OrderEditIn, delta: int
) -> None:
    """`delta`: what the products' sum moved by, in agorot."""
    estimated: Any = max(0, int(order.estimated_total_agorot) + delta)
    order.estimated_total_agorot = estimated
    if order.final_total_agorot is None:
        return  # the business sets it when it confirms, as before
    if body.final_total_agorot is not None:
        final: Any = body.final_total_agorot
    elif plan.touches_estimate:
        raise _edit_refused(NEEDS_FINAL_DETAIL)
    else:
        final = max(0, int(order.final_total_agorot) + delta)
    order.final_total_agorot = final


def free_delivery_from(db: Session, order: ProductOrder) -> int | None:
    """Agorot: the products' sum from which this order's delivery or parcel is
    free today; None when it pays no fee, or nothing makes it free."""
    producer = db.get(Producer, order.producer_id)
    if not order.delivery_fee_agorot or producer is None:
        return None
    if str(order.fulfilment) == "shipping":
        row = order_settings(db, producer.id)
        return shipping.free_shipping_from_agorot(row, producer) if row else None
    facts = delivery.facts_for(db, producer, str(order.delivery_city))
    return delivery.free_above_agorot(facts)


def _free_the_delivery(
    db: Session, order: ProductOrder, before: int, after: int
) -> None:
    """The order grew to the sum the page promises free delivery from."""
    if after <= before:
        return
    free_from = free_delivery_from(db, order)
    if free_from is not None and after >= free_from:
        order.delivery_fee_agorot = 0  # type: ignore[assignment]  # an Integer Column() field mypy types as Column[int]


def refuse_past_the_cap(db: Session, order: ProductOrder) -> None:
    edits = (
        db.query(ProductOrderEvent.id)
        .filter(
            ProductOrderEvent.order_id == order.id,
            ProductOrderEvent.from_status == ProductOrderEvent.to_status,
        )
        .count()
    )
    if edits >= MAX_EDITS_PER_ORDER:
        raise _edit_refused(TOO_MANY_EDITS_DETAIL)


def edit_order(
    db: Session, order_id: Any, actor: Actor, body: OrderEditIn
) -> ProductOrder:
    """Apply the business's change to one of its open orders, or refuse it
    whole: nothing is written when any part is refused."""
    found = db.get(ProductOrder, order_id)
    if found is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=actions.NOT_FOUND_DETAIL
        )
    # The same order of locks as order creation and «נגמר»: the business,
    # then the order.
    actions.lock_business(db, found.producer_id)
    order = actions.lock_order(db, order_id)
    current = str(order.status)
    # A request outside the menu (MEH-4390) has no lines, only the agreed price.
    if current not in EDITABLE_STATUSES or order.is_custom:
        raise _edit_refused(CLOSED_DETAIL)
    plan = _plan(db, order, body)
    # MEH-4467: the same price sent again is no change: the buyer is messaged on one.
    same_price = body.final_total_agorot is None or (
        order.final_total_agorot in (None, body.final_total_agorot)
    )
    if _changes_nothing(plan, order) and same_price:
        return order
    refuse_past_the_cap(db, order)
    note = _edit_note(plan, order) or _price_note(body)
    owed_before = to_pay_agorot(order)
    units_before = _units(order)
    subtotal_before = product_multi_buy.lines_total_agorot(order.items)
    _apply_plan(db, order, plan)
    subtotal = product_multi_buy.lines_total_agorot(order.items)
    if subtotal > MAX_ORDER_TOTAL_AGOROT:
        raise _edit_refused(TOO_LARGE_DETAIL)
    _refuse_over_the_day(db, order, units_before)
    _new_totals(order, plan, body, subtotal - subtotal_before)
    # A final price typed in this edit is what the products cost in the end.
    final = body.final_total_agorot
    reached = subtotal if final is None else min(subtotal, final)
    _free_the_delivery(db, order, subtotal_before, reached)
    payments.settle_after_edit(db, order, owed_before)
    # A swap at the same price changes no column of the order itself, and an
    # app's confirm token is bound to this time (services/mcp_owner_orders.py).
    order.updated_at = utc_now()  # type: ignore[assignment]
    db.add(
        ProductOrderEvent(
            order_id=order.id,
            from_status=current,
            to_status=current,
            actor=actor.kind,
            actor_user_id=actor.user_id,
            note=note,
        )
    )
    db.flush()
    update_message.owe_update(db, order, "edited")
    return order
