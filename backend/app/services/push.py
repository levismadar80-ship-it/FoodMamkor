"""MEH-54: Web Push notification sender (VAPID-based).

Fail-open: if VAPID keys are not configured, send() is a no-op.
This follows the same pattern as the AI fail-open rule in CLAUDE.md.
"""

from __future__ import annotations

import json
import logging
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    import requests

log = logging.getLogger(__name__)

# MEH-4650: what one send came to. Callers that only fire and forget (the
# favorite alerts) ignore it; the order push deletes a PUSH_GONE browser.
PUSH_SENT = "sent"
PUSH_SKIPPED = "skipped"  # not configured, or not production
PUSH_GONE = "gone"  # the push service says the subscription no longer exists
PUSH_FAILED = "failed"
# RFC 8030 §6.2 / the push services: 404 and 410 mean unsubscribed or expired.
_GONE_STATUSES = (404, 410)


# MEH-4443: one browser push service request; a slow one is skipped.
PUSH_TIMEOUT_S = 10


def _no_redirect_session() -> requests.Session:
    """A requests session that refuses to follow a redirect, so a push
    service host can never bounce the POST to another address (SSRF)."""
    import requests

    session = requests.Session()
    session.max_redirects = 0
    return session


def send_push_notification(  # noqa: PLR0913 — keyword-only options
    subscription: dict[str, Any],
    *,
    title: str,
    body: str,
    url: str = "/",
    ttl: int = 0,
    timeout: float | None = PUSH_TIMEOUT_S,
    app_badge: int | None = None,
) -> str:
    """Send a single Web Push notification to one subscription endpoint.

    Args:
        subscription: Web Push subscription JSON from the browser
                      ({endpoint, keys: {p256dh, auth}}).
        title: Notification title (Hebrew OK).
        body: Notification body text.
        url: URL to open when the notification is clicked.
        ttl: seconds the push service keeps it for a device that is offline
             (0 = deliver now or drop, pywebpush's default).
        timeout: seconds to wait for the push service (None = no limit).
        app_badge: the number public/sw.js puts on the installed app's icon
                   (0 takes it off). None = the icon is left as it is.

    Returns one of PUSH_SENT / PUSH_SKIPPED / PUSH_GONE / PUSH_FAILED. Never
    raises.
    """
    from app.config import settings

    if not settings.vapid_private_key or not settings.vapid_public_key:
        log.debug("[push] push notifications disabled — VAPID keys not set")
        return PUSH_SKIPPED

    # MEH-3402: push only from production — a subscription is a browser, not
    # a staff member, and a restored production backup carries real ones.
    from app.services.outbound_guard import push_allowed

    if not push_allowed():
        log.info("[push] NOT SENT outside production")
        return PUSH_SKIPPED

    # A stored subscription may predate the endpoint check on input: never
    # POST to a host that is not a browser's push service (SSRF).
    from app.services.push_endpoint import is_push_service

    if not is_push_service((subscription or {}).get("endpoint")):
        log.warning("[push] NOT SENT: endpoint is not a push service")
        return PUSH_FAILED

    from app.services.latin_prefix import hyphen_before_latin

    message: dict[str, Any] = {
        "title": hyphen_before_latin(title),
        "body": hyphen_before_latin(body),
        "url": url,
    }
    if app_badge is not None:
        message["app_badge"] = app_badge

    try:
        from pywebpush import webpush, WebPushException  # noqa: F401

        webpush(
            subscription_info=subscription,
            data=json.dumps(message),
            vapid_private_key=settings.vapid_private_key,
            vapid_claims={"sub": settings.vapid_subject},
            ttl=ttl,
            timeout=timeout,
            requests_session=_no_redirect_session(),
        )
    except Exception as exc:
        status = getattr(getattr(exc, "response", None), "status_code", None)
        if status in _GONE_STATUSES:
            log.info("[push] subscription gone (%s)", status)
            return PUSH_GONE
        # Exception text may contain the browser's endpoint or a provider body.
        log.warning(
            "push notification failed (non-fatal), HTTP status=%s",
            status if isinstance(status, int) else "unknown",
        )
        return PUSH_FAILED
    return PUSH_SENT
