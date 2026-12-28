"""MEH-4717: every Opus 5.5 call leaves room for its own thinking.

On claude-opus-5-5 thinking cannot be turned off and runs adaptively at
effort "medium" by default; its tokens count toward ``max_tokens``. A call
capped at 1000 can spend the cap thinking and stop with
``stop_reason == "max_tokens"``, which every reader here treats as "could not
read": the owner or admin gets the manual path, and the caller logs the stop.
(docs: platform.claude.com «Adaptive thinking» / «Effort».)

Each Opus call site is run with a fake client that records the request, and
the request must ask for at least 8000 output tokens.
"""

import json
from types import SimpleNamespace

import pytest

from app.config import AI_MENU_MODEL
from app.services import form_filler, group_suggester, kashrut_cert_reader, menu_reader


class _Recorder:
    def __init__(self, text):
        self.text = text
        self.calls = []
        self.messages = self

    def create(self, **kwargs):
        self.calls.append(kwargs)
        block = SimpleNamespace(type="text", text=self.text)
        return SimpleNamespace(stop_reason="end_turn", content=[block])


def _menu_json():
    return json.dumps({"items": []})


def _run_kashrut(monkeypatch):
    rec = _Recorder("{}")
    monkeypatch.setattr(kashrut_cert_reader, "_client", rec)
    kashrut_cert_reader.read_certificate(("image/jpeg", b"\xff\xd8\xff"), "בדיקה")
    return rec


def _run_transcribe(monkeypatch):
    rec = _Recorder("טקסט")
    monkeypatch.setattr(form_filler, "_get_client", lambda: rec)
    form_filler.transcribe("image/jpeg", b"\xff\xd8\xff")
    return rec


def _run_groups(monkeypatch):
    rec = _Recorder(json.dumps({"groups": []}))
    monkeypatch.setattr(group_suggester, "_get_client", lambda: rec)
    group_suggester._ask(["לחם"], [], 3)
    return rec


def _run_menu(monkeypatch):
    rec = _Recorder(_menu_json())
    monkeypatch.setattr(menu_reader, "_get_client", lambda: rec)
    menu_reader.read_menu([("image/jpeg", b"\xff\xd8\xff")])
    return rec


def _run_menu_text(monkeypatch):
    rec = _Recorder(_menu_json())
    monkeypatch.setattr(menu_reader, "_get_client", lambda: rec)
    menu_reader.read_menu_text("לחם 20")
    return rec


@pytest.mark.parametrize(
    "run",
    [_run_kashrut, _run_transcribe, _run_groups, _run_menu, _run_menu_text],
    ids=["kashrut_cert", "post_transcribe", "group_suggest", "menu_photo", "menu_text"],
)
def test_an_opus_call_leaves_room_for_thinking(monkeypatch, run):
    monkeypatch.setattr("app.services.ai_budget.allow", lambda tier: True)
    rec = run(monkeypatch)
    assert len(rec.calls) == 1, "the reader did not reach the model"
    sent = rec.calls[0]
    assert sent["model"] == AI_MENU_MODEL
    assert sent["max_tokens"] >= 8000, (
        f"max_tokens={sent['max_tokens']}: Opus 5.5 thinking counts toward it "
        "and can use it all before the answer (MEH-4717)"
    )
    # Opus 5.5 accepts adaptive thinking only (also the default when omitted).
    if "thinking" in sent:
        assert sent["thinking"]["type"] == "adaptive"
        assert "budget_tokens" not in sent["thinking"]
