"""
Module:   store_condition
Purpose:  The SQL test for "a walk-in store": a physical place with opening
          hours stated, and the same test scoped to a list of cities — the
          store arm of the «איסוף עצמי» filter (MEH-4222).
Touches:  producers, producer_locations (read-only SQL expressions).
Does NOT: build the listing query or decide which filters OR together — that
          is producer_listing._apply_scalar_filters, which imports these.
Related:  producer_queries.attach_badge_fields `sells_on_site` (the Python
          mirror); frontend/lib/hours.js resolveStoreHours.
History:  MEH-2598 (the on-site filter); MEH-2447 (by-arrangement excluded);
          MEH-4222 (moved here from producer_listing.py — file-size cap — and
          city scope added for «איסוף עצמי»).
"""

from typing import Any

from sqlalchemy import ColumnElement, and_, func, or_

from app.data.cities import city_variants
from app.models import Producer, ProducerLocation


def on_site_condition() -> ColumnElement[bool]:
    """MEH-2598 — "buy on site": a physical store with opening hours stated.

    Mirrors frontend/lib/hours.js resolveStoreHours exactly — the primary
    location's hours, else the legacy business-level Producer.opening_hours —
    gated on has_physical_location, which is the same input the map card's
    «חנות» tag reads. Blank-only text does not count: `~ '\\S'` is
    "has a non-whitespace character", the SQL twin of JS `.trim()` truthiness.

    Unscoped by city: a store is where it is. walk_in_store_condition below
    adds the city scope where a query needs one.

    Python mirror: producer_queries.attach_badge_fields `sells_on_site`, held
    together by test_fulfillment_flags_match_filter_membership.
    """

    def has_text(col: Any) -> ColumnElement[bool]:
        return and_(col.isnot(None), col.op("~")(r"\S"))

    return and_(
        Producer.has_physical_location.is_(True),
        # MEH-2447: the owner said «בתיאום מראש» — no walk-in, even with hours.
        Producer.by_arrangement.is_(False),
        or_(
            Producer.locations.any(
                and_(
                    ProducerLocation.is_primary.is_(True),
                    has_text(ProducerLocation.opening_hours),
                )
            ),
            has_text(Producer.opening_hours),
        ),
    )


def walk_in_store_condition(cities: list[str] | None = None) -> ColumnElement[bool]:
    """MEH-4222: the store arm of «איסוף עצמי». With `cities` (a delivery city
    or the map's city) the store must be in one of them — by Producer.city or
    by its primary location's city, each in any spelling city_variants knows
    (the same matching as listing_delivery_filters._city_matches)."""
    store = on_site_condition()
    if not cities:
        return store

    def in_cities(column: Any) -> ColumnElement[bool]:
        return or_(*[func.lower(column).in_(city_variants(c)) for c in cities])

    primary_in_city = Producer.locations.any(
        and_(ProducerLocation.is_primary.is_(True), in_cities(ProducerLocation.city))
    )
    return and_(store, or_(in_cities(Producer.city), primary_in_city))
