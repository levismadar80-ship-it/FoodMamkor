"""MEH-4443: no outside call waits forever while a DB transaction is open.

The app's connections now end a transaction that sits idle for
IDLE_IN_TRANSACTION_TIMEOUT_MS (app/database.py). That is only safe if every
outside call that can run inside one has a bound well under it. Three had
none: the Cloudinary SDK (no timeout unless the call names one), pywebpush
(passes timeout=None to requests), and Anthropic clients built without one
(SDK default 600 s x 3 tries). These tests hold the bounds.

The AST checks read source because the bound is a call argument nothing
else would exercise (a test that waited 60 s for a hung server is not a
unit test); the behavioural tests below run the code.
"""

import ast
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1] / "backend"
SOURCES = sorted(
    p
    for d in ("app", "scripts")
    for p in (ROOT / d).rglob("*.py")
    if "__pycache__" not in p.parts
)


def _dotted(node: ast.AST) -> str:
    parts = []
    while isinstance(node, ast.Attribute):
        parts.append(node.attr)
        node = node.value
    if isinstance(node, ast.Name):
        parts.append(node.id)
    return ".".join(reversed(parts))


def _calls():
    for path in SOURCES:
        tree = ast.parse(path.read_text(encoding="utf-8"))
        funcs = {}
        for fn in ast.walk(tree):
            if isinstance(fn, (ast.FunctionDef, ast.AsyncFunctionDef)):
                for inner in ast.walk(fn):
                    funcs.setdefault(id(inner), fn.name)
        for node in ast.walk(tree):
            if isinstance(node, ast.Call):
                yield path.relative_to(ROOT), funcs.get(id(node), ""), node


def _has_kw(call: ast.Call, name: str) -> bool:
    return any(k.arg == name for k in call.keywords)


def test_the_probe_sees_the_known_call_sites():
    # Control: if the walk found nothing, every check below would pass empty.
    names = [_dotted(c.func) for _, _, c in _calls()]
    assert names.count("anthropic.DefaultHttpxClient") >= 1
    assert names.count("cloudinary.config") >= 1
    assert names.count("webpush") >= 1


def test_cloudinary_is_configured_only_through_the_helper():
    bad = [
        f"{path}:{c.lineno}"
        for path, fn, c in _calls()
        if _dotted(c.func) == "cloudinary.config" and fn != "configure_cloudinary"
    ]
    assert bad == [], "use app.cloudinary_utils.configure_cloudinary()"


def test_every_cloudinary_upload_and_destroy_names_a_timeout():
    targets = {"cloudinary.uploader.upload", "cloudinary.uploader.destroy"}
    seen, bad = 0, []
    for path, _, c in _calls():
        direct = _dotted(c.func) in targets
        # asyncio.to_thread(cloudinary.uploader.upload, ..., timeout=...)
        via_thread = bool(c.args) and _dotted(c.args[0]) in targets
        if direct or via_thread:
            seen += 1
            if not _has_kw(c, "timeout"):
                bad.append(f"{path}:{c.lineno}")
    # Six since MEH-4837 / MEH-4839: photos of people no longer go to Cloudinary.
    assert seen >= 6
    assert bad == []


def test_every_anthropic_http_client_names_a_timeout():
    bad = [
        f"{path}:{c.lineno}"
        for path, _, c in _calls()
        if _dotted(c.func).endswith("DefaultHttpxClient") and not _has_kw(c, "timeout")
    ]
    assert bad == []


def test_every_web_push_names_a_timeout():
    bad = [
        f"{path}:{c.lineno}"
        for path, _, c in _calls()
        if _dotted(c.func) == "webpush" and not _has_kw(c, "timeout")
    ]
    assert bad == []


def test_the_bounded_waits_fit_under_the_idle_cutoff():
    from app.cloudinary_utils import CLOUDINARY_TIMEOUT_S
    from app.config import AI_HTTP_TIMEOUT_S
    from app.database import IDLE_IN_TRANSACTION_TIMEOUT_MS, STATEMENT_TIMEOUT_MS

    cutoff_s = IDLE_IN_TRANSACTION_TIMEOUT_MS / 1000
    # The SDK's default 2 retries = 3 tries; review photos make two calls.
    # httpx bounds each phase (connect, read, write), not the total, so this
    # counts a hang that stalls in one phase, which is how a hang looks.
    assert 2 * 3 * AI_HTTP_TIMEOUT_S < cutoff_s
    assert CLOUDINARY_TIMEOUT_S < cutoff_s
    assert IDLE_IN_TRANSACTION_TIMEOUT_MS > STATEMENT_TIMEOUT_MS


def test_configure_cloudinary_sets_the_timeout_the_admin_api_reads():
    import cloudinary

    from app.cloudinary_utils import CLOUDINARY_TIMEOUT_S, configure_cloudinary

    configure_cloudinary()
    assert cloudinary.config().timeout == CLOUDINARY_TIMEOUT_S


def test_web_push_passes_its_timeout(monkeypatch):
    import sys
    import types

    from app.config import settings
    from app.services import outbound_guard, push

    seen = {}
    fake = types.ModuleType("pywebpush")
    fake.webpush = lambda **kw: seen.update(kw)
    fake.WebPushException = Exception
    monkeypatch.setitem(sys.modules, "pywebpush", fake)
    monkeypatch.setattr(settings, "vapid_private_key", "k")
    monkeypatch.setattr(settings, "vapid_public_key", "p")
    monkeypatch.setattr(outbound_guard, "push_allowed", lambda: True)
    # A real push-service host: the SSRF check (push_endpoint) drops any other.
    push.send_push_notification(
        {"endpoint": "https://fcm.googleapis.com/fcm/send/x"}, title="t", body="b"
    )
    assert seen["timeout"] == push.PUSH_TIMEOUT_S


def test_a_holiday_campaign_holds_no_transaction_while_it_sends(db, monkeypatch):
    from datetime import UTC, datetime

    from app.models import NewsletterSubscriber
    from app.models.holiday_campaigns import HolidayCampaign
    from app.services import holiday_campaigns as svc

    for addr in ("a@example.com", "b@example.com"):
        db.add(
            NewsletterSubscriber(
                email=addr,
                consented_at=datetime(2026, 12, 1, tzinfo=UTC),
                consent_version="2026-12-footer-v6",
            )
        )
    c = HolidayCampaign(
        holiday_key="tu_bishvat",
        subject="ט״ו בשבט מתקרב",
        body="פירות יבשים.",
        cta_path="/he?from=campaign",
        send_at=datetime(2027, 1, 5, 10, 0, tzinfo=UTC),
        status="approved",
    )
    db.add(c)
    db.commit()

    open_during_send = []

    def fake(to, subject, body, **k):
        open_during_send.append(db.in_transaction())
        return "sent"

    monkeypatch.setattr(svc, "send_email_result", fake)
    assert svc.send_due(db, now=datetime(2027, 1, 5, 10, 0, tzinfo=UTC))["sent"] == 1
    assert open_during_send == [False, False]
    db.refresh(c)
    assert c.status == "sent" and c.recipients_count == 2


@pytest.mark.parametrize("ms", [300])
def test_idle_in_transaction_cutoff_reaches_postgres(monkeypatch, ms):
    import os
    import time

    from sqlalchemy import create_engine, text
    from sqlalchemy.exc import DBAPIError

    import app.database as database

    url = os.environ.get(
        "TEST_DATABASE_URL",
        "postgresql://postgres:postgres@localhost:5432/mehamakor_test",
    )
    assert database.IDLE_IN_TRANSACTION_TIMEOUT_MS == 600_000
    monkeypatch.setattr(database, "IDLE_IN_TRANSACTION_TIMEOUT_MS", ms)
    eng = create_engine(url, **database._engine_kwargs_for(url))
    try:
        with eng.connect() as conn:
            got = conn.execute(text("SHOW idle_in_transaction_session_timeout"))
            assert got.scalar_one() == f"{ms}ms"
            time.sleep(1.0)  # idle inside the open transaction
            with pytest.raises(DBAPIError):
                conn.execute(text("SELECT 1"))
    finally:
        eng.dispose()
