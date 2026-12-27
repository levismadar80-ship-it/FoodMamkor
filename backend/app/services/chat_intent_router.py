"""
Module:   chat_intent_router
Purpose:  Decide, per user message, whether the site chat should answer from
          live data (one of the bounded lookups) or from the fixed
          system-prompt knowledge. One cheap Haiku call with a structured-
          output schema; anything unexpected resolves to "freeform".
Touches:  Anthropic (one fast-tier messages.create per routed message).
Does NOT: run SQL (chat_db_tools.py, chat_search_tools.py), compose the final answer or rate-limit
          (routers/chat.py), hold canned FAQ copy — that lives in
          frontend/messages/he.json `chat.answers` (MEH-1617) and the fixed
          knowledge is already inside routers/chat.py SYSTEM_PROMPT, so the
          spec's `hardcoded_faq` route collapses into `freeform` here
          (MEH-586 decision 4).
Related:  app/config.py:264 ai_fast_request_kwargs(json_schema=...) (MEH-2351);
          services/chat_db_tools.py + chat_search_tools.py TOOL_NAMES (the only
          names accepted).
History:  MEH-586 (creation).
"""

from __future__ import annotations

import json
import logging
from dataclasses import dataclass, field
from typing import Any

from app.config import ai_fast_request_kwargs
from app.services import chat_search_tools
from app.services.chat_db_tools import TOOL_NAMES as DB_TOOL_NAMES

logger = logging.getLogger(__name__)

#: Every tool the classifier may pick: counts and events, then the lookups.
TOOL_NAMES = (*DB_TOOL_NAMES, *chat_search_tools.TOOL_NAMES)

ROUTE_DB = "db_query"
ROUTE_FREEFORM = "freeform"
ROUTES = (ROUTE_DB, ROUTE_FREEFORM)

#: Sentinel the classifier returns for `tool` on a freeform route.
NO_TOOL = "none"

#: Output budget for the classifier: a short JSON object, nothing else.
MAX_CLASSIFY_TOKENS = 200

#: Seconds — total, single attempt — before the classifier gives up and the
#: message goes freeform.
#: It runs before every answer, so a hung call must not hold the widget for
#: the SDK's default (minutes).
CLASSIFY_TIMEOUT_S = 8.0


@dataclass(frozen=True)
class RouteDecision:
    route: str = ROUTE_FREEFORM
    tool: str | None = None
    params: dict[str, Any] = field(default_factory=dict)
    #: Asked about other businesses than the one the conversation is about.
    others: bool = False


FREEFORM = RouteDecision()


# The schema is what makes the call safe: the API guarantees JSON valid
# against it, so `route` and `tool` are enums, not free text, and the
# only free-text fields are the two the SQL layer binds as parameters.
ROUTE_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "route": {"type": "string", "enum": list(ROUTES)},
        # "none" rather than null: a plain string enum is inside every
        # structured-output schema subset; a null enum member is not
        # guaranteed, and a rejected schema would fail open forever.
        "tool": {"type": "string", "enum": [*TOOL_NAMES, NO_TOOL]},
        # Nullable in the anyOf form the repo already ships to structured
        # outputs (services/moderation_schemas.py:22), not a type array.
        "city": {"anyOf": [{"type": "string"}, {"type": "null"}]},
        "category_slug": {"anyOf": [{"type": "string"}, {"type": "null"}]},
        "limit": {"anyOf": [{"type": "integer"}, {"type": "null"}]},
        "query": {"anyOf": [{"type": "string"}, {"type": "null"}]},
        "need": {"type": "string", "enum": [*chat_search_tools.NEEDS, NO_TOOL]},
        "delivery": {"type": "boolean"},
        "others": {"type": "boolean"},
    },
    "required": [
        "route",
        "tool",
        "city",
        "category_slug",
        "limit",
        "query",
        "need",
        "delivery",
        "others",
    ],
    "additionalProperties": False,
}


CACHE_CONTROL: dict[str, str] = {"type": "ephemeral"}


def cached_text_block(text: str) -> dict[str, Any]:
    """A system text block carrying the prompt-cache breakpoint (MEH-3384).

    Everything up to and including this block is cached for ~5 minutes; the
    next request with the same prefix reads it back instead of re-processing
    it. A prefix under the model's minimum is sent uncached, with no error, so
    this is safe on a short prompt too."""
    return {"type": "text", "text": text, "cache_control": dict(CACHE_CONTROL)}


def log_cache_usage(label: str, response: Any) -> None:
    """Log the prompt-cache counters of one response at debug level.

    Read defensively: a fake client in tests, an older SDK or a usage object
    without the fields must never break the reply path."""
    usage = getattr(response, "usage", None)
    read = getattr(usage, "cache_read_input_tokens", None)
    written = getattr(usage, "cache_creation_input_tokens", None)
    if not isinstance(read, int) and not isinstance(written, int):
        return
    logger.debug(
        "%s prompt cache: read=%s written=%s",
        label,
        read if isinstance(read, int) else 0,
        written if isinstance(written, int) else 0,
    )


def _classifier_prompt(categories: list[dict[str, str]]) -> str:
    cats = ", ".join(f"{c['name']} ({c['slug']})" for c in categories) or "(none)"
    return (
        "You route questions for the mehamakor.co.il chat. Answer ONLY with "
        "the JSON object described by the schema.\n"
        "route=db_query when the question needs CURRENT site data: how many "
        "businesses exist (overall or in a city), which businesses of a "
        "category exist (optionally in a city), who sells a product, who "
        "delivers to a city, who has a diet mark or a kashrut certificate, "
        "which group buys are open now, which workshops / tours / tastings "
        "there are, site statistics, or upcoming markets/events (optionally in "
        "a city). route=freeform for everything else: how the site works, "
        "and how to join, cancel or pay for something, "
        "group buys (קבוצות רכישה) and workshops as a subject (what they are, "
        "how they work), "
        "registration, approval, contact, pricing, surprise / rescue "
        "bags (סלי הפתעה), a question about one business already named, "
        "greetings, or anything unrelated.\n"
        "Tools: count_producers_in_city(city) · "
        "list_producers_by_category(category_slug, city?) · get_site_stats() · "
        "list_upcoming_events(city?) · "
        "find_businesses(query?, city?, need?, delivery?) · "
        "list_open_group_buys(query?, city?) · list_experiences(query?, city?).\n"
        "Use list_producers_by_category only when the question names a whole "
        "category and nothing else; a product, a diet, kashrut or delivery is "
        "find_businesses.\n"
        "query: only the food or the activity asked about, one to three Hebrew "
        "words («חלה», «גבינת עיזים», «סדנת לחם»), never a whole sentence, a "
        "person's name or a phone number; else null. need: the diet or kosher "
        "mark asked for, else none. delivery: true only when the user asks "
        "about delivery. others: true only when the user asks for other or more "
        "businesses, or for what the whole site has («מי עוד», «עוד מקום», "
        "«אצל מישהו אחר», «באתר»).\n"
        f"Known category slugs (pick the slug, never invent one): {cats}.\n"
        "city: the city exactly as the user wrote it in Hebrew, else null. "
        "When route=freeform: tool=none, need=none, delivery=false, "
        "others=false, the rest null."
    )


def _stripped_or_none(value: Any) -> str | None:
    return value.strip() or None if isinstance(value, str) else None


def decision_from_parsed(
    parsed: dict[str, Any], known_slugs: set[str] | None = None
) -> RouteDecision:
    """Pure validation of a classifier payload. Anything that is not a known
    route + known tool + usable parameters is freeform — the SQL layer never
    sees an unvalidated tool name or slug."""
    if not isinstance(parsed, dict) or parsed.get("route") != ROUTE_DB:
        return FREEFORM
    tool = parsed.get("tool")
    if tool not in TOOL_NAMES:
        return FREEFORM
    city = _stripped_or_none(parsed.get("city"))
    slug = _stripped_or_none(parsed.get("category_slug"))
    limit = parsed.get("limit") if isinstance(parsed.get("limit"), int) else None

    if tool == "count_producers_in_city" and not city:
        return FREEFORM
    if tool == "list_producers_by_category" and (
        not slug or (known_slugs is not None and slug not in known_slugs)
    ):
        return FREEFORM
    if tool in chat_search_tools.TOOL_NAMES:
        return _search_decision(tool, parsed, city)
    params: dict[str, Any] = {}
    if city:
        params["city"] = city
    if slug and tool == "list_producers_by_category":
        params["category_slug"] = slug
    if limit:
        params["limit"] = limit
    return RouteDecision(route=ROUTE_DB, tool=tool, params=params)


def _search_decision(
    tool: str, parsed: dict[str, Any], city: str | None
) -> RouteDecision:
    """The lookups of chat_search_tools. find_businesses with nothing asked
    would list the whole site, so it is freeform."""
    params: dict[str, Any] = {
        "query": _stripped_or_none(parsed.get("query")),
        "city": city,
    }
    if tool == "find_businesses":
        need = parsed.get("need")
        params["need"] = need if need in chat_search_tools.NEEDS else None
        params["delivery"] = parsed.get("delivery") is True
        if not any(params.values()):
            return FREEFORM
    return RouteDecision(
        route=ROUTE_DB,
        tool=tool,
        params={k: v for k, v in params.items() if v},
        others=parsed.get("others") is True,
    )


def classify(
    client: Any, message: str, categories: list[dict[str, str]]
) -> RouteDecision:
    """One Haiku call → RouteDecision. Every failure path is freeform."""
    if client is None or not message or not message.strip():
        return FREEFORM
    try:
        # One attempt, bounded: the shared client keeps the SDK's 2 retries,
        # which would turn an 8s timeout into ~25s before a message falls
        # through to freeform (round-2 review, SDK 0.107 _base_client).
        bounded = client.with_options(max_retries=0, timeout=CLASSIFY_TIMEOUT_S)
        response = bounded.messages.create(
            **ai_fast_request_kwargs(json_schema=ROUTE_SCHEMA),
            max_tokens=MAX_CLASSIFY_TOKENS,
            system=[cached_text_block(_classifier_prompt(categories))],
            messages=[{"role": "user", "content": message[:2000]}],
        )
        log_cache_usage("chat intent router", response)
        raw = next((b.text for b in response.content if b.type == "text"), "")
        parsed = json.loads(raw) if raw else {}
    except Exception as exc:  # noqa: BLE001 — fail-open boundary, logged
        logger.warning("chat intent router failed (%s): %s", type(exc).__name__, exc)
        return FREEFORM
    return decision_from_parsed(parsed, {c["slug"] for c in categories})


__all__ = [
    "CACHE_CONTROL",
    "FREEFORM",
    "TOOL_NAMES",
    "ROUTE_DB",
    "ROUTE_FREEFORM",
    "ROUTE_SCHEMA",
    "RouteDecision",
    "cached_text_block",
    "classify",
    "decision_from_parsed",
    "log_cache_usage",
]
