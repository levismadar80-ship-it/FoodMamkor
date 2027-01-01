"""
Module:   producer_posts (service)
Purpose:  Which of a business's updates are live, newest first (MEH-4569): the
          one read the business page, the owner's screen, the cap and the
          follower alert share.
          Also what each update's alert did, for the owner, and the morning
          job that sends an alert held overnight (MEH-4467).
Touches:  DB tables producer_posts (what its alert did is written here),
          alert_log, product_orders (read); BackgroundTasks (the follower alert).
Does NOT: write or moderate a post (routers/producer_posts.py) or delete
          expired rows (services/retention_purge.py).
Related:  app/services/producer_detail.py detail_payload (puts the live posts
          on the public page payload) · app/routers/alerts.py fire_alerts.
History:  MEH-4569 (creation); MEH-4467 (owner_posts, the morning hold, 30/12/2026).
"""

import logging
from datetime import datetime, time, timedelta
from typing import Any, cast
from uuid import UUID

from fastapi import BackgroundTasks
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.engagement import AlertLog
from app.models.producer_posts import ProducerPost
from app.models.product_orders import NOT_A_SALE, ProductOrder, ProductOrderEvent
from app.models.utc_datetime import as_utc
from app.schemas.producer_posts import OwnerPostOut, ProducerPostOut
from app.sentry import capture_background_exception
from app.services.job_heartbeat import cron_monitor_config, heartbeat
from app.services.kashrut_claim_words import kashrut_gated, text_claims
from app.services.product_order_clock import rest_end_if_inside
from app.services.search_terms import RARE_BELOW
from app.utils.clock import ISRAEL_TZ, utc_now

log = logging.getLogger(__name__)


def live_posts_query(db: Session, producer_id: Any, now: datetime | None = None) -> Any:
    """Posts of one business that have not expired, newest first."""
    moment = now or utc_now()
    return (
        db.query(ProducerPost)
        .filter(
            ProducerPost.producer_id == producer_id,
            ProducerPost.expires_at > moment,
        )
        .order_by(ProducerPost.created_at.desc(), ProducerPost.id.desc())
    )


def live_post_count(db: Session, producer_id: Any) -> int:
    """What the cap counts: an expired post does not hold a slot."""
    return int(live_posts_query(db, producer_id).count())


def public_posts(db: Session, producer_id: Any) -> list[ProducerPostOut]:
    """The live posts the business page shows. Bounded by MAX_LIVE_POSTS,
    which the create route enforces on the same set."""
    return [
        ProducerPostOut.model_validate(p) for p in live_posts_query(db, producer_id)
    ]


_ORDERED_WITHIN = timedelta(days=7)


def owner_posts(db: Session, producer_id: Any) -> list[OwnerPostOut]:
    """MEH-4467: the owner's live posts, each with how many people its alert
    went to and, once that week is over, how many of them ordered in it. A ledger row counts
    for the post it names; one that names none is not guessed from its time."""
    posts = list(live_posts_query(db, producer_id))
    if not posts:
        return []
    # One row per person and post: the first message, when two channels sent.
    sends: dict[Any, dict[Any, datetime]] = {}
    for post_id, user_id, first_sent in (
        db.query(AlertLog.post_id, AlertLog.user_id, func.min(AlertLog.sent_at))
        .filter(
            AlertLog.producer_id == producer_id,
            AlertLog.post_id.in_([post.id for post in posts]),
        )
        .group_by(AlertLog.post_id, AlertLog.user_id)
    ):
        sends.setdefault(post_id, {})[user_id] = first_sent
    orders = _orders_of(db, producer_id, {u for sent in sends.values() for u in sent})
    out = [_with_results(post, sends.get(post.id, {}), orders) for post in posts]
    held = held_alert(db, producer_id)
    for post in out:
        if held and post.id == held.id and _reach_at(db, held):
            due = as_utc(cast(datetime, held.alert_due_at))
            post.alert_at = due if due > utc_now() else None
    return out


def held_alert(db: Session, producer_id: Any) -> ProducerPost | None:
    """The update whose alert waits for the morning. Of several, the oldest:
    it goes first, and the weekly cap then holds back the ones after it."""
    query = live_posts_query(db, producer_id).filter(
        ProducerPost.alert_due_at.isnot(None), ProducerPost.alert_sent_at.is_(None)
    )
    return cast(
        "ProducerPost | None",
        query.order_by(None).order_by(ProducerPost.created_at).first(),
    )


def _reach_at(db: Session, post: ProducerPost) -> int:
    from app.services.alert_sends import alert_reach_now

    return alert_reach_now(
        db,
        cast(UUID, post.producer_id),
        "new_post",
        cast("datetime | None", post.alert_due_at),
    )


def _orders_of(
    db: Session, producer_id: Any, user_ids: set[Any]
) -> list[tuple[Any, datetime]]:
    if not user_ids:
        return []
    rows = db.query(ProductOrder.user_id, ProductOrder.created_at).filter(
        ProductOrder.producer_id == producer_id,
        ProductOrder.user_id.in_(user_ids),
        ProductOrder.source == "site",
        ProductOrder.status.notin_(NOT_A_SALE),
        # The weekly job made it (product_order_create._creator): she did not
        # order after the alert. `repeat_id` can't tell, her first order has it.
        ~db.query(ProductOrderEvent)
        .filter(
            ProductOrderEvent.order_id == ProductOrder.id,
            ProductOrderEvent.from_status.is_(None),
            ProductOrderEvent.actor == "system",
        )
        .exists(),
    )
    return [(user_id, created_at) for user_id, created_at in rows]


def owner_post(db: Session, post: ProducerPost) -> OwnerPostOut:
    """One live post as its owner sees it in the list."""
    return next(p for p in owner_posts(db, post.producer_id) if p.id == post.id)


def _with_results(
    post: ProducerPost, sent_to: dict[Any, datetime], orders: Any
) -> OwnerPostOut:
    out = OwnerPostOut.model_validate(post)
    if not sent_to:
        out.alerted = 0 if post.alert_told_nobody else None
        return out
    out.alerted = len(sent_to)
    ordered = {
        user_id
        for user_id, ordered_at in orders
        if user_id in sent_to
        and sent_to[user_id] <= ordered_at < sent_to[user_id] + _ORDERED_WITHIN
    }
    # The owner sees who orders: a count that moves by one with an order names
    # the follower. So it shows once, when everyone's week is over, and a small
    # one (zero included) not at all. A 7-day update is gone by then.
    week_over = max(sent_to.values()) + _ORDERED_WITHIN <= utc_now()
    if week_over and len(ordered) >= RARE_BELOW:
        out.ordered_after = len(ordered)
    return out


# Sapir 30/12/2026: an update never wakes anyone, and none goes out on Shabbat
# or a holiday, whoever posted it.
_MORNING = time(8, 0)
_NIGHT = time(21, 0)


def alert_hold_until(now: datetime) -> datetime | None:
    """None: tell the followers now. Else the first 08:00 Israel outside
    Shabbat and the festivals."""
    local = as_utc(now).astimezone(ISRAEL_TZ)
    awake = _MORNING <= local.time() < _NIGHT
    if awake and rest_end_if_inside(now) is None:
        return None
    day = local.date() if local.time() < _MORNING else local.date() + timedelta(days=1)
    while True:
        morning = datetime.combine(day, _MORNING, ISRAEL_TZ)
        if rest_end_if_inside(morning) is None:
            return as_utc(morning)
        day += timedelta(days=1)


def _hidden_claim(producer: Any, body: str) -> bool:
    """MEH-2572: the page does not show this post, so nobody is sent to it."""
    return bool(kashrut_gated(producer) and text_claims(body))


def new_post_hold(producer: Any, body: str, now: datetime) -> datetime | None:
    """When a new update's alert waits until; None when it goes now or never."""
    return None if _hidden_claim(producer, body) else alert_hold_until(now)


def _alert_content(producer: Any, post: ProducerPost) -> Any:
    from app.schemas.schemas import AlertContent

    name = str(producer.name or "")
    slug = getattr(producer, "slug", None)
    preview = _first_line_preview(str(post.body))
    return AlertContent(
        title=f"עדכון חדש מ{name}" if name else "עדכון חדש מבית העסק",
        body=preview,
        whatsapp_line=preview,
        url=f"/{slug}#section-posts" if slug else f"/producer/{post.producer_id}",
        post_id=cast(UUID, post.id),
    )


def fire_new_post_alert(
    background_tasks: BackgroundTasks, db: Session, producer: Any, post: ProducerPost
) -> None:
    """Tell the people who saved the business, through the same bell as a new
    product or event (MEH-4569, Sapir 10/12: one place, not a second one).
    An update held for the morning is left to `send_held_alerts`.
    The caps per (user, business) apply inside fire_alerts: 24 hours
    over every alert type (MEH-1338) and a week over updates (MEH-4467), so
    three posts in one week send one message."""
    # REUSES: services/content_publish.py _fire_new_recipe_alert — lazy import
    # + BackgroundTasks fan-out; fire_alerts is fail-open end to end.
    if post.alert_due_at is not None or _hidden_claim(producer, str(post.body)):
        return
    background_tasks.add_task(
        _tell_now,
        db,
        cast(UUID, post.producer_id),
        _alert_content(producer, post),
    )


def _tell_now(db: Session, producer_id: UUID, content: Any) -> None:
    from app.services.alert_sends import fire_alerts

    if fire_alerts(db, producer_id, "new_post", content):
        _told_nobody(db, content.post_id)


def _told_nobody(db: Session, post_id: UUID) -> None:
    """Written after the send ended, never before: with no mark the owner is
    told nothing, so a send that was cut short never reads as «nobody»."""
    db.query(ProducerPost).filter(ProducerPost.id == post_id).update(
        {ProducerPost.alert_told_nobody: True}, synchronize_session=False
    )
    db.commit()


# Every held alert is due at 08:00; the later runs are for a server that was
# down at eight, and stop before noon.
HELD_ALERTS_CRON = "0,30 8-11 * * *"


def send_held_alerts(db: Session, now: datetime | None = None) -> int:
    """Send the alerts whose morning came, oldest update first. A deleted
    update has no row and one past its end is not on the page: neither is
    announced. An alert cut short is not sent again: some may have it."""
    from app.models import Producer
    from app.services.producer_listing import is_business_row
    from app.services.alert_sends import fire_alerts

    moment = now or utc_now()
    due = (
        db.query(ProducerPost.id)
        .filter(
            ProducerPost.alert_due_at <= moment,
            ProducerPost.alert_sent_at.is_(None),
            ProducerPost.expires_at > moment,
        )
        .order_by(ProducerPost.created_at)
        .all()
    )
    sent = 0
    for (post_id,) in due:
        # Taken before the send, so two servers during a release, or a crash
        # half way, never tell the same people twice.
        taken = (
            db.query(ProducerPost)
            .filter(ProducerPost.id == post_id, ProducerPost.alert_sent_at.is_(None))
            .update({ProducerPost.alert_sent_at: utc_now()}, synchronize_session=False)
        )
        db.commit()
        post = db.get(ProducerPost, post_id) if taken else None
        producer = db.get(Producer, post.producer_id) if post else None
        if post is None:
            continue
        if not is_business_row(producer) or _hidden_claim(producer, str(post.body)):
            _told_nobody(db, post_id)
            continue
        content = _alert_content(producer, post)
        if fire_alerts(db, cast(UUID, post.producer_id), "new_post", content):
            _told_nobody(db, post_id)
        sent += 1
    return sent


# REUSES: app/services/cart_reminder_job.py — heartbeat + fresh session, never
# raises into the scheduler thread.
@heartbeat(
    "held-post-alerts-morning",
    cron_monitor_config(HELD_ALERTS_CRON, timezone=str(ISRAEL_TZ)),
)
def run_held_post_alerts() -> None:
    """Send the alerts of updates posted at night, on Shabbat or a holiday."""
    from app.database import SessionLocal
    from app.services.alert_waiting import send_waiting

    # An alert a stopped server missed on Friday must not go out on Shabbat.
    if alert_hold_until(utc_now()) is not None:
        return
    db = SessionLocal()
    try:
        # Those that waited from before go first, or a new update would take
        # the customer's one WhatsApp of the day every morning.
        log.info("[POST-ALERTS] waiting alerts sent: %s", send_waiting(db))
        log.info("[POST-ALERTS] held alerts sent: %s", send_held_alerts(db))
    except Exception as exc:
        capture_background_exception(exc, task="held_post_alerts")
        log.error("[POST-ALERTS] run crashed", exc_info=True)
    finally:
        db.close()


def register_held_post_alerts(scheduler: Any) -> bool:
    """The alerts of updates posted at night, on Shabbat or a holiday."""
    from apscheduler.triggers.cron import CronTrigger

    scheduler.add_job(
        run_held_post_alerts,
        CronTrigger.from_crontab(HELD_ALERTS_CRON, timezone=ISRAEL_TZ),
        id="meh_4467_held_post_alerts",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=1800,
    )
    return True


_PREVIEW_CHARS = 120


def _first_line_preview(body: str) -> str:
    """The first line of the post, short enough for a push notification."""
    first = body.strip().splitlines()[0] if body.strip() else ""
    if len(first) <= _PREVIEW_CHARS:
        return first
    return first[: _PREVIEW_CHARS - 1].rstrip() + "…"
