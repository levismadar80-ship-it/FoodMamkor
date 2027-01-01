"""MEH-3535: the durable email queue (services/email_outbox.py), the two
routes that now queue instead of sending, and the worker loop (app/worker.py).

What each test would catch if it broke is said in its name: an email lost to
a Resend error, an email sent for a rolled-back cause, a test business
emailed, a stale backlog sent, a row taken by two dispatchers, the worker not
stopping on SIGTERM, the web process dispatching after the worker took over.
"""

import ast
import os
import re
import signal
import threading
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

import app.routers.admin_decisions as admin_module
import app.services.email_outbox as outbox
from app import startup, worker
from app.config import settings
from app.database import SessionLocal
from app.models.email_outbox import EMAIL_OUTBOX_OUTCOMES, EmailOutbox
from app.services import owner_tomorrow_email, rescue_reminders, retention_purge
from app.utils.clock import utc_now
from conftest import auth_header, make_producer, make_user
from app.models.models import Registration
from test_meh2763_registrations import _event, _experience, _owner, _signup

REVISION = (
    Path(__file__).resolve().parents[1]
    / "backend/alembic/versions/20261120_2300_c5e7a9b1d3f6_meh3535_email_outbox.py"
)
TEST_IMAGE = "https://res.cloudinary.com/demo/image/upload/v1/test.jpg"


@pytest.fixture
def provider(monkeypatch):
    """Resend, as the dispatcher sees it: answers from `script` in turn
    ("sent" once it runs out), and records every address it was handed."""
    state = {"script": [], "to": []}

    def _send(to, subject, body, html=None, reply_to=None, kind=None):
        state["to"].append(to)
        return state["script"].pop(0) if state["script"] else "sent"

    monkeypatch.setattr(outbox.email_service, "send_email_result", _send)
    return state


def _rows(db, **filters):
    db.expire_all()
    return (
        db.query(EmailOutbox)
        .filter_by(**filters)
        .order_by(EmailOutbox.created_at)
        .all()
    )


def _queue_one(db, to="her@example.com", **kw):
    outbox.enqueue_email(db, kw.pop("kind", "probe"), to, "נושא", "גוף", **kw)
    db.commit()
    return _rows(db)[-1]


# --- the schema ---------------------------------------------------------------


def test_the_revision_literals_match_the_model():
    tree = ast.parse(REVISION.read_text(encoding="utf-8"))
    literal = next(
        node.value
        for node in tree.body
        if isinstance(node, ast.Assign) and node.targets[0].id == "OUTCOMES"  # type: ignore[attr-defined]
    )
    assert ast.literal_eval(literal) == EMAIL_OUTBOX_OUTCOMES


# --- the queue ------------------------------------------------------------------


def test_a_resend_error_is_retried_not_lost(db, provider):
    row = _queue_one(db)
    provider["script"] = ["failed"]
    now = utc_now()

    assert outbox.dispatch_due(db, now=now) == 1
    row = _rows(db, id=row.id)[0]
    assert (row.outcome, row.attempts, row.last_error) == ("pending", 1, "provider")
    assert row.send_after == now + outbox.RETRY_BASE
    assert row.to_email == "her@example.com"  # kept until it is sent

    # Not due yet: nothing is sent again before the backoff.
    assert outbox.dispatch_due(db, now=now) == 0
    assert outbox.dispatch_due(db, now=row.send_after) == 1
    row = _rows(db, id=row.id)[0]
    assert row.outcome == "sent"
    assert provider["to"] == ["her@example.com", "her@example.com"]


def test_a_sent_row_keeps_no_address_and_no_words(db, provider):
    row = _queue_one(db, html="<p>גוף</p>", reply_to="r@example.com")
    outbox.dispatch_due(db)
    row = _rows(db, id=row.id)[0]
    assert row.outcome == "sent" and row.sent_at is not None
    assert (row.to_email, row.subject, row.body, row.html, row.reply_to) == (None,) * 5
    assert row.kind == "probe"


def test_five_provider_failures_close_the_row_as_failed(db, provider):
    row = _queue_one(db)
    provider["script"] = ["failed"] * outbox.MAX_ATTEMPTS
    for _ in range(outbox.MAX_ATTEMPTS):
        # Each retry at the moment its backoff says it is due.
        outbox.dispatch_due(db, now=_rows(db, id=row.id)[0].send_after)
    row = _rows(db, id=row.id)[0]
    assert (row.outcome, row.attempts) == ("failed", outbox.MAX_ATTEMPTS)
    assert row.to_email is None
    assert len(provider["to"]) == outbox.MAX_ATTEMPTS


def test_a_final_answer_that_is_not_sent_is_skipped_once(db, provider):
    row = _queue_one(db)
    provider["script"] = ["skipped"]  # a reserved test domain
    outbox.dispatch_due(db)
    row = _rows(db, id=row.id)[0]
    assert (row.outcome, row.last_error, row.attempts) == ("skipped", "skipped", 0)
    assert outbox.dispatch_due(db) == 0


def test_a_dispatcher_without_the_resend_key_leaves_the_row_waiting(db, provider):
    """A worker deployed without RESEND_API_KEY must not eat or delay the queue:
    the row is left exactly as it was and the batch stops."""
    row = _queue_one(db)
    second = _queue_one(db, to="him@example.com")
    before = row.send_after
    provider["script"] = ["unconfigured"]
    now = utc_now()
    assert outbox.dispatch_due(db, now=now) == 0
    row = _rows(db, id=row.id)[0]
    assert (row.outcome, row.attempts, row.last_error) == ("pending", 0, None)
    assert row.to_email == "her@example.com"
    # Not pushed forward: a dispatcher that has the key takes it at once.
    assert row.send_after == before
    # And the batch stopped: the second row was not handed to the provider.
    assert provider["to"] == ["her@example.com"]
    assert _rows(db, id=second.id)[0].attempts == 0
    # The key arrives: both rows go out on the same tick.
    assert outbox.dispatch_due(db, now=now) == 2
    assert sorted(r.outcome for r in _rows(db)) == ["sent", "sent"]


def test_a_resend_failure_ends_the_batch(db, provider):
    """Resend down: one 10 s timeout per tick, not one per queued row."""
    _queue_one(db, to="a@example.com")
    _queue_one(db, to="b@example.com")
    provider["script"] = ["failed"]
    assert outbox.dispatch_due(db) == 1
    assert provider["to"] == ["a@example.com"]
    assert sorted(r.outcome for r in _rows(db)) == ["pending", "pending"]


def test_a_stop_request_ends_the_batch_between_rows(db, provider):
    """The worker's SIGTERM is honoured between rows, never mid-batch-of-25."""
    _queue_one(db, to="a@example.com")
    _queue_one(db, to="b@example.com")
    calls = []

    def _stop():
        calls.append(1)
        return len(calls) > 1  # let the first row through, then stop

    assert outbox.dispatch_due(db, should_stop=_stop) == 1
    assert provider["to"] == ["a@example.com"]


def test_a_commit_that_fails_after_the_send_is_retried_not_failed(
    db, provider, monkeypatch
):
    """At least once: the send happened but the commit did not — the row stays
    pending, one attempt spent, and goes out again (never «failed» at once)."""
    row = _queue_one(db)
    real_commit = db.commit
    state = {"n": 0}

    def _flaky_commit():
        state["n"] += 1
        if state["n"] == 1:
            raise RuntimeError("db blip")
        real_commit()

    monkeypatch.setattr(db, "commit", _flaky_commit)
    outbox.dispatch_due(db)
    monkeypatch.setattr(db, "commit", real_commit)
    got = _rows(db, id=row.id)[0]
    assert (got.outcome, got.attempts, got.last_error) == ("pending", 1, "error")
    assert got.to_email == "her@example.com"
    outbox.dispatch_due(db, now=got.send_after)
    assert _rows(db, id=row.id)[0].outcome == "sent"
    assert provider["to"] == ["her@example.com", "her@example.com"]


def test_a_stale_backlog_is_dropped_not_sent(db, provider):
    row = _queue_one(db)
    later = row.created_at + outbox.STALE_AFTER + timedelta(minutes=1)
    outbox.dispatch_due(db, now=later)
    row = _rows(db, id=row.id)[0]
    assert (row.outcome, row.last_error) == ("skipped", "stale")
    assert provider["to"] == []


@pytest.mark.parametrize(
    "kind",
    [
        owner_tomorrow_email.KIND,
        rescue_reminders.REMINDER_KIND,
        rescue_reminders.EVENING_REMINDER_KIND,
    ],
)
def test_an_email_that_says_today_or_tomorrow_is_dropped_after_its_day(
    db, provider, kind
):
    outbox.enqueue_email(db, kind, "her@example.com", "מחר אצלכם", "גוף")
    db.commit()
    row = _rows(db, kind=kind)[0]
    # 12:00 Israel: the same day three hours on, then the next day.
    noon = datetime(2027, 1, 5, 10, 0, tzinfo=timezone.utc)
    row.created_at = row.send_after = noon
    db.commit()
    outbox.dispatch_due(db, now=noon + timedelta(days=1))
    row = _rows(db, kind=kind)[0]
    assert (row.outcome, row.last_error) == ("skipped", "stale")
    assert provider["to"] == []


def test_a_day_bound_email_still_goes_later_the_same_day(db, provider):
    kind = owner_tomorrow_email.KIND
    outbox.enqueue_email(db, kind, "her@example.com", "מחר אצלכם", "גוף")
    db.commit()
    row = _rows(db, kind=kind)[0]
    noon = datetime(2027, 1, 5, 10, 0, tzinfo=timezone.utc)
    row.created_at = row.send_after = noon
    db.commit()
    outbox.dispatch_due(db, now=noon + timedelta(hours=11))  # 23:00 Israel
    assert provider["to"] == ["her@example.com"]


def test_a_rolled_back_cause_queues_nothing(db, provider):
    outbox.enqueue_email(db, "probe", "her@example.com", "נושא", "גוף")
    db.rollback()
    assert _rows(db) == []


def test_a_test_row_and_a_missing_address_queue_nothing(db):
    outbox.enqueue_email(db, "probe", "her@example.com", "s", "b", test_cause=True)
    outbox.enqueue_email(db, "probe", None, "s", "b")
    outbox.enqueue_email(db, "probe", "", "s", "b")
    db.commit()
    assert _rows(db) == []


def test_a_row_locked_by_one_dispatcher_is_skipped_by_the_other(db, provider):
    row = _queue_one(db)
    holder = SessionLocal()
    try:
        held = holder.query(EmailOutbox).filter_by(id=row.id).with_for_update().one()
        assert held.outcome == "pending"
        other = SessionLocal()
        try:
            assert outbox.dispatch_due(other) == 0
        finally:
            other.close()
    finally:
        holder.rollback()
        holder.close()
    assert provider["to"] == []
    assert outbox.dispatch_due(db) == 1


def test_one_crashing_row_does_not_stop_the_batch(db, provider, monkeypatch):
    first = _queue_one(db, to="a@example.com")
    _queue_one(db, to="b@example.com")
    real = outbox._handle

    def _handle(session, row, now):
        if row.id == first.id:
            raise RuntimeError("boom")
        return real(session, row, now)

    monkeypatch.setattr(outbox, "_handle", _handle)
    assert outbox.dispatch_due(db) == 2
    # The crash spends one attempt and waits; it is not final, and it keeps
    # its address and words for the retry.
    crashed = _rows(db, id=first.id)[0]
    assert (crashed.outcome, crashed.attempts, crashed.last_error) == (
        "pending",
        1,
        "error",
    )
    assert crashed.to_email == "a@example.com"
    assert sorted(r.outcome for r in _rows(db)) == ["pending", "sent"]
    assert provider["to"] == ["b@example.com"]


def test_a_row_that_keeps_crashing_closes_after_five_tries(db, provider, monkeypatch):
    row = _queue_one(db)
    monkeypatch.setattr(
        outbox, "_handle", lambda *_: (_ for _ in ()).throw(RuntimeError("boom"))
    )
    when = utc_now()
    for _ in range(outbox.MAX_ATTEMPTS):
        outbox.dispatch_due(db, now=when)
        when = when + timedelta(hours=1)
    got = _rows(db, id=row.id)[0]
    assert (got.outcome, got.attempts) == ("failed", outbox.MAX_ATTEMPTS)
    assert got.to_email is None


# --- the routes that queue ----------------------------------------------------------


def _approvable(db, *, is_test=False):
    producer = make_producer(
        db, status="pending", images=[TEST_IMAGE], phone_verified=True
    )
    producer.is_test = is_test
    owner = make_user(db, role="producer", email="owner3535@example.com")
    owner.producer_id = producer.id
    db.commit()
    return producer


@pytest.fixture
def quiet_whatsapp(monkeypatch):
    monkeypatch.setattr(admin_module, "notify_producer_approved", lambda *a, **k: None)


def test_approval_queues_the_welcome_email_and_resend_down_does_not_lose_it(
    client, db, provider, quiet_whatsapp
):
    producer = _approvable(db)
    admin = make_user(db, role="admin")
    provider["script"] = ["failed"]

    r = client.post(
        f"/admin/producers/{producer.id}/approve?slug=test-farm", headers=auth_header(admin)
    )
    assert r.status_code == 200, r.text
    (row,) = _rows(db)
    assert (row.kind, row.to_email, row.outcome) == (
        "producer_approved",
        "owner3535@example.com",
        "pending",
    )
    assert row.subject == "ברוכים הבאים למהמקור"
    assert row.html and "<html" in row.html  # the HTML part rides along
    assert provider["to"] == []  # not sent inside the request

    outbox.dispatch_due(db)  # Resend is down
    row = _rows(db, id=row.id)[0]
    assert row.outcome == "pending" and row.attempts == 1
    outbox.dispatch_due(db, now=row.send_after)  # back up
    assert _rows(db, id=row.id)[0].outcome == "sent"
    assert provider["to"] == ["owner3535@example.com"] * 2


def test_a_slug_collision_retry_queues_one_email_with_the_slug_that_won(
    client, db, provider, quiet_whatsapp, monkeypatch
):
    """The approval email rides the approval's own commit. On the slug race the
    first commit rolls back — taking its queued email with it — and the retry
    queues it again: exactly one row, carrying the slug that was committed."""
    from app.services import producer_approval

    winner = make_producer(
        db, status="approved", images=[TEST_IMAGE], phone_verified=True
    )
    winner.slug = "taken-slug"
    db.commit()
    producer = _approvable(db)
    admin = make_user(db, role="admin")
    real_ensure = producer_approval._ensure_unique_slug
    calls = {"n": 0}

    def racing_ensure(session, base_slug, **kwargs):
        calls["n"] += 1
        return (
            "taken-slug"
            if calls["n"] == 1
            else real_ensure(session, base_slug, **kwargs)
        )

    monkeypatch.setattr(producer_approval, "_ensure_unique_slug", racing_ensure)
    r = client.post(
        f"/admin/producers/{producer.id}/approve?slug=test-farm", headers=auth_header(admin)
    )
    assert r.status_code == 200, r.text
    assert calls["n"] == 2, "the collision never happened; this test proves nothing"
    db.expire_all()
    slug = db.get(type(producer), producer.id).slug
    assert slug and slug != "taken-slug"
    rows = _rows(db, kind="producer_approved")
    assert len(rows) == 1
    assert f"/p/{slug}" in rows[0].body
    assert "/p/taken-slug" not in rows[0].body


def test_approving_a_test_business_queues_nothing(client, db, provider, quiet_whatsapp):
    producer = _approvable(db, is_test=True)
    admin = make_user(db, role="admin")
    r = client.post(
        f"/admin/producers/{producer.id}/approve?slug=test-farm", headers=auth_header(admin)
    )
    assert r.status_code == 200, r.text
    assert _rows(db) == []


def test_reject_and_request_changes_queue_their_emails(
    client, db, provider, quiet_whatsapp, monkeypatch
):
    monkeypatch.setattr(
        admin_module, "notify_producer_changes_requested", lambda *a, **k: None
    )
    admin = make_user(db, role="admin")
    producer = _approvable(db)
    r = client.post(
        f"/admin/producers/{producer.id}/request-changes",
        json={"feedback": "נא להוסיף תמונה של הרישיון"},
        headers=auth_header(admin),
    )
    assert r.status_code == 200, r.text
    r = client.post(
        f"/admin/producers/{producer.id}/reject",
        json={"reason": "חסר רישיון עסק"},
        headers=auth_header(admin),
    )
    assert r.status_code == 200, r.text
    assert [row.kind for row in _rows(db)] == [
        "producer_changes_requested",
        "producer_rejected",
    ]


def test_a_signup_queues_both_emails_in_its_own_transaction(client, db, provider):
    owner = _owner(db, email="owner-ev3535@example.com")
    ev = _event(db, owner, max_participants=10)
    r = client.post(f"/events/{ev.id}/registrations", json=_signup())
    assert r.status_code == 201, r.text
    rows = _rows(db)
    assert sorted((row.kind, row.to_email) for row in rows) == [
        ("owner_new_registration", "owner-ev3535@example.com"),
        ("visitor_confirmation", "dana@example.com"),
    ]
    assert provider["to"] == []
    assert outbox.dispatch_due(db) == 2
    assert sorted(provider["to"]) == ["dana@example.com", "owner-ev3535@example.com"]


def test_a_300_character_title_still_signs_up(client, db, provider):
    owner = _owner(db, email="owner-long@example.com")
    ev = _event(db, owner, title="א" * 300, max_participants=10)
    r = client.post(f"/events/{ev.id}/registrations", json=_signup())
    assert r.status_code == 201, r.text
    assert len(_rows(db)) == 2
    assert all(len(row.subject) > 300 for row in _rows(db))


def test_a_workshop_signup_queues_both_emails(client, db, provider):
    host = _owner(db, email="host3535@example.com")
    ex = _experience(db, host, max_participants=5)
    r = client.post(f"/experiences/{ex.id}/registrations", json=_signup())
    assert r.status_code == 201, r.text
    assert sorted((row.kind, row.to_email) for row in _rows(db)) == [
        ("owner_new_registration", "host3535@example.com"),
        ("visitor_confirmation", "dana@example.com"),
    ]


def test_a_full_event_queues_only_the_waitlist_email_and_commits_it(
    client, db, provider
):
    owner = _owner(db, email="owner-full@example.com")
    ev = _event(db, owner, max_participants=1)
    assert (
        client.post(
            f"/events/{ev.id}/registrations", json=_signup(email="a@example.com")
        ).status_code
        == 201
    )
    r = client.post(
        f"/events/{ev.id}/registrations",
        json={**_signup(email="w@example.com"), "waitlist": True},
    )
    assert r.status_code == 201 and r.json() == {"status": "waitlisted"}, r.text
    assert [row.kind for row in _rows(db) if row.to_email == "w@example.com"] == [
        "waitlist_confirmation"
    ]
    assert db.query(Registration).filter_by(email="w@example.com").count() == 1


def test_a_signup_with_a_test_host_queues_nothing(client, db, provider):
    host = _owner(db, email="host-test@example.com")
    host.is_test = True
    db.commit()
    ex = _experience(db, host, max_participants=5)
    r = client.post(f"/experiences/{ex.id}/registrations", json=_signup())
    assert r.status_code == 201, r.text
    assert _rows(db) == []


def test_if_the_email_cannot_be_queued_the_signup_is_still_kept(
    client, db, monkeypatch
):
    """A sign-up never fails because of its email (as before the queue): the
    error is reported, the 201 stands, the registration row is kept."""
    owner = _owner(db, email="owner-atomic@example.com")
    ev = _event(db, owner, max_participants=10)

    def _boom(*a, **k):
        raise RuntimeError("queue down")

    import app.routers.registrations as reg_router

    reported = []
    monkeypatch.setattr(reg_router, "enqueue_email", _boom)
    monkeypatch.setattr(
        reg_router,
        "capture_background_exception",
        lambda exc, task: reported.append(task),
    )
    r = client.post(f"/events/{ev.id}/registrations", json=_signup())
    assert r.status_code == 201, r.text
    db.expire_all()
    assert db.query(Registration).count() == 1
    assert _rows(db) == []
    assert reported == ["email_outbox_enqueue", "email_outbox_enqueue"]


def test_an_approval_whose_email_cannot_be_queued_still_answers_200(
    client, db, quiet_whatsapp, monkeypatch
):
    producer = _approvable(db)
    admin = make_user(db, role="admin")

    def _boom(*a, **k):
        raise RuntimeError("queue down")

    monkeypatch.setattr(admin_module, "enqueue_email", _boom)
    r = client.post(
        f"/admin/producers/{producer.id}/approve?slug=test-farm", headers=auth_header(admin)
    )
    assert r.status_code == 200, r.text
    db.expire_all()
    assert db.get(type(producer), producer.id).status == "approved"


# --- who dispatches -----------------------------------------------------------------


class _Scheduler:
    def __init__(self):
        self.ids = []

    def add_job(self, func, trigger, **kw):
        self.ids.append(kw["id"])


def test_the_web_scheduler_dispatches_until_the_worker_takes_over(monkeypatch):
    monkeypatch.setattr(settings, "outbox_external_worker", False)
    web = _Scheduler()
    startup._register_outbox_jobs(web)
    assert "meh_3535_email_outbox" in web.ids

    monkeypatch.setattr(settings, "outbox_external_worker", True)
    handed_over = _Scheduler()
    startup._register_outbox_jobs(handed_over)
    assert handed_over.ids == []


def test_the_overdue_check_watches_the_worker_once_it_owns_the_queue(monkeypatch):

    monkeypatch.setattr(settings, "product_orders_enabled", True, raising=False)
    monkeypatch.setattr(settings, "outbox_external_worker", False)
    assert startup._outbox_jobs_run_elsewhere() == []
    monkeypatch.setattr(settings, "outbox_external_worker", True)
    assert [slug for slug, _ in startup._outbox_jobs_run_elsewhere()] == [
        "email-outbox-tick",
        "product-orders-tick",
    ]


def test_the_worker_sends_the_queue_every_tick_and_orders_every_fourth(monkeypatch):
    calls = []
    monkeypatch.setattr(startup, "_run_email_outbox_job", lambda: calls.append("email"))
    monkeypatch.setattr(
        startup, "_run_product_order_jobs", lambda: calls.append("orders")
    )

    monkeypatch.setattr(settings, "product_orders_enabled", True, raising=False)
    for tick in range(5):
        worker.run_once(tick)
    assert calls.count("email") == 5
    assert calls.count("orders") == 2  # ticks 0 and 4: every two minutes

    calls.clear()
    monkeypatch.setattr(settings, "product_orders_enabled", False, raising=False)
    worker.run_once(0)
    assert calls == ["email"]


def test_the_worker_actually_sends_a_queued_row(db, provider):
    _queue_one(db, to="w@example.com")
    worker.run_once(1)
    assert provider["to"] == ["w@example.com"]
    assert _rows(db)[0].outcome == "sent"


@pytest.mark.skipif(
    threading.current_thread() is not threading.main_thread(),
    reason="MEH-3535: signal handlers install only on the main thread",
)
def test_the_worker_stops_on_sigterm_without_waiting_out_the_tick(monkeypatch):
    monkeypatch.setattr(settings, "resend_api_key", "re_test_key")
    monkeypatch.setattr(worker, "run_once", lambda tick: [])
    monkeypatch.setattr(worker, "TICK_SECONDS", 60)
    previous = signal.getsignal(signal.SIGTERM)
    timer = threading.Timer(0.3, lambda: os.kill(os.getpid(), signal.SIGTERM))
    started = time.monotonic()
    timer.start()
    try:
        assert worker.main() == 0
    finally:
        timer.cancel()
        signal.signal(signal.SIGTERM, previous)
    assert time.monotonic() - started < 5


def test_the_worker_refuses_to_start_without_the_resend_key(monkeypatch):
    """A keyless worker would sit on the queue unseen; a refused start is seen."""
    monkeypatch.setattr(settings, "resend_api_key", "")
    ran = []
    monkeypatch.setattr(worker, "run_once", lambda tick: ran.append(tick) or [])
    assert worker.main(stop=threading.Event(), max_ticks=1) == 1
    assert ran == []


def test_a_stop_during_the_email_tick_ends_the_batch_after_the_row_in_flight(
    db, provider, monkeypatch
):
    """SIGTERM mid-batch: the worker's email tick stops between rows, so the
    process exits after one Resend call, not after up to 25."""
    for n in range(3):
        _queue_one(db, to=f"r{n}@example.com")

    def _send_then_sigterm(to, subject, body, html=None, reply_to=None, kind=None):
        provider["to"].append(to)
        outbox.STOP.set()  # what worker._stop does on SIGTERM
        return "sent"

    monkeypatch.setattr(outbox.email_service, "send_email_result", _send_then_sigterm)
    try:
        startup._run_email_outbox_job()
    finally:
        outbox.STOP.clear()
    assert len(provider["to"]) == 1
    assert sorted(r.outcome for r in _rows(db)) == ["pending", "pending", "sent"]


def test_the_railway_worker_config_starts_the_worker_and_not_the_web_boot():
    # Source text on purpose: nothing in the suite runs the Railway IaC file
    # (.railway/railway.ts, MEH-2955), so its shape is read here.
    text = (Path(__file__).resolve().parents[1] / ".railway" / "railway.ts").read_text()
    worker = re.search(r'const outboxWorker = service\((.*?)\n  \}\);', text, re.S)
    assert worker, "outbox worker service block not found in .railway/railway.ts"
    block = worker.group(1)
    assert re.search(r'start:\s*"python -u -m app\.worker"', block)
    assert "migrate_on_boot" not in block and "uvicorn" not in block
    assert "healthcheck" not in block


# --- retention ----------------------------------------------------------------------


def test_the_purge_deletes_outbox_rows_after_thirty_days(db, provider):
    old = _queue_one(db, to="old@example.com")
    new = _queue_one(db, to="new@example.com")
    old.created_at = utc_now() - timedelta(
        days=retention_purge.EMAIL_OUTBOX_RETENTION_DAYS + 1
    )
    db.commit()
    result = retention_purge.run_purge(db)
    assert result.email_outbox_deleted == 1
    assert [r.id for r in _rows(db)] == [new.id]
