"""
Module:   test_meh4821_site_info_tool
Purpose:  The public MCP tool get_site_info says what the site assistant says:
          the same prices, answers and guides, under the same switches.
Touches:  the public server through POST /mcp; the assistant's prompt.
Related:  backend/app/services/chat_site_knowledge.py ·
          tests/test_meh4821_chat_prices.py (the numbers)
"""

from __future__ import annotations

import re
from typing import Any

import pytest
from tests.test_meh2109_mcp_server import _call

from app.config import settings
from app.pricing import SUBSCRIPTION_BLOCKERS, current_price_list
from app.services import chat_shared
from app.services import chat_site_knowledge as knowledge

GUIDES = knowledge._load("chat_guides.json")["guides"]


@pytest.fixture(params=[False, True], ids=["bags-closed", "bags-open"])
def bags(request: Any, monkeypatch: Any) -> bool:
    monkeypatch.setattr(settings, "rescue_bags_enabled", request.param, raising=False)
    monkeypatch.setattr(settings, "rescue_bags_cities", "חיפה", raising=False)
    return bool(request.param)


def _ask(client: Any, **arguments: str) -> dict[str, Any]:
    result = _call(client, "get_site_info", arguments)
    assert not result.get("isError"), result
    answer: dict[str, Any] = result["structuredContent"]
    return answer


def _everything(client: Any) -> str:
    """Every answer the tool can give (tests/conftest.py checks the size)."""
    answers = [_ask(client, topic=topic) for topic in knowledge.TOPICS]
    guides = next(a["guides"] for a in answers if "guides" in a)
    answers += [_ask(client, topic="business_guides", guide=g["key"]) for g in guides]
    return "\n".join(str(a) for a in answers)


def test_bags_are_named_only_while_they_are_open(client: Any, bags: bool) -> None:
    # Guide texts are left out: two of them (payments, orders) name the bags on
    # the site itself whatever the switch says, and the tool repeats the page.
    topics = str([_ask(client, topic=topic) for topic in knowledge.TOPICS])
    assert bool(re.search(r"סלי? הפתעה", topics)) is bags


def test_every_guide_offered_can_be_read(client: Any, bags: bool) -> None:
    listed = {g["key"] for g in _ask(client, topic="business_guides")["guides"]}
    assert listed == {g["key"] for g in GUIDES if bags or "flag" not in g}
    for key in listed:
        assert len(_ask(client, topic="business_guides", guide=key)["text"]) > 500


def test_the_prompt_and_the_tool_say_the_same(client: Any, bags: bool) -> None:
    prompt = chat_shared._base_system_prompt()
    lines = knowledge.price_lines(
        current_price_list(),
        bags_on=bags,
        subscription_sold=not SUBSCRIPTION_BLOCKERS,
    )
    assert _ask(client, topic="business_prices")["prices"] == lines
    assert all(line in prompt for line in lines)
    for topic in knowledge._QUESTIONS:
        for item in _ask(client, topic=topic)["questions"]:
            assert item["question"] in prompt
            # The tool writes full addresses, the prompt paths.
            answer = item["answer"].replace(knowledge.site_url("/")[:-1], "")
            assert answer in prompt, item["question"]


def test_no_answer_is_lost_between_the_topics(client: Any) -> None:
    asked = {
        q["question"]
        for topic in knowledge._QUESTIONS
        for q in _ask(client, topic=topic)["questions"]
    }
    written = knowledge._load("chat_answers.json")["items"]
    site = [i for i in knowledge._load("chat_faq.json")["items"] if "flag" not in i]
    assert {i["q"] for i in [*written, *site]} == asked


def test_a_page_in_an_answer_is_a_full_address(client: Any) -> None:
    text = _everything(client)
    assert knowledge.site_url("/events") in text
    assert "Google/Apple" in text
    assert not re.search(r"(?<![\w./:])/[a-z]", text, re.ASCII)


def test_a_wrong_guide_is_answered_with_the_right_keys(client: Any) -> None:
    wrong = _call(
        client, "get_site_info", {"topic": "business_guides", "guide": "nope"}
    )
    assert wrong["isError"] and "delivery_days" in wrong["content"][0]["text"]
    mixed = _call(
        client, "get_site_info", {"topic": "business_prices", "guide": "orders"}
    )
    assert mixed["isError"]


def test_a_question_is_answered_in_one_file_only() -> None:
    words = lambda q: set(re.findall(r"\w+", q))  # noqa: E731
    for hand in knowledge._load("chat_answers.json")["items"]:
        for site in knowledge._load("chat_faq.json")["items"]:
            a, b = words(hand["q"]), words(site["q"])
            assert len(a & b) / len(a | b) < 0.6, (
                f"chat_answers.json \"{hand['q']}\" is already on the help page "
                f"({site['id']}): leave it out here"
            )
