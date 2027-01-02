"""
Module:   rescue_reads
Purpose:  What the surprise-bag (rescue) screens read: today's public list,
          the buyer's own reservations, the business's orders and bags of the
          day, the business's «בדרך כלל» row, and the admin pilot numbers.
          Also the pilot itself: is it on, and in which towns
          (`rescue_bags_enabled`, `rescue_cities`, `city_in_pilot`), and the
          404 every rescue route carries (`require_rescue_enabled`).
Touches:  rescue_offers, rescue_orders, rescue_typical_items,
          producer_locations, producers (SELECT only).
Does NOT: decide what day it is — the router reads `israel_today` (patched by
          the tests on the router module) and passes it in, with the open
          towns. Does NOT write: reserve, cancel,
          hand over and no-show stay in routers/rescue.py.
Related:  backend/app/routers/rescue.py (the handlers that call this)
History:  MEH-3541 (moved here unchanged from routers/rescue.py);
          MEH-3698 (`my_reservation_history` for the one «ההזמנות שלי» list);
          MEH-4467 (the pilot's switch and towns, from routers/rescue.py)
"""

import math
from collections import Counter
from datetime import date, datetime, timedelta
from typing import Any
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import and_, exists, or_, true
from sqlalchemy.orm import Query as OrmQuery, Session, selectinload

from app import pricing
from app.api_errors import api_error_detail
from app.config import settings
from app.schemas.payment_link import prepay_link, shown_timing
from app.services import capabilities  # MEH-3180
from app.services.order_scope import ALL_ORDERS, OrderScope
from app.services.prepay_refunds import bag_may_have_paid
from app.allergens import declaration_of
from app.data.cities import canonical_city
from app.models.utc_datetime import as_utc
from app.models.rescue import RESCUE_CONTENT_TAGS
from app.models.models import (
    Producer,
    ProducerLocation,
    Product,
    RescueOffer,
    RescueOrder,
    RescueReview,
    RescueTypicalItems,
)
from app.services.kashrut_claim_words import (  # MEH-2572
    public_item_name,
    public_item_text,
    public_product_description,
    public_text,
)
from app.services.listing_delivery_filters import _city_matches
from app.services.producer_images import first_image  # MEH-3894
from app.services.producer_listing import not_test_producer  # MEH-2952
from app.utils.clock import utc_now
from app.utils.pii import round_coord

# MEH-2726 (Sapir 6/11): reservations close this long before the pickup window
# ends — someone reserving a minute before the end cannot get there, and the bag
# sits reserved for nobody. The list and the reserve guard read the same value.
RESERVE_CLOSES_BEFORE_END = timedelta(minutes=15)

# MEH-3702 (Sapir 22/11, «עד מחר»): how many days ahead a bag can be published,
# listed and reserved. 1 = today and tomorrow. One number, so widening the
# horizon later is a one-line change; every read and write below goes through
# `reserve_days`, never through its own `date == today`.
RESCUE_MAX_DAYS_AHEAD = 1


def reserve_days(today: date) -> tuple[date, date]:
    """First and last Israel date a bag may be listed or reserved for."""
    return today, today + timedelta(days=RESCUE_MAX_DAYS_AHEAD)


# MEH-4118 (Sapir 2/1/2027): how many days after its pickup a bag's page still
# opens for the buyer who reserved it, to write to the business or to rate.
BAG_PAGE_DAYS_AFTER = 7


def _still_hers() -> Any:
    """A reservation its buyer still has something to do with: any but the one
    she cancelled herself. Needs RescueOffer in the query."""
    return RescueOrder.status.in_(("reserved", "handed", "no_show")) | (
        (RescueOrder.status == "cancelled") & (RescueOffer.status == "cancelled")
    )


def _page_days(today: date, buyer_id: Any) -> Any:
    """The days a bag's own page opens for: the listed ones for everybody, and
    the past week's for a buyer who holds a reservation on that bag."""
    first, last = reserve_days(today)
    listed = RescueOffer.date.between(first, last)
    if buyer_id is None:
        return listed
    held = exists().where(
        RescueOrder.offer_id == RescueOffer.id,
        RescueOrder.user_id == buyer_id,
        _still_hers(),
    )
    since = first - timedelta(days=BAG_PAGE_DAYS_AFTER)
    return or_(listed, and_(RescueOffer.date.between(since, last), held))


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Great-circle km between two points.

    NOT `services/producer_queries.haversine_min_km`, which the spec suggested
    reusing: that one answers a different question — the distance to the
    NEAREST of all a business's locations. A bag is collected at ONE named
    point, so for a business with several branches the minimum would quote a
    walk to a branch that has no bag in it. Same formula, different subject.
    """
    radius_km = 6371.0
    d_lat = math.radians(lat2 - lat1)
    d_lng = math.radians(lng2 - lng1)
    a = (
        math.sin(d_lat / 2) ** 2
        + math.cos(math.radians(lat1))
        * math.cos(math.radians(lat2))
        * math.sin(d_lng / 2) ** 2
    )
    return 2 * radius_km * math.asin(math.sqrt(a))


def public_business_clauses() -> tuple[Any, ...]:
    """The business filter shared by the bag list and the bag page: approved,
    not a seeded test row (MEH-2952). One place, so the page never shows a bag
    the list would hide (MEH-3586)."""
    return (Producer.status == "approved", not_test_producer())


# MEH-4160: RESCUE_BAGS_CITIES="*" opens every town (Sapir 02/12, «כן, בכל
# הארץ»). Empty still means no town; only this explicit value means all.
ALL_TOWNS = "*"


def town_in_pilot(city: str | None, pilot: tuple[str, ...]) -> bool:
    """Is this (canonical) town open? Every town when the pilot is "*"."""
    return ALL_TOWNS in pilot or (city is not None and city in pilot)


def pilot_town_clause(column: Any, pilot: tuple[str, ...]) -> Any:
    """The SQL filter for "this pickup town is open" (MEH-4160)."""
    return true() if ALL_TOWNS in pilot else column.in_(pilot)


def rescue_bags_enabled() -> bool:
    """Whether the pilot is switched on.

    `getattr` with a False default, NOT `settings.rescue_bags_enabled`, and
    that is deliberate: `backend/app/config.py` is denied to Claude Code
    (`permissions.deny`), so the `rescue_bags_enabled` field is added by Sapir
    — the verified patch is in PR #3963's description. Until it lands this
    returns False and every route below answers 404, which is the safe
    direction: the feature stays dark rather than opening without a switch.

    Once the field exists this reads it normally. A test pins the default so
    the absence of the field can never read as "enabled".
    """
    return bool(getattr(settings, "rescue_bags_enabled", False))


def rescue_cities() -> tuple[str, ...]:
    """The towns the pilot is open in.

    `RESCUE_BAGS_CITIES` is a comma-separated list and **empty means no town**,
    not every town. Only the explicit value `*` means every town (MEH-4160,
    `ALL_TOWNS`). That default is the safe direction: the switch that opens
    the pilot and the switch that chooses where are separate, and a missing
    value must not silently open it everywhere.

    Read through `getattr` for the same reason as the flag — `config.py` is
    denied to Claude Code, so Sapir adds the field (patch in the PR body).
    """
    raw = getattr(settings, "rescue_bags_cities", "") or ""
    return tuple(
        canonical_city(part.strip()) or part.strip()
        for part in raw.split(",")
        if part.strip()
    )


def city_in_pilot(city: str | None) -> bool:
    pilot = rescue_cities()
    if not city:
        return ALL_TOWNS in pilot  # MEH-4160: "*" opens a point with no town too
    return town_in_pilot(canonical_city(city) or city, pilot)


def require_rescue_enabled() -> None:
    """Flag gate. A disabled pilot is indistinguishable from a route that was
    never deployed — 404, not 403, so the feature's existence is not
    advertised before launch."""
    if not rescue_bags_enabled():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=api_error_detail("route_not_found", "לא נמצא"),
        )


def public_offers_query(
    db: Session, *, today: date, pilot: tuple[str, ...]
) -> OrmQuery[RescueOffer] | None:
    """The bags anyone may reserve now, or None when no town is open. The bag
    list and the general search (services/offer_search.py) both start here."""
    # Only pilot towns are listed, whatever is asked for. Without this an
    # offer published before a town was removed from the list would keep
    # showing; the gate belongs on the read as well as the write.
    if not pilot:
        return None
    return (
        db.query(RescueOffer)
        .join(ProducerLocation, RescueOffer.producer_location_id == ProducerLocation.id)
        .join(Producer, ProducerLocation.producer_id == Producer.id)
        .filter(
            RescueOffer.date.between(*reserve_days(today)),
            RescueOffer.status == "active",
            RescueOffer.qty_left > 0,
            # MEH-2713: reserve refuses a bag once its window closed (409
            # "זמן האיסוף חלף"), so listing it would offer a button that can
            # only fail. Same naive-UTC comparison as the reserve guard.
            RescueOffer.pickup_end > utc_now() + RESERVE_CLOSES_BEFORE_END,
            *public_business_clauses(),
            pilot_town_clause(ProducerLocation.city, pilot),
            # MEH-3180: nor one of a business whose orders are stopped.
            ProducerLocation.producer_id.notin_(capabilities.stopped_businesses())
            if pricing.billing_is_on()
            else true(),
            # MEH-4467: nor an item whose product was marked as alcohol since:
            # refuse_reservation refuses it.
            ~exists().where(
                Product.id == RescueOffer.product_id,
                Product.contains_alcohol.is_(True),
            ),
        )
    )


def _typical_by_producer(db: Session, producer_ids: set[Any]) -> dict[Any, Any]:
    """producer id -> (what is usually in the bag, the declared allergens)."""
    # MEH-2752: the row carries both «בדרך כלל» and the declared allergens, so
    # one query serves both. `allergens` stays None when the business declared
    # nothing — it is NOT coerced to [], because the card has to tell the buyer
    # "not declared" rather than show an empty list that reads as "none".
    return (
        {
            row.producer_id: (row.items or [], row.allergens)
            for row in db.query(RescueTypicalItems)
            .filter(RescueTypicalItems.producer_id.in_(producer_ids))
            .all()
        }
        if producer_ids
        else {}
    )


def _public_distance(
    lat: float | None, lng: float | None, location: ProducerLocation
) -> float | None:
    """Kilometres from the visitor to the bag's public pickup point."""
    if lat is None or lng is None or not location.lat or not location.lng:
        return None
    # MEH-4423: measured to the public (~1 km) point of an approximate
    # location, or three distances from known spots find the door.
    p_lat, p_lng = float(location.lat), float(location.lng)
    if location.location_precision != "exact":
        p_lat, p_lng = round(p_lat, 2), round(p_lng, 2)  # = round_coord
    return round(haversine_km(lat, lng, p_lat, p_lng), 2)


def public_offers(  # noqa: PLR0913 — keyword-only inputs the router reads (MEH-3541)
    db: Session,
    *,
    today: date,
    pilot: tuple[str, ...],
    city: str | None,
    lat: float | None,
    lng: float | None,
    producer_id: UUID | None = None,
) -> list[dict[str, Any]]:
    """Today's bags that still have stock. Public — no auth.

    Sold-out and cancelled offers are omitted rather than greyed out: the list
    is "what you can still get tonight", and chunk 4 has no empty-stock state.
    """
    lat, lng = round_coord(lat), round_coord(lng)  # MEH-3219: ~1 km, never exact
    q = public_offers_query(db, today=today, pilot=pilot)
    if q is None:
        return []
    q = q.options(
        selectinload(RescueOffer.location)
        .selectinload(ProducerLocation.producer)
        .selectinload(Producer.categories),
        selectinload(RescueOffer.product),  # MEH-4421
    )

    if city:
        # The PICKUP point's town, not the business's registered city — a
        # branch in another town is where the buyer actually walks.
        canonical = canonical_city(city)
        if not town_in_pilot(canonical, pilot):
            return []
        q = q.filter(_city_matches(ProducerLocation.city, city))

    if producer_id:
        q = q.filter(ProducerLocation.producer_id == producer_id)

    offers = q.order_by(RescueOffer.pickup_start.asc()).all()

    producer_ids = {o.location.producer_id for o in offers if o.location is not None}
    typical = _typical_by_producer(db, producer_ids)

    out: list[dict[str, Any]] = []
    for offer in offers:
        location = offer.location
        producer = location.producer if location else None
        if not location or not producer:
            continue
        row = _public_row(
            offer,
            location,
            producer,
            typical.get(producer.id) or ([], None),
            _public_distance(lat, lng, location),
        )
        # The pickup pin, by the bag page's rule (exact point only). The list
        # route's schema has no lat/lng and drops them; the MCP map reads them.
        row["lat"], row["lng"] = _exact_pin(location)
        out.append(row)
    return out


def _exact_pin(location: ProducerLocation) -> tuple[Any, Any]:
    """The pickup point, only when it is exact (MEH-829: an approximate
    point's coordinates never leave the API)."""
    if location.location_precision != "exact":
        return None, None
    return location.lat, location.lng


def kosher_verified(producer: Producer) -> bool:
    """The certificate test of `producer_listing._kosher_condition`, on one
    loaded row: verified by an admin and not past its expiry (legacy rows
    without an expiry stay valid). Aware UTC (MEH-4443 C3)."""
    if producer.kashrut_verified_at is None:
        return False
    expires: datetime | None = producer.kashrut_expires_at  # type: ignore[assignment]
    return expires is None or as_utc(expires) > utc_now()


def _public_row(
    offer: RescueOffer,
    location: ProducerLocation,
    producer: Producer,
    typical: tuple[Any, Any],
    distance: float | None,
) -> dict[str, Any]:
    """One bag as `RescueOfferPublicOut` reads it. Shared by the list and the
    single-bag page (MEH-3586) so the two can never describe a bag differently.
    """
    return {
        "id": offer.id,
        "date": offer.date,
        "qty_left": offer.qty_left,
        "qty_total": offer.qty_total,
        "price_agorot": offer.price_agorot,
        "value_min_agorot": offer.value_min_agorot,
        "value_max_agorot": offer.value_max_agorot,
        "pickup_start": offer.pickup_start,
        "pickup_end": offer.pickup_end,
        "cancel_until": offer.cancel_until,
        "producer": {
            "id": producer.id,
            "name": producer.name,
            "slug": producer.slug,
            "city": producer.city,
            "image_url": first_image(producer.images),  # MEH-3894
            "logo_url": producer.logo_url,  # MEH-3611
            "location_city": location.city,
            # MEH-829: a point the business marked approximate shows its town only.
            "location_address": location.address
            if location.location_precision == "exact"
            else None,
            # MEH-3704: the list sorts by it; the bag page shows it (MEH-3586).
            "avg_rating": producer.avg_rating or None,
            "reviews_count": producer.reviews_count or 0,
            # The list's filter chips (rescue-filters): kosher is the verified
            # certificate only, never the free-text `kosher` column; vegan is
            # «הכל טבעוני» only, because «חלק» says nothing about this bag.
            "kosher_verified": kosher_verified(producer),
            "vegan_all": producer.vegan_scope == "all",
            "category_slug": producer.categories[0].slug
            if producer.categories
            else None,
        },
        "typical_items": [] if offer.item_name else list(typical[0] or []),
        **_allergens(offer, typical),
        "distance_km": distance,
        # MEH-4421: the single-item fields; all None for a bag. A product's own
        # photo and description stand in when the business added none.
        "item_name": public_item_name(producer, offer.item_name),
        "item_description": public_item_text(producer, offer.item_description)
        # Capped like item_description (≤200): products.description is Text.
        or (
            (public_product_description(_item_product(offer)) or "")[:200] or None
            if _item_product(offer)
            else None
        ),
        "item_image_url": offer.item_image_url
        or (_item_product(offer).image_url if _item_product(offer) else None),
        "reason": offer.reason,
    }


def _item_product(offer: RescueOffer) -> Any:
    """The item's product, or None (a bag, a free-typed item, a deleted one,
    or one the admin hid since, MEH-3926)."""
    product = offer.product if offer.product_id else None
    if product is not None and product.hidden_by_admin_at is not None:
        return None
    return product


def _allergens(offer: RescueOffer, typical: tuple[Any, Any]) -> dict[str, Any]:
    """MEH-4421: a bag shows the business's usual-contents allergens; an item
    from the list shows all the product's own (MEH-4821); a free-typed item
    declares none (None = «לא צוין», never «none»)."""
    if not offer.item_name:
        return declaration_of(None) | {"allergens": typical[1]}
    return declaration_of(_item_product(offer))


def offer_detail(
    db: Session,
    *,
    offer_id: UUID,
    today: date,
    pilot: tuple[str, ...],
    buyer_id: Any = None,
) -> dict[str, Any] | None:
    """One of today's bags, for its own page (MEH-3586). Public — no auth.

    Unlike `public_offers`, a bag that sold out, was cancelled by the business
    or whose reservations closed is still returned, with `state` saying which:
    someone who opens a shared link or comes back to the tab should read why
    the bag is gone, not a «not found». Everything the list hides for safety
    stays hidden here too — another day's bag, an unapproved or test business,
    a town outside the pilot — and those answer None (the router's 404).

    `buyer_id` (MEH-4118): the signed-in reader. A bag from the past week
    still answers the buyer who reserved it, and nobody else.
    """
    if not pilot:
        return None
    offer = (
        db.query(RescueOffer)
        .join(ProducerLocation, RescueOffer.producer_location_id == ProducerLocation.id)
        .join(Producer, ProducerLocation.producer_id == Producer.id)
        .options(
            selectinload(RescueOffer.location).selectinload(ProducerLocation.producer),
            selectinload(RescueOffer.product),  # MEH-4421
        )
        .filter(
            RescueOffer.id == offer_id,
            _page_days(today, buyer_id),
            *public_business_clauses(),
            pilot_town_clause(ProducerLocation.city, pilot),
        )
        .one_or_none()
    )
    if offer is None or offer.location is None or offer.location.producer is None:
        return None
    location = offer.location
    producer = location.producer
    row = db.query(RescueTypicalItems).filter_by(producer_id=producer.id).one_or_none()
    typical: tuple[Any, Any] = (row.items or [], row.allergens) if row else ([], None)

    # Same order of reasons the reserve guard answers in: a cancelled bag is
    # cancelled even if stock remains, and a closed window beats stock.
    if offer.status == "cancelled":
        state = "cancelled"
    elif (
        offer.pickup_end <= utc_now() + RESERVE_CLOSES_BEFORE_END
        # MEH-3180: the business takes no new paid order.
        or capabilities.orders_stopped(db, producer.id)
    ):
        state = "ended"
    elif offer.qty_left < 1:
        state = "sold_out"
    else:
        state = "available"

    out = _public_row(offer, location, producer, typical, None)
    out["state"] = state
    # Exact-precision point only. An offer is published only on one, but the
    # business can switch the point to approximate later; then the pin is not
    # sent (MEH-829: an approximate point's coordinates never leave the API).
    exact = location.location_precision == "exact"
    out["lat"], out["lng"] = _exact_pin(location)
    # MEH-3593: the point's own; withheld with the pin on an approximate point.
    out["pickup_note"] = location.pickup_note if exact else None
    out["producer"]["short_description"] = (  # MEH-2572: the kashrut gate
        public_text(producer, producer.short_description) or ""
    ).strip() or None
    link = prepay_link(producer.payment_info)  # MEH-3895
    out["producer"]["prepay_link"] = link
    out["producer"]["prepay_timing"] = (
        (producer.payment_info or {}).get("timing") if link else None
    )
    return out


def order_timing(order: RescueOrder, producer: Producer | None) -> str | None:
    """MEH-4467: how this reservation is paid ahead, by its own terms."""
    return shown_timing(
        order.prepay_timing,  # type: ignore[arg-type]
        producer.payment_info if producer else None,
        order.paid_at is not None,
    )


def my_reservations(db: Session, *, user_id: Any, today: date) -> list[dict[str, Any]]:
    """The caller's own live reservations on today's bags (MEH-2680).

    Only the caller's rows, only today's and tomorrow's offers (Israel date,
    MEH-3702) and the past week's (MEH-4118: the bag's page stays open to her), only
    `reserved` / `handed` / `no_show` (the page says the reservation is
    closed); a buyer's own cancel has nothing left to say. Carries the same fields as the
    reservation response, so the confirmation renders from either without a
    second shape.

    MEH-2738: plus the reservations the BUSINESS cancelled, flagged
    `cancelled_by_business`, so the page can say so instead of silently
    dropping the code. See `business_cancelled_ids` for how they are told
    apart from a buyer's own cancel without a column for it.
    """
    rows = (
        db.query(RescueOrder)
        .join(RescueOffer, RescueOrder.offer_id == RescueOffer.id)
        .options(
            selectinload(RescueOrder.offer)
            .selectinload(RescueOffer.location)
            .selectinload(ProducerLocation.producer),
            selectinload(RescueOrder.review),
        )
        .filter(
            RescueOrder.user_id == user_id,
            RescueOffer.date.between(
                today - timedelta(days=BAG_PAGE_DAYS_AFTER), reserve_days(today)[1]
            ),
            _still_hers(),
        )
        .order_by(RescueOrder.created_at.asc())
        .all()
    )
    by_business = business_cancelled_ids(
        db, {o.offer_id for o in rows if o.status == "cancelled"}
    )
    rows = [o for o in rows if o.status != "cancelled" or o.id in by_business]
    return [
        {
            "id": o.id,
            "offer_id": o.offer_id,
            "date": o.offer.date,
            "user_id": o.user_id,
            "qty": o.qty,
            "pickup_code": o.pickup_code,
            "status": o.status,
            "handed_at": o.handed_at,
            "cancelled_at": o.cancelled_at,
            "paid_at": o.paid_at,
            "prepay_timing": order_timing(o, o.offer.location.producer),
            "created_at": o.created_at,
            "price_agorot": o.offer.price_agorot,
            "cancel_until": o.offer.cancel_until,
            "pickup_start": o.offer.pickup_start,
            "pickup_end": o.offer.pickup_end,
            "reviewed": o.review is not None,
            "producer_id": o.offer.location.producer_id,
            "cancelled_by_business": o.id in by_business,
            "may_have_paid": bag_may_have_paid(o, o.offer.location.producer),
        }
        for o in rows
    ]


# MEH-3698: «ההזמנות שלי» lists at most this many bags, newest first. Orders
# cap at 50 too (`product_order_buyer.list_own_orders`), so one list does not
# hold one kind far longer than the other.
HISTORY_MAX_ROWS = 50


def my_reservation_history(db: Session, *, user_id: Any) -> list[dict[str, Any]]:
    """Every reservation of the caller's, any day, newest first (MEH-3698).

    For the one «ההזמנות שלי» list, not for the counter: no `pickup_code`
    (the bag's own page shows it on the day), but the business name, which
    `my_reservations` does not carry. A buyer's own cancel is included — the
    list says «בוטלה», as it does for an order.
    """
    rows = (
        db.query(RescueOrder)
        .join(RescueOffer, RescueOrder.offer_id == RescueOffer.id)
        .options(
            selectinload(RescueOrder.offer)
            .selectinload(RescueOffer.location)
            .selectinload(ProducerLocation.producer)
        )
        .filter(RescueOrder.user_id == user_id)
        .order_by(RescueOffer.date.desc(), RescueOrder.created_at.desc())
        .limit(HISTORY_MAX_ROWS)
        .all()
    )
    by_business = business_cancelled_ids(
        db,
        {
            o.offer_id
            for o in rows
            if o.status == "cancelled" and o.offer.status == "cancelled"
        },
    )
    return [_history_row(o, o.id in by_business) for o in rows]


def _history_row(order: RescueOrder, by_business: bool) -> dict[str, Any]:
    offer = order.offer
    producer = offer.location.producer if offer.location else None
    return {
        "id": order.id,
        "offer_id": order.offer_id,
        "qty": order.qty,
        "status": order.status,
        "created_at": order.created_at,
        "date": offer.date,
        "pickup_start": offer.pickup_start,
        "pickup_end": offer.pickup_end,
        "producer_id": offer.location.producer_id,
        "producer_name": (producer.name if producer else None) or "",
        # MEH-4066: the row photo in «ההזמנות שלי».
        "producer_image_url": first_image(producer.images) if producer else None,
        "cancelled_by_business": by_business,
    }


def business_cancelled_ids(db: Session, offer_ids: set[Any]) -> set[Any]:
    """Which cancelled orders on these cancelled offers the business cancelled.

    There is no column saying who cancelled, and adding one is a schema
    change; the stock arithmetic already says it. A buyer's cancel gives its
    bags back to `qty_left`; the business cancel does not (the offer is gone).
    So the bags the business took with it are
        (qty_total - qty_left) - bags on orders that were never cancelled.
    The business cancel stamps all its orders with one `cancelled_at`, the
    latest on the offer. If the arithmetic says it took no bags, the latest
    cancel was a buyer's — the edge case a timestamp rule alone gets wrong
    (she cancelled, nobody else held a bag, then the business cancelled).
    """
    if not offer_ids:
        return set()
    found: set[Any] = set()
    offers = db.query(RescueOffer).filter(RescueOffer.id.in_(offer_ids)).all()
    orders = db.query(RescueOrder).filter(RescueOrder.offer_id.in_(offer_ids)).all()
    for offer in offers:
        mine = [o for o in orders if o.offer_id == offer.id]
        kept = sum(o.qty for o in mine if o.status != "cancelled")
        taken = (offer.qty_total - offer.qty_left) - kept
        cancelled = [o for o in mine if o.status == "cancelled" and o.cancelled_at]
        if taken <= 0 or not cancelled:
            continue
        last = max(o.cancelled_at for o in cancelled)
        found.update(o.id for o in cancelled if o.cancelled_at == last)
    return found


# How long a past bag that nobody marked stays on the owner's list: until the
# summary of its month is closed (a month, and the days to report it).
UNMARKED_BAG_DAYS = 45


def business_orders_today(
    db: Session, *, producer_id: Any, today: date, scope: OrderScope = ALL_ORDERS
) -> list[dict[str, Any]]:
    """Today's and tomorrow's reservations across this business's pickup points.

    Today and tomorrow only, by the Israel clock (MEH-3702: tomorrow's bags can
    be reserved ahead): the dashboard is a counter tool, and a bag from last
    week is not something anyone hands over. `date` tells the two days apart. Cancelled rows are
    included — a business that sees four codes and three people should be able
    to tell which one cancelled rather than wonder.

    MEH-3180: once an unmarked bag is counted for the commission, a past one
    nobody marked is listed too, after today and tomorrow, so the business can
    still say what happened with it.

    No buyer identity is returned; see RescueOwnerOrderOut for why.
    """
    days: Any = RescueOffer.date.between(*reserve_days(today))
    if pricing.UNMARKED_ORDERS_COUNT:
        days = or_(
            days,
            and_(
                RescueOrder.status == "reserved",
                RescueOffer.date < today,
                RescueOffer.date >= today - timedelta(days=UNMARKED_BAG_DAYS),
            ),
        )
    producer = db.get(Producer, producer_id)
    prepay = bool(producer and prepay_link(producer.payment_info))
    rows = (
        db.query(RescueOrder, RescueOffer)
        .join(RescueOffer, RescueOrder.offer_id == RescueOffer.id)
        .join(
            ProducerLocation,
            RescueOffer.producer_location_id == ProducerLocation.id,
        )
        .filter(
            ProducerLocation.producer_id == producer_id,
            days,
        )
        .order_by(
            (RescueOffer.date < today).asc(),
            RescueOffer.date.asc(),
            RescueOrder.created_at.asc(),
        )
        .all()
    )
    return [
        {
            "id": order.id,
            "offer_id": order.offer_id,
            "date": offer.date,
            "qty": order.qty,
            "pickup_code": order.pickup_code,
            "status": order.status,
            "handed_at": order.handed_at,
            "cancelled_at": order.cancelled_at,
            "paid_at": order.paid_at,
            "created_at": order.created_at,
            "pickup_start": offer.pickup_start,
            "pickup_end": offer.pickup_end,
            # MEH-3897: the dashboard offers «סמן כשולם» only to a business
            # that asks buyers to pay ahead through its own link.
            "prepay": prepay,
            "prepay_timing": order_timing(order, producer),
        }
        for order, offer in rows
        if scope.covers_pickup_at(offer.producer_location_id)
    ]


def leftover_bags(offer: RescueOffer, now: datetime) -> int:
    """Bags not collected once the window closed (MEH-2703).

    Never reserved (`qty_left`) plus reserved-but-nobody-came (`no_show`).
    0 before `pickup_end` — a bag may still be reserved or collected — and 0
    for a cancelled offer, which never went on sale. A `reserved` order the
    business has not marked yet is NOT counted: until it is marked «לא הגיע»
    the business has not said the bag is free to give away.
    """
    if offer.status != "active" or offer.pickup_end > now:
        return 0
    no_show = sum(o.qty for o in offer.orders if o.status == "no_show")
    return int(offer.qty_left) + int(no_show)


def owner_offer_row(offer: RescueOffer, now: datetime) -> dict[str, Any]:
    return {
        "id": offer.id,
        # A business with several pickup points tells its bags apart by it.
        "producer_location_id": offer.producer_location_id,
        "date": offer.date,
        "qty_total": offer.qty_total,
        "qty_left": offer.qty_left,
        "status": offer.status,
        "pickup_start": offer.pickup_start,
        "pickup_end": offer.pickup_end,
        "leftover": leftover_bags(offer, now),
        "qty_donated": offer.qty_donated or 0,
        "item_name": offer.item_name,  # MEH-4421
        "reason": offer.reason,
    }


def business_offers_today(
    db: Session, *, producer_id: Any, today: date
) -> list[dict[str, Any]]:
    """Today's and tomorrow's bags across this business's pickup points, with
    what was left.

    Same days as the orders list beside it (MEH-3702), by the Israel clock.
    """
    offers = (
        db.query(RescueOffer)
        .options(selectinload(RescueOffer.orders))
        .join(
            ProducerLocation,
            RescueOffer.producer_location_id == ProducerLocation.id,
        )
        .filter(
            ProducerLocation.producer_id == producer_id,
            RescueOffer.date.between(*reserve_days(today)),
        )
        .order_by(RescueOffer.pickup_start.asc())
        .all()
    )
    now = utc_now()
    return [owner_offer_row(o, now) for o in offers]


# MEH-4461: how far back «סלים קודמים» reaches, and a bound on one response
# (a business publishing several bags a day for a month stays well under it).
OWNER_HISTORY_DAYS = 30
OWNER_HISTORY_MAX_ROWS = 300


def business_offer_history(
    db: Session, *, producer_id: Any, today: date
) -> list[dict[str, Any]]:
    """The business's bags of the last OWNER_HISTORY_DAYS days, newest first.

    Yesterday back to today - 30, by the Israel clock: today and tomorrow are
    on the counter screen already (`business_offers_today`). Counts come from
    the reservations, not from `qty_left`, because a cancelled offer does not
    restore `qty_left` (MEH-2737). `reserved` counts every reservation that
    stood (not cancelled); `handed` and `no_show` are its marked parts, so a
    reservation the business never marked is `reserved - handed - no_show`.

    No buyer identity is returned, as on the counter screen.
    """
    offers = (
        db.query(RescueOffer)
        .options(selectinload(RescueOffer.orders))
        .join(
            ProducerLocation,
            RescueOffer.producer_location_id == ProducerLocation.id,
        )
        .filter(
            ProducerLocation.producer_id == producer_id,
            RescueOffer.date.between(
                today - timedelta(days=OWNER_HISTORY_DAYS),
                today - timedelta(days=1),
            ),
        )
        .order_by(RescueOffer.date.desc(), RescueOffer.pickup_start.desc())
        .limit(OWNER_HISTORY_MAX_ROWS)
        .all()
    )
    rows = []
    for offer in offers:
        stood = [o for o in offer.orders if o.status != "cancelled"]
        rows.append(
            {
                "id": offer.id,
                "producer_location_id": offer.producer_location_id,
                "date": offer.date,
                "status": offer.status,
                "pickup_start": offer.pickup_start,
                "pickup_end": offer.pickup_end,
                "item_name": offer.item_name,
                "qty_total": offer.qty_total,
                "reserved": sum(o.qty for o in stood),
                "handed": sum(o.qty for o in stood if o.status == "handed"),
                "no_show": sum(o.qty for o in stood if o.status == "no_show"),
                "donated": offer.qty_donated or 0,
            }
        )
    return rows


def business_bag_ratings(db: Session, *, producer_id: Any) -> dict[str, Any]:
    """Every rating of this business's bags whose buyer was told that the
    business sees it (MEH-4467), as sums. A rating from before that text
    (`owner_sees` false) is not counted: it was promised to stay with us.
    What buyers wrote was in the bag comes as text: the latest ten."""
    rows = (
        db.query(
            RescueReview.rating,
            RescueReview.contents_tags,
            RescueReview.contents_text,
        )
        .join(RescueOrder, RescueReview.order_id == RescueOrder.id)
        .join(RescueOffer, RescueOrder.offer_id == RescueOffer.id)
        .join(
            ProducerLocation,
            RescueOffer.producer_location_id == ProducerLocation.id,
        )
        .filter(
            ProducerLocation.producer_id == producer_id,
            RescueReview.owner_sees.is_(True),
        )
        .order_by(RescueReview.created_at.desc())
        .all()
    )
    stars = Counter(rating for rating, _, _ in rows)
    tags = Counter(tag for _, picked, _ in rows for tag in set(picked or ()))
    return {
        "count": len(rows),
        "average": round(sum(r for r, _, _ in rows) / len(rows), 1) if rows else None,
        "counts": {str(n): stars[n] for n in range(5, 0, -1)},
        "contents": {tag: tags[tag] for tag in RESCUE_CONTENT_TAGS if tags[tag]},
        "written": [text for _, _, text in rows if text][:10],
    }


def _order_numbers(orders: list[RescueOrder]) -> dict[str, Any]:
    """What became of the reservations, and how many buyers came back."""
    orders_total = len(orders)
    orders_cancelled = sum(1 for o in orders if o.status == "cancelled")
    # The no-show rate is the prepay decision's input (>1/7 → deposit), so its
    # denominator is the reservations that stood — a cancelled one could not
    # have been a no-show, and counting it made the rate read low (MEH-2737).
    stood = [o for o in orders if o.status != "cancelled"]
    no_shows = sum(1 for o in stood if o.status == "no_show")

    # "Repeat" means a buyer with more than one reservation in the window —
    # the number the pilot is actually asking about (did anyone come back?).
    # Cancelled reservations bought nothing and do not count.
    per_buyer: dict[UUID, int] = {}
    for order in stood:
        per_buyer[order.user_id] = per_buyer.get(order.user_id, 0) + 1  # type: ignore[call-overload,index]
    return {
        "orders_total": orders_total,
        "orders_cancelled": orders_cancelled,
        "no_shows": no_shows,
        "no_show_rate": round(no_shows / len(stood), 4) if stood else None,
        "buyers_total": len(per_buyer),
        "repeat_buyers": sum(1 for n in per_buyer.values() if n > 1),
    }


def pilot_numbers(db: Session, *, today: date, days: int) -> dict[str, Any]:
    """The pilot's four numbers, read-only.

    Rates come back as fractions, and as None when their denominator is zero:
    a pilot with no bags published yet has no sell-through, and reporting 0%
    would read as "nothing sold" rather than "nothing offered". That
    distinction is the whole point of a pilot metric.
    """
    since = today - timedelta(days=days)

    offers = db.query(RescueOffer).filter(RescueOffer.date >= since).all()
    offers_total = len(offers)
    # MEH-2737: a cancelled bag never went on sale to the end. Its qty_left is
    # not restored when the business cancels, so counting it would report its
    # open reservations as sold.
    sold = [o for o in offers if o.status != "cancelled"]
    bags_offered = sum(o.qty_total for o in sold)
    bags_left = sum(o.qty_left for o in sold)
    bags_reserved = bags_offered - bags_left

    offer_ids = [o.id for o in offers]
    orders = (
        db.query(RescueOrder).filter(RescueOrder.offer_id.in_(offer_ids)).all()
        if offer_ids
        else []
    )
    reservations = _order_numbers(orders)

    return {
        "days": days,
        "offers_total": offers_total,
        "offers_per_day": round(offers_total / days, 2),
        "bags_offered": bags_offered,
        "bags_reserved": bags_reserved,
        "sell_through": (
            round(bags_reserved / bags_offered, 4) if bags_offered else None
        ),
        **reservations,
        "offers_cancelled": offers_total - len(sold),
        "bags_donated": sum(o.qty_donated or 0 for o in offers),
    }


def typical_items(db: Session, *, producer_id: Any) -> dict[str, Any]:
    """«בדרך כלל: …» as it stands. An empty list when never set — the read
    never has to distinguish "no row" from "empty", only the first."""
    row = (
        db.query(RescueTypicalItems)
        .filter(RescueTypicalItems.producer_id == producer_id)
        .first()
    )
    return {
        "producer_id": producer_id,
        "items": list(row.items or []) if row else [],
        "allergens": row.allergens if row else None,
        "updated_at": row.updated_at if row else utc_now(),
    }
