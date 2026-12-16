"""
Module:   own_page_link
Purpose:  Refuse an owner save that points the business's own website or
          order-form link back at Mehamakor (a loop: the button reopens the
          same page).
Does NOT: touch the admin PUT (admins may need to store anything while they
          fix a row), or re-check a value that is already stored, so a
          business that saved such a link before this guard keeps saving.
Related:  app/services/producer_owner_update.py (the one caller) ·
          frontend/lib/own-page-link.js (same host rule, shown inline).
History:  MEH-3999 (creation; Ariel Power put her own page in «אתר»).
"""

from typing import Any
from urllib.parse import urlsplit

from fastapi import HTTPException

from app.market import MARKET  # MEH-4443
from app.models import Producer

# MEH-3999: the fields whose value becomes a link OUT of the business page.
OWN_PAGE_LINK_FIELDS = ("website", "external_order_form", "reservation_url")
_MEHAMAKOR_HOSTS = (MARKET.site_domain, "mehamakor.online")

# MEH-3999: copy approved by Sapir with the mockup, 29/11.
OWN_PAGE_LINK_DETAIL = {
    "code": "own_page_link",
    "message": "זה הקישור לעמוד שלכם במהמקור. לקוחות שילחצו עליו יחזרו לאותו עמוד. "
    "כאן שמים אתר חיצוני שלכם, או משאירים ריק.",
    "params": {},
}


def is_mehamakor_link(value: str | None) -> bool:
    """True when the value's host is Mehamakor or one of its subdomains."""
    if not value or not value.strip():
        return False
    raw = value.strip()
    if "://" not in raw:
        raw = f"https://{raw}"
    try:
        host = (urlsplit(raw).hostname or "").lower()
    except ValueError:  # MEH-4147: malformed URL (e.g. "https://[bad")
        return False
    return any(host == h or host.endswith(f".{h}") for h in _MEHAMAKOR_HOSTS)


def assert_no_new_own_page_link(producer: Producer, payload: dict[str, Any]) -> None:
    """422 when the payload sets a field to a Mehamakor link it did not hold."""
    for field in OWN_PAGE_LINK_FIELDS:
        if field not in payload:
            continue
        new = payload[field]
        stored = getattr(producer, field)
        # The payload is already stripped by the URL validator; a stored value
        # may not be (an old or admin-written row), so compare stripped.
        if (new or "").strip() == (stored or "").strip() or not is_mehamakor_link(new):
            continue
        raise HTTPException(
            status_code=422, detail={**OWN_PAGE_LINK_DETAIL, "params": {"field": field}}
        )
