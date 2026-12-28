"""MEH-4234 — the backup scripts read R2_BACKUP_* and fall back to the legacy
R2_* names (expand step of the rename, docs/ENVIRONMENT.md «שמות» rule 7).

What must hold while both names exist: the new name wins, the legacy one
still lets the cron run, the log says which NAME was read and never a value,
and a variable missing under both names stops the run before any work.
"""

from __future__ import annotations

import importlib.util
import logging
from pathlib import Path

import pytest

_SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"
_ALL = (
    "DATABASE_URL",
    "R2_ACCOUNT_ID",
    "R2_ENDPOINT",
    "ENV",
    "R2_BACKUP_ACCESS_KEY_ID",
    "R2_BACKUP_SECRET_ACCESS_KEY",
    "R2_BACKUP_BUCKET",
    "R2_ACCESS_KEY_ID",
    "R2_SECRET_ACCESS_KEY",
    "R2_BUCKET_NAME",
)


def _load(name: str):
    spec = importlib.util.spec_from_file_location(name, _SCRIPTS / f"{name}.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


@pytest.fixture(params=["backup_production_db", "restore_from_backup"])
def script(request, monkeypatch):
    for v in _ALL:
        monkeypatch.delenv(v, raising=False)
    for v in ("DATABASE_URL", "R2_ACCOUNT_ID", "R2_ENDPOINT", "ENV"):
        monkeypatch.setenv(v, f"value-of-{v}")
    return _load(request.param)


def _legacy(monkeypatch) -> None:
    monkeypatch.setenv("R2_ACCESS_KEY_ID", "old-key")
    monkeypatch.setenv("R2_SECRET_ACCESS_KEY", "old-secret")
    monkeypatch.setenv("R2_BUCKET_NAME", "old-bucket")


def test_new_names_win_over_legacy(script, monkeypatch, caplog) -> None:
    _legacy(monkeypatch)
    monkeypatch.setenv("R2_BACKUP_ACCESS_KEY_ID", "new-key")
    monkeypatch.setenv("R2_BACKUP_SECRET_ACCESS_KEY", "new-secret")
    monkeypatch.setenv("R2_BACKUP_BUCKET", "new-bucket")
    with caplog.at_level(logging.INFO):
        cfg = script.load_config()
    assert cfg["R2_BACKUP_ACCESS_KEY_ID"] == "new-key"
    assert cfg["R2_BACKUP_SECRET_ACCESS_KEY"] == "new-secret"
    assert cfg["R2_BACKUP_BUCKET"] == "new-bucket"
    assert "legacy name" not in caplog.text
    # docs/ENVIRONMENT.md step (ב) waits for the NEW name in the log before
    # the fallback is removed, so a run on the new names must say so.
    assert "R2_BACKUP_ACCESS_KEY_ID read from R2_BACKUP_ACCESS_KEY_ID" in caplog.text
    assert "new-key" not in caplog.text


def test_legacy_names_still_run_the_backup(script, monkeypatch, caplog) -> None:
    _legacy(monkeypatch)
    with caplog.at_level(logging.INFO):
        cfg = script.load_config()
    assert cfg["R2_BACKUP_ACCESS_KEY_ID"] == "old-key"
    assert cfg["R2_BACKUP_SECRET_ACCESS_KEY"] == "old-secret"
    assert cfg["R2_BACKUP_BUCKET"] == "old-bucket"
    # The log names the variable it fell back to, never its value.
    assert "R2_BACKUP_ACCESS_KEY_ID read from R2_ACCESS_KEY_ID (legacy name)" in (
        caplog.text
    )
    assert "old-secret" not in caplog.text
    assert "old-key" not in caplog.text


def test_missing_under_both_names_stops_the_run(script, monkeypatch, caplog) -> None:
    monkeypatch.setenv("R2_ACCESS_KEY_ID", "old-key")
    monkeypatch.setenv("R2_BACKUP_SECRET_ACCESS_KEY", "new-secret")
    # bucket: neither name set
    assert script.load_config() is None
    assert "R2_BACKUP_BUCKET" in caplog.text
