"""
Module:   packaging_stamp
Purpose:  The kashrut stamp printed on a packed product's package (MEH-4254):
          the owner's input fields, the public read shape («על האריזה: בהשגחת
          X», only once admin approved it) and the owner's read shape.
Does NOT: decide the review status (services/packaging_stamp.py) or carry the
          business's kashrut badge (producers.kashrut_badges, ADR-022). Nothing
          here ever says «כשר».
Related:  backend/app/models/catalog.py (Product.packaging_*) ·
          backend/app/schemas/catalog.py (ProductCreate / ProductUpdate / ProductOut).
History:  MEH-4254 (creation).
"""

from typing import Annotated, Any, Literal

from pydantic import AfterValidator, BaseModel, Field

from app.services.sanitization import sanitize_text

# The body as printed: «בד״ץ קהילת חב״ד ליובאוויטש בת חפר» is 33 characters.
# Same cap as the AI reading of a stamp (kashrut_cert_reader, MEH-4238).
PACKAGING_SUPERVISOR_MAX = 120

PackagingSupervisorField = Annotated[
    str,
    Field(max_length=PACKAGING_SUPERVISOR_MAX),
    AfterValidator(lambda v: sanitize_text(v, max_length=PACKAGING_SUPERVISOR_MAX)),
]

PackagingStampStatus = Literal["pending", "approved", "rejected"]


class PackagingStampOut(BaseModel):
    """What a visitor sees: the body as printed and the stamp photo."""

    supervisor: str
    stamp_url: str


def public_packaging_stamp(product: Any) -> PackagingStampOut | None:
    """The approved stamp of a product row, or None.

    DO NOT relax the 'approved' check — an unreviewed supervisor name is an
    unverified kashrut claim (MEH-4254; חוק איסור הונאה בכשרות ס׳ 4(א)).
    """
    supervisor = getattr(product, "packaging_supervisor", None)
    stamp_url = getattr(product, "packaging_stamp_url", None)
    if getattr(product, "packaging_stamp_status", None) != "approved":
        return None
    if not supervisor or not stamp_url:
        return None
    return PackagingStampOut(supervisor=supervisor, stamp_url=stamp_url)


class AdminPackagingStampRow(BaseModel):
    """One product stamp in the admin review list (/admin/kashrut)."""

    product_id: str
    product_name: str
    producer_id: str
    producer_name: str
    supervisor: str
    stamp_url: str
    status: PackagingStampStatus


class AdminPackagingStampApproveIn(BaseModel):
    """Approve, optionally fixing the body's name to read as printed (e.g.
    from the AI reading of the photo)."""

    supervisor: PackagingSupervisorField | None = None
