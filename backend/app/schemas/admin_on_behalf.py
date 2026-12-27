# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3873 PR)
"""
Module:   schemas/admin_on_behalf
Purpose:  Request bodies for an admin writing a business's events and
          experiences: the owner's own create/update shapes plus `owner_consent`,
          that the business agreed in writing (an event on an ownerless draft
          may leave it out, MEH-4181).
Does NOT: Store the consent anywhere. The route records it on the admin audit
          row (services/admin_audit.note, MEH-3306), which already holds who
          and when.
Related:  routers/admin_business_content.py, schemas/events.py EventCreate /
          EventUpdate, schemas/experiences.py ExperienceCreate / ExperienceUpdate.
History:  MEH-3873 (creation — Sapir 25/11: «בהסכמת בית העסק», option A on the
          card: a confirmation on every save, no standing consent column);
          MEH-4022 (site orders switched on for the business — Smadar 29/11,
          the same: a tick on every save, recorded on the audit row);
          MEH-4022 follow-up (14/12: the admin may save the business number
          the owner gave, only when none is saved);
          MEH-4181 (an event on an ownerless DRAFT may be saved without the
          tick — Sapir 02/12: the business approves page + event together at
          «פרסום העמוד». The route, not this schema, decides when it may be
          left out: routers/admin_business_content.py _check_event_consent).
"""

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.events import EventCreate, EventUpdate
from app.schemas.experiences import ExperienceCreate, ExperienceUpdate
from app.schemas.product_order_offer import OrderWindowOut, OrderWindowsIn
from app.schemas.product_orders import normalize_business_id

# DO NOT relax to `bool` — False would pass validation and the save would go
# through without the business's consent (MEH-3873).
OwnerConsent = Literal[True]


class _OwnerConsentMixin(BaseModel):
    owner_consent: OwnerConsent


def without_consent(data: BaseModel) -> dict[str, Any]:
    """The fields the caller actually sent, minus `owner_consent` — so the
    owner shape rebuilt from it keeps the same `model_fields_set` (an update
    applies only what was sent)."""
    sent = data.model_dump(exclude_unset=True, exclude={"owner_consent"})
    # Kept out of every dump, and the rebuilt shape needs them: `seen`
    # (MEH-3625) and `cancels_people` (a workshop's save).
    for name in ("seen", "cancels_people"):
        value = getattr(data, name, None)
        if value:
            sent[name] = value
    return sent


class _DraftableConsentMixin(BaseModel):
    # MEH-4181: may be left out ONLY for an ownerless draft, which the route
    # checks (it needs the database). False is still refused here.
    # DO NOT drop the route check — without it an event on a live business
    # would save with no consent at all.
    owner_consent: OwnerConsent | None = None


class AdminEventCreate(EventCreate, _DraftableConsentMixin):
    pass


class AdminEventUpdate(EventUpdate, _DraftableConsentMixin):
    pass


class AdminExperienceCreate(ExperienceCreate, _OwnerConsentMixin):
    pass


class AdminExperienceUpdate(ExperienceUpdate, _OwnerConsentMixin):
    pass


# ---------- MEH-4022: site orders switched on for the business ----------


class AdminOrdersOnBehalfIn(BaseModel):
    """The admin switches the business's site orders on or off for it.

    `week` replaces the whole week of hand-over windows when sent (the
    owner's own shape and checks, OrderWindowsIn); left out, the week stays.
    `open_priced_products` opens every product that has a price; a product
    without one cannot be ordered (product_order_offer.py ORDERABLE_NEEDS_PRICE)
    and stays closed."""

    model_config = ConfigDict(extra="forbid")

    enabled: bool
    owner_consent: OwnerConsent
    week: OrderWindowsIn | None = None
    open_priced_products: bool = False
    # The number the owner gave on the phone, when none is saved yet (14/12:
    # 5 of 34 live businesses took site orders; the owner-only number field kept
    # the panel from switching on anyone who had not opened her dashboard).
    # Written only when no number is saved — the owner's own stays hers.
    business_id_number: str | None = Field(None, max_length=20)

    @field_validator("business_id_number")
    @classmethod
    def _nine_digits(cls, value: str | None) -> str | None:
        return normalize_business_id(value)


class AdminOrdersOnBehalfOut(BaseModel):
    """What the admin panel shows: the switch, whether a business number is
    saved, the week, and how many products are priced / unpriced / open."""

    enabled: bool
    has_business_id_number: bool
    windows: list[OrderWindowOut]
    priced_products: int
    unpriced_products: int
    open_products: int
