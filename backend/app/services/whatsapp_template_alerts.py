# guard-ok: backend/pyproject.toml is edit-denied for CC, so this file cannot be added to [tool.mypy].files here
"""Tell the admin at once when Meta stops or reclassifies one of our templates.

Meta pauses a template that people block or report, and a send of a paused
template simply fails. Until this module we learned of it from the messages
that had already failed (MEH-4467).

Called by the WhatsApp webhook for the two fields below. They reach us only
once they are ticked in the app's webhook settings at Meta; the list of ours
is in docs/ADMIN.md. Meta may deliver one event twice: a second mail is
harmless, so nothing is stored.
"""

from __future__ import annotations

import logging
from typing import Any

from app.config import settings
from app.services.email import send_email

logger = logging.getLogger(__name__)

STATUS_FIELD = "message_template_status_update"
CATEGORY_FIELD = "template_category_update"
FIELDS = (STATUS_FIELD, CATEGORY_FIELD)

_TEMPLATES_PAGE = "https://business.facebook.com/wa/manage/message-templates/"
_NOT_SENT = "כל עוד זה המצב, הודעות שנשלחות עם התבנית הזאת לא יוצאות בוואטסאפ."

# event → (subject, what it means). Any other event (APPROVED, PENDING…) is
# good news or our own action: no mail.
_STATUS_COPY = {
    "PAUSED": ("מטא עצרה זמנית תבנית וואטסאפ", _NOT_SENT),
    "DISABLED": ("מטא כיבתה תבנית וואטסאפ", _NOT_SENT),
    "REJECTED": ("מטא דחתה תבנית וואטסאפ", _NOT_SENT),
    "FLAGGED": (
        "תבנית וואטסאפ בסיכון לעצירה",
        "אנשים חסמו או דיווחו על ההודעה. היא עדיין נשלחת, אבל מטא עלולה לעצור אותה.",
    ),
}

# The type Meta moves a template to → (its name in the subject, what it means).
_CATEGORY_COPY = {
    "MARKETING": (
        "לשיווק",
        "הודעת שיווק עולה יותר, ומי שביקש לא לקבל שיווק לא יקבל אותה.",
    ),
    # A text with the 4-digit pickup number was read so on 30/12/2026.
    "AUTHENTICATION": (
        "לקוד אימות",
        "סוג כזה מיועד רק לקוד כניסה, ולכן הודעות עם התבנית הזאת עלולות להפסיק לצאת.",
    ),
}


def _from_meta(value: Any) -> str:
    """One line of Meta's own text, short enough for a mail."""
    return " ".join(str(value or "").split())[:200]


def _notice(field: str, value: dict[str, Any]) -> tuple[str, list[str]] | None:
    if field == STATUS_FIELD:
        copy = _STATUS_COPY.get(_from_meta(value.get("event")).upper())
        if copy is None:
            return None
        subject, meaning = copy
        reason = _from_meta(value.get("reason"))
        lines = [meaning]
        if reason and reason.upper() != "NONE":
            lines.append(f"הסיבה שמטא נתנה: {reason}")
        return subject, lines
    # A day ahead Meta sends `correct_category`, the type it will move the
    # template to; on the day itself, `previous_category` and `new_category`.
    coming = _from_meta(value.get("correct_category"))
    now = _from_meta(value.get("new_category"))
    moved = _CATEGORY_COPY.get((coming or now).upper())
    if moved is None:
        return None
    kind, meaning = moved
    when = "עומדת לשנות" if coming else "שינתה"
    return f"מטא {when} סוג של תבנית וואטסאפ {kind}", [meaning]


def on_change(field: Any, value: dict[str, Any]) -> None:
    """Mail the admin when this change stops, risks or reclassifies a template.
    Never raises: the webhook must always answer Meta with 200."""
    if field not in FIELDS or not settings.admin_email:
        return
    try:
        notice = _notice(field, value)
        if notice is None:
            return
        subject, lines = notice
        name = _from_meta(value.get("message_template_name"))
        language = _from_meta(value.get("message_template_language"))
        body = "\n\n".join(
            [
                f"התבנית: {name} ({language})",
                *lines,
                f"כל התבניות במטא: {_TEMPLATES_PAGE}",
            ]
        )
        send_email(
            settings.admin_email,
            f"מהמקור: {subject}",
            body,
            kind="whatsapp_template_alert",
        )
    except Exception as exc:  # noqa: BLE001 — webhook must never 5xx Meta
        logger.error("[WHATSAPP] template alert failed: %s", exc)
