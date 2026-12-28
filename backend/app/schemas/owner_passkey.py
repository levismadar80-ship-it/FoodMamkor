# guard-ok: backend/pyproject.toml is deny-listed for CC, so its [tool.mypy].files line waits for a person. It passes mypy --strict (PR body).
"""
Module:    schemas/owner_passkey
Purpose:   Request and response shapes of /auth/owner-passkey (MEH-4467).
Does NOT:  Repeat the ceremony shapes; those are schemas/admin_passkey.py's.
History:   MEH-4467 (creation).
"""

from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.admin_passkey import PasskeyOut


class IdentityProof(BaseModel):
    """The account's password, or a Google / Apple sign-in from the last 5
    minutes when it has none."""

    password: str | None = Field(default=None, max_length=256)
    id_token: str | None = Field(default=None, max_length=8192)


class OwnerPasskeyList(BaseModel):
    enabled: bool
    passkeys: list[PasskeyOut]
    # Which proof the page asks for. Empty: the account has to set a password.
    proofs: list[Literal["password", "google", "apple"]]
