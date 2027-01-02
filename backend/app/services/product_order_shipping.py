"""
Module:   product_order_shipping
Purpose:  «משלוח לכל הארץ» — an order sent by post or courier: whether a
          business offers it, its dispatch days, its fee, and which products
          may go in it.
Touches:  Reads products and producer_order_settings. Writes only the parcel's
          price, and only in `price_follows_page` (the caller commits).
Does NOT: talk to a carrier (no API, no tracking number, no label: the
          business sends the parcel herself; a courier link is MEH-4293 steps
          1-6). Does NOT price local delivery — product_order_delivery.py does.
Related:  app/services/product_order_menu.py::offered_slots (adds these days),
          app/services/product_order_create.py (the order route),
          app/services/product_order_quote.py, app/services/product_order_slots.py
History:  MEH-4293 stage 0 (creation, 14/12/2026); Refs MEH-4467 (one price
          for nationwide delivery: the parcel's follows the page's)
"""

from collections.abc import Iterable
from datetime import datetime
from types import SimpleNamespace
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy import func, inspect
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.data.cities import canonical_city
from app.delivery_promises import free_from, offer_free_from
from app.models.catalog import DeliveryArea
from app.models.models import Producer, Product
from app.models.product_orders import ProducerOrderSettings
from app.services import product_order_delivery as delivery
from app.services.product_order_slots import (
    DAY_SPAN_ENDS,
    DAY_SPAN_STARTS,
    TIME_MODE_DAY,
    ClosedDays,
    Slot,
    SlotRules,
    compute_slots,
)

SHIPPING = "shipping"
# Post offices and couriers collect Sunday to Thursday; a parcel handed over
# on Friday sits until Sunday. 0 = Sunday, as in producer_order_windows.
DISPATCH_WEEKDAYS = (0, 1, 2, 3, 4)

NOT_OFFERED_DETAIL = "בית העסק לא שולח הזמנות בדואר או בשליח"
NOT_SHIPPABLE_DETAIL = (
    "יש בהזמנה מוצר שבית העסק לא שולח בדואר או בשליח. "
    "אפשר להוריד אותו מההזמנה או לבחור איסוף"
)


def offers_shipping(row: Any) -> bool:
    """On, with a fee set (0 = free). A switch with no fee is a setting she
    has not finished, so the buyer is not offered a price nobody stated."""
    return bool(
        row is not None
        and getattr(row, "shipping_enabled", False)
        and getattr(row, "shipping_fee_agorot", None) is not None
    )


def dispatch_slots(
    row: Any,
    now_utc: datetime,
    closed: ClosedDays | None,
    horizon: int,
    lead_time_hours: int | None = None,
) -> list[Slot]:
    """One day span per dispatch day the business works, over the same
    horizon, closed days, Shabbat and lead time as her other slots. The buyer
    does not pick an hour: the sheet takes the first day every line allows,
    and the order route checks it like any slot."""
    if not offers_shipping(row):
        return []
    rules = SlotRules(
        slot_minutes=int(row.slot_minutes),
        lead_time_hours=int(
            row.lead_time_hours if lead_time_hours is None else lead_time_hours
        ),
        shabbat_observant=bool(row.shabbat_observant),
        time_mode=TIME_MODE_DAY,
    )
    windows: list[Any] = [
        SimpleNamespace(
            weekday=weekday,
            start_time=DAY_SPAN_STARTS,
            end_time=DAY_SPAN_ENDS,
            fulfilment=SHIPPING,
            location_id=None,
            zone_name=None,
        )
        for weekday in DISPATCH_WEEKDAYS
    ]
    # compute_slots in day mode adds a whole-day pickup span when no pickup
    # window is given (windows_for); those belong to the business's own
    # settings, not to shipping, so only the shipping days are kept.
    days = compute_slots(windows, rules, now_utc, closed, horizon)
    return [
        Slot(
            start=slot.start,
            end=slot.end,
            fulfilment=SHIPPING,
            # Alcohol is never shipped (refuse_unshippable).
            alcohol_ok=False,
        )
        for slot in days
        if slot.fulfilment == SHIPPING
    ]


def _free_from(row: Any, producer: Any) -> int | None:
    """Agorot. A «משלוח חינם» offer covers a parcel too (MEH-4821)."""
    return free_from(
        row.shipping_free_above_agorot, _agorot(offer_free_from(producer.active_offer))
    )


def fee(row: Any, subtotal_agorot: int, producer: Any) -> int:
    """The shipping fee in agorot: the business's fee, or 0 at or above her
    free-shipping threshold or her offer's."""
    if not offers_shipping(row):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=api_error_detail("shipping_not_offered", NOT_OFFERED_DETAIL),
        )
    free_above = _free_from(row, producer)
    if free_above is not None and subtotal_agorot >= free_above:
        return 0
    return int(row.shipping_fee_agorot)


def hold_to_page(
    db: Session, producer: Producer, city: str | None, subtotal_agorot: int
) -> None:
    """409 when the page's «משלוח לכל הארץ» does not cover this parcel: a city
    it leaves out, or a sum under the delivery minimum it states there.

    # MEH-4467: both held a delivery with hours only, so a parcel of any sum
    # was taken, and one to a city the page says it does not reach. The minimum
    # is the one the page shows for that city: the city's own, else the
    # business's. A business whose page has no nationwide delivery states these
    # for its own round, not for a parcel."""
    if not (producer.offers_delivery and producer.delivery_nationwide):
        return
    known = canonical_city(city) or ""
    facts = delivery.facts_for(db, producer, known)
    minimum = facts.area_min_order
    try:
        if known:
            delivery.refuse_unserved(facts, known)
        elif minimum is not None:
            # No city yet: only what holds everywhere.
            lowest = (
                db.query(func.min(DeliveryArea.min_order))
                .filter(DeliveryArea.producer_id == producer.id)
                .scalar()
            )
            minimum = min(minimum, minimum if lowest is None else int(lowest))
        if minimum is not None and subtotal_agorot < minimum * _AGOROT:
            raise delivery.DeliveryRefused(
                delivery.minimum_detail(minimum, subtotal_agorot)
            )
    except delivery.DeliveryRefused as refused:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=refused.detail
        ) from refused


def stated_fee(row: Any, producer: Any) -> int:
    """The fee a menu names before there is a cart: 0 when an offer frees every
    order, whatever it comes to."""
    return 0 if _free_from(row, producer) == 0 else int(row.shipping_fee_agorot)


def free_shipping_from_agorot(row: Any, producer: Any) -> int | None:
    """MEH-4857: the order total from which shipping is free, when there is a
    fee to waive."""
    if not row.shipping_fee_agorot:
        return None
    return _free_from(row, producer) or None


def refuse_unshippable(db: Session, product_ids: Iterable[Any]) -> None:
    """409 when a line is a product the business did not mark «אפשר לשלוח»,
    or one with alcohol. A line that is not a menu product (an owner's free
    line, MEH-4518) has no id here and is her own choice."""
    wanted = {pid for pid in product_ids if pid is not None}
    if not wanted:
        return
    shippable = {
        pid
        for (pid,) in db.query(Product.id).filter(
            Product.id.in_(list(wanted)),
            Product.ships.is_(True),
            Product.contains_alcohol.is_(False),
        )
    }
    if wanted - shippable:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=api_error_detail(
                "shipping_product_not_shipped", NOT_SHIPPABLE_DETAIL
            ),
        )


_AGOROT = 100


def _agorot(shekels: int | None) -> int | None:
    return None if shekels is None else int(shekels) * _AGOROT


def _was(producer: Producer, field: str) -> Any:
    """The value before this save (the row's own history)."""
    old = inspect(producer).attrs[field].history.deleted
    return old[0] if old else getattr(producer, field)


def price_follows_page(db: Session, producer: Producer) -> None:
    """She changed what nationwide delivery costs on her page: a parcel that
    cost the same goes on costing the same. A parcel with a price of its own
    is left alone, and so is one whose page price was cleared (a parcel with
    no price is not offered). Called before the flush, whoever saves: the
    editor, an admin, or an assistant (MCP)."""
    fee = _agorot(producer.delivery_fee)  # type: ignore[arg-type]
    if fee is None or not (producer.offers_delivery and producer.delivery_nationwide):
        return
    before = (
        _agorot(_was(producer, "delivery_fee")),
        _agorot(_was(producer, "free_delivery_above")) or None,
    )
    now = (fee, _agorot(producer.free_delivery_above) or None)  # type: ignore[arg-type]
    if now == before or not _was(producer, "delivery_nationwide"):
        return
    with db.no_autoflush:
        row = (
            db.query(ProducerOrderSettings)
            .filter(
                ProducerOrderSettings.producer_id == producer.id,
                ProducerOrderSettings.shipping_enabled.is_(True),
            )
            .first()
        )
    if row is None:
        return
    same_free = before[0] == 0 or row.shipping_free_above_agorot == before[1]
    if row.shipping_fee_agorot == before[0] and same_free:
        row.shipping_fee_agorot, row.shipping_free_above_agorot = now  # type: ignore[assignment]
