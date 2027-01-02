"""MEH-4821: on the English site the assistant answers in English.

The page sends its language. The knowledge stays Hebrew, in one cached block
for both languages; the instruction to answer in English goes after it. The
model is never called.
"""

import inspect
from types import SimpleNamespace
from uuid import uuid4

import pytest
from pydantic import ValidationError

from app.routers import chat
from app.schemas.schemas import ChatRequest

HEBREW = range(0x0590, 0x0600)


@pytest.fixture
def ask(db, monkeypatch):
    """Ask in a language; `model` is what the model returns, or an error."""
    calls = []

    def _ask(locale, model="Fine."):
        def create(**kwargs):
            calls.append(kwargs)
            if isinstance(model, Exception):
                raise model
            return SimpleNamespace(content=[SimpleNamespace(type="text", text=model)])

        fake = SimpleNamespace(messages=SimpleNamespace(create=create))
        monkeypatch.setattr(chat.chat_shared, "_get_client", lambda: fake if model else None)
        monkeypatch.setattr(chat, "_live_data_context", lambda *a, **k: None)
        monkeypatch.setattr(chat, "_global_chat_allowed", lambda: True)
        body = {"messages": [{"role": "user", "content": "How do I order?"}]}
        if locale:
            body["locale"] = locale
        request = SimpleNamespace(
            headers={},
            client=SimpleNamespace(host=f"visitor-{uuid4().hex}"),
            state=SimpleNamespace(),
        )
        reply = inspect.unwrap(chat.chat)(request, ChatRequest(**body), db).reply
        return reply, calls

    return _ask


def _is_hebrew(text):
    return any(ord(c) in HEBREW for c in text)


def test_english_is_asked_for_last_and_only_on_the_english_site(ask):
    ask("en")
    ask("he")
    _, calls = ask(None)  # a page opened before this version sends no language
    english, hebrew, old = (c["system"] for c in calls)
    assert english[-1]["text"].endswith(chat.ENGLISH_PROMPT)
    assert all(chat.ENGLISH_PROMPT not in b["text"] for b in (*hebrew, *old))
    # One cached block for both languages.
    assert english[0] == hebrew[0] == old[0]


@pytest.mark.parametrize("model", ["", RuntimeError("down"), "**"])
def test_an_answer_of_our_own_is_in_the_page_s_language(ask, model):
    english, _ = ask("en", model)
    hebrew, _ = ask("he", model)
    assert not _is_hebrew(english) and len(english) > 20
    assert _is_hebrew(hebrew)


def test_a_language_the_site_does_not_have_is_refused():
    with pytest.raises(ValidationError):
        ChatRequest(messages=[{"role": "user", "content": "x"}], locale="fr")
