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

from urllib.parse import urlsplit

from pydantic import BaseModel, ConfigDict, Field, field_validator

# Push service URLs run ~150–500 characters (FCM, Mozilla, Apple, WNS).
ENDPOINT_MAX = 2048
# base64url of a 65-byte P-256 key is 87 characters; auth is 16 bytes → 22.
_B64URL = r"^[A-Za-z0-9_-]+={0,2}$"

# The server POSTs every new order to the endpoint, so it must be a browser's
# push service and never a host an owner chose (SSRF: a cloud metadata address,
# a *.railway.internal service). Chrome, Edge-on-Chromium, Opera and Samsung
# use FCM; Firefox Mozilla's autopush; Safari Apple's; old Edge WNS.
PUSH_HOSTS = (
    "fcm.googleapis.com",
    "updates.push.services.mozilla.com",
    "web.push.apple.com",
)
PUSH_HOST_SUFFIXES = (".push.apple.com", ".notify.windows.com")


def is_push_service(url: str) -> bool:
    """True only for https://<a known push service host>/… with no user part
    and no port other than 443."""
    try:
        parts = urlsplit(url)
        port = parts.port
    except ValueError:
        return False
    host = (parts.hostname or "").lower()
    if parts.scheme != "https" or parts.username or parts.password:
        return False
    if port not in (None, 443):
        return False
    return host in PUSH_HOSTS or host.endswith(PUSH_HOST_SUFFIXES)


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
            raise ValueError("כתובת ההתראות לא שייכת לשירות התראות של דפדפן")
        return value


class PushSubscriptionIn(PushEndpoint):
    """The browser's subscription. `expirationTime` comes with toJSON() and
    is not kept (the push services send null, and a 410 says when it ends)."""

    keys: PushKeys
    expirationTime: int | None = None  # noqa: N815 — the browser's own key


class PushStatusOut(BaseModel):
    subscribed: bool
