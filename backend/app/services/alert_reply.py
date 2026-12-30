# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467 PR)
"""
Module:   alert_reply
Purpose:  A customer writes back to a business's update («is there any left?»).
          The update came from the site's number, so the business never sees
          it. She is told so, with a link to the business's page (MEH-4467).
Touches:  outbound_messages, alert_log, producers (read); inbound_messages
          (quiets the after-hours reply); one WhatsApp text.
Does NOT: pass her words to the business: she did not ask for that.
Related:  routers/whatsapp_webhook.py (_maybe_answer_alert_reply).
History:  MEH-4467 (creation, 30/12/2026)
"""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from sqlalchemy.orm import Session

from app.config import settings
from app.models import AlertLog, Producer
from app.models.models import OutboundMessage
from app.services import product_order_arrival
from app.services.user_phone_verify import is_optout_word
from app.services.whatsapp import send_text
from app.utils.clock import utc_now
from app.utils.phone import canonical_il_msisdn

_TEXT = "ההודעה הגיעה למהמקור ולא ל{name}. אפשר לפנות אליהם מהעמוד שלהם: {url}"

_ABOUT_THE_ALERT = timedelta(hours=24)


def answer(db: Session, message: dict[str, Any]) -> str:
    """Answers only when the last thing we sent her is an update. Our answer is
    then the last thing, so she gets it once. Returns what happened."""
    words = str((message.get("text") or {}).get("body") or "")
    phone = canonical_il_msisdn(message.get("from"))
    if message.get("type") != "text" or phone is None or is_optout_word(words):
        return "not_ours"
    last = (
        db.query(OutboundMessage)
        .filter(
            OutboundMessage.to_phone == phone,
            OutboundMessage.status != "failed",
            OutboundMessage.created_at > utc_now() - _ABOUT_THE_ALERT,
        )
        .order_by(OutboundMessage.created_at.desc())
        .first()
    )
    if last is None or last.alert_log_id is None:
        return "not_ours"
    quoted = (message.get("context") or {}).get("id")
    if quoted and quoted != last.meta_message_id:
        return "not_ours"  # she answers an older message, of an order maybe
    shop = (
        db.query(Producer)
        .join(AlertLog, AlertLog.producer_id == Producer.id)
        .filter(AlertLog.id == last.alert_log_id)
        .first()
    )
    if shop is None:
        return "not_ours"
    url = f"{settings.frontend_url.rstrip('/')}/{shop.slug or f'producer/{shop.id}'}"
    text = _TEXT.format(name=shop.name, url=url)
    product_order_arrival.quiet_watchdog(db, str(message.get("id") or ""))
    db.commit()
    send_text(str(message["from"]), text, test_cause=bool(shop.is_test))
    return "answered"
