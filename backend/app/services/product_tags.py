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


def sync_owner_tags(
    product: Product, owner_id: UUID, before: dict[str, bool] | None = None
) -> None:
    """Bring the rows in step with the product's ticks after her save.

    `before` is each tag column's value before the save (None on create: all
    were unticked). A tag she ticked in this save becomes an owner row; an
    unticked one loses its row; a tick she did not change keeps its row as it
    is. A tick she did not change that has no row (a save that old code served
    after the backfill, or a seed) gets an `unknown` row: saving the product
    name is not a declaration about a box she did not touch."""
    current = {t.code: t for t in product.tags}
    for tag in DIET_TAGS:
        ticked = bool(getattr(product, tag.column))
        was_ticked = bool((before or {}).get(tag.column, False))
        row = current.get(tag.code)
        if ticked and row is None:
            declared = not was_ticked
            product.tags.append(
                ProductTag(
                    code=tag.code,
                    source="owner" if declared else "unknown",
                    confirmed_by=owner_id if declared else None,
                    confirmed_at=utc_now() if declared else None,
                )
            )
        elif not ticked and row is not None:
            product.tags.remove(row)


def tag_columns(product: Product) -> dict[str, bool]:
    """The tag columns as they stand — taken before a save, for `before`."""
    return {t.column: bool(getattr(product, t.column)) for t in DIET_TAGS}
