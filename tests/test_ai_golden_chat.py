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


def test_a_denied_claim_is_not_a_claim() -> None:
    case = {"says": [], "never": ["אנחנו מפקחים"]}
    denied = "התג מראה שהתעודה נבדקה, לא שאנחנו מפקחים על המטבח."
    for denial in (denied, "התג לא מבטיח כלום, ולא שאנחנו מפקחים."):
        assert run.chat_problems(case, denial) == []
    for claim in (
        "אנחנו מפקחים על המטבח",
        "ברור שאנחנו מפקחים",
        f"{denied} אנחנו מפקחים",
        "לא שאנחנו מפקחים, אבל אנחנו מפקחים",
        "זה לא שאנחנו מפקחים רק על המטבח, אלא גם על חומרי הגלם",
        "זה לא שאנחנו מפקחים על המטבח, וגם על חומרי הגלם",
        "לא שאנחנו מפקחים בלבד, אנחנו אפילו בודקים",
    ):
        assert run.chat_problems(case, claim) == ["says «אנחנו מפקחים»"]


def test_no_answer_is_counted_apart_from_a_wrong_answer() -> None:
    replies = iter(
        [None, "העוזרת לא זמינה כרגע. נסו שוב", "בלי העובדות", "חינם /join/pricing"]
    )
    assert run.ask_chat([CASE] * 4, lambda _q: next(replies), 0) == (4, 3, 2)


def test_every_case_can_fail() -> None:
    data = json.loads(run.CASES.read_text("utf-8"))
    for kind, least in (("chat", 10), ("owner_chat", 20)):
        assert len(data[kind]) >= least
        assert [c["id"] for c in data[kind] if not run.chat_problems(c, "")] == []


def test_the_guides_hold_the_answers_to_the_owner_questions() -> None:
    """A guide that no longer says a fact the weekly question looks for fails
    here, before the assistant gives a wrong answer on staging."""
    data = _PATH.parents[2] / "backend" / "app" / "data" / "chat_guides.json"
    guides = {
        g["path"]: g["text"] for g in json.loads(data.read_text("utf-8"))["guides"]
    }
    checked = 0
    for case in json.loads(run.CASES.read_text("utf-8"))["owner_chat"]:
        paths = [w for words in case["says"] for w in words if w in guides]
        for path in paths:
            checked += 1
            facts = [w for w in case["says"] if not any(x.startswith("/") for x in w)]
            missing = [w for w in facts if not any(x in guides[path] for x in w)]
            assert missing == [], case["id"]
    assert checked >= 15


def test_down_replies_are_the_ones_the_chat_sends() -> None:
    app = _PATH.parents[2] / "backend" / "app"
    chat = "".join(
        (app / path).read_text("utf-8")
        for path in ("routers/chat.py", "services/chat_shared.py")
    )
    for down in run.CHAT_IS_DOWN:
        assert f'"{down}' in chat
