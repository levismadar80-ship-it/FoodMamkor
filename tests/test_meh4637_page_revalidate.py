"""MEH-4637: a commit that changes what a business page shows asks the site to
refresh its cached pages; a page view or a rolled-back save does not."""

import httpx
import pytest

from app.models import ProducerPageView, User
from app.services import page_revalidate
from tests.conftest import make_producer


@pytest.fixture(autouse=True)
def _no_real_bypass_secret(monkeypatch):
    """A machine that holds the real one must not send it, or print it on a failure."""
    monkeypatch.delenv("VERCEL_AUTOMATION_BYPASS_SECRET", raising=False)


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


def test_only_a_change_of_owner_refreshes_from_users(db, calls):
    """MEH-4590: the page offers «לניהול החנות» only while no account owns it."""
    producer = make_producer(db)
    user = User(email="owner-refresh@example.com", name="דנה", role="consumer")
    db.add(user)
    db.commit()
    calls.clear()
    user.name = "דנה כהן"
    db.commit()
    assert calls == []
    user.producer_id = producer.id
    db.commit()
    assert calls == ["refresh"]


def test_an_account_created_with_a_shop_refreshes(db, calls):
    """MEH-4590: an owner invite creates the account already linked."""
    producer = make_producer(db)
    db.commit()
    calls.clear()
    db.add(User(email="plain@example.com", name="דנה", role="consumer"))
    db.commit()
    assert calls == []
    db.add(
        User(
            email="invited@example.com",
            name="דנה",
            role="producer",
            producer_id=producer.id,
        )
    )
    db.commit()
    assert calls == ["refresh"]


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


def test_a_kept_savepoint_waits_for_the_outer_commit(db, calls):
    producer = make_producer(db)
    db.commit()
    calls.clear()
    with db.begin_nested():
        producer.description = "נשמר"
    assert calls == []  # not on the site yet: a refresh now would read the old page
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


@pytest.mark.parametrize(
    ("bypass", "production", "sent"),
    [("b7", False, "b7"), ("", False, None), ("b7", True, None)],
)
def test_the_login_wall_header_goes_only_to_staging(
    monkeypatch, bypass, production, sent
):
    monkeypatch.setenv("REVALIDATE_SECRET", "s3")
    monkeypatch.setenv("VERCEL_AUTOMATION_BYPASS_SECRET", bypass)
    monkeypatch.setattr(page_revalidate, "is_production", lambda: production)
    got = {}

    def fake_post(url, json, headers, timeout):
        got.update(headers)
        return httpx.Response(200)

    monkeypatch.setattr(httpx, "post", fake_post)
    assert page_revalidate.send_now() is True
    assert got["x-revalidate-secret"] == "s3"
    assert got.get("x-vercel-protection-bypass") == sent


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
# What staging's wall answered to a JSON request on 24/12/2026, shortened.
LOGIN_WALL_JSON = httpx.Response(
    401,
    json={
        "message": "Protected by Vercel Authentication",
        "error": {"code": "401", "message": "Protected deployment"},
    },
)


@pytest.mark.parametrize(
    ("answer", "production", "level"),
    [
        (REFUSED, True, "ERROR"),
        (REFUSED, False, "ERROR"),
        # The host's login wall in front of staging: known, and no route of
        # ours answered. In production the same page is a real fault.
        (LOGIN_WALL, True, "ERROR"),
        (LOGIN_WALL, False, "WARNING"),
        (LOGIN_WALL_JSON, True, "ERROR"),
        (LOGIN_WALL_JSON, False, "WARNING"),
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
