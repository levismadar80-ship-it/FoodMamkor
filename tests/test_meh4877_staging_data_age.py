"""MEH-4877: the weekly staging check says when the demo data is older than a
week (the reset did not run) or the flagship business is gone, and stays quiet
on fresh data. The request itself goes to staging and is not run here."""

from __future__ import annotations

import importlib.util
from pathlib import Path

_PATH = Path(__file__).resolve().parents[1] / "scripts" / "ops" / "staging_data_age.py"
_SPEC = importlib.util.spec_from_file_location("staging_data_age", _PATH)
assert _SPEC and _SPEC.loader
age_check = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(age_check)


def test_fresh_data_passes() -> None:
    code, line = age_check.verdict(1)
    assert code == 0
    assert "fresh" in line


def test_the_last_fresh_day_still_passes() -> None:
    assert age_check.verdict(age_check.MAX_AGE_DAYS)[0] == 0


def test_one_missed_reset_fails() -> None:
    # 26/12/2026: every business was 13 days old.
    code, line = age_check.verdict(13)
    assert code == 1
    assert "did not run" in line


def test_a_missing_flagship_fails() -> None:
    code, line = age_check.verdict(None)
    assert code == 1
    assert age_check.FLAGSHIP in line


def test_no_secret_is_no_answer(monkeypatch) -> None:
    monkeypatch.delenv("VERCEL_AUTOMATION_BYPASS_SECRET", raising=False)
    assert age_check.main() == 2
