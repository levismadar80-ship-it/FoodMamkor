"""
Module:   instagram_profile
Purpose:  The owner's Instagram details check: read the public name and
          website of the business's Instagram account and say whether they
          match its page here (Sapir 8-9/12, «בדיקות אוטומטיות»; the
          Instagram half approved 15/12/2026).
Touches:  Meta Graph API, Business Discovery
          (GET /{our-ig-user-id}?fields=business_discovery.username(x){…}),
          with the server's system-user token INSTAGRAM_GRAPH_TOKEN.
          Server-side only; the token goes in the Authorization header,
          never in a URL that could reach a log.
Does NOT: store anything Instagram returns: the caller gets the values for
          one answer and the browser keeps only our verdicts. No phone: the
          Business Discovery fields have none. Reads only business and
          creator accounts; a personal account reads as NOT_FOUND.
Related:  services/google_profile.py:170 (names_match) and :226
          (website_verdict), reused · routers/producer_instagram_profile.py ·
          services/business_identity.py:132 (instagram_key, the handle).
History:  MEH-4463 (creation, 15/12/2026).
"""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass
from typing import Any, Final, Literal

import httpx

from app.config import settings
from app.services import google_profile as gp

log = logging.getLogger(__name__)

# MEH-4463: a Graph version lives about two years; bump it with the next one.
_GRAPH: Final = "https://graph.facebook.com/v23.0"
_TIMEOUT_SECONDS: Final = 4.0
# Meta's error subcode for «no business or creator account with this name».
_NOT_FOUND_SUBCODE: Final = 2207013
_USERNAME: Final = re.compile(r"^[a-z0-9._]{1,30}$")

SAME: Final = gp.SAME
DIFFERENT: Final = gp.DIFFERENT
MISSING: Final = gp.MISSING
# A link page (Linktree, WhatsApp…) in the bio is not a different website.
LINK_PAGE: Final = "link_page"
_LINK_PAGE_HOSTS: Final = frozenset(
    {
        "linktr.ee",
        "wa.me",
        "api.whatsapp.com",
        "whatsapp.com",
        "linkin.bio",
        "beacons.ai",
        "taplink.cc",
        "bit.ly",
        "lnk.bio",
        "msha.ke",
        "linkbio.co",
    }
)


@dataclass(frozen=True)
class ProfileDetails:
    username: str
    name: str | None
    website: str | None


NotFound = Literal["not_found"]
NOT_FOUND: Final[NotFound] = "not_found"

# The id of our own Instagram account, read once per process from the token.
_account_id: str | None = None


def available() -> bool:
    """True when the server has a token. Without one the check is «לא זמין»
    and makes no call."""
    return bool(settings.instagram_graph_token)


def valid_username(value: str | None) -> bool:
    return bool(value) and _USERNAME.match(value or "") is not None


def _get(path: str, params: dict[str, str]) -> httpx.Response:
    return httpx.get(
        f"{_GRAPH}/{path}",
        params=params,
        headers={"Authorization": f"Bearer {settings.instagram_graph_token}"},
        timeout=_TIMEOUT_SECONDS,
    )


def _our_account_id() -> str | None:
    """The Instagram business account linked to the token's Facebook page."""
    global _account_id  # noqa: PLW0603 — a per-process cache of one id
    if _account_id:
        return _account_id
    resp = _get("me/accounts", {"fields": "instagram_business_account"})
    if resp.status_code != 200:
        log.info("[instagram_profile] me/accounts %s — fail-quiet", resp.status_code)
        return None
    for page in resp.json().get("data") or []:
        ig = (page.get("instagram_business_account") or {}).get("id")
        if ig:
            _account_id = str(ig)
            return _account_id
    log.warning("[instagram_profile] the token's pages have no Instagram account")
    return None


def _is_not_found(resp: httpx.Response) -> bool:
    try:
        err = resp.json().get("error") or {}
    except ValueError:
        return False
    return err.get("error_subcode") == _NOT_FOUND_SUBCODE


def fetch(username: str) -> ProfileDetails | NotFound | None:
    """Name and website of a public business/creator account. NOT_FOUND =
    no such business account; None = no token, a bad handle or a Meta
    error. NEVER cached."""
    if not available() or not valid_username(username):
        return None
    try:
        account = _our_account_id()
        if account is None:
            return None
        fields = f"business_discovery.username({username}){{username,name,website}}"
        resp = _get(account, {"fields": fields})
        if resp.status_code != 200:
            if _is_not_found(resp):
                return NOT_FOUND
            log.info("[instagram_profile] discovery %s — fail-quiet", resp.status_code)
            return None
        data: dict[str, Any] = resp.json().get("business_discovery") or {}
    except Exception as exc:  # noqa: BLE001 — fail-quiet on any network/JSON error
        log.warning("[instagram_profile] discovery failed: %s", type(exc).__name__)
        return None
    return ProfileDetails(
        username=str(data.get("username") or username),
        name=data.get("name") or None,
        website=data.get("website") or None,
    )


def _website_verdict(
    ours: str | None, page: tuple[list[str], list[str]], theirs: str | None
) -> str:
    host = (gp._split(theirs) or ("", ""))[0]
    if host in _LINK_PAGE_HOSTS:
        return LINK_PAGE
    return gp.website_verdict(ours, page[0], page[1], theirs)


def compare(
    details: ProfileDetails,
    *,
    name: str | None,
    website: str | None,
    page: tuple[list[str], list[str]],
) -> dict[str, str]:
    """A verdict per row: name, website. `page` = (this site's hosts, her
    page's paths), as in google_profile.compare."""
    return {
        "name": MISSING
        if not details.name
        else (SAME if gp.names_match(name, details.name) else DIFFERENT),
        "website": _website_verdict(website, page, details.website),
    }
