"""MEH-4717 — bounded waits on the fast-tier AI calls, and a chat reply that
never ends mid-sentence or after an assistant turn.

The shared menu_reader client is built for the Opus photo reads (60 s, no
retry). A fast-tier call a person waits on gets 20 s and one retry instead,
through `menu_reader.as_fast`; the chat client gets 25 s and one retry."""

import inspect
from types import SimpleNamespace

from starlette.requests import Request

from app.routers import chat
from app.schemas.schemas import ChatRequest
from app.services import ai_budget, ai_text, menu_reader


class _OptionsClient:
    """A client that records `with_options` and answers like the SDK."""

    def __init__(self, text="תשובה.", stop_reason="end_turn"):
        self.options: list[dict] = []
        self.calls: list[dict] = []
        self._text = text
        self._stop = stop_reason
        outer = self

        class _Messages:
            @staticmethod
            def create(**kwargs):
                outer.calls.append(kwargs)
                return SimpleNamespace(
                    stop_reason=outer._stop,
                    content=[SimpleNamespace(type="text", text=outer._text)],
                )

        self.messages = _Messages()

    def with_options(self, **kwargs):
        self.options.append(kwargs)
        return self


def test_as_fast_sets_twenty_seconds_and_one_retry():
    client = _OptionsClient()
    assert menu_reader.as_fast(client) is client
    assert client.options == [{"timeout": 20.0, "max_retries": 1}]


def test_as_fast_passes_through_a_client_without_options():
    # The module fakes in older tests have no with_options; None = no key.
    bare = SimpleNamespace(messages=None)
    assert menu_reader.as_fast(bare) is bare
    assert menu_reader.as_fast(None) is None


def test_ai_text_ask_uses_the_fast_options(monkeypatch):
    client = _OptionsClient()
    monkeypatch.setattr(ai_text, "_get_client", lambda: client)
    monkeypatch.setattr(ai_budget, "allow", lambda tier: True)
    assert ai_text.ask("שאלה", tag="t") == "תשובה."
    assert client.options == [{"timeout": 20.0, "max_retries": 1}]


def test_ai_text_ask_with_its_own_timeout_keeps_the_shared_client(monkeypatch):
    # The search rewrite sets 3 s itself and must not get a retry on top.
    client = _OptionsClient()
    monkeypatch.setattr(ai_text, "_get_client", lambda: client)
    monkeypatch.setattr(ai_budget, "allow", lambda tier: True)
    ai_text.ask("שאלה", tag="t", timeout=3.0)
    assert client.options == []
    assert client.calls[0]["timeout"] == 3.0


def _request():
    return Request(
        {
            "type": "http",
            "method": "POST",
            "path": "/chat",
            "headers": [],
            "client": ("198.51.100.7", 40000),
            "query_string": b"",
        }
    )


def _chat(monkeypatch, client, messages):
    monkeypatch.setattr(chat, "_get_client", lambda: client)
    monkeypatch.setattr(chat, "_live_data_context", lambda *a, **k: None)
    monkeypatch.setattr(chat, "_global_chat_allowed", lambda: True)
    monkeypatch.setattr(ai_budget, "allow", lambda tier: True)
    handler = inspect.unwrap(chat.chat)
    return handler(_request(), ChatRequest(messages=messages)).reply


def test_chat_drops_a_trailing_assistant_turn(monkeypatch):
    client = _OptionsClient()
    _chat(
        monkeypatch,
        client,
        [
            {"role": "user", "content": "יש מאפייה בחיפה?"},
            {"role": "assistant", "content": "כן, יש"},
        ],
    )
    sent = client.calls[0]["messages"]
    assert sent[-1]["role"] == "user"
    assert [m["role"] for m in sent] == ["user"]


def test_chat_cut_by_the_token_cap_ends_at_a_full_sentence(monkeypatch):
    client = _OptionsClient(
        text="יש שתי מאפיות בחיפה. הראשונה פתוחה עד שמונה. השנייה נמצאת ברחו",
        stop_reason="max_tokens",
    )
    reply = _chat(monkeypatch, client, [{"role": "user", "content": "מאפייה?"}])
    assert reply == "יש שתי מאפיות בחיפה. הראשונה פתוחה עד שמונה."


def test_chat_finished_reply_is_kept_whole(monkeypatch):
    # end_turn: an answer without a final period is not cut.
    client = _OptionsClient(text="יש שתי מאפיות בחיפה. שתיהן פתוחות היום")
    reply = _chat(monkeypatch, client, [{"role": "user", "content": "מאפייה?"}])
    assert reply == "יש שתי מאפיות בחיפה. שתיהן פתוחות היום"


def test_whole_sentences_without_a_sentence_end_keeps_the_text():
    assert chat._whole_sentences("מילה בלי סוף") == "מילה בלי סוף"
