"""
Module:   business_push
Purpose:  MEH-4650 — the shape of a browser's Web Push subscription as the
          owner's orders page sends it (PushSubscription.toJSON()).
Touches:  No side effects. Pure Pydantic.
Does NOT: check that the push service exists or answers: a dead subscription
          is found when a push returns 404/410 (services/business_push.py).
Related:  app/routers/business_push.py, frontend/lib/push.js (subscribeToPush)
History:  MEH-4650 (creation, 17/12/2026)
"""

from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

# The server POSTs every new order to the endpoint: only a browser's push
# service, never a host an owner chose (SSRF). One check, shared with the
# favourite alerts.
from app.services.push_endpoint import is_push_service

# Push service URLs run ~150–500 characters (FCM, Mozilla, Apple, WNS).
ENDPOINT_MAX = 2048
# base64url of a 65-byte P-256 key is 87 characters; auth is 16 bytes → 22.
_B64URL = r"^[A-Za-z0-9_-]+={0,2}$"


class PushKeys(BaseModel):
    model_config = ConfigDict(extra="forbid")

    p256dh: str = Field(..., min_length=16, max_length=200, pattern=_B64URL)
    auth: str = Field(..., min_length=8, max_length=100, pattern=_B64URL)


class PushEndpoint(BaseModel):
    """Which browser: the body of DELETE."""

    model_config = ConfigDict(extra="forbid")

    endpoint: str = Field(
        ..., min_length=12, max_length=ENDPOINT_MAX, pattern=r"^https://\S+$"
    )

    @field_validator("endpoint")
    @classmethod
    def _a_push_service(cls, value: str) -> str:
        if not is_push_service(value):
            # The 422 handler supplies the approved generic invalid-details copy.
            raise ValueError("invalid push service endpoint")
        return value


class PushSignOut(PushEndpoint):
    """The body of /sign-out: which browser, and which account is leaving it
    (absent when the site never learned who she is)."""

    account_id: UUID | None = None


class LogoutAllIn(BaseModel):
    """The optional body of /auth/logout-all-devices: this browser's push
    address, so its order notifications stay on while every other device's end."""

    model_config = ConfigDict(extra="forbid")

    keep_endpoint: str | None = Field(None, max_length=ENDPOINT_MAX)


class PushSubscriptionIn(PushEndpoint):
    """The browser's subscription. `expirationTime` comes with toJSON() and
    is not kept (the push services send null, and a 410 says when it ends)."""

    keys: PushKeys
    expirationTime: int | None = None  # noqa: N815 — the browser's own key


class PushStatusOut(BaseModel):
    subscribed: bool
