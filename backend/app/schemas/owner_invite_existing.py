"""
Module:   owner_invite_existing
Purpose:  Request bodies for accepting an owner invite on an account that
          already exists (MEH-3256, grill retro D8).
Does NOT: carry an email or a password — the signed-in account supplies the
          address, and its password is not touched (the stronger-model review
          rejected a password field on the invite page).
Related:  backend/app/schemas/schemas.py OwnerInviteAccept (the new-account
          sibling) · backend/app/routers/producer_owner_invite_existing.py
History:  MEH-3256 (creation); MEH-3675 (`google_id_token` in place of the
          code, for a fresh Google sign-in).
"""

from typing import Any

from pydantic import BaseModel, Field, field_validator

from app.schemas.schemas import _terms_must_be_accepted


class OwnerInviteExistingCodeRequest(BaseModel):
    token: str = Field(min_length=1, max_length=512)


class OwnerInviteExistingAccept(BaseModel):
    token: str = Field(min_length=1, max_length=512)
    # MEH-3675: one of the two. `code` is the email code; `google_id_token`
    # is a fresh Google sign-in of this same account, which replaces it.
    # Neither present → the router's «צריך לבקש קוד» 422, as before.
    code: str | None = Field(default=None, min_length=1, max_length=12)
    google_id_token: str | None = Field(default=None, min_length=1, max_length=4096)
    # Both consents are hers to sign here too: the ToS again (the current
    # version), and the licensing declaration for THIS business.
    terms_accepted: bool
    declaration_accepted: bool
    # MEH-3137: required only when a grower category needs the line.
    farmer_declaration_accepted: bool = False
    # MEH-4821: the optional box for posts about the business.
    social_consent: bool = False

    @field_validator("code", mode="before")
    @classmethod
    def _strip_code(cls, v: Any) -> Any:
        return v.replace(" ", "").strip() if isinstance(v, str) else v

    @field_validator("terms_accepted")
    @classmethod
    def _terms_accepted_required(cls, v: bool) -> bool:
        return _terms_must_be_accepted(v)

    @field_validator("declaration_accepted")
    @classmethod
    def _declaration_accepted_required(cls, v: bool) -> bool:
        if v is not True:
            raise ValueError("יש לאשר את הצהרת הרישוי כדי להמשיך")
        return v
