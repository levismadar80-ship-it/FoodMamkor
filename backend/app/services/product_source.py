# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3977 PR)
"""
Module:   product_source
Purpose:  «מתוצרת» — what a product's page may say about the business that
          makes it: that business's name and slug, only while it is a live
          business (approved, not an organizer, not a test row).
Touches:  products.source_producer_id (set_product_source).
Does NOT: find candidate sources (the admin picker reads GET /search; the
          nightly scan is a separate job), or render anything.
Related:  services/producer_listing.py:166 (is_business_row, the live rule);
          routers/admin_product_organize.py (the admin route).
History:  MEH-3977 (creation, Sapir 03/12/2026: Pri Teva's eggs come from
          Ilan Halulan).
"""

from typing import Any
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.models import Producer, Product
from app.services.producer_listing import is_business_row


def public_source(source: Any) -> dict[str, str] | None:
    """The link the page shows, or None. A hidden, pending or deleted source
    shows nothing rather than a dead link; the stored id stays, so the link
    comes back when the source is live again."""
    if source is None or not is_business_row(source) or not source.slug:
        return None
    return {"name": str(source.name), "slug": str(source.slug)}


def set_product_source(db: Session, product: Product, source_id: UUID | None) -> None:
    """Set or clear the source. The source must be a live business with a
    page (a slug: public_source links nothing without one) and not the
    product's own business (a business is never its own «מתוצרת»)."""
    if source_id is None:
        product.source_producer_id = None  # type: ignore[assignment]
        return
    if source_id == product.producer_id:
        raise HTTPException(
            status_code=422,
            detail=api_error_detail("product_source_self", "המוצר כבר של בית העסק הזה"),
        )
    source = db.query(Producer).filter(Producer.id == source_id).first()
    if source is None or not is_business_row(source) or not source.slug:
        raise HTTPException(
            status_code=422,
            detail=api_error_detail(
                "product_source_not_live", "בית העסק שבחרתם לא מופיע באתר"
            ),
        )
    product.source_producer_id = source_id  # type: ignore[assignment]
