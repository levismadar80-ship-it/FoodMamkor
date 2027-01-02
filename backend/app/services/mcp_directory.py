"""
Module:   mcp_directory
Purpose:  The three read-only tools of the public MCP server: search the
          approved businesses, read one business, list the categories. Each
          returns a small JSON-ready dict with the canonical page URL.
Touches:  producers, categories (reads only, through the catalog services).
          A search is logged like any catalog search (producer_listing).
Does NOT: speak the protocol (services/mcp_protocol.py), rate-limit or route
          (routers/mcp.py), or write anything.
Related:  services/producer_listing.py:126 (is_business — the one "live
          business" rule) · services/producer_detail.py:59 (slug lookup).
History:  MEH-2109 (creation).
"""

from datetime import datetime, timezone
from typing import Any, cast
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.market import MARKET  # MEH-4444
from app.services import agent_usage  # MEH-4610
from app.services.mcp_paging import cursor_of, next_cursor, next_offset, offset_of
from app.config import settings
from app.data.regions import REGION_WORDS, REGIONS, region_cities
from app.models import Category
from app.schemas.schemas import DELIVERY_DAYS, ProducerListOut
from app.services.producer_detail import detail_payload, producer_by_slug_or_raise
from app.services.producer_queries import SORT_DAILY
from app.services.producer_images import first_image
from app.services.image_mirror import r2_image_url  # MEH-4190
from app.services.mcp_business_out import (
    delivery_extra,
    detail_extra,
    price_span,
    product_extra,
    sale_by_size,
    summary_extra,
)
from app.services.mcp_search_args import ARG_SCHEMAS, BASE_ARG_AXES
from app.services.mcp_search_args import parse as parse_search_args
from app.services.review_conflicts import shown_rating
from app.services.search_service import SearchFilters, search_result  # MEH-4366
from app.services.kashrut_status import kashrut_current  # MEH-4476
from app.utils.money import AGOROT_PER_SHEKEL

SEARCH_DEFAULT_LIMIT = 10
SEARCH_MAX_LIMIT = 20
QUERY_MAX_CHARS = 200
TEXT_MAX_CHARS = 600
PRODUCTS_MAX = 30


class ToolInputError(ValueError):
    """A tool argument the caller can fix. Its text goes back to the agent."""


def site_url(path: str = "") -> str:
    """Absolute URL on the public site (FRONTEND_URL is required in prod)."""
    return f"{settings.frontend_url.rstrip('/')}/{path.lstrip('/')}"


def _clip(text: str | None, limit: int = TEXT_MAX_CHARS) -> str | None:
    if not text:
        return None
    text = text.strip()
    if len(text) <= limit:
        return text
    cut = text[: limit - 1]
    # MEH-4607: end at the last space, never inside a word (a card showed
    # «...במרעה פת…»). One very long word has no space to end at.
    space = max(cut.rfind(c) for c in " \n\t")
    if space > limit // 2:
        cut = cut[:space]
    return cut.rstrip() + "…"


def _kashrut_answer(certified: bool, none_said: bool) -> str:
    if certified:
        return "yes"
    return "no" if none_said else "unknown"


def _summary(card: ProducerListOut) -> dict[str, Any]:
    """The fields an agent needs to pick a business and send the user to it."""
    certified = kashrut_current(card.kashrut_verified_at, card.kashrut_expires_at)
    return {
        "name": card.name,
        "slug": card.slug,
        # A row without a slug still has its /producer/<id> page.
        "url": site_url(card.slug or f"producer/{card.id}"),
        "city": card.city,
        "description": _clip(card.short_description or card.description, 300),
        "categories": [c.name for c in card.categories],
        # MEH-4476: an expired certificate is not on file any more.
        "kosher_certificates": list(card.kashrut_badges) if certified else [],
        # MEH-4476: yes = a verified certificate; no = the owner said she has
        # none; unknown = she never said. Never guess kashrut from anything else.
        "kashrut_certificate": _kashrut_answer(certified, card.no_kashrut_certificate),
        "delivers": card.delivers,
        "offers_pickup": card.offers_pickup,
        # MEH-4475: hours or order hours on Saturday; False also = no hours given.
        "open_saturday": card.open_saturday,
        # A walk-in store with opening hours — not ordering on the site.
        # 08/12: the name says it; sells_on_site stays for connected clients.
        "walk_in_store": card.sells_on_site,
        "sells_on_site": card.sells_on_site,
        # 08/12: the order sheet's own answer, set on every row by search() ->
        # build_producers_query (_attach_site_orders); get_order_menu has the menu.
        "takes_orders": card.takes_site_orders,
        "rating": shown_rating(card.avg_rating) if card.reviews_count else None,
        "reviews_count": card.reviews_count,
        "verification": card.verification_tier,
        # MEH-2109: the MCP Apps card's thumbnail (services/mcp_apps.py).
        # MEH-4190: our R2 copy (4:3, 640 wide), not the Cloudinary original.
        "image": r2_image_url(first_image(card.images) or card.logo_url, "4x3", 640),
        # The fullscreen map's pin: the point the site's own map shows (the
        # primary producer_locations row), null without one.
        "lat": round(card.lat, 5) if card.lat is not None else None,
        "lng": round(card.lng, 5) if card.lng is not None else None,
        **summary_extra(card),
    }


def _category_ids(db: Session, category: str) -> list[int]:
    wanted = category.strip()
    rows = (
        db.query(Category.id)
        .filter(
            (func.lower(Category.slug) == wanted.lower()) | (Category.name == wanted)
        )
        .all()
    )
    if not rows:
        raise ToolInputError(
            f"Unknown category {wanted!r}. Call list_categories for the valid names."
        )
    return [r[0] for r in rows]


def _optional_text(arguments: dict[str, Any], key: str) -> str | None:
    value = arguments.get(key)
    if value is None:
        return None
    if not isinstance(value, str):
        raise ToolInputError(f"{key} must be a string.")
    value = value.strip()
    if "\x00" in value:
        # PostgreSQL refuses a NUL in text; refuse it here as a tool error.
        raise ToolInputError(f"{key} contains a NUL character.")
    if len(value) > QUERY_MAX_CHARS:
        raise ToolInputError(f"{key} is longer than {QUERY_MAX_CHARS} characters.")
    return value or None


def _limit(arguments: dict[str, Any]) -> int:
    value = arguments.get("limit", SEARCH_DEFAULT_LIMIT)
    if isinstance(value, bool) or not isinstance(value, int):
        raise ToolInputError("limit must be an integer.")
    return max(1, min(value, SEARCH_MAX_LIMIT))


# 08/12: the agent's filters mirror the search page's (services/mcp_search_args).
SEARCH_ARGS = frozenset(BASE_ARG_AXES) | frozenset(ARG_SCHEMAS)


def _region_cities(region: str) -> list[str]:
    """A Hebrew region word («הנגב») or a region key («south») → its towns."""
    cities = region_cities(region) or list(REGIONS.get(region.lower(), ()))
    if not cities:
        raise ToolInputError(
            "Unknown region. One of: " + ", ".join(sorted(REGION_WORDS)) + "."
        )
    return cities


def _reject_unknown(arguments: dict[str, Any], allowed: frozenset[str]) -> None:
    unknown = sorted(set(arguments) - allowed)
    if unknown:
        raise ToolInputError(
            f"Unknown argument(s): {', '.join(unknown)}. Allowed: {', '.join(sorted(allowed))}."
        )


def _flag_arg(arguments: dict[str, Any], name: str) -> bool:
    """A yes/no argument: absent = False; anything but a boolean is refused."""
    value = arguments.get(name)
    if value is not None and not isinstance(value, bool):
        raise ToolInputError(f"{name} must be true or false.")
    return bool(value)


def _search_filters(db: Session, arguments: dict[str, Any]) -> dict[str, Any]:
    _reject_unknown(arguments, SEARCH_ARGS)
    filters: dict[str, Any] = {
        "search_q": _optional_text(arguments, "query"),
        "near_city": _optional_text(arguments, "city"),
        "limit": _limit(arguments),
        "offset": offset_of(arguments),
    }
    cursor = cursor_of(arguments)  # MEH-4548
    if cursor is not None:
        filters["offset"], filters["created_before"] = cursor
    region = _optional_text(arguments, "region")
    if region:
        # MEH-2790: `cities` = located in any of them (a region is 7-18 towns).
        filters["cities"] = _region_cities(region)
    category = _optional_text(arguments, "category")
    if category:
        filters["category"] = _category_ids(db, category)
    kosher = _flag_arg(arguments, "kosher")
    none_said = _flag_arg(arguments, "no_kashrut_certificate")  # MEH-4476
    if none_said and kosher:
        raise ToolInputError("kosher and no_kashrut_certificate cannot both be true.")
    for name, on in (
        ("kosher", kosher),
        ("open_saturday", _flag_arg(arguments, "open_saturday")),  # MEH-4475
        ("free_delivery", _flag_arg(arguments, "free_delivery")),  # MEH-4074
        ("no_kashrut_certificate", none_said),
    ):
        if on:
            filters[name] = True
    day = _optional_text(arguments, "delivery_day")
    if day:
        if day not in DELIVERY_DAYS:
            raise ToolInputError(
                "delivery_day must be one of: " + ", ".join(DELIVERY_DAYS) + "."
            )
        filters["delivery_day"] = day
    filters.update(parse_search_args(arguments))
    return filters


def search_businesses(db: Session, arguments: dict[str, Any]) -> dict[str, Any]:
    """Approved businesses matching the filters, at most 20, in the day's order:
    the same one as GET /producers, so a cursor of either works in the other and
    an assistant does not always name the same businesses first."""
    filters = _search_filters(db, arguments)
    filters.setdefault("sort", SORT_DAILY)
    # MEH-4548: page 1 pins the walk to now; later pages keep the cursor's moment.
    as_of = filters.get("created_before") or datetime.now(timezone.utc)
    # No AI steps, as in the site's chat: the assistant that asks here words the
    # next search itself, and the daily AI share stays for the site (MEH-4900).
    found = search_result(db, SearchFilters(**filters), ai_fallbacks=False)
    rows, total = found.rows, found.total
    results = [_summary(ProducerListOut.model_validate(p)) for p in rows]
    # MEH-4610: each business on this page was shown to an assistant.
    agent_usage.record_producers(agent_usage.SHOWN, (cast(UUID, p.id) for p in rows))
    return {
        "total": total,
        "returned": len(results),
        "next_offset": next_offset(filters["offset"], len(results), total),
        "next_cursor": next_cursor(filters["offset"], len(results), total, as_of),
        # MEH-2109: a misspelt word was corrected; the answer must say so.
        "corrected_query": found.corrected_query,
        "results": results,
        "more_results_url": site_url("producers"),
    }


def _product_summary(p: Any) -> dict[str, Any]:
    price = None
    low = None if p.price_min is None else float(p.price_min)
    span = price_span(
        low,
        float(p.price_max) if p.price_max else low,
        (
            (
                None if v.price_agorot is None else v.price_agorot / AGOROT_PER_SHEKEL,
                v.in_stock,
            )
            for v in p.variants
        ),
    )
    sale, on_sale = getattr(p, "sale", None), sale_by_size(p)
    if sale:  # a running sale is the price the order is charged
        prices = [
            on_sale[v.id].price_agorot
            for v in p.variants
            if v.in_stock and v.id in on_sale
        ] or [sale.price_agorot]
        span = min(prices) / AGOROT_PER_SHEKEL, max(prices) / AGOROT_PER_SHEKEL
    if span is not None:
        price = {
            "min": span[0],
            "max": span[1],
            "currency": MARKET.currency,
            "unit": p.price_unit,
        }
    return {
        "name": p.name,
        "description": _clip(p.description, 200),
        "price": price,
        **product_extra(p),
    }


def _delivery_summary(detail: Any) -> dict[str, Any]:
    return {
        **delivery_extra(detail),
        "delivers": detail.delivers,
        "nationwide": detail.delivery_nationwide,
        "areas": sorted({a.city for a in detail.delivery_areas})[:50],
        # MEH-4607: the count beside the list, so «ועוד N» is never short.
        "areas_total": len({a.city for a in detail.delivery_areas}),
        "offers_pickup": detail.offers_pickup,
        "walk_in_store": detail.sells_on_site,
        "sells_on_site": detail.sells_on_site,
    }


def business_by_slug(db: Session, arguments: dict[str, Any]) -> Any:
    """The approved business named by the tool's `slug` argument, or a tool
    error; shared by every tool that takes a slug (mcp_orders too)."""
    slug = _optional_text(arguments, "slug")
    if not slug:
        raise ToolInputError("slug is required (the last part of the business URL).")
    try:
        producer = producer_by_slug_or_raise(db, slug)
    except HTTPException as exc:
        raise ToolInputError(f"No business with slug {slug!r}.") from exc
    return producer


def get_business(db: Session, arguments: dict[str, Any]) -> dict[str, Any]:
    """One approved business: what it sells, where, how to reach it."""
    _reject_unknown(arguments, frozenset({"slug"}))
    producer = business_by_slug(db, arguments)
    agent_usage.record_producers(agent_usage.OPENED, (producer.id,))  # MEH-4610
    return business_card(db, producer)


def business_card(db: Session, producer: Any) -> dict[str, Any]:
    """What get_business answers for one business, counting nothing. MEH-4616:
    the owner's «שאלות שעוזרי AI לא מוצאים להן תשובה» reads the same card."""
    detail = detail_payload(db, producer)
    summary = _summary(detail)
    summary["description"] = _clip(detail.description)
    # MEH-4607: the line the business wrote for its card; the chat card shows
    # it in place of the long text.
    summary["short_description"] = _clip(detail.short_description, 300)
    return {
        **summary,
        "opening_hours": detail.opening_hours,
        "delivery": _delivery_summary(detail),
        "contact": {
            "page": summary["url"],
            "phone": detail.phone,
            "website": detail.website,
            "instagram": detail.instagram,
        },
        **detail_extra(detail, _clip),
        "products": [_product_summary(p) for p in detail.products[:PRODUCTS_MAX]],
        "products_total": len(detail.products),
    }


def all_categories(db: Session, arguments: dict[str, Any]) -> dict[str, Any]:
    """Every category, with the name to pass to search_businesses."""
    _reject_unknown(arguments, frozenset())
    rows = db.query(Category).order_by(Category.id).all()
    return {"categories": [{"name": c.name, "slug": c.slug} for c in rows]}
