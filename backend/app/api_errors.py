"""
Module:   api_errors
Purpose:  Build the `{code, message, params}` error detail (MEH-1943) that an
          HTTPException carries, so the copy a person reads lives in
          frontend/messages/*.json under `error.api.<code>` and the backend
          sends a stable code plus the facts the copy needs.
Does NOT: hold the copy a person reads on the site. That lives once, in
          he.json `error.api.<code>`, and may use next-intl plurals.
          `message` is a plain fallback for clients that do not resolve codes
          (the MCP servers, API callers, server-side code): one sentence with
          only `{name}` placeholders, and it does NOT have to equal he.json
          (16/12: requiring equality made two homes for one text, and broke
          when he.json gained a plural). The site resolves every code through
          frontend/components/ApiErrorCopyBridge.jsx.
          scripts/checks/backend-error-copy-guard.sh checks that each code has
          he/en keys and that `params` carries every argument they read.
Related:  frontend/lib/errors.js (`errorMessage` resolves `error.api.<code>`),
          backend/app/auth.py `_EMAIL_UNVERIFIED_DETAIL` (MEH-1164, the first
          instance of this shape).
History:  MEH-1943 (creation; 16/12 fallback no longer mirrors he.json);
          MEH-4467 (`refuse_if_decided_since`, raised by the admin decisions).
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from fastapi import HTTPException

from app.models.utc_datetime import as_utc


def api_error_detail(code: str, message: str, **params: Any) -> dict[str, Any]:
    """Return the detail for `HTTPException(detail=...)`.

    `message` is the plain fallback sentence, with `{name}` placeholders
    filled from `params` (Python `str.format`, so no plural syntax). The
    localized copy is he.json `error.api.<code>`, rendered by the site from
    `code` and `params`.
    """
    return {
        "code": code,
        "message": message.format(**params) if params else message,
        "params": params,
    }


def detail_text(detail: Any) -> str:
    """The plain sentence of an HTTPException detail, for code that passes an
    error on as text (the MCP servers, logs): the object shape's `message`,
    or the string itself. Never the dict's repr.
    """
    if isinstance(detail, dict):
        return str(detail.get("message") or detail.get("code") or "")
    return str(detail)


def detail_code(detail: Any) -> str | None:
    """The stable code of an HTTPException detail, None for a bare sentence.
    Server code that treats one refusal apart asks for its code, not its text."""
    return detail.get("code") if isinstance(detail, dict) else None


_BUSINESS_DECIDED = api_error_detail(
    "admin_business_status_changed",
    "הפעולה לא בוצעה: מישהו כבר טיפל בעסק. הרשימה עודכנה",
)
_ITEM_DECIDED = api_error_detail(
    "admin_item_status_changed",
    "הפעולה לא בוצעה: מישהו כבר טיפל בפריט. הרשימה עודכנה",
)


def refuse_if_decided_since(
    current: Any, expected_status: str | None, *, business: bool = False
) -> None:
    """409 when the row's status is not the one the admin's screen showed.

    MEH-4467. Two admins, or one with an old list open: the first approves, the
    second presses «דחייה» on the same row and undoes it, and the owner gets a
    second message. Turning back a decision is also a wanted action, so the
    server cannot tell the two apart alone: the screen sends the status it
    showed (`expected_status`). A caller that sends none is not checked.

    A read and not a lock: approving a business must never make the owner's own
    save wait (MEH-2007, MEH-2908), so two decisions on a business sent in the
    same few milliseconds are not told apart. A route that decides on one item
    (a recipe, an experience) locks that row before calling this.
    """
    if expected_status is not None and current != expected_status:
        raise HTTPException(
            status_code=409,
            detail=_BUSINESS_DECIDED if business else _ITEM_DECIDED,
        )


def refuse_if_edited_since(updated_at: Any, seen: datetime | None) -> None:
    """409 when the owner saved the item after the admin's list was read: an
    approval is for the text on her screen (MEH-4900). The caller holds the
    row lock. A caller that sends no `seen` is not checked."""
    if seen is not None and as_utc(updated_at) != as_utc(seen):
        raise HTTPException(status_code=409, detail=_ITEM_DECIDED)
