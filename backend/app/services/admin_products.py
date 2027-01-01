# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   admin_products
Purpose:  What the admin may do to one product of a page: find it, and add or remove it while no account owns the page.
Does NOT: hold a route; routers/admin_product_organize.py does.
Related:  backend/app/routers/admin_product_organize.py.
History:  Moved out of routers/admin_product_organize.py, unchanged, because other files use it too (MEH-4467).
"""

from uuid import UUID

from app.api_errors import api_error_detail
from app.limits import enforce_cap
from app.models import Producer, Product
from app.schemas.schemas import ProductCreate
from app.services.business_owner import has_owner
from app.services.owner_products import clear_featured, product_count
from app.services.producer_queries import get_producer_or_404
from fastapi import HTTPException
from sqlalchemy.orm import Session


def _scoped_product(
    db: Session, producer_id: UUID, product_id: UUID, *, published_only: bool = False
) -> Product:
    get_producer_or_404(db, producer_id)
    # IDOR: scoped to the business in the PATH — another business's product is a 404.
    q = db.query(Product).filter(
        Product.id == product_id, Product.producer_id == producer_id
    )
    if published_only:  # MEH-3926: a draft is the import's, not on any page
        q = q.filter(Product.is_draft.is_(False))
    product = q.first()
    if product is None:
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("product_not_found", "מוצר לא נמצא"),
        )
    return product


_OWNER_DECLARED_FLAGS = {
    "is_gluten_free",
    "is_vegan",
    "is_vegetarian",
    "is_lactose_free",
    "is_no_added_sugar",
    "is_low_carb",
    # MEH-2662: ingredients + allergens are the owner's declaration about her
    # food — same rule as the diet flags.
    "ingredients",
    "allergens",
    "may_contain",  # MEH-3439
    "storage_info",  # MEH-3444
    # MEH-3962: what a unit costs her is hers alone; an admin draft never sets it.
    "cost_materials_agorot",
    "cost_labour_agorot",
    "gluten_detail",  # MEH-3442
    "nuts_detail",  # MEH-3442
    # MEH-4254: the package stamp is the business's own submission, reviewed later.
    "packaging_supervisor",
    "packaging_stamp_url",
    "no_allergens",  # MEH-3445
}


_NOT_EDITABLE = "אפשר לערוך מוצרים מהאדמין רק בעמוד שעוד לא שויך לבעלת העסק"


# MEH-4286: where the admin may add, rename and delete products. A draft (the
# catalogue she receives with the claim link, MEH-2326), a live page
# (approved) and a hidden one (inactive: where the owner invite starts,
# OWNER_INVITABLE_STATUSES) — all only while NO account owns the page. Once a
# page has an owner, its products are hers (her dashboard). Not pending (she
# submitted it; the admin reviews, does not rewrite), not rejected.
_ADMIN_PRODUCT_STATUSES = frozenset({"draft", "approved", "inactive"})


def _admin_products_editable(db: Session, producer_id: UUID) -> Producer:
    # FOR UPDATE: a claim committing between the check and the write would
    # otherwise let the admin add a product to a page that is already hers.
    # claim_producer and the owner-invite accept (its conditional UPDATE on
    # this row) both wait on the same row lock, so they serialise with this.
    producer = (
        db.query(Producer).filter(Producer.id == producer_id).with_for_update().first()
    )
    if not producer:
        raise HTTPException(status_code=404, detail="בית העסק לא נמצא")
    if producer.status not in _ADMIN_PRODUCT_STATUSES or has_owner(db, producer.id):
        raise HTTPException(status_code=409, detail=_NOT_EDITABLE)
    return producer


def add_admin_product(
    db: Session, producer_id: UUID, data: ProductCreate, *, dry_run: bool = False
) -> Product:
    """Add one product to a page no account owns yet, and commit. The one
    insert for the admin's product: this route and the admin MCP tool
    (services/mcp_admin_draft_sections.py) both call it. `dry_run`: flushed and
    not committed; the caller rolls back (services/mcp_confirm_token.py)."""
    producer = _admin_products_editable(db, producer_id)
    enforce_cap(  # MEH-3022: the same cap the owner's create has
        product_count(db, producer.id),
        "products",
    )
    # The diet flags are a self-declared claim (.claude/rules/labels.md): the
    # owner asserts them, nobody at Mehamakor does. Dropped here, so a draft
    # product starts with none and she sets them herself once the page is hers.
    product = Product(
        producer_id=producer.id, **data.model_dump(exclude=_OWNER_DECLARED_FLAGS)
    )
    db.add(product)
    if dry_run:
        db.flush()
        return product
    db.commit()
    db.refresh(product)
    return product


def remove_admin_product(db: Session, producer_id: UUID, product_id: UUID) -> None:
    """Delete one product of a page no account owns yet, and commit. The one
    delete for the admin's product: this route and the admin MCP tool
    (services/mcp_admin_draft_sections.py) both call it."""
    _admin_products_editable(db, producer_id)
    product = _scoped_product(db, producer_id, product_id)
    # Same external-cleanup order as producer_me.delete_my_product (MEH-375):
    # capture the image before the delete, destroy it after the commit.
    old_image_url = product.image_url
    clear_featured(product.producer, product)
    db.delete(product)
    db.commit()
    if old_image_url:
        from app.cloudinary_utils import destroy_image

        destroy_image(
            old_image_url,  # type: ignore[arg-type]
            context="producer_claim.admin_delete_draft_product image",
            db=db,  # MEH-3247
        )
