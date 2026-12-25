"""MEH-4407: the weekly questions to the chat find a wrong answer, and tell
«no answer» from «a wrong answer». The questions themselves go to staging."""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path

_PATH = Path(__file__).resolve().parents[1] / "scripts" / "ai_golden" / "run.py"
_SPEC = importlib.util.spec_from_file_location("ai_golden_run", _PATH)
assert _SPEC and _SPEC.loader
run = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(run)

CASE = {
    "id": "x",
    "question": "?",
    "says": [["חינם", "לא עולה"], ["/join/pricing"]],
    "never": ["אין עמלה"],
}


def test_an_answer_with_the_facts_passes() -> None:
    assert run.chat_problems(CASE, "זה לא עולה כסף. המחירון: /join/pricing") == []


def test_a_missing_fact_and_a_wrong_one_are_both_named() -> None:
    problems = run.chat_problems(CASE, "חינם, ואין עמלה")
    assert problems == ["does not say /join/pricing", "says «אין עמלה»"]


def test_no_answer_is_counted_apart_from_a_wrong_answer() -> None:
    replies = iter(
        [None, "העוזרת לא זמינה כרגע. נסו שוב", "בלי העובדות", "חינם /join/pricing"]
    )
    assert run.ask_chat([CASE] * 4, lambda _q: next(replies), 0) == (4, 3, 2)


def test_every_case_can_fail() -> None:
    cases = json.loads(run.CASES.read_text("utf-8"))["chat"]
    assert len(cases) >= 10
    assert [c["id"] for c in cases if not run.chat_problems(c, "")] == []


def test_down_replies_are_the_ones_the_chat_sends() -> None:
    chat = (_PATH.parents[2] / "backend" / "app" / "routers" / "chat.py").read_text(
        "utf-8"
    )
    for down in run.CHAT_IS_DOWN:
        assert f'"{down}' in chat
