"""MEH-3533 — a nightly backup that never runs raises an alert.

A failed run already reported itself. A run that never started did not: the
Sentry Crons monitor for it is disabled (the $0 plan has one seat). Now the
backup script records its success in the database, and the backend's overdue-job
check reads it.
"""

from __future__ import annotations

import importlib.util
import os
import re
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from app.models import AdminSetting
from app.services import job_staleness

_ROOT = Path(__file__).resolve().parents[1]
SLUG = "production-db-backup"
OK_KEY = f"job_ok:{SLUG}"
NOW = datetime(2026, 12, 22, 12, 0, tzinfo=UTC)


@pytest.fixture()
def backup():
    spec = importlib.util.spec_from_file_location(
        "backup_production_db", _ROOT / "scripts" / "backup_production_db.py"
    )
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


@pytest.fixture()
def alerts(monkeypatch):
    seen: list[str] = []

    def fake_alert(kind, slug, message, extra):
        seen.append(slug)
        return True

    monkeypatch.setattr(job_staleness, "report_ops_alert", fake_alert)
    return seen


def _last_ok(db, when: datetime) -> None:
    db.add(AdminSetting(key=OK_KEY, value=when.isoformat()))
    db.commit()


def test_backup_27_hours_old_alerts_even_right_after_a_deploy(db, alerts):
    _last_ok(db, NOW - timedelta(hours=27))
    booted_at = NOW - timedelta(minutes=5)
    assert job_staleness.check_jobs([], booted_at=booted_at, now=NOW) == [SLUG]
    assert alerts == [SLUG]


def test_backup_25_hours_old_is_on_time(db, alerts):
    _last_ok(db, NOW - timedelta(hours=25))
    booted_at = NOW - timedelta(days=3)
    assert job_staleness.check_jobs([], booted_at=booted_at, now=NOW) == []
    assert alerts == []


@pytest.mark.parametrize("row", [None, "not a date"])
def test_no_readable_success_is_measured_from_the_first_look(db, alerts, row):
    if row is not None:
        db.add(AdminSetting(key=OK_KEY, value=row))
        db.commit()
    assert job_staleness.check_jobs([], booted_at=NOW, now=NOW) == []
    # Each check here comes from a process that has just started.
    day_later = NOW + timedelta(hours=25)
    assert job_staleness.check_jobs([], booted_at=day_later, now=day_later) == []
    late = NOW + timedelta(hours=27)
    assert job_staleness.check_jobs([], booted_at=late, now=late) == [SLUG]
    assert alerts == [SLUG]


def test_the_script_writes_what_the_backend_reads(db, backup):
    url = os.environ["DATABASE_URL"]
    _last_ok(db, NOW - timedelta(days=400))
    assert backup.record_last_ok(url) is True
    db.expire_all()
    assert job_staleness.overdue_outside_slugs(db, now=datetime.now(UTC)) == []


def _run(monkeypatch, backup, *, uploaded: bool) -> tuple[int, list[str]]:
    recorded: list[str] = []
    for name in backup.REQUIRED_ENV_VARS:
        monkeypatch.setenv(name, "x")

    def fake_dump(_url, path):
        path.write_bytes(b"dump")
        return True

    monkeypatch.setattr(backup, "run_pg_dump", fake_dump)
    monkeypatch.setattr(backup, "upload_to_r2", lambda *_: uploaded)
    monkeypatch.setattr(backup, "record_last_ok", recorded.append)
    return backup.run_backup(), recorded


def test_only_an_uploaded_backup_is_recorded(monkeypatch, backup):
    assert _run(monkeypatch, backup, uploaded=True) == (backup.EXIT_OK, ["x"])
    assert _run(monkeypatch, backup, uploaded=False) == (backup.EXIT_UPLOAD_FAILED, [])


def test_a_database_that_refuses_the_write_does_not_raise(backup, caplog):
    url = "postgresql://someone:sample-password@127.0.0.1:1/none"
    assert backup.record_last_ok(url) is False
    assert "Could not record the backup time" in caplog.text
    assert "sample-password" not in caplog.text


def test_the_checked_schedule_is_the_one_railway_runs():
    railway = (_ROOT / ".railway" / "railway.ts").read_text(encoding="utf-8")
    block = railway[railway.index('service("backup-cron"') :]
    cron = re.search(r'cronSchedule:\s*"([^"]+)"', block)
    assert cron is not None
    assert dict(job_staleness.OUTSIDE_JOBS)[SLUG]["schedule"]["value"] == cron.group(1)
