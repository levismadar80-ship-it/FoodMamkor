"""
Module:   cloudinary_usage_alert
Purpose:  Once a day, read how much of the Cloudinary plan's monthly credits is
          spent and email the admin at 75% or more, so the plan is upgraded or
          the traffic found before Cloudinary disables the account and every
          image on the site returns 401 (docs/SYSTEM_MAP.md «What gives first»).
          Also says when one day's traffic jumps far above the week before it,
          however much of the plan is left.
Touches:  Cloudinary Admin API (nine `usage` reads a day), Resend via
          services/email.py (one email to ADMIN_EMAIL), Sentry via
          services/ops_alert.py (one tagged warning).
Does NOT: change anything in Cloudinary, shrink images (lib/cloudinary.js
          does, MEH-2001), or run outside production: staging may share the
          cloud and would alert twice (registration is skipped there).
Related:  app/startup.py `register_scheduler_jobs` (calls register_cloudinary_usage_check);
          app/routers/upload.py:168 (the same cloudinary.config call);
          app/services/job_staleness.py:139 (the email + ops_alert shape).
History:  MEH-4189 (creation, 02/12/2026: 62.9% of 25 credits measured, no
          check anywhere; the account was suspended once before, MEH-2001).
          MEH-4189 (26/12): the daily jump. Traffic rose from 0.19 to 2.1 GB a
          day on 22-23/12 while the 75% email had gone out every morning since
          9/12 with the same words, so nobody saw that something had changed.
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from datetime import UTC, date, datetime, timedelta
from statistics import median
from typing import Any

from app.market import MARKET  # MEH-4444
from app.cloudinary_utils import configure_cloudinary  # MEH-4443
from app.config import settings
from app.services.job_heartbeat import cron_monitor_config, heartbeat
from app.services.ops_alert import report_ops_alert

log = logging.getLogger(__name__)

JOB_ID = "meh_4189_cloudinary_usage_alert"
ALERT_CRON = "0 9 * * *"
ALERT_TZ = MARKET.time_zone
#: Sapir's threshold (02/12/2026): alert at 75% of the plan's credits.
ALERT_AT_PERCENT = 75.0
#: A day counts as a jump when it is at least this many times the middle day of
#: the week before AND at least JUMP_MIN_BYTES. The middle day, not the mean:
#: one bad day does not hide the next. 22/12/2026 was 3.1 times, at 0.59 GB.
JUMP_TIMES = 2.0
JUMP_MIN_BYTES = 400_000_000
JUMP_COMPARE_DAYS = 7

Usage = dict[str, Any]


def _fetch_usage() -> Usage:
    """The Admin API `usage` report. Raises on any API or network error."""
    import cloudinary
    import cloudinary.api

    configure_cloudinary()
    return dict(cloudinary.api.usage())


def _fetch_day_bytes(day: date) -> int:
    """Bytes delivered on one UTC day. Raises on any API or network error.

    DO NOT pass the date as text: the SDK sends text as it is, and the API
    wants dd-mm-yyyy, which the SDK makes only from a date."""
    import cloudinary.api

    configure_cloudinary()
    return int(cloudinary.api.usage(date=day)["bandwidth"]["usage"])


def credits_percent(usage: Usage) -> float | None:
    """`credits.used_percent` as a number, or None when the report has none
    (a plan billed by another unit, or an answer that is not a usage report)."""
    credits = usage.get("credits")
    if not isinstance(credits, dict):
        return None
    pct = credits.get("used_percent")
    return float(pct) if isinstance(pct, int | float) else None


def _send_alert(pct: float, usage: Usage) -> None:
    from app.services.email import send_email

    credits = usage.get("credits") or {}
    used, limit = credits.get("usage"), credits.get("limit")
    # A report with the percent but no usage/limit still alerts, without them.
    detail = f" ({used} מתוך {limit} קרדיטים)" if used is not None and limit else ""
    report_ops_alert(
        "cloudinary-usage",
        "credits",
        f"Cloudinary credits at {pct:.0f}%",
        {"usage": used, "limit": limit, "plan": usage.get("plan")},
    )
    # MEH-4189: an email, not only Sentry: this is a billing decision for the
    # admin (ops_alert.py: billing still emails), and it is urgent tier.
    if not settings.admin_email:
        log.warning("[CLOUDINARY-USAGE] ADMIN_EMAIL not set — %.0f%%, no email", pct)
        return
    send_email(
        settings.admin_email,
        f"מהמקור - נוצלו {pct:.0f}% ממכסת התמונות ב-Cloudinary",
        f"נוצלו {pct:.0f}% מהמכסה החודשית של Cloudinary{detail}.\n"
        "כשהמכסה נגמרת, Cloudinary משביתה את החשבון וכל התמונות באתר מפסיקות להיטען.\n\n"
        "מה אפשר לעשות: לשדרג את התוכנית ב-Cloudinary, או לבדוק בדוחות שלה מה צורך "
        "את רוב התעבורה.\n"
        "המייל הזה נשלח פעם ביום, כל עוד הניצול 75% ומעלה.",
        kind="admin_ops_alert",
    )


def check_usage(fetch: Callable[[], Usage] = _fetch_usage) -> float | None:
    """One check. Returns the percent read, or None when there was nothing to
    read. Never raises: the scheduler thread must not die."""
    if not settings.cloudinary_cloud_name:
        return None
    try:
        usage = fetch()
    except Exception as exc:  # noqa: BLE001 — a check reports, never raises
        log.warning("[CLOUDINARY-USAGE] usage read failed: %s", type(exc).__name__)
        report_ops_alert(
            "cloudinary-usage",
            "read-failed",
            "Cloudinary usage read failed",
            {"error": type(exc).__name__},
        )
        return None
    pct = credits_percent(usage)
    if pct is None:
        log.warning("[CLOUDINARY-USAGE] no credits.used_percent in the report")
        return None
    log.info("[CLOUDINARY-USAGE] credits at %.1f%%", pct)
    if pct >= ALERT_AT_PERCENT:
        _send_alert(pct, usage)
    return pct


def _send_jump_alert(day: date, sent: int, usual: float) -> None:
    from app.services.email import send_email

    gb, usual_gb = sent / 1e9, usual / 1e9
    report_ops_alert(
        "cloudinary-usage",
        "daily-jump",
        "Cloudinary traffic jumped in one day",
        {"day": day.isoformat(), "gb": round(gb, 2), "usual_gb": round(usual_gb, 2)},
    )
    if not settings.admin_email:
        log.warning("[CLOUDINARY-USAGE] ADMIN_EMAIL not set — jump, no email")
        return
    send_email(
        settings.admin_email,
        "מהמקור - קפיצה חדה בשימוש ב-Cloudinary",
        f"ב-{day:%d/%m} נצרכו {gb:.2f} ג׳יגה-בייט של תמונות מ-Cloudinary. "
        f"ביום רגיל בשבוע שלפני כן נצרכו {usual_gb:.2f}.\n"
        "זה בדרך כלל אומר שתמונה באתר נטענת מ-Cloudinary ולא מהעותק שלנו, "
        "ולכן כדאי לבדוק מה השתנה באתר באותו יום.",
        kind="admin_ops_alert",
    )


def check_daily_jump(
    fetch_day: Callable[[date], int] = _fetch_day_bytes, today: date | None = None
) -> bool:
    """True when yesterday's traffic was a jump (and was reported). Never raises."""
    if not settings.cloudinary_cloud_name:
        return False
    # UTC, as Cloudinary counts its days; yesterday is over by 09:00 Israel.
    yesterday = (today or datetime.now(UTC).date()) - timedelta(days=1)
    try:
        sent = fetch_day(yesterday)
        usual = median(
            fetch_day(yesterday - timedelta(days=n))
            for n in range(1, JUMP_COMPARE_DAYS + 1)
        )
    except Exception as exc:  # noqa: BLE001 — a check reports, never raises
        log.warning("[CLOUDINARY-USAGE] daily read failed: %s", type(exc).__name__)
        report_ops_alert(
            "cloudinary-usage",
            "daily-read-failed",
            "Cloudinary daily usage read failed",
            {"error": type(exc).__name__},
        )
        return False
    log.info("[CLOUDINARY-USAGE] %s: %d bytes, usual %d", yesterday, sent, usual)
    if sent < JUMP_MIN_BYTES or sent < JUMP_TIMES * usual:
        return False
    _send_jump_alert(yesterday, sent, usual)
    return True


@heartbeat("cloudinary-usage-daily", cron_monitor_config(ALERT_CRON, timezone=ALERT_TZ))
def run_cloudinary_usage_check() -> None:
    """The daily job."""
    check_usage()
    check_daily_jump()


def register_cloudinary_usage_check(scheduler: Any) -> bool:
    """Add the daily job, production only (see Does NOT)."""
    from apscheduler.triggers.cron import CronTrigger

    from app.services.outbound_guard import is_production

    if not is_production():
        return False
    scheduler.add_job(
        run_cloudinary_usage_check,
        CronTrigger.from_crontab(ALERT_CRON, timezone=ALERT_TZ),
        id=JOB_ID,
        replace_existing=True,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=3600,
    )
    log.info("[CLOUDINARY-USAGE] job registered (%s %s)", ALERT_CRON, ALERT_TZ)
    return True
