"""
Module:   packaging_stamp
Purpose:  The review status of a product's package stamp (MEH-4254): any owner
          change to the body name, the stamp photo or the product's name sends it back to
          'pending', so nothing an admin did not see is ever public.
Touches:  products.packaging_supervisor / packaging_stamp_url /
          packaging_stamp_status.
Does NOT: approve or reject — only admin does that (routers/admin_product_stamps.py).
          Does not touch the business's kashrut badge (ADR-022).
Related:  backend/app/schemas/packaging_stamp.py (public_packaging_stamp) ·
          backend/app/routers/producer_me.py (create_my_product, update_my_product).
History:  MEH-4254 (creation).
"""

from typing import Any

StampSnapshot = tuple[Any, Any, Any]


def stamp_snapshot(product: Any) -> StampSnapshot:
    """The stamp fields as stored, taken BEFORE an owner write (None for a new row)."""
    if product is None:
        return (None, None, None)
    return (product.packaging_supervisor, product.packaging_stamp_url, product.name)


def stamp_changed(product: Any, before: StampSnapshot) -> bool:
    """The body name or the photo is not the one stored before the write."""
    return stamp_snapshot(product)[:2] != before[:2]


def refresh_stamp_status(product: Any, before: StampSnapshot) -> None:
    """Set the review status after an owner write, given the pre-write snapshot.

    Unchanged stamp → the status stays (an approved stamp survives a price
    edit). Changed and both filled → 'pending' (a new review). Changed and
    anything missing → NULL (nothing submitted). The owner never sets it.
    A new product name takes an approved stamp back to 'pending' too: the
    admin approved it for the product she saw.
    """
    after = stamp_snapshot(product)
    if stamp_changed(product, before):
        product.packaging_stamp_status = "pending" if all(after[:2]) else None
    elif after != before and product.packaging_stamp_status == "approved":
        product.packaging_stamp_status = "pending"
