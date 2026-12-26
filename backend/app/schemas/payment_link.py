"""
Module:   payment_link
Purpose:  The business's own prepay link inside producers.payment_info
          (MEH-3895, option A of docs/research/rescue-prepay-2026-11.md): one
          validator for the write, one reader that says when a buyer is shown it.
Does NOT: move money or check that the link pays anything. The money goes from
          the buyer straight to the business (Bit / PayBox / its own clearing);
          Mehamakor never holds it. The rest of payment_info is validated in
          schemas._payment_info_validator.
Related:  backend/app/schemas/schemas.py _payment_info_validator ·
          frontend/lib/payment-info.js (prepayLink, the same rule client-side)
History:  MEH-3895 (creation) · MEH-3897 (the timing stored on a reservation)
"""

from typing import Any
from urllib.parse import urlsplit

PAYMENT_LINK_MAX = 300
# The two timings in which money moves before pickup. On «באיסוף» a link would
# tell the buyer to pay for something she pays for at the counter.
PREPAY_TIMINGS = ("advance", "deposit")
# MEH-3897: a reservation stores how it is paid when it is made (the way an
# order keeps its own payment terms, not the shop's current ones):
# app.models.rescue.RESERVATION_TIMINGS. NULL = made before the column.


def payment_link(raw: Any) -> str | None:
    """Normalise the optional link; None when empty. 422 (ValueError) on
    anything that is not a plain https URL a buyer can safely be sent to.

    https only: no javascript:/data:, no http (the page is https and the link
    carries a payment). No user:password@ part, which is how a link shows one
    host and opens another. Any host: Bit, PayBox, Morning, PayPlus and the
    business's own clearing all issue links, and a closed list would turn away
    a real one. Every business is approved by hand, and the page prints the
    host next to the button, so the buyer sees where she is sent.
    """
    if raw is None:
        return None
    if not isinstance(raw, str):
        raise ValueError("הקישור לתשלום חייב להיות טקסט")
    link = raw.strip()
    if not link:
        return None
    if len(link) > PAYMENT_LINK_MAX:
        raise ValueError(f"הקישור לתשלום ארוך מדי (עד {PAYMENT_LINK_MAX} תווים)")
    if any(c.isspace() for c in link) or not link.isprintable() or "\\" in link:
        raise ValueError("בקישור לתשלום אסור שיהיו רווחים או תווים מיוחדים")
    try:
        # urlsplit raises on a malformed IPv6 host ("https://[::1/x"), .port
        # on a port that is not a number; both keep the Hebrew detail.
        parts = urlsplit(link)
        parts.port  # noqa: B018
    except ValueError:
        raise ValueError("הקישור לתשלום לא תקין") from None
    if (
        parts.scheme.lower() != "https"
        or not parts.hostname
        or "." not in parts.hostname
    ):
        raise ValueError("הקישור לתשלום צריך להתחיל ב-https://")
    if parts.username or parts.password:
        raise ValueError("הקישור לתשלום לא יכול לכלול שם משתמש או סיסמה")
    return link


def prepay_link(info: Any) -> str | None:
    """The link a buyer is shown, or None: only a stored link, and only when
    the business said the money is paid before pickup."""
    if not isinstance(info, dict):
        return None
    link = info.get("link")
    if not isinstance(link, str) or not link:
        return None
    return link if info.get("timing") in PREPAY_TIMINGS else None


def reservation_timing(info: Any) -> str:
    """The value stored on a new reservation, or on an order the business takes
    on: its timing when it asks for the money ahead right now, with a link or
    without (as refund_timing), else "counter"."""
    return refund_timing(None, info) or "counter"


def refund_timing(stored: str | None, info: Any) -> str | None:
    """How a cancelled reservation may have been paid ahead: "advance",
    "deposit", or None (paid at the counter, nothing to return). The terms
    stored when it was made count, and so do today's: the buyer's page
    and reminders read the business's live settings, so a reservation made at
    the counter may still have been paid ahead later. No link is needed: a
    business may ask for the money ahead by a Bit number or a call. Missing a
    refund costs a buyer money; an extra note only says «אם … התקבל»."""
    if stored in PREPAY_TIMINGS:
        return stored
    timing = info.get("timing") if isinstance(info, dict) else None
    return str(timing) if timing in PREPAY_TIMINGS else None


def shown_timing(stored: str | None, info: Any, paid: bool) -> str | None:
    """MEH-4467: refund_timing as a screen or a reminder shows it. Terms that
    were not stored count only while the business still shows its link, or once
    this bag was marked paid: a maybe is for a refund note, not for a fact."""
    if stored in PREPAY_TIMINGS:
        return stored
    if not paid and prepay_link(info) is None:
        return None
    return refund_timing(stored, info)
