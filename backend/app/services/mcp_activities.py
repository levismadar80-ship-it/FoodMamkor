"""
Module:   mcp_activities
Purpose:  The five read-only "what is on" tools of the public MCP server:
          upcoming events, experiences (workshops, tours), open group buys,
          today's rescue bags and published recipes. Each returns a small JSON-ready dict with page URLs.
Touches:  events, experiences, group_buys, rescue_offers, producer_recipes, producers
          (reads only).
Does NOT: speak the protocol (services/mcp_protocol.py), rate-limit or route
          (routers/mcp.py), or decide what is public. Every tool starts from
          the query the site's own public list uses, so it can never show
          more than the site: services/offer_supply.py public_event_feed_query,
          services/offer_supply.py listed_experiences_query,
          services/offer_supply.py group_buy_tab_query, services/rescue_reads.py
          public_offers, and public_recipes_query for recipes
          (routers/producer_recipes.py list_public_recipes).
Related:  services/mcp_directory.py (the business tools, shared helpers).
History:  MEH-2109 (creation, Sapir 03/12: «מאשרת את כל ההמלצות»; experiences
          added the same evening, «וגם חוויות צריך»).
"""

import re
from collections.abc import Collection
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Any

from sqlalchemy import func, or_
from sqlalchemy.orm import Query, Session, joinedload, selectinload

from app.market import MARKET  # MEH-4444
from app.models import Event, Producer
from app.models.models import ProducerLocation
from app.models.events import GroupBuy
from app.constants import (
    EVENT_CATEGORIES as SITE_EVENT_CATEGORIES,
    GROUP_BUY_LIVE_STATUSES,
)
from app.models.recipes import ProducerRecipe
from app.schemas.experiences import EXPERIENCE_CATEGORIES
from app.listing_filters import (
    PUBLIC_STATUS_TABS,
    RESCUE_BAG_TYPES,
    RESCUE_DAYS,
    RESCUE_DIETS,
    RESCUE_PICKUP_HOURS,
)
from app.services import mcp_apps, product_weekdays
from app.services.kashrut_claim_words import public_product_name
from app.services.capabilities import stopped_among
from app.services.mcp_listing_args import (
    BUSINESS_SCHEMA,
    RESCUE_AGENT_SORTS,
    any_of,
    categories,
    chosen,
    filter_bags,
    of_business,
    moved_to_day,
    soonest_first,
)
from app.services.offer_search import word_conditions
from app.services.offer_supply import (
    group_buy_tab_query,
    listed_experiences_query,
    public_event_feed_query,
    public_recipes_query,
)
from app.services.rescue_reads import (
    public_offers,
    rescue_bags_enabled,
    rescue_cities,
)
from app.services.group_buy_pickup_text import is_delivery_only
from app.services.listing_delivery_filters import _city_matches  # MEH-2602
from app.services.mcp_directory import (
    ToolInputError,
    _clip,
    _limit,
    _optional_text,
    _reject_unknown,
    site_url,
)
from app.services.mcp_paging import OFFSET_SCHEMA, next_offset, offset_of
from app.utils.clock import israel_iso, israel_today, utc_now
from app.utils.hebrew_search import sign_spellings
from app.utils.pasted_text import drop_invisible
from app.utils.sql import LIKE_ESCAPE, escape_like

# MEH-2109: all four hints explicit — ChatGPT app review requires readOnly,
# destructive and openWorld set on every tool (apps-sdk submission guidelines).
_READ_ONLY = {
    "readOnlyHint": True,
    "destructiveHint": False,
    "openWorldHint": False,
    "idempotentHint": True,
}
_QUERY = {"type": "string", "maxLength": 200}
_CITY = {
    "type": "string",
    "maxLength": 100,
    "description": "Hebrew city name, e.g. 'חיפה'.",
}
_LIMIT = {"type": "integer", "minimum": 1, "maximum": 20}
# MEH-2109 (14/12): read from the site's own list, never copied. A hand copy
# here would keep the old words after the site renamed a category, and the agent's
# category filter would then refuse the new word in silence.
EVENT_CATEGORIES = tuple(key for key, _label in SITE_EVENT_CATEGORIES)


def _schema(properties: dict[str, Any]) -> dict[str, Any]:
    return {"type": "object", "properties": properties, "additionalProperties": False}


def _like(text: str) -> str:
    return f"%{escape_like(text)}%"


def _text_match(text: str, *columns: Any) -> Any:
    patterns = [_like(spelling) for spelling in sign_spellings(text)]
    return or_(*[c.ilike(p, escape=LIKE_ESCAPE) for c in columns for p in patterns])


def _owner_link(
    name: str | None, slug: str | None, *, organizer: bool = False
) -> dict[str, Any]:
    path = f"organizers/{slug}" if organizer and slug else slug
    return {"name": name, "url": site_url(path) if path else None}


def _page(query: Query[Any], limit: int, offset: int) -> tuple[int, list[Any]]:
    return query.order_by(None).count(), query.offset(offset).limit(limit).all()


def _envelope(
    total: int, results: list[dict[str, Any]], more: str, offset: int = 0
) -> dict[str, Any]:
    return {
        "total": total,
        "returned": len(results),
        "next_offset": next_offset(offset, len(results), total),
        "results": results,
        "more_results_url": site_url(more),
    }


# ---------- events ----------


def _date_arg(arguments: dict[str, Any], key: str) -> date | None:
    value = _optional_text(arguments, key)
    if value is None:
        return None
    try:
        return date.fromisoformat(value)
    except ValueError as exc:
        raise ToolInputError(f"{key} must be a date as YYYY-MM-DD.") from exc


def _event_filters(query: Query[Event], arguments: dict[str, Any]) -> Query[Event]:
    text = _optional_text(arguments, "query")
    if text:
        columns = [
            Event.title,
            Event.category,
            Event.city,
            Event.location,
            Event.description,
            Producer.name,
        ]
        query = query.filter(*word_conditions("event", text, columns))
    city = _optional_text(arguments, "city")
    if city:
        query = query.filter(_city_matches(Event.city, city))
    kinds = categories(arguments, EVENT_CATEGORIES)
    if kinds:
        query = query.filter(Event.category.in_(kinds))
    query = of_business(query, arguments)
    start, end = _date_arg(arguments, "from_date"), _date_arg(arguments, "to_date")
    if start and start > israel_today():
        query = query.filter(Event.event_date >= start)
    if end:
        query = query.filter(Event.event_date <= end)
    return query


def _coord(value: Any) -> float | None:
    return round(float(value), 5) if value is not None else None


_PHONE_NON_DIGITS = re.compile(r"[^0-9]")
_MARKET_NATIONAL = re.compile(r"[2-9][0-9]{7,8}")
_WHATSAPP_NATIONAL = re.compile(r"[5-9][0-9]{8}")


def _is_public_whatsapp_phone(phone: str, digits: str) -> bool:
    """Match RegistrationCta's phone.js display rule, not the write validator.

    A stored stray plus before a local number is still local; digits after
    an extension marker count toward the displayed action.
    """
    text = drop_invisible(phone).strip()
    code = MARKET.phone_country_code
    international = f"00{code}"
    if digits.startswith(international):
        national = digits[len(international) :].removeprefix("0")
    elif text.startswith(("+", "(+")):
        if digits.startswith(code):
            national = digits[len(code) :].removeprefix("0")
        elif digits.startswith("0"):
            national = digits[1:]
        else:
            return False
    else:
        rest = digits[len(code) :].removeprefix("0") if digits.startswith(code) else ""
        national = (
            rest if _MARKET_NATIONAL.fullmatch(rest) else digits.removeprefix("0")
        )
    return _WHATSAPP_NATIONAL.fullmatch(national) is not None


def _sign_up(
    method: str | None,
    url: str | None,
    phone: str | None = None,
    *,
    is_full: bool,
    closed: bool | None = False,
) -> dict[str, Any]:
    """The configured method and the actionable public signup contact, if any.
    `closed`: the page says «ההרשמה סגורה» (MEH-3180)."""
    if closed:
        return {"method": "closed", "url": None, "phone": None}
    method = method or "site_form"
    contact = None
    # Match RegistrationCta: full off-site items have no signup phone. A full
    # workshop can offer a distinct waitlist, not a phone signup.
    if not is_full and method in ("whatsapp", "phone") and phone:
        digits = _PHONE_NON_DIGITS.sub("", phone)
        if method == "whatsapp" and _is_public_whatsapp_phone(phone, digits):
            contact = phone
        elif len(digits) >= 9:
            method, contact = "phone", phone

    return {
        "method": method,
        # A full off-site item shows "full" on the page, not its link.
        "url": (url or None) if method == "external_url" and not is_full else None,
        "phone": contact,
    }


def _event_row(ev: Any) -> dict[str, Any]:
    return {
        "title": ev.title,
        "url": site_url(f"events/{ev.id}"),
        "date": ev.event_date.isoformat(),
        "start_time": ev.event_time.isoformat() if ev.event_time else None,
        "end_time": ev.end_time.isoformat() if ev.end_time else None,
        "city": ev.city,
        "place": ev.location,
        # The fullscreen map's pin: the event's own point, as its page shows.
        "lat": _coord(ev.lat),
        "lng": _coord(ev.lng),
        "category": ev.category,
        # MEH-4423: «מחיר בפנייה» is no price, never 0 (= free).
        "price_ils": None if ev.price_on_request else ev.price,
        "price_on_request": bool(ev.price_on_request),
        "spots_left": ev.spots_left,
        # MEH-2109 (14/12): how to sign up, as the event page offers it.
        "sign_up": _sign_up(
            ev.registration_method,
            ev.registration_url,
            ev.producer_phone,
            is_full=ev.max_participants is not None and ev.spots_left == 0,
            closed=ev.signup_closed,
        ),
        "description": _clip(ev.description, 300),
        "business": _owner_link(
            ev.producer_name, ev.owner_slug, organizer=ev.owner_kind == "organizer"
        ),
    }


def search_events(db: Session, arguments: dict[str, Any]) -> dict[str, Any]:
    """Upcoming public events (markets, picking days, tastings), soonest first."""
    from app.services.event_views import _serialize_many

    _reject_unknown(
        arguments,
        frozenset(
            {
                "query",
                "city",
                "category",
                "categories",
                "from_date",
                "to_date",
                "business",
                "limit",
                "offset",
            }
        ),
    )
    limit = _limit(arguments)
    offset = offset_of(arguments)
    query = _event_filters(public_event_feed_query(db), arguments)
    total, rows = _page(
        query.options(joinedload(Event.producer)).order_by(
            Event.event_date.asc(), Event.event_time.asc(), Event.id
        ),
        limit,
        offset,
    )
    return _envelope(
        total,
        [_event_row(e) for e in _serialize_many(db, rows)],
        "events",
        offset,
    )


# ---------- experiences ----------


def _experience_row(data: dict[str, Any]) -> dict[str, Any]:
    host = data["host"] or {}
    by_arrangement = data["by_arrangement"]
    # A recurring one stays listed after its FIRST occasion (event_date): «when»
    # is its next coming date. None known = the schedule line says when.
    coming = moved_to_day(data, None, None)
    return {
        "title": data["title"],
        "url": site_url(f"experiences/{data['id']}"),
        "category": data["category"],
        "date": coming["event_date"].isoformat() if coming else None,
        "start_time": (
            (coming or data)["event_time"].isoformat()
            if (coming or data)["event_time"] and not by_arrangement
            else None
        ),
        "duration_minutes": data["duration_minutes"],
        "by_arrangement": by_arrangement,
        "recurring_schedule": data["recurring_schedule"]
        if data["is_recurring"]
        else None,
        "upcoming_dates": [s.get("date") for s in data["sessions"]][:6],
        "city": data["city"],
        "price_per_person_ils": _amount(data["price_per_person"]),
        "price_on_request": bool(data.get("price_on_request")),  # MEH-4423
        "spots_left": data["spots_left"],
        # MEH-2109 (14/12): what the experience page shows beside the price.
        "min_participants": data["min_participants"],
        "place_kind": data["location_type"],
        "sign_up": _sign_up(
            data["registration_method"],
            data["registration_url"],
            host.get("producer_phone"),
            is_full=data["max_participants"] is not None and data["spots_left"] == 0,
            closed=data["signup_closed"],
        ),
        # MEH-3898: a course's meetings, soonest first; [] = not a course.
        "course_meetings": [
            {"date": str(m["date"]), "time": str(m["time"])}
            for m in data["course_meetings"]
        ],
        "description": _clip(data["description"], 300),
        "business": _owner_link(host.get("producer_name"), host.get("producer_slug")),
    }


def search_experiences(db: Session, arguments: dict[str, Any]) -> dict[str, Any]:
    """Experiences hosted by businesses (workshops, food tours, tastings):
    upcoming or recurring ones, dated first."""
    from app.models import Experience
    from app.services.experience_views import _serialize_list
    from app.services.registration_waitlist import paid_stopped_among
    from app.services.registrations import registered_counts

    _reject_unknown(
        arguments,
        frozenset(
            {
                "query",
                "city",
                "category",
                "categories",
                "from_date",
                "to_date",
                "business",
                "limit",
                "offset",
            }
        ),
    )
    limit = _limit(arguments)
    offset = offset_of(arguments)
    query = listed_experiences_query(db)
    text = _optional_text(arguments, "query")
    if text:
        columns = [
            Experience.title,
            Experience.category,
            Experience.city,
            Experience.description,
            Producer.name,
        ]
        query = query.filter(*word_conditions("experience", text, columns))
    city = _optional_text(arguments, "city")
    if city:
        query = query.filter(_city_matches(Experience.city, city))
    kinds = categories(arguments, tuple(sorted(EXPERIENCE_CATEGORIES)))
    if kinds:
        query = query.filter(Experience.category.in_(kinds))
    query = of_business(query, arguments).order_by(
        Experience.by_arrangement.asc(), Experience.event_date.asc(), Experience.id
    )
    first, last = _date_arg(arguments, "from_date"), _date_arg(arguments, "to_date")
    # A recurring one's coming dates are a JSON list, so days and order are read
    # from the rows. The page loads every listed experience too.
    rows: list[Any] = query.all()
    ids: list[Any] = [ex.id for ex in rows]
    counts = registered_counts(db, experience_ids=ids)
    closed = paid_stopped_among(db, rows)
    data = [
        {**_serialize_list(ex, counts.get(ex.id, 0)), "signup_closed": ex.id in closed}
        for ex in rows
    ]
    if first or last:
        moved = (moved_to_day(d, first, last) for d in data)
        data = [d for d in moved if d]
    else:
        data = [moved_to_day(d, None, None) or d for d in data]
    data.sort(key=soonest_first)
    total, data = len(data), data[offset : offset + limit]
    results = [_experience_row(d) for d in data]
    return _envelope(total, results, "experiences", offset)


# ---------- group buys ----------


def _amount(value: Any) -> float | None:
    return float(value) if value is not None else None


def _group_buy_row(gb: Any, stopped: Collection[Any]) -> dict[str, Any]:
    from app.services.group_buy_views import _enrich

    data = _enrich(gb)
    # A funded one takes joins until its deadline; a fulfilled one is done.
    closed = (
        gb.status not in GROUP_BUY_LIVE_STATUSES
        or gb.deadline < utc_now()
        or gb.producer_id in stopped  # MEH-3180: as group_buy_views.close_stopped
    )
    return {
        "title": gb.title,
        "status": gb.status,
        "url": site_url(f"group-buys/{gb.id}"),
        "product": gb.product_name,
        "unit": gb.unit,
        "price_per_unit": {
            "regular": _amount(gb.price_per_unit_regular),
            # MEH-4416: the price now (tiers / frozen), not the base group price.
            "group": _amount(data["current_unit_price"]),
            # Set only once the buy closes at a final price.
            "final": _amount(data["final_price_per_unit"]),
            "currency": MARKET.currency,
        },
        # MEH-4439: a lower price for one order of at least min_units, or None.
        "bulk_price": {
            "min_units": data["bulk_min_units"],
            "per_unit": _amount(data["bulk_price_per_unit"]),
        }
        if data.get("bulk_min_units")
        else None,
        # MEH-4416: price by units committed, and what the next step needs.
        "price_tiers": [
            {"min_units": t["min_units"], "price": _amount(t["price"])}
            for t in data["price_tiers"] or []
        ]
        or None,
        "next_tier": {
            "units_needed": data["next_tier"]["units_needed"],
            "price": _amount(data["next_tier"]["price"]),
        }
        if data.get("next_tier")
        else None,
        "participants": {
            # MEH-4802: everyone in the group, and how many of them joined
            # off the site.
            "joined": data["commits_count"] + data["outside_participants"],
            "joined_outside_site": data["outside_participants"] or None,
            "needed": gb.min_participants,
        },
        "units_left": data["units_left"],
        "joins_closed": data["joins_closed"] or closed,
        "deadline": _israel_iso(gb.deadline),
        "city": gb.city,
        "description": _clip(gb.description, 300),
        # MEH-2109 (14/12): what the group buy's page says about getting it.
        "allergens": data["allergens"],
        "pickup": _group_buy_pickup(data),
        "delivery_note": _clip(data["delivery_note"], 300),
        "fulfillment_note": _clip(data["fulfillment_note"], 300),
        "business": _owner_link(
            data["producer_name"], gb.producer.slug if gb.producer else None
        ),
    }


def _group_buy_pickup(data: dict[str, Any]) -> dict[str, Any] | None:
    """The pickup branch as public as the page makes it (location_out already
    drops the street of an approximate branch), its window and note; None for
    a buy with none of them (delivery only)."""
    # A delivery-only buy (the same test as the page and the reminders) shows no
    # pickup branch and no pickup window, even if one was saved.
    if is_delivery_only(
        data["pickup_note"], data["delivery_note"], data["fulfillment_note"]
    ):
        return None
    place = data["pickup_location"] or {}
    pickup = {
        "place": place.get("label"),
        "city": place.get("city"),
        "address": place.get("address"),
        "start": _israel_iso(data["pickup_starts_at"]),
        "end": _israel_iso(data["pickup_ends_at"]),
        "note": _clip(data["pickup_note"], 300),
    }
    return pickup if any(v is not None for v in pickup.values()) else None


def search_group_buys(db: Session, arguments: dict[str, Any]) -> dict[str, Any]:
    """Open group buys of live businesses, nearest deadline first."""
    _reject_unknown(
        arguments,
        frozenset({"query", "city", "status", "business", "limit", "offset"}),
    )
    limit = _limit(arguments)
    offset = offset_of(arguments)
    status = (chosen(arguments, "status", PUBLIC_STATUS_TABS) or ["open"])[0]
    query = group_buy_tab_query(db, status, _optional_text(arguments, "city"))
    text = _optional_text(arguments, "query")
    if text:
        columns = [
            GroupBuy.title,
            GroupBuy.product_name,
            GroupBuy.city,
            GroupBuy.description,
            Producer.name,
            ProducerLocation.city,
        ]
        query = query.outerjoin(GroupBuy.pickup_location).filter(
            *word_conditions("group_buy", text, columns)
        )
    query = of_business(query, arguments)
    total, rows = _page(
        query.options(
            selectinload(GroupBuy.commits),
            selectinload(GroupBuy.producer),
            selectinload(GroupBuy.pickup_location),
        ).order_by(GroupBuy.deadline.asc(), GroupBuy.id),
        limit,
        offset,
    )
    stopped = stopped_among(db, [gb.producer_id for gb in rows])
    results = [_group_buy_row(gb, stopped) for gb in rows]
    return _envelope(total, results, "group-buys", offset)


# ---------- rescue bags ----------


def _israel_iso(value: datetime | None) -> str | None:
    """A stored naive-UTC instant as Israel time with its offset."""
    return israel_iso(value)


def _bag_row(row: dict[str, Any]) -> dict[str, Any]:
    biz = row["producer"]
    value = None
    if row["value_min_agorot"] is not None:
        value = {
            "min": row["value_min_agorot"] / 100,
            "max": (row["value_max_agorot"] or row["value_min_agorot"]) / 100,
            "currency": MARKET.currency,
        }
    return {
        "url": site_url(f"rescue/{row['id']}"),
        "date": row["date"].isoformat(),
        "price": {"amount": row["price_agorot"] / 100, "currency": MARKET.currency},
        "worth": value,
        "bags_left": row["qty_left"],
        "pickup": {
            "start": _israel_iso(row["pickup_start"]),
            "end": _israel_iso(row["pickup_end"]),
            "city": biz["location_city"],
            "address": biz["location_address"],
        },
        # The pickup pin: exact points only, as on the bag's own page.
        "lat": _coord(row.get("lat")),
        "lng": _coord(row.get("lng")),
        "typical_items": row["typical_items"],
        "allergens": row["allergens"] or ([] if row["no_allergens"] else None),
        "may_contain": row["may_contain"],
        "gluten_detail": row["gluten_detail"],
        "nuts_detail": row["nuts_detail"],
        # MEH-2109 (14/12): as the bag's page shows them. A single item (MEH-4421)
        # has a name; a surprise bag has typical_items instead.
        "item": {
            "name": row["item_name"],
            "description": _clip(row["item_description"], 300),
        }
        if row["item_name"]
        else None,
        "why_left": row["reason"],
        "cancel_until": _israel_iso(row["cancel_until"]),
        "business": _owner_link(biz["name"], biz["slug"]),
    }


def search_rescue_bags(db: Session, arguments: dict[str, Any]) -> dict[str, Any]:
    """Surprise bags of surplus food for today and tomorrow that still have
    stock, earliest pickup first."""
    _reject_unknown(
        arguments,
        frozenset(
            {
                "query",
                "city",
                "day",
                "pickup_hours",
                "diet",
                "bag_type",
                "sort",
                "business",
                "limit",
                "offset",
            }
        ),
    )
    limit = _limit(arguments)
    offset = offset_of(arguments)
    city = _optional_text(arguments, "city")
    if not rescue_bags_enabled():
        return {**_envelope(0, [], "rescue"), "available": False}
    # public_offers builds every bag of today and tomorrow in the pilot towns
    # and is sliced here. Bounded by the pilot (one live bag per location and
    # day), and it keeps the list's own rules in one place rather than a copy.
    rows = public_offers(
        db, today=israel_today(), pilot=rescue_cities(), city=city, lat=None, lng=None
    )
    rows = filter_bags(rows, arguments)
    results = [_bag_row(r) for r in rows[offset : offset + limit]]
    return {**_envelope(len(rows), results, "rescue", offset), "available": True}


# ---------- recipes ----------


def _recipe_row(recipe: Any) -> dict[str, Any]:
    slug = recipe.producer.slug
    times = [t for t in (recipe.prep_time_min, recipe.cook_time_min) if t]
    return {
        "title": recipe.title,
        "url": site_url(f"{slug}/recipes/{recipe.id}") if slug else None,
        "description": _clip(recipe.description, 300),
        "ingredients": _clip(recipe.ingredients),
        "prep_time_min": recipe.prep_time_min,
        "cook_time_min": recipe.cook_time_min,
        "total_time_min": sum(times) if times else None,
        "servings": recipe.servings,
        # MEH-2109 (14/12): the method, as the recipe page shows it.
        "instructions": _clip(recipe.instructions, 1500),
        # The products the recipe page links to, as it filters them: the
        # business's public products only (no draft, none an admin hid).
        "products": [
            public_product_name(p)  # MEH-2572
            for p in recipe.products or []
            if not p.is_draft
            and p.hidden_by_admin_at is None
            and not product_weekdays.season_is_over(p)
        ],
        "business": _owner_link(recipe.producer.name, slug),
    }


def search_recipes(db: Session, arguments: dict[str, Any]) -> dict[str, Any]:
    """Published recipes by the businesses, newest first."""
    _reject_unknown(arguments, frozenset({"query", "business", "limit", "offset"}))
    limit = _limit(arguments)
    offset = offset_of(arguments)
    # The recipe page is /<slug>/recipes/<id>: no slug, no page.
    query = public_recipes_query(db).filter(Producer.slug.isnot(None))
    text = _optional_text(arguments, "query")
    if text:
        query = query.filter(
            _text_match(
                text,
                ProducerRecipe.title,
                ProducerRecipe.description,
                ProducerRecipe.ingredients,
            )
        )
    business = _optional_text(arguments, "business")
    if business:
        query = query.filter(func.lower(Producer.slug) == business.lower())
    total, rows = _page(
        query.options(
            joinedload(ProducerRecipe.producer),
            selectinload(ProducerRecipe.products),
        ).order_by(ProducerRecipe.created_at.desc(), ProducerRecipe.id),
        limit,
        offset,
    )
    return _envelope(total, [_recipe_row(r) for r in rows], "producers", offset)


# ---------- tool schemas ----------

_FROM_DATE = {
    "type": "string",
    "format": "date",
    "maxLength": 10,
    "description": "YYYY-MM-DD; default today.",
}
_TO_DATE = {
    "type": "string",
    "format": "date",
    "maxLength": 10,
    "description": "YYYY-MM-DD, inclusive.",
}

TOOLS: list[dict[str, Any]] = [
    {
        "name": "search_events",
        "title": "Search upcoming events",
        "description": (
            "Upcoming public events of local food businesses in Israel: "
            "farmers markets, picking days, tastings. Soonest first, at most "
            "20, each with its page URL. Text is Hebrew."
        ),
        "inputSchema": _schema(
            {
                "query": {
                    **_QUERY,
                    "description": "Free text over title, description, place and business, e.g. 'תותים'.",
                },
                "city": _CITY,
                "category": {"type": "string", "enum": list(EVENT_CATEGORIES)},
                "categories": any_of(EVENT_CATEGORIES, "Any of several kinds."),
                "from_date": _FROM_DATE,
                "to_date": _TO_DATE,
                "business": BUSINESS_SCHEMA,
                "limit": _LIMIT,
                "offset": OFFSET_SCHEMA,
            }
        ),
        "annotations": _READ_ONLY,
        "_meta": mcp_apps.TOOL_META,  # MEH-4607: drawn as cards
    },
    {
        "name": "search_experiences",
        "title": "Search experiences",
        "description": (
            "Experiences hosted by local food businesses: cooking workshops, "
            "food tours, farm days, tastings. Upcoming or recurring, at most "
            "20, each with its page URL. Text is Hebrew."
        ),
        "inputSchema": _schema(
            {
                "query": {
                    **_QUERY,
                    "description": "Free text over title, description and business, e.g. 'פסטה'.",
                },
                "city": _CITY,
                "category": {"type": "string", "enum": sorted(EXPERIENCE_CATEGORIES)},
                "categories": any_of(
                    tuple(sorted(EXPERIENCE_CATEGORIES)), "Any of several kinds."
                ),
                "from_date": {
                    **_FROM_DATE,
                    "description": "YYYY-MM-DD. With from_date or to_date, "
                    "by-arrangement experiences are left out.",
                },
                "to_date": _TO_DATE,
                "business": BUSINESS_SCHEMA,
                "limit": _LIMIT,
                "offset": OFFSET_SCHEMA,
            }
        ),
        "annotations": _READ_ONLY,
        "_meta": mcp_apps.TOOL_META,  # MEH-4607: drawn as cards
    },
    {
        "name": "search_group_buys",
        "title": "Search group buys",
        "description": (
            "Group buys: neighbours join together to buy from a local business "
            "at a group price, once enough people join before the deadline. "
            "Open ones unless status says otherwise. Nearest deadline first, "
            "at most 20, each with its page URL."
        ),
        "inputSchema": _schema(
            {
                "query": {
                    **_QUERY,
                    "description": "Free text over title, product and business, e.g. 'שמן זית'.",
                },
                "city": _CITY,
                "status": {
                    "type": "string",
                    "enum": list(PUBLIC_STATUS_TABS),
                    "description": "open (default, taking joins), funded (reached "
                    "the minimum, may still take joins) or fulfilled (done).",
                },
                "business": BUSINESS_SCHEMA,
                "limit": _LIMIT,
                "offset": OFFSET_SCHEMA,
            }
        ),
        "annotations": _READ_ONLY,
        "_meta": mcp_apps.TOOL_META,  # MEH-4607: drawn as cards
    },
    {
        "name": "search_rescue_bags",
        "title": "Search rescue bags",
        "description": (
            "Surprise bags of a business's surplus food at a reduced price, "
            "reserved on the site and collected at a set time today or "
            "tomorrow. Only bags that still have stock. available=false means "
            "the feature is not running."
        ),
        "inputSchema": _schema(
            {
                "query": {
                    **_QUERY,
                    "description": "Free text over the item, what is usually "
                    "inside, business and town.",
                },
                "city": {**_CITY, "description": "The pickup town in Hebrew."},
                "day": {
                    "type": "string",
                    "enum": list(RESCUE_DAYS),
                    "description": "Pickup day; both days by default.",
                },
                "pickup_hours": any_of(
                    tuple(RESCUE_PICKUP_HOURS),
                    "Any of these hours, Israel time: bags that can still "
                    "be collected at some point inside one of them.",
                ),
                "diet": any_of(
                    RESCUE_DIETS,
                    "Both must hold when both are given. kosher: a checked "
                    "certificate; vegan: the business's whole range is vegan.",
                ),
                "bag_type": any_of(
                    RESCUE_BAG_TYPES,
                    "Any of these, by the business's main category: cooked "
                    "meals, baked goods, deli, fruit and vegetables.",
                ),
                "sort": {
                    "type": "string",
                    "enum": list(RESCUE_AGENT_SORTS),
                    "description": "time (default, earliest pickup), cheap or rating.",
                },
                "business": BUSINESS_SCHEMA,
                "limit": _LIMIT,
                "offset": OFFSET_SCHEMA,
            }
        ),
        "annotations": _READ_ONLY,
        "_meta": mcp_apps.TOOL_META,  # MEH-4607: drawn as cards
    },
    {
        "name": "search_recipes",
        "title": "Search recipes",
        "description": (
            "Recipes published by the businesses, usually with their own "
            "products. Newest first, at most 20, each with its page URL."
        ),
        "inputSchema": _schema(
            {
                "query": {
                    **_QUERY,
                    "description": "Free text over title, description and ingredients.",
                },
                "business": BUSINESS_SCHEMA,
                "limit": _LIMIT,
                "offset": OFFSET_SCHEMA,
            }
        ),
        "annotations": _READ_ONLY,
    },
]

HANDLERS = {
    "search_events": search_events,
    "search_experiences": search_experiences,
    "search_group_buys": search_group_buys,
    "search_rescue_bags": search_rescue_bags,
    "search_recipes": search_recipes,
}


# ---------- what the agent gets of each site schema (MEH-2109, 14/12) ----------
# For each tool above: which field of the site's own public schema the agent
# is given, which it is not and why, and which are still undecided. A field
# added to the site must land in one of the three before
# tests/test_meh2109_mcp_activity_parity.py goes green, so the agent never
# falls behind the page without someone choosing it. The business tools keep
# the same lists in services/mcp_business_out.py.


@dataclass(frozen=True)
class ToolFields:
    """One tool against one site schema.

    shown: site field -> the key of the agent's row that carries it (a dotted
    path for a nested key). not_shown: site field -> why the agent goes
    without it. undecided: fields that existed on 14/12/2026 and nobody has
    chosen for yet. It only shrinks: a new site field goes in shown or
    not_shown, never here.
    """

    tool: str
    schema: str  # "module:Class" of the site's public response model
    shown: dict[str, str]
    not_shown: dict[str, str]
    undecided: frozenset[str] = field(default_factory=frozenset)


_ROW_TIME = "Row time, not a fact for the user."
_PICTURE = "A picture; the page URL shows it, the tool returns text."
_FILTERED = (
    "Only rows the public page lists are returned, so it is always the same value."
)

ACTIVITY_FIELDS: tuple[ToolFields, ...] = (
    ToolFields(
        tool="search_events",
        schema="app.schemas.schemas:EventOut",
        shown={
            "id": "url",
            "title": "title",
            "event_date": "date",
            "event_time": "start_time",
            "end_time": "end_time",
            "city": "city",
            "location": "place",
            "lat": "lat",
            "lng": "lng",
            "category": "category",
            "price": "price_ils",
            "price_on_request": "price_on_request",
            "spots_left": "spots_left",
            "registration_method": "sign_up.method",
            "signup_closed": "sign_up.method",
            "registration_url": "sign_up.url",
            "producer_phone": "sign_up.phone",
            "description": "description",
            "producer_name": "business.name",
            "owner_slug": "business.url",
            "owner_kind": "business.url",
        },
        not_shown={
            "created_at": _ROW_TIME,
            "image_url": _PICTURE,
            "owner_image_url": _PICTURE,
            "is_active": _FILTERED,
            "producer_id": "An internal id; business.url names the business.",
            "max_participants": "spots_left already says how many places are left.",
            "registered_count": "spots_left already says how many places are left.",
            "participants_count": "spots_left already says how many places are left.",
        },
    ),
    ToolFields(
        tool="search_experiences",
        schema="app.schemas.experiences:ExperienceListOut",
        shown={
            "id": "url",
            "title": "title",
            "category": "category",
            "event_date": "date",
            "event_time": "start_time",
            "duration_minutes": "duration_minutes",
            "by_arrangement": "by_arrangement",
            "is_recurring": "recurring_schedule",
            "recurring_schedule": "recurring_schedule",
            "sessions": "upcoming_dates",
            "city": "city",
            "price_per_person": "price_per_person_ils",
            "price_on_request": "price_on_request",
            "spots_left": "spots_left",
            "min_participants": "min_participants",
            "location_type": "place_kind",
            "registration_method": "sign_up.method",
            "registration_url": "sign_up.url",
            "course_meetings": "course_meetings",
            "description": "description",
            "host": "business.name",
        },
        not_shown={
            "created_at": _ROW_TIME,
            "image_url": _PICTURE,
            "owner_image_url": _PICTURE,
            "status": _FILTERED,
            "max_participants": "spots_left already says how many places are left.",
            "registered_count": "spots_left already says how many places are left.",
            "participants_count": "spots_left already says how many places are left.",
        },
    ),
    ToolFields(
        tool="search_group_buys",
        schema="app.schemas.schemas:GroupBuyOut",
        shown={
            "id": "url",
            "title": "title",
            "product_name": "product",
            "unit": "unit",
            "price_per_unit_regular": "price_per_unit.regular",
            "current_unit_price": "price_per_unit.group",
            "bulk_min_units": "bulk_price.min_units",
            "bulk_price_per_unit": "bulk_price.per_unit",
            "price_tiers": "price_tiers",
            "next_tier": "next_tier",
            "commits_count": "participants.joined",
            "outside_participants": "participants.joined_outside_site",
            "min_participants": "participants.needed",
            "units_left": "units_left",
            "joins_closed": "joins_closed",
            "deadline": "deadline",
            "city": "city",
            "description": "description",
            "allergens": "allergens",
            "pickup_location": "pickup.place",
            "pickup_starts_at": "pickup.start",
            "pickup_ends_at": "pickup.end",
            "pickup_note": "pickup.note",
            "delivery_note": "delivery_note",
            "fulfillment_note": "fulfillment_note",
            "producer_name": "business.name",
            "status": "status",
            "final_price_per_unit": "price_per_unit.final",
        },
        not_shown={
            "created_at": _ROW_TIME,
            "producer_id": "An internal id; business.url names the business.",
            "producer_image_url": _PICTURE,
            "price_per_unit_group": "The base group price; price_per_unit.group is the price now (MEH-4416).",
            "max_units": "units_left already says how many units can still be joined.",
            "outside_units": "units_left already says how many units can still be joined.",
            "units_total": "units_left already says how many units can still be joined.",
            "max_participants": "participants.needed and units_left say what a buyer needs to know.",
            "payment_open": "Whether the page shows the payment link; the tool gives no payment link, paying happens on the page.",
        },
    ),
    ToolFields(
        tool="search_rescue_bags",
        schema="app.schemas.rescue:RescueOfferPublicOut",
        shown={
            "id": "url",
            "date": "date",
            "price_agorot": "price.amount",
            "value_min_agorot": "worth.min",
            "value_max_agorot": "worth.max",
            "qty_left": "bags_left",
            "pickup_start": "pickup.start",
            "pickup_end": "pickup.end",
            "typical_items": "typical_items",
            "allergens": "allergens",
            "no_allergens": "allergens",
            "may_contain": "may_contain",
            "gluten_detail": "gluten_detail",
            "nuts_detail": "nuts_detail",
            "item_name": "item.name",
            "item_description": "item.description",
            "reason": "why_left",
            "cancel_until": "cancel_until",
            "producer": "business.name",
        },
        not_shown={
            "distance_km": "The tool takes no location, so the site would send null.",
            "qty_total": "bags_left already says how many bags are left.",
            "item_image_url": _PICTURE,
        },
    ),
    ToolFields(
        tool="search_recipes",
        schema="app.routers.producer_recipes:ProducerRecipeOut",
        shown={
            "id": "url",
            "title": "title",
            "description": "description",
            "ingredients": "ingredients",
            "prep_time_min": "prep_time_min",
            "cook_time_min": "cook_time_min",
            "servings": "servings",
            "instructions": "instructions",
            "product_ids": "products",
            "producer_id": "business.name",
        },
        not_shown={
            "created_at": _ROW_TIME,
            "updated_at": _ROW_TIME,
            "image_url": _PICTURE,
            "published": _FILTERED,
            "moderation_status": _FILTERED,
            "moderation_notes": "The reviewer's note to the owner, not for the public.",
        },
    ),
)
