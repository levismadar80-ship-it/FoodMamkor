"""
Module:   product_order_menu
Purpose:  The two reads that both the public order menu and the order route
          need: whether a business takes orders, and the slots it offers now.
Touches:  Reads producers, producer_order_settings, producer_order_windows.
          Writes nothing.
Does NOT: compute a slot — services/product_order_slots.py is the pure
          function; this module only feeds it the business's rows.
Related:  app/routers/product_order_offer.py (the menu),
          app/services/product_order_create.py (the order route)
History:  MEH-3263 (creation: lifted out of routers/product_order_offer.py so
          the order route offers exactly the slots the menu shows); MEH-3216
          gaps (the per-slot cap hides a full slot, manual or automatic);
          MEH-3970 (no delivery slot when no city can be priced); MEH-4000
          (attach_takes_site_orders_list: the listing's per-card answer);
          MEH-4000 follow-up 29/11 (menu_product_clause: takes_site_orders
          also needs one product the menu lists)
"""

from datetime import date, datetime
from types import SimpleNamespace
from typing import Any

from sqlalchemy import ColumnElement, and_, func, or_, select, true
from sqlalchemy.orm import Session

from app.config import settings
from app.models.catalog import Product
from app.models.models import Producer
from app.models.product_orders import (
    PRODUCT_ORDER_OPEN_STATUSES,
    ProducerOrderSettings,
    ProducerOrderWindow,
)
from app.services import indexnow, order_places
from app.services import product_order_delivery as delivery
from app.services.delivery_zones import zone_names  # MEH-4197
from app.services.product_order_slots import (
    ClosedDays,
    Slot,
    rules_of,
    windows_for,
    compute_slots,
    horizon_days,
)


def windows(db: Session, producer_id: Any) -> list[Any]:
    """The business's week. A window that names a delivery zone the business
    no longer has reads as a business-wide delivery window (MEH-4197), so the
    menu never offers a dead zone and the owner's next save passes."""
    rows = (
        db.query(ProducerOrderWindow)
        .filter(ProducerOrderWindow.producer_id == producer_id)
        .order_by(
            ProducerOrderWindow.weekday,
            ProducerOrderWindow.start_time,
            ProducerOrderWindow.fulfilment,
        )
        .all()
    )
    if not any(w.zone_name for w in rows):
        return rows
    producer = db.query(Producer).filter(Producer.id == producer_id).one()
    known = zone_names(producer)
    return [
        w if not w.zone_name or w.zone_name in known else _without_zone(w) for w in rows
    ]


def _without_zone(window: ProducerOrderWindow) -> SimpleNamespace:
    # A copy, not the row: an edited row would be written on the next flush.
    return SimpleNamespace(
        weekday=window.weekday,
        start_time=window.start_time,
        end_time=window.end_time,
        fulfilment=window.fulfilment,
        location_id=window.location_id,
        zone_name=None,
    )


def closed_days(producer: Producer) -> ClosedDays:
    """The owner's closed dates and vacation, read from where she already
    keeps them (producers.special_hours / availability_state / vacation_until)."""
    dates = set()
    for key, entry in (producer.special_hours or {}).items():
        if isinstance(entry, dict) and not entry.get("ranges"):
            try:
                dates.add(date.fromisoformat(key))
            except ValueError:
                continue
    on_vacation = producer.availability_state == "on_vacation"
    until = producer.vacation_until if on_vacation else None
    return ClosedDays(
        dates=frozenset(dates),
        until=until,  # type: ignore[arg-type]
        open_ended=bool(on_vacation and until is None),
    )


def takes_orders(producer: Producer | None, row: ProducerOrderSettings | None) -> bool:
    """One answer for every "no": unknown business, not shown on the site, a
    seeded test row, ordering never switched on, or switched off — or no
    business number to show on the order form (MEH-3216; the settings route
    refuses that, this covers a row written any other way)."""
    return bool(
        producer is not None
        and not producer.is_test
        and indexnow.is_public_business(producer)
        and row is not None
        and row.enabled
        and row.business_id_number
    )


def seller_id_number(db: Session, producer_id: Any) -> str | None:
    """MEH-4008: the number the buyer was shown before ordering, for the
    written record after it (Consumer Protection Law §14ג): the confirmation
    email and the buyer's order page."""
    row = (
        db.query(ProducerOrderSettings.business_id_number)
        .filter(ProducerOrderSettings.producer_id == producer_id)
        .first()
    )
    return str(row[0]) if row is not None and row[0] else None


def menu_product_clause(
    alcohol_licensed: bool | ColumnElement[bool],
) -> ColumnElement[bool]:
    """The products the order menu lists: not a draft (MEH-2312), orderable,
    priced, and no alcohol unless the business holds a licence.

    One definition for the menu (services/product_order_menu_view.menu_products)
    and for takes_site_orders, so «להזמנה» and the «הזמנה במהמקור» filter never
    point at a menu with nothing to add. `alcohol_licensed` is a plain bool for
    one business, or a column for the listing's correlated query.
    """
    if alcohol_licensed is True:
        alcohol_ok: ColumnElement[bool] = true()
    elif alcohol_licensed is False:
        alcohol_ok = Product.contains_alcohol.is_(False)
    else:
        alcohol_ok = or_(alcohol_licensed, Product.contains_alcohol.is_(False))
    return and_(
        Product.is_draft.is_(False),
        Product.is_orderable.is_(True),
        Product.price_min.isnot(None),
        alcohol_ok,
    )


def _with_menu_products(db: Session, rows: list[ProducerOrderSettings]) -> set[Any]:
    """The producer ids among `rows` whose menu lists at least one product.
    One query for the whole batch."""
    if not rows:
        return set()
    clauses = [
        and_(
            Product.producer_id == row.producer_id,
            menu_product_clause(bool(row.alcohol_licensed)),
        )
        for row in rows
    ]
    found = db.execute(
        select(Product.producer_id).where(or_(*clauses)).distinct()
    ).scalars()
    return set(found)


def takes_site_orders(db: Session, producer: Any) -> bool:
    """Does this business lead with «להזמנה» and appear in «הזמנה במהמקור»?

    takes_orders, plus one product on the menu (follow-up 29/11), so the page
    never points at a menu with nothing to add. The one answer for a single
    business: the page (attach_takes_site_orders) and the chat
    (chat_business_context) call it; the listing's batch twin is
    attach_takes_site_orders_list and its SQL twin producer_listing.
    site_orders_condition. The menu route itself keeps takes_orders alone.
    False with no query while the site flag is off (its default).
    """
    if not getattr(settings, "product_orders_enabled", False):
        return False
    row = (
        db.query(ProducerOrderSettings)
        .filter(ProducerOrderSettings.producer_id == producer.id)
        .first()
    )
    if row is None or not takes_orders(producer, row):
        return False
    return row.producer_id in _with_menu_products(db, [row])


def attach_takes_site_orders(db: Session, result: Any, producer: Producer) -> None:
    """Set `takes_site_orders` on a business page payload (takes_site_orders).
    Left at its default while the site flag is off."""
    if not getattr(settings, "product_orders_enabled", False):
        return
    result.takes_site_orders = takes_site_orders(db, producer)


def has_open_slot(db: Session, producer: Producer, now_utc: datetime) -> bool:
    """MEH-4261: does the order form have at least one time to offer now?

    The same slots the menu and the order route offer (offered_slots), so the
    page shows «להזמנה» and «הזמנה מראש» only when the form behind them has a
    time to pick. Kept apart from takes_site_orders on purpose: the listing's
    «הזמנה במהמקור» filter and its SQL twin stay a question about the business
    (MEH-4000 mirror), not about this hour's free slots.
    """
    row = (
        db.query(ProducerOrderSettings)
        .filter(ProducerOrderSettings.producer_id == producer.id)
        .first()
    )
    if row is None or not takes_orders(producer, row):
        return False
    return bool(offered_slots(db, producer, row, now_utc))


def attach_order_slot_open(
    db: Session, result: Any, producer: Producer, now_utc: datetime
) -> None:
    """MEH-4261: set `order_slot_open` on a payload that already says
    `takes_site_orders`. Left False when the business takes no site orders,
    so no slot is computed for almost every page view."""
    if not getattr(result, "takes_site_orders", False):
        result.order_slot_open = False
        return
    result.order_slot_open = has_open_slot(db, producer, now_utc)


def attach_takes_site_orders_list(producers: list[Any], db: Session) -> list[Any]:
    """MEH-4000: batch-set `takes_site_orders` on one page of the listing.

    The same answer as the business page (takes_orders and one product on the
    menu), two queries for the page, so a card and the «הזמנה במהמקור» filter
    (producer_listing.site_orders_condition) agree about every business.
    None while the site flag is off.
    """
    for p in producers:
        p.takes_site_orders = False
    if not producers or not getattr(settings, "product_orders_enabled", False):
        return producers
    ids = [p.id for p in producers]
    rows = (
        db.query(ProducerOrderSettings)
        .filter(ProducerOrderSettings.producer_id.in_(ids))
        .all()
    )
    by_producer = {row.producer_id: row for row in rows}
    takers = [
        by_producer[p.id] for p in producers if takes_orders(p, by_producer.get(p.id))
    ]
    with_menu = _with_menu_products(db, takers)
    for p in producers:
        p.takes_site_orders = p.id in with_menu
    return producers


def _longest_lead(db: Session, producer_id: Any, alcohol_licensed: bool) -> int | None:
    """MEH-4012: the longest `lead_days` among the products the menu lists,
    so a product ordered weeks ahead still has days left to choose."""
    found = db.execute(
        select(func.max(Product.lead_days)).where(
            Product.producer_id == producer_id,
            menu_product_clause(alcohol_licensed),
        )
    ).scalar()
    return int(found) if found is not None else None


def offered_slots(
    db: Session,
    producer: Producer,
    row: ProducerOrderSettings,
    now_utc: datetime,
    as_business: bool = False,
) -> list[Slot]:
    """The slots the business offers at `now_utc`.

    `as_business=True` is the business proposing a new time to a buyer: she
    is bound neither by the notice she asks of buyers (lead time 0) nor by
    her own cap per slot — she may choose to take one more."""
    rules = rules_of(row, lead_time_hours=0 if as_business else None)
    point_ids = [p.id for p in order_places.pickup_points(db, producer.id)]
    own = windows_for(rules, list(windows(db, producer.id)))  # MEH-4012
    slots = compute_slots(
        order_places.expand_to_points(own, point_ids),
        rules,
        now_utc,
        closed_days(producer),
        horizon_days(
            _longest_lead(db, producer.id, bool(row.alcohol_licensed)),
            int(row.horizon_days),
        ),
    )
    has_delivery = any(slot.fulfilment == "delivery" for slot in slots)
    if (
        has_delivery
        and not as_business
        and not delivery.can_price_some_city(db, producer)
    ):
        # MEH-3970: a delivery no city can be priced for is not offered. The
        # business proposing a time keeps them: an order made before she
        # removed her fee still needs a delivery slot to move to.
        slots = [slot for slot in slots if slot.fulfilment != "delivery"]
    cap = row.auto_confirm_slot_cap
    if as_business or cap is None or not slots:
        return slots
    load = _slot_load(db, producer.id, slots)
    return [
        slot
        for slot in slots
        if load.taken(slot.start, slot.fulfilment, slot.place()) < int(cap)
    ]


def _slot_load(
    db: Session, producer_id: Any, slots: list[Slot]
) -> order_places.SlotLoad:
    """Open orders per start and place over the menu's span; a slot is full
    when its place holds `cap` of them (MEH-4196: per point, not per hour). A request still
    waiting for her answer counts: otherwise a business that confirms by
    hand would find ten requests in a slot she capped at three.

    # MEH-3216: the column is named for auto-confirm (stage 1), but since the
    # gaps PR it is the business's one cap per slot, whether she confirms by
    # hand or automatically — «עד כמה הזמנות בכל מועד (לא חובה)». A full slot
    # is simply not offered, so the order route answers SLOT_GONE_DETAIL.

    Matched on the exact start: after she changes `slot_minutes`, orders on
    the old grid no longer line up with the new starts and are not counted
    until they pass. An order in `change_proposed` counts at its current
    start; the buyer accepting moves it to the time the business chose,
    even into a full slot — her choice, like her own proposal.
    """
    return order_places.load_between(
        db,
        producer_id,
        PRODUCT_ORDER_OPEN_STATUSES,
        min(slot.start for slot in slots),
        max(slot.start for slot in slots),
    )
