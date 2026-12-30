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
          came from, «המוצר המוביל», «אזל»; or what she could not take off
          the copy: «מבית X» (an admin sets it) and «דל פחמימות» (withdrawn).
Related:  frontend/lib/product-form.js (the same split, on the form's side).
History:  MEH-4467 (creation; Sapir 30/12/2026).
"""

from __future__ import annotations

from uuid import UUID

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.models import Product, User
from app.models.catalog import ProductOptionLink, ProductVariant
from app.services.owner_products import own_product_or_404
from app.services.product_organize import PRODUCT_NOT_FOUND_DETAIL

COPIED_COLUMNS = (
    "group_id",
    "price_range",
    "contains_alcohol",
    "is_orderable",
    "lead_days",
    "pairs_with",
    "ships",
)
# Checked together (product_daily_stock.refuse_quantity_rule), so copied together.
QUANTITY_RULE = ("min_order_qty", "order_qty_step", "daily_limit")


def copy_source(db: Session, user: User, product_id: UUID) -> Product:
    """Her product to start from, or 404. One the admin hid is not a way back
    onto the page."""
    source = own_product_or_404(db, user.producer_id, product_id)  # type: ignore[arg-type]
    if source.hidden_by_admin_at is not None:
        raise HTTPException(status_code=404, detail=PRODUCT_NOT_FOUND_DETAIL)
    return source


def copy_hidden_fields(source: Product, product: Product, sent: set[str]) -> None:
    """`sent`: what the request answered itself; that stays."""
    rule = () if sent & set(QUANTITY_RULE) else QUANTITY_RULE
    for column in (*COPIED_COLUMNS, *rule):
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
