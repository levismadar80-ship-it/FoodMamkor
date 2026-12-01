"""
Module:   identity_check (schemas)
Purpose:  Body and answer of POST /producer-identity-check — the sign-up form
          asks whether the business being registered already has a page
          (MEH-3884).
Does NOT: carry a business name, id, status or full email: the answer says
          only that a page exists and, when it has an account, a masked email.
Related:  app/routers/producer_identity_check.py · services/business_identity.py
History:  MEH-3884 (creation) · MEH-4096 (AccessRequestIn / Out)
"""

from pydantic import BaseModel, EmailStr, Field, field_validator


class IdentityCheckIn(BaseModel):
    """What the form has typed so far. A signed-in user's own account email
    and phone are added by the server; nothing else is read from the body."""

    phone: str | None = Field(default=None, max_length=40)


class IdentityCheckMatch(BaseModel):
    """`owner_email` is masked (`o***@farmerim.com`); None = a page with no account."""

    owner_email: str | None


class IdentityCheckOut(BaseModel):
    match: IdentityCheckMatch | None


class AccessRequestIn(BaseModel):
    """MEH-4096: «בקשת גישה». The phone finds the page again on the server
    (the same match the warning showed); there is no business id to send."""

    phone: str | None = Field(default=None, max_length=40)
    name: str = Field(min_length=1, max_length=80)
    email: EmailStr = Field(max_length=254)

    @field_validator("name")
    @classmethod
    def _name_has_text(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("name is empty")
        return v


class AccessRequestOut(BaseModel):
    """True also for a repeat inside the week, so the answer cannot be used
    to learn who has already asked. Never carries the owner's address."""

    sent: bool
