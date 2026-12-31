"""
Module:   clone_edits
Purpose:  The copied blocks of clone-baseline.txt where both copies mean the same thing get one
          owner: the order statuses, loading one workshop with its host, and the checks that
          two sign-up or listing forms share.
Touches:  the files below; writes app/schemas/shared_checks.py. Every old text must occur the
          stated number of times, else it stops before writing.
Run:      from backend/; then ruff F401 + format. Proof: OpenAPI identical, tests of both sides.
"""
import pathlib
import re
import sys

files = {}


def read(f):
    return files.setdefault(f, pathlib.Path(f).read_text("utf-8"))


def sub(f, old, new, n=1):
    s = read(f)
    if s.count(old) != n:
        sys.exit(f"STOP {f}: {s.count(old)} of {n}: {old[:70]!r}")
    files[f] = s.replace(old, new)


def add_import(f, line):
    s = read(f)
    at = [m.end() for m in re.finditer(r"^from app\.[\w.]+ import [^(\n]+\n", s, re.M)][0]
    files[f] = s[:at] + line + "\n" + s[at:]


# 1. the statuses of an order: the board's filter is the model's own list
STATUSES = '''    "pending",
    "confirmed",
    "change_proposed",
    "ready",
    "handed",
    "declined",
    "cancelled",
    "expired",
    "no_show",
'''
M, B = "app/models/product_orders.py", "app/routers/product_order_business.py"
sub(M, "PRODUCT_ORDER_STATUSES = (\n" + STATUSES + ")\n",
    "ProductOrderStatus = Literal[\n" + STATUSES + "]\nPRODUCT_ORDER_STATUSES: tuple[str, ...] = get_args(ProductOrderStatus)\n")
sub(B, "StatusFilter = Literal[\n" + STATUSES + "]\n", "")
sub(B, "StatusFilter", "ProductOrderStatus", read(B).count("StatusFilter"))
add_import(B, "from app.models.product_orders import ProductOrderStatus")

# 2. one workshop with its host and the host's business
LOAD = '''    ex = (
        db.query(Experience)
        .options(joinedload(Experience.host).joinedload(User.producer))
        .filter(Experience.id == experience_id)
        .first()
    )
'''
A, E, V = "app/routers/admin_experiences.py", "app/routers/experiences.py", "app/services/experience_views.py"
for f, n in ((A, 3), (E, read(E).count(LOAD))):
    sub(f, LOAD, "    ex = experience_with_host(db, experience_id)\n", n)
    add_import(f, "from app.services.experience_views import experience_with_host")
sub(V, "def _compute_spots_left(", '''def experience_with_host(db: Session, experience_id: UUID) -> Experience | None:
    """One workshop in any status, its host and the host's business loaded with it.
    Who may see it is the caller's check."""
    return (
        db.query(Experience)
        .options(joinedload(Experience.host).joinedload(User.producer))
        .filter(Experience.id == experience_id)
        .first()
    )


def _compute_spots_left(''')
sub(V, "from sqlalchemy.orm import object_session\n", "from sqlalchemy.orm import Session, joinedload, object_session\n")
sub(V, "from typing import Any\n", "from typing import Any\nfrom uuid import UUID\n")

# 3. the checks two forms share
pathlib.Path("app/schemas/shared_checks.py").write_text('''# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   shared_checks
Purpose:  Field checks that several request bodies share, one class each: the
          body inherits it and declares the fields.
Touches:  nothing.
Does NOT: declare a field, or hold the rule itself when schemas.py owns it.
Related:  app/schemas/schemas.py (the rules), events.py, experiences.py,
          producer.py, registration.py, owner_invite_existing.py.
History:  MEH-4467 (creation, from identical validators in those files).
"""

from typing import Any

from pydantic import BaseModel, field_validator

from app.schemas.schemas import (
    _image_url_validator,
    _normalize_contact_email,
    _normalize_instagram,
    _terms_must_be_accepted,
)


class CityAndPhotoChecks(BaseModel):
    """A new event or workshop. A city of spaces only is no city: no city filter
    would ever match it (MEH-2013). A malformed photo address is refused (MEH-1222)."""

    @field_validator("city", check_fields=False)
    @classmethod
    def _require_city(cls, v: str) -> str:
        stripped = (v or "").strip()
        if not stripped:
            raise ValueError("חובה לבחור עיר")
        return stripped

    @field_validator("image_url", check_fields=False)
    @classmethod
    def _validate_image_url(cls, v: str | None) -> str | None:
        return _image_url_validator(v)


class ContactChecks(BaseModel):
    """MEH-1608: an Instagram URL or @name becomes the bare handle (the page
    builds the link itself), and the contact email is tidied."""

    @field_validator("instagram", check_fields=False)
    @classmethod
    def _normalize_instagram_handle(cls, v: str | None) -> str | None:
        return _normalize_instagram(v)

    @field_validator("contact_email", mode="before", check_fields=False)
    @classmethod
    def _normalize_email(cls, v: Any) -> Any:
        return _normalize_contact_email(v)


class OwnerConsentChecks(BaseModel):
    """An owner who takes over a page signs the terms and the licensing declaration."""

    @field_validator("terms_accepted", check_fields=False)
    @classmethod
    def _terms_accepted_required(cls, v: bool) -> bool:
        return _terms_must_be_accepted(v)

    @field_validator("declaration_accepted", check_fields=False)
    @classmethod
    def _declaration_accepted_required(cls, v: bool) -> bool:
        if v is not True:
            raise ValueError("יש לאשר את הצהרת הרישוי כדי להמשיך")
        return v
''', "utf-8")
CITY = '''    @field_validator("city")
    @classmethod
    def _require_city(cls, v: str) -> str:
        stripped = (v or "").strip()
        if not stripped:
            raise ValueError("חובה לבחור עיר")
        return stripped

'''
PHOTO = '''    # MEH-1222: reject malformed image URLs at the write boundary.
    @field_validator("image_url")
    @classmethod
    def _validate_image_url(cls, v: str | None) -> str | None:
        return _image_url_validator(v)

'''
CONTACT = '''    # MEH-1608: URL/@ → bare handle (the renderer builds the link itself).
    @field_validator("instagram")
    @classmethod
    def _normalize_instagram_handle(cls, v: str | None) -> str | None:
        return _normalize_instagram(v)

    @field_validator("contact_email", mode="before")
    @classmethod
    def _normalize_email(cls, v: Any) -> Any:
        return _normalize_contact_email(v)

'''
CONSENT = '''    @field_validator("terms_accepted")
    @classmethod
    def _terms_accepted_required(cls, v: bool) -> bool:
        return _terms_must_be_accepted(v)

    @field_validator("declaration_accepted")
    @classmethod
    def _declaration_accepted_required(cls, v: bool) -> bool:
        if v is not True:
            raise ValueError("יש לאשר את הצהרת הרישוי כדי להמשיך")
        return v
'''
D = "app/schemas/"
sub(D + "events.py", '''    # MEH-2013: twin of ExperienceCreate._require_city — min_length=1 alone
    # accepts "   ", which is city-less by the only meaning that matters.
''' + CITY + PHOTO, "")
sub(D + "events.py", "class EventCreate(BaseModel):", "class EventCreate(CityAndPhotoChecks):")
s = read(D + "experiences.py")
at = s.index(CITY)
head = s[:at]
while head.rstrip(" ").endswith("\n") and head.rstrip().splitlines()[-1].strip().startswith("#"):
    head = head.rstrip()[: head.rstrip().rindex("\n") + 1]  # the comment above it, now in the class
rest = s[at + len(CITY):]
if not rest.startswith(PHOTO):
    sys.exit("STOP experiences.py: the photo check is not beside the city check")
files[D + "experiences.py"] = head + rest[len(PHOTO):]
sub(D + "experiences.py", "class ExperienceCreate(BaseModel):", "class ExperienceCreate(CityAndPhotoChecks):")
sub(D + "producer.py", CONTACT, "", 2)
sub(D + "producer.py", "class ProducerAdminCreate(PageDetailsMixin):", "class ProducerAdminCreate(ContactChecks, PageDetailsMixin):")
sub(D + "producer.py", "class ProducerUpdate(PageDetailsMixin, SeenMixin):", "class ProducerUpdate(ContactChecks, PageDetailsMixin, SeenMixin):")
sub(D + "registration.py", CONTACT, "")
sub(D + "registration.py", "class ProducerRegister(_StorableText):", "class ProducerRegister(ContactChecks, _StorableText):")
sub(D + "registration.py", "\n" + CONSENT, "")
sub(D + "registration.py", "class OwnerInviteAccept(BaseModel):", "class OwnerInviteAccept(OwnerConsentChecks):")
sub(D + "owner_invite_existing.py", "\n" + CONSENT, "")
sub(D + "owner_invite_existing.py", "class OwnerInviteExistingAccept(BaseModel):", "class OwnerInviteExistingAccept(OwnerConsentChecks):")
for f, name in (("events", "CityAndPhotoChecks"), ("experiences", "CityAndPhotoChecks"), ("producer", "ContactChecks"), ("registration", "ContactChecks, OwnerConsentChecks"), ("owner_invite_existing", "OwnerConsentChecks")):
    add_import(D + f + ".py", f"from app.schemas.shared_checks import {name}")
for f, s in files.items():
    pathlib.Path(f).write_text(s, "utf-8")
print(len(files), "files")
