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

import re
from typing import Annotated, Any, Literal

from pydantic import AfterValidator, BaseModel, Field

from app.services.sanitization import sanitize_text

# The body as printed: «בד״ץ קהילת חב״ד ליובאוויטש בת חפר» is 33 characters.
# Same cap as the AI reading of a stamp (kashrut_cert_reader, MEH-4238).
PACKAGING_SUPERVISOR_MAX = 120

# MEH-4254 (rule-5a finding): the line reads «על האריזה: בהשגחת {X}», so an X
# of «כשר למהדרין» would put the word on the page as our claim. Only the
# standalone word is refused: a body's own name may hold «כשרות» («ועד
# הכשרות») or «הכשר». DO NOT widen to a substring match — it would refuse real
# bodies' names.
_KOSHER_WORDS = frozenset({"כשר", "כשרה", "כשרים", "kosher"})
NO_KOSHER_WORD_DETAIL = 'כתבו רק את שם הגוף המשגיח כמו שמודפס, בלי המילה "כשר".'


def _no_kosher_word(value: str | None) -> str:
    if value is None:  # sanitize_text turns a blank name into None
        raise ValueError("כתבו את שם הגוף המשגיח כמו שמודפס על האריזה.")
    tokens = re.split(r"[^0-9a-z\u05d0-\u05ea]+", value.casefold())
    if any(t in _KOSHER_WORDS for t in tokens):
        raise ValueError(NO_KOSHER_WORD_DETAIL)
    return value


PackagingSupervisorField = Annotated[
    str,
    Field(max_length=PACKAGING_SUPERVISOR_MAX),
    AfterValidator(lambda v: sanitize_text(v, max_length=PACKAGING_SUPERVISOR_MAX)),
    AfterValidator(_no_kosher_word),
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


class AdminPackagingStampRejectIn(BaseModel):
    """The photo the admin looked at. A caller that sends none is not checked."""

    stamp_url: str | None = Field(None, max_length=2048)


class AdminPackagingStampApproveIn(BaseModel):
    """Approve exactly what admin reviewed: the photo and the product's name
    she saw (409 if the owner changed either meanwhile) and the body's name as it will be
    shown — the owner's, or her correction to match the print."""

    supervisor: PackagingSupervisorField = Field(min_length=1)
    stamp_url: str = Field(min_length=1, max_length=500)
    # Optional only for a page opened before MEH-4900: it gets the 409 that asks
    # for a reload, not a 422.
    product_name: str | None = Field(default=None, max_length=500)
