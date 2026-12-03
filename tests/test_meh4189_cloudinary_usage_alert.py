"""
Module:   test_meh4189_cloudinary_usage_alert
Purpose:  The daily Cloudinary check emails the admin at 75% of the plan's
          credits and stays quiet below it; a failed read or a missing config
          never raises; the job is registered in production only.
Related:  backend/app/services/cloudinary_usage_alert.py
History:  MEH-4189 (creation, 02/12/2026).
"""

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
