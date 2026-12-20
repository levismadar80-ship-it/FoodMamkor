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

import re
from urllib.parse import urlsplit

from urllib3.util import parse_url

# Chrome, Edge-on-Chromium, Opera and Samsung use FCM; Firefox Mozilla's
# autopush; Safari Apple's; old Edge WNS.
PUSH_HOSTS = (
    "fcm.googleapis.com",
    "updates.push.services.mozilla.com",
    "web.push.apple.com",
)
PUSH_HOST_SUFFIXES = (".push.apple.com", ".notify.windows.com")

# A plain DNS name: letters, digits and hyphens in dot-separated labels.
_HOSTNAME = re.compile(r"[a-z0-9-]+(\.[a-z0-9-]+)+")
# Characters that two URL parsers read differently, so a check with one and a
# send with the other could disagree on the host (e.g. a backslash).
_UNSAFE = re.compile(r"[\\\s\x00-\x1f\x7f%]")


def is_push_service(url: object) -> bool:
    """True only for https://<a known push service host>/… with no user part
    and no port other than 443."""
    if not isinstance(url, str):
        return False
    try:
        parts = urlsplit(url)
        port = parts.port
        netloc = url.split("://", 1)[-1].split("/", 1)[0].split("?", 1)[0]
        sent_host = (parse_url(url).host or "").lower()
    except ValueError:
        return False
    host = (parts.hostname or "").lower()
    # https on 443 with no user part; the host part itself must be plain (no
    # backslash, space, control character or percent-escape), and both
    # parsers must agree on it (the sender, pywebpush via requests, parses
    # with urllib3).
    if (
        parts.scheme != "https"
        or parts.username is not None
        or parts.password is not None
        or port not in (None, 443)
        or _UNSAFE.search(netloc)
        or not _HOSTNAME.fullmatch(host)
        or sent_host != host
    ):
        return False
    if host in PUSH_HOSTS:
        return True
    # A suffix needs a real label in front of it («.push.apple.com» is not one).
    return any(
        host.endswith(suffix) and len(host) > len(suffix)
        for suffix in PUSH_HOST_SUFFIXES
    )
