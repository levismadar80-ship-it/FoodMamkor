"""MEH-4717 — shorter fast-tier transport waits, capped reply handling,
and chat history that does not end with an assistant turn.

The shared menu_reader client is built for the Opus photo reads (60 s, no
retry). A fast-tier call a person waits on gets 20 s and one retry instead,
through `menu_reader.as_fast`; the chat client gets 25 s and one retry."""

import inspect
from types import SimpleNamespace

import pytest

from starlette.requests import Request

from app.routers import chat
from app.services import chat_shared
from app.schemas.schemas import ChatRequest
from app.services import ai_budget, ai_client, ai_text, menu_reader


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
    monkeypatch.setattr(chat_shared, "_get_client", lambda: client)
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


@pytest.mark.parametrize(
    "fragment",
    [
        "מילה בלי סוף",
        "כותרת בלי נקודה\nועוד שורה לא גמו",
        "כנסו ל-mehamakor.co.il ושם תמצאו את הד",
        "זה עולה 3.5 שקלים ומגיע ביו",
    ],
)
def test_chat_capped_without_a_complete_sentence_reuses_completion_fallback(
    monkeypatch, fragment
):
    client = _OptionsClient(text=fragment, stop_reason="max_tokens")
    reply = _chat(monkeypatch, client, [{"role": "user", "content": "מאפייה?"}])
    assert reply == "משהו השתבש בצד שלי. נסו שוב בעוד רגע. אם זה נמשך, דווחו לנו דרך טופס יצירת הקשר."


def test_whole_sentences_does_not_end_inside_a_number_or_a_link():
    assert chat._whole_sentences("זה עולה 3.5 שקלים. יש גם בגר") == (
        "זה עולה 3.5 שקלים."
    )
    assert chat._whole_sentences("כנסו ל-mehamakor.co.il ושם תמצאו את הד") == ""


def _capture_anthropic(monkeypatch):
    """A fake `anthropic` module that records the client's arguments."""
    seen: dict = {}

    class _Http:
        def __init__(self, **kwargs):
            seen["http"] = kwargs

    def _anthropic(**kwargs):
        seen["client"] = kwargs
        return SimpleNamespace(messages=None)

    fake = SimpleNamespace(Anthropic=_anthropic, DefaultHttpxClient=_Http)
    monkeypatch.setitem(__import__("sys").modules, "anthropic", fake)
    return seen


def _build(monkeypatch, module):
    seen = _capture_anthropic(monkeypatch)
    monkeypatch.setattr(module, "_client", None)
    monkeypatch.setattr(ai_client.settings, "anthropic_api_key", "test-key")
    assert module._get_client() is not None
    return seen


def test_chat_client_waits_25_seconds_with_one_retry(monkeypatch):
    seen = _build(monkeypatch, chat_shared)
    assert seen["http"] == {"timeout": 25.0}
    assert seen["client"]["max_retries"] == 1


def test_bio_client_waits_20_seconds_with_one_retry(monkeypatch):
    from app.services import bio_generator

    seen = _build(monkeypatch, bio_generator)
    assert seen["http"] == {"timeout": 20.0}
    assert seen["client"]["max_retries"] == 1


def test_approved_edit_client_never_retries_under_the_lock(monkeypatch):
    from app.services import approved_edit_moderation

    seen = _build(monkeypatch, approved_edit_moderation)
    assert seen["http"] == {"timeout": 10.0}
    assert seen["client"]["max_retries"] == 0


def _review_text(monkeypatch):
    from app.services import review_public_writes

    monkeypatch.setattr(review_public_writes, "_ai_client", None)
    assert review_public_writes._moderate_text("לחם מצוין", "review") == "APPROVED"


def _recipe(monkeypatch):
    from app.services import producer_recipe_moderation as recipes

    monkeypatch.setattr(recipes, "_client", None)
    assert recipes._get_client() is not None


def _experience(monkeypatch):
    from app.services import experience_moderation as experiences

    monkeypatch.setattr(experiences, "_client", None)
    assert experiences._get_client() is not None


@pytest.mark.parametrize("check", [_review_text, _recipe, _experience])
def test_a_check_a_person_waits_for_gets_the_fast_options(monkeypatch, check):
    # MEH-4467: these three kept 60 s and the SDK's own two retries, so a stuck
    # model held a customer's review for minutes.
    from app.config import settings

    client = _OptionsClient(text='{"status": "APPROVED", "reason": ""}')
    seen: dict = {}

    def _anthropic(**kwargs):
        seen.update(kwargs)
        return client

    fake = SimpleNamespace(Anthropic=_anthropic, DefaultHttpxClient=lambda **k: k)
    monkeypatch.setitem(__import__("sys").modules, "anthropic", fake)
    monkeypatch.setattr(settings, "anthropic_api_key", "test-key")
    check(monkeypatch)
    assert (seen["http_client"], seen["max_retries"]) == ({"timeout": 20.0}, 1)
