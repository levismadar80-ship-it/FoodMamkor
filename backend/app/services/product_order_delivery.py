"""
Module:   product_order_delivery
Purpose:  Decide whether a business delivers an order to a city, and what the
          delivery costs, from the delivery facts the business already keeps.
Touches:  Reads producers (delivery columns) and delivery_areas. Writes
          nothing.
Does NOT: own any delivery fact. The columns stay owned by the dashboard's
          delivery form (routers/producer_me.py); this module only reads them
          and converts whole shekels to agorot.
          Does NOT guess: a business that publishes no delivery fee cannot be
          ordered from for delivery, because the buyer must see the cost
          before she sends the request.
Related:  app/models/models.py (Producer.delivery_*, DeliveryArea),
          app/services/product_order_create.py (the caller)
History:  MEH-3263 (creation; stage 2b of MEH-3216); MEH-3970 (the fee
          before the minimum; can_price_some_city for the menu); MEH-3971
          (the minimum refusal names the amounts); MEH-903 (the served
          cities come from delivery_areas only, not the old
          producers.delivery_cities); Refs MEH-4467 (towns are compared by
          town_keys, and a town nobody knows is refused by name)
"""

from collections.abc import Iterable
from dataclasses import dataclass
from typing import Any, cast

from sqlalchemy import ColumnElement, and_, or_, select
from sqlalchemy.orm import Session, aliased

from app.api_errors import api_error_detail
from app.market import MARKET  # MEH-4443
from app.data.cities import canonical_city, town_key, town_keys
from app.delivery_promises import free_from, offer_free_from
from app.models.models import DeliveryArea, Producer
from app.services.listed_town import listed_town
from app.utils.money import AGOROT_PER_SHEKEL, shekels_text

NO_DELIVERY_DETAIL = api_error_detail("order_no_delivery", "בית העסק לא עושה משלוחים")
CITY_NOT_SERVED_DETAIL = api_error_detail(
    "city_not_served", "בית העסק לא עושה משלוחים לעיר הזאת"
)
CITY_UNKNOWN_DETAIL = api_error_detail(
    "city_unknown", "לא מצאנו את היישוב הזה. צריך לבחור יישוב מהרשימה"
)
FEE_NOT_PUBLISHED_DETAIL = api_error_detail(
    "order_delivery_fee_unpublished",
    "בית העסק עוד לא פרסם דמי משלוח, ולכן אפשר להזמין ממנו רק באיסוף",
)


def minimum_detail(min_shekels: int, subtotal_agorot: int) -> dict[str, Any]:
    """MEH-3971: the minimum and what is missing, both in shekels. No «לעיר
    הזאת» (MEH-3511): the minimum may be the business-wide one."""
    missing = min_shekels * AGOROT_PER_SHEKEL - subtotal_agorot
    # A no-break space keeps «₪» with its number (it wrapped alone at 390).
    return api_error_detail(
        "order_delivery_minimum",
        "המינימום להזמנה במשלוח הוא {minimum}\u00a0{currency}. "
        "חסרים עוד {missing}\u00a0{currency}.",
        minimum=str(min_shekels),
        missing=shekels_text(missing),
        currency=MARKET.currency_symbol,
    )


class DeliveryRefused(Exception):
    def __init__(self, detail: dict[str, Any]) -> None:
        super().__init__(detail["message"])
        self.detail = detail


@dataclass(frozen=True)
class DeliveryFacts:
    """A business's delivery rules, detached from the ORM rows. Money in
    whole shekels, as stored. `area_*` describe the row of `delivery_areas`
    for the buyer's city, when there is one."""

    offers_delivery: bool
    nationwide: bool
    excluded_cities: frozenset[str]
    fee: int | None
    free_above: int | None
    has_area: bool = False
    area_fee: int | None = None
    area_min_order: int | None = None


def _fee(facts: DeliveryFacts) -> int | None:
    """The city's own fee, else the business's."""
    return facts.area_fee if facts.area_fee is not None else facts.fee


def quote(
    facts: DeliveryFacts, city: str, subtotal_agorot: int, *, for_owner: bool = False
) -> int:
    """The delivery fee in agorot for `city`, or DeliveryRefused.

    `city` comes from `buyer_city`. Order of the fee: the city's own override,
    else the business's fee; then the free-delivery threshold zeroes it.
    0 is a real fee ("free"), None is "not stated" — never mixed.
    MEH-4467: `for_owner`, an order the business adds itself, is not held to
    its own delivery minimum (as MEH-4200 for its order minimum).
    """
    refuse_unserved(facts, city)
    # MEH-3970: the hard «no» before the soft «add more» — a buyer who adds
    # items to pass the minimum must not then learn there is no fee at all.
    fee = _fee(facts)
    if fee is None:
        raise DeliveryRefused(FEE_NOT_PUBLISHED_DETAIL)
    if (
        not for_owner
        and facts.area_min_order is not None
        and subtotal_agorot < facts.area_min_order * AGOROT_PER_SHEKEL
    ):
        raise DeliveryRefused(minimum_detail(facts.area_min_order, subtotal_agorot))
    if (
        facts.free_above is not None
        and subtotal_agorot >= facts.free_above * AGOROT_PER_SHEKEL
    ):
        return 0
    return fee * AGOROT_PER_SHEKEL


def delivers_to(facts: DeliveryFacts, city: str) -> bool:
    """Nationwide means every town but the excluded ones; otherwise the towns
    that have a row. The page's checker (DeliveryChecker.jsx) and the assistant
    (chat_business_context) answer the same: tests/fixtures/delivery_town_cases.json."""
    if not facts.offers_delivery:
        return False
    keys = town_keys(city)
    excluded = {town_key(name) for name in facts.excluded_cities}
    # Her own town on the exclusion list wins over a row of the town around it.
    if facts.nationwide and excluded.intersection(keys[:1]):
        return False
    return facts.has_area or (facts.nationwide and excluded.isdisjoint(keys))


def refuse_unserved(facts: DeliveryFacts, city: str) -> None:
    """DeliveryRefused unless the business delivers to `city`.
    The first half of `quote`; a custom request (MEH-4390), priced later by
    the business, needs only this half."""
    if not facts.offers_delivery:
        raise DeliveryRefused(NO_DELIVERY_DETAIL)
    if not delivers_to(facts, city):
        raise DeliveryRefused(CITY_NOT_SERVED_DETAIL)


def can_price_some_city(
    db: Session, producer: Producer, areas: list[DeliveryArea] | None = None
) -> bool:
    """MEH-3970: whether `quote` can succeed for at least one city.

    False when she switched delivery off, serves no city, or published no fee
    — none for the business and none on any city. The order menu offers no
    delivery slot then, so the buyer never picks «משלוח» to be refused after
    typing her city. `areas` = her delivery_areas rows when the caller
    already loaded them for many businesses at once (MEH-4074)."""
    if not producer.offers_delivery:
        return False
    if areas is None:
        areas = (
            db.query(DeliveryArea).filter(DeliveryArea.producer_id == producer.id).all()
        )
    if any(area.delivery_fee is not None for area in areas):
        return True
    if producer.delivery_fee is None:
        return False
    return bool(areas or producer.delivery_nationwide)


def can_price_some_city_clause(producer_id: Any) -> ColumnElement[bool]:
    """MEH-4561: can_price_some_city as SQL, correlated on `producer_id`, for
    the «אפשר להזמין» answer (product_order_menu.handover_clause), so a
    delivery window with nothing to price does not count as a way to hand
    an order over. Kept beside its Python twin; the shapes are held equal by
    tests/test_meh4000_site_orders_filter.py."""
    seller = aliased(Producer)  # not the listing's own Producer row

    def area(*where: Any) -> ColumnElement[bool]:
        return (
            select(DeliveryArea.id)
            .where(DeliveryArea.producer_id == producer_id, *where)
            .exists()
        )

    return (
        select(seller.id)
        .where(
            seller.id == producer_id,
            seller.offers_delivery.is_(True),
            or_(
                area(DeliveryArea.delivery_fee.isnot(None)),
                and_(
                    seller.delivery_fee.isnot(None),
                    or_(
                        area(),
                        seller.delivery_nationwide.is_(True),
                    ),
                ),
            ),
        )
        .exists()
    )


def unpriced_detail(producer: Producer) -> dict[str, Any]:
    """The refusal for a delivery when can_price_some_city is False — the
    same words quote() would give, so a weekly repeat that is skipped still
    says why (fresh review of MEH-3970)."""
    if not producer.offers_delivery:
        return NO_DELIVERY_DETAIL
    if producer.delivery_fee is None:
        return FEE_NOT_PUBLISHED_DETAIL
    return CITY_NOT_SERVED_DETAIL


def free_above_agorot(facts: DeliveryFacts) -> int | None:
    """MEH-4857: the order total, in agorot, from which delivery is free —
    only when there is a fee to waive. The same fee order as `quote`."""
    if not _fee(facts) or not facts.free_above:  # 0 = an offer with no total
        return None
    return facts.free_above * AGOROT_PER_SHEKEL


def _free_above(area: DeliveryArea | None, producer: Producer) -> int | None:
    # MEH-3484: the city's zone threshold first, else the business's. MEH-4821:
    # a live «משלוח חינם» offer holds in every city.
    own = cast("int | None", producer.free_delivery_above)
    if area is not None and area.free_delivery_above is not None:
        own = int(area.free_delivery_above)
    return free_from(own, offer_free_from(producer.active_offer))


def _min_order(area: DeliveryArea | None, producer: Producer) -> int | None:
    if area is not None and area.min_order is not None:
        return int(area.min_order)
    return cast("int | None", producer.delivery_min_order)


def _delivery_rows(db: Session, producer: Producer) -> list[DeliveryArea]:
    return db.query(DeliveryArea).filter(DeliveryArea.producer_id == producer.id).all()


def area_of(
    areas: list[DeliveryArea], city: str | None, excluded: Iterable[str] = ()
) -> DeliveryArea | None:
    """The row that reaches the buyer's town: the town's own, else that of the
    town it is part of («יפו» → «תל אביב-יפו»). An excluded town has none, even
    when a row was left on it."""
    left_out = {town_key(name) for name in excluded}
    by_key = {town_key(str(area.city)): area for area in reversed(areas)}
    for key in town_keys(city):
        if key in left_out:
            return None
        if key in by_key:
            return by_key[key]
    return None


def buyer_city(
    db: Session, producer: Producer, typed: str | None, as_typed: bool = False
) -> str:
    """The town a buyer typed, in the one spelling it is stored in («Haifa» →
    «חיפה»). DeliveryRefused for a town in no list, unless the business itself
    delivers there under that name.

    `as_typed`: nobody can pick from the list (an order the business writes
    itself, a week of a repeat order), so a place in no list passes as written
    and a business that delivers everywhere still takes it."""
    if not producer.offers_delivery:
        raise DeliveryRefused(NO_DELIVERY_DETAIL)
    area = area_of(_delivery_rows(db, producer), typed)
    city = listed_town(db, typed) or (str(area.city) if area is not None else None)
    if city is None and as_typed:
        city = canonical_city(typed)
    if not city:
        raise DeliveryRefused(CITY_UNKNOWN_DETAIL)
    return city


def facts_for(db: Session, producer: Producer, city: str) -> DeliveryFacts:
    excluded = frozenset(producer.delivery_excluded_cities or [])
    area = area_of(_delivery_rows(db, producer), city, excluded)
    return DeliveryFacts(
        offers_delivery=bool(producer.offers_delivery),
        nationwide=bool(producer.delivery_nationwide),
        excluded_cities=excluded,
        fee=producer.delivery_fee,  # type: ignore[arg-type]
        free_above=_free_above(area, producer),
        has_area=area is not None,
        area_fee=area.delivery_fee if area is not None else None,  # type: ignore[arg-type]
        # MEH-3511: the city's own minimum, else the business-wide one.
        area_min_order=_min_order(area, producer),
    )
