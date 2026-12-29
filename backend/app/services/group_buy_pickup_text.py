"""
Module:   group_buy_pickup_text
Purpose:  The pickup / delivery lines a group-buy email carries
          («מועד איסוף: יום שישי, 04.12.2026, 09:00–13:00»), in Israel time.
          `words` = the texts of the reader's language (booking_copy*.py).
Does NOT: send anything (group_buy_notifications.py) or read the DB.
Related:  frontend/lib/group-buy-pickup.js (the same window on the page)
History:  MEH-3597 (creation) · MEH-4467 (the reader's language)
"""

from datetime import datetime
from types import ModuleType

from app.services import booking_copy as hebrew
from app.services.buyer_language import notice_day
from app.utils.clock import ISRAEL_TZ
from app.models.utc_datetime import as_utc


def _israel(value: datetime) -> datetime:
    value = as_utc(value)
    return value.astimezone(ISRAEL_TZ)


def pickup_window(
    starts: datetime | None, ends: datetime | None, words: ModuleType = hebrew
) -> str:
    """«יום שישי, 04.12.2026, 09:00–13:00», or both days when it spans days; "" without a window."""
    if starts is None or ends is None:
        return ""
    s, e = _israel(starts), _israel(ends)
    first, last = notice_day(words, s), notice_day(words, e)
    if s.date() == e.date():
        return f"{first}, {s:%H:%M}–{e:%H:%M}"
    return f"{first}, {s:%H:%M} – {last}, {e:%H:%M}"


def is_delivery_only(
    pickup_note: str | None,
    delivery_note: str | None,
    fulfillment_note: str | None = None,
) -> bool:
    """The page's rule: only a delivery answer means nobody comes to pick up,
    so a saved window is not shown (frontend GroupBuyDetailClient)."""
    return bool(delivery_note) and not pickup_note and not fulfillment_note


def note_lines(
    pickup_note: str | None, delivery_note: str | None, words: ModuleType = hebrew
) -> str:
    """Each note stays on its own one line of the email (MEH-4900)."""
    lines = ""
    if pickup_note:
        lines += words.PICKUP_NOTE.format(note=" ".join(pickup_note.split()))
    if delivery_note:
        lines += words.DELIVERY_NOTE.format(note=" ".join(delivery_note.split()))
    return lines


def pickup_lines(
    starts: datetime | None,
    ends: datetime | None,
    pickup_note: str | None,
    delivery_note: str | None,
    words: ModuleType = hebrew,
) -> str:
    """The lines for an email body, each ending in a newline; "" when nothing
    is set. A delivery-only group carries no pickup time."""
    window = (
        ""
        if is_delivery_only(pickup_note, delivery_note)
        else pickup_window(starts, ends, words)
    )
    head = str(words.PICKUP_TIME.format(window=window)) if window else ""
    return head + note_lines(pickup_note, delivery_note, words)
