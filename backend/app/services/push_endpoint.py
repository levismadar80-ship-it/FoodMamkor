"""
Module:   push_endpoint
Purpose:  Which Web Push endpoints the server may POST to. A subscription's
          endpoint comes from a browser, so a request can send any URL; the
          server must only ever call a browser's push service, never a host
          the sender chose (SSRF: a cloud metadata address, *.railway.internal).
Touches:  No side effects. Pure function.
Related:  services/push.py (checked before every send), schemas/site.py
          (AlertPrefsIn), schemas/business_push.py (MEH-4650)
History:  MEH-4650 follow-up (creation, 17/12/2026)
"""

from urllib.parse import urlsplit

# Chrome, Edge-on-Chromium, Opera and Samsung use FCM; Firefox Mozilla's
# autopush; Safari Apple's; old Edge WNS.
PUSH_HOSTS = (
    "fcm.googleapis.com",
    "updates.push.services.mozilla.com",
    "web.push.apple.com",
)
PUSH_HOST_SUFFIXES = (".push.apple.com", ".notify.windows.com")


def is_push_service(url: object) -> bool:
    """True only for https://<a known push service host>/… with no user part
    and no port other than 443."""
    if not isinstance(url, str):
        return False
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
