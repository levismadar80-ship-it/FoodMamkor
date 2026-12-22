"""
Module:   listing_extra_filters
Purpose:  Narrowing filters of GET /producers that live outside
          producer_listing.py: ?allergen_free (MEH-4360, «התאמה אישית»),
          ?free_delivery (MEH-4074, «משלוח חינם») and the semantic
          fallback's `ids` (MEH-4369).
Touches:  producers and delivery_areas (read), products (read, via
          allergen_free_condition).
Does NOT: rank or score anything; they only narrow the query and its count
          query by the same condition.
Related:  app/services/producer_listing.py (build_producers_query),
          app/services/natural_search.py (allergen_free_condition),
          app/services/semantic_search.py (where `ids` come from).
History:  merge train 8 (06-07/12): moved out of producer_listing.py, which
          is at the 1,500-line cap (code-execution §16) and whose
          build_producers_query passed the C901 complexity limit once both
          branches were in it.
"""

from __future__ import annotations

from typing import Any

from sqlalchemy import and_, ColumnElement, or_

from app.models import DeliveryArea, Producer


def free_delivery_condition(cities: list[str] | None = None) -> ColumnElement[bool]:
    """MEH-4074, «משלוח חינם»: the business says a delivery can cost nothing,
    always (a fee of 0) or from an order total it states.

    The two are one option because no business on the site delivers free at any
    total (0 of 34 on 22/12/2026) and 10 do from a total: the customer reads the
    total on the card's page. Terms are read as `product_order_delivery.quote`
    reads them: the city's own row first, then the business's.

    `cities` narrows to the delivery cities the customer asked for: the terms
    must hold on the row of one of them, or on the business when it delivers
    there nationwide and that city has no row of its own.

    Two readings kept on purpose (22/12 review): a business that states «free
    from an order total» and no fee under it counts, because that is what its page says,
    though a site order there waits for a fee; and a delivery day asked with
    no city may hold on another city's row than the free terms.
    """
    # Late: producer_listing imports this module.
    from app.services.producer_listing import (  # noqa: PLC0415
        _city_matches,
        _delivery_city_condition,
    )

    seller_free = or_(
        Producer.delivery_fee == 0, Producer.free_delivery_above.isnot(None)
    )
    row_free = or_(
        DeliveryArea.delivery_fee == 0,
        DeliveryArea.free_delivery_above.isnot(None),
        Producer.free_delivery_above.isnot(None),
        and_(DeliveryArea.delivery_fee.is_(None), Producer.delivery_fee == 0),
    )
    if not cities:
        reached = or_(
            Producer.delivery_areas.any(row_free),
            and_(Producer.delivery_nationwide.is_(True), seller_free),
        )
        return and_(Producer.offers_delivery.is_(True), reached)

    def to_city(city: str) -> ColumnElement[bool]:
        here = _city_matches(DeliveryArea.city, city)
        return and_(
            _delivery_city_condition(city),
            or_(
                Producer.delivery_areas.any(and_(here, row_free)),
                and_(~Producer.delivery_areas.any(here), seller_free),
            ),
        )

    return or_(*[to_city(city) for city in cities])


def _asked_cities(filters: dict[str, Any]) -> list[str]:
    """The delivery cities of the request, with the precedence and the cap of
    build_producers_query: a day asked with no single city drops the region."""
    from app.services.producer_listing import (  # noqa: PLC0415
        _MAX_DELIVERY_CITIES,
        _normalize_delivery_days,
    )

    one = (filters.get("delivery_city") or "").strip()
    if one:
        return [one]
    days = _normalize_delivery_days(
        filters.get("delivery_days"), filters.get("delivery_day")
    )
    asked = [] if days else filters.get("delivery_cities")
    many = [c.strip() for c in asked or [] if c and c.strip()][:_MAX_DELIVERY_CITIES]
    near = (filters.get("near_city") or "").strip()
    return many or ([near] if near else [])


def apply_extra_filters(
    q: Any, count_q: Any, filters: dict[str, Any]
) -> tuple[Any, Any]:
    """Narrow the listing query and its count query by ?allergen_free,
    ?free_delivery and `ids`; both unchanged when none is given."""
    conds = []
    if filters.get("allergen_free"):  # MEH-4360: one product free of each
        from app.services.natural_search import allergen_free_condition

        conds.append(allergen_free_condition(filters["allergen_free"]))
    if filters.get("free_delivery"):  # MEH-4074
        conds.append(free_delivery_condition(_asked_cities(filters)))
    if (ids := filters.get("ids")) is not None:  # MEH-4369 semantic fallback
        conds.append(Producer.id.in_(ids))
    for cond in conds:
        q, count_q = q.filter(cond), count_q.filter(cond)
    return q, count_q
