"""
Module:   product_setup_writes
Purpose:  The two writes the dashboard and the owner's AI tools share about
          how a product is sold: its whole list of sizes, and its ordering
          fields (open for ordering, days ahead, per day, shipping).
Touches:  products, product_variants (the caller commits).
Does NOT: check who is asking or lock the product (the caller does both), or
          run the AI check of a size's name (approved_edit_moderation).
Related:  routers/product_variants.py · routers/product_order_offer.py ·
          services/mcp_owner_product_setup.py
History:  refs MEH-2109 (moved out of the two routers, 27/12/2026)
"""

from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from app.limits import enforce_cap
from app.models.catalog import Product, ProductVariant
from app.schemas.product_variants import ProductVariantIn


def replace_variants(
    db: Session, product: Product, items: list[ProductVariantIn]
) -> list[ProductVariant]:
    """Replace the product's whole list. An id of an existing variant keeps
    that row (renamed, repriced, moved); any other row is deleted. Order lines
    that named a deleted variant keep their copied name (SET NULL)."""
    # MEH-3022: the per-product cap, a 409 in Hebrew. The schema's own
    # max_length is the looser bound on the request body.
    if items:
        enforce_cap(len(items) - 1, "variants")
    existing = {v.id: v for v in product.variants}
    kept: list[ProductVariant] = []
    for position, item in enumerate(items):
        row = existing.pop(item.id, None) if item.id is not None else None
        if row is None:
            row = ProductVariant(product_id=product.id)
            db.add(row)
        row.name = item.name
        row.price_agorot = item.price_agorot
        row.in_stock = item.in_stock
        row.position = position
        kept.append(row)
    for gone in existing.values():
        db.delete(gone)
    return kept


def apply_ordering(product: Product, fields: dict[str, Any]) -> None:
    for field, value in fields.items():
        setattr(product, field, value)
    # MEH-4293: alcohol never ships (no age check at the door).
    if product.contains_alcohol:
        setattr(product, "ships", False)
