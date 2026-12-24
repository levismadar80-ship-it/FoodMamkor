"""MEH-4637: a commit that changes what a business page shows asks the site to
refresh its cached pages; a page view or a rolled-back save does not."""

import httpx
import pytest

from app.models import ProducerPageView
from app.services import page_revalidate
from tests.conftest import make_producer


@pytest.fixture
def calls(monkeypatch):
    """Record refresh requests instead of starting the 5 s sender."""
    page_revalidate.install()
    seen: list[str] = []
    monkeypatch.setattr(
        page_revalidate, "request_refresh", lambda: seen.append("refresh")
    )
    return seen


def test_public_change_requests_one_refresh(db, calls):
    producer = make_producer(db)
    db.commit()
    calls.clear()
    producer.description = "תיאור חדש"
    db.commit()
    assert calls == ["refresh"]


def test_page_view_does_not_refresh(db, calls):
    producer = make_producer(db)
    db.commit()
    calls.clear()
    db.add(ProducerPageView(producer_id=producer.id, viewer_ip_hash="a" * 64))
    db.commit()
    assert calls == []


def test_rolled_back_change_does_not_refresh(db, calls):
    producer = make_producer(db)
    db.commit()
    calls.clear()
    producer.description = "לא יישמר"
    db.flush()
    db.rollback()
    db.commit()
    assert calls == []


def test_a_savepoint_rollback_keeps_the_change_before_it(db, calls):
    producer = make_producer(db)
    db.commit()
    calls.clear()
    producer.description = "נשמר"
    db.flush()
    savepoint = db.begin_nested()
    producer.short_description = "לא נשמר"
    db.flush()
    savepoint.rollback()
    db.commit()
    assert calls == ["refresh"]


def test_no_secret_sends_nothing(monkeypatch):
    monkeypatch.delenv("REVALIDATE_SECRET", raising=False)
    sent = []
    monkeypatch.setattr(httpx, "post", lambda *a, **k: sent.append(a))
    assert page_revalidate.send_now() is False
    assert sent == []


def test_send_posts_tag_with_secret(monkeypatch):
    monkeypatch.setenv("REVALIDATE_SECRET", "s3")
    got = {}

    def fake_post(url, json, headers, timeout):
        got.update(url=url, json=json, headers=headers)
        return httpx.Response(200)

    monkeypatch.setattr(httpx, "post", fake_post)
    assert page_revalidate.send_now() is True
    assert got["url"].endswith("/revalidate.json")
    assert got["json"] == {"tags": ["producers"]}
    assert got["headers"] == {"x-revalidate-secret": "s3"}


def test_network_failure_is_swallowed(monkeypatch):
    monkeypatch.setenv("REVALIDATE_SECRET", "s3")

    def boom(*_a, **_k):
        raise httpx.ConnectError("down")

    monkeypatch.setattr(httpx, "post", boom)
    assert page_revalidate.send_now() is False


def test_burst_is_one_call(monkeypatch):
    monkeypatch.setenv("REVALIDATE_SECRET", "s3")
    started = []

    class FakeTimer:
        def __init__(self, _delay, fn):
            self.fn = fn
            self.daemon = False

        def start(self):
            started.append(self)

    monkeypatch.setattr(page_revalidate.threading, "Timer", FakeTimer)
    sender = page_revalidate._Sender()
    monkeypatch.setattr(page_revalidate, "_sender", sender)
    for _ in range(5):
        page_revalidate.request_refresh()
    assert len(started) == 1


def test_bulk_update_of_a_public_table_refreshes(db, calls):
    from app.models import Producer

    make_producer(db)
    db.commit()
    calls.clear()
    db.query(Producer).update({Producer.description: "עדכון גורף"})
    db.commit()
    assert calls == ["refresh"]


def test_a_failing_schedule_never_breaks_the_save(db, monkeypatch):
    page_revalidate.install()

    def boom():
        raise RuntimeError("can't start new thread")

    monkeypatch.setattr(page_revalidate, "request_refresh", boom)
    producer = make_producer(db)
    producer.description = "נשמר בכל זאת"
    db.commit()  # must not raise
    db.refresh(producer)
    assert producer.description == "נשמר בכל זאת"


REFUSED = httpx.Response(401, json={"error": "unauthorized"})
LOGIN_WALL = httpx.Response(401, text="<html>Authentication Required</html>")


@pytest.mark.parametrize(
    ("answer", "production", "level"),
    [
        (REFUSED, True, "ERROR"),
        (REFUSED, False, "ERROR"),
        # The host's login wall in front of staging: known, and no route of
        # ours answered. In production the same page is a real fault.
        (LOGIN_WALL, True, "ERROR"),
        (LOGIN_WALL, False, "WARNING"),
        (httpx.Response(401, json=["x"]), False, "WARNING"),
        (httpx.Response(404, text="no"), False, "ERROR"),
        (httpx.Response(500), True, "WARNING"),
    ],
)
def test_the_level_of_a_refusal(monkeypatch, caplog, answer, production, level):
    monkeypatch.setenv("REVALIDATE_SECRET", "s3")
    monkeypatch.setattr(page_revalidate, "is_production", lambda: production)
    monkeypatch.setattr(httpx, "post", lambda *a, **k: answer)
    with caplog.at_level("WARNING", logger="app.services.page_revalidate"):
        assert page_revalidate.send_now() is False
    assert [r.levelname for r in caplog.records] == [level]


@pytest.mark.parametrize(
    ("secret", "production", "reported"),
    [("", True, True), ("s3", True, False), ("", False, False)],
)
def test_a_missing_secret_is_reported_only_in_production(
    monkeypatch, secret, production, reported
):
    monkeypatch.setenv("REVALIDATE_SECRET", secret)
    monkeypatch.setattr(page_revalidate, "is_production", lambda: production)
    alerts = []
    monkeypatch.setattr(
        page_revalidate, "report_ops_alert", lambda *a, **k: alerts.append(a[:2])
    )
    assert page_revalidate.report_missing_secret() is reported
    assert alerts == ([("missing-config", "REVALIDATE_SECRET")] if reported else [])
