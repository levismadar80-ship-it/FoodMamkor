# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467 PR)
"""
Module:   whatsapp_sender
Purpose:  WhatsApp lets a person hide the phone number behind a username, and
          then an inbound message comes without `from`. When it answers a
          message of ours, that message knows the number.
Touches:  outbound_messages (read).
Does NOT: store or log Meta's own id of the person (`user_id`), or write to a
          person without a number.
Related:  routers/whatsapp_webhook.py (_process_messages).
History:  MEH-4467 (creation, 01/01/2027)
"""

from __future__ import annotations

import logging
from typing import Any

from sqlalchemy.orm import Session

from app.models.models import OutboundMessage
from app.services.user_phone_verify import is_optout_word
from app.utils.phone import canonical_il_msisdn

logger = logging.getLogger(__name__)


def with_phone(db: Session, message: dict[str, Any]) -> dict[str, Any]:
    """The same message, with `from` filled in when it was missing and the
    message it answers is in our log. Fail-open: the webhook never 5xx's Meta."""
    if message.get("from"):
        return message
    try:
        phone = _phone_we_wrote_to(db, (message.get("context") or {}).get("id"))
    except Exception as exc:  # noqa: BLE001 — webhook must never 5xx Meta
        db.rollback()
        logger.warning("[WEBHOOK] looking for a hidden number failed: %s", exc)
        phone = None
    if phone is not None:
        return {**message, "from": phone}
    words = (message.get("text") or {}).get("body") if _is_text(message) else None
    if is_optout_word(str(words or "")):
        # ERROR on purpose: Sentry opens an issue for it, a WARNING is lost. A
        # person asked to stop and we don't know who it is.
        logger.error("[WEBHOOK] a request to stop came without a phone number")
    return message


def _is_text(message: dict[str, Any]) -> bool:
    return message.get("type") == "text" and isinstance(message.get("text"), dict)


def _phone_we_wrote_to(db: Session, answered_id: Any) -> str | None:
    if not isinstance(answered_id, str) or not answered_id:
        return None
    row = (
        db.query(OutboundMessage.to_phone)
        .filter(OutboundMessage.meta_message_id == answered_id)
        .first()
    )
    return canonical_il_msisdn(str(row[0])) if row else None
