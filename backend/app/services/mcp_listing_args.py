"""
Module:   mcp_listing_args
Purpose:  The filters the «what is on» tools (services/mcp_activities.py) offer
          an AI agent beyond the town: which argument answers each filter of
          the site's page (app/listing_filters.py), their schemas, and how the
          ones the page applies in the browser are applied here.
Touches:  Nothing — argument parsing and filtering of rows already read.
Does NOT: decide what is public (mcp_activities starts from the site's own
          list queries) or cover the business search (mcp_search_args.py).
Related:  tests/test_meh2109_mcp_activity_parity.py (the guard) ·
          frontend/lib/rescue-filters.js (the page side of the bag filters).
History:  MEH-2109 (26/12: the assistants had the town only on the bags page).
"""

from __future__ import annotations

import unicodedata
from datetime import date, datetime, time, timedelta
from typing import Any

from sqlalchemy import func
from sqlalchemy.orm import Query

from app.listing_filters import (
    RESCUE_BAG_TYPE_BY_CATEGORY,
    RESCUE_BAG_TYPES,
    RESCUE_DAYS,
    RESCUE_DIETS,
    RESCUE_PICKUP_HOURS,
)
from app.models import Producer
from app.models.utc_datetime import as_utc
from app.services.mcp_directory import ToolInputError, _optional_text
from app.services.offer_search import KIND_WORDS
from app.services.rescue_emails import israel_date, israel_hhmm
from app.utils.clock import israel_today, utc_now
from app.utils.hebrew_search import (
    strip_hebrew_prefix,
    token_variants,
    tokenize,
)

# «near» needs the visitor's location, which the tools do not take.
RESCUE_AGENT_SORTS: tuple[str, ...] = ("time", "cheap", "rating")

# page -> the tool that answers it.
LISTING_TOOLS: dict[str, str] = {
    "events": "search_events",
    "experiences": "search_experiences",
    "group-buys": "search_group_buys",
    "rescue": "search_rescue_bags",
}

# The rule behind each chip of the bags page. A value with no rule would be
# accepted from the agent and filter nothing; the guard holds these complete.
DAY_OFFSETS: dict[str, int] = {"today": 0, "tomorrow": 1}
DIET_FIELDS: dict[str, str] = {"kosher": "kosher_verified", "vegan": "vegan_all"}

_WHEN = ("from_date", "to_date")

# page -> filter of the page -> the tool arguments that answer it.
LISTING_ARGS: dict[str, dict[str, tuple[str, ...]]] = {
    "events": {
        "city": ("city",),
        "category": ("category", "categories"),
        "when": _WHEN,
        "search": ("query",),
        "business": ("business",),
    },
    "experiences": {
        "city": ("city",),
        "category": ("category", "categories"),
        "when": _WHEN,
        "search": ("query",),
        "business": ("business",),
    },
    "group-buys": {
        "city": ("city",),
        "status": ("status",),
        "search": ("query",),
        "business": ("business",),
    },
    "rescue": {
        "city": ("city",),
        "day": ("day",),
        "pickup_hours": ("pickup_hours",),
        "diet": ("diet",),
        "bag_type": ("bag_type",),
        "sort": ("sort",),
        "search": ("query",),
        "business": ("business",),
    },
}

# (page, filter, value) an agent does not get, with why.
VALUES_NOT_EXPOSED: dict[tuple[str, str, str], str] = {
    ("rescue", "sort", "near"): "Needs the visitor's location; city covers place.",
}

# The public list route of each page, and what each of its query parameters
# is: a filter of the page, so the tables above answer it.
LIST_ROUTES: dict[str, str] = {
    "events": "/events",
    "experiences": "/experiences",
    "group-buys": "/group-buys",
    "rescue": "/rescue/offers",
}
ROUTE_PARAMS: dict[str, str] = {
    "city": "city",
    "category": "category",
    "from_date": "when",
    "to_date": "when",
    "status": "status",
    "producer_id": "business",
}
PARAMS_NOT_EXPOSED: dict[str, str] = {
    "lat": "An agent has a town, not coordinates; city covers place.",
    "lng": "Same as lat.",
}

BUSINESS_SCHEMA: dict[str, Any] = {
    "type": "string",
    "maxLength": 100,
    "description": "A business slug from search_businesses.",
}


def any_of(values: tuple[str, ...], what: str) -> dict[str, Any]:
    """A list argument over a fixed set of values."""
    return {
        "type": "array",
        "items": {"type": "string", "enum": list(values)},
        "uniqueItems": True,
        "maxItems": len(values),
        "description": what,
    }


def chosen(arguments: dict[str, Any], key: str, allowed: tuple[str, ...]) -> list[str]:
    """The values of a list argument (or of a one-value one); [] when not asked."""
    value = arguments.get(key)
    if value is None or value == "":
        return []
    values = value if isinstance(value, list) else [value]
    if not all(isinstance(v, str) and v in allowed for v in values):
        raise ToolInputError(f"{key} must be one of: {', '.join(allowed)}.")
    return list(dict.fromkeys(values))


def categories(arguments: dict[str, Any], allowed: tuple[str, ...]) -> list[str]:
    """Every kind asked for: `category` (one, the older argument) and
    `categories` (several, as the page's chips allow)."""
    both = chosen(arguments, "category", allowed)
    both += chosen(arguments, "categories", allowed)
    return list(dict.fromkeys(both))


def of_business(query: Query[Any], arguments: dict[str, Any]) -> Query[Any]:
    """Only one business's rows. `query` already joins Producer."""
    slug = _optional_text(arguments, "business")
    if not slug:
        return query
    return query.filter(func.lower(Producer.slug) == slug.lower())


def moved_to_day(
    data: dict[str, Any], start: date | None, end: date | None
) -> dict[str, Any] | None:
    """An experience as it happens between the two days (today onward): its
    first date in the range, the one-off's own or a recurring one's coming
    date, with that date's time. None when it does not happen then («by
    arrangement» has no day). The page's rule: rowsWhen (event-date-filter.js).
    """
    if data["by_arrangement"]:
        return None
    first = max(start or israel_today(), israel_today()).isoformat()
    last = end.isoformat() if end else "9999-12-31"
    own = (data["event_date"].isoformat(), str(data["event_time"] or ""))
    coming = [(str(s["date"]), str(s.get("time") or "")) for s in data["sessions"]]
    matched = sorted(at for at in [own, *coming] if first <= at[0] <= last)
    if not matched:
        return None
    day, hour = matched[0]
    return {
        **data,
        "event_date": date.fromisoformat(day),
        "event_time": time.fromisoformat(hour) if hour else None,
        "sessions": [s for s in data["sessions"] if str(s["date"]) >= day],
    }


def soonest_first(data: dict[str, Any]) -> tuple[bool, date, time]:
    """The order of the list, by the day and hour shown; «by arrangement» last,
    as on the page."""
    return data["by_arrangement"], data["event_date"], data["event_time"] or time.min


def _bag_type(row: dict[str, Any]) -> str | None:
    return RESCUE_BAG_TYPE_BY_CATEGORY.get(row["producer"].get("category_slug"))


def pickup_in_hours(
    start: datetime, end: datetime, key: str, now: datetime, days: set[date]
) -> bool:
    """The bag can still be collected at some moment inside the range: what is
    left of its window from `now` overlaps it, on one of `days` when any are
    asked for. The page's rule: pickupInHours (lib/rescue-filters.js); the cases
    both are held to: tests/fixtures/rescue_pickup_hours_cases.json."""
    since, until = RESCUE_PICKUP_HOURS[key]
    start = max(as_utc(start), as_utc(now))
    if start >= as_utc(end):
        return False
    first, last = israel_date(start), israel_date(end)
    opens, closes = israel_hhmm(start), israel_hhmm(end)
    # A window that crosses midnight is a part on each of its two days.
    parts = (
        [(first, opens, closes)]
        if first == last
        else [(first, opens, "24:00"), (last, "00:00", closes)]
    )
    return any(
        (not days or day in days) and a < (until or "24:00") and b > (since or "00:00")
        for day, a, b in parts
    )


def _searchable(text: str) -> str:
    """As the page compares text (normalizeBusinessText): no capitals, niqqud,
    quotes or punctuation."""
    folded = unicodedata.normalize("NFKC", text).lower()
    kept = (
        "" if ch in "׳״'’‘\"“”" or unicodedata.category(ch)[0] == "M" else ch
        for ch in folded
    )
    return " ".join("".join(ch if ch.isalnum() else " " for ch in kept).split())


def _bag_text(row: dict[str, Any]) -> str:
    """The fields the page's own search reads (lib/offer-search.js)."""
    business = row["producer"]
    parts = [
        row.get("item_name"),
        *(row.get("typical_items") or []),
        business.get("name"),
        business.get("location_city"),
        business.get("city"),
    ]
    return _searchable(" ".join(p for p in parts if p))


def _bag_words(text: str) -> list[list[str]]:
    kind = KIND_WORDS["rescue"]
    return [
        token_variants(word)
        for word in tokenize(_searchable(text))
        if word not in kind and strip_hebrew_prefix(word) not in kind
    ]


def filter_bags(
    rows: list[dict[str, Any]], arguments: dict[str, Any]
) -> list[dict[str, Any]]:
    """The bags the page would show for the same chips, search words and order:
    a kosher AND vegan choice needs both, two days, hours or types mean either."""
    days = chosen(arguments, "day", RESCUE_DAYS)
    hours = chosen(arguments, "pickup_hours", tuple(RESCUE_PICKUP_HOURS))
    diets = chosen(arguments, "diet", RESCUE_DIETS)
    types = chosen(arguments, "bag_type", RESCUE_BAG_TYPES)
    sort = (chosen(arguments, "sort", RESCUE_AGENT_SORTS) or ["time"])[0]
    words = _bag_words(_optional_text(arguments, "query") or "")
    slug = (_optional_text(arguments, "business") or "").lower()
    now = utc_now()
    today = israel_date(now)

    dates = {today + timedelta(days=DAY_OFFSETS[d]) for d in days}

    def keep(row: dict[str, Any]) -> bool:
        business = row["producer"]
        text = _bag_text(row) if words else ""
        return (
            (not days or row["date"] in dates)
            and (
                not hours
                or any(
                    pickup_in_hours(
                        row["pickup_start"], row["pickup_end"], h, now, dates
                    )
                    for h in hours
                )
            )
            and all(business[DIET_FIELDS[d]] is True for d in diets)
            and (not types or _bag_type(row) in types)
            and (not slug or (business.get("slug") or "").lower() == slug)
            and all(any(form in text for form in forms) for forms in words)
        )

    kept = [row for row in rows if keep(row)]
    # Stable sorts: a tie keeps the pickup-time order the list came in.
    if sort == "cheap":
        kept.sort(key=lambda r: r["price_agorot"])
    elif sort == "rating":
        kept.sort(key=lambda r: -(r["producer"].get("avg_rating") or 0))
    return kept
