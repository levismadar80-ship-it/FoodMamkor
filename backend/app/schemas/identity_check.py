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

import re

from pydantic import BaseModel, EmailStr, Field, field_validator

# MEH-4096: a person's name, as typed in Hebrew or English.
_NAME_RE = re.compile(r"[א-תa-zA-Z \-'\"׳״]+")
_LETTER_RE = re.compile(r"[א-תa-zA-Z]")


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
    def _name_is_a_name(cls, v: str) -> str:
        """Letters, spaces and the marks a name carries, at least 2 letters
        (MEH-555). The name goes into a branded email to a stranger, whose
        HTML turns any URL into a link: no `:`, `/`, `.`, `@` or digits, so
        it cannot carry one (rule-5a review, 01/12)."""
        v = " ".join(v.split())
        if not _NAME_RE.fullmatch(v) or len(_LETTER_RE.findall(v)) < 2:
            raise ValueError("name must be letters only")
        return v


class AccessRequestOut(BaseModel):
    """True also for a repeat inside the week, so the answer cannot be used
    to learn who has already asked. Never carries the owner's address."""

    sent: bool
