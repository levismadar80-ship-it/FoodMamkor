"""
Module:   oauth (schemas)
Purpose:  The bodies our own consent page sends: the authorize request it read
          from its address (check and approve), and what the check answers.
Related:  app/routers/oauth.py · frontend/app/[locale]/oauth/authorize/
History:  owner MCP chunk A (03/12/2026, refs MEH-2109).

The token, register and revoke endpoints take the RFC wire formats
(form-encoded or raw JSON) and are parsed in the router, not here.
"""

from pydantic import BaseModel, ConfigDict, Field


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
