"""MEH-4146: outside production a scheduled job sends no email and no WhatsApp.

The daily «בית עסק אחד מחכה לאישור יותר מיומיים» digest reached Sapir from
staging every morning: the MEH-3402 guard lets staff addresses through, and a
cron digest is addressed to the admin. These tests drive the REAL job
(`app.startup._run_admin_pending_reminder_job`) and the real senders with only
the transport mocked.
"""

from __future__ import annotations

from datetime import timedelta
from unittest.mock import MagicMock

import pytest

from app import startup
from app.config import settings
from app.models.email_outbox import EmailOutbox
from app.services import email as email_mod
from app.services import outbound_guard
from app.services.email_outbox import enqueue_email
from app.utils.clock import utc_now

ADMIN = "sapir.admin@example.org"  # a staff address — the leak MEH-4146 closed


@pytest.fixture
def resend_spy(monkeypatch):
    sent: list[dict] = []
    fake = MagicMock()
    fake.Emails.send.side_effect = lambda params: sent.append(params)
    monkeypatch.setattr(settings, "resend_api_key", "re_test")
    monkeypatch.setattr(settings, "admin_email", ADMIN)
    monkeypatch.setattr(settings, "admin_whatsapp_to", "0501234567")
    monkeypatch.setattr(email_mod, "configure_resend", lambda _key: fake)
    # example.org is a reserved domain that _deliver skips; the spy must see
    # the send, so the reserved-domain rule is switched off here.
    monkeypatch.setattr(email_mod, "_is_reserved_domain", lambda _to: False)
    return sent


@pytest.fixture
def staging(monkeypatch):
    monkeypatch.setattr(outbound_guard, "is_production", lambda: False)


@pytest.fixture
def production(monkeypatch):
    monkeypatch.setattr(outbound_guard, "is_production", lambda: True)


def _overdue_business(db):
    from conftest import make_producer

    p = make_producer(db, name="משק לבדיקה", status="pending")
    p.created_at = utc_now() - timedelta(days=10)
    p.submitted_for_review_at = None
    p.resubmitted_at = None
    db.commit()
    return p


# ── the reported email, end to end ─────────────────────────────────────


def test_staging_admin_digest_job_sends_nothing(db, staging, resend_spy, monkeypatch):
    _overdue_business(db)
    monkeypatch.setattr("app.database.SessionLocal", lambda: db)
    monkeypatch.setattr(db, "close", lambda: None)
    startup._run_admin_pending_reminder_job()
    db.rollback()  # the job's read transaction; teardown truncates
    assert resend_spy == []


def test_production_admin_digest_job_still_sends(
    db, production, resend_spy, monkeypatch
):
    _overdue_business(db)
    monkeypatch.setattr("app.database.SessionLocal", lambda: db)
    monkeypatch.setattr(db, "close", lambda: None)
    startup._run_admin_pending_reminder_job()
    db.rollback()
    assert [m["to"] for m in resend_spy] == [ADMIN]
    assert "מחכה לאישור" in resend_spy[0]["subject"]


# ── the choke points ──────────────────────────────────────────────────


def test_staff_address_outside_a_job_still_sends_on_staging(staging, resend_spy):
    # A tester's own click (a request, not a cron) keeps MEH-3402's behaviour.
    email_mod.send_email(ADMIN, "s", "b")
    assert [m["to"] for m in resend_spy] == [ADMIN]


def test_send_email_and_result_inside_a_job_on_staging(staging, resend_spy):
    with outbound_guard.scheduled_job("x"):
        email_mod.send_email(ADMIN, "s", "b")
        assert email_mod.send_email_result(ADMIN, "s", "b") == "skipped"
    assert resend_spy == []


def test_enqueue_inside_a_job_on_staging_queues_nothing(db, staging):
    with outbound_guard.scheduled_job("x"):
        enqueue_email(db, "other", ADMIN, "s", "b")
    db.flush()
    assert db.query(EmailOutbox).count() == 0


def test_enqueue_inside_a_job_in_production_queues(db, production):
    with outbound_guard.scheduled_job("x"):
        enqueue_email(db, "other", ADMIN, "s", "b")
    db.flush()
    assert db.query(EmailOutbox).count() == 1


def test_whatsapp_admin_number_inside_a_job_on_staging(staging, resend_spy):
    assert outbound_guard.phone_allowed("0501234567") is True
    with outbound_guard.scheduled_job("x"):
        assert outbound_guard.phone_allowed("0501234567") is False


def test_context_resets_after_the_job(staging):
    with outbound_guard.scheduled_job("x"):
        assert outbound_guard.scheduled_send_blocked() == "x"
    assert outbound_guard.scheduled_send_blocked() is None


# ── every scheduled job is covered ────────────────────────────────────

# Jobs that run outside the scheduled-mail context, each with its reason.
# Adding one here means its sends reach the admin's inbox from staging.
QUEUE_DELIVERY_JOBS = {
    "email-outbox-tick": "delivers mail a request queued (MEH-3535)",
    "product-orders-tick": "delivers order messages a request queued (MEH-3296)",
}
# Jobs registered without @heartbeat, each with why it cannot send.
NON_HEARTBEAT_JOBS = {
    "meh_3332_job_staleness_check": "registered in production only",
    "meh_3630_staging_weekly_reset": "runs a reset script, sends nothing",
}


@pytest.mark.parametrize("railway_env", ["production", "staging"])
def test_every_registered_job_is_in_the_scheduled_mail_context(
    monkeypatch, railway_env
):
    from apscheduler.schedulers.background import BackgroundScheduler

    monkeypatch.setenv("RAILWAY_ENVIRONMENT", railway_env)
    scheduler = BackgroundScheduler(timezone="UTC")
    startup.register_scheduler_jobs(scheduler)
    jobs = scheduler.get_jobs()
    assert len(jobs) >= 8  # the real scheduler, not an empty one
    for job in jobs:
        slug = getattr(job.func, "heartbeat_slug", None)
        if slug is None:
            assert job.id in NON_HEARTBEAT_JOBS, (
                f"{job.id}: no @heartbeat, so no MEH-4146 context"
            )
            continue
        opted_out = job.func.delivers_queued_mail
        assert opted_out == (slug in QUEUE_DELIVERY_JOBS), slug
