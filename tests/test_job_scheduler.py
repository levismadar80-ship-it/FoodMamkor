"""MEH-4467 (TECH_DEBT row 1): jobs never hold more connections than the gate
leaves them, and a job that waits its turn runs late instead of not at all."""

import threading
import time
from datetime import datetime, timedelta, timezone

import pytest

from app import startup
from app.db_bulkhead import POOL_HEADROOM
from app.services.job_heartbeat import TICKS, build_scheduler


@pytest.fixture
def scheduler():
    sched = build_scheduler()
    release = threading.Event()
    yield sched, release
    release.set()
    if sched.running:
        sched.shutdown(wait=True)


def _until(condition, seconds: float = 5.0) -> bool:
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if condition():
            return True
        time.sleep(0.01)
    return False


def test_jobs_due_together_never_pass_the_reserved_connections(scheduler):
    sched, release = scheduler
    lock, running, peak, done = threading.Lock(), [0], [0], []

    def job(name: str) -> None:
        with lock:
            running[0] += 1
            peak[0] = max(peak[0], running[0])
        release.wait(5)
        with lock:
            running[0] -= 1
            done.append(name)

    for i in range(5):
        sched.add_job(job, args=[f"daily{i}"])
        sched.add_job(job, args=[f"tick{i}"], executor=TICKS)
    sched.start()
    assert _until(lambda: running[0] == POOL_HEADROOM)
    assert not _until(lambda: running[0] > POOL_HEADROOM, 0.3)
    release.set()
    assert _until(lambda: len(done) == 10), done
    assert peak[0] == POOL_HEADROOM


def test_a_long_daily_job_does_not_hold_up_an_order_tick(scheduler):
    sched, release = scheduler
    ticked = threading.Event()
    sched.add_job(release.wait, args=[5])
    sched.start()
    sched.add_job(ticked.set, executor=TICKS)
    assert ticked.wait(2)


def test_a_job_that_waited_its_turn_still_runs(scheduler):
    """APScheduler's own default drops a job that starts over 1 s late."""
    sched, _release = scheduler
    ran = threading.Event()
    late = datetime.now(timezone.utc) - timedelta(seconds=30)
    sched.add_job(ran.set, "date", run_date=late)
    sched.start()
    assert ran.wait(2)


def test_every_registered_job_may_wait_for_the_job_before_it(monkeypatch):
    for flag in ("watchdog_enabled", "rescue_bags_enabled"):
        monkeypatch.setattr(startup.settings, flag, True)
    monkeypatch.setattr(startup.settings, "product_orders_enabled", True, raising=False)
    monkeypatch.setattr(startup.settings, "outbox_external_worker", False)
    sched = build_scheduler()
    startup.register_scheduler_jobs(sched)
    sched.start(paused=True)  # fills in the defaults; runs nothing
    try:
        jobs = {j.id: j for j in sched.get_jobs()}
    finally:
        sched.shutdown(wait=False)
    short = {i: j.misfire_grace_time for i, j in jobs.items()}
    assert not {i: g for i, g in short.items() if g < 300}
    ticks = {i for i, j in jobs.items() if j.executor == TICKS}
    assert {"meh_3535_email_outbox", "meh_3296_product_orders"} <= ticks
    # A tick is short and frequent; a daily job there would hold orders up.
    assert not {i for i in ticks if "interval" not in str(jobs[i].trigger)}
