"""
Module:   identity_check (schemas)
Purpose:  Body and answer of POST /producer-identity-check — the sign-up form
          asks whether the business being registered already has a page
          (MEH-3884).
Does NOT: carry a business name, id, status or full email: the answer says
          only that a page exists and, when it has an account, a masked email.
Related:  app/routers/producer_identity_check.py · services/business_identity.py
History:  MEH-3884 (creation) · MEH-4096 (AccessRequestIn / Out) ·
          MEH-4590 (OwnershipRequestIn, the same person without the phone)
"""

import unicodedata

from typing import Literal

from pydantic import BaseModel, EmailStr, Field, field_validator

# Letters in any script: «Наташа» and «ليلى» are names; "12345", "???" and a run
# of tatweel are not (MEH-4467: a buyer who wrote her name in Russian read
# «צריך למלא שם»). Not Lm: it holds tatweel and other signs that only look like
# letters. frontend/lib/manual-free-lines.js counts the same way.
_LETTER_CATEGORIES = frozenset({"Lu", "Ll", "Lt", "Lo"})

# MEH-4096: what a person's name carries besides letters and their marks. The
# ways a phone and a pasted name write ' " and - are here too (MEH-4467).
_NAME_SIGNS = frozenset(" -'\"׳״’‘”“־–")


def is_letter(char: str) -> bool:
    return unicodedata.category(char) in _LETTER_CATEGORIES


def count_letters(text: str) -> int:
    """How many letters a name or a note holds; how many are enough is the
    caller's to say."""
    return sum(map(is_letter, text))


def _in_a_name(char: str) -> bool:
    return char in _NAME_SIGNS or is_letter(char) or unicodedata.category(char) == "Mn"


class IdentityCheckIn(BaseModel):
    """What the form has typed so far. A signed-in user's own account email
    and phone are added by the server; nothing else is read from the body."""

    phone: str | None = Field(default=None, max_length=40)


class IdentityCheckMatch(BaseModel):
    """`owner_email` is masked (`o***@farmerim.com`); None = a page with no account."""

    owner_email: str | None


class IdentityCheckOut(BaseModel):
    match: IdentityCheckMatch | None


class _NamedIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)

    @field_validator("name")
    @classmethod
    def _name_is_a_name(cls, v: str) -> str:
        """Letters of any script, spaces and the marks a name carries, at least 2 letters
        (MEH-555). The name goes into a branded email to a stranger, whose
        HTML turns any URL into a link: no `:`, `/`, `.`, `@` or digits, so
        it cannot carry one (rule-5a review, 01/12)."""
        v = " ".join(v.split())
        if not all(map(_in_a_name, v)) or count_letters(v) < 2:
            raise ValueError("name must be letters only")
        return v


class OwnershipRequestIn(_NamedIn):
    """MEH-4590: who asks for the shop, from the business page itself. The
    business is in the path; the answer goes to its saved contact."""

    email: EmailStr = Field(max_length=254)


class OwnershipCodeIn(_NamedIn):
    """MEH-4590: the code that reached the phone saved on the shop, and the
    name for the account about to be opened."""

    code: str = Field(min_length=6, max_length=6, pattern=r"^[0-9]{6}$")


class AccessRequestIn(OwnershipRequestIn):
    """MEH-4096: «בקשת גישה». The phone finds the page again on the server
    (the same match the warning showed); there is no business id to send."""

    phone: str | None = Field(default=None, max_length=40)


class AccessRequestOut(BaseModel):
    """True also for a repeat inside the week, so the answer cannot be used
    to learn who has already asked. Never carries the owner's address."""

    sent: bool


class OwnershipRequestOut(AccessRequestOut):
    """MEH-4590. `next` is what the window shows: "code" (we sent one to the
    saved phone), "link" (we sent one to the saved email) or None (a person
    will handle it). Never which phone or email."""

    next: Literal["code", "link"] | None = None


class OwnershipCodeOut(BaseModel):
    """The owner-invite token, for the page that opens the account."""

    token: str
