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


# MEH-4443: one browser push service request; a slow one is skipped.
PUSH_TIMEOUT_S = 10


def _no_redirect_session() -> requests.Session:
    """A requests session that refuses to follow a redirect, so a push
    service host can never bounce the POST to another address (SSRF)."""
    import requests

    session = requests.Session()
    session.max_redirects = 0
    return session


def send_push_notification(
    subscription: dict[str, Any], *, title: str, body: str, url: str = "/"
) -> None:
    """Send a single Web Push notification to one subscription endpoint.

    Args:
        subscription: Web Push subscription JSON from the browser
                      ({endpoint, keys: {p256dh, auth}}).
        title: Notification title (Hebrew OK).
        body: Notification body text.
        url: URL to open when the notification is clicked.
    """
    from app.config import settings

    if not settings.vapid_private_key or not settings.vapid_public_key:
        log.debug("[push] push notifications disabled — VAPID keys not set")
        return

    # MEH-3402: push only from production — a subscription is a browser, not
    # a staff member, and a restored production backup carries real ones.
    from app.services.outbound_guard import push_allowed

    if not push_allowed():
        log.info("[push] NOT SENT outside production")
        return

    # A stored subscription may predate the endpoint check on input: never
    # POST to a host that is not a browser's push service (SSRF).
    from app.services.push_endpoint import is_push_service

    if not is_push_service((subscription or {}).get("endpoint")):
        log.warning("[push] NOT SENT: endpoint is not a push service")
        return

    try:
        from pywebpush import webpush, WebPushException  # noqa: F401

        webpush(
            subscription_info=subscription,
            data=json.dumps({"title": title, "body": body, "url": url}),
            vapid_private_key=settings.vapid_private_key,
            vapid_claims={"sub": settings.vapid_subject},
            # MEH-4443: pywebpush passes timeout=None to requests (no limit),
            # and fire_alerts sends while its DB transaction is open.
            timeout=PUSH_TIMEOUT_S,
            requests_session=_no_redirect_session(),
        )
    except Exception as exc:
        log.warning("push notification failed (non-fatal): %s", exc)
