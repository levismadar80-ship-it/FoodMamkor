# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467 PR)
"""
Module:   alert_waiting
Purpose:  The followers' alerts that found the customer's one marketing
          WhatsApp of the day taken by another business (MEH-4467). Each
          morning a customer gets one of hers: the business she heard from
          the longest ago goes first, so no business wins every time.
Touches:  DB tables waiting_alerts, marketing_whatsapp_days; WhatsApp and Web
          Push through routers/alerts.py tell_one.
Does NOT: join several businesses into one message: that needs a template of
          its own at Meta. An alert that waited too long is dropped; the news
          stays on the business's page.
Related:  services/producer_posts.py run_held_post_alerts (runs this first),
          services/marketing_whatsapp.py (the cap).
History:  MEH-4467 (creation, 30/12/2026)
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta
from typing import Any, cast
from uuid import UUID

from sqlalchemy import func
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.constants import GROUP_BUY_LIVE_STATUSES
from app.models import AlertLog, FavoriteAlert
from app.models.alert_waiting import WaitingAlert
from app.models.events import Event, GroupBuy
from app.models.producer_posts import ProducerPost
from app.schemas.schemas import AlertContent
from app.services import marketing_whatsapp
from app.utils.clock import israel_today, utc_now

log = logging.getLogger(__name__)

# Over a holiday that runs into Shabbat, and one more morning after it.
_WAITS_FOR = timedelta(days=4)

# Picked up today: tomorrow there is nothing left to tell.
_NEVER_WAITS = frozenset({"new_rescue"})

_KEPT = ("user_id", "producer_id", "post_id", "alert_type", "content", "created_at")

# The channel `tell_one` answers with: nothing went out yet, and it will.
WAITING = "waiting"


def hold_for_morning(
    db: Session, alert: FavoriteAlert, alert_type: str, content: AlertContent, body: str
) -> bool:
    """Keep this alert for a free morning. A business's newest news replaces
    what waited; its turn does not change, that goes by who was heard last."""
    if alert_type in _NEVER_WAITS:
        return False
    row = insert(WaitingAlert).values(
        user_id=alert.user_id,
        producer_id=alert.producer_id,
        post_id=content.post_id,
        alert_type=alert_type,
        content=content.model_copy(update={"body": body}).model_dump(mode="json"),
    )
    news = ("post_id", "alert_type", "content")
    db.execute(
        row.on_conflict_do_update(
            constraint="uq_waiting_alerts_user_producer",
            set_={name: row.excluded[name] for name in news}
            | {"created_at": utc_now()},
        )
    )
    db.commit()
    return True


def forget_what_waited_too_long(db: Session, now: datetime) -> None:
    """Also nightly (retention_purge): there is no morning run on Shabbat."""
    marketing_whatsapp.purge_old(db)
    db.query(WaitingAlert).filter(WaitingAlert.created_at < now - _WAITS_FOR).delete(
        synchronize_session=False
    )
    db.commit()


def send_waiting(db: Session, now: datetime | None = None) -> int:
    """One waiting alert to each customer whose day is free. Fail-open per
    person, like the fan-out."""
    forget_what_waited_too_long(db, now or utc_now())
    sent = 0
    people = [user_id for (user_id,) in db.query(WaitingAlert.user_id).distinct()]
    for user_id in people:
        try:
            sent += _send_first(db, user_id)
        except Exception as exc:  # noqa: BLE001 — fail-open like every alert
            db.rollback()
            log.warning("waiting alert failed for user %s: %s", user_id, exc)
    return sent


def _send_first(db: Session, user_id: UUID) -> int:
    from app.services.alert_sends import _recently_told, tell_one

    last_heard = (
        db.query(func.max(AlertLog.sent_at))
        .filter(
            AlertLog.user_id == user_id,
            AlertLog.producer_id == WaitingAlert.producer_id,
        )
        .correlate(WaitingAlert)
        .scalar_subquery()
    )
    ids = [
        row_id
        for (row_id,) in db.query(WaitingAlert.id)
        .filter(WaitingAlert.user_id == user_id)
        .order_by(last_heard.asc().nulls_first(), WaitingAlert.created_at)
    ]
    sent = 0
    for row_id in ids:
        row = db.get(WaitingAlert, row_id)
        if row is None:
            continue
        alert = _still_wanted(db, row)
        if alert is not None and marketing_whatsapp.is_taken(db, alert.user.phone):
            return sent
        alert_type = str(row.alert_type)
        content = AlertContent(**cast("dict[str, Any]", row.content))
        producer_id = cast(UUID, row.producer_id)
        kept = {name: getattr(row, name) for name in _KEPT}
        # Gone before the send, so two servers during a release never both send it.
        mine = db.query(WaitingAlert).filter(WaitingAlert.id == row_id)
        claimed = mine.delete(synchronize_session=False)
        db.commit()
        if not claimed or alert is None:
            continue
        if _recently_told(db, user_id, producer_id, alert_type):
            continue
        channel = tell_one(db, alert, alert_type, content, content.body)
        if channel is None:
            # WhatsApp is down or refused it: this one goes back with its own
            # age, and the next run tries again. Newer news that came stays.
            db.execute(insert(WaitingAlert).values(**kept).on_conflict_do_nothing())
            db.commit()
            return sent
        sent += channel != WAITING
    return sent


def _is_over(db: Session, url: str) -> bool:
    """The event or group buy the link opens ended, closed or was cancelled
    while the alert waited. Other news has no end."""
    _, kind, found = (url.split("/") + ["", ""])[:3]
    if kind == "events":
        event = db.get(Event, UUID(found))
        return bool(
            event is None or not event.is_active or event.event_date < israel_today()
        )
    if kind == "group-buys":
        buy = db.get(GroupBuy, UUID(found))
        return bool(
            buy is None
            or buy.status not in GROUP_BUY_LIVE_STATUSES
            or buy.joins_closed_at is not None
            or buy.deadline <= utc_now()
        )
    return False


def _newer_is_held(db: Session, post: ProducerPost) -> bool:
    """A newer update of the business goes out this morning
    (producer_posts.send_held_alerts): the older one would take its week."""
    newer = db.query(ProducerPost.id).filter(
        ProducerPost.producer_id == post.producer_id,
        ProducerPost.created_at > post.created_at,
        ProducerPost.alert_due_at <= utc_now(),
        ProducerPost.alert_sent_at.is_(None),
        ProducerPost.expires_at > utc_now(),
    )
    return newer.first() is not None


def _still_wanted(db: Session, row: WaitingAlert) -> FavoriteAlert | None:
    """Her settings for this business, if she still wants this alert and the
    page still shows what it is about."""
    from app.services.alert_sends import _ALERT_COL, opted_in_alerts
    from app.services.producer_posts import _hidden_claim

    alert = next(
        iter(
            opted_in_alerts(
                db,
                cast(UUID, row.producer_id),
                _ALERT_COL[str(row.alert_type)],
                user_id=cast(UUID, row.user_id),
            )
        ),
        None,
    )
    if alert is None or _is_over(db, cast("dict[str, Any]", row.content)["url"]):
        return None
    if row.post_id is None:
        return alert
    post = db.get(ProducerPost, row.post_id)
    if post is None or post.expires_at <= utc_now() or _newer_is_held(db, post):
        return None
    return None if _hidden_claim(alert.producer, str(post.body)) else alert
