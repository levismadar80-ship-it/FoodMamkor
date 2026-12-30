# guard-ok: typed below; Sapir adds this file to [tool.mypy].files (pyproject.toml is hers)
"""
Module:   producer_posts_job
Purpose:  Every 5 minutes, put on the page the updates whose chosen time has
          come, and then tell the people who saved the business (MEH-4467).
Rules:    - A row is claimed under a lock and `publish_at` is cleared in the
            same commit, so two runs never publish or alert twice. The alert
            comes after the commit: a crash between them loses one alert and
            never sends it twice.
          - The days it stays are counted from the moment it went up, also when
            the job was late.
Touches:  DB table producer_posts; the follower alert (routers/alerts.py).
Does NOT: check the text (it was checked when she wrote it) or refresh the page
          cache (services/page_revalidate.py listens to the commit).
Related:  app/services/producer_posts.py (what the page shows, the alert's
          words), app/startup.py (register_scheduler_jobs).
History:  MEH-4467 (creation; Sapir 30/12/2026).
"""

import logging
from typing import Any

from sqlalchemy.orm import Session

from app.market import MARKET
from app.models.producer_posts import ProducerPost
from app.sentry import capture_background_exception
from app.services.job_heartbeat import cron_monitor_config, heartbeat
from app.services.producer_posts import post_alert
from app.utils.clock import utc_now

log = logging.getLogger(__name__)

JOB_ID = "meh_4467_scheduled_posts"
PUBLISH_CRON = "*/5 * * * *"


def _claim_next(db: Session) -> ProducerPost | None:
    now = utc_now()
    post = (
        db.query(ProducerPost)
        .filter(ProducerPost.publish_at <= now)
        .order_by(ProducerPost.publish_at, ProducerPost.id)
        .with_for_update(skip_locked=True)
        .first()
    )
    if post is None:
        db.rollback()
        return None
    stays = post.expires_at - post.publish_at
    post.created_at = now  # type: ignore[assignment]
    post.expires_at = now + stays  # type: ignore[assignment]
    post.publish_at = None  # type: ignore[assignment]
    db.commit()
    return post


def publish_due_updates(db: Session) -> int:
    """Publish every update whose time has come; how many went up."""
    from app.routers.alerts import fire_alerts

    done = 0
    while (post := _claim_next(db)) is not None:
        done += 1
        # One update that fails (deleted this very moment) must not hold back
        # the others whose time has come.
        try:
            if post.producer.status != "approved" or post.alert_held:
                continue
            content = post_alert(post.producer, post)
            if content is not None:
                fire_alerts(db, post.producer.id, "new_post", content)
        except Exception as exc:
            db.rollback()
            capture_background_exception(exc, task="scheduled_posts")
            log.error("[SCHEDULED-POSTS] an alert failed", exc_info=True)
    return done


# REUSES: app/services/cart_reminder_job.py — heartbeat + fresh session,
# never raises into the scheduler thread.
@heartbeat(
    "scheduled-posts", cron_monitor_config(PUBLISH_CRON, timezone=MARKET.time_zone)
)
def run_scheduled_posts() -> None:
    from app.database import SessionLocal

    db = SessionLocal()
    try:
        done = publish_due_updates(db)
        if done:
            log.info("[SCHEDULED-POSTS] published %d", done)
    except Exception as exc:
        capture_background_exception(exc, task="scheduled_posts")
        log.error("[SCHEDULED-POSTS] run crashed", exc_info=True)
    finally:
        db.close()


def register_scheduled_posts(scheduler: Any) -> None:
    from apscheduler.triggers.cron import CronTrigger

    scheduler.add_job(
        run_scheduled_posts,
        CronTrigger.from_crontab(PUBLISH_CRON, timezone=MARKET.time_zone),
        id=JOB_ID,
        replace_existing=True,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=240,
    )
