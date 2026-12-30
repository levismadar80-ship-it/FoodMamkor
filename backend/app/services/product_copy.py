# guard-ok: typed below; Sapir adds this file to [tool.mypy].files (pyproject.toml is hers)
"""
Module:   product_copy
Purpose:  «שכפול» of a product: what the new product takes from the one it was
          started from and the add form does not show. Its options (sizes or
          flavours), its add-ons, its group, and how it is ordered.
Touches:  products, product_variants, product_option_links (same transaction as
          the create, services/owner_page_writes.py create_owner_product).
Does NOT: copy the fields of the form (they arrive in the create body, as she
          left them), or what belongs to the first product alone: a running
          sale or deal, a package stamp and its approval, a link to a sheet it
          came from, being hidden by the admin, «המוצר המוביל», «אזל».
Related:  frontend/lib/product-form.js (the same split, on the form's side).
History:  MEH-4467 (creation; Sapir 30/12/2026).
"""

from __future__ import annotations

from sqlalchemy.orm import Session

from app.models import Product
from app.models.catalog import ProductOptionLink, ProductVariant

COPIED_COLUMNS = (
    "group_id",
    "contains_alcohol",
    "is_low_carb",
    "is_orderable",
    "daily_limit",
    "lead_days",
    "min_order_qty",
    "order_qty_step",
    "pairs_with",
    "ships",
    "source_producer_id",
)


def copy_hidden_fields(source: Product, product: Product, sent: set[str]) -> None:
    """`sent`: what the request answered itself; that stays."""
    for column in COPIED_COLUMNS:
        if column not in sent:
            setattr(product, column, getattr(source, column))


def copy_options(db: Session, source: Product, product: Product) -> None:
    """The caller has flushed `product` (it has an id) and commits."""
    for v in source.variants:
        db.add(
            ProductVariant(
                product_id=product.id,
                name=v.name,
                price_agorot=v.price_agorot,
                cost_agorot=v.cost_agorot,
                daily_limit=v.daily_limit,
                position=v.position,
            )
        )
    for link in source.option_links:
        db.add(
            ProductOptionLink(
                product_id=product.id, group_id=link.group_id, position=link.position
            )
        )
