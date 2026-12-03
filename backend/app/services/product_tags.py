"""
Module:   product_tags
Purpose:  Keep `product_tags` in step with a product's diet ticks when the
          business saves her product (MEH-4237 §6, part A dual-write).
Touches:  product_tags (adds / deletes rows; the caller commits).
Does NOT: Read tags for the site (part A has no reader), or write as the team —
          the admin draft route drops diet ticks (routers/producer_claim.py).
History:  MEH-4237 (creation).
"""

from uuid import UUID

from app.diet_tags import DIET_TAGS
from app.models.catalog import Product, ProductTag
from app.utils.clock import utc_now


def sync_owner_tags(product: Product, owner_id: UUID) -> None:
    """A newly ticked tag becomes an owner row; an unticked one loses its
    row. A tag left ticked keeps its row as it is — saving the product name
    is not a fresh declaration about a box she did not touch."""
    current = {t.code: t for t in product.tags}
    for tag in DIET_TAGS:
        ticked = bool(getattr(product, tag.column))
        row = current.get(tag.code)
        if ticked and row is None:
            product.tags.append(
                ProductTag(
                    code=tag.code,
                    source="owner",
                    confirmed_by=owner_id,
                    confirmed_at=utc_now(),
                )
            )
        elif not ticked and row is not None:
            product.tags.remove(row)
