"""
Module:   product_order_create
Purpose:  Write one buyer's order request: check that the business takes
          orders, that the slot, the products and the delivery are still
          real, price everything from the DB, and store the order.
Touches:  DB tables product_orders, product_order_items, product_order_events
          (through product_order_state), product_order_phone_codes (the code
          is consumed in the same transaction). Locks, in this order: the
          phone (advisory), then the business row. Commits.
Does NOT: accept a price, a total or a delivery fee from the request.
          Does NOT send a message to the business — notifications are stage 3
          of MEH-3216 and hang off the event rows.
          Does NOT set a status by hand: an order is born `pending`, and the
          automatic confirmation is a move made by product_order_state.
Related:  app/routers/product_order_buyer.py (the route),
          app/services/product_order_phone.py (the phone proof),
          app/services/product_order_delivery.py (the delivery fee),
          app/services/product_order_actions.py (pickup code, views)
History:  MEH-3263 (creation; stage 2b of MEH-3216); MEH-3617 (a line may
          name a size or flavour, priced from the variant row); MEH-3618 (a slot
          on a day one of the products is not made is refused); daily stock
          (27/11: a line past its product's or variant's day limit is refused);
          MEH-3933 (`repeat_id`: an order the weekly-repeat job makes, with no
          phone code; `repeat_weekly`: the buyer's first order starts one);
          MEH-3684 (`device`: a guest whose browser spent a code to this phone
          in the last 30 days sends without a new one); MEH-4467 (only the
          owner's «לא הגיע» counts toward the ninety-day block)
"""

import base64
import hashlib
import hmac
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, time, timedelta
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy import exists, func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.config import settings
from app.data.cities import canonical_city
from app.models.models import Producer, Product, User
from app.models.product_order_repeats import ProductOrderRepeat
from app.models.product_orders import (
    PRODUCT_ORDER_CODE_STATUSES,
    PRODUCT_ORDER_OPEN_STATUSES,
    WEIGHED_PRICE_UNITS,
    ProducerOrderSettings,
    ProductOrder,
    ProductOrderItem,
    ProductOrderPhoneCode,
)
from app.schemas.product_order_buy import (
    DUPLICATE_PRODUCT_DETAIL,
    OrderCreateIn,
    OrderQuoteIn,
)
from app.schemas.product_order_owner_add import FreeLineIn  # MEH-4518
from app.schemas.product_orders import MAX_MIN_ORDER_AGOROT
from app.services.product_order_guards import order_settings
from app.services import product_options  # MEH-4572
from app.services import order_delivery_days  # MEH-4207
from app.services import order_places  # MEH-4180
from app.services.order_scope import ALL_ORDERS, OrderScope
from app.services import own_business  # MEH-3691
from app.services import product_order_delivery as delivery
from app.services import product_order_device  # MEH-3684
from app.services import product_order_phone as phone_codes
from app.services import product_order_shipping as shipping  # MEH-4293
from app.services import product_variants  # MEH-3617
from app.services import product_multi_buy, product_sale  # sale price «במקום X» (26/12)
from app.services import user_phone_verify
from app.services import product_weekdays  # MEH-3618
from app.services import product_lead_days  # MEH-3932
from app.services import product_group_hours  # MEH-4572 chunk D
from app.services import product_daily_stock  # daily stock (27/11)
from app.services.product_order_actions import assign_pickup_code
from app.services.product_order_free_lines import free_lines  # MEH-4518
from app.services.product_order_gift import gift_columns  # MEH-4876
from app.services.product_order_runs_out import runs_out_choice  # MEH-4875
from app.services.product_order_handover import set_handover
from app.services.product_order_margin import line_cost  # MEH-3962
from app.services.product_order_clock import answer_deadline, business_rest_end
from app.services.one_time_secret import token_hash  # MEH-4258: the one sha256 helper
from app.services.product_order_menu import (
    auto_confirms,
    not_taking_detail,
    offered_slots,
    takes_orders,
)
from app.services.product_order_no_show import NO_SHOW_LIMIT, phone_no_shows
from app.services.product_order_slots import Slot
from app.services.product_order_state import (
    SYSTEM,
    Actor,
    apply_transition,
    record_created,
)
from app.utils.clock import utc_now
from app.utils.phone import canonical_il_msisdn

# Sapir's decisions of 14/11: three open orders to one phone across the site
# (the no-show rule: product_order_no_show); a request the business does not
# answer lapses after a day (the timer is stage 3).
MAX_OPEN_ORDERS_PER_PHONE = 3
ANSWER_WINDOW = timedelta(hours=24)
# The bound that keeps one business's open orders finite (MEH-3022). Far
# above a real small business's week; closed orders do not count.
MAX_OPEN_ORDERS_PER_BUSINESS = 200
# A velocity guard on top of the open-orders cap: how fast buyer-sent site
# orders may arrive at one business, so nobody can rush its board to the cap
# in a burst (each order already costs the sender a human check, an SMS code
# and one of three open slots per phone; this bounds the rate as well). Far
# above a real small business's peak — a normal rush is a handful in an hour,
# not dozens in ten minutes. Only site orders count; an owner's own entries
# and the weekly-repeat job are exempt (they are not a public flood path).
BUSINESS_ORDER_BURST_WINDOW = timedelta(minutes=10)
MAX_ORDERS_PER_BUSINESS_PER_BURST = 20
# A retry with the same idempotency key gets the same order back only this
# long — long enough for a lost answer, short enough that the key is not a
# standing credential.
REPLAY_WINDOW = timedelta(minutes=10)
# The largest goods total one order may carry: the same ceiling a final total
# and a business minimum have (100,000 ₪), far below the int32 column.
MAX_ORDER_TOTAL_AGOROT = MAX_MIN_ORDER_AGOROT

# MEH-2109: the price moved between an AI preview's check and the write.
PRICE_MOVED_DETAIL = api_error_detail(
    "order_price_moved",
    "המחיר השתנה בינתיים. צריך לבדוק את ההזמנה שוב לפני שמוסיפים אותה",
)
BUSINESS_BUSY_DETAIL = api_error_detail(
    "order_business_busy", "בית העסק מקבל כרגע הרבה בקשות. נסו שוב בעוד כמה דקות"
)
NOT_FOUND_DETAIL = api_error_detail("route_not_found", "לא נמצא")
PHONE_BLOCKED_DETAIL = api_error_detail(
    "order_phone_blocked", "אי אפשר לשלוח הזמנה מהמספר הזה כרגע"
)
TOO_MANY_OPEN_DETAIL = api_error_detail(
    "order_too_many_open",
    "יש כבר שלוש הזמנות פתוחות מהמספר הזה. אפשר להזמין שוב אחרי שאחת מהן תיסגר",
)
BUSINESS_FULL_DETAIL = api_error_detail(
    "order_business_full", "בית העסק לא מקבל כרגע הזמנות נוספות. נסו שוב מאוחר יותר"
)
SLOT_GONE_DETAIL = api_error_detail(
    "order_slot_gone", "המועד שנבחר כבר לא זמין. צריך לבחור מועד אחר"
)
PRODUCT_GONE_DETAIL = api_error_detail(
    "order_product_gone", "אחד המוצרים כבר לא זמין להזמנה. צריך לעדכן את ההזמנה"
)
BELOW_MINIMUM_DETAIL = api_error_detail(
    "order_below_minimum", "סכום ההזמנה נמוך ממינימום ההזמנה של בית העסק"
)
AGE_DETAIL = api_error_detail(
    "order_age_needed", "להזמנה שיש בה אלכוהול צריך להצהיר על גיל 18 ומעלה"
)
ALCOHOL_SLOT_DETAIL = api_error_detail(
    "order_alcohol_slot",
    "אי אפשר לקבל הזמנה שיש בה אלכוהול במועד הזה. צריך לבחור מועד אחר",
)
KEY_REUSED_DETAIL = api_error_detail("order_already_sent", "ההזמנה הזאת כבר נשלחה")
# Approved copy (14/11): the business page line for a Shabbat-observant business.
RESTING_DETAIL = api_error_detail("order_resting", "ההזמנות נפתחות שוב במוצאי שבת")
TOO_LARGE_DETAIL = api_error_detail(
    "order_too_large", "ההזמנה גדולה מדי להזמנה באתר. צריך לפנות ישירות לבית העסק"
)
PRICE_CHANGED_DETAIL = api_error_detail(
    "order_price_changed",
    "המחיר השתנה וההזמנה לא נשלחה. בדקו את הסכום ושלחו שוב",
)
# MEH-3691: the copy lives with the one check (services/own_business.py).
OWN_BUSINESS_DETAIL = own_business.OWN_BUSINESS_DETAIL
CODE_USED_DETAIL = phone_codes.CODE_WRONG_DETAIL


@dataclass(frozen=True)
class Checked:
    """MEH-4620: what an order would be, after every check create_order runs,
    with nothing written (check_order). The customer MCP server shows it as
    the preview she says yes to."""

    slot_start: Any
    slot_end: Any
    time_coordinated: bool
    place_label: str | None
    lines: list[ProductOrderItem]
    subtotal_agorot: int
    delivery_fee_agorot: int


class _AllChecksPassed(Exception):  # noqa: N818 — a result, not an error
    """Raised by create_order(check_only=True) where it would start writing."""

    def __init__(self, checked: Checked) -> None:
        super().__init__("checked")
        self.checked = checked


@dataclass(frozen=True)
class Created:
    order: ProductOrder
    status_token: str
    # MEH-2109: True when this call found the order its key had already made
    # and sent nothing new. Decided under the phone lock, so two concurrent
    # retries cannot both read «new».
    replayed: bool = False
    # MEH-3684: the code row a GUEST spent on this order, for the cookie that
    # remembers her device. None on a replay, a codeless order or an account's.
    guest_proof_id: Any = None


def status_token_for(idempotency_key: str) -> str:
    """The buyer's token, derived from her idempotency key and the server
    secret. Derived, not random, so the retry of a request whose answer was
    lost returns the SAME token — a second random one would kill the first
    tab's link. Without the server secret the key alone yields nothing."""
    digest = hmac.new(
        settings.secret_key.encode(),
        f"product-order-status:{idempotency_key}".encode(),
        hashlib.sha256,
    ).digest()
    return base64.urlsafe_b64encode(digest).decode().rstrip("=")


def _conflict(detail: str | dict[str, Any]) -> HTTPException:
    return HTTPException(status_code=status.HTTP_409_CONFLICT, detail=detail)


def _replayed(db: Session, body: OrderCreateIn, phone: str) -> ProductOrder | None:
    """The order this idempotency key already created, when the retry is the
    same buyer's and still fresh; 409 when the key belongs to anything else."""
    existing = (
        db.query(ProductOrder)
        .filter(ProductOrder.idempotency_key == str(body.idempotency_key))
        .first()
    )
    if existing is None:
        return None
    same_request = (
        str(existing.customer_phone) == phone
        and existing.producer_id == body.producer_id
        and existing.created_at >= utc_now() - REPLAY_WINDOW
    )
    if not same_request:
        raise _conflict(KEY_REUSED_DETAIL)
    return existing


def _still_ahead(now: datetime) -> Any:
    """Not over yet. An order the business never marked «נמסרה» stays open for
    good, and only the business can close it, so past its hour it no longer
    counts against the buyer's phone or the business's room (MEH-4467). A later
    hour the business proposed counts too: GREATEST skips a NULL."""
    agreed = func.coalesce(ProductOrder.handover_end, ProductOrder.slot_end)
    return func.greatest(agreed, ProductOrder.proposed_slot_end) > now


def _check_phone_standing(
    db: Session, phone: str, now: datetime, repeat_id: Any = None
) -> None:
    if phone_no_shows(db, phone, now) >= NO_SHOW_LIMIT:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail=PHONE_BLOCKED_DETAIL
        )
    if repeat_id is not None:
        # MEH-3933: a weekly repeat's orders are capped by the repeats
        # themselves (3 per phone per business), not by the open-order count.
        return
    open_orders = (
        db.query(func.count(ProductOrder.id))
        .filter(
            ProductOrder.customer_phone == phone,
            ProductOrder.source == "site",  # MEH-4200 review
            ProductOrder.status.in_(PRODUCT_ORDER_OPEN_STATUSES),
            # An order of a running weekly repeat has its own cap; once the
            # repeat is stopped, its open orders count here (MEH-4900).
            ~exists().where(
                ProductOrderRepeat.id == ProductOrder.repeat_id,
                ProductOrderRepeat.state == "active",
            ),
            _still_ahead(now),
        )
        .scalar()
    )
    if int(open_orders or 0) >= MAX_OPEN_ORDERS_PER_PHONE:
        raise _conflict(TOO_MANY_OPEN_DETAIL)


def _check_business_room(db: Session, producer_id: Any) -> None:
    open_orders = (
        db.query(func.count(ProductOrder.id))
        .filter(
            ProductOrder.producer_id == producer_id,
            ProductOrder.status.in_(PRODUCT_ORDER_OPEN_STATUSES),
            _still_ahead(utc_now()),
        )
        .scalar()
    )
    if int(open_orders or 0) >= MAX_OPEN_ORDERS_PER_BUSINESS:
        raise _conflict(BUSINESS_FULL_DETAIL)


def _too_many_requests(detail: dict[str, Any] | str) -> HTTPException:
    return HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail=detail)


def _check_business_burst(db: Session, producer_id: Any) -> None:
    """Refuse when buyer-sent site orders are arriving at this business faster
    than any real rush would — a velocity guard on top of the open-orders cap,
    so the board cannot be rushed to its ceiling in a burst. Counts site
    orders alone, open or closed, in the window: a flood of then-cancelled
    orders still floods. Owner entries (`source` "owner") and the weekly-repeat
    job's orders neither count nor are checked."""
    since = utc_now() - BUSINESS_ORDER_BURST_WINDOW
    recent = (
        db.query(func.count(ProductOrder.id))
        .filter(
            ProductOrder.producer_id == producer_id,
            ProductOrder.source == "site",
            ProductOrder.repeat_id.is_(None),
            ProductOrder.created_at >= since,
        )
        .scalar()
    )
    if int(recent or 0) >= MAX_ORDERS_PER_BUSINESS_PER_BURST:
        raise _too_many_requests(BUSINESS_BUSY_DETAIL)


def _chosen(product: Product, line: Any) -> tuple[Any, Any]:
    """(variant, options) the buyer picked, or the refusal of the bad pick."""
    # MEH-3617: which size or flavour, and its price — never the client's.
    try:
        variant = product_variants.choose(product, line.variant_id).variant
    except product_variants.VariantRefused as refused:
        raise HTTPException(
            status_code=refused.status_code, detail=refused.detail
        ) from refused
    # MEH-4572: the picked add-ons / removals and what they add.
    try:
        options = product_options.choose_options(
            product,
            str(variant.name) if variant is not None else None,
            line.option_ids,
        )
    except product_options.OptionRefused as refused:
        raise HTTPException(
            status_code=refused.status_code, detail=refused.detail
        ) from refused
    return variant, options


def order_lines(
    db: Session, body: OrderCreateIn | OrderQuoteIn, alcohol_licensed: bool
) -> list[ProductOrderItem]:
    """One order line per requested product (and variant), priced from the DB.

    A price range is stored at its HIGH end and marked an estimate: the
    buyer is told the most she might pay, and the business sets the final
    total when it confirms. A weighed product is an estimate at any price.
    """
    wanted = {line.product_id for line in body.items}
    products = (
        db.query(Product)
        .filter(
            Product.id.in_(list(wanted)),
            Product.producer_id == body.producer_id,
            Product.is_draft.is_(False),  # MEH-2312: a draft cannot be ordered
            Product.hidden_by_admin_at.is_(None),  # MEH-3926
            Product.season_not_over(),  # MEH-4881: off the menu too
            Product.is_orderable.is_(True),
            Product.in_stock.is_(True),
            product_variants.priced_clause(),  # MEH-4467
        )
        .all()
    )
    if not alcohol_licensed:
        products = [p for p in products if not p.contains_alcohol]
    if len(products) != len(wanted):
        raise _conflict(PRODUCT_GONE_DETAIL)
    by_id: dict[Any, Product] = {p.id: p for p in products}
    # One moment for the whole cart, so a sale that ends mid-way is on or off
    # for every line and for the quantity deal alike.
    priced_at = utc_now()
    lines = []
    seen: set[tuple[Any, Any, Any]] = set()
    for line in body.items:  # the buyer's own order of lines
        product = by_id[line.product_id]
        variant, options = _chosen(product, line)
        # The schema compares the ids as sent; a product's single variant can
        # be sent bare and by id, so twins are compared on what was resolved
        # (else one line slips past the per-line qty cap).
        resolved = (
            product.id,
            variant.id if variant is not None else None,
            product_options.line_key(line.option_ids),
        )
        if resolved in seen:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=DUPLICATE_PRODUCT_DETAIL,
            )
        seen.add(resolved)
        price, is_range = product_sale.unit_now(product, variant, priced_at)
        price += options.extra_agorot  # MEH-4572
        lines.append(
            ProductOrderItem(
                product_id=product.id,
                name=product.name,
                variant_id=variant.id if variant is not None else None,
                variant_name=variant.name if variant is not None else None,
                options=options.picked or None,  # MEH-4572
                unit_price_agorot=price,
                price_is_estimate=is_range
                or product.price_unit in WEIGHED_PRICE_UNITS,  # MEH-2936
                price_unit=product.price_unit,
                qty=line.qty,
                contains_alcohol=bool(product.contains_alcohol),
                note=line.note,  # MEH-4073
                **line_cost(product, variant),  # MEH-3962
            )
        )
    product_multi_buy.apply(
        lines, by_id, priced_at
    )  # «3 ב-100» over the product's lines
    return lines


def _slot(slots: list[Slot], body: OrderCreateIn) -> tuple[Slot, bool]:
    """The asked slot, and whether its place is known (order_places)."""
    slot, known = order_places.choose_slot(
        slots,
        body.slot_start,
        body.fulfilment,
        body.pickup_location_id,
        body.delivery_zone_name,
    )
    if slot is None:
        raise _conflict(SLOT_GONE_DETAIL)
    return slot, known


def _offered_slot(
    db: Session,
    producer: Producer,
    row: ProducerOrderSettings,
    now: datetime,
    body: OrderCreateIn,
) -> list[Slot]:
    """The slots on offer now (the asked one is picked by `_pick`)."""
    if body.fulfilment == "delivery" and not delivery.can_price_some_city(db, producer):
        # MEH-3970: the menu offers no such slot; say why, not «slot gone» —
        # a weekly repeat's skip notice prints this detail.
        raise _conflict(delivery.unpriced_detail(producer))
    return offered_slots(db, producer, row, now)


def _pick(
    db: Session,
    producer_id: Any,
    slots: list[Slot],
    body: OrderCreateIn,
    owner: Actor | None,
) -> tuple[Slot, bool]:
    """The asked slot. MEH-4207: a delivery only at an hour that reaches the
    buyer's city — her zone's own hours, or the shared ones on her city's
    delivery days. The business adding an order she agreed by phone may pick
    any delivery hour; the fitting one still wins, so its zone is stored."""
    if body.fulfilment != "delivery":
        return _slot(slots, body)
    city = order_delivery_days.city_days(db, producer_id, body.delivery_city)
    fitting = order_delivery_days.for_city(slots, city, utc_now())
    try:
        return _slot(fitting, body)
    except HTTPException:
        if owner is None and _slot(slots, body):
            raise _conflict(order_delivery_days.NOT_FOR_CITY_DETAIL) from None
        return _slot(slots, body)


def _city_zone(db: Session, producer_id: Any, body: OrderCreateIn) -> str | None:
    """MEH-4186: the zone of a delivery's city, for its label (order_place)."""
    if body.fulfilment != "delivery":
        return None
    return order_delivery_days.city_days(db, producer_id, body.delivery_city).zone


def _delivery_fee(  # noqa: PLR0913 — MEH-4467: who writes it decides the minimum
    db: Session,
    producer: Producer,
    row: ProducerOrderSettings,
    body: OrderCreateIn,
    subtotal: int,
    owner: Actor | None,
) -> tuple[int, str | None, str | None]:
    """(fee in agorot, city as stored, address) — all empty for a pickup."""
    if body.fulfilment == "shipping":
        # MEH-4293 stage 0: any city in the country, the business's one fee.
        city = canonical_city(body.delivery_city) or body.delivery_city
        if owner is None:
            shipping.hold_to_page(db, producer, city, subtotal)  # MEH-4467
        return shipping.fee(row, subtotal), city, body.delivery_address
    if body.fulfilment != "delivery":
        return 0, None, None
    city = canonical_city(body.delivery_city) or ""
    try:
        fee = delivery.quote(
            delivery.facts_for(db, producer, city),
            city,
            subtotal,
            for_owner=owner is not None,
        )
    except delivery.DeliveryRefused as refused:
        raise _conflict(refused.detail) from refused
    return fee, city, body.delivery_address


def _repeat_price_changed(db: Session, order: ProductOrder) -> bool:
    """Refs MEH-4467: a weekly order at a new price waits for the business."""
    from app.services.product_order_repeat import price_change  # import cycle

    return price_change(db, order) is not None


def _repeat_confirms(
    db: Session, row: ProducerOrderSettings, order: ProductOrder
) -> bool:
    from app.services.product_order_repeat import confirms_repeat  # import cycle

    return confirms_repeat(db, row, order)


def _may_auto_confirm(
    db: Session, row: ProducerOrderSettings, order: ProductOrder, has_estimate: bool
) -> bool:
    """Automatic confirmation needs the business's own cap per slot, room
    under it, and a total that is already final. A business that approves by
    hand may leave it on for the weekly orders it approved once (no cap needed
    there; one it did set still holds)."""
    if has_estimate or not (auto_confirms(row) or _repeat_confirms(db, row, order)):
        return False
    if order.time_coordinated:
        # MEH-4012: a day order waits for the business to agree an hour.
        return False
    if _repeat_price_changed(db, order):
        return False
    # MEH-4196: counted at the order's own place, as the menu counts it.
    load = order_places.load_between(
        db,
        order.producer_id,
        PRODUCT_ORDER_CODE_STATUSES,
        order.slot_start,  # type: ignore[arg-type]
        order.slot_start,  # type: ignore[arg-type]
    )
    place = order_places.place_key(order.pickup_location_id, order.delivery_zone_name)
    taken = load.taken(order.slot_start, order.fulfilment, place)  # type: ignore[arg-type]
    cap = row.auto_confirm_slot_cap
    return cap is None or taken < int(cap)


def _single_order_buyer(
    body: OrderCreateIn, user: User | None, repeat_id: Any
) -> User | None:
    """Who may open a hidden test business: one order at a time. A weekly one
    would go on ordering, with real messages, long after the test (refs
    MEH-4467), so it is refused there as for everyone else."""
    return None if body.repeat_weekly or repeat_id is not None else user


def _locked_business(
    db: Session, producer_id: Any, buyer: User | None = None, practice: bool = False
) -> tuple[Producer, ProducerOrderSettings]:
    """The business row, locked until commit: two orders to one business are
    written one after the other (the per-slot cap, the pickup codes), and a
    delete of the business waits for the order — or the order for the delete
    (product_order_guards locks the same row). FOR NO KEY UPDATE, so reads
    and foreign-key inserts on the business are not held up.

    MEH-4882: a `practice` order is let in before the business is open."""
    producer = (
        db.query(Producer)
        .filter(Producer.id == producer_id)
        .with_for_update(key_share=True)
        .first()
    )
    row = order_settings(db, producer_id)
    set_up = producer is not None and row is not None
    if not (set_up if practice else takes_orders(producer, row, buyer)):
        raise HTTPException(  # MEH-4467: says why, for a business on the site
            status_code=status.HTTP_404_NOT_FOUND,
            detail=not_taking_detail(producer, buyer, NOT_FOUND_DETAIL),
        )
    assert producer is not None and row is not None  # both branches said so
    return producer, row


def account_phone_verified(user: User | None, phone: str) -> bool:
    """True when `user` is logged in, her account phone is verified
    (MEH-3301 `phone_verified_at`), and it is the same number as `phone`
    once both are in canonical form. A phone change clears the timestamp, so
    an old verification never covers a new number."""
    if user is None or not user.phone_verified:
        return False
    return canonical_il_msisdn(str(user.phone)) == phone


def _codeless_orders_left(db: Session, phone: str) -> bool:
    """MEH-3680 review: without a code, orders to one phone were bounded by
    the 3 codes an hour. The codeless path keeps that bound: from the 4th
    order to `phone` within an hour a code is asked again (no new refusal)."""
    since = utc_now() - timedelta(hours=1)
    count = (
        db.query(func.count(ProductOrder.id))
        .filter(
            ProductOrder.customer_phone == phone,
            ProductOrder.source == "site",  # MEH-4200 review
            ProductOrder.created_at >= since,
        )
        .scalar()
    )
    return int(count or 0) < phone_codes.CODES_PER_PHONE_PER_HOUR


def guest_device_proves(
    db: Session, user: User | None, device: str | None, phone: str
) -> bool:
    """MEH-3684: a guest whose browser spent a code to this phone in the last
    30 days, within the same hourly bound as every codeless order. Also the
    answer of POST /product-orders/phone-known, so the form and the order
    cannot disagree."""
    return (
        user is None
        and product_order_device.proves(db, device, phone)
        and _codeless_orders_left(db, phone)
    )


def _phone_proof(  # noqa: PLR0913 — each way a phone can be proved
    db: Session,
    body: OrderCreateIn,
    user: User | None,
    phone: str,
    repeat_id: Any,
    device: str | None = None,
) -> ProductOrderPhoneCode | None:
    """The code row that proves `phone`, or None when her account already
    does (MEH-3680), when her device does (MEH-3684), or when it is a week of
    her weekly repeat (MEH-3933: proved when she asked for it). A missing code
    is refused without counting a wrong try."""
    if repeat_id is not None:
        return None
    if account_phone_verified(user, phone) and _codeless_orders_left(db, phone):
        return None
    # A code she typed anyway is checked, and starts the 30 days again.
    if body.code is None and guest_device_proves(db, user, device, phone):
        return None
    if body.code is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=phone_codes.CODE_NEEDED_DETAIL,
        )
    return phone_codes.check_code(db, phone, body.code)


def _start_repeat_if_asked(
    db: Session, order: ProductOrder, body: OrderCreateIn, repeat_id: Any
) -> None:
    """MEH-3933: the buyer's first order with «כל שבוע» starts the repeat, in
    the order's transaction, so a capped one (409) writes no order either."""
    if not body.repeat_weekly or repeat_id is not None:
        return
    from app.services.product_order_repeat import start_repeat

    start_repeat(db, order, body)


def _check_alcohol(
    body: OrderCreateIn, lines: list[ProductOrderItem], slot: Slot
) -> bool:
    """Whether the order holds alcohol; refused without the age declaration,
    or on a slot that may not carry it."""
    has_alcohol = any(line.contains_alcohol for line in lines)
    if has_alcohol and not body.age_declared:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=AGE_DETAIL
        )
    if has_alcohol and not slot.alcohol_ok:
        raise _conflict(ALCOHOL_SLOT_DETAIL)
    return has_alcohol


def _below_minimum(
    row: ProducerOrderSettings, subtotal: int, owner: Actor | None
) -> bool:
    """MEH-4200: the business's own minimum binds its buyers, not itself."""
    minimum = row.min_order_agorot
    return owner is None and minimum is not None and subtotal < int(minimum)


def _creator(user: User | None, repeat_id: Any) -> Actor:
    """Who the birth row names: the repeat job, or the buyer."""
    if repeat_id is not None:
        return SYSTEM
    return Actor("customer", user.id if user else None)  # type: ignore[arg-type]


def _refuse_own_business(body: OrderCreateIn, user: User | None) -> None:
    """MEH-3691: a business buys from others like any customer, never from
    itself. A guest is not checked: nothing ties a phone to a business."""
    own_business.refuse_own_business(user, body.producer_id)


def _check_buyer(  # noqa: PLR0913 — the same facts _phone_proof reads
    db: Session,
    body: OrderCreateIn,
    user: User | None,
    phone: str,
    repeat_id: Any,
    device: str | None = None,
) -> ProductOrderPhoneCode | None:
    """What only a buyer's own order is checked for: the phone proof, then
    the phone's standing (no-shows, open orders). MEH-4200: an order the
    business adds itself skips both — the business chose to take it."""
    code_row = _phone_proof(db, body, user, phone, repeat_id, device)
    _check_phone_standing(db, phone, utc_now(), repeat_id)
    return code_row


def spend_code(
    db: Session, code_row: ProductOrderPhoneCode | None, user: User | None, phone: str
) -> Any:
    """Spend the phone code that proved this order (a twin request that spent
    it first gets 422). A signed-in buyer who proved her phone with it keeps
    it on her account, verified, so her next order asks no code
    (services/user_phone_verify.keep_order_proved_phone). Shared by the order
    and the custom request (product_order_custom.py). Returns the row id a
    guest's browser may remember (MEH-3684), None for an account."""
    if code_row is None:
        return None
    proof_id = code_row.id
    if not phone_codes.consume(db, code_row):
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=CODE_USED_DETAIL
        )
    if user is None:
        return proof_id
    user_phone_verify.keep_order_proved_phone(user, phone)
    return None


def _settle_born_order(  # noqa: PLR0913 — the order and how it was born
    db: Session,
    row: ProducerOrderSettings,
    order: ProductOrder,
    lines: list[ProductOrderItem],
    subtotal: int,
    owner: Actor | None,
    handover: time | None,
) -> None:
    """Confirm the order when it is born confirmed: always for an order the
    business added itself (MEH-4200), else when automatic confirmation may."""
    has_estimate = any(line.price_is_estimate for line in lines)
    if owner is None and not _may_auto_confirm(db, row, order, has_estimate):
        return
    # A day order is confirmed with its hour, as in business_confirm (422
    # without one). Only the owner's reaches this line: a day order is never
    # confirmed automatically.
    set_handover(order, handover, None, bool(row.shabbat_observant))
    apply_transition(db, order, "confirmed", owner or SYSTEM)
    order.final_total_agorot = subtotal  # type: ignore[assignment]
    assign_pickup_code(db, order)


def _whole_day(row: ProducerOrderSettings, body: OrderCreateIn) -> bool:
    """The buyer picks a day and not an hour: a day-mode business or a parcel."""
    return bool(row.time_mode == "day" or body.fulfilment == "shipping")


def _check_products(  # noqa: PLR0913 — what the products are checked against
    db: Session,
    producer: Producer,
    row: ProducerOrderSettings,
    body: OrderCreateIn,
    lines: list[ProductOrderItem],
    start: datetime,
    now: datetime,
) -> None:
    """Refuse a product that can't be sent, or isn't sold for this slot."""
    product_ids = [ln.product_id for ln in lines]
    if body.fulfilment == "shipping":
        # MEH-4293 stage 0: only products she marked «אפשר לשלוח».
        shipping.refuse_unshippable(db, product_ids)
    # MEH-3618: a product made only on some days, on the slot's Israel day.
    product_weekdays.refuse_closed_day(db, product_ids, start)
    # 26/12/2026: a product sold only between two dates, on the same day.
    product_weekdays.refuse_out_of_season(db, product_ids, start)
    # MEH-3932: a product that must be ordered some days ahead.
    product_lead_days.refuse_too_soon(db, product_ids, start, now)
    # MEH-4572 chunk D: a dish of a group served only at some hours.
    product_group_hours.refuse_outside_hours(
        db,
        producer,
        product_ids,
        start,
        # MEH-4293: a parcel leaves on a day, not at a dish's serving hour.
        day_mode=_whole_day(row, body),
    )
    # Daily stock: not past a product's or variant's limit for the slot's day.
    # Counted under the business row lock taken above.
    product_daily_stock.refuse_over_limit(db, producer.id, lines, start)


def _checked_subtotal(
    row: ProducerOrderSettings, lines: list[ProductOrderItem], owner: Actor | None
) -> int:
    subtotal = product_multi_buy.lines_total_agorot(lines)
    if subtotal > MAX_ORDER_TOTAL_AGOROT:
        raise _conflict(TOO_LARGE_DETAIL)
    if _below_minimum(row, subtotal, owner):
        raise _conflict(BELOW_MINIMUM_DETAIL)
    return subtotal


def _refuse_changed_price(body: OrderCreateIn, total: int) -> None:
    """409 when the order no longer costs what the form showed (MEH-3216)."""
    expected = body.expected_total_agorot
    if expected is not None and expected != total:
        raise _conflict(PRICE_CHANGED_DETAIL)


def _insert_order(db: Session, order: ProductOrder) -> None:
    db.add(order)
    try:
        db.flush()
    except IntegrityError as clash:
        # The unique index on the idempotency key: a twin request that held
        # another phone number's lock got there first. This one wrote nothing.
        db.rollback()
        raise _conflict(KEY_REUSED_DETAIL) from clash


def _answer_by(
    row: ProducerOrderSettings, body: OrderCreateIn, slot: Any, now: datetime
) -> datetime:
    return answer_deadline(
        now,
        ANSWER_WINDOW.total_seconds() / 3600,
        # MEH-4012: a day order can be agreed until its day's span ends.
        slot.end if _whole_day(row, body) else slot.start,
    )


def _refuse_out_of_scope(
    scope: OrderScope, body: OrderCreateIn, place: dict[str, Any]
) -> None:
    """MEH-4900: a helper adds only what she would then see on her own list.
    Read from the slot's own place: with one pickup point the form names none."""
    if not scope.covers(body.fulfilment, place["pickup_location_id"]):
        raise HTTPException(
            status_code=403,
            detail=api_error_detail(
                "order_not_in_your_scope",
                "אפשר להוסיף רק הזמנות מהסוגים ומהמקומות שהוגדרו לכם.",
            ),
        )


def create_order(  # noqa: PLR0913 — who writes it decides which checks run
    db: Session,
    body: OrderCreateIn,
    user: User | None,
    repeat_id: Any = None,
    owner: Actor | None = None,
    via_app: str | None = None,
    free_items: Sequence[FreeLineIn] = (),
    check_only: bool = False,
    device: str | None = None,
    practice: bool = False,
    handover: time | None = None,
    buyer_locale: str | None = None,
    scope: OrderScope = ALL_ORDERS,
    agreed: tuple[int, int] | None = None,
) -> Created:
    """Write the order and return it with the buyer's status token.

    MEH-4620: `check_only` runs every check below and stops where the order
    would be written (use check_order, which also rolls back the locks).

    MEH-3933: `repeat_id` is the weekly-repeat job making this week's order.
    The phone was proved when the buyer asked for the repeat, so no code is
    asked; every other check runs as for a buyer who sends it herself.

    MEH-4200: `owner` is the business adding an order it took by phone,
    WhatsApp or at the stall (`user` is then the owner or staff member). No
    own-business refusal, no phone code, no phone standing, no minimum order:
    the business decided to take it. The slot, the places, the products and
    the day's stock are checked as for any order. It is born confirmed, with
    no account (`user_id` NULL) and `source` "owner".

    MEH-2109: `via_app` is the AI app a buyer sent it from (the customer MCP
    server), written in the same transaction; every check runs as for her.

    MEH-3684: `device` is the browser's cookie (product_order_device), passed
    only by the site's own buyer route; a guest it remembers sends no code.

    MEH-4518: `free_items` are the owner's lines that are not on the menu.
    They join after the checks that belong to a product (day, lead time,
    daily stock) and count in the total and its cap.

    MEH-4882: `practice` is the owner trying her own order form. No phone
    proof, and it works before the business is open; every other check is a
    buyer's. ONLY services/product_order_practice.py may pass it: that module
    runs this in a transaction it always rolls back.

    `handover` is the hour the owner agreed for a day order she
    adds, required for one: it is born confirmed (Israel clock).

    MEH-4900: `scope` is what the helper adding it may see.

    MEH-2109: `agreed` is the (goods, delivery) price a preview showed, in
    agorot; read here under the locks, a different price refuses the order."""
    if owner is None:
        # Checked first, so a refused owner spends no phone code.
        _refuse_own_business(body, user)
    phone = phone_codes.canonical_phone(body.phone)
    key = str(body.idempotency_key)
    token = status_token_for(key)

    phone_codes.lock_phone(db, phone)
    replay = _replayed(db, body, phone)
    if replay is not None:
        return Created(replay, token, replayed=True)
    # Nothing is written before this line: a wrong code commits its own try.
    # MEH-3680: a logged-in buyer ordering to her own verified phone already
    # proved it; everyone else proves it with a code, as before.
    code_row = (
        None
        if owner or practice
        else _check_buyer(db, body, user, phone, repeat_id, device)
    )

    producer, row = _locked_business(
        db, body.producer_id, _single_order_buyer(body, user, repeat_id), practice
    )
    now = utc_now()
    # MEH-3296: an observant business takes no order on Shabbat or a festival,
    # not even for a slot after it.
    if business_rest_end(bool(row.shabbat_observant), now) is not None:
        raise _conflict(RESTING_DETAIL)
    _check_business_room(db, producer.id)
    # A buyer sending her own order over the site is the only public flood
    # path; the owner's own entries and the weekly-repeat job are not, so they
    # skip the velocity guard.
    if owner is None and repeat_id is None:
        _check_business_burst(db, producer.id)

    slots = _offered_slot(db, producer, row, now, body)
    slot, place_known = _pick(db, producer.id, slots, body, owner)
    lines = order_lines(db, body, bool(row.alcohol_licensed))
    _check_products(db, producer, row, body, lines, slot.start, now)
    if owner is None and repeat_id is None:
        # The business may write any quantity it agreed on, and a weekly
        # repeat keeps the one it was started with.
        product_daily_stock.refuse_wrong_quantity(db, lines)
    lines = [*lines, *free_lines(free_items)]  # MEH-4518
    has_alcohol = _check_alcohol(body, lines, slot)
    subtotal = _checked_subtotal(row, lines, owner)
    fee, city, address = _delivery_fee(db, producer, row, body, subtotal, owner)
    _refuse_changed_price(body, subtotal + fee)
    if agreed not in (None, (subtotal, fee)):
        raise _conflict(PRICE_MOVED_DETAIL)
    place = order_places.order_place(
        db, producer.id, slot, place_known, _city_zone(db, producer.id, body)
    )
    _refuse_out_of_scope(scope, body, place)
    # MEH-4012: day orders agree an hour later. Parcels can be answered all day.
    coordinated = bool(row.time_mode == "day") and body.fulfilment != "shipping"
    if check_only:
        raise _AllChecksPassed(
            Checked(
                slot_start=slot.start,
                slot_end=slot.end,
                time_coordinated=coordinated,
                place_label=place.get("place_label"),
                lines=lines,
                subtotal_agorot=subtotal,
                delivery_fee_agorot=fee,
            )
        )

    order = ProductOrder(
        producer_id=producer.id,
        user_id=user.id if user is not None and owner is None else None,
        customer_name=body.customer_name,
        customer_phone=phone,
        fulfilment=body.fulfilment,
        delivery_city=city,
        delivery_address=address,
        **place,
        slot_start=slot.start,
        slot_end=slot.end,
        # MEH-4012: a day order; the business agrees the hour on confirming.
        time_coordinated=coordinated,
        note=body.note,
        **gift_columns(body.gift),  # MEH-4876
        runs_out=runs_out_choice(body, owner),  # MEH-4875
        estimated_total_agorot=subtotal,
        delivery_fee_agorot=fee,
        age_declared=bool(has_alcohol and body.age_declared),
        # MEH-3296: 24 hours counted outside Shabbat and the festivals.
        # MEH-3956: and never after the slot starts.
        expires_at=_answer_by(row, body, slot, now),
        status_token_hash=token_hash(token),
        idempotency_key=key,
        items=lines,
        repeat_id=repeat_id,
        source="owner" if owner else "site",
        cancel_cutoff_hours=row.cancel_cutoff_hours,
        via_app=via_app,
        # MEH-4575: the buyer's way in; an order the business typed has none.
        channel=None if owner else body.channel,
        # MEH-4467: an order the business typed has no buyer's site.
        buyer_locale=None if owner else buyer_locale,
    )
    _insert_order(db, order)
    record_created(db, order, owner or _creator(user, repeat_id))
    if owner is None:
        _start_repeat_if_asked(db, order, body, repeat_id)
    _settle_born_order(db, row, order, lines, subtotal, owner, handover)
    proof_id = spend_code(db, code_row, user, phone)
    db.commit()
    return Created(order, token, guest_proof_id=proof_id)


def check_order(  # noqa: PLR0913 — who would write it, as create_order
    db: Session,
    body: OrderCreateIn,
    user: User | None,
    via_app: str | None = None,
    owner: Actor | None = None,
    free_items: Sequence[FreeLineIn] = (),
) -> Checked:
    """MEH-4620: run every check create_order runs for this buyer (slot,
    Shabbat, capacity, delivery city and day, weekday, lead time, serving
    hours, daily stock, alcohol, minimum, the phone's standing and the
    codeless cap) and write nothing. A refusal raises exactly as sending
    would. Rolls back at the end: the checks take row locks.

    DO NOT pass a body with a phone code: a wrong code is committed as a try
    (product_order_phone.check_code), so a dry run would spend one."""
    if body.code is not None:
        raise ValueError("check_order takes no phone code")
    try:
        create_order(
            db,
            body,
            user,
            owner=owner,
            via_app=via_app,
            free_items=free_items,
            check_only=True,
        )
    except _AllChecksPassed as passed:
        db.rollback()
        return passed.checked
    except Exception:
        db.rollback()
        raise
    # create_order returned: the key replayed an order already sent.
    db.rollback()
    raise ValueError("check_order needs a fresh idempotency key")
