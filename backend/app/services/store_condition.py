"""
Module:   store_condition
Purpose:  Whether visits are arranged first (visits_by_arrangement), and
          the SQL tests for "customers come to the main address", each also
          scoped to a list of cities: a walk-in store with opening hours
          (MEH-4222), and site orders collected there (MEH-4786). Both are
          arms of the «איסוף עצמי» filter.
Touches:  producers, producer_locations, producer_order_settings,
          producer_order_windows (read-only SQL expressions).
Does NOT: build the listing query or decide which filters OR together — that
          is producer_listing._apply_scalar_filters, which imports these.
Related:  producer_queries.attach_badge_fields `sells_on_site` (the Python
          mirror); frontend/lib/hours.js resolveStoreHours.
History:  MEH-2598 (the on-site filter); MEH-2447 (by-arrangement excluded);
          MEH-4222 (moved here from producer_listing.py — file-size cap — and
          city scope added for «איסוף עצמי»); MEH-4786 (the orders arm).
"""

from typing import Any

from sqlalchemy import ColumnElement, and_, func, or_, select

from app.data.cities import places_within
from app.models import Producer, ProducerLocation
from app.models.product_orders import ProducerOrderSettings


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


def visits_by_arrangement(producer: Any) -> bool:
    """«איסוף או ביקור בתיאום מראש» counts only for a business with a place to
    visit. Site twin: visitsByArrangement in frontend/lib/availability.js."""
    return bool(producer.by_arrangement and producer.has_physical_location)


def walk_in_store_condition(cities: list[str] | None = None) -> ColumnElement[bool]:
    """MEH-4222: the store arm of «איסוף עצמי». With `cities` (a delivery city
    or the map's city) the store must be in one of them — by Producer.city or
    by its primary location's city, each in any spelling places_within knows
    (the same matching as listing_delivery_filters._city_matches)."""
    store = on_site_condition()
    return and_(store, _main_address_in(cities)) if cities else store


def home_pickup_condition(cities: list[str] | None = None) -> ColumnElement[bool]:
    """MEH-4786: the business takes site orders and hands them over at its main
    address. It has no pickup row, so the row test alone missed it. `cities`
    scopes it like a walk-in store. Python twin:
    product_order_menu.attach_home_pickup (test_meh4786_order_pickup_filter)."""
    # Imported here: both modules import this one (through producer_listing).
    from app.services.producer_listing import site_orders_condition
    from app.services.product_order_menu import home_pickup_clause

    collected = (
        select(ProducerOrderSettings.producer_id)
        .where(ProducerOrderSettings.producer_id == Producer.id, home_pickup_clause())
        .exists()
    )
    orders = and_(site_orders_condition(), collected)
    return and_(orders, _main_address_in(cities)) if cities else orders


def _main_address_in(cities: list[str]) -> ColumnElement[bool]:
    """Producer.city or the primary location's city is one of `cities`."""

    def in_cities(column: Any) -> ColumnElement[bool]:
        return or_(*[func.lower(column).in_(places_within(c)) for c in cities])

    primary_in_city = Producer.locations.any(
        and_(ProducerLocation.is_primary.is_(True), in_cities(ProducerLocation.city))
    )
    return or_(in_cities(Producer.city), primary_in_city)
