import json

from typing import Any, Literal
from uuid import UUID

from datetime import date, datetime, timezone
from urllib.parse import quote

import httpx  # noqa: F401 — tests patch producers_module.httpx.stream (MEH-3559)
import structlog

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    HTTPException,
    Query,
    Request,
    Response,
)
from fastapi.responses import JSONResponse
from limits import parse as parse_limit
from pydantic import TypeAdapter
from sqlalchemy.orm import Session

from app.services.producer_queries import business_not_found
from app.auth import (
    get_current_user_lenient,
    get_current_user_optional,
)
from app.database import get_db
from app.models import (
    Category,
    Producer,
    User,
)
from app.rate_limit import limiter, public_read_key

# MEH-460 Pkg 5 (FINAL): ContactClickIn relocated to app.schemas.schemas per ADR-006 R1.
from app.schemas.producer import KashrutDairy
from app.schemas.schemas import (
    CategoryOut,
    ContactClickIn,
    DeliveryWaitlistIn,
    DeliveryWaitlistOut,
    DeliveryWaitlistHostConfirmIn,
    DeliveryWaitlistUnsubscribeIn,
    HolidayOrderByOut,
    ItemClickIn,
    ProducerDetailOut,
    ProducerListOut,
    ProducerRandomOut,
    ProducerViewIn,
    SearchImpressionsIn,
    WhatsAppClickIn,
)
from app.services.delivery_waitlist_requests import (  # MEH-3537
    add_to_delivery_waitlist,
    confirm_host,
    unsubscribe,
)
from app.services.analytics import (
    EventContext,
    is_bot_user_agent,
    is_internal_viewer,
    record_analytics_event,
)
from app.services.buyer_language import SiteLocale, known_language  # MEH-4467
from app.services.human_check import require_human  # MEH-4467
from app.services.search_terms import record_shown  # MEH-4613
from app.services.item_interest import record_item_click  # MEH-4623
from app.limits import PRODUCERS_PAGE_MAX
from app.cuisine_styles import CUISINE_STYLES, CuisineStyle  # MEH-4368
from app.kashrut_supervisors import SUPERVISOR_CODES, SupervisorCode  # MEH-4467
from app.services.public_api_base import PUBLIC_API_BASE  # MEH-2109
from app.services import list_cursor, listing_cache  # MEH-2109, MEH-3625
from app.services.holiday_order_by import MAX_IDS as HOLIDAY_ORDER_BY_MAX_IDS
from app.services.holiday_order_by import holiday_order_by  # MEH-4870
from app.services.order_date_filter import validate_order_date  # MEH-4074
from app.services.producer_listing import (
    is_business,
    is_business_row,
)
from app.services.search_service import (  # MEH-4366
    facet_counts,
    SearchFilters,
    search_result as search_businesses,  # MEH-4562: carries the correction
)
from app.services.producer_queries import (
    SORT_DAILY,
    get_producer_or_404,
)
from app.services.kashrut_cert_proxy import (  # MEH-3559
    MAX_CERT_BYTES as _MAX_CERT_BYTES,  # noqa: F401 — read by tests
    servable_kashrut_certs as _servable_kashrut_certs,  # noqa: F401 — re-exported
    stream_kashrut_cert,
)
from app.services.producer_catalog import (  # MEH-3559
    catalog_count,
    random_catalog_producer,
    validate_listing_filters,
    validate_listing_sort,
)
from app.services.producer_detail import (  # MEH-3559
    detail_payload,
    producer_by_id_for_viewer,
    producer_by_slug_or_raise,
)
from app.utils.pii import round_coord

logger = structlog.get_logger(__name__)
router = APIRouter(tags=["producers"])


# MEH-1833: the shared CDN policy for the two PUBLIC catalog GETs.
# `public` is load-bearing and is exactly why this must never be applied to an
# endpoint that reads auth/user state: a shared cache may serve one user's
# response to another. Mirrors the mechanics of the no-store block in
# get_kashrut_cert below, with the policy inverted.
#
# MEH-1876: this header is only ONE of two stacked layers, and the window a
# reader actually experiences is the SUM. The previous comment here claimed "a
# catalog edit shows up within a minute" — true of this line in isolation, and
# false of the system. Measured on staging 03/08: a removed offer stayed
# publicly visible for ~6 minutes, because the old values composed as
#     Next revalidate 60  +  s-maxage 60  +  stale-while-revalidate 300  ≈ 420s
# Next serves its cached copy for `revalidate`, and each refetch may itself be
# handed a response the edge has already held for `s-maxage + swr`.
#
# The values below are chosen so that sum is bounded, not so each line reads
# well alone:  30 (Next) + 30 (s-maxage) + 30 (swr) = 90s worst case.
# MEH-3625: this process also keeps a page for listing_cache.TTL_SECONDS. A save
# to a table in page_revalidate.PUBLIC_TABLES drops it at once. Everything else
# can add those 15 s to the 90: time passing (a bag's pickup window ending),
# orders and handed-over bags, favourites, kashrut and certificate badges.
# The swr window is kept non-zero deliberately — it is what keeps revalidation
# off the critical path — but it is now the same order as the freshness window
# instead of 5x it.
#
# SCOPE — deliberately partial (orchestrator ruling 09/08, option B). The 90s
# figure is true for `/producers` ONLY. `/map` reads the same two endpoints but
# stacks its own `revalidate: 3600` (frontend/app/[locale]/map/page.js:54), so a
# removed offer can remain visible there for up to ~1 hour. That is a knowing
# trade: /map is a browse surface, and pulling it to 90s would re-fetch a
# ~100-producer payload up to 60x more often for a lower-stakes staleness. Do
# not read the 90s as site-wide.
_PUBLIC_CATALOG_CACHE = "public, s-maxage=30, stale-while-revalidate=30"
# The filter panel asks once for a run of quick taps.
FACETS_LIMIT = "40/minute"


_LISTING_JSON = TypeAdapter(list[ProducerListOut])


def _listing_page(
    db: Session, filters: SearchFilters, *, as_of: datetime, facets: bool = False
) -> listing_cache.Page:
    """One page of the list as the JSON FastAPI would send for it (MEH-3625)."""
    found = search_businesses(db, filters)
    rows = _LISTING_JSON.validate_python(found.rows, from_attributes=True)
    return listing_cache.Page(
        body=_LISTING_JSON.dump_json(rows, by_alias=True),
        count=len(rows),
        total=found.total,
        as_of=as_of,
        facets=facet_counts(db, filters, found) if facets else None,
    )


def _listing_headers(  # noqa: PLR0913 — one call, keyword-only
    request: Request,
    response: Response,
    *,
    total: int,
    end: int,
    as_of: datetime,
    shared: bool = True,
) -> None:
    """Total, shared-cache policy and the next page's cursor. `end` is the
    position after the last row sent; `as_of` the moment the rows were read.
    `shared` is False for an answer that lacks something only for this caller."""
    response.headers["X-Total-Count"] = str(total)
    # MEH-1833: public catalog listing — safe to cache at the edge.
    response.headers["Cache-Control"] = _PUBLIC_CATALOG_CACHE if shared else "no-store"
    if end >= total:
        return
    next_cursor = list_cursor.encode(end, as_of)
    response.headers["X-Next-Cursor"] = next_cursor
    # The public address, not the internal host the proxy called.
    query = (
        request.url.remove_query_params(["offset", "cursor"])
        .include_query_params(cursor=next_cursor)
        .query
    )
    response.headers["Link"] = f'<{PUBLIC_API_BASE}/producers?{query}>; rel="next"'


def _facet_header(response: Response, counts: dict[str, int] | None) -> None:
    """MEH-4239: the number per filter option; no header when none was counted."""
    if counts is not None:
        response.headers["X-Facet-Counts"] = json.dumps(counts, separators=(",", ":"))


def _may_count_facets(request: Request) -> bool:
    """MEH-4900: the counts are some 40 queries, so they have a smaller limit
    than the list. Past it the list still comes, without the numbers."""
    try:
        return bool(
            limiter._limiter.hit(
                parse_limit(FACETS_LIMIT), "facet-counts", public_read_key(request)
            )
        )
    except Exception as e:  # noqa: BLE001 — best-effort, logged
        logger.warning("facet_count_limit_unavailable", error=str(e))
        return True


@router.get("/producers", response_model=list[ProducerListOut])
@limiter.limit("120/minute", key_func=public_read_key)
def list_producers(
    request: Request,
    lat: float | None = None,
    lng: float | None = None,
    radius_km: float | None = None,
    # MEH-1282: geo-only opt-in for MEH-213's has_physical_location filter.
    # Default False → geo results include delivery-only producers (the home
    # "קרוב אליי" flow). Set true for map-pin semantics (physical location only).
    # No effect outside geo mode.
    require_physical: bool = False,
    # MEH-1465: OR over multiple categories — repeatable ?category=1&category=2.
    # A single ?category=5 still parses (→ [5]), so existing deep-links are
    # unchanged. The service filters via EXISTS on the whole list.
    category: list[int] | None = Query(None),
    delivery_city: str | None = None,
    # MEH-1487: region fallback — OR over several delivery cities
    # (?delivery_cities=a&delivery_cities=b). Same per-city condition as
    # delivery_city (delivery_areas ∪ nationwide-minus-excluded). Used by the
    # home empty-result "בתי עסק שמגיעים לאזור" section. delivery_city (single)
    # takes precedence when both are sent.
    delivery_cities: list[str] | None = Query(None),
    # MEH-1645: single canonical Hebrew day (schemas.DELIVERY_DAYS). Explicit
    # delivery_areas rows only — nationwide + day-less rows are excluded (v1
    # semantics; see listing_delivery_filters._delivery_day_condition). Validated
    # below with the router's manual-422 pattern (cf. sort).
    delivery_day: str | None = None,
    # MEH-2036: OR over several days — repeatable ?delivery_days=שישי&delivery_days=רביעי.
    # Same whitelist + same same-row EXISTS as the singular above, just an IN on
    # the day column. Takes PRECEDENCE over delivery_day when both are sent (the
    # singular is now only a back-compat deep-link); the service de-duplicates
    # and caps the list at the seven canonical days.
    # REUSES: delivery_cities:113 (repeatable list param) + category:106.
    delivery_days: list[str] | None = Query(None),
    has_delivery: bool | None = None,
    # MEH-4074: «משלוח חינם»: a fee of 0, or free from an order total the
    # business states; for the asked delivery city when there is one
    # (services/listing_extra_filters.py). AND-ed. Only `true` filters.
    free_delivery: bool | None = None,
    # MEH-2046: "offers self-pickup". The param keeps the column's name because
    # that is the user-facing axis, but the predicate reads pickup /
    # market_stand rows on producer_locations, NOT the near-dead
    # Producer.pickup_points column — see _pickup_condition for why.
    # OR-ed with the delivery axes (a service group), never a rung on their
    # precedence ladder.
    pickup_points: bool | None = None,
    # MEH-2598: "buy on site" — a physical store with stated opening hours. A
    # third PEER of the service group (OR-ed with delivery and pickup), the
    # filter twin of the map card's «קנייה במקום» tag.
    on_site: bool | None = None,
    # MEH-3824: the map's offer switches. OR-ed with each other (a business
    # with a bag today OR an open group buy...), AND-ed with every other
    # filter. Each kind reads the public list it mirrors (offer_supply.py).
    rescue_today: bool | None = None,
    group_buy: bool | None = None,
    event: bool | None = None,
    experience: bool | None = None,
    verified: bool | None = None,
    # MEH-1259: the public ?organic query param is removed — self-declared
    # organic is no longer a filter (חוק תוצרת אורגנית 2005). See producer_listing.py.
    kosher: bool | None = None,
    # MEH-4367: «מהדרין ומעלה» / «חלבי · בשרי · פרווה» — verified kashrut only.
    kosher_level: Literal["mehadrin"] | None = None,
    kashrut_dairy: KashrutDairy | None = None,
    # MEH-4368: «סגנון מטבח» — repeatable ?cuisine=mizrahi&cuisine=asian, OR
    # within the axis; an unknown code is a 422 (app/cuisine_styles.py).
    cuisine: list[CuisineStyle] | None = Query(None, max_length=len(CUISINE_STYLES)),
    # MEH-4467: «מי משגיח» — repeatable, OR within; says nothing about ?kosher.
    supervisor: list[SupervisorCode] | None = Query(
        None, max_length=len(SUPERVISOR_CODES)
    ),
    # MEH-4475: «פתוח בשבת» — hours or order window on Saturday
    # (services/open_saturday.py). Only `true` filters; false/absent = all.
    open_saturday: bool | None = None,
    # MEH-4476: «בלי תעודת כשרות» — the owner said she has no certificate, and
    # none is verified (services/kashrut_status.py). Only `true` filters.
    no_kashrut_certificate: bool | None = None,
    # MEH-1881: opt-in "accepting orders right NOW" filter, evaluated against the
    # declared `order_window` in Asia/Jerusalem. Deliberately NOT `opening_hours`
    # — that is when the shop is staffed; this is when the owner said she takes
    # orders, and the conversion event here is a WhatsApp message, not a visit.
    # Absent → the listing is untouched, so no business is ever hidden by a
    # filter nobody asked for.
    open_for_orders_now: bool | None = None,
    # MEH-4000: «הזמנה במהמקור» — the business takes orders on the site (the
    # business page's «הוספה»). Not the WhatsApp order window above.
    site_orders: bool | None = None,
    # MEH-4360: «התאמה אישית» — repeatable ?allergen_free=peanuts&allergen_free=sesame.
    # At least one product declared free of ALL of them (allergens.py codes).
    allergen_free: list[str] | None = Query(None),
    # MEH-4467: conditions in services/listing_extra_filters.py. Only `true`
    # filters. price_up_to: a public product priced up to 30 or 50 shekels.
    delivery_nationwide: bool | None = None,
    accessible_entrance: bool | None = None,
    well_rated: bool | None = None,
    price_up_to: int | None = None,
    # MEH-4074: «למתי?» — only businesses with an open order slot that Israel
    # date (services/order_date_filter.py). Today to 60 days ahead, else 422.
    order_date: date | None = None,
    # MEH-4074: «מתי?» — businesses you can receive from that date in any way
    # (delivery, pickup, opening hours, a site order); those that stated no day
    # come last with date_match "arrangement" (services/available_on.py).
    available_on: date | None = None,
    # Producer city filter (producer's own city, not delivery area).
    city: str | None = None,
    # MEH-2790: OR over several cities — ?cities=a&cities=b. A region is 7 to
    # 18 towns and `city` takes one, so the category x region landing pages
    # need the list form. Per-city semantics are `_located_in_city_condition`
    # (the business IS there: its own city or any of its location rows), the
    # same reading near_city uses. Capped at 40 like delivery_cities (MEH-1487)
    # — over the cap this 422s below rather than truncating silently, because a
    # truncated region would quietly under-count a landing page's gate.
    cities: list[str] | None = Query(None),
    # MEH-2602: the map's «סננו לפי עיר» — businesses located in the city
    # (own city or any location row) OR delivering to it, located ones first.
    # delivery_city keeps its strict "delivers to" meaning for the other callers.
    near_city: str | None = None,
    # MEH-291 — durable 4-value enum filter, the only availability filter.
    # MEH-2272 removed the one-release legacy boolean alias that MEH-2271
    # mapped onto it. FastAPI ignores an undeclared query parameter, so a
    # stale caller still sending it gets a 200 and an UNFILTERED listing —
    # not a 422 (pinned in tests/test_api.py::TestAvailabilityState).
    availability_state: str | None = None,
    grass_fed: bool | None = None,
    gluten_free: bool | None = None,
    vegan: bool | None = None,
    vegetarian: bool | None = None,  # MEH-1438 — matches is_vegetarian OR is_vegan
    # MEH-1508 chunk 3ב — the 100% axes. Distinct from `vegan` above, which is
    # "at least one matching product OR the declaration" (chunk 3א): these two
    # are the DECLARATION ALONE, so «100% טבעוני» can be filtered on separately
    # from «מתאים לטבעונים». A business with one vegan cookie satisfies `vegan`
    # and must not satisfy `vegan_all`. A «הכל טבעוני» declaration also
    # satisfies `vegetarian` and `vegetarian_all` (MEH-4459).
    vegan_all: bool | None = None,
    vegetarian_all: bool | None = None,
    lactose_free: bool | None = None,
    # MEH-1934 — EXISTS over products.is_no_added_sugar / is_low_carb, same
    # mechanic as the four axes above (_DIETARY_FILTERS in producer_listing).
    no_added_sugar: bool | None = None,
    low_carb: bool | None = None,
    # MEH-1287 chunk B — the seasonal homepage module reads this. TRUE selects
    # businesses an editor marked in season with an unexpired date, or (MEH-4406)
    # whose category is in its calendar season; FALSE is the exact complement. Editorial, not owner-declared:
    # `in_season_until` is deliberately absent from ProducerUpdate (chunk A
    # guard), so a business cannot put itself here.
    in_season: bool | None = None,
    # MEH-1483: sort axis for non-geo results. "daily" (default, a new order each
    # Israel day, so no business is always last), "newest" or "rating".
    # MEH-1829: "distance" — nearest-location Haversine ASC, NULL coords LAST,
    # NO radius filter (sorting never hides a row). Needs lat+lng, no radius_km;
    # with radius_km the request is the geo path and the axis is ignored.
    # Validated below — an unknown value 422s rather than silently defaulting.
    sort: str | None = None,
    # MEH-13 — free-text search over name + description, used by /search
    # results page. Aliased as `q` in the URL to match CLAUDE.md's
    # documented API shape, but named `search_q` internally so it doesn't
    # shadow the `q` SQLAlchemy-query-builder local below.
    search_q: str | None = Query(None, alias="q", max_length=200),
    # MEH-23 — offset-based pagination. Backwards-compatible: existing
    # callers that don't pass these get the first 100 rows (prior
    # behavior was "everything" which is fine at current scale but
    # unbounded). Total row count is exposed via X-Total-Count header
    # so the frontend can render "X מתוך Y" and numbered pagination.
    limit: int = Query(PRODUCERS_PAGE_MAX, ge=1, le=PRODUCERS_PAGE_MAX),
    offset: int = Query(0, ge=0),
    # MEH-2109 — cursor paging: the X-Next-Cursor / Link of the page before.
    # Wins over `offset`; pins the walk to the first page's moment, so a
    # business that joins mid-walk never pushes a row onto the next page.
    cursor: str | None = Query(None, max_length=200),
    # MEH-2109 — only businesses changed or added at or after this time
    # (ISO 8601; no zone = UTC). The sitemap's <lastmod> signal: a change
    # saved only on a product or a branch, or a business that left, is not
    # seen, so a syncing client still re-reads the whole list now and then.
    updated_since: datetime | None = Query(None),
    # MEH-102 — exclude a single producer by UUID (used by similar-producers widget).
    exclude: UUID | None = None,
    # MEH-4562: «לחפש בכל זאת» — the query exactly as typed, with no spelling
    # correction (MEH-4562; unlike GET /search it does not skip the layout re-read).
    as_typed: bool = Query(False),
    # MEH-4239: also count, for each filter option, how many businesses the list
    # would show with it on. JSON in the X-Facet-Counts header, next to
    # X-Total-Count, so the same parameters are read once, by one route.
    facets: bool = Query(False),
    response: Response = None,  # type: ignore[assignment]  # FastAPI injects it; widening the annotation would change param parsing
    db: Session = Depends(get_db),
) -> list[ProducerListOut] | list[Producer] | Response:
    # MEH-3219 (B17): never use a visitor's exact point — ~1 km is enough.
    lat, lng = round_coord(lat), round_coord(lng)
    # MEH-3559: the manual 422s (sort, distance needs lat+lng, the cities
    # cap, the day whitelist) live in services/producer_catalog.py.
    validate_listing_sort(sort=sort, lat=lat, lng=lng)
    validate_listing_filters(
        cities=cities,
        delivery_day=delivery_day,
        delivery_days=delivery_days,
        allergen_free=allergen_free,
        price_up_to=price_up_to,
    )
    validate_order_date(order_date)  # MEH-4074
    validate_order_date(available_on)
    if cursor is not None:
        offset, as_of = list_cursor.decode(cursor)
    else:
        as_of = datetime.now(timezone.utc)
    facets = facets and cursor is None
    counted = not facets or _may_count_facets(request)
    facets = facets and counted
    # MEH-4366: every business search goes through search_service.
    filters = SearchFilters(
        lat=lat,
        lng=lng,
        radius_km=radius_km,
        require_physical=require_physical,
        category=category,
        delivery_city=delivery_city,
        delivery_cities=delivery_cities,
        delivery_day=delivery_day,
        delivery_days=delivery_days,  # MEH-2036
        has_delivery=has_delivery,
        free_delivery=free_delivery,  # MEH-4074
        pickup_points=pickup_points,  # MEH-2046
        on_site=on_site,  # MEH-2598
        rescue_today=rescue_today,  # MEH-3824
        group_buy=group_buy,
        event=event,
        experience=experience,
        verified=verified,
        kosher=kosher,
        kosher_level=kosher_level,
        kashrut_dairy=kashrut_dairy,
        cuisine=cuisine,  # MEH-4368
        supervisor=supervisor,  # MEH-4467
        open_saturday=open_saturday,  # MEH-4475
        no_kashrut_certificate=no_kashrut_certificate,  # MEH-4476
        open_for_orders_now=open_for_orders_now,  # MEH-1881
        site_orders=site_orders,  # MEH-4000
        allergen_free=allergen_free,  # MEH-4360
        delivery_nationwide=delivery_nationwide,  # MEH-4467
        accessible_entrance=accessible_entrance,
        well_rated=well_rated,
        price_up_to=price_up_to,
        order_date=order_date,  # MEH-4074
        available_on=available_on,
        city=city,
        cities=cities,  # MEH-2790
        near_city=near_city,  # MEH-2602
        # MEH-291 — opt-in 4-value enum filter; default listing behavior
        # unchanged in Phase 2 (Q4b — default-hide-on_vacation ships in
        # Phase 3 alongside frontend).
        availability_state=availability_state,
        grass_fed=grass_fed,
        gluten_free=gluten_free,
        vegan=vegan,
        vegetarian=vegetarian,  # MEH-1438
        vegan_all=vegan_all,  # MEH-1508 chunk 3ב
        vegetarian_all=vegetarian_all,
        lactose_free=lactose_free,
        no_added_sugar=no_added_sugar,  # MEH-1934
        low_carb=low_carb,  # MEH-1934
        in_season=in_season,  # MEH-1287 chunk B
        sort=sort or SORT_DAILY,
        search_q=search_q,
        limit=limit,
        offset=offset,
        exclude=exclude,
        created_before=as_of if cursor is not None else None,
        updated_since=updated_since,
    )
    # MEH-3625: identical anonymous reads share one computation for a few
    # seconds. A direct call (tests, no injected response) gets the rows.
    # The filter counts (MEH-4239) are some 35 count queries, so they are kept
    # with the page.
    if response is not None and listing_cache.cacheable(filters):
        page = listing_cache.shared_page(
            filters,
            lambda: _listing_page(db, filters, as_of=as_of, facets=facets),
            facets=facets,
        )
        cached = Response(content=page.body, media_type="application/json")
        _listing_headers(
            request,
            cached,
            total=page.total,
            end=offset + page.count,
            as_of=page.as_of,
            shared=counted,
        )
        _facet_header(cached, page.facets)
        return cached
    found = search_businesses(
        db,
        filters,
        as_typed=as_typed,
        log_search=not is_bot_user_agent(request.headers.get("user-agent")),
    )
    results, total_count = found.rows, found.total
    if response is not None:
        # MEH-4562: the query the rows are for, when a misspelt word was
        # corrected («שמן זיית» → «שמן זית»). Percent-encoded: a header is
        # Latin-1, and the query is Hebrew. The results page shows it with
        # «מציגים תוצאות עבור …».
        if found.corrected_query:
            response.headers["X-Corrected-Query"] = quote(
                found.corrected_query, safe=""
            )
        # 15/12: the rows are a guess by meaning, not a match for the words;
        # the results page says «לא מצאנו» before it shows them.
        if found.related:
            response.headers["X-Search-Related"] = "1"
        if facets:
            _facet_header(response, facet_counts(db, filters, found))
        # Guarded because `response` is an optional injected param here
        # (defaults to None in direct-call tests).
        _listing_headers(
            request,
            response,
            total=total_count,
            end=offset + len(results),
            as_of=as_of,
            shared=counted,
        )
    return results


@router.get("/producers/count", response_model=None)
@limiter.limit("60/minute")
def producers_count(request: Request, db: Session = Depends(get_db)) -> dict[str, Any]:
    """MEH-159 — lightweight total count for keeping pagination fresh client-side.

    MEH-1986: applies the catalog's default-hide rule, so this number and the
    ``X-Total-Count`` header of ``GET /producers`` are the same number. They
    feed the same "X מתוך Y" counter (``ProducersClient.jsx:378``), and before
    this they disagreed by every producer on vacation.
    """
    count = catalog_count(db)  # MEH-3559
    return {"count": count}


@router.get("/producers/random", response_model=ProducerRandomOut)
@limiter.limit("60/minute")
def random_producer(
    request: Request, db: Session = Depends(get_db)
) -> ProducerRandomOut:
    """MEH-1288 — one random approved producer for the homepage "הפתיעו אותי"
    button. Returns only {id, slug} (enough for the client to navigate). 404
    when the catalog is empty — the button is render-gated on the approved
    count client-side, so 404 is only reachable via a race / direct call.

    DECLARED BEFORE ``/producers/{producer_id}`` on purpose: FastAPI matches in
    declaration order, and "random" would otherwise 422 against the UUID path
    param. Mirrors the ordering of /count, /cities, /by-slug above.

    MEH-1986: draws from the same set the catalog shows. "Surprise me" landing
    on a business the catalog deliberately hides is the one case where the
    default-hide is not merely inconsistent but actively wrong — the button
    promises a business the visitor could have found by browsing.
    """
    return random_catalog_producer(db)  # MEH-3559


# MEH-4870: declared before /producers/{producer_id}, like the routes above.
@router.get("/producers/holiday-order-by", response_model=dict[str, HolidayOrderByOut])
@limiter.limit("120/minute", key_func=public_read_key)
def get_holiday_order_by(
    request: Request,
    holiday: date,
    id: list[UUID] = Query(..., max_length=HOLIDAY_ORDER_BY_MAX_IDS),
    db: Session = Depends(get_db),
) -> dict[str, dict[str, Any]]:
    """When each business on a holiday page stops taking orders for it."""
    return holiday_order_by(db, id, holiday, datetime.now(timezone.utc))


@router.get("/producers/by-slug/{slug}", response_model=ProducerDetailOut)
@limiter.limit("120/minute", key_func=public_read_key)
def get_producer_by_slug(
    slug: str, request: Request, db: Session = Depends(get_db)
) -> ProducerDetailOut:
    # MEH-3559: the lookup (410 deleted / 404 moved / 404) and the payload
    # live in services/producer_detail.py.
    producer = producer_by_slug_or_raise(db, slug)
    return detail_payload(db, producer)


@router.get("/producers/{producer_id}", response_model=ProducerDetailOut)
@limiter.limit("120/minute", key_func=public_read_key)
def get_producer(
    producer_id: UUID,
    request: Request,
    viewer: User | None = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
) -> ProducerDetailOut:
    # MEH-3559: the lookup, the owner/admin carve-out for a non-public row
    # (MEH-254 / MEH-2459 / MEH-2952) and the payload live in
    # services/producer_detail.py.
    producer = producer_by_id_for_viewer(db, producer_id, viewer)
    result = detail_payload(db, producer, viewer)

    # MEH-2159: this GET no longer records a view. Counting inside a read
    # made the row depend on WHICH endpoint happened to be called rather
    # than on "someone opened the page", which produced three bugs at once:
    # the /{slug} route recorded nothing (it calls get_producer_by_slug,
    # which never tracked), the /producer/{uuid} route recorded twice (SSR
    # plus client), and the SSR row carried no Authorization header — so
    # is_internal_viewer saw viewer=None and the owner's own visit counted
    # despite MEH-2156. The browser now reports the event explicitly via
    # POST /producers/{id}/view, the same shape contact-click already uses.
    return result


@router.post("/producers/{producer_id}/view", status_code=204)
@limiter.limit("60/minute")
def record_producer_view(
    request: Request,
    producer_id: UUID,
    data: ProducerViewIn,
    db: Session = Depends(get_db),
    # MEH-2159: lenient, for the same reason as contact-click below — a
    # keepalive beacon fired during navigation cannot retry, so an expired
    # token must degrade to "anonymous view" and never to a 401 the page
    # has already navigated away from.
    current_user: User | None = Depends(get_current_user_lenient),
) -> None:
    """Record one page view for the producer dashboard.

    The browser reports this explicitly instead of it being a side effect of
    GET /producers/{id}. Auth optional; the owner's and admins' own views are
    skipped inside record_analytics_event. Rate-limited 60/minute per IP —
    higher than the click endpoints because one is expected per page load.
    """
    # Existence check first, so a bogus id 404s rather than silently
    # recording nothing — same ordering as the two click endpoints.
    producer = get_producer_or_404(db, producer_id)

    # MEH-2159 + MEH-254: mirror the pending/rejected gate that guards
    # GET /producers/{id} (producers.py:407-412). Without it this endpoint
    # is an enumeration oracle for the moderation queue: the GET 404s a
    # non-approved producer to a stranger, so answering 204 here would let
    # anyone tell a real-but-unapproved UUID (204) from a nonexistent one
    # (404) — the exact disclosure MEH-254 closed. Measured before the fix:
    # pending -> GET=404 / POST=204 / 1 row written by the stranger.
    #
    # It also stops a stranger writing rows onto a pending business's
    # counter, which is the number MEH-2156 exists to make trustworthy.
    #
    # DO NOT fork the condition — it must agree with the GET's gate, which
    # is what makes "any view of a non-approved profile is necessarily the
    # owner or an admin" true. is_internal_viewer is that same shape,
    # extracted (services/analytics.py).
    # MEH-2459: `or kind != "producer"` mirrors the GET's gate above — an
    # organizer is 404 to strangers there, so it is 404 here too.
    # MEH-2952: the same is_business_row as the GET, test rows included.
    if not is_business_row(producer) and not is_internal_viewer(
        current_user, producer_id
    ):
        raise business_not_found()

    record_analytics_event(
        db,
        event="page_view",
        producer_id=producer_id,
        ctx=EventContext(
            request=request,
            viewer=current_user,
            referrer=data.referrer,
            search_term=data.search_term,  # MEH-4613
        ),
    )


@router.post("/producers/search-impressions", status_code=204)
@limiter.limit("30/minute")
def record_search_impressions(
    request: Request,
    data: SearchImpressionsIn,
    db: Session = Depends(get_db),
) -> None:
    """MEH-4613: the businesses a /producers search showed, for the owner's
    «מה חיפשו כשמצאו אתכם». Only approved businesses count; a bot's beacon,
    an empty or unsafe term (search_terms.normalize_term) counts nothing."""
    if is_bot_user_agent(request.headers.get("user-agent")) or not data.producer_ids:
        return
    ids = [
        pid
        for (pid,) in db.query(Producer.id)
        .filter(Producer.id.in_(data.producer_ids), is_business())
        .all()
    ]
    record_shown(db, ids, data.search_term)


@router.post("/producers/{producer_id}/item-click", status_code=204)
@limiter.limit("20/minute")
def record_item_click_beacon(
    request: Request,
    producer_id: UUID,
    data: ItemClickIn,
    db: Session = Depends(get_db),
    current_user: User | None = Depends(get_current_user_optional),
) -> None:
    """MEH-4623: a visitor opened a product's sheet or a gallery photo on the
    business page, for the owner's «מה מעניין אצלכם». Counts nothing for a
    bot, the owner or an admin, a business that is not approved, or an item
    that is not this business's own."""
    # Same skips as record_analytics_event (MEH-2156, MEH-2160), applied here
    # because this count has its own table.
    if is_bot_user_agent(request.headers.get("user-agent")):
        return
    producer = get_producer_or_404(db, producer_id)
    if is_internal_viewer(current_user, producer_id):
        return
    if not is_business_row(producer):  # MEH-4900: as the page itself, a 404
        raise business_not_found()
    images: list[str] | None = producer.images  # type: ignore[assignment]
    record_item_click(db, producer_id, images, data.kind, data.item)


@router.post("/producers/{producer_id}/whatsapp-click", response_model=None)
@limiter.limit("10/minute")  # SECURITY FIX #2 — cap anonymous write abuse
def record_whatsapp_click(
    request: Request,
    producer_id: UUID,
    # MEH-1677: OPTIONAL body carrying the coverage-request city. It must stay
    # optional: the anonymous path uses navigator.sendBeacon, which cannot set
    # Content-Type: application/json, so a required body would 422 every
    # anonymous WhatsApp click on the site. Only CoverageRequestCta sends one.
    data: WhatsAppClickIn | None = None,
    db: Session = Depends(get_db),
    # MEH-1627: lenient, NOT get_current_user_optional. The frontend fires
    # this via navigator.sendBeacon as the tab hands off to wa.me — there is
    # no response handler, so a 401 could not be refreshed-and-retried and
    # the click would simply be lost. An expired token degrades to an
    # unattributed click; losing attribution beats losing the click.
    current_user: User | None = Depends(get_current_user_lenient),
) -> dict[str, Any]:
    """Log a WhatsApp CTA click for the producer dashboard.

    Auth optional — JWT is accepted when present so the click can be
    attributed to a registered user. Frontend fires this via
    `navigator.sendBeacon` immediately before opening `wa.me` —
    fire-and-forget, doesn't block the window. Rate-limited 10/minute
    per IP to bound abuse. Unknown producer IDs return 404.
    """
    # existence check — full row acceptable at 10/min rate limit
    producer = get_producer_or_404(db, producer_id)
    # MEH-4900: the same gate as record_producer_view above.
    if not is_business_row(producer) and not is_internal_viewer(
        current_user, producer_id
    ):
        raise business_not_found()
    # MEH-2156: the owner's own clicks (and any admin's) are not audience, so
    # they are not logged. The check gates the WRITE and not the return, so
    # there is exactly one exit and the two paths cannot drift apart — an
    # early `return {"detail": "logged"}` would duplicate the body literal,
    # and this endpoint's guarantee is that an owner's response is
    # indistinguishable from a visitor's. Placed after get_producer_or_404 so
    # a bogus producer_id still 404s for the owner.
    # Rationale in full: the predicate's docstring in services/analytics.py.
    #
    # DO NOT move this explanation into the docstring above — a route
    # handler's docstring IS the `description` field in backend/openapi.json,
    # so editing it is a public-contract change that reds the committed-spec
    # snapshot (tests/test_openapi_contract_snapshot.py).
    # MEH-2160: the owner/admin skip is no longer decided here — it, the bot
    # filter, the trusted-proxy IP and the fail-open write all live in
    # record_analytics_event, which is the only place an analytics row is
    # written. The gate stays OUT of this handler on purpose: a rule expressed
    # at the call site is a rule the next writer has to remember.
    record_analytics_event(
        db,
        event="whatsapp_click",
        producer_id=producer_id,
        ctx=EventContext(
            request=request,
            viewer=current_user,
            city=data.city if data else None,
            search_term=data.search_term if data else None,  # MEH-4613
        ),
    )
    return {"detail": "logged"}


# MEH-2626: "whatsapp_group" = a tap on the business's WhatsApp updates link
# (contact-card bell + delivery-checker pill). It is a contact click, not a
# WhatsApp CTA click — those stay on /whatsapp-click — so it lands here, and
# the first-review gate (reviews.py, MEH-2204) reads it with no change there.
# MEH-2999: facebook + external_order are primary-CTA channels too (MEH-296)
# and secondary circles on the contact card; they were 422'd here, so those
# clicks were lost and never opened the first-review gate. Every non-WhatsApp
# key in frontend/lib/contact-method.js CONTACT_METHODS must be in this set —
# frontend/__tests__/ContactMethodsBackendContract.test.js reds otherwise.
_VALID_CONTACT_METHODS = frozenset(
    {
        "phone",
        "instagram",
        "website",
        "email",
        "whatsapp_group",
        "facebook",
        "tiktok",
        "external_order",
        "reservation",  # MEH-4564
    }
)


@router.post("/producers/{producer_id}/contact-click", status_code=204)
@limiter.limit("10/minute")
def record_contact_click(
    request: Request,
    producer_id: UUID,
    data: ContactClickIn,
    db: Session = Depends(get_db),
    # MEH-1627: lenient — same keepalive/sendBeacon rationale as
    # whatsapp-click above. Fire-and-forget telemetry cannot retry.
    current_user: User | None = Depends(get_current_user_lenient),
) -> None:
    """Log a contact-method click for the producer dashboard.

    Accepts method ∈ _VALID_CONTACT_METHODS. Auth optional —
    JWT when present attributes the click to a registered user. IP is
    SHA-256 hashed (reuses hash_ip from services/analytics). Rate-limited
    10/minute per IP consistent with whatsapp-click.
    """
    if data.method not in _VALID_CONTACT_METHODS:
        raise HTTPException(status_code=422, detail="סוג הפנייה לא תקין")
    # existence check — full row acceptable at 10/min rate limit
    producer = get_producer_or_404(db, producer_id)
    # MEH-4900: the same gate as record_producer_view above.
    if not is_business_row(producer) and not is_internal_viewer(
        current_user, producer_id
    ):
        raise business_not_found()
    # MEH-2156: owner/admin clicks are not audience, so they are not logged.
    # Same shape as record_whatsapp_click deliberately — gate the WRITE, not
    # the return. Placed after the 422 and the 404 so validation is identical
    # for the owner, and the 204 she receives is indistinguishable from a
    # visitor's. (Kept out of the docstring — see record_whatsapp_click.)
    # MEH-2160: same as whatsapp-click above — every exclusion rule and the
    # write itself live in record_analytics_event.
    record_analytics_event(
        db,
        event="contact_click",
        producer_id=producer_id,
        ctx=EventContext(
            request=request,
            viewer=current_user,
            method=data.method,
            search_term=data.search_term,  # MEH-4613
        ),
    )


@router.post(
    "/producers/{producer_id}/delivery-waitlist",
    response_model=DeliveryWaitlistOut,
    status_code=201,
)
# One visitor, all businesses together: the line below counts per business. First
# in the list, so counted last (MEH-4900).
@limiter.shared_limit("30/hour", scope="delivery-waitlist")
@limiter.limit("10/minute")  # anonymous write — same cap as whatsapp-click
def join_delivery_waitlist(
    request: Request,
    response: Response,
    background_tasks: BackgroundTasks,
    producer_id: UUID,
    data: DeliveryWaitlistIn,
    locale: SiteLocale = None,
    db: Session = Depends(get_db),
    # MEH-1627: an ordinary form that can retry, so `_optional` (an expired
    # token is a 401 and the client refreshes), never `_lenient`.
    current_user: User | None = Depends(get_current_user_optional),
) -> DeliveryWaitlistOut:
    """«תודיעו לי כשתגיעו ל{עיר}» — join a business's per-city delivery waitlist.

    No account needed: email + city. Returns 201 `added`, or 200 `exists`
    when this email already waits for this business and city. Known and
    accepted: `exists` and `host_confirm` tell an anonymous caller whether an
    address is on this list / already a host — the same disclosure the
    waitlist made since MEH-2618, kept so the form can be honest about
    whether a mail went out (double-opt-in UX norm). 404 for an
    unknown or not-yet-live business. When the business later adds the
    city to its delivery areas, one email goes out (see
    services/delivery_waitlist). Rate-limited 10/minute per IP.
    """
    require_human(request, "delivery_waitlist")
    # MEH-3537: the request's rules live in services/delivery_waitlist_requests.py.
    out, created = add_to_delivery_waitlist(
        db, producer_id, data, current_user, background_tasks, known_language(locale)
    )
    if not created:
        response.status_code = 200
    return out


@router.post("/delivery-waitlist/host-confirm", status_code=200, response_model=None)
@limiter.limit("10/minute")
def confirm_delivery_waitlist_host(
    request: Request,
    data: DeliveryWaitlistHostConfirmIn,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
) -> dict[str, Any] | JSONResponse:
    """MEH-2673: «מאשרים, אפשר להעביר» — the signed link from the host
    confirmation email. Turns the entry's wants_to_host on, so the business
    sees this email in its pickup_hosts list. Idempotent. 400 on a token
    that does not verify or an entry that no longer exists (unsubscribed).

    410 on an expired token — and, because the token still names the entry,
    a FRESH link is mailed to the same address right here (under the usual
    cooldown/cap), so the page is never a dead end (the double-opt-in norm:
    an expired link offers a new one). The body carries `resent` so the page
    can say whether to look in the inbox. An expired link never confirms."""
    return confirm_host(db, data, background_tasks)  # MEH-3537


@router.post("/delivery-waitlist/unsubscribe", status_code=200, response_model=None)
@limiter.limit("10/minute")
def unsubscribe_delivery_waitlist(
    request: Request,
    data: DeliveryWaitlistUnsubscribeIn,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Remove one delivery-waitlist entry via the signed token from its email.

    Idempotent: an already-removed entry is still 200. 400 on a token that
    does not verify.
    """
    return unsubscribe(db, data.token)  # MEH-3537


# DO NOT re-add POST /producers — MEH-4139. It made an ownerless draft for any
# signed-in caller and nothing called it (0 production requests in 7 days,
# 02/12). A business is born at /auth/register/producer (an owner) or
# /admin/producers (a draft for a claim).


@router.get("/categories", response_model=list[CategoryOut])
@limiter.limit("60/minute", key_func=public_read_key)
def list_categories(
    request: Request, response: Response, db: Session = Depends(get_db)
) -> list[CategoryOut] | list[Category]:
    # MEH-1833: the category list is the most static public payload we serve —
    # same edge policy as /producers. No auth or user state is read here.
    response.headers["Cache-Control"] = _PUBLIC_CATALOG_CACHE
    return db.query(Category).order_by(Category.id).all()


# MEH-3559: the cert proxy's rules (host allowlist, size cap, content types,
# servable_kashrut_certs) and its body live in services/kashrut_cert_proxy.py.
# The private names stay importable here: producer_draft_preview.py and tests
# read them from this module.


@router.get("/producers/{producer_id}/kashrut-cert/{badge_code}", response_model=None)
@limiter.limit("30/minute")
def get_kashrut_cert(
    request: Request,
    producer_id: UUID,
    badge_code: str,
    db: Session = Depends(get_db),
) -> dict[str, Any] | Response:
    """MEH-1672: stream an approved, in-date kashrut certificate photo.

    A proxy, not a redirect: `cert_url` points at a `type=upload` Cloudinary
    asset, which is public forever to anyone holding the address
    (`upload.py:353-360` uploads with no `type=`). Handing that address to
    every visitor would publish a link no expiry could ever revoke. Streaming
    the bytes keeps the address inside the backend, so authorisation is
    re-evaluated on every single request and revocation is immediate.

    Every AUTHORIZATION failure is **404**, never 403: a 403 would confirm
    that a pending/rejected/expired certificate exists for this business,
    which is exactly the queue state MEH-254 keeps unenumerable. That
    boundary is fully evaluated (producer lookup, `_servable_kashrut_certs`,
    host allowlist) before any network call — a 502 can therefore ONLY be
    reached for a badge whose `kashrut_certs` entry is already public via
    the producer's own serializer, so it reveals nothing 404 doesn't already
    cover; it exists to distinguish "no such cert" from "cert exists but
    Cloudinary is transiently unreachable" for operators, not visitors.

    Full-hardening (`type=authenticated` + asset migration) is a separate
    post-launch ticket; this closes the exposure we would otherwise create.
    """
    return stream_kashrut_cert(db, producer_id, badge_code)  # MEH-3559
