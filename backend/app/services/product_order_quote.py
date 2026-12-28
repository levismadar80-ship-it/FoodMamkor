"""
Module:   product_order_quote
Purpose:  The price of an order before it is sent: the goods at the price
          the order route will store, the delivery fee for the buyer's city,
          and the total — so the sheet shows the fee before «שליחת הבקשה».
Touches:  Reads producers, products, delivery_areas, producer_order_settings.
          Writes nothing.
Does NOT: check the phone, the slot or the age declaration — the order route
          (product_order_create.py) does, and stays the only writer.
Related:  app/services/product_order_create.py::order_lines (one pricing rule),
          app/services/product_order_delivery.py::quote (the fee)
History:  MEH-3216 stage 5c (creation); MEH-4200 (`for_owner`); MEH-4231
          (`city_not_served` code); MEH-4857 (`free_above_agorot`)
"""

from collections.abc import Sequence

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.data.cities import canonical_city
from app.models.models import Producer, User
from app.schemas.product_order_buy import OrderQuoteIn, OrderQuoteOut
from app.schemas.product_order_owner_add import FreeLineIn  # MEH-4518
from app.services import product_multi_buy  # «3 ב-100»: the one line sum
from app.services.product_order_guards import order_settings
from app.services import product_order_delivery as delivery
from app.services import product_order_shipping as shipping  # MEH-4293
from app.services.product_order_create import (
    BELOW_MINIMUM_DETAIL,
    MAX_ORDER_TOTAL_AGOROT,
    NOT_FOUND_DETAIL,
    TOO_LARGE_DETAIL,
    order_lines,
)
from app.services.product_order_free_lines import free_lines  # MEH-4518
from app.services.product_order_menu import not_taking_detail, takes_orders

# MEH-4231: the same sentence as delivery.CITY_NOT_SERVED_DETAIL, with a code.
CITY_NOT_SERVED_API = api_error_detail(
    "city_not_served", "בית העסק לא עושה משלוחים לעיר הזאת"
)


def _conflict(detail: str) -> HTTPException:
    return HTTPException(status_code=status.HTTP_409_CONFLICT, detail=detail)


def _quoted_delivery_fee(
    db: Session, producer: Producer, delivery_city: str | None, subtotal: int
) -> tuple[int, int | None]:
    """The fee to that city and its free-delivery threshold (MEH-4857), or
    the refusal the order route gives."""
    city = canonical_city(delivery_city) or ""
    try:
        facts = delivery.facts_for(db, producer, city)
        fee = delivery.quote(facts, city, subtotal)
        return fee, delivery.free_above_agorot(facts)
    except delivery.DeliveryRefused as refused:
        # MEH-4231: a city the business does not serve carries a code, so
        # the sheet can list the cities it does serve and offer pickup.
        if refused.detail == delivery.CITY_NOT_SERVED_DETAIL:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=CITY_NOT_SERVED_API,
            ) from refused
        raise _conflict(refused.detail) from refused


def quote_order(  # noqa: PLR0913 — who asks decides which checks run
    db: Session,
    body: OrderQuoteIn,
    for_owner: bool = False,
    free_items: Sequence[FreeLineIn] = (),
    buyer: User | None = None,
    practice: bool = False,
) -> OrderQuoteOut:
    """The same refusals as the order route, in the same Hebrew, for the
    parts a quote can know: a product gone, the minimum, the city.
    MEH-4200: `for_owner` — the business adding an order itself, which its
    own minimum does not bind (product_order_create._below_minimum).
    MEH-4518: `free_items`, the owner's lines that are not on the menu.
    MEH-4882: `practice` — the owner trying her own form, also before the
    business is open; every other refusal is the buyer's."""
    producer = db.query(Producer).filter(Producer.id == body.producer_id).first()
    row = order_settings(db, body.producer_id)
    is_open = practice or takes_orders(producer, row, buyer)
    if producer is None or row is None or not is_open:
        raise HTTPException(  # MEH-4467: says why, for a business on the site
            status_code=status.HTTP_404_NOT_FOUND,
            detail=not_taking_detail(producer, buyer, NOT_FOUND_DETAIL),
        )
    lines = order_lines(db, body, bool(row.alcohol_licensed))
    lines += free_lines(free_items)  # MEH-4518
    subtotal = product_multi_buy.lines_total_agorot(lines)
    if subtotal > MAX_ORDER_TOTAL_AGOROT:
        raise _conflict(TOO_LARGE_DETAIL)
    minimum = row.min_order_agorot
    if not for_owner and minimum is not None and subtotal < int(minimum):
        raise _conflict(BELOW_MINIMUM_DETAIL)
    fee = 0
    free_above: int | None = None
    if body.fulfilment == "shipping":
        # MEH-4293 stage 0: the same refusal and fee as the order route.
        shipping.refuse_unshippable(db, [line.product_id for line in lines])
        fee = shipping.fee(row, subtotal)
        free_above = shipping.free_shipping_from_agorot(row)  # MEH-4857
    if body.fulfilment == "delivery":
        fee, free_above = _quoted_delivery_fee(
            db, producer, body.delivery_city, subtotal
        )
    return OrderQuoteOut(
        subtotal_agorot=subtotal,
        delivery_fee_agorot=fee,
        total_agorot=subtotal + fee,
        has_estimate=any(bool(line.price_is_estimate) for line in lines),
        free_above_agorot=free_above,
        takes_expected_total=True,  # MEH-3216
        deal_saving_agorot=sum(int(line.discount_agorot or 0) for line in lines),
    )
