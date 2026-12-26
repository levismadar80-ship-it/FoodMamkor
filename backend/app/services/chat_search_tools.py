# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467 PR)
"""
Module:   chat_search_tools
Purpose:  What the site chat can look up beyond counts and events: businesses
          by what they sell, who delivers to a town, a diet mark or a kashrut
          certificate; the open group buys; the experiences. The model picks a
          tool and fills typed parameters (chat_intent_router.py), and the
          lookups are the site's own public ones, so the chat finds what the
          search page finds.
Touches:  reads only, through search_service and mcp_activities, in a session
          of its own that is closed before the answer is written.
Does NOT: hold any search SQL (search_service / mcp_activities do), log the
          visitor's words as a search (the chat keeps no questions), rate-limit
          (routers/chat.py), or name a business to the visitor itself: links()
          only says where the names in a result lead.
Related:  app/services/chat_db_tools.py (the first four tools) ·
          frontend/components/ChatMessageText.jsx (renders the links).
History:  MEH-4467 (creation; Sapir 26/12/2026: «there are more things to give
          the assistant»).
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from typing import Any

from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.schemas.schemas import ProducerListOut
from app.services.chat_db_tools import ChatDbToolError
from app.services.mcp_activities import search_experiences, search_group_buys
from app.services.natural_search import ALLERGEN_PHRASES, DIET_PHRASES
from app.services.search_service import SearchFilters, search_result

logger = logging.getLogger(__name__)

TOOL_NAMES = ("find_businesses", "list_open_group_buys", "list_experiences")

#: What a visitor may ask a business to be. Each is a SearchFilters axis of the
#: same name. The diet marks are what the business declared, and the answer
#: must say so (NOTE_DECLARED).
DIET_NEEDS = ("gluten_free", "lactose_free", "no_added_sugar", "vegan", "vegetarian")
NEEDS = (*DIET_NEEDS, "kosher")

MAX_RESULTS = 6
TEXT_MAX = 80
DESCRIPTION_MAX = 160

NOTE_DECLARED = (
    "הסימון הוא הצהרה של בית העסק. אמרי את זה, ושמי שיש לו רגישות או אלרגיה "
    "כדאי שישאל את בית העסק לפני שמזמינים."
)
NOTE_CORRECTED = "לא נמצא דבר למילים שנכתבו, והחיפוש היה אחרי «{}»: אמרי את זה."
NOTE_ALL = "לא נמצא דבר למילים שנכתבו. אלה כל הפתוחים כרגע: אמרי את זה."


def _clean_search_text(value: Any) -> str | None:
    if not isinstance(value, str):
        return None
    return value.replace("\x00", "").strip()[:TEXT_MAX] or None


def _names_a_diet(query: str | None) -> bool:
    """The search reads «לחם ללא גלוטן» as a diet mark by itself, so the
    answer owes the same note when the model left `need` empty."""
    text = (query or "").replace("-", " ")
    return any(phrase in text for phrase in (*DIET_PHRASES, *ALLERGEN_PHRASES))


def _business(card: ProducerListOut) -> dict[str, Any]:
    about = (card.short_description or card.description or "").strip()
    return {
        "name": card.name,
        "path": f"/{card.slug}" if card.slug else f"/producer/{card.id}",
        "city": card.city,
        "categories": [c.name for c in card.categories],
        "about": about[:DESCRIPTION_MAX],
        "delivers": card.delivers,
        "offers_pickup": card.offers_pickup,
        "takes_orders_on_the_site": card.takes_site_orders,
    }


def find_businesses(db: Session, params: dict[str, Any]) -> dict[str, Any]:
    city = _clean_search_text(params.get("city"))
    delivery = bool(params.get("delivery"))
    need = params.get("need") if params.get("need") in NEEDS else None
    asked: dict[str, Any] = {
        "search_q": _clean_search_text(params.get("query")),
        # «מי שולח לחיפה» is who delivers there; «חלה בחיפה» is who is there or
        # delivers there, the site's own reading of a town.
        "delivery_city" if delivery else "near_city": city,
        **({"has_delivery": True} if delivery and not city else {}),
        **({need: True} if need else {}),
    }
    found = search_result(
        db,
        SearchFilters(**asked, limit=MAX_RESULTS),
        log_search=False,
        ai_fallbacks=False,
    )
    notes = []
    if found.corrected_query:
        notes.append(NOTE_CORRECTED.format(found.corrected_query))
    if need in DIET_NEEDS or _names_a_diet(asked["search_q"]):
        notes.append(NOTE_DECLARED)
    return {
        "asked": {k: v for k, v in params.items() if v},
        "count": found.total,
        "results": [_business(ProducerListOut.model_validate(p)) for p in found.rows],
        "notes": notes,
    }


def _path(url: str | None) -> str | None:
    """The path of one of our own page addresses: «https://site/group-buys/1»."""
    parts = (url or "").split("/", 3)
    return f"/{parts[3]}" if len(parts) == 4 and parts[3] else None


#: The fields of a row that answer a visitor; the rest (sign-up links, phone,
#: allergens, address) stay on the page the answer links to.
_GROUP_BUY_FIELDS = (
    "title",
    "product",
    "unit",
    "price_per_unit",
    "participants",
    "units_left",
    "deadline",
    "city",
)
_EXPERIENCE_FIELDS = (
    "title", "date", "start_time", "recurring_schedule", "upcoming_dates",
    "by_arrangement", "city", "price_per_person_ils", "price_on_request", "spots_left",
)  # fmt: skip


def _activity(
    db: Session,
    search: Callable[[Session, dict[str, Any]], dict[str, Any]],
    arguments: dict[str, Any],
    fields: tuple[str, ...],
) -> dict[str, Any]:
    """What can still be joined. The words are matched as one piece, so
    «סדנה» misses «סדנת לחם»: with nothing found, all of them, and a note."""
    found = search(db, arguments)
    notes = []
    if not found["results"] and "query" in arguments:
        found = search(db, {k: v for k, v in arguments.items() if k != "query"})
        notes = [NOTE_ALL] if found["results"] else []
    # A buy that is full or closed to new people is still «open» until it ends.
    rows = [
        row
        for row in found["results"]
        if not row.get("joins_closed") and row.get("units_left") != 0
    ]
    return {
        "count": found["total"] - len(found["results"]) + len(rows),
        "notes": notes,
        "results": [
            {
                **{f: row[f] for f in fields},
                "path": _path(row["url"]),
                "business": row["business"]["name"],
            }
            for row in rows
        ],
    }


def run_search_tool(name: str, params: dict[str, Any]) -> dict[str, Any]:
    """Dispatch by validated tool name, in a session of its own. Any failure is
    a ChatDbToolError: the chat then answers from its fixed knowledge."""
    if name not in TOOL_NAMES:
        raise ChatDbToolError(f"unknown tool {name!r}")
    arguments = {
        k: v for k in ("query", "city") if (v := _clean_search_text(params.get(k)))
    } | {"limit": MAX_RESULTS}
    try:
        with SessionLocal() as db:
            if name == "find_businesses":
                return find_businesses(db, params)
            if name == "list_open_group_buys":
                return _activity(db, search_group_buys, arguments, _GROUP_BUY_FIELDS)
            return _activity(db, search_experiences, arguments, _EXPERIENCE_FIELDS)
    except Exception as exc:
        logger.warning("chat_search_tools: %s failed (%s)", name, type(exc).__name__)
        raise ChatDbToolError(name) from exc


def links(result: dict[str, Any], reply: str) -> list[dict[str, str]]:
    """The page of every business or activity of `result` the reply names, as
    {text, href}. Built here from our own rows, so the model never writes an
    address and a made-up name leads nowhere. A name two rows share («סדנת לחם»
    at two businesses) gets no link: it could be the wrong one."""
    out: dict[str, set[str]] = {}
    for row in result.get("results", []):
        path = row.get("path") or (f"/{row['slug']}" if row.get("slug") else None)
        for text in (row.get("title"), row.get("name")):
            if path and text and text in reply:
                out.setdefault(text, set()).add(path)
    return [
        {"text": text, "href": href}
        for text, paths in out.items()
        if len(paths) == 1
        for href in paths
    ]
