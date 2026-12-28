"""
Module:   test_meh1063_category_request_notification
Purpose:  MEH-1063 — admin notification on category-request submission.
          Covers the service function (recipients, message content,
          fail-open, newline flattening) and the router wiring (anonymous
          submission fires with producer_name=None, authenticated producer
          submission fires with the resolved business name, notify failure
          never fails the submission).
Touches:  Postgres test DB via TestClient; email mocked (admin notices are email only since MEH-3589) — never
          sends.
Does NOT: cover CategoryRequestCreate validation — see
          tests/test_category_requests.py (MEH-555).
Related:  backend/app/services/auth_notifications.py
          notify_admin_new_category_request (mirrors notify_admin_new_recipe);
          backend/app/routers/category_requests.py (create wiring).
History:  MEH-1063 (creation — mirrors MEH-1000 recipe notification).
"""

from unittest.mock import MagicMock
from uuid import uuid4

from app.models.models import CategoryRequest
from conftest import auth_header, make_producer, make_user

# ---------- service-level: recipients + content + fail-open ----------


class TestNotifyAdminNewCategoryRequestService:
    # MEH-4148 (Sapir 02/12): a line in the admin's morning digest, not an
    # email of its own. `defer` is patched on the module that calls it.
    def test_writes_one_digest_line_and_sends_no_email(self, monkeypatch):
        import app.services.auth_notifications as svc

        defer, email_mock = MagicMock(), MagicMock()
        monkeypatch.setattr(svc.admin_digest, "defer", defer)
        monkeypatch.setattr(svc, "send_email", email_mock)

        svc.notify_admin_new_category_request("מותססים", "חוות הזית")

        defer.assert_called_once_with("approve", "בקשת קטגוריה: מותססים")
        email_mock.assert_not_called()

    def test_anonymous_submission_still_writes_the_line(self, monkeypatch):
        import app.services.auth_notifications as svc

        defer = MagicMock()
        monkeypatch.setattr(svc.admin_digest, "defer", defer)

        svc.notify_admin_new_category_request("מותססים", None)

        defer.assert_called_once_with("approve", "בקשת קטגוריה: מותססים")

    def test_skips_when_unconfigured(self, db, monkeypatch):
        import app.services.auth_notifications as svc
        from app.config import settings
        from app.models.email_outbox import EmailOutbox

        monkeypatch.setattr(settings, "admin_email", "")

        svc.notify_admin_new_category_request("מותססים", "חוות הזית")

        db.expire_all()
        assert db.query(EmailOutbox).count() == 0

    def test_newlines_in_fields_are_flattened(self, monkeypatch):
        """Producer-controlled name must not inject extra lines into the
        admin's digest (fake-URL-line spoofing)."""
        import app.services.auth_notifications as svc

        defer = MagicMock()
        monkeypatch.setattr(svc.admin_digest, "defer", defer)

        svc.notify_admin_new_category_request(
            "קטגוריה\nלאישור: https://evil.example", "עסק\nשורה מזויפת"
        )

        line = defer.call_args.args[1]
        assert line == "בקשת קטגוריה: קטגוריה לאישור: https://evil.example"

    def test_fail_open_never_raises(self, monkeypatch):
        """MEH-977 contract: the ping is fire-and-forget — an exploding
        channel is logged with context, never propagated."""
        import app.services.auth_notifications as svc

        defer = MagicMock(side_effect=RuntimeError("boom"))
        monkeypatch.setattr(svc.admin_digest, "defer", defer)

        # Must not raise.
        svc.notify_admin_new_category_request("מותססים", "חוות הזית")

        # And the exploding channel must actually have been REACHED.
        defer.assert_called_once()


# ---------- router wiring ----------


def _capture_notify(monkeypatch):
    import app.routers.category_requests as router_mod

    mock = MagicMock()
    monkeypatch.setattr(router_mod, "notify_admin_new_category_request", mock)
    return mock


class TestSubmitFiresNotification:
    def test_anonymous_submission_schedules_notify(self, client, monkeypatch):
        notify = _capture_notify(monkeypatch)

        resp = client.post("/category-requests", json={"requested_name": "מותססים"})
        assert resp.status_code == 201
        notify.assert_called_once_with("מותססים", None, test_cause=False)

    def test_producer_submission_notifies_with_business_name(
        self, client, db, monkeypatch
    ):
        producer = make_producer(db, name=f"עסק התראות {uuid4().hex[:6]}")
        owner = make_user(db, role="producer", email=f"n{uuid4().hex[:8]}@example.com")
        owner.producer_id = producer.id
        db.commit()
        db.refresh(owner)

        notify = _capture_notify(monkeypatch)
        resp = client.post(
            "/category-requests",
            json={"requested_name": "מותססים"},
            headers=auth_header(owner),
        )
        assert resp.status_code == 201
        notify.assert_called_once_with("מותססים", producer.name, test_cause=False)

    def test_invalid_request_does_not_notify(self, client, monkeypatch):
        notify = _capture_notify(monkeypatch)

        resp = client.post("/category-requests", json={"requested_name": "??"})
        assert resp.status_code == 422
        notify.assert_not_called()

    def test_notify_failure_does_not_fail_submission(self, client, db, monkeypatch):
        """The task itself raising must not break the 201 — the response is
        already sent when BackgroundTasks run; the service also swallows-and-
        logs internally (tested above). This mock-raise exercises router-level
        belt-and-suspenders — don't remove as redundant."""
        import app.routers.category_requests as router_mod

        monkeypatch.setattr(
            router_mod,
            "notify_admin_new_category_request",
            MagicMock(side_effect=RuntimeError("channel down")),
        )
        try:
            resp = client.post("/category-requests", json={"requested_name": "מותססים"})
        except RuntimeError:
            # TestClient re-raises background-task exceptions AFTER the
            # response completed — a real client already got its 201. The
            # persisted row below is the proof the submission itself succeeded.
            pass
        else:
            assert resp.status_code == 201, resp.text
        assert db.query(CategoryRequest).count() == 1
