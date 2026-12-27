"""
Module:   group_buy_pickup_text
Purpose:  The pickup / delivery lines a group-buy email carries
          («מועד איסוף: יום שישי, 04.12.2026, 09:00–13:00»), in Israel time.
Does NOT: send anything (group_buy_notifications.py) or read the DB.
Related:  frontend/lib/group-buy-pickup.js (the same window on the page)
History:  MEH-3597 (creation)
"""

from datetime import datetime

from app.services.email_dates import day_he
from app.utils.clock import ISRAEL_TZ
from app.models.utc_datetime import as_utc


def _israel(value: datetime) -> datetime:
    value = as_utc(value)
    return value.astimezone(ISRAEL_TZ)


def pickup_window_he(starts: datetime | None, ends: datetime | None) -> str:
    """«יום שישי, 04.12.2026, 09:00–13:00», or both days when it spans days; "" without a window."""
    if starts is None or ends is None:
        return ""
    s, e = _israel(starts), _israel(ends)
    if s.date() == e.date():
        return f"{day_he(s)}, {s:%H:%M}–{e:%H:%M}"
    return f"{day_he(s)}, {s:%H:%M} – {day_he(e)}, {e:%H:%M}"


def is_delivery_only(
    pickup_note: str | None,
    delivery_note: str | None,
    fulfillment_note: str | None = None,
) -> bool:
    """The page's rule: only a delivery answer means nobody comes to pick up,
    so a saved window is not shown (frontend GroupBuyDetailClient)."""
    return bool(delivery_note) and not pickup_note and not fulfillment_note


def note_lines(pickup_note: str | None, delivery_note: str | None) -> str:
    """Each note stays on its own one line of the email (MEH-4900)."""
    lines = []
    if pickup_note:
        lines.append(f"הוראות איסוף: {' '.join(pickup_note.split())}")
    if delivery_note:
        lines.append(f"משלוח: {' '.join(delivery_note.split())}")
    return "".join(f"{line}\n" for line in lines)


def pickup_lines(
    starts: datetime | None,
    ends: datetime | None,
    pickup_note: str | None,
    delivery_note: str | None,
) -> str:
    """The lines for an email body, each ending in a newline; "" when nothing
    is set. A delivery-only group carries no pickup time."""
    window = (
        ""
        if is_delivery_only(pickup_note, delivery_note)
        else pickup_window_he(starts, ends)
    )
    head = f"מועד איסוף: {window}\n" if window else ""
    return head + note_lines(pickup_note, delivery_note)
