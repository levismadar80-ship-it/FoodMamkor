# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467 PR)
"""
Module:   alert_late_refusal
Purpose:  A follower's WhatsApp alert that Meta took and refused later (MEH-4467).
          Meta answers 200 and then says «failed» through the webhook, for
          example 131049: this person already got as many marketing messages as
          Meta allows. The alert then goes to her browser, and if it can't, the
          ledger row goes, so she is not counted as told and the business's
          week is not used up.
Touches:  PostgreSQL (alert_log, outbound_messages, favorite_alerts); Web Push
          through routers/alerts.py push_alert.
Does NOT: send WhatsApp again: Meta blocks repeated tries (131049).
Related:  routers/whatsapp_webhook.py (_reconcile_status), routers/alerts.py
          (_send_to_each), services/whatsapp.py (on_accepted).
History:  MEH-4467 (creation)
"""

from __future__ import annotations

import logging
from datetime import timedelta
from typing import Any, cast
from uuid import UUID

from sqlalchemy import null
from sqlalchemy.orm import Session

from app.models import AlertLog, FavoriteAlert
from app.models.models import OutboundMessage
from app.schemas.schemas import AlertContent
from app.utils.clock import utc_now

log = logging.getLogger(__name__)

# Meta refuses within seconds. A refusal that took longer is about a phone that
# was off: old news by then, and maybe night.
_STILL_NEWS = timedelta(hours=1)


def fallback(content: AlertContent, body: str) -> dict[str, str]:
    """What the browser would show, kept with the WhatsApp alert's row."""
    return {"title": content.title, "body": body, "url": content.url}


def watch(db: Session, message_id: str, row_id: UUID) -> None:
    """Tie the message to its ledger row. The refusal can come before the row
    was written, so it is looked for once more here."""
    db.query(OutboundMessage).filter(
        OutboundMessage.meta_message_id == message_id
    ).update({OutboundMessage.alert_log_id: row_id}, synchronize_session=False)
    db.commit()
    on_refused(db, message_id)


def on_refused(db: Session, message_id: str) -> None:
    """Nothing to do unless `message_id` is an alert that Meta refused. Never
    raises: the webhook always answers Meta."""
    try:
        _on_refused(db, message_id)
    except Exception as exc:  # noqa: BLE001 — fail-open like every alert
        db.rollback()
        log.warning("late refusal of an alert not handled: %s", exc)


def _on_refused(db: Session, message_id: str) -> None:
    row = (
        db.query(AlertLog)
        .join(OutboundMessage, OutboundMessage.alert_log_id == AlertLog.id)
        .filter(
            OutboundMessage.meta_message_id == message_id,
            OutboundMessage.status == "failed",
            AlertLog.channel == "whatsapp",
        )
        # The webhook and the send may both be here: the second finds "push".
        .with_for_update(of=AlertLog)
        .first()
    )
    if row is None:
        db.rollback()
        return
    row_id, alert_type = row.id, str(row.alert_type)
    kept = cast("dict[str, str] | None", row.push_fallback)
    alert = _browser_of(db, row) if kept else None
    if alert is None or kept is None or utc_now() - row.sent_at > _STILL_NEWS:
        db.delete(row)
        db.commit()
        return
    # Written before the send, so the same refusal never sends twice.
    row.channel = "push"  # type: ignore[assignment]  # an untyped Column
    row.push_fallback = null()  # type: ignore[assignment]  # an untyped Column
    db.commit()
    from app.services.alert_sends import push_alert

    if not push_alert(db, alert, alert_type, AlertContent(**kept), kept["body"]):
        db.query(AlertLog).filter(AlertLog.id == row_id).delete(
            synchronize_session=False
        )
        db.commit()


def _browser_of(db: Session, row: Any) -> FavoriteAlert | None:
    """Her row for this business, if it still wants this alert in a browser."""
    from app.services.alert_sends import _ALERT_COL

    alert = (
        db.query(FavoriteAlert)
        .filter(
            FavoriteAlert.user_id == row.user_id,
            FavoriteAlert.producer_id == row.producer_id,
        )
        .first()
    )
    if alert is None or not alert.push_subscription:
        return None
    return alert if getattr(alert, _ALERT_COL[row.alert_type]) else None
