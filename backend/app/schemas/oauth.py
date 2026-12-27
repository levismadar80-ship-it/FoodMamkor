"""
Module:   oauth (schemas)
Purpose:  The bodies our own consent page sends: the authorize request it read
          from its address (check and approve), and what the check answers.
Related:  app/routers/oauth.py · frontend/app/[locale]/oauth/authorize/
History:  owner MCP chunk A (03/12/2026, refs MEH-2109).

The token, register and revoke endpoints take the RFC wire formats
(form-encoded or raw JSON) and are parsed in the router, not here.
"""

import uuid
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, StrictBool, field_validator

from app.schemas.rescue import UtcDatetimeOut


class AuthorizeParams(BaseModel):
    # Unknown parameters are ignored, as RFC 6749 §3.1 asks.
    model_config = ConfigDict(extra="ignore")

    response_type: str | None = Field(default=None, max_length=20)
    client_id: str | None = Field(default=None, max_length=1024)
    redirect_uri: str | None = Field(default=None, max_length=512)
    state: str | None = Field(default=None, max_length=1024)
    code_challenge: str | None = Field(default=None, max_length=128)
    code_challenge_method: str | None = Field(default=None, max_length=10)
    scope: str | None = Field(default=None, max_length=200)
    resource: str | None = Field(default=None, max_length=512)


class PasskeyProof(BaseModel):
    """A fresh passkey assertion (ticket + credential from
    /oauth/authorize/passkey-options), asked when an admin approves a
    connection: the session alone or a password never connects one (admin
    MCP, Fable reviews 10/12)."""

    ticket: str = Field(max_length=2048)
    credential: dict[str, Any]

    @field_validator("credential")
    @classmethod
    def _small(cls, v: dict[str, Any]) -> dict[str, Any]:
        if len(v) > 12:
            raise ValueError("credential too large")
        return v


class AuthorizeApproveIn(AuthorizeParams):
    """The approve body: the authorize request, plus the passkey proof that an
    admin connection needs (ignored for owner and customer connections)."""

    passkey: PasskeyProof | None = None
    # The unticked line of the consent page: this app may see customer
    # details. Ignored for customer and admin connections, which have none.
    customer_details: StrictBool = False


class AuthorizeCheckOut(BaseModel):
    """ok → show the consent; otherwise either redirect_to (back to the app
    with an error) or neither (show our own error)."""

    ok: bool
    client_name: str | None = None
    client_host: str | None = None
    scopes: list[str] = []
    # MEH-2109 step 2b: "owner" (her business) or "customer" (her orders);
    # the page words the consent for each.
    audience: str = "owner"
    redirect_to: str | None = None


class AuthorizeDecisionOut(BaseModel):
    redirect_to: str


class ConnectionOut(BaseModel):
    """MEH-2109 (08/12): one AI app connected to her account, as her
    settings page lists it. No token, hash, client id or redirect."""

    id: uuid.UUID
    app_name: str
    # "owner" (manages her business) or "customer" (searches and orders).
    audience: str
    business_name: str | None = None
    # The columns hold naive UTC; UtcDatetimeOut adds the zone so the
    # browser does not read them as Israel time (MEH-2679, rescue.py).
    created_at: UtcDatetimeOut
    last_used_at: UtcDatetimeOut | None = None
    # Whether this app sees customer details; None when it is not an owner
    # connection, which has no such switch.
    customer_details: bool | None = None


class ConnectionUpdateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    customer_details: StrictBool
