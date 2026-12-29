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
          also needs one product the menu lists); MEH-4561/MEH-4261
          (handover_clause: and a way to hand an order over, so «להזמנה»
          never leads to a form with no time to pick; a pickup slot with no
          point needs the main address, else it is not offered); MEH-4786
          (home_pickup_clause: site orders collected at the main address)
"""

from dataclasses import replace
from datetime import date, datetime, time
from types import SimpleNamespace
from typing import Any

from sqlalchemy import ColumnElement, and_, func, or_, select, true
from sqlalchemy.orm import Session, object_session

from app.api_errors import api_error_detail
from app.models.catalog import Product, ProducerLocation
from app.models.models import Producer, User
from app.models.product_orders import (
    PRODUCT_ORDER_OPEN_STATUSES,
    ProducerOrderSettings,
    ProducerOrderWindow,
)
from app.services import order_cutoffs  # Refs MEH-4467
from app.services import order_places
from app.services import product_lead_days
from app.services import product_variants
from app.pricing import billing_is_on
from app.services.capabilities import orders_stopped, stopped_among
from app.services.holiday_hours import _weekday_ranges
from app.services.producer_listing import is_business_row
from app.services import product_order_delivery as delivery
from app.services import product_order_shipping as shipping  # MEH-4293
from app.services.delivery_zones import zone_names  # MEH-4197
from app.services.product_order_guards import (
    order_settings,
    product_orders_enabled,
)
from app.services.product_order_slots import (
    TIME_MODE_DAY,
    ClosedDays,
    Hours,
    Slot,
    rules_of,
    windows_for,
    compute_slots,
    horizon_days,
)
from app.services.availability_validation import opening_soon  # MEH-4571
from app.models.utc_datetime import as_utc
from app.utils.clock import ISRAEL_TZ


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


def _range_times(ranges: list[dict[str, str]]) -> Hours:
    return tuple(
        (time.fromisoformat(r["open"]), time.fromisoformat(r["close"])) for r in ranges
    )


def closed_days(producer: Producer) -> ClosedDays:
    """The owner's closed dates, shorter days and vacation, read from where
    she already keeps them (producers.special_hours / availability_state /
    vacation_until)."""
    dates = set()
    short = {}
    for key, entry in (producer.special_hours or {}).items():
        if not isinstance(entry, dict):
            continue
        try:
            day = date.fromisoformat(key)
        except ValueError:
            continue
        if not entry.get("ranges"):
            dates.add(day)
            continue
        # MEH-4467: the page shows these hours for that date.
        usual = _weekday_ranges(producer.order_window, day)
        try:
            short[day] = (_range_times(usual), _range_times(entry["ranges"]))
        except (KeyError, TypeError, ValueError):
            continue  # an old row in another shape changes nothing
    on_vacation = producer.availability_state == "on_vacation"
    until = producer.vacation_until if on_vacation else None
    return ClosedDays(
        dates=frozenset(dates),
        until=until,  # type: ignore[arg-type]
        open_ended=bool(on_vacation and until is None),
        short=short,
    )


def is_test_run(producer: Producer | None, buyer: User | None) -> bool:
    """An admin buying from a business hidden with «עסק בדיקה»: a real order,
    end to end, that no customer can place (Sapir's card, 23/12/2026; the way
    DoorDash's test stores take orders only from a designated login)."""
    return bool(
        producer is not None
        and producer.is_test
        and buyer is not None
        and buyer.role == "admin"
    )


def _set_up_for_orders(
    producer: Producer | None,
    row: ProducerOrderSettings | None,
    buyer: User | None = None,
) -> bool:
    """One answer for every "no": unknown business, not shown on the site, a
    test business, ordering never switched on, or switched off — or no
    business number to show on the order form (MEH-3216; the settings route
    refuses that, this covers a row written any other way) — or not open yet
    (MEH-4571, «נפתח בקרוב»). `buyer`: who is asking, when the caller knows.
    It matters only for a test business, which answers yes to an admin."""
    return bool(
        producer is not None
        and not opening_soon(producer)
        and is_business_row(producer, include_test=is_test_run(producer, buyer))
        and row is not None
        and row.enabled
        and row.business_id_number
    )


def takes_orders(
    producer: Producer | None,
    row: ProducerOrderSettings | None,
    buyer: User | None = None,
) -> bool:
    """_set_up_for_orders, and billing did not stop new paid orders: a business
    that did not approve the payment terms takes none (MEH-3180, business terms §4)."""
    if producer is None or not _set_up_for_orders(producer, row, buyer):
        return False
    db = object_session(producer) if billing_is_on() else None
    return db is None or not orders_stopped(db, producer.id)


# MEH-4467 bug 19: the copy lives in he.json error.api.orders_not_taking.
ORDERS_OFF_DETAIL = api_error_detail(
    "orders_not_taking", "בית העסק לא מקבל כרגע הזמנות באתר"
)


def not_taking_detail(producer: Producer | None, buyer: User | None, plain: Any) -> Any:
    """What a refused order, quote or code request answers when
    takes_orders() said no. A business on the site says it is not taking
    orders (it switched them off, it opens soon, billing stopped them), so a
    form left open explains itself; any other «no» stays `plain`, the bare
    not found, with no hint that a hidden business exists."""
    if producer is not None and is_business_row(
        producer, include_test=is_test_run(producer, buyer)
    ):
        return ORDERS_OFF_DETAIL
    return plain


def auto_confirms(row: ProducerOrderSettings) -> bool:
    """The business confirms by itself: the switch on with her cap per slot,
    and hours to pick (a day order waits for her to agree an hour, MEH-4012).
    The one rule the create path and the buyer's menu share, so the order
    sheet cannot promise an automatic answer the create path would not give.
    A weighed line still waits for her (the create path checks the lines)."""
    return bool(
        row.auto_confirm
        and row.auto_confirm_slot_cap is not None
        and row.time_mode != "day"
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
        Product.on_public_page(),  # MEH-2312, MEH-3926, season not over
        Product.is_orderable.is_(True),
        product_variants.priced_clause(),  # MEH-4467: a price, or one on every size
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


def _has_text_sql(column: Any) -> ColumnElement[bool]:
    return func.coalesce(func.trim(column), "") != ""


def home_place_clause(producer_id: Any) -> ColumnElement[bool]:
    """MEH-4561: the business has a main address a buyer can be sent to.

    A pickup slot with no point is picked up at the business's primary
    location: the order sheet names it (lib/order-sheet.js onlyPickupPlace)
    and a confirmed order gives it (product_order_views.pickup_address), as
    public as she made it: its city, or its street on an `exact` location
    (product_order_views._location_text). With neither there is nowhere to
    send the buyer, so the slot is not offered. `producer_id` is a value for
    one business or a column for a correlated query.
    """
    return (
        select(ProducerLocation.id)
        .where(
            ProducerLocation.producer_id == producer_id,
            ProducerLocation.is_primary.is_(True),
            or_(
                _has_text_sql(ProducerLocation.city),
                and_(
                    ProducerLocation.location_precision == "exact",
                    _has_text_sql(ProducerLocation.address),
                ),
            ),
        )
        .exists()
    )


def has_home_place(db: Session, producer_id: Any) -> bool:
    """home_place_clause for one business."""
    return bool(db.scalar(select(home_place_clause(producer_id))))


def pickup_needs_place(
    db: Session, producer: Producer, row: ProducerOrderSettings
) -> bool:
    """MEH-4561: pickup is set (a pickup window, or day mode) but there is no
    pickup point and no main address, so offered_slots offers no pickup.
    For the owner's preview, which names the missing address; a buyer's
    menu carries it too, unused."""
    if order_places.pickup_points(db, producer.id):
        return False
    pickup_set = row.time_mode == TIME_MODE_DAY or any(
        w.fulfilment == "pickup" for w in windows(db, producer.id)
    )
    return pickup_set and not has_home_place(db, producer.id)


def _pickup_point_clause(producer_id: Any) -> ColumnElement[bool]:
    """The business has a pickup point or a market stand (ORDER_POINT_KINDS)."""
    return (
        select(ProducerLocation.id)
        .where(
            ProducerLocation.producer_id == producer_id,
            ProducerLocation.kind.in_(order_places.ORDER_POINT_KINDS),
        )
        .exists()
    )


def handover_clause() -> ColumnElement[bool]:
    """MEH-4561 / MEH-4261: the business has a way to hand an order over.

    Correlated on ProducerOrderSettings. True for a personal request
    («בקשה להזמנה אישית», which needs no open time), a delivery window with
    a fee to charge (can_price_some_city, MEH-3970), or a pickup window (or day mode, which picks up on any day) with a place to
    pick up from: a pickup point, or the main address (home_place_clause).
    The same rules offered_slots cuts slots by, read as "is anything set at
    all". A business whose slots are all taken still passes: full is a
    passing state, while no hours at all is a setting she has not made (her
    own preview says so, preview_no_slots). One definition for the business
    page, the listing's cards and the «הזמנה במהמקור» filter.
    """
    owner = ProducerOrderSettings.producer_id

    def window(fulfilment: str) -> ColumnElement[bool]:
        return (
            select(ProducerOrderWindow.id)
            .where(
                ProducerOrderWindow.producer_id == owner,
                ProducerOrderWindow.fulfilment == fulfilment,
            )
            .exists()
        )

    return or_(
        ProducerOrderSettings.custom_requests.is_(True),
        # MEH-4293 stage 0: shipping needs no window, only the switch and a
        # fee (shipping.offers_shipping), plus a product marked to ship.
        and_(
            ProducerOrderSettings.shipping_enabled.is_(True),
            ProducerOrderSettings.shipping_fee_agorot.isnot(None),
            select(Product.id)
            .where(Product.producer_id == owner, Product.ships.is_(True))
            .exists(),
        ),
        and_(window("delivery"), delivery.can_price_some_city_clause(owner)),
        and_(
            or_(window("pickup"), ProducerOrderSettings.time_mode == TIME_MODE_DAY),
            or_(_pickup_point_clause(owner), home_place_clause(owner)),
        ),
    )


def home_pickup_clause() -> ColumnElement[bool]:
    """MEH-4786: orders here are collected at the business's main address.

    Correlated on ProducerOrderSettings, the home half of handover_clause's
    pickup arm, cut the way the slots are: pickup hours tied to no point, or
    day mode with no pickup hours at all (product_order_slots.windows_for),
    no pickup point, and a main address. With a point the slots move there
    (order_places.expand_to_points) and the point's own row already says
    «איסוף עצמי», so the main address does not count."""
    owner = ProducerOrderSettings.producer_id
    pickup_hours = select(ProducerOrderWindow.id).where(
        ProducerOrderWindow.producer_id == owner,
        ProducerOrderWindow.fulfilment == "pickup",
    )
    any_day = and_(
        ProducerOrderSettings.time_mode == TIME_MODE_DAY, ~pickup_hours.exists()
    )
    return and_(
        or_(
            pickup_hours.where(ProducerOrderWindow.location_id.is_(None)).exists(),
            any_day,
        ),
        ~_pickup_point_clause(owner),
        home_place_clause(owner),
    )


def attach_home_pickup(db: Session, targets: list[Any]) -> None:
    """MEH-4786: `offers_pickup` is also true for a business whose site orders
    are collected at its main address. Runs after takes_site_orders is set on
    `targets` (listing rows or a page payload); one query, none when nobody
    takes orders. `pickup_points` keeps meaning "has a pickup point": the
    business page builds its pickup block from it, and there is no point to
    show here. SQL twin: store_condition.home_pickup_condition."""
    takers = [t.id for t in targets if getattr(t, "takes_site_orders", False)]
    if not takers:
        return
    found = set(
        db.execute(
            select(ProducerOrderSettings.producer_id).where(
                ProducerOrderSettings.producer_id.in_(takers), home_pickup_clause()
            )
        ).scalars()
    )
    for target in targets:
        if target.id in found:
            target.offers_pickup = True


def _handing_over(db: Session, producer_ids: list[Any]) -> set[Any]:
    """The ids among `producer_ids` that pass handover_clause. One query."""
    if not producer_ids:
        return set()
    found = db.execute(
        select(ProducerOrderSettings.producer_id).where(
            ProducerOrderSettings.producer_id.in_(producer_ids), handover_clause()
        )
    ).scalars()
    return set(found)


def takes_site_orders(db: Session, producer: Any, buyer: User | None = None) -> bool:
    """Does this business lead with «להזמנה» and appear in «הזמנה במהמקור»?

    takes_orders, plus one product on the menu (follow-up 29/11), so the page
    never points at a menu with nothing to add, and a way to hand it over
    (handover_clause, MEH-4561), so it never points at a form with no time. The one answer for a single
    business: the page (attach_takes_site_orders) and the chat
    (chat_business_context) call it; the listing's batch twin is
    attach_takes_site_orders_list and its SQL twin producer_listing.
    site_orders_condition. The menu route itself keeps takes_orders alone.
    False with no query while the site flag is off (its default).
    """
    if not product_orders_enabled():
        return False
    row = order_settings(db, producer.id)
    if row is None or not takes_orders(producer, row, buyer):
        return False
    return row.producer_id in _with_menu_products(
        db, [row]
    ) and row.producer_id in _handing_over(db, [row.producer_id])


def attach_takes_site_orders(
    db: Session, result: Any, producer: Producer, viewer: User | None = None
) -> None:
    """Set `takes_site_orders` on a business page payload (takes_site_orders).
    Left at its default while the site flag is off.

    With it, the hours before the handover an agreed order can still be
    cancelled, for the page's «עד מתי אפשר לבטל הזמנה?»; None when no orders are taken."""
    if not product_orders_enabled():
        return
    result.takes_site_orders = takes_site_orders(db, producer, viewer)
    row = order_settings(db, producer.id) if result.takes_site_orders else None
    result.order_cancel_cutoff_hours = row.cancel_cutoff_hours if row else None


def attach_takes_site_orders_list(producers: list[Any], db: Session) -> list[Any]:
    """MEH-4000: batch-set `takes_site_orders` on one page of the listing.

    The same answer as the business page (takes_orders, one product on the
    menu and a way to hand over), three queries for the page, so a card and the «הזמנה במהמקור» filter
    (producer_listing.site_orders_condition) agree about every business.
    None while the site flag is off.
    """
    for p in producers:
        p.takes_site_orders = False
        p.site_order_minimum_agorot = None
    if not producers or not product_orders_enabled():
        return producers
    ids = [p.id for p in producers]
    rows = (
        db.query(ProducerOrderSettings)
        .filter(ProducerOrderSettings.producer_id.in_(ids))
        .all()
    )
    by_producer = {row.producer_id: row for row in rows}
    # takes_orders, with the billing stop read once for the whole page.
    stopped = stopped_among(db, ids)
    takers = [
        by_producer[p.id]
        for p in producers
        if p.id not in stopped and _set_up_for_orders(p, by_producer.get(p.id))
    ]
    with_menu = _with_menu_products(db, takers)
    ready = with_menu & _handing_over(db, list(with_menu))  # MEH-4561
    for p in producers:
        p.takes_site_orders = p.id in ready
        if p.id in ready:
            p.site_order_minimum_agorot = by_producer[p.id].min_order_agorot
    attach_home_pickup(db, producers)  # MEH-4786
    return producers


def longest_leads(db: Session, businesses: list[tuple[Any, bool]]) -> dict[Any, int]:
    """MEH-4012: the longest `lead_days` among the products each menu lists, so
    a product ordered weeks ahead still has days left to choose. One query for
    any number of (business id, may sell alcohol); a business with no lead
    time is left out."""
    if not businesses:
        return {}
    found = db.execute(
        select(Product.producer_id, func.max(Product.lead_days))
        .where(
            or_(
                *(
                    and_(Product.producer_id == pid, menu_product_clause(alcohol))
                    for pid, alcohol in businesses
                )
            )
        )
        .group_by(Product.producer_id)
    ).all()
    return {pid: int(lead) for pid, lead in found if lead is not None}


def offered_slots(
    db: Session,
    producer: Producer,
    row: ProducerOrderSettings,
    now_utc: datetime,
    as_business: bool = False,
) -> list[Slot]:
    """The slots the business offers at `now_utc`.

    `as_business=True` is the business proposing a new time to a buyer: she
    is bound neither by the notice she asks of buyers (lead time 0), nor by
    «מקבלים הזמנות עד», nor by her own cap per slot — she may choose to take one more."""
    return open_and_full_slots(db, producer, row, now_utc, as_business)[0]


def _without(slots: list[Slot], fulfilment: str) -> list[Slot]:
    return [slot for slot in slots if slot.fulfilment != fulfilment]


def _reachable_slots(
    db: Session, producer: Producer, slots: list[Slot], has_points: bool
) -> list[Slot]:
    """The slots a buyer can really use: a place to pick up, a priced delivery.

    Not asked when the business itself proposes a time (MEH-3970): an order
    made before she removed her fee still needs a delivery slot to move to."""
    offered = {slot.fulfilment for slot in slots}
    if "pickup" in offered and not has_points and not has_home_place(db, producer.id):
        # MEH-4561: a pickup slot with no point is picked up at the main
        # address; with none there is nowhere to send the buyer.
        slots = _without(slots, "pickup")
    if "delivery" in offered and not delivery.can_price_some_city(db, producer):
        # MEH-3970: a delivery no city can be priced for is not offered.
        slots = _without(slots, "delivery")
    return slots


def open_and_full_slots(
    db: Session,
    producer: Producer,
    row: ProducerOrderSettings,
    now_utc: datetime,
    as_business: bool = False,
) -> tuple[list[Slot], list[Slot]]:
    """The offered slots, and the ones her cap per slot has filled.

    # MEH-3216 follow-up: a full slot used to vanish from the order sheet; the buyer
    # now sees it marked full, with the nearest open times next to it
    # (OpenTable's pattern). The full list is never offered: ordering it
    # still answers SLOT_GONE_DETAIL."""
    notice = product_lead_days.site_lead_hours(producer, row)
    rules = rules_of(row, lead_time_hours=0 if as_business else notice)
    point_ids = [p.id for p in order_places.pickup_points(db, producer.id)]
    own = windows_for(rules, list(windows(db, producer.id)))  # MEH-4012
    closed = closed_days(producer)
    if as_business:
        # Its own order: it may agree an hour its page does not show.
        closed = replace(closed, short={})
    longest = longest_leads(db, [(producer.id, bool(row.alcohol_licensed))])
    horizon = horizon_days(
        product_lead_days.lead_with_notice(longest.get(producer.id), notice),
        int(row.horizon_days),
    )
    slots = compute_slots(
        order_places.expand_to_points(own, point_ids),
        rules,
        now_utc,
        closed,
        horizon,
    )
    # MEH-4293 stage 0: «משלוח לכל הארץ» days, when she ships. Kept apart
    # from her windows: shipping has none, and adds no pickup span.
    slots = sorted(
        [
            *slots,
            *shipping.dispatch_slots(
                row, now_utc, closed, horizon, rules.lead_time_hours
            ),
        ],
        key=lambda s: (s.start, s.fulfilment, s.place()),
    )
    if not as_business:
        cutoffs = order_cutoffs.place_cutoffs(db, [producer])[producer.id]
        slots = order_cutoffs.still_open(slots, cutoffs, now_utc)
        slots = _reachable_slots(db, producer, slots, bool(point_ids))
    cap = row.auto_confirm_slot_cap
    if as_business or cap is None or not slots:
        return slots, []
    load = _slot_load(db, producer.id, slots)
    room = [
        load.taken(slot.start, slot.fulfilment, slot.place()) < int(cap)
        for slot in slots
    ]
    return (
        [slot for slot, free in zip(slots, room, strict=True) if free],
        [slot for slot, free in zip(slots, room, strict=True) if not free],
    )


def on_break_with_no_dates(db: Session, producer: Producer, now_utc: datetime) -> bool:
    """A vacation with no date a buyer can order for: no return date, or one
    so far that the menu offers nothing after it. For emails that invite her
    to order (cart reminder, «שוב במלאי»): takes_orders stays true through a
    vacation. A vacation with open dates after it takes orders now."""
    closed = closed_days(producer)
    if closed.open_ended:
        return True
    today = as_utc(now_utc).astimezone(ISRAEL_TZ).date()
    if closed.until is None or closed.until < today:
        return False
    row = order_settings(db, producer.id)
    return row is None or not offered_slots(db, producer, row, now_utc)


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
