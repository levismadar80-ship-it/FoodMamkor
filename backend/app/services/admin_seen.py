"""A decision made on a list that is no longer true (MEH-4467).

Two admins, or one with an old list open: the first approves, the second
presses «דחייה» on the same row and undoes it, and the owner gets a second
message. Turning back a decision is also a wanted action, so the server cannot
tell the two apart alone: the screen sends the status it showed
(`expected_status`), and a different one is a 409. A caller that sends no
status is not checked.

A read and not a lock: an approval must never make the owner's own save wait
(MEH-2007, MEH-2908). Two decisions sent in the same few milliseconds are
therefore not told apart; a list that is seconds old, or older, is.
"""

from __future__ import annotations

from typing import Any

from fastapi import HTTPException

from app.api_errors import api_error_detail

_BUSINESS = api_error_detail(
    "admin_business_status_changed",
    "הפעולה לא בוצעה: מישהו כבר טיפל בעסק. הרשימה עודכנה",
)
_ITEM = api_error_detail(
    "admin_item_status_changed",
    "הפעולה לא בוצעה: מישהו כבר טיפל בפריט הזה. הרשימה עודכנה",
)


def refuse_if_decided_since(
    current: Any, expected_status: str | None, *, business: bool = False
) -> None:
    """409 when the row's status is not the one the admin's screen showed."""
    if expected_status is not None and current != expected_status:
        raise HTTPException(status_code=409, detail=_BUSINESS if business else _ITEM)
