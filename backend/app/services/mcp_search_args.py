"""
Module:   mcp_search_args
Purpose:  The filters search_businesses offers an AI agent, each mapped to the
          axis of the public business list it sets (services/search_service.py
          SearchFilters), and the axes left out on purpose, each with a reason.
          A new filter on the site is a new SearchFilters field; the parity
          test fails until it lands in one of the two tables below, so the
          agent never silently falls behind the search page.
Touches:  Nothing — argument parsing only; mcp_directory runs the search.
Does NOT: run the query (search_service.search) or describe the output
          (mcp_output_docs).
Related:  tests/test_meh2109_mcp_parity.py (the guard) ·
          scripts/mcp/agent_questions.py (one agent question per yes/no fact)
History:  MEH-2109 (08/12: «does the agent use the diet marks?» — it did not;
          the site had 30 filters, the agent 6).
"""

from __future__ import annotations

from collections.abc import Callable
from datetime import date
from typing import Any

from fastapi import HTTPException

from app.allergens import ALLERGEN_CODES
from app.cuisine_styles import CUISINE_STYLES
from app.kashrut_supervisors import SUPERVISOR_CODES
from app.diet_tags import DIET_TAGS
from app.services.listing_extra_filters import PRICE_LIMITS
from app.services.offer_supply import OFFER_KEYS
from app.services.order_date_filter import validate_order_date

# The diet codes, in the site's order. low_carb is not a tag (MEH-2047).
DIET_CODES: tuple[str, ...] = tuple(t.code for t in DIET_TAGS)
MEDICAL_DIET_CODES: tuple[str, ...] = tuple(
    t.code for t in DIET_TAGS if t.claim == "medical"
)
# service → the SearchFilters axis. The site ORs the three (a service group).
SERVICE_AXES: dict[str, str] = {
    "delivery": "has_delivery",
    "pickup": "pickup_points",
    "walk_in_store": "on_site",
}
# whole range declared → the SearchFilters axis.
FULLY_AXES: dict[str, str] = {"vegan": "vegan_all", "vegetarian": "vegetarian_all"}
SORTS: tuple[str, ...] = ("newest", "rating")
KASHRUT_TYPES: tuple[str, ...] = ("dairy", "meat", "parve")


def _codes(allowed: tuple[str, ...], what: str) -> dict[str, Any]:
    return {
        "type": "array",
        "items": {"type": "string", "enum": list(allowed)},
        "uniqueItems": True,
        "maxItems": len(allowed),
        "description": what,
    }


# MCP argument → (its JSON schema, the SearchFilters axes it sets).
ARG_SCHEMAS: dict[str, dict[str, Any]] = {
    "diet": _codes(
        DIET_CODES,
        "Only businesses with at least one product carrying EACH of these diet "
        "marks. vegetarian also counts vegan products; vegan also counts a "
        "business that declares its whole range vegan. gluten_free, "
        "lactose_free and no_added_sugar are the business's own declaration: "
        "tell the user so, and that someone with a medical need should ask it.",
    ),
    "fully": _codes(
        tuple(FULLY_AXES),
        "Only businesses that declare their WHOLE range vegan / vegetarian "
        "(stricter than diet).",
    ),
    "allergen_free": _codes(
        ALLERGEN_CODES,
        "Only businesses with at least one product declared free of ALL of "
        "these allergens (the business's declaration; may_contain is separate).",
    ),
    "kosher_level": {
        "type": "string",
        "enum": ["mehadrin"],
        "description": "Only businesses with a checked mehadrin (or stricter) kashrut certificate.",
    },
    "kashrut_type": {
        "type": "string",
        "enum": list(KASHRUT_TYPES),
        "description": "Only businesses whose checked kashrut is dairy / meat / parve.",
    },
    "cuisine": _codes(
        CUISINE_STYLES,
        "Cooking style of prepared food; any of these.",
    ),
    "supervisor": _codes(
        SUPERVISOR_CODES,
        "Supervised by any of these private kashrut bodies, by its checked "
        "document. NOT a kosher filter: some of these businesses have no "
        "rabbinate certificate (see supervision.kosher in each result).",
    ),
    "service": _codes(
        tuple(SERVICE_AXES),
        "How the user gets the food; businesses offering ANY of these. "
        "walk_in_store = a store with opening hours; pickup also counts "
        "walk-in stores and businesses whose site orders are collected at "
        "their address, as on the site.",
    ),
    "delivers_to": {
        "type": "string",
        "maxLength": 100,
        "description": "Hebrew city name: businesses that deliver there "
        "(stricter than city, which also counts businesses located there). "
        "Joins the service group: with service it means delivers there OR "
        "offers one of those services, as on the site.",
    },
    "takes_orders": {
        "type": "boolean",
        "description": "true: only businesses that take orders on Mehamakor (get_order_menu).",
    },
    "order_date": {
        "type": "string",
        "format": "date",
        "maxLength": 10,
        "description": "YYYY-MM-DD, today to 59 days ahead (Israel date). Only "
        "businesses with a free order time that day on Mehamakor.",
    },
    "order_hours_open_now": {
        "type": "boolean",
        "description": "true: only businesses whose declared order hours (orders "
        "by message or phone) are open right now. Not about takes_orders.",
    },
    "offers": _codes(
        OFFER_KEYS,
        "Businesses with ANY of these right now: rescue_today = a rescue bag "
        "today (search_rescue_bags), group_buy = an open group buy, event = an "
        "upcoming event, experience = a listed experience (the search_* tools).",
    ),
    "verified": {
        "type": "boolean",
        "description": "true: only businesses whose licence Mehamakor checked and that is still current.",
    },
    "in_season": {
        "type": "boolean",
        "description": "true: only businesses in season now: an editor marked them, or what they sell is in season this month (e.g. honey in August and September).",
    },
    "grass_fed": {
        "type": "boolean",
        "description": "true: only businesses that declare grass-fed animals.",
    },
    "delivery_nationwide": {
        "type": "boolean",
        "description": "true: only businesses that say they deliver to the whole country. Some leave out a few towns: get_business says which.",
    },
    "accessible_entrance": {
        "type": "boolean",
        "description": "true: only businesses that marked a step-free entrance at one of their places. A business that marked nothing is left out, which does not mean it is not accessible.",
    },
    "well_rated": {
        "type": "boolean",
        "description": "true: only businesses rated 4 or more on average, from at least 3 reviews.",
    },
    "price_up_to": {
        "type": "integer",
        "enum": list(PRICE_LIMITS),
        "minimum": min(PRICE_LIMITS),
        "maximum": max(PRICE_LIMITS),
        "description": "Only businesses with at least one product at up to this price in shekels, by the price as listed: for an item, or for a kilo. Not a price level of the business.",
    },
    "sort": {
        "type": "string",
        "enum": list(SORTS),
        "description": "newest or rating (highest first). Default: an order that changes daily.",
    },
}


def _list_arg(
    arguments: dict[str, Any], key: str, allowed: tuple[str, ...]
) -> list[str]:
    from app.services.mcp_directory import ToolInputError  # noqa: PLC0415 — import cycle

    value = arguments.get(key)
    if value is None:
        return []
    if not isinstance(value, list) or not all(isinstance(v, str) for v in value):
        raise ToolInputError(f"{key} must be a list of strings.")
    unknown = sorted(set(value) - set(allowed))
    if unknown:
        raise ToolInputError(
            f"Unknown {key}: {', '.join(unknown)}. One of: {', '.join(allowed)}."
        )
    return list(dict.fromkeys(value))


def _bool_arg(arguments: dict[str, Any], key: str) -> bool | None:
    from app.services.mcp_directory import ToolInputError  # noqa: PLC0415 — import cycle

    value = arguments.get(key)
    if value is not None and not isinstance(value, bool):
        raise ToolInputError(f"{key} must be true or false.")
    return value


def _enum_arg(
    arguments: dict[str, Any], key: str, allowed: tuple[str, ...]
) -> str | None:
    from app.services.mcp_directory import ToolInputError  # noqa: PLC0415 — import cycle

    value = arguments.get(key)
    if value is None:
        return None
    if value not in allowed:
        raise ToolInputError(f"{key} must be one of: {', '.join(allowed)}.")
    return str(value)


def _order_date(arguments: dict[str, Any]) -> date | None:
    from app.services.mcp_directory import ToolInputError  # noqa: PLC0415 — import cycle

    value = arguments.get("order_date")
    if value is None:
        return None
    try:
        day = date.fromisoformat(value) if isinstance(value, str) else None
    except ValueError:
        day = None
    if day is None:
        raise ToolInputError("order_date must be a date as YYYY-MM-DD.")
    try:
        validate_order_date(day)
    except HTTPException as exc:
        raise ToolInputError(
            "order_date must be today or up to 59 days ahead (Israel date)."
        ) from exc
    return day


def _true_only(value: bool | None) -> bool | None:
    """A yes/no filter the agent turns on; false means «don't filter»."""
    return True if value else None


Parser = Callable[[dict[str, Any]], dict[str, Any]]


def _diet(a: dict[str, Any]) -> dict[str, Any]:
    return {code: True for code in _list_arg(a, "diet", DIET_CODES)}


def _fully(a: dict[str, Any]) -> dict[str, Any]:
    return {FULLY_AXES[k]: True for k in _list_arg(a, "fully", tuple(FULLY_AXES))}


def _service(a: dict[str, Any]) -> dict[str, Any]:
    return {SERVICE_AXES[k]: True for k in _list_arg(a, "service", tuple(SERVICE_AXES))}


def _offers(a: dict[str, Any]) -> dict[str, Any]:
    return {k: True for k in _list_arg(a, "offers", OFFER_KEYS)}


def _text_filter(key: str, axis: str) -> Parser:
    def parse(a: dict[str, Any]) -> dict[str, Any]:
        from app.services.mcp_directory import _optional_text  # noqa: PLC0415 — import cycle

        value = _optional_text(a, key)
        return {axis: value} if value else {}

    return parse


def _flag(key: str, axis: str) -> Parser:
    def parse(a: dict[str, Any]) -> dict[str, Any]:
        value = _true_only(_bool_arg(a, key))
        return {axis: value} if value else {}

    return parse


def _one_of(key: str, axis: str, allowed: tuple[str, ...]) -> Parser:
    def parse(a: dict[str, Any]) -> dict[str, Any]:
        value = _enum_arg(a, key, allowed)
        return {axis: value} if value else {}

    return parse


def _allergen_free(a: dict[str, Any]) -> dict[str, Any]:
    codes = _list_arg(a, "allergen_free", ALLERGEN_CODES)
    return {"allergen_free": codes} if codes else {}


def _price_up_to(a: dict[str, Any]) -> dict[str, Any]:
    from app.services.mcp_directory import ToolInputError  # noqa: PLC0415 — import cycle

    limit = a.get("price_up_to")
    if limit is None:
        return {}
    if isinstance(limit, bool) or limit not in PRICE_LIMITS:
        one_of = ", ".join(map(str, PRICE_LIMITS))
        raise ToolInputError(f"price_up_to must be one of: {one_of}.")
    return {"price_up_to": limit}


def _cuisine(a: dict[str, Any]) -> dict[str, Any]:
    codes = _list_arg(a, "cuisine", CUISINE_STYLES)
    return {"cuisine": codes} if codes else {}


def _supervisor(a: dict[str, Any]) -> dict[str, Any]:
    codes = _list_arg(a, "supervisor", SUPERVISOR_CODES)
    return {"supervisor": codes} if codes else {}


def _order_date_arg(a: dict[str, Any]) -> dict[str, Any]:
    day = _order_date(a)
    return {"order_date": day} if day else {}


# MCP argument → (parser, the SearchFilters axes it may set).
PARSERS: dict[str, tuple[Parser, frozenset[str]]] = {
    "diet": (_diet, frozenset(DIET_CODES)),
    "fully": (_fully, frozenset(FULLY_AXES.values())),
    "allergen_free": (_allergen_free, frozenset({"allergen_free"})),
    "kosher_level": (
        _one_of("kosher_level", "kosher_level", ("mehadrin",)),
        frozenset({"kosher_level"}),
    ),
    "kashrut_type": (
        _one_of("kashrut_type", "kashrut_dairy", KASHRUT_TYPES),
        frozenset({"kashrut_dairy"}),
    ),
    "cuisine": (_cuisine, frozenset({"cuisine"})),
    "supervisor": (_supervisor, frozenset({"supervisor"})),
    "service": (_service, frozenset(SERVICE_AXES.values())),
    "delivers_to": (
        _text_filter("delivers_to", "delivery_city"),
        frozenset({"delivery_city"}),
    ),
    "takes_orders": (_flag("takes_orders", "site_orders"), frozenset({"site_orders"})),
    "order_date": (_order_date_arg, frozenset({"order_date"})),
    "order_hours_open_now": (
        _flag("order_hours_open_now", "open_for_orders_now"),
        frozenset({"open_for_orders_now"}),
    ),
    "offers": (_offers, frozenset(OFFER_KEYS)),
    "verified": (_flag("verified", "verified"), frozenset({"verified"})),
    "in_season": (_flag("in_season", "in_season"), frozenset({"in_season"})),
    "grass_fed": (_flag("grass_fed", "grass_fed"), frozenset({"grass_fed"})),
    **{
        key: (_flag(key, key), frozenset({key}))
        for key in ("delivery_nationwide", "accessible_entrance", "well_rated")
    },
    "price_up_to": (_price_up_to, frozenset({"price_up_to"})),
    "sort": (_one_of("sort", "sort", SORTS), frozenset({"sort"})),
}

# The SearchFilters axes the older arguments of mcp_directory._search_filters set.
BASE_ARG_AXES: dict[str, frozenset[str]] = {
    "query": frozenset({"search_q"}),
    "city": frozenset({"near_city"}),
    "region": frozenset({"cities"}),
    "category": frozenset({"category"}),
    "kosher": frozenset({"kosher"}),
    "open_saturday": frozenset({"open_saturday"}),  # MEH-4475
    "free_delivery": frozenset({"free_delivery"}),  # MEH-4074
    "no_kashrut_certificate": frozenset({"no_kashrut_certificate"}),  # MEH-4476
    "delivery_day": frozenset({"delivery_day"}),
    "limit": frozenset({"limit"}),
    "offset": frozenset({"offset"}),
    # MEH-4548: the cursor carries the offset and the moment of page 1.
    "cursor": frozenset({"offset", "created_before"}),
}

# Axes of the public list an agent does not get, and why.
NOT_EXPOSED: dict[str, str] = {
    "lat": "An agent has a town, not coordinates; city and region cover place.",
    "lng": "Same as lat.",
    "radius_km": "Same as lat.",
    "require_physical": "Only meaningful with lat/lng.",
    "city": "Located-there-only; the agent's city covers located OR delivering.",
    "delivery_cities": "The single delivers_to covers one town at a time.",
    "delivery_days": "The single delivery_day covers it.",
    "availability_state": "Businesses on a break stay hidden, as on the site's default list.",
    "available_on": "An agent asks when it wants to order: order_date answers that with a real slot. This one also keeps businesses that stated no day.",
    "low_carb": "Withdrawn as a claim (MEH-2047); not shown on the site either.",
    "exclude": 'Internal: the business page\'s "similar businesses".',
    "ids": "Internal: set by the meaning-based fallback, never by a request.",
    "updated_since": "For keeping a copy in sync through the API, not a question a person asks.",
}


def parse(arguments: dict[str, Any]) -> dict[str, Any]:
    """The SearchFilters axes the new arguments set (only the ones asked)."""
    filters: dict[str, Any] = {}
    for key, (parser, _axes) in PARSERS.items():
        if key in arguments:
            filters.update(parser(arguments))
    return filters
