"""
Module:   listing_extra_filters
Purpose:  Narrowing filters of GET /producers that live outside
          producer_listing.py: ?allergen_free (MEH-4360, «התאמה אישית»),
          ?free_delivery (MEH-4074, «משלוח חינם»), the four of MEH-4467
          (?delivery_nationwide, ?accessible_entrance, ?well_rated,
          ?price_up_to) and the semantic fallback's `ids` (MEH-4369).
Touches:  producers, delivery_areas, producer_locations and products (read).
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

from sqlalchemy import and_, ColumnElement, func, or_

from app.models import (
    DeliveryArea,
    Producer,
    ProducerLocation,
    ProducerOffer,
    Product,
)
from app.services.listing_delivery_filters import (
    _MAX_DELIVERY_CITIES,
    _delivery_city_condition,
    delivery_row_reaches,
    _normalize_delivery_days,
)
from app.services.producer_queries import shown_exact
from app.services.product_price_order import compare_agorot_sql
from app.utils.clock import israel_today, utc_now
from app.utils.money import AGOROT_PER_SHEKEL


def offer_frees_delivery(fee_stated: ColumnElement[bool]) -> ColumnElement[bool]:
    """SQL twin of delivery_promises.offer_free_from on Producer.active_offer.
    An offer with no total waives a fee, so it counts only where one is stated:
    without it an order there is refused."""
    today = israel_today()
    return Producer.offers.any(
        and_(
            ProducerOffer.is_active.is_(True),
            ProducerOffer.offer_type == "free_delivery_above",
            or_(ProducerOffer.starts_at.is_(None), ProducerOffer.starts_at <= today),
            ProducerOffer.expires_at >= today,
            or_(
                and_(
                    ProducerOffer.threshold_unit == "ils",
                    ProducerOffer.threshold_value.isnot(None),
                ),
                and_(
                    fee_stated,
                    ProducerOffer.threshold_value.is_(None),
                    func.btrim(func.coalesce(ProducerOffer.headline, "")) == "",
                ),
            ),
        )
    )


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
    # Asks only whether a fee is stated, not what it is.
    seller_fee = Producer.delivery_fee.isnot(None)  # guard-ok: is one stated
    area_fee = DeliveryArea.delivery_fee.isnot(None)  # guard-ok: is one stated
    seller_free = or_(
        Producer.delivery_fee == 0,
        Producer.free_delivery_above.isnot(None),
        offer_frees_delivery(seller_fee),  # MEH-4821
    )
    row_free = or_(
        DeliveryArea.delivery_fee == 0,
        DeliveryArea.free_delivery_above.isnot(None),
        Producer.free_delivery_above.isnot(None),
        offer_frees_delivery(or_(area_fee, seller_fee)),
        and_(DeliveryArea.delivery_fee.is_(None), Producer.delivery_fee == 0),
    )
    if not cities:
        reached = or_(
            Producer.delivery_areas.any(row_free),
            and_(Producer.delivery_nationwide.is_(True), seller_free),
        )
        return and_(Producer.offers_delivery.is_(True), reached)

    def to_city(city: str) -> ColumnElement[bool]:
        return and_(
            _delivery_city_condition(city),
            or_(
                delivery_row_reaches(city, row_free),
                and_(~delivery_row_reaches(city), seller_free),
            ),
        )

    return or_(*[to_city(city) for city in cities])


# MEH-4467: the prices «מחיר» offers. 100 is left out on purpose: of the 20
# businesses on the site that stated a starting price (28/12/2026) 19 were at or
# under it, so it told nothing apart. 30 kept 9 of them and 50 kept 13.
PRICE_LIMITS: tuple[int, ...] = (30, 50)
# A rating counts from this many reviews: one friend's five stars is not a rating.
RATING_MIN_REVIEWS = 3
# 3.95 is shown as 4.0 on the card, so it is in.
RATING_MIN_AVERAGE = 3.95


def nationwide_condition() -> ColumnElement[bool]:
    """MEH-4467, «משלוח לכל הארץ»: the owner's own switch; the table refuses it
    without a delivery. Towns left out still count, as on the business's page.
    A product's own parcel shipping is another setting and is not read here."""
    return Producer.delivery_nationwide.is_(True)


def accessible_condition() -> ColumnElement[bool]:
    """MEH-4467, «כניסה נגישה»: marked by the owner (MEH-4478) on the place that
    speaks for the business page (PlaceFeaturesLine.jsx pageFeatures): the main
    one, or another when the main one says nothing. A home point (approximate)
    declares nothing, and neither does the branch of a business with no place
    to visit (producer_queries.shown_exact). Nothing marked is «not known», so it is not in the answer."""
    exact = shown_exact()
    main_speaks = Producer.locations.any(
        and_(
            exact,
            ProducerLocation.is_primary.is_(True),
            func.cardinality(ProducerLocation.place_features) > 0,
        )
    )
    accessible = ProducerLocation.place_features.any("accessible_entrance")
    return or_(
        Producer.locations.any(
            and_(exact, ProducerLocation.is_primary.is_(True), accessible)
        ),
        and_(~main_speaks, Producer.locations.any(and_(exact, accessible))),
    )


def well_rated_condition() -> ColumnElement[bool]:
    """MEH-4467, «דירוג 4 ומעלה»: an average shown as 4.0 or more, from enough
    public reviews. avg_rating and reviews_count are written together."""
    return and_(
        Producer.reviews_count >= RATING_MIN_REVIEWS,
        Producer.avg_rating >= RATING_MIN_AVERAGE,
    )


def price_condition(limit: int) -> ColumnElement[bool]:
    """MEH-4467, «מחיר»: at least one public product priced up to `limit` shekels,
    by the lowest price the page shows for it now, a running sale included
    (product_price_order has the rule: sizes in stock, a price for 100 grams
    counted for the kilo). It says something of a product, not of the business.
    No price is not in."""
    return Producer.products.any(
        and_(
            Product.is_draft.is_(False),
            Product.hidden_by_admin_at.is_(None),
            compare_agorot_sql(utc_now()) <= limit * AGOROT_PER_SHEKEL,
        )
    )


def _asked_cities(filters: dict[str, Any]) -> list[str]:
    """The delivery cities of the request, with the precedence and the cap of
    build_producers_query: a day asked with no single city drops the region."""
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
    ?free_delivery, the MEH-4467 four and `ids`; both unchanged when none is
    given."""
    conds = [
        condition()
        for name, condition in (
            ("delivery_nationwide", nationwide_condition),
            ("accessible_entrance", accessible_condition),
            ("well_rated", well_rated_condition),
        )
        if filters.get(name)
    ]
    if filters.get("price_up_to"):
        conds.append(price_condition(filters["price_up_to"]))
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
