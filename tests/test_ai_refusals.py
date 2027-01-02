"""MEH-4467: when the model refuses to read an owner's file, we hear about it."""

import pathlib
from types import SimpleNamespace

from app.routers import chat
from app.services import chat_shared
from app.services import bio_generator
from app.services.ai_client import log_stopped
from tests.test_owner_assistant import _ask, _owner


def test_a_refusal_reaches_sentry_and_a_cut_answer_does_not(caplog):
    """TECH_DEBT row 7 waits for «the first refusal», and only ERROR lines become
    Sentry events; the server's own log is gone after a week."""
    log_stopped("menu read", "refusal")
    log_stopped("menu read", "max_tokens")
    assert [r.levelname for r in caplog.records] == ["ERROR", "WARNING"]


def test_every_reader_says_when_the_model_refused():
    """A reader that drops an early answer names it through log_stopped."""
    app = pathlib.Path(__file__).resolve().parents[1] / "backend" / "app"
    readers = [
        p
        for p in app.rglob("*.py")
        if 'stop_reason != "end_turn"' in p.read_text(encoding="utf-8")
    ]
    assert len(readers) >= 9
    for path in readers:
        text = path.read_text(encoding="utf-8")
        assert text.count('stop_reason != "end_turn"') == text.count(
            "    log_stopped("
        ), path.name


def test_a_refused_bio_and_a_refused_chat_answer_are_reported(monkeypatch, caplog):
    refused = SimpleNamespace(stop_reason="refusal", content=[])
    client = SimpleNamespace(messages=SimpleNamespace(create=lambda **_k: refused))
    monkeypatch.setattr(bio_generator, "_get_client", lambda: client)
    monkeypatch.setattr(bio_generator.ai_budget, "allow", lambda _kind: True)
    assert bio_generator.generate_bio(sells="לחם") == ""
    assert chat._reply_text(refused) == ""
    errors = [r.getMessage() for r in caplog.records if r.levelname == "ERROR"]
    assert [e.rsplit(" ", 1)[-1] for e in errors] == ["bio", "chat"]


def test_a_refused_owner_chat_answer_is_reported(db, monkeypatch, caplog):
    user, _ = _owner(db)
    refused = SimpleNamespace(stop_reason="refusal", content=[], usage=None)
    client = SimpleNamespace(messages=SimpleNamespace(create=lambda **_k: refused))
    monkeypatch.setattr(chat, "_global_chat_allowed", lambda: True)
    monkeypatch.setattr(chat_shared, "_get_client", lambda: client)
    _ask(db, user)
    assert "refused to answer: chat_owner" in caplog.text
