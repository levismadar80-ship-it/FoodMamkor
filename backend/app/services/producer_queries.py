"""
Producer query helpers — pure ORM utilities used by the producers router.

Lifted from backend/app/routers/producers.py during the MEH-438 refactor.
These helpers carry no FastAPI surface and can be imported by any router
or background job that needs to hydrate or count Producer rows.
"""

from typing import Any, cast
from datetime import date, datetime, timedelta

import structlog
from fastapi import HTTPException
from sqlalchemy import (
    ColumnElement,
    Float,
    Numeric,
    ScalarSelect,
    String,
    and_,
    case,
    func,
    or_,
    select,
)
from sqlalchemy import cast as sa_cast
from sqlalchemy.orm import lazyload, load_only, selectinload, Session

from app.api_errors import api_error_detail
from app.models.utc_datetime import as_utc
from app.models import (
    DeliveryArea,
    Favorite,
    Producer,
    ProducerLocation,
    Product,
    RescueOffer,
    RescueOrder,
)
from app.data.cities import town_key
from app.schemas.schemas import DeliveryAreaCreate
from app.services.city_centroid import (
    city_centroid,
    drop_old_private_address,
    follow_town,
)
from app.services.kashrut_claim_words import public_item_name  # MEH-2572
from app.services.same_town_label import reject_same_city_without_label
from app.utils.clock import ISRAEL_TZ, israel_today, utc_now

logger = structlog.get_logger(__name__)

# Earth radius in km — used by the Haversine formula. Accurate enough for
# city-scale directory queries (well under 0.5% error vs. WGS-84 ellipsoid).
EARTH_RADIUS_KM = 6371.0


def _haversine_expr(
    lat: float, lng: float, target_lat: Any, target_lng: Any
) -> ColumnElement[Any]:
    """Core Haversine formula (km) between a fixed (lat, lng) and a pair of
    target lat/lng column expressions. Parameterized on the target columns so
    the same trig can measure to `Producer.lat/lng` (single-point) or to
    `ProducerLocation.lat/lng` (per-location) — MEH-1402.

    The inner sum can land a hair above 1.0 due to float rounding, which
    would make acos() raise "input is out of range". func.least(1.0, ...)
    clamps it.
    """
    cos_delta = func.cos(func.radians(lat)) * func.cos(
        func.radians(target_lat)
    ) * func.cos(func.radians(target_lng) - func.radians(lng)) + func.sin(
        func.radians(lat)
    ) * func.sin(func.radians(target_lat))
    return EARTH_RADIUS_KM * func.acos(func.least(1.0, cos_delta))


# MEH-2617: Bayesian-average constants for the "הכי מדורגות" sort. The prior
# pulls a business with few reviews toward RATING_PRIOR_MEAN; RATING_PRIOR_WEIGHT
# is how many reviews the prior is worth. Mirrored in
# frontend/lib/rating-gate.js (the /map list sorts client-side).
RATING_PRIOR_MEAN = 4.0
RATING_PRIOR_WEIGHT = 5


def weighted_rating_expr() -> ColumnElement[Any]:
    """MEH-2617: SQL expression for the Bayesian average used to order by rating:

        (avg_rating * reviews_count + M * C) / (reviews_count + C)

    A raw mean lets one 5.0 review outrank a 4.8 from twelve; this does not.
    Ordering only — the displayed rating is still `avg_rating`. Unreviewed
    rows would score exactly M here, so callers sort them last on a separate
    key first (producer_listing.py, the rating branch).
    """
    n = func.coalesce(Producer.reviews_count, 0)
    total = func.coalesce(Producer.avg_rating, 0.0) * n
    return (total + RATING_PRIOR_MEAN * RATING_PRIOR_WEIGHT) / (n + RATING_PRIOR_WEIGHT)


# The order when the visitor picked none (Sapir 23/12/2026): newest-first kept
# the businesses that joined first on page 2 for good.
SORT_DAILY = "daily"


def _daily_key(day: date) -> ColumnElement[Any]:
    """A shuffle of the businesses that holds for one Israel day.

    Hashing the id with the day gives every business a new place each day, and
    the same place to every visitor and every page of that day, so paging
    neither repeats a business nor skips one.
    """
    return func.md5(sa_cast(Producer.id, String) + day.isoformat())


def _order_day(as_of: datetime | None) -> date:
    """A cursor walk keeps the order of the day it began (its `as_of`), also
    when it goes on after midnight. No cursor: today."""
    if as_of is None:
        return israel_today()
    return as_utc(as_of).astimezone(ISRAEL_TZ).date()


def _rating_order() -> tuple[Any, ...]:
    # MEH-1483: rated first, NULL/unreviewed last, tiebreak reviews_count
    # DESC, then created_at DESC. The `unrated` key is a boolean order key
    # (FALSE < TRUE → rated first) — the portable nulls-last idiom this
    # codebase already uses instead of .nullslast() (see search.py:85-87).
    # MEH-2617: the primary key is the Bayesian average, not the raw mean,
    # so one 5.0 review no longer outranks a 4.8 from twelve.
    unrated = or_(
        Producer.avg_rating.is_(None),
        func.coalesce(Producer.reviews_count, 0) < 1,
    )
    return (
        unrated,
        weighted_rating_expr().desc(),
        Producer.reviews_count.desc(),
        Producer.created_at.desc(),
    )


def sort_order(sort: str | None, as_of: datetime | None) -> tuple[Any, ...]:
    """The keys for `sort`; anything but rating and daily is newest first."""
    if sort == "rating":
        return _rating_order()
    if sort == SORT_DAILY:
        return (_daily_key(_order_day(as_of)),)
    return (Producer.created_at.desc(),)


def shown_exact() -> ColumnElement[bool]:
    """The point goes out as it is stored. Not the branch of a business with no
    place to visit: that one is published as an area whatever the row says
    (schemas/producer_out.py). Read in a query correlated to Producer."""
    return and_(
        ProducerLocation.location_precision == "exact",
        or_(
            ProducerLocation.kind != "branch",
            Producer.has_physical_location.is_(True),
        ),
    )


def _public_coord(column: Any) -> ColumnElement[Any]:
    """MEH-4423: the coordinate a distance is measured to. An approximate point
    is published rounded to 2 decimals (~1 km, `schemas/catalog.py`); measuring
    to its exact value would let three «near me» queries find the door."""
    return case(
        (shown_exact(), column),
        else_=sa_cast(func.round(sa_cast(column, Numeric), 2), Float),
    )


def haversine_min_km(lat: float, lng: float) -> ScalarSelect[Any]:
    """MEH-1402 (MEH-1388 chunk 2): NEAREST-point distance (km) from the
    caller's (lat, lng) to a producer, measured across ALL of that producer's
    `producer_locations` rows — the minimum wins (radius/sort want the closest
    branch or pickup point, not the primary).

    Implemented as a correlated scalar subquery (`MIN(...)` over the producer's
    location rows), NOT a JOIN in the main query — a JOIN would fan a producer
    out to one row per location and reopen the `_build_base_queries` double-
    count trap (producer_listing.py:104-110). Locations with a NULL lat OR lng
    are excluded from the MIN (no crash, just not a candidate point).

    MEH-1938 chunk 5a (Contract): the COALESCE fallback to the producer's own
    `Producer.lat/lng` mirror is GONE. It existed for the Expand overlap — a
    business whose coordinates lived only on the producers row — and every
    write path now creates a `producer_locations` row alongside those columns
    (registration MEH-1939, admin MEH-2059, import MEH-2140, both seeds
    MEH-2056), while revision 7c1e2a9f4b3d backfilled the rows that predated
    them. Measured on staging 02/09 before this landed: zero producers with
    coordinates and no location row.

    A producer with no usable location row therefore yields NULL, which fails
    `<= radius` and is correctly excluded — the same end state the fallback
    produced for a producer with neither, now reached for both.

    # DO NOT reintroduce a COALESCE to Producer.lat/lng here. Postgres LEAST()
    #        IGNORES NULL args, so the old fallback needed a CASE guard around
    #        it or `acos(1.0)=0` made a coordinate-less producer match at
    #        distance 0 (MEH-1402). Reading the columns is also what chunk 5b
    #        drops; a reader added back here would break that revision.
    """
    return (
        select(
            func.min(
                _haversine_expr(
                    lat,
                    lng,
                    _public_coord(ProducerLocation.lat),
                    _public_coord(ProducerLocation.lng),
                )
            )
        )
        .where(
            ProducerLocation.producer_id == Producer.id,
            ProducerLocation.lat.isnot(None),
            ProducerLocation.lng.isnot(None),
        )
        .correlate(Producer)
        .scalar_subquery()
    )


def card_products() -> Any:
    """MEH-3625: a list card's products: the columns attach_badge_fields
    (below) reads.

    Product.option_links, .variants and .source_producer are lazy="selectin"
    for the business page. A card shows none of them, yet each list request ran
    their IN queries over every product of every business on the page. Anything
    left out here still loads on first use, so a new reader gets a right (slow)
    answer; tests/test_meh3625_producers_list_peak.py fails when
    the number of queries grows with the number of products.
    """
    shown: list[Any] = [
        Product.name,
        Product.is_gluten_free,
        Product.is_vegan,
        Product.is_vegetarian,
        Product.is_lactose_free,
        Product.is_no_added_sugar,
        Product.is_low_carb,
    ]
    return selectinload(Producer.products).options(
        load_only(*shown),
        lazyload(Product.option_links),
        lazyload(Product.variants),
        lazyload(Product.source_producer),
    )


def _loaded_products(producer: Any) -> list[Any]:
    try:
        return list(producer.products or [])
    except Exception:
        logger.debug(
            "[producers] products lazy-load failed, defaulting to 0",
            producer_id=str(producer.id),
            exc_info=True,
        )
        return []


def _attach_top_product_name(producer: Any, products: list[Any]) -> None:
    # MEH-2137 switch: the vote is an id. The legacy name column is kept in
    # sync by the writer, but a product renamed AFTER the vote was cast would
    # leave it stale — and staleness there is the original bug wearing a
    # different hat. Derive from the FK whenever it is set. `products` is
    # already loaded above, so this is a list scan and not a query; a vote
    # pointing at a product that is not in the collection (deleted mid-request,
    # or a filtered load) falls through to the legacy column rather than
    # blanking a name the caller can still use.
    top_id = getattr(producer, "top_product_id", None)
    if top_id is None:
        return
    match = next((p for p in products if getattr(p, "id", None) == top_id), None)
    if match is not None and getattr(match, "name", None):
        producer.top_product_name = match.name


# payload field → the product flags that set it.
_PRODUCT_FLAG_FIELDS: dict[str, tuple[str, ...]] = {
    "has_gluten_free_products": ("is_gluten_free",),
    "has_vegan_products": ("is_vegan",),
    # MEH-1438: a vegan product is vegetarian by definition, so count is_vegan
    # too — mirrors the ?vegetarian filter's `is_vegetarian OR is_vegan`.
    "has_vegetarian_products": ("is_vegetarian", "is_vegan"),
    "has_lactose_free_products": ("is_lactose_free",),
    # MEH-1934: plain single-flag aggregations. Deliberately NOT OR-ed with any
    # other axis the way has_vegetarian_products folds in is_vegan — no existing
    # flag implies "no added sugar" or "low carb".
    "has_no_added_sugar_products": ("is_no_added_sugar",),
    "has_low_carb_products": ("is_low_carb",),
}


def _attach_product_flags(producer: Any, products: list[Any]) -> None:
    for field, flags in _PRODUCT_FLAG_FIELDS.items():
        on = any(getattr(p, flag, False) for p in products for flag in flags)
        setattr(producer, field, on)


def _attach_fulfilment(producer: Any) -> None:
    try:
        producer.delivery_count = len(producer.delivery_areas or [])
    except Exception:
        logger.debug(
            "[producers] delivery_areas lazy-load failed, defaulting to 0",
            producer_id=str(producer.id),
            exc_info=True,
        )
        producer.delivery_count = 0
    # MEH-2046: `delivers` / `offers_pickup` — the two fulfillment booleans the
    # consumer surfaces read (schemas.py ProducerListOut). Each mirrors ONE
    # listing predicate and must not drift from it:
    #   delivers      ↔ listing_delivery_filters._has_delivery_condition()
    #   offers_pickup ↔ listing_delivery_filters._pickup_condition() with no city
    #   (MEH-4786: its site-orders arm is added after this, by
    #   product_order_menu.attach_home_pickup, where takes_site_orders is set;
    #   `pickup_points` below stays "has a pickup point")
    #   (MEH-4222: `?pickup_points=true` = offers_pickup OR sells_on_site)
    # The mirror is two forms of one rule (SQL for the filter, Python for the
    # payload) because this module cannot import producer_listing — that module
    # imports THIS one. What holds them together is not this comment: it is
    # test_fulfillment_flags_match_filter_membership, which seeds the shape
    # matrix and asserts, per shape, that the serialized boolean equals actual
    # membership in the filtered result set. Change a predicate without changing
    # its mirror and that test reds.
    # Both are UNSCOPED (no city) — they describe the business, not the query.
    try:
        producer.delivers = bool(producer.offers_delivery) and (
            producer.delivery_count > 0 or bool(producer.delivery_nationwide)
        )
    except Exception:
        logger.debug(
            "[producers] delivers computation failed, defaulting to False",
            producer_id=str(producer.id),
            exc_info=True,
        )
        producer.delivers = False
    try:
        producer.offers_pickup = any(
            getattr(loc, "kind", None) in ("pickup", "market_stand")
            for loc in (producer.locations or [])
        )
    except Exception:
        logger.debug(
            "[producers] locations lazy-load failed, offers_pickup defaulting to False",
            producer_id=str(producer.id),
            exc_info=True,
        )
        producer.offers_pickup = False


def _attach_sells_on_site(producer: Any) -> None:
    # MEH-2598: `sells_on_site` ↔ producer_listing._on_site_condition(). A
    # physical store whose primary location (else the legacy business-level
    # field) states opening hours — frontend/lib/hours.js resolveStoreHours.
    # `.strip()` is the Python twin of the SQL `~ '\S'` test.
    try:
        primary_hours = any(
            bool(getattr(loc, "is_primary", False))
            and bool((getattr(loc, "opening_hours", None) or "").strip())
            for loc in (producer.locations or [])
        )
        # MEH-2447: an owner who answered «בתיאום מראש» has no walk-in, hours
        # or not — same conjunct as _on_site_condition.
        producer.sells_on_site = (
            producer.has_physical_location is True
            and not producer.by_arrangement
            and (primary_hours or bool((producer.opening_hours or "").strip()))
        )
    except Exception:
        logger.debug(
            "[producers] sells_on_site computation failed, defaulting to False",
            producer_id=str(producer.id),
            exc_info=True,
        )
        producer.sells_on_site = False


def attach_badge_fields(producer: Any) -> Any:
    """MEH-18 — hydrate the computed fields the badge system consumes.
    Safe to call on already-loaded ORM instances. Assumes the products
    and delivery_areas collections are already loaded (via selectinload
    in list queries, joinedload in detail queries).

    MEH-293: also aggregates per-product dietary flags into
    `has_{gluten_free,vegan,lactose_free}_products` so the public listing
    output reflects the moved flags without an extra query (products are
    already loaded for products_count).
    """
    products = _loaded_products(producer)
    producer.products_count = len(products)
    # MEH-530: public-facing boolean signal — true when the producer has
    # supplied any non-blank license value. The raw number is never
    # populated onto ProducerListOut/ProducerDetailOut; admin/owner routes
    # use ProducerAdminOut which serialises the column directly.
    raw_license = getattr(producer, "producer_license_number", None)
    producer.has_producer_license = bool(raw_license and raw_license.strip())
    _attach_top_product_name(producer, products)
    _attach_product_flags(producer, products)
    _attach_fulfilment(producer)
    _attach_sells_on_site(producer)
    # MEH-2060: `pickup_points` was an independent Boolean column — the exact
    # write-your-own-truth duplication MEH-1856 already closed the owner path
    # for ("duplicates ProducerLocation.kind='pickup'"). It now mirrors
    # `offers_pickup` instead of the stored column value, so every surface that
    # still reads `producer.pickup_points` (DeliveryBlock.jsx, ProducerSections,
    # ProducerDetail, AdminProducersTable) gets the SAME answer as the pickup
    # filter with zero reader-side changes. The column itself is untouched in
    # the DB (MEH-1259 keep-column pattern) — this only changes what gets
    # serialized.
    producer.pickup_points = producer.offers_pickup
    if producer.created_at:
        delta = utc_now() - as_utc(producer.created_at)
        producer.days_since_created = max(0, delta.days)
    else:
        producer.days_since_created = None
    return producer


def attach_favorites_counts(producers: list[Any], db: Session) -> list[Any]:
    """MEH-106: batch-load favorites_count for a list of producers (single query)."""
    if not producers:
        return producers
    ids = [p.id for p in producers]
    counts: dict[Any, int] = dict(
        cast(
            "list[tuple[Any, int]]",
            db.query(Favorite.producer_id, func.count(Favorite.user_id))
            .filter(Favorite.producer_id.in_(ids))
            .group_by(Favorite.producer_id)
            .all(),
        )
    )
    for p in producers:
        p.favorites_count = counts.get(p.id, 0)
    return producers


# MEH-2716: how far back a saved bag still lights «מצילים מזון».
RESCUE_SAVING_WINDOW_DAYS = 30


def _rescue_pilot_on() -> bool:
    # Imported at call time: rescue_reads imports producer_listing, which
    # imports this module.
    from app.services.rescue_reads import rescue_bags_enabled

    return rescue_bags_enabled()


def attach_rescue_saving(producers: list[Any], db: Session) -> list[Any]:
    """MEH-2716: batch-set `rescued_recently` — the «מצילים מזון» system badge.

    True when, in the last RESCUE_SAVING_WINDOW_DAYS, the business handed a
    surprise bag over at the counter or reported bags «נמסרו בחינם». Computed
    from rows the pilot already writes, never declared by the business. Two
    queries for the whole page, none while the pilot is off — and then the
    badge is False whatever the data says.
    """
    if not producers:
        return producers
    for p in producers:
        p.rescued_recently = False
    if not _rescue_pilot_on():
        return producers
    ids = [p.id for p in producers]
    since = utc_now() - timedelta(days=RESCUE_SAVING_WINDOW_DAYS)
    handed = (
        db.query(ProducerLocation.producer_id)
        .join(RescueOffer, RescueOffer.producer_location_id == ProducerLocation.id)
        .join(RescueOrder, RescueOrder.offer_id == RescueOffer.id)
        .filter(
            ProducerLocation.producer_id.in_(ids),
            RescueOrder.status == "handed",
            RescueOrder.handed_at >= since,
        )
        .distinct()
    )
    donated = (
        db.query(ProducerLocation.producer_id)
        .join(RescueOffer, RescueOffer.producer_location_id == ProducerLocation.id)
        .filter(
            ProducerLocation.producer_id.in_(ids),
            RescueOffer.qty_donated > 0,
            RescueOffer.pickup_end >= since,
            # set_donated refuses a cancelled offer; this keeps the badge from
            # trusting a count on one cancelled afterwards.
            RescueOffer.status != "cancelled",
        )
        .distinct()
    )
    saving = {row[0] for row in handed.union(donated).all()}
    for p in producers:
        p.rescued_recently = p.id in saving
    return producers


def attach_rescue_today(producers: list[Any], db: Session) -> list[Any]:
    """MEH-3824: batch-set `rescue_today` — the bag row in the business card
    picked on the map.

    The earliest bag TODAY per business, from the same set the bag list shows
    (`rescue_reads.public_offers`): active, stock left, still reservable, an
    approved non-test business, a pickup point in a pilot town. Tomorrow's bags
    are not "today" and stay on the bag list. One query for the page, none
    while the pilot is off or names no town.
    """
    if not producers:
        return producers
    for p in producers:
        p.rescue_today = None
    # MEH-3824: the same query feeds the map's «סלי הפתעה» switch
    # (services/offer_supply.py), so the row and the switch cannot disagree.
    from app.services.offer_supply import rescue_today_query

    q = rescue_today_query(db)
    if q is None:
        return producers
    ids = [p.id for p in producers]
    rows = (
        q.filter(ProducerLocation.producer_id.in_(ids))
        .order_by(RescueOffer.pickup_start.asc(), RescueOffer.id.asc())
        .all()
    )
    first: dict[Any, Any] = {}
    for offer, producer_id in rows:
        first.setdefault(producer_id, offer)
    for p in producers:
        offer = first.get(p.id)
        if offer is not None:
            p.rescue_today = {
                "offer_id": offer.id,
                "location_id": offer.producer_location_id,
                "price_agorot": offer.price_agorot,
                "value_min_agorot": offer.value_min_agorot,
                "item_name": public_item_name(p, offer.item_name),  # MEH-4421
                "pickup_start": offer.pickup_start,
                "pickup_end": offer.pickup_end,
                "qty_left": offer.qty_left,
            }
    return producers


def attach_favorites_count(producer: Any, db: Session) -> Any:
    """MEH-106: load favorites_count for a single producer."""
    producer.favorites_count = (
        db.query(func.count(Favorite.user_id))
        .filter(Favorite.producer_id == producer.id)
        .scalar()
        or 0
    )
    return producer


def business_not_found() -> HTTPException:
    """The one 404 for a business that is missing or hidden from this caller.

    Every route answers it with the same body, so a stranger cannot tell a
    pending business from one that does not exist (test_analytics' oracle
    test). Raise it: ``raise business_not_found()``.
    """
    return HTTPException(
        status_code=404,
        detail=api_error_detail("business_not_found", "בית עסק לא נמצא"),
    )


def get_producer_or_404(
    db: Session, producer_id: Any, *, lock: bool = False
) -> Producer:
    """Fetch a single producer by id or raise the project-standard 404.

    Used by endpoints that need a presence check before performing a
    side-effect (click logging, follow toggle). Returns the full row so
    callers can read whichever fields they need; the cost is one row
    fetch versus a `SELECT 1`-style existence probe.

    The one owner of this lookup (MEH-4467; tests/test_business_lookup_owner.py
    keeps new copies out). An owner route passes ``user.producer_id``: None is
    the same 404. ``lock=True`` holds the row until the commit, for a route
    that reads the row and then writes by what it read. It is read again under
    the lock, so a caller that held it before the wait decides on what it is now.
    """
    query = db.query(Producer).filter(Producer.id == producer_id)
    if lock:
        query = query.with_for_update().populate_existing()
    producer = query.first()
    if not producer:
        raise business_not_found()
    return producer


def persist_registration_delivery_areas(
    db: Session, producer: Producer, areas: list[DeliveryAreaCreate] | None
) -> None:
    """MEH-1921 — write a signup payload's delivery areas AND the declaration.

    Asking to be listed for these cities IS declaring that you deliver, so the
    two are written together and by ONE owner. Every registration path used to
    build the `DeliveryArea` rows inline and never touch `offers_delivery`,
    leaving it at `default=False` (models.py:253) — and MEH-1848 conjoined that
    flag into both delivery predicates (producer_listing.py:243,276), so the row
    the owner had just created was precisely the one the filters exclude. She
    typed her delivery cities in and the site answered "does not deliver".

    The database cannot catch this and says so: models.py:463-466 records that
    the pair "delivery_areas rows + offers_delivery=false" is enforced ONLY in
    the query layer, the CHECK covering just `delivery_nationwide AND NOT
    offers_delivery`.

    This is the same semantics `tests/conftest.py:180-188` already gave the test
    factory under MEH-1848 — "asking this factory for delivery areas means 'a
    business that delivers to these cities', so it must also declare that it
    delivers". The fixture was fixed then; the production write paths were not.

    EDIT paths deliberately do NOT route through here: `producer_me.py:97,145`
    and `admin.py:286` replace areas on an existing business whose owner or an
    admin sets `offers_delivery` explicitly (producer_me.py:387-391), policed by
    `delivery_validation.py:68-74`. Deriving the flag there would silently
    override a deliberate choice — the opposite bug. Derive on CREATE, never on
    EDIT, is the whole rule.

    CLASSIFY BY CALLER, NOT BY CALL SITE. `admin.py`'s `_apply_delivery_cities`
    (:103) is invoked by BOTH the PUT route (:286, edit) and the CREATE route
    (:211) — so reading the helper as "an edit path" hides a create. That is a
    mistake this change actually made and a second reviewer caught: admin-create
    is the fifth create-from-payload site, it produces `status="approved"` rows
    that are live immediately, and it is handled at its own call site (:211)
    rather than here, because `ProducerAdminCreate` carries `offers_delivery`
    and an explicitly-stated `false` must survive. This helper's callers are the
    four paths whose payload CANNOT state the flag.

    Never writes `False`: an empty list means "this payload said nothing about
    delivery", not "this business does not deliver", and the column default
    already covers the former.

    MEH-1947: `delivery_fee` IS persisted now. It was not, and neither did the
    three inline loops this replaced — `DeliveryAreaCreate` carries four fields
    (`city`, `min_order`, `delivery_day`, `delivery_fee`) and three were written
    — so a signup stating a per-area fee lost it silently and the area inherited
    the producer-level rate. That was left open deliberately while the
    reading end was still broken (MEH-1942, Zod stripped the same field before it
    reached the page); fixing one side alone would have moved the bug rather than
    closed it. With #2693 merged the pipe runs to the screen, so the source is
    filled here.

    Passed straight through, NOT coalesced. `0` and `None` are different facts:
    `0` = "delivery to this city is free", `None` = "the owner stated nothing,
    inherit the producer rate". `da.delivery_fee or None` would look equivalent
    and would convert every free city back into an inheriting one — billing for
    a delivery its owner declared free. Both ends are built on that distinction:
    `schemas.py:870-873` states the three values on the field itself, and
    `DeliveryBlock.jsx:320` repeats them for the renderer, which resolves the
    inheritance at `:417-430`.
    """
    wrote_any = False
    for da in areas or []:
        db.add(
            DeliveryArea(
                producer_id=producer.id,
                city=da.city,
                min_order=da.min_order,
                delivery_day=da.delivery_day,
                delivery_days=da.delivery_days,  # MEH-3484
                delivery_fee=da.delivery_fee,
            )
        )
        wrote_any = True
    if wrote_any:
        producer.offers_delivery = True  # type: ignore[assignment]


def create_primary_branch_location(
    db: Session, producer: Producer, *, exact: bool = False
) -> ProducerLocation | None:
    """MEH-1939 (MEH-1938 chunk 1) — the registration half of the dual-write.

    Every path that creates a producer from a signup payload also creates ONE
    `producer_locations` row for it: `kind='branch'`, `is_primary=True`. The
    `Producer.city/lat/lng` columns keep being written exactly as before — this
    is Expand, not replacement, and nothing reads the new row yet.

    Why this exists at all: `haversine_min_km` above used to COALESCE to
    `Producer.lat/lng`, and its comment said the fallback became dead weight
    "once chunk 4 dual-writes a primary location on create". MEH-1421 shipped
    only the dashboard write path, so that create never happened and the
    fallback carried the gap until this helper closed it. MEH-1938 chunk 5a
    then removed the fallback — which makes this row REQUIRED, not a mirror:
    a producer created without it is invisible to the map and to "near me".

    Returns None — and adds nothing — when either coordinate is missing. That
    is the CONDITION, not an edge case: a location row without coordinates is
    invisible to `producerPoints()` and to the geo query alike, so it would be
    a row that exists only to be skipped, while still counting as "this
    producer has locations" for anything that tests the collection's length.
    A delivery-only business legitimately has no point (MEH-213).

    Does NOT commit. Callers add this to their own open transaction, the same
    way they already do for ProducerCategory and DeliveryArea, so a failure
    anywhere in registration rolls the location back with everything else.

    Takes the flushed `Producer` rather than its five fields: the row this
    writes is a MIRROR of those columns, so reading them off the instance is
    what makes the two physically unable to drift. It also keeps the signature
    at two parameters, which is the arity `PLR0913` / ESLint `max-params` are
    both asking for (`.claude/rules/code-execution.md:53-55`). Callers must
    have flushed — `producer.id` is read here.

    The point is an area (`approximate`) whatever the address: it may be a
    home, and only the locations editor asks. `exact=True` is for the demo
    shops, whose places are invented and public.

    # DO NOT add a backfill for existing producers here — that is chunk 2, and
    # it is an Alembic data migration, not application code.
    """
    if producer.lat is None or producer.lng is None:
        # MEH-2480: a town with no street address used to produce NO row, which
        # left «שליחה לבדיקה» locked whenever the address provider was down
        # (28/10/2026: Google answered 403 for everyone). The town's seeded
        # centre is a real, usable point — stamped `approximate` so the map and
        # the owner both know it is the town, not the door. Still None when the
        # town is unknown to the table: that path is unchanged. A business that
        # declared NO physical presence (MEH-213, delivery-only) keeps having no
        # point — its location signal is the delivery declaration, and a pin
        # in the town centre would put it on the map as a place to walk into.
        if producer.has_physical_location is False:
            return None
        # MEH-2669: an organizer is stored with has_physical_location=True only
        # to satisfy the DB CHECK (schemas.py, MEH-2460) — it has no place to
        # walk into, so it never gets a town-centre pin either.
        if producer.kind == "organizer":
            return None
        centroid = city_centroid(db, producer.city)
        if centroid is None:
            return None
        producer.lat, producer.lng = centroid
        exact = False

    location = ProducerLocation(
        producer_id=producer.id,
        kind="branch",
        is_primary=True,
        city=producer.city,
        address=producer.address,
        lat=producer.lat,
        lng=producer.lng,
        location_precision="exact" if exact else "approximate",
    )
    db.add(location)
    return location


def clear_other_primaries(db: Session, producer_id: Any, keep_id: Any) -> None:
    """Enforce the single-primary invariant in application code.

    There is NO database constraint behind this: `producer_locations` has no
    partial unique index on `is_primary`. The invariant is upheld by every
    writer, so a writer that skips it corrupts it silently. The owner's and
    the admin's location routes and the business edit all call this one.

    One UPDATE, sent at once (the session does not autoflush), so a read of
    the primary right after it sees the new one. Rows already loaded in this
    session are updated with it.

    Every other row is written, not only the ones that read as primary: when
    two requests make two different rows primary at once, the later UPDATE
    does not see the earlier one's row as primary and would leave both so.
    """
    db.query(ProducerLocation).filter(
        ProducerLocation.producer_id == producer_id,
        ProducerLocation.id != keep_id,
    ).update({ProducerLocation.is_primary: False})


def _primary_location(db: Session, producer_id: Any) -> ProducerLocation | None:
    return (
        db.query(ProducerLocation)
        .filter(
            ProducerLocation.producer_id == producer_id,
            ProducerLocation.is_primary.is_(True),
        )
        .order_by(ProducerLocation.created_at.asc())
        .first()
    )


def move_primary_branch_town(db: Session, producer: Producer) -> None:
    """An admin edit changed the town alone: the primary row takes the new name,
    and its point follows when it was only the old town's centre. The street and
    a point set by address stay as the owner saved them. No row and no point
    yet → the create's own rule decides whether there is one; a point with no
    row means the location was removed, and it stays removed.
    """
    row = _primary_location(db, producer.id)
    if row is None:
        if producer.lat is None:
            create_primary_branch_location(db, producer)
        return
    town_before, point_before = row.city, (row.lat, row.lng)
    row.city = producer.city
    drop_old_private_address(row, town_before)  # type: ignore[arg-type]
    follow_town(db, row, town_before, point_before)  # type: ignore[arg-type]


def refuse_second_unnamed_place(db: Session, producer: Producer, town: Any) -> None:
    """The locations editors' rule, for a town changed from the business form."""
    before: Any = producer.city
    if not town or town_key(town) == town_key(before):
        return
    row: Any = _primary_location(db, producer.id)
    if row is not None and town_key(town) != town_key(row.city):
        reject_same_city_without_label(db, row.producer_id, town, row.label, row.id)


def pin_unpinned_primary(db: Session, producer: Producer) -> None:
    """A town no list could locate left no point; the next town gives one."""
    row: Any = _primary_location(db, producer.id)
    if row is None or row.lat is not None:
        return
    there = city_centroid(db, row.city)
    if there is not None:
        row.lat, row.lng = there
        producer.lat, producer.lng = row.lat, row.lng
        row.location_precision = "approximate"


def upsert_primary_branch_location(
    db: Session, producer: Producer
) -> ProducerLocation | None:
    """MEH-2059 (MEH-1938 chunk 4b) — the ADMIN half of the dual-write.

    `create_primary_branch_location` above covers creation-from-signup. This
    covers the admin EDIT path, where the producer may already own a primary
    row (registration wrote one, or the owner made one in the dashboard).

    Why it exists at all: the epic's §"הבעיה / הקשר" left `admin.py` writing
    `lat/lng` directly on the grounds that "admin+import are covered by the
    backfill". That backfill was MEH-2056, CANCELED 14/08 after its entry
    condition measured 0 rows, so the coverage the epic assumed does not
    exist. Harmless while there are no real businesses, but the next producer
    an admin creates would be born with coordinates and no location row.

    Three cases, and the third is a judgement call recorded here because the
    ruling did not settle it:

    1. No primary row yet  → delegate to `create_primary_branch_location`,
       which itself declines when a coordinate is missing. Identical contract,
       one implementation.
    2. Primary row exists  → UPDATE it in place. Never insert a second one;
       that is what makes a repeated save idempotent.
    3. Coordinates cleared → mirror the clear onto the row (lat/lng → NULL)
       and KEEP the row. Chosen over deleting it: `ProducerLocation` also
       carries owner-authored `label`, `opening_hours` and `phone` that no
       admin coordinate edit should destroy, and both columns are nullable so
       the cleared state is representable. A coordinate-less row is invisible
       to `producerPoints()` and to the geo query alike — the same end state
       as case 1's "no row" — so nothing is left pointing at a stale point.
       The alternative, leaving the old coordinates behind, is precisely the
       drift this epic exists to remove.

    `location_precision` is set only on creation (by the helper above, to
    "approximate"). An existing row keeps whatever it has: the owner may have
    chosen either one deliberately, and an admin editing
    coordinates is not a statement about precision.

    `city` and `address` ARE re-mirrored, because coordinates that move
    without their address are the drift case again. This can overwrite an
    address the owner typed in the dashboard — accepted, and the reason the
    caller only fires this when the admin payload actually touches lat/lng.

    Does NOT commit — same contract as its sibling; the caller owns the
    transaction.

    # DO NOT widen this to `kind='pickup'` rows — `offers_pickup`
    # (producer_queries.py:202-205) keys on kind in ('pickup','market_stand'),
    # so a branch row must never masquerade as one (MEH-2060).
    """
    existing = _primary_location(db, producer.id)
    if existing is None:
        return create_primary_branch_location(db, producer)

    town_before = existing.city
    existing.city = producer.city
    drop_old_private_address(existing, town_before)  # type: ignore[arg-type]
    existing.address = producer.address
    existing.lat = producer.lat
    existing.lng = producer.lng
    clear_other_primaries(db, producer.id, keep_id=existing.id)
    return existing


MARKET_STAND_UNKNOWN_TOWN_MESSAGE = (
    "לא מצאנו את העיר «{city}» ברשימת הערים. בחרו את העיר של השוק מהרשימה"
)


def market_stand_centroids(db: Session, stands: list[Any]) -> list[tuple[float, float]]:
    """MEH-4423 (review F3): each stand's town centre, or a 422 naming the town.

    A stand is a point on the map at its town's centre (approximate): the
    signup form asks for the town, not the address. A town the centroid table
    and the bundled file do not know would leave a stand with no point, so it
    is refused before the first write, like the business's own town (MEH-213).
    """
    points = []
    for stand in stands:
        centroid = city_centroid(db, stand.city)
        if centroid is None:
            raise HTTPException(
                status_code=422,
                detail=MARKET_STAND_UNKNOWN_TOWN_MESSAGE.format(city=stand.city),
            )
        points.append(centroid)
    return points


def create_market_stand_locations(
    db: Session, producer: Producer, stands: list[Any]
) -> None:
    """MEH-4423 (T9): the «דוכן בשוק» rows from a signup payload.

    One `producer_locations` row per stand, `kind='market_stand'`, never
    primary (a primary is a branch, MEH-1938). The signup form asks for the
    market's town, not its address, so the point is the town's seeded centre
    stamped `approximate` — what the dashboard's locations editor does for an
    unpinned point (producer_me_locations._fill_centroid_when_unpinned,
    MEH-2480). The router calls market_stand_centroids first, so an unknown
    town never gets here. Does NOT commit; callers must have flushed
    (`producer.id` is read here).
    """
    for stand, (lat, lng) in zip(stands, market_stand_centroids(db, stands)):
        db.add(
            ProducerLocation(
                producer_id=producer.id,
                kind="market_stand",
                is_primary=False,
                label=stand.label,
                city=stand.city,
                opening_hours=stand.opening_hours,
                lat=lat,
                lng=lng,
                location_precision="approximate",
            )
        )
