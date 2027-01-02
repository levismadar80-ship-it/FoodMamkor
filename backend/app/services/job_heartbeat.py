"""
Module:   job_heartbeat
Purpose:  Give every APScheduler job a Sentry Crons heartbeat. When a job stops
          running (the scheduler did not start after a deploy, the thread died,
          a run hangs), Sentry raises a "missed check-in" issue. A job that is
          silent is no longer indistinguishable from a job that is healthy.
Touches:  Sentry (check-in envelopes via sentry_sdk.crons.capture_checkin).
          Production only (ENV or RAILWAY_ENVIRONMENT = production): staging redeploys many times a
          day and would page on every restart. No-op without
          BACKEND_SENTRY_DSN too.
Does NOT: guarantee the check-in ARRIVED. It is sent on a best-effort path and
          Sentry may drop it (rate limit, quota, network); the send failure is
          now LOGGED (MEH-3350) instead of swallowed in silence, because the one
          failure mode that actually happened was the one this file had made
          invisible. Does NOT detect a run that FAILED inside the job — each job swallows
          its own exceptions, so the check-in still says ok. Missed or hung
          runs are what this catches; failures keep reporting through
          capture_background_exception. Does NOT catch or report the job's
          own exceptions. Each job already swallows
          them and reports them via capture_background_exception
          (app/sentry.py). Does NOT register jobs; app/startup.py does, using
          the schedule constants below so the trigger and the monitor config
          come from one value.
Related:  app/startup.py (the five _run_*_job functions + add_job calls).
History:  MEH-3155 (creation, 14/11/2026: found by the repo health scan,
          MEH-3143). MEH-3350 (17/11/2026: the watchdog monitor read `error`
          with 114 of 118 check-ins missed over ten hours, while Railway's own
          logs showed the job running on time, every five minutes, in 10-60 ms.
          The job was healthy; the check-in was not arriving — and _safe_checkin
          caught every exception and returned None with no log line, so there
          was nothing to look at. See docs/audits/2026-11-sentry-crons.md).
          MEH-3515 (20/11/2026: the cause. app/sentry.py:before_send ran the
          MEH-2114 burst cap on check-ins too, all slugs sharing one empty
          fingerprint, so 3 per 6 h got through. Check-ins now bypass it).
          MEH-4146 (02/12/2026: each job runs in outbound_guard.scheduled_job,
          so outside production it sends no email or WhatsApp).
          MEH-4467 (29/12/2026: build_scheduler, the threads and lateness the
          jobs share. APScheduler's own defaults are ten threads, against two
          connections kept for jobs, and a grace of one second).
"""

from __future__ import annotations

import functools
import os
import time
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Any

import structlog
from apscheduler.executors.pool import ThreadPoolExecutor
from apscheduler.schedulers.background import BackgroundScheduler

from app.db_bulkhead import POOL_HEADROOM
from app.market import MARKET  # MEH-4444

log = structlog.get_logger("mehamakor.job_heartbeat")

# MEH-3155: one value per schedule. startup.py builds its CronTrigger /
# IntervalTrigger from these, and the monitor config below is built from the
# same value, so they cannot drift apart.
FOLLOWUP_CRON = "0 10 * * *"  # 13:00 Israel (MEH-539)
ANALYTICS_ROLLUP_CRON = "30 1 * * *"  # MEH-2283
RETENTION_PURGE_CRON = "30 2 * * *"  # MEH-2303
# 08:00/09:00 Israel: an expired group is told in the morning, not at night.
GROUP_BUY_EXPIRY_CRON = "0 6 * * *"  # MEH-3287
# MEH-4148: now the admin's morning digest, 08:00 Israel (Sapir 02/12).
ADMIN_PENDING_REMINDER_CRON = "0 8 * * *"
ADMIN_PENDING_REMINDER_TZ = MARKET.time_zone
# MEH-4089: the nightly duplicate-business scan, 03:15 UTC (05:15/06:15
# Israel), so the admin finds it before the 05:00 pending reminder.
IDENTITY_SCAN_CRON = "15 3 * * *"
# The 1st–3rd of the month, after the previous month closed on the Israel
# clock. Three mornings because there is no persistent jobstore: a restart over
# the 1st would otherwise lose the month. The service sends once per month.
BILLING_START_SIGNAL_CRON = "0 5 1-3 * *"  # MEH-3413
SEMANTIC_REFRESH_INTERVAL_MINUTES = 60  # MEH-4369: business embeddings
RESCUE_DIGEST_INTERVAL_MINUTES = 5  # MEH-2756
PRODUCT_ORDERS_INTERVAL_MINUTES = 2  # MEH-3296: order expiry + outbox tick
EMAIL_OUTBOX_INTERVAL_MINUTES = 1  # MEH-3535: the durable email queue
# Sunday 08:00 on the Israel clock (MEH-3079); the zone travels with the
# schedule so DST moves the UTC fire time, in the trigger and the monitor alike.
WEEKLY_OWNER_SUMMARY_CRON = "0 8 * * sun"
WEEKLY_OWNER_SUMMARY_TZ = MARKET.time_zone
# MEH-3312: the evening-before reminder, 17:00 on the Israel clock; noon on the
# eve of Shabbat or a festival, 21:00 when it is over (MEH-4467). The cron fires
# at all three and startup.py runs the job at the hour of that day only.
EVENING_REMINDER_HOUR = 17
REGISTRATION_REMINDER_CRON = "0 12,17,21 * * *"
REGISTRATION_REMINDER_TZ = MARKET.time_zone
# MEH-3610: the group-buy pickup reminder, the same hours.
GROUP_BUY_PICKUP_REMINDER_CRON = "0 12,17,21 * * *"
GROUP_BUY_PICKUP_REMINDER_TZ = MARKET.time_zone
# MEH-3962: «מחר אצלכם» to each business with orders tomorrow. It fires three
# times a day; services/owner_tomorrow_email.py sends only at the hour of that
# day (18:00, noon on the eve of Shabbat or a festival, 21:00 when it is over;
# hebrew_calendar.evening_hour says what happens when two rest days touch).
OWNER_TOMORROW_CRON = "0 12,18,21 * * *"
OWNER_TOMORROW_TZ = MARKET.time_zone
# MEH-4406: the owner's licence / kashrut certificate expiry email, 09:00 on
# the Israel clock (services/document_expiry_email.py skips Saturday).
DOCUMENT_EXPIRY_CRON = "0 9 * * *"
DOCUMENT_EXPIRY_TZ = MARKET.time_zone
# MEH-4467: an invite to the order staff that lapsed unanswered, 09:30 on the
# Israel clock (services/staff_invite_expiry.py skips Shabbat and festivals).
STAFF_INVITE_EXPIRY_CRON = "30 9 * * *"
STAFF_INVITE_EXPIRY_TZ = MARKET.time_zone
# MEH-4821: every connected Google Sheet, 09:50 on the Israel clock
# (services/catalog_daily.py).
SHEET_DAILY_CRON = "50 9 * * *"
SHEET_DAILY_TZ = MARKET.time_zone
# MEH-3180: the billing notice, its reminders and its end, 09:10 on the Israel
# clock (services/billing_notice.py skips Shabbat and festivals).
BILLING_NOTICE_CRON = "10 9 * * *"
BILLING_NOTICE_TZ = MARKET.time_zone
# MEH-3180 stage 4: the month's billing summary, 09:20, after the notices ended
# (services/billing_month.py skips Shabbat and festivals).
BILLING_MONTH_CRON = "20 9 * * *"
BILLING_MONTH_TZ = MARKET.time_zone
# MEH-3702: the morning-of reminder for a rescue bag reserved on an earlier
# day, 08:00 on the Israel clock. Once a day: see services/rescue_reminders.py.
RESCUE_REMINDER_CRON = "0 8 * * *"
RESCUE_REMINDER_TZ = MARKET.time_zone
# MEH-3805: the evening-before reminder for a bag whose window ends by 08:00.
RESCUE_EVENING_REMINDER_CRON = "0 20 * * *"
# MEH-3703: publish the weekly-routine bags that came into reach. Hourly, five
# past, so a restart loses at most an hour and midnight's new «מחר» is up by
# 00:05. Safe to rerun: a day that has any offer is left alone.
RESCUE_SCHEDULE_CRON = "5 * * * *"
RESCUE_SCHEDULE_TZ = MARKET.time_zone

# How late a check-in may be before Sentry calls it missed, and how long a
# run may take before Sentry calls it timed out. Daily jobs get two hours:
# the scheduler has no persistent jobstore, so a deploy restart spanning the
# fire time loses that run, and one slow deploy should not page anyone.
# A run lost to a restart IS a missed run; the alert is the point.
_DAILY_MARGIN_MIN = 120
_INTERVAL_MARGIN_MIN = 5
_MAX_RUNTIME_MIN = 30


def cron_monitor_config(crontab: str, timezone: str = "UTC") -> dict[str, Any]:
    return {
        "schedule": {"type": "crontab", "value": crontab},
        "timezone": timezone,
        "checkin_margin": _DAILY_MARGIN_MIN,
        "max_runtime": _MAX_RUNTIME_MIN,
    }


# How long after the server starts an interval job runs for the first time. An
# IntervalTrigger alone waits a whole interval, and nothing remembers the old
# server's last run, so a restart just before a run left almost two intervals
# between check-ins: the release of 29/12/2026 missed Sentry's limit by eight
# seconds. Not zero: the old server runs for about ten seconds beside the new
# one, and a job must not run on both.
FIRST_RUN_SECONDS = 30


def first_run_at() -> datetime:
    """`next_run_time=` of every interval job (tests/test_meh3155_job_heartbeat.py
    fails on one that is registered without it)."""
    return datetime.now(UTC) + timedelta(seconds=FIRST_RUN_SECONDS)


def interval_monitor_config(minutes: int) -> dict[str, Any]:
    return {
        "schedule": {"type": "interval", "value": minutes, "unit": "minute"},
        "checkin_margin": _INTERVAL_MARGIN_MIN,
        "max_runtime": _MAX_RUNTIME_MIN,
    }


# Every slug that reaches Sentry from this repo, and whether a monitor for it
# actually EXISTS there. Measured against the live Sentry org on 17/11/2026
# (MEH-3350): the account holds exactly ONE cron monitor, `auto-reply-watchdog`,
# because the Developer ($0) plan allows one and it is at 100% (MEH-3332).
#
# MEH-3332 (18/11): "unmonitored" below means by SENTRY. The seven are now
# watched for free instead: every run that returns is recorded, and
# services/job_staleness.py reports one that stops running (Sentry ops_alert,
# email when Sentry is off, MEH-3705).
#
# The other seven send check-ins for a monitor that was never created. That is not
# a code bug to fix here — it is a plan limit, and Sapir's to decide. It IS a
# fact the code used to hide: @heartbeat on a job reads as "this job is
# monitored", and for seven of eight that is false, so their silence raises
# nothing at all. tests/test_meh3350_heartbeat_logging.py asserts this list
# against the real @heartbeat call sites, so a NEW slug cannot be added without
# someone looking at this comment and deciding which bucket it is in.
MONITORED_SLUGS = frozenset({"auto-reply-watchdog"})

UNMONITORED_SLUGS = frozenset(
    {
        "onboarding-followups-daily",
        # MEH-3962: the owner's «tomorrow's orders» email. No Sentry monitor
        # (plan limit, MEH-3332).
        "owner-orders-tomorrow",
        "admin-pending-reminder-daily",
        "analytics-rollup-daily",
        "retention-purge-daily",
        "rescue-codes-digest",
        "weekly-owner-summary",
        # PR #4625 (group-buy expiry) and #4688 (this list's test) merged
        # separately, so the slug landed unclassified and pytest went red.
        # No Sentry monitor exists for it (plan limit, MEH-3332).
        "group-buy-expiry-daily",
        # MEH-3312: the evening-before reminder. No Sentry monitor (plan
        # limit, MEH-3332).
        "registration-reminder-daily",
        # MEH-3413: monthly billing-start signal. Same plan limit (MEH-3332).
        "billing-start-signal-monthly",
        # MEH-3296: on-site orders tick; flag-gated, no Sentry monitor (plan limit).
        "product-orders-tick",
        # MEH-3535: the email queue tick. No Sentry monitor (plan limit).
        "email-outbox-tick",
        # MEH-3610: the pickup reminder before a funded group's pickup. No
        # Sentry monitor (plan limit, MEH-3332).
        "group-buy-pickup-reminder-daily",
        # MEH-3702: the rescue bag morning reminder. No Sentry monitor (plan
        # limit, MEH-3332).
        "rescue-morning-reminder-daily",
        # MEH-3805: its evening-before twin. Same plan limit (MEH-3332).
        "rescue-evening-reminder-daily",
        # MEH-3703: the weekly-routine publisher. No Sentry monitor (plan
        # limit, MEH-3332).
        "rescue-schedule-publish-hourly",
        # MEH-4089: the nightly duplicate-business scan. Same plan limit
        # (MEH-3332).
        "identity-scan-nightly",
        # MEH-4369: the hourly meaning-search refresh; fail-open, a missed run
        # only delays new embeddings. Same plan limit (MEH-3332).
        "semantic-refresh-hourly",
        # MEH-4406: the licence / kashrut expiry reminder. Same plan limit
        # (MEH-3332).
        "document-expiry-daily",
        # MEH-4467: the daily «we deliver to your town now» catch-up. Same plan
        # limit (MEH-3332).
        "delivery-waitlist-daily",
        # MEH-4467: the weekly count of people. Same plan limit (MEH-3332).
        "people-count-weekly",
        # MEH-4467: staff invites that lapsed. Same plan limit (MEH-3332).
        "staff-invite-expiry-daily",
        # MEH-4821: a sheet that fails shows on its owner's dashboard.
        "sheet-daily",
        # MEH-4467: the updates held for the morning. Same plan limit (MEH-3332).
        "held-post-alerts-morning",
    }
)


def _capture_checkin(**kwargs: Any) -> str | None:
    """Indirection so tests can spy on check-ins without a Sentry client."""
    try:
        from sentry_sdk.crons import capture_checkin
    except ImportError:  # sentry optional at import time, like app/sentry.py
        log.warning(
            "heartbeat_sdk_missing",
            slug=kwargs.get("monitor_slug"),
            detail="sentry_sdk.crons is not importable, so no check-in was sent",
        )
        return None
    result: str | None = capture_checkin(**kwargs)
    return result


def _enabled() -> bool:
    # REUSES: backend/app/config.py:245 — production = ENV or Railway's own
    # RAILWAY_ENVIRONMENT (set by Railway itself, cannot be forgotten).
    return "production" in (
        os.getenv("ENV", "").strip().lower(),
        os.getenv("RAILWAY_ENVIRONMENT", "").strip().lower(),
    )


def heartbeat(
    slug: str,
    monitor_config: dict[str, Any],
    *,
    delivers_queued_mail: bool = False,
) -> Callable[[Callable[[], None]], Callable[[], None]]:
    """Wrap a scheduler job: in_progress check-in, run, then ok/error.

    MEH-4146: the job runs inside outbound_guard.scheduled_job, so outside
    production it sends no email and no WhatsApp. `delivers_queued_mail=True`
    is ONLY for a tick that delivers mail a request already queued (the
    outbox ticks): that mail was caused by a person and keeps the MEH-3402
    redirect. DO NOT set it on a job that writes its own messages.

    Interval jobs skip the in_progress check-in: at a 5-minute cadence it
    doubles the volume for nothing, and their runs are short. Daily jobs
    keep it, so a hung run is reported once max_runtime passes.

    The heartbeat must never break the job: a failure to send a check-in is
    swallowed. DO NOT move the job call inside that guard: the job's own
    exceptions must keep their existing path (MEH-3155).
    """
    track_start = monitor_config["schedule"]["type"] == "crontab"

    def decorate(raw_job: Callable[[], None]) -> Callable[[], None]:
        def job() -> None:
            if delivers_queued_mail:
                raw_job()
                return
            from app.services.outbound_guard import scheduled_job

            with scheduled_job(slug):
                raw_job()

        @functools.wraps(raw_job)
        def run() -> None:
            if not _enabled():
                job()
                return
            check_in_id = (
                _safe_checkin(
                    monitor_slug=slug,
                    status="in_progress",
                    monitor_config=monitor_config,
                )
                if track_start
                else None
            )
            started = time.monotonic()
            status = "error"
            try:
                job()
                status = "ok"
                # MEH-3332: the free monitor. Sentry's $0 plan holds one cron
                # monitor; job_staleness reports the others (MEH-3705: Sentry first).
                from app.services.job_staleness import record_ok

                record_ok(slug)
            finally:
                _safe_checkin(
                    monitor_slug=slug,
                    check_in_id=check_in_id,
                    status=status,
                    duration=time.monotonic() - started,
                    monitor_config=monitor_config,
                )

        # MEH-3332: job_staleness reads these off the registered jobs.
        run.heartbeat_slug = slug  # type: ignore[attr-defined]
        run.heartbeat_config = monitor_config  # type: ignore[attr-defined]
        # MEH-4146: read by tests/test_meh4146_staging_scheduled_mail.py.
        run.delivers_queued_mail = delivers_queued_mail  # type: ignore[attr-defined]
        return run

    return decorate


def _safe_checkin(**kwargs: Any) -> str | None:
    """Send a check-in. Never raise, but never fail SILENTLY either.

    MEH-3350: this used to be `except Exception: return None` with nothing else.
    When the watchdog's check-ins stopped arriving, the production logs held not
    one line about it, and the only visible symptom was a Sentry monitor
    claiming the JOB had stopped — which Railway's logs disproved. A heartbeat
    that cannot fail the job must still be able to tell you it failed.

    `log.warning` and not `capture_background_exception`: the thing that is
    broken is the path to Sentry, so reporting it to Sentry is the one channel
    that cannot be trusted here.
    """
    try:
        return _capture_checkin(**kwargs)
    except Exception as exc:  # noqa: BLE001 — a heartbeat must never fail the job
        log.warning(
            "heartbeat_checkin_failed",
            slug=kwargs.get("monitor_slug"),
            status=kwargs.get("status"),
            error=f"{type(exc).__name__}: {exc}",
            detail=(
                "the job itself ran; only its check-in did not reach Sentry. "
                "A Sentry 'missed check-in' issue for this slug is then about "
                "the telemetry, not about the job."
            ),
        )
        return None


# The short jobs that run every few minutes (order pushes, the email queue,
# the staleness check) have a thread of their own, so a long nightly job can
# delay other daily jobs but never an order.
TICKS = "ticks"
TICK_THREADS = 1

# With few threads a job waits its turn. Late is right, skipped is not: this is
# how late a job may start when its registration does not say.
DEFAULT_GRACE_SECONDS = 3600
TICK_GRACE_SECONDS = 300


def build_scheduler() -> BackgroundScheduler:
    """All threads together equal POOL_HEADROOM, the connections the request
    gate leaves free for jobs: one session a job. A job that sends mail opens a
    second one for a moment (email_log.record_send) and may wait for it like
    any late comer. Raise the threads only with POOL_HEADROOM."""
    return BackgroundScheduler(
        timezone="UTC",
        executors={
            "default": ThreadPoolExecutor(POOL_HEADROOM - TICK_THREADS),
            TICKS: ThreadPoolExecutor(TICK_THREADS),
        },
        job_defaults={"misfire_grace_time": DEFAULT_GRACE_SECONDS},
    )
