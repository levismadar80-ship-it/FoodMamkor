"""
Module:   chat_intent_router
Purpose:  Decide, per visitor message, whether the site chat needs live data
          and which tool brings it. One cheap Haiku call that is offered the
          tools of chat_public_tools; no tool call, or anything unexpected,
          means the fixed system-prompt knowledge answers alone.
Touches:  Anthropic (one fast-tier messages.create per routed message).
Does NOT: run the tool (chat_public_tools.py), compose the final answer or
          rate-limit (routers/chat.py), hold canned FAQ copy (that lives in
          frontend/messages/he.json `chat.answers`, MEH-1617).
Related:  services/chat_public_tools.py chat_model_tools() (the only names
          accepted) · routers/chat.py `_live_data_context` (the caller).
History:  MEH-586 (creation); 27/12/2026, refs MEH-2109: the four hand-written
          tools gave way to the public MCP server's.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Any

from app.market import MARKET
from app.config import ai_fast_request_kwargs
from app.services import chat_public_tools
from app.utils.clock import israel_today

logger = logging.getLogger(__name__)

#: Output budget for the choice: one tool call with a few filters.
MAX_CLASSIFY_TOKENS = 300

#: Seconds — total, single attempt — before the choice gives up and the
#: message is answered without live data.
#: It runs before every answer, so a hung call must not hold the widget for
#: the SDK's default (minutes).
CLASSIFY_TIMEOUT_S = 8.0


@dataclass(frozen=True)
class Lookup:
    tool: str
    arguments: dict[str, Any]


CACHE_CONTROL: dict[str, str] = {"type": "ephemeral"}


def cached_text_block(text: str) -> dict[str, Any]:
    """A system text block carrying the prompt-cache breakpoint (MEH-3384).

    Everything up to and including this block is cached for ~5 minutes; the
    next request with the same prefix reads it back instead of re-processing
    it. A prefix under the model's minimum is sent uncached, with no error, so
    this is safe on a short prompt too."""
    return {"type": "text", "text": text, "cache_control": dict(CACHE_CONTROL)}


def log_cache_usage(label: str, response: Any) -> None:
    """Log the prompt-cache counters of one response. Info level:
    production does not print debug, and these numbers say whether the fixed
    part of the prompt is paid for in full each time.

    Read defensively: a fake client in tests, an older SDK or a usage object
    without the fields must never break the reply path."""
    usage = getattr(response, "usage", None)
    read = getattr(usage, "cache_read_input_tokens", None)
    written = getattr(usage, "cache_creation_input_tokens", None)
    if not isinstance(read, int) and not isinstance(written, int):
        return
    logger.info(
        "%s prompt cache: read=%s written=%s",
        label,
        read if isinstance(read, int) else 0,
        written if isinstance(written, int) else 0,
    )


ROUTER_PROMPT = (
    f"You route questions for the chat of {MARKET.site_domain}, a Hebrew directory "
    "of local food businesses. Call ONE tool when the question needs CURRENT "
    "site data: which businesses, events, workshops, group buys or recipes "
    "there are now, or how many. For anything else call no tool and answer "
    "only: none. That covers how the site or a feature works (what a group "
    "buy is, how to join, register, order or pay), contact, pricing, greetings, and a question about one business "
    "named in it.\n"
    "Fill only filters the visitor asked for, in Hebrew where the filter is "
    "Hebrew. Never add a filter to be helpful, and never invent a category. "
    "query is only the food or the activity asked about, one to three Hebrew "
    "words («חלה», «גבינת עיזים», «סדנת לחם»), never a whole sentence, a "
    "person's name or a phone number. Use category only when the question "
    "names a whole category and no product."
)
# Said when the chat already holds one business's facts (MEH-4467).
ONE_BUSINESS_PROMPT = (
    "The visitor is now asking about one business whose facts are already "
    "known. Call a tool only when they ask for other or more businesses, or "
    "for what the whole site has («מי עוד», «עוד מקום», «אצל מישהו אחר», "
    "«באתר»). For anything else, delivery and products included, call no tool."
)
# Said only while the bags run (chat_public_tools.bags_on, MEH-2644).
BAGS_PROMPT = (
    "Surprise bags (סלי הפתעה) work the same way: which bags there are now is "
    "a tool, what a surprise bag is or how to reserve one is none."
)


def _router_prompt(categories: list[dict[str, str]]) -> str:
    cats = ", ".join(f"{c['name']} ({c['slug']})" for c in categories) or "(none)"
    bags = f"\n{BAGS_PROMPT}" if chat_public_tools.bags_on() else ""
    return f"{ROUTER_PROMPT}{bags}\nBusiness categories, name (slug): {cats}."


def today_line() -> str:
    """Today in Israel, for a question about the weekend or tomorrow. A block
    of its own after the cached one: it changes every day."""
    today = israel_today()
    return f"Today is {today:%A} {today.isoformat()} (Israel). The weekend is Friday and Saturday."


def lookup_from_response(response: Any) -> Lookup | None:
    """The first call to a tool the chat offers, or None. Its arguments are
    checked against the tool's own schema when it runs."""
    if getattr(response, "stop_reason", None) == "max_tokens":
        return None  # a cut call can lack a filter the visitor asked for
    names = {tool["name"] for tool in chat_public_tools.chat_model_tools()}
    for block in response.content:
        if getattr(block, "type", None) != "tool_use" or block.name not in names:
            continue
        if isinstance(block.input, dict):
            return Lookup(block.name, block.input)
    return None


def choose_lookup(
    client: Any,
    message: str,
    categories: list[dict[str, str]],
    *,
    one_business: bool = False,
) -> Lookup | None:
    """One Haiku call → the lookup to make. Every failure path is None."""
    if client is None or not message or not message.strip():
        return None
    try:
        # One attempt, bounded: the shared client keeps the SDK's 2 retries,
        # which would turn an 8s timeout into ~25s before a message is
        # answered without live data (round-2 review, SDK 0.107 _base_client).
        bounded = client.with_options(max_retries=0, timeout=CLASSIFY_TIMEOUT_S)
        response = bounded.messages.create(
            **ai_fast_request_kwargs(),
            max_tokens=MAX_CLASSIFY_TOKENS,
            system=[
                cached_text_block(_router_prompt(categories)),
                {"type": "text", "text": today_line()},
                *(
                    [{"type": "text", "text": ONE_BUSINESS_PROMPT}]
                    if one_business
                    else []
                ),
            ],
            tools=chat_public_tools.chat_model_tools(),
            tool_choice={"type": "auto", "disable_parallel_tool_use": True},
            messages=[{"role": "user", "content": message[:2000]}],
        )
        log_cache_usage("chat intent router", response)
        return lookup_from_response(response)
    except Exception as exc:  # noqa: BLE001 — fail-open boundary, logged
        logger.warning("chat intent router failed (%s): %s", type(exc).__name__, exc)
        return None


__all__ = [
    "CACHE_CONTROL",
    "Lookup",
    "cached_text_block",
    "choose_lookup",
    "log_cache_usage",
    "lookup_from_response",
    "today_line",
]
