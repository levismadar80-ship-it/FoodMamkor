"""
Module:   product_order_menu_view
Purpose:  The order menu of one business as a buyer reads it: the products
          on the menu, the daily stock, the offered slots and the pickup
          points. One shape for the public route, the owner's preview and the
          public MCP server, so none of them can drift from what buyers see.
Touches:  products, product_variants, producer_order_windows, producer
          locations (reads only).
Does NOT: decide whether a business takes orders (product_order_menu.
          takes_orders) or route anything.
Related:  routers/product_order_offer.py (GET /producers/{id}/order-menu and
          the owner preview) · services/mcp_orders.py (get_order_menu).
History:  moved out of routers/product_order_offer.py for the MCP order tools
          (04/12/2026, refs MEH-2109).
"""

from datetime import datetime
from typing import Any

from sqlalchemy.orm import Session

from app.models.models import Producer, Product
from app.models.product_orders import WEIGHED_PRICE_UNITS, ProducerOrderSettings
from app.services import (
    order_places,
    product_daily_stock,
    product_group_hours,
    product_lead_days,
    product_options,
    product_sale,
    product_variants,
)
from app.models import product_prices
from app.services import product_order_shipping as shipping  # MEH-4293
from app.services.kashrut_claim_words import public_product_name  # MEH-2572
from app.services.product_order_clock import business_rest_end
from app.services.product_order_menu import (
    auto_confirms,
    menu_product_clause,
    open_and_full_slots,
    pickup_needs_place,
)
from app.models.utc_datetime import as_utc
from app.utils.clock import utc_now


def menu_product(
    product: Product, group_hours: dict[str, dict[str, str]] | None = None
) -> dict[str, Any]:
    now = utc_now()  # one moment for the price, the sale and the deal
    low, high = product_sale.price_agorot_now(product, now)  # a running sale
    weighed = product.price_unit in WEIGHED_PRICE_UNITS
    sizes = product_variants.menu_variants(product, low, high, weighed)
    on_sale = product_prices.sizes_now(product, now)
    if on_sale is not None:  # a percent off every size: both prices of each
        for row in sizes:
            row["regular_agorot"] = row["price_agorot"]
            row["price_agorot"] = on_sale[row["id"]]
    return {
        "id": product.id,
        "name": public_product_name(product),  # MEH-2572
        "image_url": product.image_url,
        "price_min_agorot": low,
        "price_max_agorot": high,
        "price_unit": product.price_unit,
        # A weighed product is an estimate even at one price a kilo: the
        # weight is only known when the order is packed.
        # MEH-4467: a product priced only by its sizes spans its sizes, and
        # each of those prices is exact, so that span is no estimate.
        "price_is_estimate": weighed
        or (high != low and product.price_min is not None),  # MEH-2936
        # MEH-3617: all variants out = the product is out.
        "in_stock": product_options.is_in_stock(product),  # MEH-4572
        "contains_alcohol": product.contains_alcohol,
        "available_weekdays": product.available_weekdays,  # MEH-3618
        "lead_days": product.lead_days,  # MEH-3932
        # The first and last pickup day it is sold (product_weekdays.py).
        "available_from": product.available_from,
        "available_until": product.available_until,
        # How many units one order may take (product_daily_stock.py).
        "min_order_qty": product.min_order_qty,
        "order_qty_step": product.order_qty_step,
        "pairs_with": list(product.pairs_with or []),
        # MEH-4572 chunk D: its group's serving hours, or None.
        "serve_hours": (group_hours or {}).get(str(product.group_id))
        if product.group_id
        else None,
        "variants": sizes,
        "option_groups": product_prices.dish_groups(product),  # MEH-4572
        "ships": bool(product.ships) and not product.contains_alcohol,  # MEH-4293
        # The running sale, so the menu shows «במקום X»; None otherwise.
        "sale": product_prices.public_sale(product, now),
        "multi_buy": product_prices.public_deal(product, now),  # «3 ב-100»
        "qty_discounts": product_prices.public_steps(product, now),
    }


def menu_products(
    db: Session, producer_id: Any, alcohol_licensed: bool
) -> list[Product]:
    # MEH-4000 follow-up: the one definition of "on the menu", shared with
    # takes_site_orders (draft MEH-2312, orderable, priced, alcohol licence).
    query = db.query(Product).filter(
        Product.producer_id == producer_id,
        menu_product_clause(alcohol_licensed),
    )
    return query.order_by(*Product.shop_order()).all()


def _slot_out(slot: Any) -> dict[str, Any]:
    return {
        "start": as_utc(slot.start),
        "end": as_utc(slot.end),
        "fulfilment": slot.fulfilment,
        "alcohol_ok": slot.alcohol_ok,
        "location_id": slot.location_id,
        "zone_name": slot.zone_name,
    }


def menu_body(
    db: Session, producer: Producer, row: ProducerOrderSettings, now: datetime
) -> dict[str, Any]:
    """The order menu as a buyer reads it. One shape for the public route and
    the owner's preview, so the preview cannot drift from what buyers see."""
    slots, full = open_and_full_slots(db, producer, row, now)
    products = menu_products(db, producer.id, bool(row.alcohol_licensed))
    days = {product_daily_stock.israel_day(slot.start) for slot in slots}
    # MEH-4572 chunk D: a day-mode business picks a day, not an hour, so its
    # groups' hours limit nothing (the create path skips them too).
    hours = (
        {} if row.time_mode == "day" else product_group_hours.hours_by_group(producer)
    )
    return {
        "producer_id": producer.id,
        "min_order_agorot": row.min_order_agorot,
        "cancel_cutoff_hours": row.cancel_cutoff_hours,
        "lead_time_hours": product_lead_days.site_lead_hours(producer, row),
        "time_mode": row.time_mode,  # MEH-4012
        # Told to the buyer before she sends: the business confirms by itself.
        "auto_confirm": auto_confirms(row),
        "products": _with_pairs_on_menu(
            [menu_product(product, hours) for product in products]
        ),
        # Daily stock: units left per offered day of each limited line.
        "stock": product_daily_stock.menu_stock(db, producer.id, products, days),
        "slots": [_slot_out(slot) for slot in slots],
        # MEH-3216 follow-up: the slots her cap per slot has filled, shown to
        # the buyer as «מלא» next to the nearest open times. Never orderable.
        "full_slots": [_slot_out(slot) for slot in full],
        "pickup_points": order_places.menu_points(db, producer.id, slots + full),
        # MEH-4561: pickup hours with no place to pick up from (her preview).
        "pickup_needs_place": pickup_needs_place(db, producer, row),
        "shipping": _shipping_terms(row, producer),  # MEH-4293
        # MEH-4467: said before she fills the form, not only when she sends.
        "resting_until": business_rest_end(bool(row.shabbat_observant), now),
    }


def _with_pairs_on_menu(products: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """«מתאים גם» names only products this menu sells: one that was deleted,
    closed for ordering or is out of season is left out."""
    here = {product["id"] for product in products}
    for product in products:
        product["pairs_with"] = [i for i in product["pairs_with"] if i in here]
    return products


def _shipping_terms(
    row: ProducerOrderSettings, producer: Producer
) -> dict[str, Any] | None:
    """MEH-4293 stage 0: what the sheet tells a buyer about shipping."""
    if not shipping.offers_shipping(row):
        return None
    return {
        "fee_agorot": shipping.stated_fee(row, producer),
        "free_above_agorot": shipping.free_shipping_from_agorot(row, producer),
        "transit_days": row.shipping_transit_days,
    }
