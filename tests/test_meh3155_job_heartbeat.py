"""
MEH-3155: every APScheduler job sends a Sentry Crons heartbeat.

Asserted against the REAL `app.startup._run_*_job` functions (the ones
`add_job` registers), with each job's service and the check-in sink
monkeypatched. Before MEH-3155 none of the five sent any check-in, so every
`test_job_sends_checkins` case fails on the old code (0 check-ins).
"""

from __future__ import annotations

from contextlib import nullcontext

import pytest

from app.config import WATCHDOG_INTERVAL_MINUTES
from app.config import settings
from app import startup
from app.services import job_heartbeat
from app.services import (
    billing_month,
    billing_notice,
    cart_reminder_job,
    cloudinary_usage_alert,
    delivery_waitlist,
    document_expiry_email,
    group_buy_pickup_reminder,
    producer_posts,
    registration_reminders,
    request_photo_purge,
    social_publisher,
    staff_invite_expiry,
    catalog_daily,
    holiday_campaigns_job,
    image_mirror,
    people_count_alert,
    product_order_practice,
    product_order_repeat_job,
)


class _NoopSession:
    def close(self) -> None:
        pass

    def rollback(self) -> None:
        pass


@pytest.fixture
def checkins(monkeypatch):
    sent: list[dict] = []

    def spy(**kwargs):
        sent.append(kwargs)
        return "cid-1"

    monkeypatch.setattr(job_heartbeat, "_capture_checkin", spy)
    monkeypatch.setenv("ENV", "development")
    monkeypatch.setenv("RAILWAY_ENVIRONMENT", "production")
    import app.database

    monkeypatch.setattr(app.database, "SessionLocal", lambda: _NoopSession())
    return sent


def _stub_services(monkeypatch):
    from app.services import (
        admin_pending_reminder,
        analytics_rollup,
        auto_reply_watchdog,
        billing_start_signal,
        changes_reminder,
        group_buy_expiry,
        group_buy_pickup_reminder,
        onboarding_followup,
        pending_nudge,
        registration_reminders,
        rescue_digest,
        rescue_reminders,
        retention_purge,
        weekly_owner_summary,
    )

    # The stub session has no database, so the lock is always free here;
    # tests/test_jobs_on_two_servers.py runs the real one.
    from app.services import nightly_reported

    monkeypatch.setattr(nightly_reported, "scan_lock", lambda db, key: nullcontext(True))
    monkeypatch.setattr(onboarding_followup, "send_due_followups", lambda db: {})
    # MEH-4089: the nightly duplicate-business scan.
    from app.services import identity_nightly_scan

    monkeypatch.setattr(identity_nightly_scan, "run_nightly_scan", lambda db: 0)
    monkeypatch.setattr(
        admin_pending_reminder, "send_admin_pending_reminder", lambda db: 0
    )
    monkeypatch.setattr(
        billing_start_signal, "send_billing_start_signal", lambda db: False
    )
    monkeypatch.setattr(pending_nudge, "send_pending_nudges", lambda db: {})
    monkeypatch.setattr(changes_reminder, "send_changes_reminders", lambda db: 0)
    monkeypatch.setattr(auto_reply_watchdog, "run_watchdog", lambda db: {})
    monkeypatch.setattr(analytics_rollup, "run_rollup", lambda db: {})
    monkeypatch.setattr(retention_purge, "run_purge", lambda db: {})
    from app.services import semantic_search  # MEH-4369

    monkeypatch.setattr(semantic_search, "refresh_embeddings", lambda db: {})
    monkeypatch.setattr(group_buy_expiry, "expire_unfunded_group_buys", lambda db: 0)
    monkeypatch.setattr(
        group_buy_pickup_reminder, "send_pickup_reminders", lambda db: 0
    )
    monkeypatch.setattr(rescue_digest, "send_rescue_digests", lambda db: {})
    # MEH-3702: the rescue morning reminder.
    monkeypatch.setattr(
        rescue_reminders, "queue_morning_reminders", lambda db, **kw: {}
    )
    monkeypatch.setattr(  # MEH-3805: its evening twin
        rescue_reminders, "queue_evening_reminders", lambda db, **kw: {}
    )
    monkeypatch.setattr(
        registration_reminders, "send_registration_reminders", lambda db: 0
    )
    monkeypatch.setattr(registration_reminders, "send_review_requests", lambda db: 0)
    monkeypatch.setattr(
        weekly_owner_summary, "send_weekly_summaries", lambda db, now=None: {}
    )
    from app.services import product_order_outbox, product_order_sweeper

    monkeypatch.setattr(product_order_sweeper, "expire_due", lambda db: 0)
    monkeypatch.setattr(product_order_outbox, "dispatch_due", lambda db: 0)
    # MEH-3933: the weekly repeat orders.
    from app.services import product_order_repeat

    monkeypatch.setattr(product_order_repeat, "run_due", lambda db: {})
    # Refs MEH-4069: the hourly cart reminder.
    from app.services import cart_reminder

    monkeypatch.setattr(cart_reminder, "send_due_reminders", lambda db: {})
    # MEH-3327: the brand-post publisher.
    monkeypatch.setattr(social_publisher, "publish_due_posts", lambda db: 0)
    # MEH-4467: the updates held for the morning.
    monkeypatch.setattr(producer_posts, "send_held_alerts", lambda db: 0)


JOBS = [
    (
        "_run_followup_job",
        "onboarding-followups-daily",
        "crontab",
        job_heartbeat.FOLLOWUP_CRON,
    ),
    (
        "_run_admin_pending_reminder_job",
        "admin-pending-reminder-daily",
        "crontab",
        job_heartbeat.ADMIN_PENDING_REMINDER_CRON,
    ),
    (
        "_run_identity_scan_job",
        "identity-scan-nightly",
        "crontab",
        job_heartbeat.IDENTITY_SCAN_CRON,
    ),
    (
        "_run_billing_start_signal_job",
        "billing-start-signal-monthly",
        "crontab",
        job_heartbeat.BILLING_START_SIGNAL_CRON,
    ),
    (
        "_run_watchdog_job",
        "auto-reply-watchdog",
        "interval",
        WATCHDOG_INTERVAL_MINUTES,
    ),
    (
        "_run_analytics_rollup_job",
        "analytics-rollup-daily",
        "crontab",
        job_heartbeat.ANALYTICS_ROLLUP_CRON,
    ),
    (
        "_run_retention_purge_job",
        "retention-purge-daily",
        "crontab",
        job_heartbeat.RETENTION_PURGE_CRON,
    ),
    (
        "_run_semantic_refresh_job",
        "semantic-refresh-hourly",
        "interval",
        job_heartbeat.SEMANTIC_REFRESH_INTERVAL_MINUTES,
    ),
    (
        "_run_group_buy_expiry_job",
        "group-buy-expiry-daily",
        "crontab",
        job_heartbeat.GROUP_BUY_EXPIRY_CRON,
    ),
    (
        "_run_rescue_digest_job",
        "rescue-codes-digest",
        "interval",
        job_heartbeat.RESCUE_DIGEST_INTERVAL_MINUTES,
    ),
    (
        "_run_rescue_morning_reminder_job",
        "rescue-morning-reminder-daily",
        "crontab",
        job_heartbeat.RESCUE_REMINDER_CRON,
    ),
    (
        "_run_rescue_evening_reminder_job",
        "rescue-evening-reminder-daily",
        "crontab",
        job_heartbeat.RESCUE_EVENING_REMINDER_CRON,
    ),
    (
        "_run_rescue_schedule_job",
        "rescue-schedule-publish-hourly",
        "crontab",
        job_heartbeat.RESCUE_SCHEDULE_CRON,
    ),
    (
        "_run_weekly_owner_summary_job",
        "weekly-owner-summary",
        "crontab",
        job_heartbeat.WEEKLY_OWNER_SUMMARY_CRON,
    ),
    (
        "run_registration_reminder_job",
        "registration-reminder-daily",
        "crontab",
        job_heartbeat.REGISTRATION_REMINDER_CRON,
    ),
    (
        "run_group_buy_pickup_reminder_job",
        "group-buy-pickup-reminder-daily",
        "crontab",
        job_heartbeat.GROUP_BUY_PICKUP_REMINDER_CRON,
    ),
    (
        "_run_owner_tomorrow_job",
        "owner-orders-tomorrow",
        "crontab",
        job_heartbeat.OWNER_TOMORROW_CRON,
    ),
    # MEH-4406: own module (moved out of startup to keep it under the cap).
    (
        "run_document_expiry_job",
        "document-expiry-daily",
        "crontab",
        job_heartbeat.DOCUMENT_EXPIRY_CRON,
    ),
    (
        "run_held_post_alerts",
        "held-post-alerts-morning",
        "crontab",
        producer_posts.HELD_ALERTS_CRON,
    ),
    # MEH-4467: own module.
    (
        "run_delivery_waitlist_catchup",
        "delivery-waitlist-daily",
        "crontab",
        delivery_waitlist.WAITLIST_CATCHUP_CRON,
    ),
    (
        "run_staff_invite_expiry_job",
        "staff-invite-expiry-daily",
        "crontab",
        job_heartbeat.STAFF_INVITE_EXPIRY_CRON,
    ),
    # MEH-4821: own module.
    (
        "run_sheet_daily_job",
        "sheet-daily",
        "crontab",
        job_heartbeat.SHEET_DAILY_CRON,
    ),
    # MEH-3180: own module; sends nothing while BILLING_NOTICES_OPEN is off.
    (
        "run_billing_notice_job",
        "billing-notice-daily",
        "crontab",
        job_heartbeat.BILLING_NOTICE_CRON,
    ),
    (
        "run_billing_month_job",
        "billing-month-daily",
        "crontab",
        job_heartbeat.BILLING_MONTH_CRON,
    ),
    (
        "_run_product_order_jobs",
        "product-orders-tick",
        "interval",
        job_heartbeat.PRODUCT_ORDERS_INTERVAL_MINUTES,
    ),
    (
        "_run_email_outbox_job",
        "email-outbox-tick",
        "interval",
        job_heartbeat.EMAIL_OUTBOX_INTERVAL_MINUTES,
    ),
    # MEH-3933: lives in its own module, not in startup (see _job below).
    (
        "run_order_repeats",
        "order-repeats-hourly",
        "crontab",
        product_order_repeat_job.REPEAT_CRON,
    ),
    # Refs MEH-4069: own module, behind the ordering flag like the repeats.
    (
        "run_cart_reminders",
        "cart-reminders-hourly",
        "crontab",
        cart_reminder_job.REMINDER_CRON,
    ),
    # MEH-4467: the hourly test order, production only.
    (
        "run_order_check",
        "order-check-hourly",
        "crontab",
        product_order_practice.ORDER_CHECK_CRON,
    ),
    # MEH-4189: own module, production only.
    (
        "run_cloudinary_usage_check",
        "cloudinary-usage-daily",
        "crontab",
        cloudinary_usage_alert.ALERT_CRON,
    ),
    # MEH-4467: own module, production only.
    (
        "run_people_count_check",
        "people-count-weekly",
        "crontab",
        people_count_alert.COUNT_CRON,
    ),
    # MEH-4399: own module, production only.
    (
        "run_request_photo_purge",
        "request-photo-purge-weekly",
        "crontab",
        request_photo_purge.PURGE_CRON,
    ),
    # MEH-3327: own module, production only.
    (
        "run_social_publish_job",
        "social-publish-noon",
        "crontab",
        social_publisher.PUBLISH_CRON,
    ),
    # MEH-4210: own module, always registered (sends only approved campaigns).
    (
        "run_holiday_campaigns",
        "holiday-campaigns-hourly",
        "crontab",
        holiday_campaigns_job.CAMPAIGN_CRON,
    ),
    # MEH-4190: own module, production only; R2 unset here, so a no-op run.
    (
        "run_image_mirror_sweep",
        "image-mirror-nightly",
        "crontab",
        image_mirror.SWEEP_CRON,
    ),
    (
        "run_new_image_copies",
        "image-mirror-hourly",
        "crontab",
        image_mirror.NEW_IMAGES_CRON,
    ),
]


def _job(func_name: str):
    """A job is a startup function, or (MEH-3933) its own module's."""
    for module in (
        startup,
        billing_month,
        billing_notice,
        product_order_practice,
        product_order_repeat_job,
        cart_reminder_job,
        catalog_daily,
        cloudinary_usage_alert,
        delivery_waitlist,
        document_expiry_email,
        group_buy_pickup_reminder,
        holiday_campaigns_job,
        image_mirror,
        people_count_alert,
        producer_posts,
        registration_reminders,
        request_photo_purge,
        social_publisher,
        staff_invite_expiry,
    ):
        if hasattr(module, func_name):
            return getattr(module, func_name)
    raise AttributeError(func_name)


@pytest.mark.parametrize("job", JOBS, ids=[j[0] for j in JOBS])
def test_job_sends_checkins(monkeypatch, checkins, job):
    func_name, slug, kind, value = job
    _stub_services(monkeypatch)
    _job(func_name)()

    # Daily jobs open with in_progress (hung-run detection); 5-minute jobs
    # send only the closing check-in.
    if kind == "crontab":
        assert [c["status"] for c in checkins] == ["in_progress", "ok"]
        assert checkins[1]["check_in_id"] == "cid-1"
    else:
        assert [c["status"] for c in checkins] == ["ok"]
    assert {c["monitor_slug"] for c in checkins} == {slug}
    schedule = checkins[-1]["monitor_config"]["schedule"]
    assert schedule["type"] == kind
    assert schedule["value"] == value


def test_failed_checkin_never_breaks_the_job(monkeypatch):
    ran: list[bool] = []

    def boom(**_kwargs):
        raise RuntimeError("sentry down")

    monkeypatch.setattr(job_heartbeat, "_capture_checkin", boom)

    @job_heartbeat.heartbeat("x", job_heartbeat.interval_monitor_config(5))
    def job() -> None:
        ran.append(True)

    job()
    assert ran == [True]


def test_job_exception_reports_error_and_propagates(monkeypatch, checkins):
    @job_heartbeat.heartbeat("x", job_heartbeat.cron_monitor_config("0 10 * * *"))
    def job() -> None:
        raise ValueError("job bug")

    with pytest.raises(ValueError):
        job()
    assert [c["status"] for c in checkins] == ["in_progress", "error"]


def test_no_checkins_outside_production(monkeypatch, checkins):
    monkeypatch.setenv("ENV", "staging")
    monkeypatch.setenv("RAILWAY_ENVIRONMENT", "staging")
    _stub_services(monkeypatch)
    startup._run_analytics_rollup_job()
    assert checkins == []


def test_real_sdk_builds_a_check_in_event(monkeypatch):
    """The real capture_checkin accepts our kwargs and emits a check_in event
    carrying the monitor config (guards an SDK rename that the spies miss)."""
    import sentry_sdk

    events: list[dict] = []
    monkeypatch.setattr(sentry_sdk, "capture_event", lambda e, **_: events.append(e))
    cfg = job_heartbeat.cron_monitor_config(job_heartbeat.FOLLOWUP_CRON)
    job_heartbeat._capture_checkin(
        monitor_slug="s", status="ok", duration=1.0, monitor_config=cfg
    )
    assert events[0]["type"] == "check_in"
    assert events[0]["monitor_slug"] == "s"
    assert events[0]["monitor_config"] == cfg


def _registered(monkeypatch, *, flags_on: bool):
    jobs = _registered_jobs(monkeypatch, flags_on=flags_on)
    return {j.func.__name__: j.trigger for j in jobs}


def _registered_jobs(monkeypatch, *, flags_on: bool):
    from apscheduler.schedulers.background import BackgroundScheduler

    from app.services import rescue_digest

    monkeypatch.setattr(startup.settings, "watchdog_enabled", flags_on)
    # MEH-3630: the staging-only reset job stays out of these exact sets.
    monkeypatch.setattr(startup.settings, "railway_environment", "")
    monkeypatch.setattr(startup.settings, "rescue_bags_enabled", flags_on)
    # MEH-4369: the semantic refresh registers only with a Gemini key.
    monkeypatch.setattr(startup.settings, "gemini_api_key", "k" if flags_on else "")
    monkeypatch.setattr(rescue_digest, "digest_enabled", lambda: flags_on)
    from app.services import weekly_owner_summary

    monkeypatch.setattr(weekly_owner_summary, "summary_enabled", lambda: flags_on)

    monkeypatch.setattr(settings, "product_orders_enabled", flags_on, raising=False)
    # MEH-4189: the Cloudinary usage check is gated on production, not a flag.
    from app.services import outbound_guard

    monkeypatch.setattr(outbound_guard, "is_production", lambda: flags_on)
    # The boot catch-up is a one-off DateTrigger, not the schedule the monitor
    # announces; keep it out so this test sees only the recurring jobs.
    monkeypatch.setattr(weekly_owner_summary, "catchup_due", lambda now: False)
    sched = BackgroundScheduler(timezone="UTC")
    startup.register_scheduler_jobs(sched)  # never started
    return sched.get_jobs()


def test_registered_triggers_match_monitor_configs(monkeypatch, checkins):
    """Each REGISTERED trigger fires on the schedule its monitor announces."""
    from apscheduler.triggers.cron import CronTrigger

    triggers = _registered(monkeypatch, flags_on=True)
    _stub_services(monkeypatch)
    # MEH-3332: the overdue-job checker is registered too and is deliberately
    # not a @heartbeat job (tests/test_meh3332_job_staleness.py covers it).
    assert set(triggers) - {"_run_job_staleness_check"} == {j[0] for j in JOBS}
    for func_name, _slug, kind, _value in JOBS:
        checkins.clear()
        _job(func_name)()
        schedule = checkins[-1]["monitor_config"]["schedule"]
        trig = triggers[func_name]
        if kind == "crontab":
            expected = CronTrigger.from_crontab(
                schedule["value"], timezone=checkins[-1]["monitor_config"]["timezone"]
            )
            assert str(trig) == str(expected), func_name
        else:
            assert trig.interval.total_seconds() == schedule["value"] * 60, func_name


def test_an_interval_job_runs_soon_after_the_server_starts(monkeypatch):
    """29/12/2026: a release restarted the server just before the watchdog's run.
    The new one waited five full minutes, and Sentry reported a missed check-in."""
    from datetime import UTC, datetime, timedelta

    from apscheduler.triggers.interval import IntervalTrigger

    start = datetime.now(UTC)
    jobs = [
        j
        for j in _registered_jobs(monkeypatch, flags_on=True)
        if isinstance(j.trigger, IntervalTrigger)
    ]
    assert {"_run_watchdog_job", "_run_email_outbox_job"} <= {
        j.func.__name__ for j in jobs
    }
    for j in jobs:
        first = getattr(j, "next_run_time", None)
        assert first, f"{j.func.__name__}: add next_run_time=first_run_at()"
        # Late enough for the old server to stop, early enough for the monitor.
        wait = first - start
        assert timedelta(seconds=15) <= wait <= timedelta(seconds=60), j.func.__name__
        # The run after it is one interval later, not two.
        after = j.trigger.get_next_fire_time(first, first)
        assert after - first == j.trigger.interval, j.func.__name__


def test_flagged_jobs_absent_when_flags_off(monkeypatch):
    """No registration, so no check-in, so no monitor and no false alert."""
    triggers = _registered(monkeypatch, flags_on=False)
    assert "_run_watchdog_job" not in triggers
    assert "_run_rescue_digest_job" not in triggers
    assert "_run_rescue_morning_reminder_job" not in triggers  # MEH-3702
    assert "_run_rescue_evening_reminder_job" not in triggers  # MEH-3805
    assert "_run_rescue_schedule_job" not in triggers  # MEH-3703
    assert "_run_weekly_owner_summary_job" not in triggers
    assert "_run_product_order_jobs" not in triggers  # MEH-3296
    assert "run_order_repeats" not in triggers  # MEH-3933
    assert "run_cart_reminders" not in triggers  # Refs MEH-4069
    assert "run_order_check" not in triggers  # MEH-4467
    assert "run_cloudinary_usage_check" not in triggers  # MEH-4189
    assert "run_people_count_check" not in triggers  # MEH-4467
    assert "run_image_mirror_sweep" not in triggers  # MEH-4190
    assert "run_new_image_copies" not in triggers
    assert "run_request_photo_purge" not in triggers  # MEH-4399
    assert "run_social_publish_job" not in triggers  # MEH-3327
    assert "_run_semantic_refresh_job" not in triggers  # MEH-4369
    flagged = {
        "_run_watchdog_job",
        "_run_rescue_digest_job",
        "_run_rescue_morning_reminder_job",
        "_run_rescue_evening_reminder_job",
        "_run_rescue_schedule_job",
        "_run_weekly_owner_summary_job",
        "_run_product_order_jobs",
        "run_order_repeats",
        "run_cart_reminders",
        "run_order_check",
        "run_cloudinary_usage_check",
        "run_people_count_check",
        "run_image_mirror_sweep",
        "run_new_image_copies",
        "run_request_photo_purge",
        "run_social_publish_job",
        "_run_semantic_refresh_job",
    }
    assert set(triggers) == {j[0] for j in JOBS} - flagged
