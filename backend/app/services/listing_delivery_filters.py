# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467 size split)
"""
Module:   listing_delivery_filters
Purpose:  The SQL tests for "delivers to / is in / is near a city", "delivers
          at all", "offers self-pickup" and "delivers on a day".
Touches:  producers, producer_locations, delivery_areas (read-only SQL
          expressions).
Does NOT: build the listing query or decide which filters OR together: that is
          producer_listing._apply_scalar_filters, which imports these.
Related:  store_condition.py (the walk-in store), delivery_zones.py,
          producer_queries.attach_badge_fields (the Python mirrors).
History:  MEH-1487, MEH-1836, MEH-2046, MEH-2602 (the filters); MEH-4467
          (moved as they were out of producer_listing.py, which had reached
          the 1,500-line cap).
"""

from typing import Any

from sqlalchemy import ColumnElement, String, Text, and_, cast, func, or_, select
from sqlalchemy.dialects.postgresql import ARRAY

from app.data.cities import (
    canonical_city,
    city_variants,
    places_within,
    town_around,
)
from app.models import DeliveryArea, Producer, ProducerLocation
from app.models.product_orders import ProducerOrderWindow
from app.schemas.schemas import DELIVERY_DAYS
from app.services.store_condition import home_pickup_condition

# MEH-1487: region-fallback OR-list cap — the largest region in
# frontend/data/regions.js is ~22 cities (sharon, MEH-4158); 40 is generous headroom while
# still bounding a hostile caller's ?delivery_cities= list.
_MAX_DELIVERY_CITIES = 40
# MEH-2790: the same bound, under a public name, so the router can 422 on an
# over-long ?cities= list without a second constant drifting from this one
# (MEH-271 smell #1 — one owner for one number).
MAX_CITIES_PER_QUERY = _MAX_DELIVERY_CITIES


def _city_matches(column: Any, city: str) -> ColumnElement[bool]:
    """MEH-2602: the place in `column` is in `city`, in any spelling (alias,
    «קרית»/«קריית», hyphen spacing) or by a neighbourhood of it («יפו» is in
    «תל אביב-יפו», MEH-4821). Rows written before writes were canonicalised
    keep their old spelling, and this is what lets a filter for the official
    name still find them. Who a delivery reaches is delivery_row_reaches."""
    return func.lower(column).in_(places_within(city))


def _not_excluded(city: str) -> ColumnElement[bool]:
    # MEH-2602: any spelling of the city on the exclusion list counts.
    names = sorted({city, canonical_city(city) or city, *city_variants(city)})
    listed: ColumnElement[bool] = Producer.delivery_excluded_cities.overlap(
        cast(names, ARRAY(Text))
    )
    return ~listed


def delivery_row_reaches(city: str, *terms: ColumnElement[bool]) -> ColumnElement[bool]:
    """The delivery row that reaches `city` also meets `terms`: the town's own
    row, else the row of the town around it («תל אביב-יפו» for «יפו»). The
    same answer as the order's, product_order_delivery.area_of."""

    def rows(name: str, *more: ColumnElement[bool]) -> ColumnElement[bool]:
        named = func.lower(DeliveryArea.city).in_(city_variants(name))
        return Producer.delivery_areas.any(and_(named, *more))

    own = and_(rows(city, *terms), _not_excluded(city))
    around = town_around(city)
    if around is None:
        return own
    reach = (rows(around, *terms), _not_excluded(city), _not_excluded(around))
    return or_(own, and_(~rows(city), *reach))


def city_contains(column: Any, typed: str) -> ColumnElement[bool]:
    """`column` holds the typed text, or another spelling of the town typed:
    an admin's search box, where part of a name is enough."""
    return or_(
        *[
            func.lower(column).contains(form, autoescape=True)
            for form in city_variants(typed) or [""]
        ]
    )


def _delivery_city_condition(city: str) -> ColumnElement[bool]:
    """A producer 'delivers to <city>' iff it has a delivery_areas row for
    that city OR delivers nationwide, and hasn't excluded it (MEH-1255).
    An excluded town wins over a row, as in product_order_delivery.delivers_to.

    Shared by the single `delivery_city` filter and the `delivery_cities`
    region-fallback OR-list (MEH-1487) so the two matching paths never drift.

    MEH-1848: scope alone is not a delivery promise. `offers_delivery` is the
    owner's own declaration, and nothing in the schema ties it to the scope
    columns — the only CHECK is `has_physical_location OR offers_delivery`
    (models.py:388), which says nothing about delivery_nationwide or about
    delivery_areas rows. So a business that switched delivery off while stale
    scope rows (or the nationwide flag) remained behind matched this filter and
    was offered to a consumer as a delivering business. The flag is now a
    conjunct on BOTH delivery predicates.
    """
    around = town_around(city)
    nationwide_match = and_(
        Producer.delivery_nationwide.is_(True),
        *[_not_excluded(name) for name in (city, around) if name],
    )
    # `.is_(True)` and not a bare truthiness check: the column is NOT NULL today
    # (models.py:234) so the two agree, but `.is_(True)` keeps a future NULL
    # from silently matching rather than relying on that staying true.
    return and_(
        Producer.offers_delivery.is_(True),
        or_(delivery_row_reaches(city), nationwide_match),
    )


def _located_in_city_condition(city: str) -> ColumnElement[bool]:
    """MEH-2602 — the business IS in <city>: its own city, or any of its
    location rows (store, pickup point, market stand). Case-folded on both
    sides like _delivery_city_condition. A location row with a NULL city
    never matches (see _pickup_condition for why that is the right reading).
    """
    return or_(
        _city_matches(Producer.city, city),
        Producer.locations.any(_city_matches(ProducerLocation.city, city)),
    )


def _near_city_condition(city: str) -> ColumnElement[bool]:
    """MEH-2602 — the map's city filter: located in the city OR delivers to
    it. Ordering puts the located ones first (_build_base_queries)."""
    return or_(_located_in_city_condition(city), _delivery_city_condition(city))


def _has_delivery_condition() -> ColumnElement[bool]:
    """MEH-1836 — "delivers at all": an explicit delivery_areas row OR the
    nationwide flag.

    The XOR data model (models.py:392 `delivery_nationwide_xor_cities`) means a
    nationwide producer typically holds ZERO delivery_areas rows, so the
    original bare `Producer.delivery_areas.any()` made exactly the businesses
    that deliver *furthest* invisible to the משלוח chip.

    MEH-3511: a nationwide business may now also hold rows — the cities of its
    zones on other terms. Either conjunct still answers "delivers".

    delivery_excluded_cities is deliberately NOT consulted here. This filter
    asks "does this business deliver?", not "does it deliver to city X" — a
    nationwide producer with a non-empty exclusion list still delivers, so it
    still matches. That single conjunct is the whole difference from
    _delivery_city_condition (:204), which IS city-scoped and must honour the
    exclusions. Do not "align" the two.

    Both operands are EXISTS/flag predicates rather than a JOIN, so a producer
    holding a nationwide flag AND area rows still yields exactly one row (the
    CHECK constraint only bars nationwide + the legacy delivery_cities array,
    not delivery_areas rows). # REUSES: _delivery_city_condition:214 —
    nationwide predicate shape.

    MEH-1848: `offers_delivery` is conjoined here too. Note what did NOT change
    — the exclusion asymmetry above still holds. Both predicates now agree on
    "the owner says they deliver"; they still disagree, deliberately, on
    whether delivery_excluded_cities applies.
    """
    return and_(
        Producer.offers_delivery.is_(True),
        or_(
            Producer.delivery_areas.any(),
            Producer.delivery_nationwide.is_(True),
        ),
    )


def _pickup_condition(cities: list[str] | None = None) -> ColumnElement[bool]:
    """MEH-2046 — "offers self-pickup": a pickup / market_stand location row, or
    site orders collected at the main address (MEH-4786, home_pickup_condition).

    The `pickup_points` COLUMN is deliberately NOT consulted. MEH-1856 closed
    the owner write path because the column duplicates
    ProducerLocation.kind='pickup', so only admin.py and producer_import.py
    write it, while every consumer surface reads the ROWS — the map layer
    (frontend/lib/producer-points.js), DeliveryBlock, and the pinnable predicate
    at :197-202. Filtering the column would hide a business whose owner added a
    pickup point in LocationsEditor, which is the only pickup editor that
    exists. Sapir measured zero businesses holding the column with no matching
    row on staging (13/08), so ignoring it loses no row.

    `cities` scopes the arm when a delivery city is active. The kind test and
    the city test must hold on the SAME row (one EXISTS) — otherwise a business
    with a pickup point in one city would match a query for another city on the
    strength of an unrelated row. Same same-row reasoning as
    _delivery_day_condition below. Without a city the arm is unscoped:
    "has pickup anywhere".

    ProducerLocation.city is NULLABLE (models.py:820), and a NULL city does NOT
    match a city-scoped query: `lower(NULL) IN (...)` is NULL, which is not
    true, so the row drops out. That is the intended reading — a pickup point
    whose city nobody filled in is a point we cannot place, and claiming it
    serves the queried city would be an invention. The business still matches
    the UNSCOPED chip. Pinned by test_pickup_row_without_a_city_is_not_placed.

    # REUSES: _build_base_queries:197-202 — the kind IN (...) EXISTS shape.
    """
    conds = [ProducerLocation.kind.in_(("pickup", "market_stand"))]
    if cities:
        # `.lower()` on both sides mirrors _delivery_city_condition:274 so the
        # two city axes match case-identically.
        conds.append(or_(*[_city_matches(ProducerLocation.city, c) for c in cities]))  # type: ignore[arg-type]
    rows = Producer.locations.any(and_(*conds))
    return or_(rows, home_pickup_condition(cities))


# MEH-2036: the OR-list cap for ?delivery_days=. Unlike _MAX_DELIVERY_CITIES
# (40, headroom over the largest region) this bound is EXACT: the vocabulary is
# closed at seven, so a longer list can only be duplicates or junk.
_MAX_DELIVERY_DAYS = len(DELIVERY_DAYS)


def _normalize_delivery_days(days: Any, day: str | None = None) -> list[str]:
    """MEH-2036: fold the plural `delivery_days` and the legacy singular
    `delivery_day` into one de-duplicated, bounded list.

    Precedence: `delivery_days` WINS when both are sent. Note this is the
    OPPOSITE winner to MEH-1487's delivery_city/delivery_cities pair, where the
    SINGULAR wins — there the plural is an internal region-fallback widening
    that must never override a user's explicit city, while here the plural IS
    the user's explicit multi-select and the singular is only a back-compat
    deep-link. Same shape of rule, deliberately inverted; do not "align" them.

    Order is preserved (first occurrence wins) so the generated SQL is stable
    for a given URL. Empty/blank entries are stripped, matching the
    delivery_cities guard at :511.
    """
    raw = days if days else ([day] if day else [])
    seen: list[str] = []
    for value in raw:
        if value and value.strip() and value not in seen:
            seen.append(value)
    return seen[:_MAX_DELIVERY_DAYS]


def _day_from_order_hours(days: list[str]) -> ColumnElement[bool]:
    """MEH-4821: a delivery_areas row that names no day, of a business whose
    shared delivery hours are open on one of `days`. The business page shows
    the row on those days (producer_detail._delivery_days_from_order_hours). A
    zone with hours of its own is not served at the shared ones. The caller
    adds that the business takes site orders."""
    hours = ProducerOrderWindow
    of_row = and_(
        hours.producer_id == DeliveryArea.producer_id, hours.fulfilment == "delivery"
    )
    weekdays = [DELIVERY_DAYS.index(d) for d in days if d in DELIVERY_DAYS]
    return and_(
        DeliveryArea.delivery_day.is_(None),
        func.coalesce(func.cardinality(DeliveryArea.delivery_days), 0) == 0,
        select(hours.id)
        .where(of_row, hours.zone_name.is_(None), hours.weekday.in_(weekdays))
        .exists(),
        ~select(hours.id)
        .where(of_row, hours.zone_name == DeliveryArea.zone_name)
        .exists(),
    )


def _delivery_day_condition(
    days: list[str], city: str | None = None
) -> ColumnElement[bool]:
    """MEH-1645 v1 semantics: only EXPLICIT day rows match — nationwide
    producers and day-less rows ("בתיאום מראש") are excluded from day
    filtering; the integrity of "משלוח ביום X" beats recall.
    MEH-3511: a nationwide business whose zone row carries day X does match —
    the same explicit-row rule; its «כל הארץ» terms still never do.

    With a city, the city AND the day must match on the SAME delivery_areas
    row (one EXISTS). Two separate EXISTS would wrongly match a producer
    whose חיפה row is day-less while its עכו row is on שישי — the day
    promise would be attributed to the wrong city.

    MEH-2036: `days` is now a LIST and the day test is an IN — OR within the
    days, still AND-ed with the city inside the SAME single EXISTS, so the
    same-row guarantee above is unchanged. Selecting all seven days is NOT
    equivalent to clearing the filter: the predicate stays literal, so
    nationwide and day-less rows remain excluded. That is deliberate (the
    ticket's "literal semantics" decision) — a business that never named a day
    has made no day promise, whatever the caller selected.

    MEH-4821: with site orders on, the delivery hours are that promise, so a
    day-less row matches on the days of the shared hours.
    """
    # Imported here: producer_listing imports this module at import time.
    from app.services.producer_listing import site_orders_condition  # noqa: PLC0415

    # REUSES: the category block below — Category.id.in_ inside an EXISTS.
    # MEH-3484: a city delivered on several days matches on any of them;
    # delivery_day (the first day) keeps matching rows saved before the column.
    stated = or_(
        DeliveryArea.delivery_day.in_(days),
        DeliveryArea.delivery_days.overlap(cast(days, ARRAY(String(10)))),
    )

    def on_a_row(term: ColumnElement[bool]) -> ColumnElement[bool]:
        if city:
            return delivery_row_reaches(city, term)
        return Producer.delivery_areas.any(term)

    # MEH-2242: `offers_delivery` is conjoined here exactly as MEH-1848 did on
    # _delivery_city_condition (:305). A day row is delivery SCOPE, not a
    # delivery promise — a business that switched delivery off while its
    # delivery_areas rows stayed behind must not surface under «משלוח ביום X».
    # Measured before the fix: ?delivery_city=חיפה&delivery_days=שלישי → 3,
    # of which 2 carried offers_delivery=false; the city predicate alone was
    # already hiding them. `.is_(True)` for the same NULL reason as :302-304.
    return and_(
        Producer.offers_delivery.is_(True),
        or_(
            on_a_row(stated),
            and_(on_a_row(_day_from_order_hours(days)), site_orders_condition()),
        ),
    )
