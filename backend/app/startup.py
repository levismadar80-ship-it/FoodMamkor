from collections.abc import AsyncIterator
import asyncio
import os
from typing import Any
from contextlib import asynccontextmanager, nullcontext
from datetime import datetime, timezone
from urllib.parse import urlparse

import structlog
from fastapi import FastAPI

from app.config import settings
from app.market import MARKET  # MEH-4443
from app.sentry import capture_background_exception
from app.services.job_heartbeat import (
    ADMIN_PENDING_REMINDER_CRON,
    ADMIN_PENDING_REMINDER_TZ,
    IDENTITY_SCAN_CRON,
    ANALYTICS_ROLLUP_CRON,
    BILLING_START_SIGNAL_CRON,
    FOLLOWUP_CRON,
    GROUP_BUY_EXPIRY_CRON,
    PRODUCT_ORDERS_INTERVAL_MINUTES,
    EMAIL_OUTBOX_INTERVAL_MINUTES,
    RESCUE_DIGEST_INTERVAL_MINUTES,
    RETENTION_PURGE_CRON,
    SEMANTIC_REFRESH_INTERVAL_MINUTES,
    WATCHDOG_INTERVAL_MINUTES,
    WEEKLY_OWNER_SUMMARY_CRON,
    WEEKLY_OWNER_SUMMARY_TZ,
    EVENING_REMINDER_HOUR,
    REGISTRATION_REMINDER_CRON,
    REGISTRATION_REMINDER_TZ,
    GROUP_BUY_PICKUP_REMINDER_CRON,
    GROUP_BUY_PICKUP_REMINDER_TZ,
    OWNER_TOMORROW_CRON,
    OWNER_TOMORROW_TZ,
    RESCUE_EVENING_REMINDER_CRON,
    RESCUE_REMINDER_CRON,
    RESCUE_REMINDER_TZ,
    RESCUE_SCHEDULE_CRON,
    RESCUE_SCHEDULE_TZ,
    cron_monitor_config,
    heartbeat,
    interval_monitor_config,
)

log = structlog.get_logger("mehamakor.startup")


def _redacted_db_url() -> str:
    """Log-safe version of the resolved database URL: scheme + host + db only, no password."""
    raw = settings.database_url
    try:
        p = urlparse(raw)
        host = p.hostname or "?"
        port = f":{p.port}" if p.port else ""
        db = p.path.lstrip("/") or "?"
        return f"{p.scheme}://{host}{port}/{db}"
    except Exception:
        return "<unparseable>"


# migrations managed by Alembic — see backend/alembic/


# MEH-674: the three recognized deployment environments. ENV maps to one of
# these (config.py:39 — read from the ENV env var, NOT ENVIRONMENT). Any other
# value is a misconfiguration (typo) that would otherwise silently skip every
# drift branch below, so it gets its own warning.
_RECOGNIZED_ENVS = ("development", "staging", "production")

# MEH-2219 chunk 1 (ruling 01/09, ADR-003): in the two DEPLOYED environments the
# schema is owned by Alembic alone — `alembic upgrade head` runs in the container
# entrypoint before uvicorn (Dockerfile). `Base.metadata.create_all(checkfirst=True)`
# is not a no-op there: a table added to models without a revision would be
# CREATED at boot, which is the second schema writer MEH-267 removed. It stays
# as the dev/CI safety net (MEH-352) everywhere else, including tests.
_ALEMBIC_OWNED_ENVS = ("staging", "production")


def _schema_is_alembic_owned(env: str | None) -> bool:
    """True when boot must NOT call create_all — the deployed environments.

    Pure helper so the decision is unit-testable without a lifespan. Compared
    lower-cased so `ENV=Production` behaves like `production`; an unrecognized
    value (typo) stays on the safety-net side, which is the fail-open reading —
    _check_frontend_url_consistency already warns about it separately.
    """
    return (env or "").lower() in _ALEMBIC_OWNED_ENVS


_PRODUCTION_HOSTS = (MARKET.site_domain, "mehamakor.online")


def _check_frontend_url_consistency(env: str, frontend_url: str) -> list[str]:
    """MEH-334: defense-in-depth boot guard for FRONTEND_URL drift.

    Returns the list of mismatch reasons (empty == OK). Caller logs WARNING
    per reason — never raises so boot continues even if drift is present
    (rollback strategies depend on this).

    Recurrence prevention for MEH-332: FRONTEND_URL was bulk-copied from
    production into staging Railway env vars and went undetected for ~3
    weeks because every staging email link pointed to the production host.

    MEH-674: also flags an unrecognized ENV value — a typo like ENV=stage
    matches none of the branches below and would otherwise pass silently,
    disabling the drift guard without any signal.
    """
    e = (env or "").lower()
    url = (frontend_url or "").lower()
    issues: list[str] = []
    if e and e not in _RECOGNIZED_ENVS:
        issues.append(
            f"unrecognized ENV value '{e}' — expected one of "
            f"{', '.join(_RECOGNIZED_ENVS)}"
        )
    if e == "staging" and "staging." not in url:
        issues.append("env=staging but frontend_url missing 'staging.' prefix")
    if e == "production" and ("staging" in url or "localhost" in url):
        issues.append("env=production but frontend_url points at staging/localhost")
    # MEH-3490: production is mehamakor.co.il (since May 2026); .online only
    # redirects there until it is released, so both still mean "production".
    # A substring match also catches staging.<host> (deliberate since MEH-674):
    # a dev box must not point at a deployed frontend of either kind.
    if e == "development":
        host = next((h for h in _PRODUCTION_HOSTS if h in url), None)
        if host:
            issues.append(f"env=development but frontend_url points at {host}")
    return issues


# MEH-1164 (F6): environments that are expected to deliver email. A missing
# RESEND_API_KEY in one of these silently skips every verification / reset /
# welcome email — send_verify_email logs an ERROR and returns without sending
# (app/services/auth_emails.py:79-83), and send_email fail-opens to a debug
# no-op (app/services/email.py:26-30). That is exactly how F6 went unnoticed on
# staging for 20+ min: the user still saw a "check your email" ack. Dev/test
# keep the fail-open no-op (email is optional locally by design).
_EMAIL_DELIVERY_ENVS = ("staging", "production")


def _check_email_delivery_config(env: str, resend_api_key: str) -> str | None:
    """MEH-1164: fail-loud guard for the email delivery pipe.

    Returns a fatal message when ENV is staging/production but RESEND_API_KEY is
    unset — else None. The caller RAISES on a non-None result so the deploy
    fails instead of booting into a state where every email is silently dropped.
    Mirrors the JWT_SECRET_KEY production fail-fast (config.py:151-158) and the
    pure-helper structure of _check_frontend_url_consistency above.

    Root cause of F6: RESEND_API_KEY was never set on Railway staging (the
    docs/DEPLOYMENT.md provisioning table omitted it entirely), so no signal
    surfaced the gap. This guard converts that silent skip into a boot failure.
    """
    e = (env or "").lower()
    if e in _EMAIL_DELIVERY_ENVS and not resend_api_key:
        return (
            f"RESEND_API_KEY is not set but ENV={e} is expected to deliver "
            "email — every verification / password-reset / welcome email would "
            "be silently skipped (MEH-1164 F6). Set RESEND_API_KEY in Railway "
            "before deploying."
        )
    return None


# MEH-1319: the app assumes a SINGLE Railway replica / single Uvicorn worker.
# Everything in-process depends on it: the APScheduler jobs (MEH-539 onboarding
# follow-ups + the auto-reply watchdog → a 2nd worker sends DUPLICATE emails),
# the slowapi in-memory rate-limit store (per-worker → effective limit ×N),
# the analytics metrics deque, the JWKS cache and the kept GET /producers pages
# (MEH-3625: a save drops them in its own process only). No
# distributed lock coordinates workers. Railway's worker count is Sapir-domain,
# so this is a loud boot ERROR, never a crash.
_WORKER_COUNT_ENV_VARS = ("WEB_CONCURRENCY", "UVICORN_WORKERS")


def _check_single_replica(worker_values: dict[str, str | None]) -> str | None:
    """MEH-1319: warn (log-only) when the process is configured for >1 worker.

    `worker_values` maps each recognized worker-count env var name to its raw
    value (None when unset). Returns a loud message naming the consequences
    when any value parses to an int > 1; None otherwise. Fail-open: unset or
    unparseable values are treated as "not >1" (the platform default is a
    single worker), so a typo never blocks boot. Never raises. Mirrors the
    pure-helper structure of _check_frontend_url_consistency above.
    """
    for name, raw in worker_values.items():
        if raw is None:
            continue
        try:
            count = int(str(raw).strip())
        except (TypeError, ValueError):
            continue
        if count > 1:
            return (
                f"{name}={count} configures {count} workers, but mehamakor "
                "assumes a SINGLE replica/worker. Multiple workers cause: "
                "duplicate APScheduler jobs (double onboarding emails + "
                "watchdog runs), per-worker slowapi rate limits (effective "
                f"limit ×{count}), and fragmented in-memory metrics/caches "
                "(analytics deque, JWKS). Keep the count at 1, or "
                "move these mechanisms to a shared store first."
            )
    return None


def _end_admin_connections_if_off() -> None:
    """Admin MCP (10/12/2026): while MCP_ADMIN_ENABLED is off no admin
    connection survives a deploy, so switching it on later starts clean. Runs
    before the seed, so a seed failure cannot skip it (Fable review 10/12)."""
    from app.database import SessionLocal
    from app.services.oauth_server import end_admin_connections_if_off

    db = SessionLocal()
    try:
        ended = end_admin_connections_if_off(db)
        if ended:
            log.info("[bg] admin MCP is off: ended %d admin connection(s)", ended)
    except Exception:  # noqa: BLE001 — boot must not fail on this sweep
        log.exception("[bg] admin MCP sweep failed")
    finally:
        db.close()


def _run_db_init_sync() -> None:
    log.info("[bg 1/2] importing models...")
    from app.models import models  # noqa: F401
    from app.database import Base, engine

    if _schema_is_alembic_owned(settings.env):
        # MEH-2219: the line below is the Railway-log evidence that the second
        # schema writer is gone in this environment (ADR-003).
        log.info(
            "[bg 1/2] schema is Alembic-owned in %s; create_all skipped (ADR-003)",
            settings.env,
        )
    else:
        Base.metadata.create_all(
            bind=engine
        )  # MEH-352: dev/CI safety net; checkfirst=True → no-op when tables exist
    log.info("[bg 1/2] models imported OK")
    _end_admin_connections_if_off()

    log.info("[bg 2/2] running seed_data.seed()...")
    from seed_data import seed

    seed()
    log.info("[bg 2/2] seed OK")


async def _init_db_background(app: FastAPI) -> None:
    try:
        await asyncio.to_thread(_run_db_init_sync)
        log.info("background DB init complete — all tables/migrations/seed ready")
        app.state.db_init_status = "ready"
    except Exception as exc:
        # MEH-1533: capture BEFORE the structlog call — a capture that FOLLOWS a
        # logging call in the same except block can be dropped by Sentry event
        # deduplication (getsentry/sentry-python#1468).
        capture_background_exception(exc, task="db_init")
        # MEH-1905 §6.3: this line used to read "/producers et al will 500 until
        # fixed". That was MEASURED FALSE on production 04/08 — with
        # db_init_status already "failed", /producers, /stats, /categories and
        # /events/upcoming all returned 200 (docs/research/health-endpoint-db-init-phase0.md).
        #
        # It is false because of what _run_db_init_sync actually does: create_all
        # with checkfirst (a no-op once the tables exist — prod builds its schema
        # with Alembic) followed by seed(). The realistic failure is seed()
        # raising against a schema that is already present and already serving,
        # which breaks nothing a reader can see.
        #
        # A log line that predicts 5xx sends whoever finds it hunting an outage
        # that is not happening, and — worse — makes the REAL consequence
        # (readiness is 503 while the /health alias still hard-codes "ok") look
        # like the lesser half. Say what is known, not what sounds alarming.
        log.error(
            "background DB init failed — create_all/seed did not complete. "
            "/health/readiness will report 503; endpoints may still serve "
            "normally if the schema was already present (MEH-1905).",
            exc_info=True,
        )
        app.state.db_init_status = "failed"

    # MEH-1596: cache the alembic revision ONCE, here, so GET /health can
    # publish it without a per-request DB round-trip. Reuses the reader that
    # /health/readiness already owns (app/routers/health.py) rather than adding
    # a second query path for the same fact.
    #
    # Runs after the try/except and outside it on purpose:
    #   - after  — this is the background task, already off the boot path via
    #              create_task + to_thread, so it adds no boot latency and
    #              cannot delay or fail the Railway healthcheck.
    #   - outside — a seed() crash sets db_init="failed" but the DB may still
    #              hold a perfectly valid revision; reporting it is strictly
    #              more useful when diagnosing exactly that failure.
    # Fully guarded: _read_alembic_head already swallows its own errors, and
    # this second net covers an import or thread failure. There is no retry —
    # one read, cached, per the MEH-1596 no-per-request-query constraint.
    try:
        from app.routers.health import _read_alembic_head

        app.state.alembic_head = (
            await asyncio.to_thread(_read_alembic_head) or "unknown"
        )
    except Exception:
        log.warning("alembic head unreadable at startup — /health reports 'unknown'")
        app.state.alembic_head = "unknown"


def _run_holiday_hours(db: Any) -> None:
    """MEH-4568: the pre-holiday hours email, inside the daily tick. A crash
    is reported and never stops the jobs after it."""
    from app.services.holiday_hours import send_holiday_hours_emails

    try:
        asked = send_holiday_hours_emails(db)
        log.info("[HOLIDAY-HOURS] daily run complete counts=%s", asked)
    except Exception as exc:
        db.rollback()
        capture_background_exception(exc, task="holiday_hours")
        log.error("[HOLIDAY-HOURS] daily run crashed", exc_info=True)


# MEH-3155: Sentry Crons heartbeat — a missed run raises an issue.
@heartbeat("onboarding-followups-daily", cron_monitor_config(FOLLOWUP_CRON))
def _run_followup_job() -> None:
    """MEH-539: daily APScheduler tick. Opens a fresh DB session per run
    (the BackgroundScheduler worker thread does not share the request-scoped
    Session), invokes each sender, and logs its counts. Any exception is
    swallowed so the scheduler thread itself never dies — both senders
    already fail-isolate per producer.

    MEH-1824: the two passes get INDEPENDENT try/except blocks. They shared
    one until this change, which cost two things: a session-level failure in
    send_due_followups (raised outside its own per-producer loop) skipped the
    pending nudge entirely for that day, and a failure in the nudge pass was
    reported to Sentry under `task="onboarding_followups"` — the wrong stream
    to be reading when debugging it. Neither sender is a precondition for the
    other, so neither should be able to suppress or mislabel the other.
    """
    from app.database import SessionLocal
    from app.services.onboarding_followup import send_due_followups
    from app.services.pending_nudge import send_pending_nudges
    from app.services.page_freshness import send_freshness_emails
    from app.services.page_freshness_digest import send_stale_digest
    from app.services.signup_fill_digest import check_signup_fill

    db = SessionLocal()
    try:
        try:
            counts = send_due_followups(db)
            log.info("[FOLLOWUP] daily run complete counts=%s", counts)
        except Exception as exc:
            # MEH-1824: roll back BEFORE anything else. A DB-level failure
            # (OperationalError/ProgrammingError on the candidate query) leaves
            # the Session in a needs-rollback state, and the very next query on
            # it raises PendingRollbackError/InternalError instead of running.
            # Without this the isolation above would hold only for Python-level
            # errors and collapse for exactly the class most likely to occur —
            # the nudge pass would still be skipped, just with a nudge-shaped
            # error message. Measured, not assumed: poisoned session → pass 2
            # raises InternalError; after rollback → pass 2 succeeds.
            # Invariant for this function: every except leaves the session
            # usable for whatever runs next.
            db.rollback()
            # MEH-1533: same capture-before-log ordering as _init_db_background.
            # Daily cadence — cannot flood the Sentry quota.
            capture_background_exception(exc, task="onboarding_followups")
            log.error("[FOLLOWUP] daily run crashed", exc_info=True)

        # MEH-1818: the day-1 pending nudge shares this daily tick rather than
        # registering its own job — same single-replica assumption, same 10:00
        # UTC cadence. MEH-1824: reached even when the block above raised.
        try:
            nudges = send_pending_nudges(db)
            log.info("[PENDING-NUDGE] daily run complete counts=%s", nudges)
        except Exception as exc:
            # Same rollback for the same reason. Nothing runs after this today,
            # so `finally: db.close()` would cover it — but the invariant is
            # per-block, not "all but the last", so that appending a third pass
            # here cannot silently reintroduce the bug this ticket fixed.
            db.rollback()
            # Its own Sentry task tag: `background_task:pending_nudge` is a
            # separate filterable stream from the follow-up sequence.
            capture_background_exception(exc, task="pending_nudge")
            log.error("[PENDING-NUDGE] daily run crashed", exc_info=True)

        # Page freshness: the monthly "is everything still correct?" email
        # shares the daily tick. Off until `page_freshness_enabled` is set.
        try:
            fresh = send_freshness_emails(db)
            log.info("[PAGE-FRESHNESS] daily run complete counts=%s", fresh)
        except Exception as exc:
            db.rollback()
            capture_background_exception(exc, task="page_freshness")
            log.error("[PAGE-FRESHNESS] daily run crashed", exc_info=True)
        # MEH-4568: about 10 days before a holiday season, one email per
        # business whose festival days are not set yet.
        _run_holiday_hours(db)
        # Sunday only: the admin gets the pages unconfirmed for 60+ days.
        try:
            listed = send_stale_digest(db)
            log.info("[PAGE-FRESHNESS] stale digest listed=%s", listed)
        except Exception as exc:
            db.rollback()
            capture_background_exception(exc, task="page_freshness_digest")
            log.error("[PAGE-FRESHNESS] stale digest crashed", exc_info=True)
        # MEH-3699, Sunday only: the share of new businesses with a referral
        # source and a location; a zero share is a Sentry warning, not an email.
        try:
            check_signup_fill(db)
        except Exception as exc:
            db.rollback()
            capture_background_exception(exc, task="signup_fill_digest")
            log.error("[SIGNUP-FILL] digest crashed", exc_info=True)
    finally:
        db.close()


@heartbeat("identity-scan-nightly", cron_monitor_config(IDENTITY_SCAN_CRON))
def _run_identity_scan_job() -> None:
    """MEH-4089: compare every business with every other one and email the
    admin the pairs not reported before. Fresh session per run; any exception
    is swallowed so the scheduler thread never dies."""
    from app.database import SessionLocal
    from app.services.identity_nightly_scan import run_nightly_scan

    db = SessionLocal()
    try:
        emailed = run_nightly_scan(db)
        log.info("[IDENTITY-SCAN] nightly run complete new_pairs=%s", emailed)
    except Exception as exc:
        db.rollback()
        capture_background_exception(exc, task="identity_scan")
        log.error("[IDENTITY-SCAN] nightly run crashed", exc_info=True)
    # MEH-3977: the same night, the products and pages that seem to sell
    # another business's goods. Its own try: one crash never skips the other.
    try:
        from app.services.product_source_scan import run_product_source_scan

        queued = run_product_source_scan(db)
        log.info("[PRODUCT-SOURCE-SCAN] nightly run complete new_cases=%s", queued)
    except Exception as exc:
        db.rollback()
        capture_background_exception(exc, task="product_source_scan")
        log.error("[PRODUCT-SOURCE-SCAN] nightly run crashed", exc_info=True)
    finally:
        db.close()


# MEH-3155: Sentry Crons heartbeat — a missed run raises an issue.
# MEH-4148: the slug stays (Sentry monitor history); the job is now the
# admin's morning digest, which includes the MEH-3147 overdue list.
@heartbeat(
    "admin-pending-reminder-daily",
    cron_monitor_config(
        ADMIN_PENDING_REMINDER_CRON, timezone=ADMIN_PENDING_REMINDER_TZ
    ),
)
def _run_admin_pending_reminder_job() -> None:
    """MEH-4148: the admin's morning digest at 08:00 Israel — everything
    deferred since the last one, plus businesses waiting 2+ business days.
    Fresh session per run; any exception is swallowed so the scheduler thread
    never dies."""
    from app.database import SessionLocal
    from app.services.admin_pending_reminder import send_admin_pending_reminder

    db = SessionLocal()
    try:
        listed = send_admin_pending_reminder(db)
        log.info("[ADMIN-REMINDER] daily run complete listed=%s", listed)
    except Exception as exc:
        db.rollback()
        capture_background_exception(exc, task="admin_pending_reminder")
        log.error("[ADMIN-REMINDER] daily run crashed", exc_info=True)
    finally:
        db.close()


def _evening_run() -> bool:
    """MEH-4467: the reminders' cron fires at 12, 17 and 21; one of them is the
    day's (hebrew_calendar.evening_hour). A run up to 3 hours late counts, as
    the jobs' misfire grace allows."""
    from app.services.hebrew_calendar import is_evening_hour
    from app.utils.clock import israel_now

    return is_evening_hour(israel_now(), EVENING_REMINDER_HOUR, late=3)


# MEH-3155: Sentry Crons heartbeat — a missed evening raises an issue.
@heartbeat(
    "registration-reminder-daily",
    cron_monitor_config(REGISTRATION_REMINDER_CRON, timezone=REGISTRATION_REMINDER_TZ),
)
def _run_registration_reminder_job() -> None:
    """MEH-3312: the evening-before reminder to on-site registrants. At the
    day's one hour (_evening_run). Fresh session per run; any exception is
    swallowed so the scheduler thread never dies."""
    if not _evening_run():
        return
    from app.database import SessionLocal
    from app.services.registration_reminders import send_registration_reminders

    db = SessionLocal()
    try:
        sent = send_registration_reminders(db)
        log.info("[REG-REMINDER] daily run complete sent=%s", sent)
    except Exception as exc:
        db.rollback()
        capture_background_exception(exc, task="registration_reminder")
        log.error("[REG-REMINDER] daily run crashed", exc_info=True)
    finally:
        db.close()


# MEH-3413: monthly «הגיע הזמן» email (terms §11 enforcement audit).
@heartbeat(
    "billing-start-signal-monthly", cron_monitor_config(BILLING_START_SIGNAL_CRON)
)
def _run_billing_start_signal_job() -> None:
    """MEH-3413: early in the month, email the admin when the month that just
    ended reached the billing-start signal. Fresh session; exceptions swallowed so
    the scheduler thread never dies."""
    from app.database import SessionLocal
    from app.services.billing_start_signal import send_billing_start_signal

    db = SessionLocal()
    try:
        sent = send_billing_start_signal(db)
        log.info("[BILLING-SIGNAL] monthly run complete sent=%s", sent)
    except Exception as exc:
        db.rollback()
        capture_background_exception(exc, task="billing_start_signal")
        log.error("[BILLING-SIGNAL] monthly run crashed", exc_info=True)
    finally:
        db.close()


# MEH-3155: Sentry Crons heartbeat — a missed run raises an issue.
@heartbeat("auto-reply-watchdog", interval_monitor_config(WATCHDOG_INTERVAL_MINUTES))
def _run_watchdog_job() -> None:
    """MEH-509 PR2b: 5-min after-hours watchdog tick. Shares the same
    APScheduler instance as the MEH-539 followup job (one scheduler, two
    cron entries) so the Railway single-replica assumption is inherited
    rather than reinvented. run_watchdog() is fail-isolated per message
    and never raises; this wrapper exists only to open a fresh session
    (the worker thread can't share request-scoped sessions) and log the
    aggregate counters."""
    from app.database import SessionLocal
    from app.services.auto_reply_watchdog import run_watchdog

    db = SessionLocal()
    try:
        counters = run_watchdog(db)
        if counters.get("scanned", 0):
            log.info("[WATCHDOG] tick complete counters=%s", counters)
    except Exception as exc:
        # MEH-1533: captured despite the 5-min cadence — run_watchdog() is
        # fail-isolated per message and never raises (see its docstring), so
        # reaching this handler is genuinely exceptional, and the job is only
        # registered when WATCHDOG_ENABLED is true (default False, PR2c gate).
        # Worst case is one Sentry ISSUE with repeated events, not a new issue
        # per tick — judged not a quota-flood risk.
        capture_background_exception(exc, task="auto_reply_watchdog")
        log.error("[WATCHDOG] tick crashed", exc_info=True)
    finally:
        db.close()


# MEH-3155: Sentry Crons heartbeat — a missed run raises an issue.
@heartbeat("analytics-rollup-daily", cron_monitor_config(ANALYTICS_ROLLUP_CRON))
def _run_analytics_rollup_job() -> None:
    """MEH-2079 chunk B2 (MEH-2283): daily APScheduler tick that rolls every
    pending Israel day of raw producer analytics into `producer_analytics_daily`
    — `[watermark + 1 .. yesterday]`, never today, never a day that already
    has a row. `run_rollup` logs `days_rolled` / `days_skipped` itself.

    Same shape as _run_followup_job: fresh session (the scheduler
    worker thread cannot share request-scoped sessions), the service rolls
    back before re-raising so the session stays usable (MEH-1824 invariant),
    own Sentry task tag, and the exception swallowed so the scheduler thread
    never dies. A crashed run costs nothing that the next run does not
    recover: the range is recomputed from the watermark every time.
    """
    from app.database import SessionLocal
    from app.services.analytics_rollup import run_rollup

    db = SessionLocal()
    try:
        result = run_rollup(db)
        log.info("[ANALYTICS-ROLLUP] daily run complete result=%s", result)
    except Exception as exc:
        # roll_up_day already rolled back before re-raising, so the session
        # is usable; this handler only reports. Daily cadence — no flood risk.
        capture_background_exception(exc, task="analytics_rollup")
        log.error("[ANALYTICS-ROLLUP] daily run crashed", exc_info=True)
    finally:
        db.close()


# MEH-3155: Sentry Crons heartbeat — a missed run raises an issue.
@heartbeat("retention-purge-daily", cron_monitor_config(RETENTION_PURGE_CRON))
def _run_retention_purge_job() -> None:
    """MEH-2079 chunk C (MEH-2303): daily purge of raw analytics rows past
    the 90-day window that the roll-up already owns, and alert_log rows past
    30 days; also erases a suggester's details 180 days after the lead
    closes (MEH-2638). Same shape as _run_analytics_rollup_job: fresh session, the
    service rolls back before re-raising, own Sentry tag, exception swallowed
    so the scheduler thread never dies. A crashed run costs nothing: the next
    run recomputes the boundary and deletes whatever is still eligible.
    """
    from app.database import SessionLocal
    from app.services.retention_purge import run_purge

    db = SessionLocal()
    try:
        result = run_purge(db)
        log.info("[RETENTION-PURGE] daily run complete result=%s", result)
    except Exception as exc:
        capture_background_exception(exc, task="retention_purge")
        log.error("[RETENTION-PURGE] daily run crashed", exc_info=True)
    finally:
        db.close()


@heartbeat(
    "semantic-refresh-hourly",
    interval_monitor_config(SEMANTIC_REFRESH_INTERVAL_MINUTES),
)
def _run_semantic_refresh_job() -> None:
    """MEH-4369: hourly re-embed of every business whose search document
    changed (services/semantic_search.py). Same shape as
    _run_retention_purge_job: fresh session, own Sentry tag, exception
    swallowed so the scheduler thread never dies. A failed run costs nothing:
    the next one finds the same stale hashes.
    """
    from app.database import SessionLocal
    from app.services.semantic_search import refresh_embeddings

    db = SessionLocal()
    try:
        result = refresh_embeddings(db)
        log.info("[SEMANTIC-REFRESH] run complete result=%s", result)
    except Exception as exc:
        db.rollback()
        capture_background_exception(exc, task="semantic_refresh")
        log.error("[SEMANTIC-REFRESH] run crashed", exc_info=True)
    finally:
        db.close()


# MEH-3155: Sentry Crons heartbeat — a missed run raises an issue.
@heartbeat("group-buy-expiry-daily", cron_monitor_config(GROUP_BUY_EXPIRY_CRON))
def _run_group_buy_expiry_job() -> None:
    """MEH-3287: close open group buys whose deadline passed below their minimum, and
    mail the participants and the business; MEH-4416: freeze the final price of funded groups with price
    tiers, and mail it; MEH-4406: end «בחירת העורכות» marks older than a year. Same shape:
    fresh session, own Sentry tag, exception swallowed so the scheduler thread
    never dies. A crashed run costs nothing: the next one selects the same
    rows again (the status change is the only stamp).
    """
    from app.database import SessionLocal
    from app.services.group_buy_expiry import (
        expire_unfunded_group_buys,
        freeze_tier_prices,
    )
    from app.services.editor_pick_expiry import run_editor_pick_expiry

    db = SessionLocal()
    try:
        count = expire_unfunded_group_buys(db)
        # MEH-4416: same run, a funded tiered group's price becomes final.
        frozen = freeze_tier_prices(db)
        log.info(
            "[GROUP-BUY-EXPIRY] daily run complete expired=%s frozen=%s", count, frozen
        )
    except Exception as exc:
        db.rollback()
        capture_background_exception(exc, task="group_buy_expiry")
        log.error("[GROUP-BUY-EXPIRY] daily run crashed", exc_info=True)
    finally:
        run_editor_pick_expiry(db)  # MEH-4406: same daily run; swallows its errors
        db.close()


# MEH-3610: the evening reminder before a group buy's pickup.
@heartbeat(
    "group-buy-pickup-reminder-daily",
    cron_monitor_config(
        GROUP_BUY_PICKUP_REMINDER_CRON, timezone=GROUP_BUY_PICKUP_REMINDER_TZ
    ),
)
def _run_group_buy_pickup_reminder_job() -> None:
    """MEH-3610: mail each participant of a funded group before its pickup. At
    the day's one hour (_evening_run). Fresh session per run; any exception is
    swallowed so the scheduler thread never dies. The stamp makes a rerun send
    nothing twice."""
    if not _evening_run():
        return
    from app.database import SessionLocal
    from app.services.group_buy_pickup_reminder import send_pickup_reminders

    db = SessionLocal()
    try:
        count = send_pickup_reminders(db)
        log.info("[GROUP-BUY-PICKUP] daily run complete reminded=%s", count)
    except Exception as exc:
        db.rollback()
        capture_background_exception(exc, task="group_buy_pickup_reminder")
        log.error("[GROUP-BUY-PICKUP] daily run crashed", exc_info=True)
    finally:
        db.close()


# MEH-3962: «מחר אצלכם», the evening-before email to each business with orders.
@heartbeat(
    "owner-orders-tomorrow",
    cron_monitor_config(OWNER_TOMORROW_CRON, timezone=OWNER_TOMORROW_TZ),
)
def _run_owner_tomorrow_job() -> None:
    """Fresh session per run; any exception is swallowed so the scheduler
    thread never dies. The service sends only at the day's hour, once."""
    from app.database import SessionLocal
    from app.services.owner_tomorrow_email import send_tomorrow_emails

    db = SessionLocal()
    try:
        count = send_tomorrow_emails(db)
        log.info("[OWNER-TOMORROW] run complete queued=%s", count)
    except Exception as exc:
        db.rollback()
        capture_background_exception(exc, task="owner_orders_tomorrow")
        log.error("[OWNER-TOMORROW] run crashed", exc_info=True)
    finally:
        db.close()


# MEH-3702: the morning-of reminder for a rescue bag reserved on an earlier day.
@heartbeat(
    "rescue-morning-reminder-daily",
    cron_monitor_config(RESCUE_REMINDER_CRON, timezone=RESCUE_REMINDER_TZ),
)
def _run_rescue_morning_reminder_job() -> None:
    """MEH-3702: queue today's reminder emails. Fresh session per run; any
    exception is swallowed so the scheduler thread never dies. Nothing stamps
    an order as reminded, so this runs once a day and never on an interval."""
    from app.database import SessionLocal
    from app.services.rescue_reminders import queue_morning_reminders
    from app.utils.clock import israel_today, utc_now

    db = SessionLocal()
    try:
        counters = queue_morning_reminders(db, today=israel_today(), now=utc_now())
        log.info("[RESCUE-REMINDER] daily run complete %s", counters)
    except Exception as exc:
        db.rollback()
        capture_background_exception(exc, task="rescue_morning_reminder")
        log.error("[RESCUE-REMINDER] daily run crashed", exc_info=True)
    finally:
        db.close()


# MEH-3805: the evening-before reminder for a bag whose window ends by 08:00.
@heartbeat(
    "rescue-evening-reminder-daily",
    cron_monitor_config(RESCUE_EVENING_REMINDER_CRON, timezone=RESCUE_REMINDER_TZ),
)
def _run_rescue_evening_reminder_job() -> None:
    """MEH-3805: queue tomorrow's early-window reminders. Same guards as the
    morning job: fresh session, exceptions swallowed, once a day."""
    from app.database import SessionLocal
    from app.services.rescue_reminders import queue_evening_reminders
    from app.utils.clock import israel_today, utc_now

    db = SessionLocal()
    try:
        counters = queue_evening_reminders(db, today=israel_today(), now=utc_now())
        log.info("[RESCUE-REMINDER] evening run complete %s", counters)
    except Exception as exc:
        db.rollback()
        capture_background_exception(exc, task="rescue_evening_reminder")
        log.error("[RESCUE-REMINDER] evening run crashed", exc_info=True)
    finally:
        db.close()


# MEH-3703: publish the weekly-routine bags that came into reach.
@heartbeat(
    "rescue-schedule-publish-hourly",
    cron_monitor_config(RESCUE_SCHEDULE_CRON, timezone=RESCUE_SCHEDULE_TZ),
)
def _run_rescue_schedule_job() -> None:
    """MEH-3703: publish today's and tomorrow's routine bags. Fresh session per
    run; any exception is swallowed so the scheduler thread never dies. A day
    that already has an offer is skipped, so a rerun publishes nothing twice."""
    from app.database import SessionLocal
    from app.routers.rescue import city_in_pilot
    from app.services.rescue_schedule import publish_due
    from app.utils.clock import israel_today, utc_now

    db = SessionLocal()
    try:
        count = publish_due(
            db, today=israel_today(), now=utc_now(), in_pilot=city_in_pilot
        )
        if count:
            log.info("[RESCUE-SCHEDULE] hourly run published=%s", count)
    except Exception as exc:
        db.rollback()
        capture_background_exception(exc, task="rescue_schedule_publish")
        log.error("[RESCUE-SCHEDULE] hourly run crashed", exc_info=True)
    finally:
        db.close()


# MEH-3155: Sentry Crons heartbeat — a missed run raises an issue.
@heartbeat(
    "rescue-codes-digest", interval_monitor_config(RESCUE_DIGEST_INTERVAL_MINUTES)
)
def _run_rescue_digest_job() -> None:
    """MEH-2756: 5-min tick that sends each due rescue offer's pickup codes to
    the business at pickup_start.

    Interval, not cron, because `pickup_start` is per-offer: a daily fire has
    no hour that is "the start of the window" for every business. 5 minutes is
    the watchdog's cadence and the same trade — a business sees its codes
    within 5 minutes of the window opening, which is well inside the time it
    takes a first customer to arrive.

    Same shape as _run_watchdog_job: fresh session (the scheduler worker thread
    cannot share request-scoped sessions), the service is fail-isolated per
    offer and never raises, and this wrapper only logs the aggregate counters.
    Logged only when something was scanned, so an idle night is quiet.
    """
    from app.database import SessionLocal
    from app.services.rescue_digest import send_rescue_digests

    db = SessionLocal()
    try:
        counters = send_rescue_digests(db)
        if counters.get("scanned", 0):
            log.info("[RESCUE-DIGEST] tick complete counters=%s", counters)
    except Exception as exc:
        capture_background_exception(exc, task="rescue_digest")
        log.error("[RESCUE-DIGEST] tick crashed", exc_info=True)
    finally:
        db.close()


def _send_weekly_owner_summary(now: datetime | None = None) -> None:
    """MEH-3079: Sunday-morning weekly summary email to business owners.

    `now` is passed only by the boot catch-up run: the missed fire time, so it
    counts the same 7-day window the cron would have, not a later one.

    Same shape as _run_rescue_digest_job: fresh session (the scheduler worker
    thread cannot share request-scoped sessions), the service is
    fail-isolated per business, and this wrapper only logs the counters and
    reports a crash to Sentry so the scheduler thread never dies.
    """
    from app.database import SessionLocal
    from app.services.weekly_owner_summary import send_weekly_summaries

    db = SessionLocal()
    try:
        counters = send_weekly_summaries(db, now=now)
        log.info("[WEEKLY-SUMMARY] run complete counters=%s", counters)
    except Exception as exc:
        capture_background_exception(exc, task="weekly_owner_summary")
        log.error("[WEEKLY-SUMMARY] run crashed", exc_info=True)
    finally:
        db.close()


# MEH-3155: Sentry Crons heartbeat — a missed Sunday run raises an issue.
@heartbeat(
    "weekly-owner-summary",
    cron_monitor_config(WEEKLY_OWNER_SUMMARY_CRON, timezone=WEEKLY_OWNER_SUMMARY_TZ),
)
def _run_weekly_owner_summary_job() -> None:
    """The scheduled Sunday run (MEH-3079); the catch-up calls
    _send_weekly_owner_summary directly with the missed fire time."""
    _send_weekly_owner_summary()


def _register_weekly_owner_summary(scheduler: Any, now: datetime | None = None) -> bool:
    """MEH-3079: add the weekly summary job only when its flag is on.

    REUSES: the MEH-2756 rescue-digest gate in register_scheduler_jobs — merging sends nothing
    until WEEKLY_OWNER_SUMMARY_ENABLED=true. Sunday 08:00 on the Israel clock
    (the trigger carries the zone, so DST moves with it). max_instances=1 +
    coalesce so a slow run cannot overlap the next. The 12h misfire grace
    only covers a fire THIS process missed while running (a stalled worker).
    The scheduler is in-memory, so a process that boots after 08:00 Sunday
    has no record of that fire and its cron's next run is next Sunday; for
    that case, a boot within 12h of the fire also adds a one-off run about a
    minute later (`catchup_due`). The 6-day sent_at stamp and the per-row
    claim keep a catch-up that overlaps a real run from sending twice.
    `now` (aware) is injectable for tests. Returns whether the job was
    registered.
    """
    from apscheduler.triggers.cron import CronTrigger
    from apscheduler.triggers.date import DateTrigger

    from app.services.weekly_owner_summary import (
        CATCHUP_DELAY,
        CATCHUP_JOB_ID,
        JOB_ID,
        LATE_RUN_WINDOW,
        catchup_due,
        last_scheduled_fire,
        summary_enabled,
    )

    if not summary_enabled():
        log.info(
            "[WEEKLY-SUMMARY] disabled (WEEKLY_OWNER_SUMMARY_ENABLED=false) — no job"
        )
        return False
    scheduler.add_job(
        _run_weekly_owner_summary_job,
        CronTrigger.from_crontab(
            WEEKLY_OWNER_SUMMARY_CRON, timezone=WEEKLY_OWNER_SUMMARY_TZ
        ),
        id=JOB_ID,
        replace_existing=True,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=int(LATE_RUN_WINDOW.total_seconds()),
    )
    log.info("[WEEKLY-SUMMARY] job registered — Sunday 08:00 Asia/Jerusalem")
    now = now or datetime.now(timezone.utc)
    if catchup_due(now):
        scheduler.add_job(
            _send_weekly_owner_summary,
            DateTrigger(run_date=now + CATCHUP_DELAY),
            # Count the missed fire's window, not the boot time's.
            kwargs={"now": last_scheduled_fire(now)},
            id=CATCHUP_JOB_ID,
            replace_existing=True,
            max_instances=1,
            misfire_grace_time=int(LATE_RUN_WINDOW.total_seconds()),
        )
        log.info("[WEEKLY-SUMMARY] booted within 12h of the fire — catch-up run added")
    return True


# MEH-4146: delivers order messages queued by requests; outside production
# they keep the MEH-3402 redirect. Its own expiry step runs in the scheduled
# context below, so the notes it would owe are not written there.
@heartbeat(
    "product-orders-tick",
    interval_monitor_config(PRODUCT_ORDERS_INTERVAL_MINUTES),
    delivers_queued_mail=True,
)
def _run_product_order_jobs() -> None:
    """MEH-3296: one 2-minute tick for on-site orders — expire the requests
    nobody answered, then send the messages that are due.

    Same shape as _run_rescue_digest_job: fresh session, exceptions swallowed
    so the scheduler thread never dies. Expiry runs first so the buyer's
    «expired» message goes out on the same tick. Both services commit per row,
    so a crash costs at most the row it was on.
    """
    from app.database import SessionLocal
    from app.services.outbound_guard import scheduled_job
    from app.services.order_destination_outbox import (
        dispatch_copies_due as dispatch_destinations,
    )
    from app.services.product_order_outbox import dispatch_due
    from app.services.product_order_slot_alerts import notify_freed
    from app.services.product_order_sweeper import expire_due
    from app.services.product_order_unreached_alert import alert_unreached

    # Each step on its own session and its own guard: an expiry that keeps
    # failing must not stop every message. MEH-4424: the business's extra
    # destinations go after the owner's own route, on the same tick.
    # MEH-3216 follow-up: after expiry (which can free a full slot), the
    # «לעדכן אותי אם יתפנה» emails are owed to the outbox.
    # MEH-4467: last, an order nobody at the business heard about (admin email).
    # MEH-4146: the named steps are the cron's own doing, not a request's, so
    # outside production they run where nothing is queued or sent.
    own = {
        expire_due: "product-orders-expiry",
        notify_freed: "product-orders-slot-alerts",
        alert_unreached: "product-orders-unreached",
    }
    lanes = (dispatch_due, dispatch_destinations)
    for step in (expire_due, notify_freed, *lanes, alert_unreached):
        db = SessionLocal()
        try:
            with scheduled_job(own[step]) if step in own else nullcontext():
                step(db)
        except Exception as exc:
            capture_background_exception(exc, task="product_orders")
            log.error("[PRODUCT-ORDERS] %s crashed", step.__name__, exc_info=True)
        finally:
            db.close()


# MEH-4146: delivers what requests queued; scheduled jobs queue nothing
# outside production (email_outbox.enqueue_email, product_order_outbox._owe).
@heartbeat(
    "email-outbox-tick",
    interval_monitor_config(EMAIL_OUTBOX_INTERVAL_MINUTES),
    delivers_queued_mail=True,
)
def _run_email_outbox_job() -> None:
    """MEH-3535: send the queued emails that are due (services/email_outbox).

    Same shape as _run_product_order_jobs: fresh session, exception swallowed
    so the scheduler thread (or the worker loop) never dies. The service
    commits per row, so a crash costs at most the row it was on.
    """
    from app.database import SessionLocal
    from app.services.email_outbox import STOP, dispatch_due

    db = SessionLocal()
    try:
        dispatch_due(db, should_stop=STOP.is_set)
    except Exception as exc:
        capture_background_exception(exc, task="email_outbox")
        log.error("[EMAIL-OUTBOX] dispatch crashed", exc_info=True)
    finally:
        db.close()


def _outbox_jobs_run_elsewhere() -> list[tuple[str, Any]]:
    """MEH-3535: while the worker service owns the outbox ticks they are not on
    this scheduler, so the overdue-job check would never see them. Its
    `@heartbeat` writes the same `job_ok:<slug>` rows, so they are checked
    here: a dead worker raises an ops_alert in Sentry like any stopped job
    (email to the admin when Sentry is off, MEH-3705)."""
    if not settings.outbox_external_worker:
        return []
    from app.routers.product_orders import product_orders_enabled

    funcs: list[Any] = [_run_email_outbox_job]
    if product_orders_enabled():
        funcs.append(_run_product_order_jobs)
    return [(f.heartbeat_slug, f.heartbeat_config) for f in funcs]


def _register_outbox_jobs(scheduler: Any) -> None:
    """MEH-3535: the two outbox ticks run here unless the separate worker
    service owns them (OUTBOX_EXTERNAL_WORKER, app/worker.py)."""
    if settings.outbox_external_worker:
        log.info("[OUTBOX] OUTBOX_EXTERNAL_WORKER=true — the worker service runs them")
        return
    from apscheduler.triggers.interval import IntervalTrigger

    scheduler.add_job(
        _run_email_outbox_job,
        IntervalTrigger(minutes=EMAIL_OUTBOX_INTERVAL_MINUTES),
        id="meh_3535_email_outbox",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=60,
    )
    _register_product_order_job(scheduler)


def _register_product_order_job(scheduler: Any) -> None:
    """MEH-3296: adds the on-site order tick, only while ordering is on, so a
    dark feature runs no job at all. Same guards as the rescue digest."""
    from app.routers.product_orders import product_orders_enabled

    if not product_orders_enabled():
        log.info("[PRODUCT-ORDERS] disabled (PRODUCT_ORDERS_ENABLED=false) — no job")
        return
    from apscheduler.triggers.interval import IntervalTrigger

    scheduler.add_job(
        _run_product_order_jobs,
        IntervalTrigger(minutes=PRODUCT_ORDERS_INTERVAL_MINUTES),
        id="meh_3296_product_orders",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=60,
    )
    log.info("[PRODUCT-ORDERS] job registered — every 2 minutes")


def register_scheduler_jobs(followup_scheduler: Any) -> None:
    """Add every background job to the scheduler (not started here).

    MEH-3155: extracted from lifespan so a test can build the real scheduler
    and compare each registered trigger with the job's Sentry monitor config.
    """
    from apscheduler.triggers.cron import CronTrigger

    followup_scheduler.add_job(
        _run_followup_job,
        CronTrigger.from_crontab(FOLLOWUP_CRON, timezone="UTC"),
        id="meh_539_onboarding_followups_daily",
        replace_existing=True,
    )
    # MEH-4148: the admin's morning digest (was the MEH-3147 reminder), 08:00
    # Israel. coalesce + a 3h grace: a pause over the fire time sends it late
    # rather than skipping the day.
    followup_scheduler.add_job(
        _run_admin_pending_reminder_job,
        CronTrigger.from_crontab(
            ADMIN_PENDING_REMINDER_CRON, timezone=ADMIN_PENDING_REMINDER_TZ
        ),
        id="meh_3147_admin_pending_reminder_daily",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=3 * 3600,
    )
    # MEH-3327: the approved brand post at its 12:00 slot (production only).
    from app.services import social_publisher

    social_publisher.register_social_publisher(followup_scheduler)
    # MEH-4089: the nightly duplicate-business scan. Same grace as above: a
    # deploy over the fire time runs it late rather than skipping the night.
    followup_scheduler.add_job(
        _run_identity_scan_job,
        CronTrigger.from_crontab(IDENTITY_SCAN_CRON, timezone="UTC"),
        id="meh_4089_identity_scan_nightly",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=3 * 3600,
    )
    # MEH-3312: evening-before reminder, 17:00 Israel, noon before a rest day and
    # 21:00 when it is over (the zone travels with the schedule, so DST moves the
    # UTC fire time). coalesce + a 3h grace: a deploy over the hour sends it a
    # little late rather than skipping the day.
    followup_scheduler.add_job(
        _run_registration_reminder_job,
        CronTrigger.from_crontab(
            REGISTRATION_REMINDER_CRON, timezone=REGISTRATION_REMINDER_TZ
        ),
        id="meh_3312_registration_reminder_daily",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=3 * 3600,
    )
    # MEH-3413: billing-start signal, mornings of the 1st–3rd (see the cron's
    # comment); the service sends at most once per month per process.
    followup_scheduler.add_job(
        _run_billing_start_signal_job,
        CronTrigger.from_crontab(BILLING_START_SIGNAL_CRON, timezone="UTC"),
        id="meh_3413_billing_start_signal_monthly",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=24 * 3600,
    )
    # MEH-509 PR2b: register the after-hours watchdog on the same
    # scheduler. Gated by WATCHDOG_ENABLED (default False) so the empty-
    # table cron does not spin until PR2c webhook receiver ships.
    # max_instances=1 + coalesce=True defend against tick overlap if a
    # single run ever exceeds the 5-min interval; misfire_grace_time
    # tolerates short pauses (e.g. brief DB hiccup) without skipping.
    if settings.watchdog_enabled:
        from apscheduler.triggers.interval import IntervalTrigger

        followup_scheduler.add_job(
            _run_watchdog_job,
            IntervalTrigger(minutes=WATCHDOG_INTERVAL_MINUTES),
            id="meh_509_pr2b_after_hours_watchdog",
            replace_existing=True,
            max_instances=1,
            coalesce=True,
            misfire_grace_time=60,
        )
        log.info(
            "[WATCHDOG] job registered — every %d minutes", WATCHDOG_INTERVAL_MINUTES
        )
    else:
        log.info("[WATCHDOG] disabled (WATCHDOG_ENABLED=false) — PR2c gate")
    # MEH-1828's weekly full_this_week reset was removed with the state itself
    # (MEH-2782): nothing can hold full_this_week any more.
    # MEH-2079 chunk B2 (MEH-2283): daily analytics roll-up. 01:30 UTC is
    # 03:30/04:30 Israel — safely past Israel midnight all year, so "yesterday"
    # (the last day the job may roll) is a complete Israel day by the time it
    # fires. Israel-day semantics live in the service; the trigger only has
    # to be late enough. coalesce + a 6h grace: a pause spanning the fire
    # time runs it once, late, instead of skipping — and a fully missed day
    # costs nothing, since the next run recomputes the range from the
    # watermark and rolls both days.
    followup_scheduler.add_job(
        _run_analytics_rollup_job,
        CronTrigger.from_crontab(ANALYTICS_ROLLUP_CRON, timezone="UTC"),
        id="meh_2283_analytics_rollup_daily",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=6 * 3600,
    )
    # MEH-2303 (MEH-2079 chunk C): daily retention purge, one hour after the
    # roll-up so a day rolled at 01:30 is already owned by the aggregate. The
    # service only deletes days <= the watermark, so a late or failed roll-up
    # makes this a no-op for those days rather than a loss.
    followup_scheduler.add_job(
        _run_retention_purge_job,
        CronTrigger.from_crontab(RETENTION_PURGE_CRON, timezone="UTC"),
        id="meh_2303_retention_purge_daily",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=6 * 3600,
    )
    # MEH-4369: meaning-based search. Registered only with a Gemini key —
    # without one there is nothing to embed with (fail-open).
    if settings.gemini_api_key:
        from apscheduler.triggers.interval import IntervalTrigger

        followup_scheduler.add_job(
            _run_semantic_refresh_job,
            IntervalTrigger(minutes=SEMANTIC_REFRESH_INTERVAL_MINUTES),
            id="meh_4369_semantic_refresh",
            replace_existing=True,
            max_instances=1,
            coalesce=True,
            misfire_grace_time=30 * 60,
        )
    # MEH-3287: daily close of open group buys past their deadline. coalesce +
    # a 6h grace: a pause over the fire time runs it late rather than skipping.
    followup_scheduler.add_job(
        _run_group_buy_expiry_job,
        CronTrigger.from_crontab(GROUP_BUY_EXPIRY_CRON, timezone="UTC"),
        id="meh_3287_group_buy_expiry_daily",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=6 * 3600,
    )
    # MEH-3610: the group-buy pickup reminder, at MEH-3312's hours.
    followup_scheduler.add_job(
        _run_group_buy_pickup_reminder_job,
        CronTrigger.from_crontab(
            GROUP_BUY_PICKUP_REMINDER_CRON, timezone=GROUP_BUY_PICKUP_REMINDER_TZ
        ),
        id="meh_3610_group_buy_pickup_reminder_daily",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=3 * 3600,
    )
    # MEH-3962: «מחר אצלכם». A late fire past its hour sends nothing (the
    # service checks the hour), so the grace is under an hour.
    followup_scheduler.add_job(
        _run_owner_tomorrow_job,
        CronTrigger.from_crontab(OWNER_TOMORROW_CRON, timezone=OWNER_TOMORROW_TZ),
        id="meh_3962_owner_orders_tomorrow",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=50 * 60,
    )
    # MEH-2756: the rescue pickup-code digest. Registered only when the pilot
    # AND the digest gate are both on — the digest cannot work before Meta
    # approves `rescue_codes_digest_v1`, so RESCUE_DIGEST_ENABLED defaults
    # False and merging the feature sends nothing. Interval rather than cron
    # because pickup_start is per-offer; see _run_rescue_digest_job. The
    # watchdog's guards, for the same reason it has them: max_instances=1 +
    # coalesce so a slow run cannot overlap the next tick, and a 60s grace so
    # a brief pause runs it late instead of skipping a window.
    # MEH-3702: the rescue morning reminder, 08:00 Israel, pilot-gated. A
    # 3h grace runs it late after a deploy pause; a later restart skips the
    # day (no stamp, so never a second run on the same day).
    if settings.rescue_bags_enabled:
        followup_scheduler.add_job(
            _run_rescue_morning_reminder_job,
            CronTrigger.from_crontab(RESCUE_REMINDER_CRON, timezone=RESCUE_REMINDER_TZ),
            id="meh_3702_rescue_morning_reminder",
            replace_existing=True,
            max_instances=1,
            coalesce=True,
            misfire_grace_time=3 * 3600,
        )
        # MEH-3805: the evening twin, 20:00 Israel. Same 3h grace: a run as
        # late as 23:00 still lands before any early window starts.
        followup_scheduler.add_job(
            _run_rescue_evening_reminder_job,
            CronTrigger.from_crontab(
                RESCUE_EVENING_REMINDER_CRON, timezone=RESCUE_REMINDER_TZ
            ),
            id="meh_3805_rescue_evening_reminder",
            replace_existing=True,
            max_instances=1,
            coalesce=True,
            misfire_grace_time=3 * 3600,
        )
        # MEH-3703: the weekly-routine publisher, hourly. A 50-minute grace
        # runs a paused tick late instead of dropping it.
        followup_scheduler.add_job(
            _run_rescue_schedule_job,
            CronTrigger.from_crontab(RESCUE_SCHEDULE_CRON, timezone=RESCUE_SCHEDULE_TZ),
            id="meh_3703_rescue_schedule_publish",
            replace_existing=True,
            max_instances=1,
            coalesce=True,
            misfire_grace_time=50 * 60,
        )
    from app.services.rescue_digest import digest_enabled as _digest_enabled

    if settings.rescue_bags_enabled and _digest_enabled():
        from apscheduler.triggers.interval import IntervalTrigger

        followup_scheduler.add_job(
            _run_rescue_digest_job,
            IntervalTrigger(minutes=RESCUE_DIGEST_INTERVAL_MINUTES),
            id="meh_2756_rescue_codes_digest",
            replace_existing=True,
            max_instances=1,
            coalesce=True,
            misfire_grace_time=60,
        )
        log.info(
            "[RESCUE-DIGEST] job registered — every %d minutes",
            RESCUE_DIGEST_INTERVAL_MINUTES,
        )
    else:
        log.info(
            "[RESCUE-DIGEST] disabled (pilot=%s, digest=%s) — no job registered",
            settings.rescue_bags_enabled,
            _digest_enabled(),
        )
    # MEH-3079: weekly summary email, flag-gated (WEEKLY_OWNER_SUMMARY_ENABLED).
    _register_weekly_owner_summary(followup_scheduler)
    _register_job_staleness_check(followup_scheduler)
    # MEH-3630: weekly wipe + re-seed of the staging DB, staging only.
    from app.services import staging_reset_job

    staging_reset_job.register(followup_scheduler)
    # MEH-3933: weekly-repeat orders, behind the same ordering flag.
    from app.services import product_order_repeat_job

    product_order_repeat_job.register_order_repeats(followup_scheduler)
    # MEH-4210: holiday email campaigns, hourly 10-19 Israel. Sends only what
    # an admin approved; with none approved the run is a no-op.
    # MEH-4406: licence and kashrut expiry email, 09:00 Israel daily.
    # Refs MEH-4069: one reminder email about a cart left at a business,
    # hourly 09-20 Israel, only to buyers who asked for it.
    # MEH-4189: daily Cloudinary credits check, email at 75%, production only.
    # (One import for the four, to stay under ruff's 50-statement cap.)
    from app.services import (
        billing_notice,
        cart_reminder_job,
        cloudinary_usage_alert,
        document_expiry_email,
        holiday_campaigns_job,
    )

    for register in (
        holiday_campaigns_job.register_holiday_campaigns,
        document_expiry_email.register_document_expiry,
        billing_notice.register_billing_notice,
        cart_reminder_job.register_cart_reminders,
    ):
        register(followup_scheduler)
    cloudinary_usage_alert.register_cloudinary_usage_check(followup_scheduler)
    # MEH-4399: weekly delete of sample-page request photos past 60 days.
    from app.services import request_photo_purge

    request_photo_purge.register_request_photo_purge(followup_scheduler)
    # MEH-4190: nightly copy of stored images to R2, production only.
    from app.services import image_mirror

    image_mirror.register_image_mirror_sweep(followup_scheduler)
    # MEH-3296: on-site orders, flag-gated (PRODUCT_ORDERS_ENABLED), and
    # MEH-3535: the email queue — both here unless the worker service owns them.
    _register_outbox_jobs(followup_scheduler)


def _register_job_staleness_check(scheduler: Any) -> None:
    """MEH-3332: every 30 minutes, report to Sentry (ops_alert, MEH-3705;
    email to the admin when Sentry is off) a registered
    @heartbeat job with no recent success. Reads the job list off the
    scheduler at each run, so a flag-gated job that is off is never checked.
    Not itself a @heartbeat job: a dead scheduler thread is what the one
    Sentry monitor (auto-reply-watchdog) catches."""
    from apscheduler.triggers.interval import IntervalTrigger

    from app.services.job_heartbeat import _enabled
    from app.services.job_staleness import CHECK_INTERVAL_MINUTES, check_jobs

    if not _enabled():
        return
    booted_at = datetime.now(timezone.utc)

    def _run_job_staleness_check() -> None:
        try:
            jobs = [
                (j.func.heartbeat_slug, j.func.heartbeat_config)
                for j in scheduler.get_jobs()
                if hasattr(j.func, "heartbeat_slug")
            ] + _outbox_jobs_run_elsewhere()
            check_jobs(jobs, booted_at=booted_at)
        except Exception as exc:
            capture_background_exception(exc, task="job_staleness_check")
            log.error("[JOB-STALENESS] check crashed", exc_info=True)

    scheduler.add_job(
        _run_job_staleness_check,
        IntervalTrigger(minutes=CHECK_INTERVAL_MINUTES),
        id="meh_3332_job_staleness_check",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=300,
    )


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    log.info("=" * 60)
    log.info("mehamakor backend starting up")
    log.info("db_url        = %s", _redacted_db_url())
    log.info("PORT          = %s", os.getenv("PORT", "<unset, default 8000>"))
    log.info(
        "SECRET_KEY set= %s", "yes" if os.getenv("SECRET_KEY") else "no (using default)"
    )
    log.info("ADMIN_EMAIL   = %s", os.getenv("ADMIN_EMAIL") or "<unset>")
    log.info("=" * 60)
    log.info("scheduling DB init in background — /health is live NOW")

    _missing = [
        name
        for name, val in [
            ("ADMIN_EMAIL", settings.admin_email),
            ("RESEND_API_KEY", settings.resend_api_key),
            ("WHATSAPP_ACCESS_TOKEN", settings.whatsapp_access_token),
        ]
        if not val
    ]
    if _missing:
        log.warning(
            "Optional env vars not set — some features disabled: %s",
            ", ".join(_missing),
        )

    # MEH-334: FRONTEND_URL/ENV drift guard (recurrence prevention for MEH-332).
    for issue in _check_frontend_url_consistency(settings.env, settings.frontend_url):
        log.warning(
            "FRONTEND_URL drift: %s — emails/links will point to wrong host (frontend_url=%s)",
            issue,
            settings.frontend_url,
        )

    # MEH-4637: refresh cached business pages after a public change.
    from app.services import page_revalidate

    page_revalidate.install()
    page_revalidate.report_missing_secret()

    # MEH-1319: single-replica invariant guard. Log-only (never crashes) —
    # Railway's worker/replica count is Sapir-domain. Logged among the boot
    # diagnostics, before the email fail-loud below.
    _replica_issue = _check_single_replica(
        {name: os.getenv(name) for name in _WORKER_COUNT_ENV_VARS}
    )
    if _replica_issue:
        log.error("SINGLE-REPLICA INVARIANT: %s", _replica_issue)

    # MEH-1164 (F6): fail-loud if the email delivery pipe is unconfigured in an
    # environment that must send email. Raised AFTER the diagnostics above so
    # the boot log still shows db_url/PORT/missing-vars/frontend-drift before
    # the process exits. Dev/test are never affected (email fail-open stays).
    _email_config_error = _check_email_delivery_config(
        settings.env, settings.resend_api_key
    )
    if _email_config_error:
        log.error("EMAIL CONFIG FATAL: %s", _email_config_error)
        raise RuntimeError(_email_config_error)

    # MEH-1596: boot facts published by GET /health, stored on app.state
    # alongside db_init_status (the same mechanism, the same place — no second
    # state holder). Both are set SYNCHRONOUSLY here so the keys exist from the
    # first request onward; alembic_head is then overwritten once by
    # _init_db_background. If that task fails, is cancelled, or never runs,
    # "unknown" is what /health reports — never a missing key and never a raise.
    #
    # UTC, deliberately: app/utils/clock.py is Asia/Jerusalem for availability
    # and vacation logic; a deploy timestamp is infrastructure, read by whoever
    # is looking at logs, so it stays UTC per the MEH-1596 spec.
    app.state.booted_at = datetime.now(timezone.utc).isoformat()
    app.state.alembic_head = "unknown"

    app.state.db_init_status = "initializing"
    app.state.db_init_task = asyncio.create_task(_init_db_background(app))

    # MEH-539: in-process daily scheduler for the 4 onboarding follow-up
    # emails. Single-replica Railway → no DB lock needed (Phase 2A decision).
    # (The staging weekly reset takes an advisory lock anyway — MEH-3630.)
    # 10:00 UTC = 13:00 Israel — after business start, before peak hours.
    from apscheduler.schedulers.background import BackgroundScheduler

    followup_scheduler = BackgroundScheduler(timezone="UTC")
    register_scheduler_jobs(followup_scheduler)
    followup_scheduler.start()
    app.state.followup_scheduler = followup_scheduler
    # MEH-3155: read from the schedule constants (the weekly full-week expiry
    # this line used to list was removed in MEH-2782).
    log.info(
        "[FOLLOWUP] scheduler started (UTC crontabs) — follow-ups %r"
        " + analytics roll-up %r (MEH-2283) + retention purge %r (MEH-2303)",
        FOLLOWUP_CRON,
        ANALYTICS_ROLLUP_CRON,
        RETENTION_PURGE_CRON,
    )

    yield

    log.info("[FOLLOWUP] stopping scheduler")
    followup_scheduler.shutdown(wait=False)
    log.info("mehamakor backend shutting down")
