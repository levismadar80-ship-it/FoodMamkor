"""
Module:   test_meh4189_cloudinary_usage_alert
Purpose:  The daily Cloudinary check emails the admin at 75% of the plan's
          credits and stays quiet below it; a failed read or a missing config
          never raises; the job is registered in production only. A day whose
          traffic jumps above its week is reported the next morning.
Related:  backend/app/services/cloudinary_usage_alert.py
History:  MEH-4189 (creation, 02/12/2026).
"""

from datetime import date
from unittest.mock import MagicMock, patch

import pytest

from app.services import cloudinary_usage_alert as cua

ADMIN = "admin@example.com"


def _usage(pct, used=18.75, limit=25):
    return {
        "plan": "Free",
        "credits": {"usage": used, "limit": limit, "used_percent": pct},
    }


@pytest.fixture
def configured(monkeypatch):
    monkeypatch.setattr(cua.settings, "cloudinary_cloud_name", "demo")
    monkeypatch.setattr(cua.settings, "admin_email", ADMIN)


def _run(pct_or_exc):
    def fetch():
        if isinstance(pct_or_exc, Exception):
            raise pct_or_exc
        return _usage(pct_or_exc)

    with (
        patch("app.services.email.send_email") as send,
        patch.object(cua, "report_ops_alert") as ops,
    ):
        result = cua.check_usage(fetch)
    return result, send, ops


def test_at_75_percent_emails_the_admin_once(configured):
    result, send, ops = _run(75.0)
    assert result == 75.0
    send.assert_called_once()
    to, subject, body = send.call_args.args
    assert to == ADMIN
    assert "75%" in subject
    assert "18.75 מתוך 25" in body
    ops.assert_called_once()
    assert ops.call_args.args[:2] == ("cloudinary-usage", "credits")


def test_just_below_75_sends_nothing(configured):
    result, send, ops = _run(74.9)
    assert result == 74.9
    send.assert_not_called()
    ops.assert_not_called()


def test_read_failure_reports_and_does_not_raise(configured):
    result, send, ops = _run(RuntimeError("api down"))
    assert result is None
    send.assert_not_called()
    assert ops.call_args.args[:2] == ("cloudinary-usage", "read-failed")


def test_report_without_credits_percent_sends_nothing(configured):
    with patch("app.services.email.send_email") as send:
        assert cua.check_usage(lambda: {"plan": "Advanced", "bandwidth": {}}) is None
    send.assert_not_called()


def test_not_configured_never_calls_cloudinary(monkeypatch):
    monkeypatch.setattr(cua.settings, "cloudinary_cloud_name", "")
    fetch = MagicMock()
    assert cua.check_usage(fetch) is None
    fetch.assert_not_called()


def test_no_admin_email_still_reports_to_sentry(configured, monkeypatch):
    monkeypatch.setattr(cua.settings, "admin_email", "")
    result, send, ops = _run(90.0)
    assert result == 90.0
    send.assert_not_called()
    ops.assert_called_once()


@pytest.mark.parametrize("production, registered", [(True, True), (False, False)])
def test_registered_in_production_only(production, registered):
    scheduler = MagicMock()
    with patch("app.services.outbound_guard.is_production", return_value=production):
        assert cua.register_cloudinary_usage_check(scheduler) is registered
    assert scheduler.add_job.called is registered


# ---- the daily jump (26/12/2026) ------------------------------------------

TODAY = date(2026, 12, 23)
# What Cloudinary reported, in bytes, 15-22/12/2026 (18-22/12 measured).
WEEK = [190, 190, 190, 190, 170, 180, 210]


def _jump(yesterday_mb, week_mb=WEEK):
    asked = []

    def fetch_day(day):
        asked.append(day)
        back = (TODAY - day).days
        return (yesterday_mb if back == 1 else week_mb[back - 2]) * 1_000_000

    with (
        patch("app.services.email.send_email") as send,
        patch.object(cua, "report_ops_alert") as ops,
    ):
        result = cua.check_daily_jump(fetch_day, TODAY)
    return result, send, ops, asked


def test_the_real_jump_of_22_december_is_reported_the_next_morning(configured):
    result, send, ops, asked = _jump(590)
    assert result is True
    assert asked[0] == date(2026, 12, 22)
    assert len(asked) == 8
    subject, body = send.call_args.args[1:3]
    assert "קפיצה" in subject
    assert "22/12" in body and "0.59" in body and "0.19" in body
    assert ops.call_args.args[:2] == ("cloudinary-usage", "daily-jump")


@pytest.mark.parametrize(
    ("yesterday", "week"),
    [
        (210, WEEK),  # an ordinary day
        (390, [50] * 7),  # many times more, and still nothing
        (590, [400] * 7),  # a busy week, a little busier
    ],
)
def test_no_jump_sends_nothing(configured, yesterday, week):
    result, send, ops, _ = _jump(yesterday, week)
    assert result is False
    send.assert_not_called()
    ops.assert_not_called()


def test_one_bad_day_in_the_week_does_not_hide_the_next(configured):
    result, *_ = _jump(1060, [2110, 590, 210, 180, 170, 190, 190])
    assert result is True


def test_a_failed_daily_read_reports_and_does_not_raise(configured):
    def boom(_day):
        raise RuntimeError("api")

    with patch.object(cua, "report_ops_alert") as ops:
        assert cua.check_daily_jump(boom, TODAY) is False
    assert ops.call_args.args[1] == "daily-read-failed"


def test_the_day_is_sent_the_way_the_api_reads_it(configured, monkeypatch):
    import cloudinary.api

    sent = []

    def call(method, uri, params, **_options):
        sent.append(uri)
        return {"bandwidth": {"usage": 7}}

    monkeypatch.setattr(cloudinary.api, "call_json_api", call)
    assert cua._fetch_day_bytes(date(2026, 12, 3)) == 7
    assert sent == [["usage", "03-12-2026"]]
