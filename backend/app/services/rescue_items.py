"""
Module:   rescue_items
Purpose:  The single-item half of publishing a rescue offer (MEH-4421): who
          may name which product, what the struck regular price is, and how
          many offers one pickup point may carry on one day.
Touches:  reads products and rescue_offers; writes nothing.
Does NOT: insert the offer — services/rescue_writes.py::publish_offer does,
          with the fields this module returns.
Related:  app/models/rescue.py (RESCUE_REASONS, the item columns),
          app/schemas/rescue.py::RescueOfferCreate
History:  MEH-4421 (creation; plan checked by Fable 08/12)
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Any

from fastapi import HTTPException, status

from app.api_errors import api_error_detail
from sqlalchemy.orm import Session

from app.models.models import RESCUE_MAX_ITEMS_PER_POINT_DAY, Product, RescueOffer
from app.models.product_orders import PRODUCT_PRICE_UNITS, WEIGHED_PRICE_UNITS
from app.schemas.rescue import RescueOfferCreate
from app.models import product_prices
from app.utils.money import agorot_from_shekels

# Every price unit counted per item: all of them but the weighed ones.
_COUNTED_UNITS = (
    None,
    *(u for u in PRODUCT_PRICE_UNITS if u not in WEIGHED_PRICE_UNITS),
)


def regular_price_agorot(product: Product) -> int | None:
    """The product's regular price in agorot, or None when it has none.

    Only an exact per-unit price counts: a range is settled at confirmation,
    a price per kg or 100g is not the price of the item on offer, and a
    product with variants has a price per variant. A struck price must be the
    price the item is usually sold at (Supreme Court, 6.2.23), so in every
    unclear case there is none rather than a guess.
    """
    low: Any = product.price_min
    high: Any = product.price_max
    if low is None or (high is not None and Decimal(high) != Decimal(low)):
        return None
    # MEH-4423: the six units added for eggs, honey, food trays, oil, bread
    # and catering are counted like `unit`. An allow-list, so a unit added
    # later is priced only once someone says it is counted (fail closed).
    if product.price_unit not in _COUNTED_UNITS:
        return None
    if getattr(product, "variants", None):
        return None
    # A running sale is what the item sells at now, so it is the most the
    # offer may strike: never the higher price the sale replaced.
    sale = (
        product_prices.public_sale(product)
        if getattr(product, "sale_price_agorot", None) is not None
        else None
    )
    if sale:
        return int(sale["price_agorot"])
    # Exact: Decimal shekels → integer agorot, no float, no rounding to ₪.
    return agorot_from_shekels(Decimal(low))


def item_fields(
    db: Session, *, producer_id: Any, body: RescueOfferCreate
) -> dict[str, Any]:
    """The item columns of a new offer, and the worth the server allows.

    A bag passes its worth through untouched. For a product from the list the
    client's worth is ignored and the product's regular price is copied. A
    free-typed item takes the regular price the business typed («המחיר
    הרגיל», Sapir 13/12, replacing her 08/12 «none»): one price, not a range,
    and only above the price asked, or none.
    """
    fields: dict[str, Any] = {
        "product_id": None,
        "item_name": body.item_name,
        "item_description": body.item_description,
        "item_image_url": body.item_image_url,
        "reason": body.reason,
        "value_min_agorot": body.value_min_agorot,
        "value_max_agorot": body.value_max_agorot,
    }
    if body.product_id is None and body.item_name is None:
        return fields  # a bag
    fields["value_min_agorot"] = fields["value_max_agorot"] = None
    if body.product_id is None:
        typed = _typed_regular_price(body)
        fields["value_min_agorot"] = fields["value_max_agorot"] = typed
        return fields
    product = db.query(Product).filter(Product.id == body.product_id).first()
    # Compared with the business that owns the pickup point, not with the
    # caller, so an admin acting for the business stays correct. 404, like
    # another business's pickup point (rescue_writes.publish_offer).
    # A draft product is not public yet: its name, text and photo must not
    # reach the bag list through an item (same filter as producer_me).
    # MEH-3926: nor is a product the admin hid.
    if (
        product is None
        or product.producer_id != producer_id
        or product.is_draft
        or product.hidden_by_admin_at is not None
    ):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=api_error_detail("rescue_item_product_not_found", "המוצר לא נמצא"),
        )
    # MEH-4467: a rescue reservation asks nobody's age and checks no licence,
    # unlike a product order (product_order_create._check_alcohol).
    if product.contains_alcohol:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=api_error_detail(
                "rescue_item_alcohol", "אי אפשר לפרסם כאן מוצר שיש בו אלכוהול"
            ),
        )
    fields["product_id"] = product.id
    fields["item_name"] = body.item_name or product.name
    regular = regular_price_agorot(product)
    if regular is not None and regular > body.price_agorot:
        fields["value_min_agorot"] = fields["value_max_agorot"] = regular
        # The struck price is THIS product's regular price, so the item is
        # named by the product: «חצי עוגה» beside the whole cake's price would
        # be a false struck price (review, MEH-4421). A typed name stays only
        # where there is no struck price («2 ק״ג עגבניות» of a per-kg product).
        fields["item_name"] = product.name
    return fields


def product_has_alcohol(db: Session, product_id: Any) -> bool:
    """MEH-4467: an item's product as it is now, for one that went up before
    the business marked it."""
    if product_id is None:
        return False
    return bool(
        db.query(Product.contains_alcohol).filter(Product.id == product_id).scalar()
    )


def _typed_regular_price(body: RescueOfferCreate) -> int | None:
    """«טוב שנשאר» (Sapir 13/12): the regular price a business typed for a
    free-typed item, e.g. what the cancelled cake was ordered at. A struck
    price is one price, so a range counts as none, and so does one that is
    not above the price asked (it would strike nothing)."""
    low, high = body.value_min_agorot, body.value_max_agorot
    if low is None or (high is not None and high != low):
        return None
    return low if low > body.price_agorot else None


def check_point_day_room(
    db: Session, *, location_id: Any, day: date, is_item: bool
) -> None:
    """One active bag per point per day, plus up to
    RESCUE_MAX_ITEMS_PER_POINT_DAY active items. Called under the publish
    advisory lock, so two taps cannot both pass the count."""
    base = db.query(RescueOffer.id).filter(
        RescueOffer.producer_location_id == location_id,
        RescueOffer.date == day,
        RescueOffer.status == "active",
    )
    if not is_item:
        # `qty_left` is per OFFER, so a second bag the same evening would show
        # the business twice with two stock counts and two codes per buyer.
        if base.filter(RescueOffer.item_name.is_(None)).first():
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=api_error_detail(
                    "rescue_active_bag_exists",
                    "יש כבר סל פעיל בנקודת האיסוף הזאת בתאריך הזה",
                ),
            )
        return
    items = base.filter(RescueOffer.item_name.isnot(None)).count()
    if items >= RESCUE_MAX_ITEMS_PER_POINT_DAY:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=api_error_detail(
                "rescue_items_cap",
                "אפשר לפרסם עד {max} פריטים ביום בכל נקודת איסוף",
                max=RESCUE_MAX_ITEMS_PER_POINT_DAY,
            ),
        )
