"""
Module:   test_meh4821_true_texts
Purpose:  Texts that list what the site does match the code that does it: who can
          write a review, who returns money, when an order is confirmed.
Touches:  messages/he.json + en.json, routers/chat.py, routers/reviews.py and the MCP
          tool descriptions. Read as text and objects; no database.
Related:  frontend/__tests__/TextFactsMatchCode.test.js (numbers)
"""

from __future__ import annotations

import inspect
import json
import re
from pathlib import Path

import pytest

from app.routers import reviews
from app.services import (
    chat_shared,
    mcp_customer_orders,
    mcp_owner_group_buys,
    mcp_owner_rescue,
)

MESSAGES = Path(__file__).resolve().parents[1] / "frontend" / "messages"
WAYS = {"invite_link", "click", "order", "signup"}


def _text(locale: str, key: str) -> str:
    node = json.loads((MESSAGES / f"{locale}.json").read_text(encoding="utf-8"))
    for part in key.split("."):
        node = node[part]
    return str(node)


def test_the_ways_to_prove_contact_are_the_ones_the_texts_name() -> None:
    source = inspect.getsource(reviews._contact_proof)
    assert set(re.findall(r'return "(\w+)"', source)) == WAYS, (
        "a way to write a review was added or removed: update terms 11.1, "
        "about_business.faq.reviews.a, the chat prompt, and WAYS here"
    )


@pytest.mark.parametrize(
    "key", ["terms.sections.reviews.p1", "about_business.faq.reviews.a"]
)
@pytest.mark.parametrize(("locale", "word"), [("he", "לסדנה"), ("en", "workshop")])
def test_a_full_list_of_reviewers_names_events_and_workshops(
    key: str, locale: str, word: str
) -> None:
    assert word in _text(locale, key)


def test_the_assistant_names_every_reviewer_and_both_kinds_of_confirmation() -> None:
    prompt = chat_shared._base_system_prompt()
    assert "מארבעה מקרים" in prompt
    assert "מאושרת מיד" in prompt


@pytest.mark.parametrize("module", [mcp_owner_group_buys, mcp_owner_rescue])
def test_no_tool_says_the_site_returns_money(module: object) -> None:
    source = inspect.getsource(module)  # type: ignore[arg-type]
    body = source.split('"""', 2)[2]  # the header names modules, not promises
    assert not re.search(r"\brefund(ed|s)?\b", body)
    assert "Mehamakor holds no " in body


def test_an_order_is_not_said_to_always_wait_for_approval() -> None:
    source = inspect.getsource(mcp_customer_orders)
    assert "to be approved by the" not in source
