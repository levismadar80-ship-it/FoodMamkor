"""
Producer listing query builder.

Lifted verbatim from `list_producers` in
backend/app/routers/producers.py during the MEH-438 refactor. The
public function `build_producers_query` builds two parallel SQLAlchemy
queries (full SELECT and count), applies filters, runs the cross-field
search (MEH-99), the exclude filter (MEH-102), logs the search,
executes the paginated query, dedupes geo results, and returns the
rows + total count for the X-Total-Count header.

API contract is byte-identical to the prior inline implementation —
order of operations, search-query commit timing, geo dedup logic, and
the badge / favorites attachment all preserved.
"""

# Private helpers below exist to chunk build_producers_query into PL-compliant
# functions. Single-use by design — not for reuse. The ruff PL ignore that
# previously covered this complexity in producers.py cannot be migrated here
# because pyproject.toml is protected by MEH-442 protect-lint-config hook.

from typing import Any

import structlog
from sqlalchemy import and_, case, cast, ColumnElement, false, func, or_, select
from sqlalchemy import String, Text
from sqlalchemy.dialects.postgresql import ARRAY, JSONPATH
from sqlalchemy.orm import joinedload, lazyload, load_only
from sqlalchemy.orm import Query, selectinload, Session

from app.models import (
    Category,
    DeliveryArea,
    Producer,
    ProducerCategory,
    ProducerLocation,
    Product,
    SearchQuery,
)
from app.config import settings
from app.data.cities import canonical_city, city_variants
from app.models.product_orders import ProducerOrderSettings
from app.schemas.schemas import DELIVERY_DAYS
from app.services.availability_validation import ON_VACATION
from app.services.cert_badges import attach_page_badges, in_season_now_clause
from app.services.offer_supply import OFFER_KEYS, attach_offer_flags, offer_condition
from app.services.producer_queries import (
    attach_badge_fields,
    attach_favorites_counts,
    attach_rescue_today,
    haversine_min_km,
    weighted_rating_expr,
)
from app.services.store_condition import on_site_condition as _on_site_condition
from app.services.cuisine_filter import apply_declared_filters  # MEH-4372, MEH-4368
from app.services.listing_extra_filters import apply_extra_filters
from app.services.list_changes import apply_time_window
from app.services.store_condition import walk_in_store_condition
from app.services.verification_status import verified_current_condition
from app.utils.clock import israel_now, israel_today, utc_now
from app.utils.hebrew_search import layout_alternative, token_patterns
from app.utils.sql import LIKE_ESCAPE, escape_like

logger = structlog.get_logger(__name__)


def catalog_default_availability_condition() -> ColumnElement[bool]:
    """The catalog's default-hide rule, as a reusable SQLAlchemy condition.

    MEH-1986 — this rule used to live only inside ``build_producers_query``
    (the listing + its X-Total-Count), while four sibling endpoints answered
    the same question filtering on ``status == "approved"`` alone. Measured
    09/08 against production: ``/producers`` said 4, ``/producers/count`` and
    ``/producers/cities`` said 5. A rule converted in one reader and left raw
    in the others is not a smaller version of the change — it is a live
    disagreement, and it ships looking finished.

    Every reader that answers "how many businesses does the catalog show"
    composes THIS function, so they can no longer drift apart
    (``GET /producers/cities`` was a fifth until MEH-3527 deleted it — no caller):

      - ``build_producers_query``            (the listing + X-Total-Count)
      - ``GET /producers/count``             (routers/producers.py)
      - ``GET /producers/random``            (routers/producers.py)
      - ``GET /stats``.producers_count       (routers/marketing.py)

    Deliberately NOT applied to intent-driven lookups — direct slug, favorites,
    free-text search, and an explicit ``?availability_state=on_vacation`` — all
    of which MEH-291 preserved on purpose. Hiding is a browse-surface default,
    never a removal from the site.

    NULL-safety: ``producers.availability_state`` is ``nullable=False`` with
    ``server_default 'accepting_orders'`` (models.py:221, migration
    2a74fa41ceb1), so no row can hold NULL and the ``!=`` cannot silently drop
    one the way it would on a nullable column.

    The state name is imported rather than re-spelt: ``availability_validation``
    owns that literal for every write path, and its own docstring already says
    it does not decide listing exclusion — which is this function's job. One
    owner for the value, one owner for the decision.

    MEH-3219 B5: a vacation whose ``vacation_until`` has passed (Israel
    calendar day, the same ``<`` the response schema uses — schemas.py
    ``_compute_trust_tier``, MEH-155 / MEH-1883) no longer hides the business.
    Nothing clears the column on the return date, so without the date half the
    business stayed off every browse surface forever while its own page
    already said «מקבל הזמנות». A NULL ``vacation_until`` keeps hiding: the
    write path requires a date for ``on_vacation``, so NULL is legacy data and
    hiding is the conservative reading.
    """
    return or_(
        Producer.availability_state != ON_VACATION,
        and_(
            Producer.vacation_until.isnot(None),
            Producer.vacation_until < israel_today(),
        ),
    )


def not_test_producer() -> ColumnElement[bool]:
    """MEH-2952: the row is not a seeded test business (``is_test`` false).

    A building block of ``is_business()`` below, exported only for the few
    public readers that deliberately do not use ``is_business()`` because an
    organizer must stay visible there (the events feed, the organizer pages,
    the rescue list, saved events). Anything that lists BUSINESSES uses
    ``is_business()``; it already carries this clause.
    """
    return Producer.is_test.is_(False)


def is_business(*, include_test: bool = False) -> ColumnElement[bool]:
    """The ONE rule for "this row is a live business" (MEH-2459, ADR-036).

    ``status == 'approved' AND kind == 'producer'``. Every surface that lists,
    counts, searches, maps or resolves businesses composes THIS condition,
    so an organizer row (``kind='organizer'`` — a market / event organizer
    that sells nothing) is invisible as a business on all of them at once:

      - ``_build_base_queries``                (GET /producers: list, ?q=, geo/map, X-Total-Count)
      - ``GET /producers/count`` · ``/cities`` · ``/random`` · ``/by-slug/{slug}``
      - ``GET /search`` (legacy)              · ``GET /stats``            · ``cities.py``
      - public experiences and recipes joins · the dashboard city rank
      - admin analytics / stats business counts and the admin map pins

    Deliberately NOT applied to the events feed (an organizer exists to be
    seen through its events) and NOT to the admin queue (admins must see
    organizers to approve them). Same shape and same reasoning as
    ``catalog_default_availability_condition`` above: one owner for the
    decision, or the surfaces drift apart one reader at a time.

    NULL-safety: ``producers.kind`` is ``nullable=False`` with
    ``server_default 'producer'`` (models.py, migration f1a2b3c4d5e6), so the
    equality cannot silently drop a row the way it would on a nullable column.

    MEH-2952: and NOT a seeded test business (``Producer.is_test``), so a test
    row is absent from every one of the surfaces above at once.
    ``include_test=True`` keeps test rows, and only the files allowlisted in
    ``tests/test_meh2952_is_test_guards.py`` may pass it (by-slug, the
    business's own dashboard, admin screens). Since chunk 3 the one caller is
    by-slug in ``routers/producers.py``; its answer then carries ``noindex``.
    """
    live = and_(Producer.status == "approved", Producer.kind == "producer")
    if include_test:
        return live
    return and_(live, not_test_producer())


def is_live_owner_row(producer: Any) -> bool:
    """A loaded owner row whose content is public: approved and not a seeded
    test row (MEH-2952), whatever its ``kind`` (an organizer's events are
    public on purpose, ADR-036). The rule behind the event detail and sign-up
    gates and IndexNow's owner check.
    """
    return (
        producer is not None and producer.status == "approved" and not producer.is_test
    )


def is_business_row(producer: Any, *, include_test: bool = False) -> bool:
    """``is_business()`` for a row already loaded in Python (MEH-2952).

    Same three conditions, same ``include_test`` allowlist. For the gates
    that check an object instead of filtering a query.
    """
    return (
        producer is not None
        and producer.status == "approved"
        and producer.kind == "producer"
        and (include_test or not producer.is_test)
    )


# (key in filters dict, attribute on Producer model) — covers the simple
# `if v is not None: q = q.filter(Producer.<attr> == v)` pattern. The
# remaining filter pairs (kosher, category, delivery_city, has_delivery,
# city, dietary) need bespoke logic and stay inline below.
_SIMPLE_FILTERS: list[tuple[str, str]] = [
    # MEH-766: `verified` moved to a bespoke verified_at block below (was
    # ("verified", "is_verified")) — the ?verified filter now matches
    # document-verified producers, not the legacy admin-manual boolean.
    # MEH-1259 (P0 legal — חוק תוצרת אורגנית 2005): the public ?organic filter
    # is REMOVED. It matched the self-declared organic_certified boolean, letting
    # consumers surface unverified "organic" producers — same risk family as the
    # MEH-986 free-text kosher filter. Re-add only behind an admin-verified flow
    # (post-launch, Option B). The column stays (owner/admin managed).
    # MEH-2271 removed the legacy boolean availability row from this table;
    # MEH-2272 removed the alias that briefly replaced it.
    # MEH-291 — opt-in 4-value enum filter. Default listing behavior unchanged
    # in Phase 2 (Q4b — default-hide-on_vacation ships in Phase 3 with frontend).
    ("availability_state", "availability_state"),
    ("grass_fed", "grass_fed"),
]

# MEH-293 — dietary flags moved to products. Public filter signature is
# unchanged (`?vegan=true` etc.); the SQL switches from
# `Producer.vegan == TRUE` to an EXISTS subquery on Product.is_vegan, so a
# producer matches when at least one of their products carries the flag.
_DIETARY_FILTERS: list[tuple[str, str]] = [
    ("gluten_free", "is_gluten_free"),
    ("vegan", "is_vegan"),
    ("lactose_free", "is_lactose_free"),
    # MEH-1934: single-column axes, so they belong in this table rather than
    # beside the vegetarian special case below (which is a two-column OR).
    ("no_added_sugar", "is_no_added_sugar"),
    ("low_carb", "is_low_carb"),
]

# MEH-1508 chunk 3א — which exposed dietary axis also honours a business-level
# 100% declaration (`producers.<col> == 'all'`, added by chunk 1).
#
# ONLY `vegan` is in this table, and every omission is deliberate:
#   * `vegetarian` has a scope column too, but its filter is a two-column OR
#     handled in its own branch below — same widening, different site.
#   * `gluten_free` / `lactose_free` have `*_facility` columns, not `*_scope`.
#     The card rules them a question about the PRODUCTION SITE rather than the
#     catalog (§2, §6.3: cross-contamination is medical and is not answered by
#     "everything I sell is X"), so 'dedicated' must NOT satisfy the catalog
#     filter. Asserted in test_the_declaration_does_not_leak_into_the_facility_axes.
#   * `no_added_sugar` / `low_carb` (MEH-1934) have no scope column at all.
#
# A dict rather than a third tuple-table so the loop reads one lookup, and so a
# future axis is one row rather than a new branch.
_SCOPE_COLUMN_FOR_AXIS: dict[str, str] = {
    "vegan": "vegan_scope",
}

# MEH-1508 chunk 3ב — the standalone 100% axes. Separate table from the one
# above because they answer a different question: that one widens an existing
# product filter, this one IS the filter. Only the two `*_scope` columns appear
# — `gluten_free` / `lactose_free` carry `*_facility`, which the card (§6.3)
# rules a question about the production site and not the catalog, so there is
# no "100% gluten free" axis to add here later by analogy.
# Each axis lists every declaration that satisfies it: 100% vegan is 100%
# vegetarian (Sapir 08/12/2026, MEH-4459), never the reverse.
_SCOPE_ALL_FILTERS: list[tuple[str, tuple[str, ...]]] = [
    ("vegan_all", ("vegan_scope",)),
    ("vegetarian_all", ("vegetarian_scope", "vegan_scope")),
]


def product_diet_condition(key: str) -> ColumnElement[bool]:
    """MEH-4342 — one product carries the diet axis `key`.

    `vegetarian` is the two-column OR (MEH-1438: a vegan product is
    vegetarian by definition); every other key is its _DIETARY_FILTERS column.
    """
    if key == "vegetarian":
        return or_(Product.is_vegetarian.is_(True), Product.is_vegan.is_(True))
    column: Any = getattr(Product, dict(_DIETARY_FILTERS)[key])
    return column.is_(True)  # type: ignore[no-any-return]


def diet_axis_condition(key: str) -> ColumnElement[bool]:
    """The `?<key>=true` condition on Producer for one diet axis.

    The one owner of it (MEH-4342): the listing filters below and the search
    words of services/natural_search.py both read it, so «טבעוני» typed in the
    box and the «טבעוני» chip can never disagree.
    """
    cond = Producer.products.any(product_diet_condition(key))
    if key == "vegetarian":
        # MEH-1508 chunk 3א, same widening as the vegan axis. A business that
        # declared everything vegan is vegetarian too, the same inference the
        # product level makes (MEH-1438). Sapir's ruling 08/12/2026 (MEH-4459)
        # closed the open question this branch used to pin.
        return or_(
            cond,
            Producer.vegetarian_scope == "all",
            Producer.vegan_scope == "all",
        )
    # MEH-1508 chunk 3א — the business-level declaration counts too, on the
    # axes that HAVE one. See _SCOPE_COLUMN_FOR_AXIS for why that is only
    # `vegan`, and why the facility axes are excluded rather than forgotten.
    scope_col = _SCOPE_COLUMN_FOR_AXIS.get(key)
    if scope_col is not None:
        cond = or_(cond, getattr(Producer, scope_col) == "all")
    return cond


def _card_products() -> Any:
    """MEH-3625: a list card's products: the columns attach_badge_fields reads.

    Product.option_links, .variants and .source_producer are lazy="selectin"
    for the business page. A card shows none of them, yet each list request ran
    their IN queries over every product of every business on the page. Anything
    left out here still loads on first use, so a new reader gets a right (slow)
    answer; tests/test_meh3625_producers_list_peak.py fails when
    the number of queries grows with the number of products.
    """
    shown: list[Any] = [
        Product.name,
        Product.is_gluten_free,
        Product.is_vegan,
        Product.is_vegetarian,
        Product.is_lactose_free,
        Product.is_no_added_sugar,
        Product.is_low_carb,
    ]
    return selectinload(Producer.products).options(
        load_only(*shown),
        lazyload(Product.option_links),
        lazyload(Product.variants),
        lazyload(Product.source_producer),
    )


def _build_base_queries(  # noqa: PLR0913 — keyword-only query axes; MEH-2602 added near_city
    db: Session,
    *,
    geo: tuple[float, float, float] | None,
    sort: str | None,
    require_physical: bool = False,
    sort_origin: tuple[float, float] | None = None,
    near_city: str | None = None,
) -> tuple["Query[Any]", "Query[Any]"]:
    """Initial q + count_q.

    `near_city` (MEH-2602, non-geo mode only) prepends one order key: the
    businesses located in that city come before those that only deliver
    there. The chosen sort orders each of the two groups.

    `geo=(lat, lng, radius_km)` activates the geo search path (Haversine
    distance, ORDER BY distance ASC); `geo=None` is the standard listing
    path (sort by created_at DESC or rating per the `sort` arg).

    `sort_origin=(lat, lng)` (MEH-1829, non-geo mode only): with
    `sort == "distance"` the standard listing is ORDERED by the MEH-1402
    nearest-location Haversine from that point — NULLS LAST, and with NO
    radius filter and NO physical-location filter, because a sort must never
    hide a row. That is the whole difference from the geo path above, which
    filters `<= radius_km` and so drops coordinate-less producers. `count_q`
    is untouched by this axis (ordering cannot change a count), so
    `X-Total-Count` is identical to the same filters under any other sort.

    `require_physical` (geo mode only): when True, keep MEH-213's
    `has_physical_location IS TRUE` filter — the /map pin semantics, where a
    delivery-only producer has no address to pin. When False (the default,
    MEH-1282), geo mode returns ALL approved producers with non-null coords
    in range, INCLUDING delivery-only ones — the "קרוב אליי" home flow wants
    every nearby business, not just map-pinnable ones. The flag has no effect
    in non-geo mode (the standard listing never filtered on physical location).

    Build two parallel queries:
      q       — full SELECT (Producer + eager-loaded relationships, plus
                distance_expr in geo mode; carries joinedload options and
                ORDER BY distance_km).
      count_q — bare `SELECT COUNT(DISTINCT producer.id)`; NO joinedload,
                NO order_by, NO extra SELECT entities.
    Earlier this function did `q.with_entities(func.count(...))`, which
    dragged joinedload + order_by artifacts into the count SQL and made
    Postgres reject the query with a 500 on every geo search. Keep the
    two queries separate and apply each filter/join to BOTH so the total
    count stays consistent with the page slice. The `require_physical`
    filter below is applied to BOTH for exactly this reason — a page query
    that filters where the count doesn't (or vice-versa) reopens that 500.
    """
    if geo is not None:
        lat, lng, radius_km = geo
        # MEH-1402: distance = the NEAREST of the producer's producer_locations
        # rows. It's a correlated scalar subquery — NOT a JOIN — so a
        # 10-location producer stays ONE row and the DISTINCT count below is
        # one-per-business (the _build_base_queries double-count trap).
        # MEH-1938 chunk 5a: the COALESCE fallback to Producer.lat/lng that
        # used to back this during the Expand overlap is gone — location rows
        # are now the only source (producer_queries.py, haversine_min_km).
        distance_expr: Any = haversine_min_km(lat, lng).label("distance_km")
        q = (
            db.query(Producer, distance_expr)
            .options(
                joinedload(Producer.categories),
                # MEH-18 — batch-load the two collections the badge system counts.
                _card_products(),
                selectinload(Producer.delivery_areas),
                # MEH-1402 — serialize locations[] on ProducerListOut w/o N+1.
                selectinload(Producer.locations),
                # MEH-1823: active_offer reads this collection — eager-load it here
                # or the property fires one query per producer on every list page.
                selectinload(Producer.offers),
            )
            .filter(is_business())  # MEH-2459
        )
        count_q = (
            db.query(func.count(Producer.id.distinct()))
            .select_from(Producer)
            .filter(is_business())  # MEH-2459
        )
        if require_physical:
            # MEH-213 map-pin semantics: pinnable producers only. MEH-1282
            # made this opt-in (default OFF) so the home "קרוב אליי" flow can
            # surface delivery-only producers too. MEH-1402 scoped reversal: a
            # delivery-only producer (has_physical_location=false) that owns a
            # pickup/market_stand location row IS now pinnable (at that point),
            # while a producer with no such row stays hidden — no blanket
            # unhide. Applied to BOTH q and count_q (the 500-bug warning above).
            pinnable = or_(
                Producer.has_physical_location.is_(True),
                Producer.locations.any(
                    ProducerLocation.kind.in_(("pickup", "market_stand"))
                ),
            )
            q = q.filter(pinnable)
            count_q = count_q.filter(pinnable)
        # MEH-1402 / MEH-1938 chunk 5a: the distance is NULL exactly when a
        # producer has no usable location row, and `NULL <= radius` is false —
        # so those drop out without an explicit coord-IS-NOT-NULL guard. Before
        # chunk 5a this also required the producer to have no own lat/lng; the
        # rule is now the single one, because the rows are the single source.
        # MEH-2787: `Producer.id` closes this ordering. Two businesses at the
        # same distance (co-located pickup points, or identical seeded coords)
        # left the radius path with NO tiebreaker at all — not even the
        # created_at the other branches carry — so their relative order was
        # whatever the plan happened to produce. That is unobservable in a
        # single page and silently drops rows under offset paging. This path is
        # beyond the four branches MEH-2787 enumerates; it is the same one-line
        # change in the same function, and leaving the least-ordered path out
        # while fixing four others would have been the odd choice. Flagged in
        # the PR rather than done quietly.
        q = q.filter(distance_expr <= radius_km).order_by(
            distance_expr.asc(), Producer.id.asc()
        )
        count_q = count_q.filter(haversine_min_km(lat, lng) <= radius_km)
        return q, count_q

    # MEH-1829: non-None only on the distance sort — doubles as the "select
    # the distance too" switch below.
    distance_expr = None
    if sort == "rating":
        # MEH-1483: rated first, NULL/unreviewed last, tiebreak reviews_count
        # DESC, then created_at DESC. The `unrated` key is a boolean order key
        # (FALSE < TRUE → rated first) — the portable nulls-last idiom this
        # codebase already uses instead of .nullslast() (see search.py:85-87).
        # MEH-2617: the primary key is the Bayesian average, not the raw mean,
        # so one 5.0 review no longer outranks a 4.8 from twelve.
        unrated = or_(
            Producer.avg_rating.is_(None),
            func.coalesce(Producer.reviews_count, 0) < 1,
        )
        order = (
            unrated,
            weighted_rating_expr().desc(),
            Producer.reviews_count.desc(),
            Producer.created_at.desc(),
        )
    elif sort == "distance" and sort_origin is not None:
        # MEH-1829: nearest-location distance ASC, NULLs LAST. Same
        # `haversine_min_km` expression the geo path uses (one formula — the
        # MEH-271 Smell #1 rule), minus its `<= radius_km` filter: a producer
        # with no usable location row yields NULL, and the boolean order key
        # (`is_(None)` — FALSE < TRUE, the rating branch's idiom) parks it at
        # the END of the list instead of dropping it. created_at DESC breaks
        # ties so two co-located businesses order deterministically.
        origin_lat, origin_lng = sort_origin
        distance_expr = haversine_min_km(origin_lat, origin_lng)
        order = (  # type: ignore[assignment]
            distance_expr.is_(None),
            distance_expr.asc(),
            Producer.created_at.desc(),
        )
    else:
        order = (Producer.created_at.desc(),)  # type: ignore[assignment]
    if near_city:
        # FALSE < TRUE, so "not located" sorts after "located" — the same
        # boolean-key idiom as the rating and distance branches above.
        # coalesce: a NULL Producer.city makes the condition NULL, not FALSE,
        # and Postgres sorts NULL last — which split the deliverers' group.
        located = func.coalesce(_located_in_city_condition(near_city), False)
        order = (~located, *order)  # type: ignore[assignment]
    # MEH-2787: a unique, always-LAST tiebreaker, appended once rather than
    # written into each branch above — that is what makes it reach all four
    # (default created_at, rating, distance, near_city) AND stay last, which a
    # tiebreaker has to be to be one. Every key above it is non-unique and
    # `created_at` is nullable (models.py:497) with no server_default, so in
    # Postgres `DESC` puts the NULL rows FIRST as an unordered clump — exactly
    # where the first offset boundary falls. Two pages of the same query are
    # two statements and may be planned differently, so a row sitting on that
    # boundary could appear twice while another vanished, with no error. That
    # is the bug the sitemap loop in this PR would otherwise have shipped.
    #
    # It cannot move the visible catalog order: it only orders rows that every
    # preceding key has already tied on. `Producer.id` is a random UUID4
    # (models.py:57), so this buys determinism, not a meaningful sequence.
    order = (*order, Producer.id.asc())  # type: ignore[assignment]
    # MEH-1829: the distance sort selects the distance alongside the row (the
    # same two-entity shape as the geo path) so `_finalize_results` can attach
    # `distance_km` to each producer. Every other sort keeps the single-entity
    # query byte-identical.
    select_entities = (
        (Producer, distance_expr.label("distance_km"))
        if distance_expr is not None
        else (Producer,)
    )
    q = (
        db.query(*select_entities)
        .options(
            joinedload(Producer.categories),
            _card_products(),
            selectinload(Producer.delivery_areas),
            # MEH-1402 — locations[] on ProducerListOut (LIST/DETAIL shape parity).
            selectinload(Producer.locations),
            # MEH-1823: active_offer reads this collection — eager-load it here
            # or the property fires one query per producer on every list page.
            selectinload(Producer.offers),
        )
        .filter(is_business())  # MEH-2459
        .order_by(*order)
    )
    count_q = (
        db.query(func.count(Producer.id.distinct()))
        .select_from(Producer)
        .filter(is_business())  # MEH-2459
    )
    return q, count_q


# MEH-1487: region-fallback OR-list cap — the largest region in
# frontend/data/regions.js is ~22 cities (sharon, MEH-4158); 40 is generous headroom while
# still bounding a hostile caller's ?delivery_cities= list.
_MAX_DELIVERY_CITIES = 40
# MEH-2790: the same bound, under a public name, so the router can 422 on an
# over-long ?cities= list without a second constant drifting from this one
# (MEH-271 smell #1 — one owner for one number).
MAX_CITIES_PER_QUERY = _MAX_DELIVERY_CITIES


def _city_matches(column: Any, city: str) -> ColumnElement[bool]:
    """MEH-2602: `lower(column)` is one of the spellings of `city` (alias,
    «קרית»/«קריית», hyphen spacing — app.data.cities.city_variants). Rows
    written before writes were canonicalised keep their old spelling, and
    this is what lets a filter for the official name still find them."""
    return func.lower(column).in_(city_variants(city))


def _delivery_city_condition(city: str) -> ColumnElement[bool]:
    """A producer 'delivers to <city>' iff it has a delivery_areas row for
    that city OR delivers nationwide and hasn't excluded it (MEH-1255).

    Shared by the single `delivery_city` filter and the `delivery_cities`
    region-fallback OR-list (MEH-1487) so the two matching paths never drift.

    MEH-1848: scope alone is not a delivery promise. `offers_delivery` is the
    owner's own declaration, and nothing in the schema ties it to the scope
    columns — the only CHECK is `has_physical_location OR offers_delivery`
    (models.py:388), which says nothing about delivery_nationwide or about
    delivery_areas rows. So a business that switched delivery off while stale
    scope rows (or the nationwide flag) remained behind matched this filter and
    was offered to a consumer as a delivering business. The flag is now a
    conjunct on BOTH delivery predicates.
    """
    area_match = Producer.delivery_areas.any(_city_matches(DeliveryArea.city, city))
    nationwide_match = and_(
        Producer.delivery_nationwide.is_(True),
        # MEH-2602: any spelling of the city on the exclusion list counts.
        ~Producer.delivery_excluded_cities.overlap(
            cast(
                sorted({city, canonical_city(city), *city_variants(city)}), ARRAY(Text)
            )
        ),
    )
    # `.is_(True)` and not a bare truthiness check: the column is NOT NULL today
    # (models.py:234) so the two agree, but `.is_(True)` keeps a future NULL
    # from silently matching rather than relying on that staying true.
    return and_(
        Producer.offers_delivery.is_(True),
        or_(area_match, nationwide_match),
    )


def _located_in_city_condition(city: str) -> ColumnElement[bool]:
    """MEH-2602 — the business IS in <city>: its own city, or any of its
    location rows (store, pickup point, market stand). Case-folded on both
    sides like _delivery_city_condition. A location row with a NULL city
    never matches (see _pickup_condition for why that is the right reading).
    """
    return or_(
        _city_matches(Producer.city, city),
        Producer.locations.any(_city_matches(ProducerLocation.city, city)),
    )


def _near_city_condition(city: str) -> ColumnElement[bool]:
    """MEH-2602 — the map's city filter: located in the city OR delivers to
    it. Ordering puts the located ones first (_build_base_queries)."""
    return or_(_located_in_city_condition(city), _delivery_city_condition(city))


def _has_delivery_condition() -> ColumnElement[bool]:
    """MEH-1836 — "delivers at all": an explicit delivery_areas row OR the
    nationwide flag.

    The XOR data model (models.py:392 `delivery_nationwide_xor_cities`) means a
    nationwide producer typically holds ZERO delivery_areas rows, so the
    original bare `Producer.delivery_areas.any()` made exactly the businesses
    that deliver *furthest* invisible to the משלוח chip.

    MEH-3511: a nationwide business may now also hold rows — the cities of its
    zones on other terms. Either conjunct still answers "delivers".

    delivery_excluded_cities is deliberately NOT consulted here. This filter
    asks "does this business deliver?", not "does it deliver to city X" — a
    nationwide producer with a non-empty exclusion list still delivers, so it
    still matches. That single conjunct is the whole difference from
    _delivery_city_condition (:204), which IS city-scoped and must honour the
    exclusions. Do not "align" the two.

    Both operands are EXISTS/flag predicates rather than a JOIN, so a producer
    holding a nationwide flag AND area rows still yields exactly one row (the
    CHECK constraint only bars nationwide + the legacy delivery_cities array,
    not delivery_areas rows). # REUSES: _delivery_city_condition:214 —
    nationwide predicate shape.

    MEH-1848: `offers_delivery` is conjoined here too. Note what did NOT change
    — the exclusion asymmetry above still holds. Both predicates now agree on
    "the owner says they deliver"; they still disagree, deliberately, on
    whether delivery_excluded_cities applies.
    """
    return and_(
        Producer.offers_delivery.is_(True),
        or_(
            Producer.delivery_areas.any(),
            Producer.delivery_nationwide.is_(True),
        ),
    )


def _pickup_condition(cities: list[str] | None = None) -> ColumnElement[bool]:
    """MEH-2046 — "offers self-pickup": at least one pickup / market_stand
    location row. Covers market stands deliberately, per the ticket.

    The `pickup_points` COLUMN is deliberately NOT consulted. MEH-1856 closed
    the owner write path because the column duplicates
    ProducerLocation.kind='pickup', so only admin.py and producer_import.py
    write it, while every consumer surface reads the ROWS — the map layer
    (frontend/lib/producer-points.js), DeliveryBlock, and the pinnable predicate
    at :197-202. Filtering the column would hide a business whose owner added a
    pickup point in LocationsEditor, which is the only pickup editor that
    exists. Sapir measured zero businesses holding the column with no matching
    row on staging (13/08), so ignoring it loses no row.

    `cities` scopes the arm when a delivery city is active. The kind test and
    the city test must hold on the SAME row (one EXISTS) — otherwise a business
    with a pickup point in one city would match a query for another city on the
    strength of an unrelated row. Same same-row reasoning as
    _delivery_day_condition below. Without a city the arm is unscoped:
    "has pickup anywhere".

    ProducerLocation.city is NULLABLE (models.py:820), and a NULL city does NOT
    match a city-scoped query: `lower(NULL) IN (...)` is NULL, which is not
    true, so the row drops out. That is the intended reading — a pickup point
    whose city nobody filled in is a point we cannot place, and claiming it
    serves the queried city would be an invention. The business still matches
    the UNSCOPED chip. Pinned by test_pickup_row_without_a_city_is_not_placed.

    # REUSES: _build_base_queries:197-202 — the kind IN (...) EXISTS shape.
    """
    conds = [ProducerLocation.kind.in_(("pickup", "market_stand"))]
    if cities:
        # `.lower()` on both sides mirrors _delivery_city_condition:274 so the
        # two city axes match case-identically.
        conds.append(or_(*[_city_matches(ProducerLocation.city, c) for c in cities]))  # type: ignore[arg-type]
    return Producer.locations.any(and_(*conds))


def site_orders_condition() -> ColumnElement[bool]:
    """MEH-4000 — the business takes orders on the site («הזמנה במהמקור»).

    SQL twin of product_order_menu.takes_orders, the answer the business page
    uses to offer «הוספה»: a live business (is_business: approved, kind
    'producer', not a test row) whose order settings are switched on and carry
    a business number, with one product the order menu lists (29/11) and a
    way to hand it over (MEH-4561). With the site flag off
    (PRODUCT_ORDERS_ENABLED, its default) the filter matches none.

    Python twin: attach_takes_site_orders_list (test_meh4000_site_orders_filter).
    """
    if not getattr(settings, "product_orders_enabled", False):
        return false()
    # Imported here: product_order_menu → indexnow → this module at import time.
    from app.services import product_order_menu as menu  # noqa: PLC0415

    takes = (
        select(ProducerOrderSettings.producer_id)
        .where(
            ProducerOrderSettings.producer_id == Producer.id,
            ProducerOrderSettings.enabled.is_(True),
            ProducerOrderSettings.business_id_number.isnot(None),
            ProducerOrderSettings.business_id_number != "",
            # 29/11: and one product the menu lists, under this row's licence.
            select(Product.id)
            .where(
                Product.producer_id == ProducerOrderSettings.producer_id,
                menu.menu_product_clause(ProducerOrderSettings.alcohol_licensed),
            )
            .exists(),
            menu.handover_clause(),  # MEH-4561: a way to hand the order over
        )
        .exists()
    )
    od = Producer.opening_date  # MEH-4571: no orders before opening_date
    return and_(is_business(), or_(od.is_(None), od <= israel_today()), takes)


def order_date_condition(db: Session, filters: dict[str, Any]) -> ColumnElement[bool]:
    """MEH-4074 «למתי?» — imported here: order_date_filter reads this module."""
    from app.services.order_date_filter import order_date_ids  # noqa: PLC0415

    ids = order_date_ids(db, filters)
    return Producer.id.in_(ids) if ids else false()


# MEH-2036: the OR-list cap for ?delivery_days=. Unlike _MAX_DELIVERY_CITIES
# (40, headroom over the largest region) this bound is EXACT: the vocabulary is
# closed at seven, so a longer list can only be duplicates or junk.
_MAX_DELIVERY_DAYS = len(DELIVERY_DAYS)


def _normalize_delivery_days(days: Any, day: str | None = None) -> list[str]:
    """MEH-2036: fold the plural `delivery_days` and the legacy singular
    `delivery_day` into one de-duplicated, bounded list.

    Precedence: `delivery_days` WINS when both are sent. Note this is the
    OPPOSITE winner to MEH-1487's delivery_city/delivery_cities pair, where the
    SINGULAR wins — there the plural is an internal region-fallback widening
    that must never override a user's explicit city, while here the plural IS
    the user's explicit multi-select and the singular is only a back-compat
    deep-link. Same shape of rule, deliberately inverted; do not "align" them.

    Order is preserved (first occurrence wins) so the generated SQL is stable
    for a given URL. Empty/blank entries are stripped, matching the
    delivery_cities guard at :511.
    """
    raw = days if days else ([day] if day else [])
    seen: list[str] = []
    for value in raw:
        if value and value.strip() and value not in seen:
            seen.append(value)
    return seen[:_MAX_DELIVERY_DAYS]


def _delivery_day_condition(
    days: list[str], city: str | None = None
) -> ColumnElement[bool]:
    """MEH-1645 v1 semantics: only EXPLICIT day rows match — nationwide
    producers and day-less rows ("בתיאום מראש") are excluded from day
    filtering; the integrity of "משלוח ביום X" beats recall.
    MEH-3511: a nationwide business whose zone row carries day X does match —
    the same explicit-row rule; its «כל הארץ» terms still never do.

    With a city, the city AND the day must match on the SAME delivery_areas
    row (one EXISTS). Two separate EXISTS would wrongly match a producer
    whose חיפה row is day-less while its עכו row is on שישי — the day
    promise would be attributed to the wrong city.

    MEH-2036: `days` is now a LIST and the day test is an IN — OR within the
    days, still AND-ed with the city inside the SAME single EXISTS, so the
    same-row guarantee above is unchanged. Selecting all seven days is NOT
    equivalent to clearing the filter: the predicate stays literal, so
    nationwide and day-less rows remain excluded. That is deliberate (the
    ticket's "literal semantics" decision) — a business that never named a day
    has made no day promise, whatever the caller selected.
    """
    # REUSES: the category block below — Category.id.in_ inside an EXISTS.
    # MEH-3484: a city delivered on several days matches on any of them;
    # delivery_day (the first day) keeps matching rows saved before the column.
    conds: list[ColumnElement[bool]] = [
        or_(
            DeliveryArea.delivery_day.in_(days),
            DeliveryArea.delivery_days.overlap(cast(days, ARRAY(String(10)))),
        )
    ]
    if city:
        conds.append(_city_matches(DeliveryArea.city, city))
    # MEH-2242: `offers_delivery` is conjoined here exactly as MEH-1848 did on
    # _delivery_city_condition (:305). A day row is delivery SCOPE, not a
    # delivery promise — a business that switched delivery off while its
    # delivery_areas rows stayed behind must not surface under «משלוח ביום X».
    # Measured before the fix: ?delivery_city=חיפה&delivery_days=שלישי → 3,
    # of which 2 carried offers_delivery=false; the city predicate alone was
    # already hiding them. `.is_(True)` for the same NULL reason as :302-304.
    return and_(
        Producer.offers_delivery.is_(True),
        Producer.delivery_areas.any(and_(*conds)),
    )


def _kosher_condition(kosher: bool) -> ColumnElement[bool]:
    """MEH-986 ch3b (P0 legal — חוק איסור הונאה בכשרות): the ?kosher filter is
    verified-only — it matches admin-verified kashrut (kashrut_verified_at,
    stamped by admin_kashrut.py:75), NEVER the free-text Producer.kosher.

    MEH-1260: expiry enforcement — an expired certificate no longer passes
    ?kosher=true (and lands in ?kosher=false, the exact complement). Legacy
    pre-expiry-era rows (NULL expires_at, non-null verified_at) stay valid.
    Naive utcnow matches how admin_kashrut.py:73 writes the timestamps.
    """
    if kosher:
        return and_(
            Producer.kashrut_verified_at.isnot(None),
            or_(
                Producer.kashrut_expires_at.is_(None),
                Producer.kashrut_expires_at > utc_now(),
            ),
        )
    return or_(
        Producer.kashrut_verified_at.is_(None),
        and_(
            Producer.kashrut_expires_at.isnot(None),
            Producer.kashrut_expires_at <= utc_now(),
        ),
    )


# MEH-1881: the Israel weekday names `order_window` is keyed by. Index-aligned
# with schemas._ORDER_WINDOW_DAYS and with lib/order-window-status.js ORDER_DAY_KEYS, so
# index 0 means Sunday on every axis in the codebase.
_ORDER_DAY_KEYS = (
    "sunday",
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
)

# MEH-1881: "is this business inside a declared ordering range right now?".
#
# `[*]` is what makes this work against BOTH stored shapes. `order_window[day]`
# is a LIST of ranges since MEH-1869, but rows written before that cutover still
# hold a single dict, and `_order_window_validator` only normalises on WRITE —
# so a row never re-saved is still the old shape. In jsonpath's default LAX mode
# `[*]` auto-wraps a non-array, so one expression covers both. That is measured,
# not assumed: against `{"sunday":{"open":"09:00","close":"13:00"}}` this returns
# true at 10:00 and false at 13:00, identically to the list form.
#
# Boundaries are `open <= now < close`: a business is open AT its opening minute
# and closed AT its closing minute. Zero-padded "HH:MM" compares correctly as
# plain text, which is why the value is passed as a string and not parsed.
#
# The time and day are passed as jsonpath VARIABLES, never interpolated into the
# expression — the expression itself is a constant.
_OPEN_NOW_JSONPATH = "$.%s[*] ? (@.open <= $now && @.close > $now)"

# MEH-1889 chunk B (MEH-2264): the same predicate over TODAY's override. The
# subject is `special_hours -> '<today>' -> 'ranges'`, selected with SQLAlchemy's
# JSONB subscript operators so the date travels as a bind parameter and this
# expression stays a constant — same discipline as the weekly path above, where
# only the day NAME (from a fixed tuple) is ever interpolated. `ranges: []`
# gives an empty array, over which `[*]` matches nothing → closed.
_OPEN_NOW_OVERRIDE_JSONPATH = "$[*] ? (@.open <= $now && @.close > $now)"


def _open_for_orders_now_condition(open_now: bool) -> ColumnElement[bool]:
    """MEH-1881: match on the DECLARED ordering window, not on opening_hours.

    The two are different facts (`opening_hours` is when the shop is staffed;
    `order_window` is when the owner said she takes orders) and this product's
    conversion event is a WhatsApp message, not a visit.

    A producer with `order_window IS NULL` has declared nothing, so it can be
    neither open nor closed by this filter. `jsonb_path_exists(NULL, ...)` is
    NULL rather than false, so both branches use `IS TRUE` / `IS NOT TRUE`
    instead of `== True` / `!= True` — with a bare boolean comparison the NULL
    rows would silently vanish from BOTH sides of the filter.

    MEH-1889 chunk B (MEH-2264): `special_hours` is ORDER-AXIS AUTHORITATIVE on
    the one date it names (Sapir's ruling א). If today's ISO date is a key, that
    entry's `ranges` decide and the weekly day is not consulted — `[]` means
    closed even on a weekly-open day, and a range means open even on a
    weekly-closed day. No key for today → the weekly answer, byte-identical to
    before. An override with NO weekly window is still a declaration, so such a
    producer lands on the closed side rather than vanishing from both — the CASE
    only falls through to the weekly (NULL-propagating) branch when today has
    no override. Past dates need no reader-side filter here: the lookup is by
    today's key alone, so a stale date is simply never read.
    """
    # `israel_now` is the codebase's canonical Asia/Jerusalem primitive, and
    # going through it rather than building a datetime here is what makes the
    # filter testable: a test freezes it with
    # `monkeypatch.setattr(producer_listing, "israel_now", ...)`, the same
    # idiom test_availability_validation.py uses for `israel_today`.
    now = israel_now()
    now_vars = func.jsonb_build_object("now", now.strftime("%H:%M"))
    # weekday() is Monday=0; order_window is keyed Sunday-first.
    day_key = _ORDER_DAY_KEYS[(now.weekday() + 1) % 7]
    weekly = func.jsonb_path_exists(
        Producer.order_window,
        cast(_OPEN_NOW_JSONPATH % day_key, JSONPATH),
        now_vars,
    )
    today_key = now.date().isoformat()
    override = func.jsonb_path_exists(
        Producer.special_hours[today_key]["ranges"],
        cast(_OPEN_NOW_OVERRIDE_JSONPATH, JSONPATH),
        now_vars,
    )
    # `has_key` on a NULL column is NULL, and CASE treats a NULL condition as
    # not-taken, so a producer with no overrides at all takes the weekly branch.
    # The CASE is load-bearing, not style: PostgreSQL evaluates a THEN arm only
    # when its WHEN is true, so `override` is never computed against a NULL or
    # key-less column. Do not "simplify" it into a bare OR/COALESCE that would
    # evaluate the subscript path on every row.
    matches = case((Producer.special_hours.has_key(today_key), override), else_=weekly)
    return matches.is_(True) if open_now else matches.isnot(True)


def _apply_scalar_filters(  # noqa: C901, PLR0912, PLR0915  # 15 boolean filter pairs by design (MEH-1438 added the vegetarian OR-branch) — _SIMPLE_FILTERS / _DIETARY_FILTERS dispatch tables + structurally distinct query branches (vegetarian / kosher / verified [MEH-766] / category / delivery / city). Refactor would fragment coherent listing logic.
    q: "Query[Any]", count_q: "Query[Any]", **filters: Any
) -> tuple["Query[Any]", "Query[Any]"]:
    """Apply the 14 boolean/scalar filter pairs to both queries."""
    # Simple equality filters — driven from _SIMPLE_FILTERS so each new
    # boolean column needs only an extra row, not a new branch.
    for key, attr in _SIMPLE_FILTERS:
        val = filters.get(key)
        if val is None:
            continue
        col = getattr(Producer, attr)
        q = q.filter(col == val)
        count_q = count_q.filter(col == val)

    # MEH-1287 chunk B — the seasonal homepage module. `?in_season=true` means
    # "an editor marked this business as in season and the mark has not
    # expired": `in_season_until >= israel_today()`, inclusive, an Israel
    # calendar day (the column is a DATE for exactly that reason — chunk A).
    #
    # The expiry half is the whole design. A boolean would have to be cleared
    # by hand at the end of every season, and the predictable failure is a flag
    # left on: a seasonal farmer whose page says "in season" in February. Here
    # a stale mark simply stops matching, with nobody remembering anything.
    #
    # Written as an explicit NOT-NULL conjunction rather than the bare
    # comparison because SQL three-valued logic would otherwise drop unmarked
    # producers from BOTH halves: `NULL >= date` is NULL, and so is its
    # negation, so `?in_season=false` would silently exclude the very rows it
    # most obviously describes. `is_not(None)` is never NULL, so the negation
    # of the conjunction is always true or false and the two halves partition
    # the table. Asserted in both directions in the chunk-B tests.
    in_season = filters.get("in_season")
    if in_season is not None:
        # MEH-4406: the editor's mark OR the category's calendar season, the
        # same rule as the card's «בעונה» badge (cert_badges.SEASON_MONTHS).
        season_cond = in_season_now_clause()
        q = q.filter(season_cond if in_season else ~season_cond)
        count_q = count_q.filter(season_cond if in_season else ~season_cond)

    # MEH-293 — dietary flag filter via EXISTS subquery on products.
    # `?vegan=true` matches producers with at least one is_vegan=TRUE product;
    # `?vegan=false` matches producers with no such product. The 7-day
    # overlap migration backfilled `products.is_vegan = producers.vegan` so
    # the matched set is identical on day 1 (modulo producers who had the
    # flag set but zero products — they correctly drop out per MEH-293).
    for key, _prod_attr in _DIETARY_FILTERS:
        val = filters.get(key)
        if val is None:
            continue
        cond = diet_axis_condition(key)
        q = q.filter(cond if val else ~cond)
        count_q = count_q.filter(cond if val else ~cond)

    # MEH-1508 chunk 3ב — the 100% axes, filtered on the DECLARATION ALONE
    # (for vegetarian_all, either declaration; see _SCOPE_ALL_FILTERS).
    #
    # Deliberately not folded into the loop above, and the difference is the
    # whole point of the axis: `?vegan=true` means "at least one vegan product
    # OR a 100% declaration" (chunk 3א), while `?vegan_all=true` means only the
    # declaration. A bakery with one vegan cookie satisfies the first and must
    # NOT satisfy the second — that distinction is what the card exists to give
    # a consumer, so the two axes cannot share a branch.
    #
    # `false` is the strict complement (`!= 'all'`), which therefore includes
    # both `some` and `unknown`. `unknown` is the column default, so the
    # complement is "every business that has not declared 100%", not "every
    # business that declared it is not 100%" — those differ, and the honest one
    # is the former: we have no signal for the latter.
    for key, scope_attrs in _SCOPE_ALL_FILTERS:
        val = filters.get(key)
        if val is None:
            continue
        cond = or_(*(getattr(Producer, attr) == "all" for attr in scope_attrs))
        q = q.filter(cond if val else ~cond)
        count_q = count_q.filter(cond if val else ~cond)

    # MEH-1438 — vegetarian axis. A vegan product is vegetarian by definition,
    # so ?vegetarian=true matches a producer with at least one product that is
    # is_vegetarian OR is_vegan (the owner needn't mark both); ?vegetarian=false
    # is the complement (no such product). Kept out of _DIETARY_FILTERS because
    # that table maps a single column — this is a two-column OR condition.
    vegetarian = filters.get("vegetarian")
    if vegetarian is not None:
        veg_cond = diet_axis_condition("vegetarian")
        q = q.filter(veg_cond if vegetarian else ~veg_cond)
        count_q = count_q.filter(veg_cond if vegetarian else ~veg_cond)

    # MEH-2272 (MEH-1854 chunk 3b): the legacy boolean alias that MEH-2271
    # mapped onto availability_state is gone. The router no longer declares
    # the parameter, so nothing reaches this function under that key.

    # MEH-291 Phase 3 — default-hide on_vacation. When the caller does NOT
    # explicitly filter by availability_state, exclude vacation producers from
    # the default listing (still reachable via direct slug / favorites / an
    # explicit ?availability_state=on_vacation). User-visible behavior shift
    # bundled with the Phase 3 frontend per Q2a.
    # MEH-1986: the condition itself moved to catalog_default_availability_condition()
    # above so the four sibling count/city/random endpoints apply the same rule
    # rather than re-deriving it. The `is None` gate stays HERE — it is this
    # function's opt-out (an explicit ?availability_state), and the siblings
    # take no such parameter.
    if filters.get("availability_state") is None:
        q = q.filter(catalog_default_availability_condition())
        count_q = count_q.filter(catalog_default_availability_condition())

    # MEH-986 ch3b + MEH-1260: verified-only kosher filter with expiry
    # enforcement — extracted to _kosher_condition (PLR0915 headroom).
    kosher = filters.get("kosher")
    if kosher is not None:
        kosher_cond = _kosher_condition(kosher)
        q = q.filter(kosher_cond)
        count_q = count_q.filter(kosher_cond)
    q, count_q = apply_declared_filters(q, count_q, filters)  # MEH-4367, MEH-4368

    # MEH-1881: opt-in "open for orders now". Absent → not referenced at all, so
    # the default listing is byte-identical. # REUSES: the kosher block above —
    # presence/absence pattern, filter BOTH q and count_q (a filter applied to
    # only one makes the page and its x-total-count disagree).
    open_for_orders_now = filters.get("open_for_orders_now")
    if open_for_orders_now is not None:
        open_now_cond = _open_for_orders_now_condition(open_for_orders_now)
        q = q.filter(open_now_cond)
        count_q = count_q.filter(open_now_cond)

    # MEH-766: ?verified filters on verified_at (document-verified, MEH-762),
    # NOT the legacy is_verified boolean. # REUSES: kosher block above —
    # presence/absence pattern, filter BOTH q and count_q.
    # MEH-2520: "verified" now also needs the captured licence not to have
    # lapsed — the same predicate the public badge uses
    # (services/verification_status.py), so the filter and the badge cannot
    # disagree about one business.
    verified = filters.get("verified")
    if verified is not None:
        verified_cond = verified_current_condition(Producer)
        if not verified:
            verified_cond = ~verified_cond
        q = q.filter(verified_cond)
        count_q = count_q.filter(verified_cond)

    # MEH-1465: category filter is now OR over a list of ids. An EXISTS
    # (Producer.categories.any) replaces the prior JOIN — a producer linked to
    # two of the selected categories would otherwise appear TWICE in the full
    # SELECT (the JOIN fans out one row per matching producer_categories row;
    # count_q was already DISTINCT, so page and count would disagree). EXISTS
    # matches at most once regardless of how many ids overlap. `category` may be
    # a bare int from a legacy single-value call — normalize to a list.
    # REUSES: the dietary EXISTS pattern above (Producer.products.any).
    category = filters.get("category")
    if category:
        category_ids = category if isinstance(category, list) else [category]
        cat_cond = Producer.categories.any(Category.id.in_(category_ids))
        q = q.filter(cat_cond)
        count_q = count_q.filter(cat_cond)

    delivery_city = filters.get("delivery_city")
    delivery_cities = filters.get("delivery_cities")
    has_delivery = filters.get("has_delivery")
    pickup_points = filters.get("pickup_points")  # MEH-2046
    on_site = filters.get("on_site")  # MEH-2598
    # MEH-1645: single canonical day (router 422s anything else). When a city
    # is present the combined condition REPLACES _delivery_city_condition —
    # v1 deliberately drops the nationwide OR-branch (no explicit day row =
    # no day promise), so the shared MEH-1487 helper is untouched.
    # MEH-2036: one normalized list feeds every branch below — the plural
    # ?delivery_days= wins over the legacy singular ?delivery_day=, which keeps
    # working for old shared deep-links. An empty result (no days sent, or only
    # blanks) falls through to the plain city path, so `.in_([])` — which is a
    # false predicate and would blank the grid — is never constructed.
    delivery_days = _normalize_delivery_days(
        filters.get("delivery_days"), filters.get("delivery_day")
    )
    # MEH-2046: the four delivery axes below still resolve to AT MOST ONE
    # condition — their precedence ladder is unchanged — but that result is now
    # held rather than applied, because pickup is a PEER of the whole ladder,
    # not another rung on it. Both arms are OR-ed and applied once at the end.
    # Two consequences, both deliberate:
    #   - `?pickup_points=true` can no longer be swallowed by a city/day filter
    #     the way `has_delivery` silently was (it was the last elif).
    #   - with pickup absent, exactly one condition is applied and the emitted
    #     SQL is byte-identical to the pre-2046 chain.
    delivery_scope_cond = None
    # The cities that scope the pickup arm (MEH-2046 decision 4). `city`
    # (Producer.city) is deliberately NOT one of them: that axis is AND-ed
    # separately below and says where the business IS, not where it serves.
    scope_cities = None
    if delivery_city:
        scope_cities = [delivery_city]
        if delivery_days:
            delivery_scope_cond = _delivery_day_condition(delivery_days, delivery_city)
        else:
            # MEH-1255: nationwide producers now match any delivery_city EXCEPT
            # their exclusion list ("לכל הארץ חוץ מ:"). EXISTS (.any()) is used
            # so the OR branch isn't swallowed by join semantics; for area-based
            # producers the result set is identical. Extracted to
            # _delivery_city_condition so MEH-1487's OR-list reuses it verbatim.
            delivery_scope_cond = _delivery_city_condition(delivery_city)
    elif delivery_days:
        # Day(s) without a city — every explicit row on any selected day, any city.
        delivery_scope_cond = _delivery_day_condition(delivery_days)
    elif delivery_cities:
        # MEH-1487: region fallback — OR the SAME per-city condition across
        # the region's cities (nationwide-minus-excluded honoured per city).
        # MEH-2036: the day axis is deliberately NOT threaded here. The fallback
        # is an editorial "businesses that reach your area" discovery section,
        # not a delivery-eligibility check (see the frontend note at
        # use-home-page.js), so narrowing it by day would shrink a list whose
        # whole purpose is to be a wider net after the strict query returned 0.
        # Cap + empty-strip guard bound a hostile / malformed list.
        cities: list[Any] | None = [c for c in delivery_cities if c and c.strip()][
            :_MAX_DELIVERY_CITIES
        ]
        if cities:
            scope_cities = cities
            delivery_scope_cond = or_(*[_delivery_city_condition(c) for c in cities])
    elif has_delivery:
        # MEH-1836: was a bare delivery_areas.any(), which nationwide producers
        # can never satisfy — see _has_delivery_condition for why the exclusion
        # list is not consulted on this axis.
        delivery_scope_cond = _has_delivery_condition()

    if scope_cities is None and (filters.get("near_city") or "").strip():
        # MEH-2602: with only the map's city filter active, a pickup point
        # counts when it is in that city — same reading as a delivery city.
        scope_cities = [filters["near_city"].strip()]
    # MEH-4222 (Sapir 03/12): «איסוף עצמי» means "I go to them", so it also
    # matches a walk-in store; the separate «חנות עם שעות פתיחה» chip left
    # every surface. `?on_site=true` still answers for old shared links.
    # The store arm follows the same city scope as the pickup rows
    # (store_condition.walk_in_store_condition, review finding).
    store_cond = walk_in_store_condition(scope_cities)
    pickup_cond = (
        or_(_pickup_condition(scope_cities), store_cond) if pickup_points else None
    )
    # MEH-2598: a third peer of the service group, OR-ed like pickup.
    on_site_cond = _on_site_condition() if on_site else None
    service_conds = [
        c for c in (delivery_scope_cond, pickup_cond, on_site_cond) if c is not None
    ]
    if service_conds:
        # or_() over a single clause would render it unchanged, but the explicit
        # branch keeps "one filter sent → pre-2046 SQL" true by construction
        # rather than by trusting a library detail.
        service_group = (
            or_(*service_conds) if len(service_conds) > 1 else service_conds[0]
        )
        q = q.filter(service_group)
        count_q = count_q.filter(service_group)

    city = filters.get("city")
    if city:
        q = q.filter(_city_matches(Producer.city, city))
        count_q = count_q.filter(_city_matches(Producer.city, city))

    # MEH-2790: OR over several cities, for the category x region landing
    # pages — a region is 7 to 18 towns, and `city` takes exactly one.
    #
    # The per-city condition is `_located_in_city_condition` (:445), i.e. the
    # business IS there: its own city OR any of its location rows (store,
    # pickup point, market stand). That is the same reading `near_city` uses,
    # and the right one for "bakeries in Haifa" — a business registered in one
    # town that keeps a market stall in Haifa belongs on Haifa's page.
    #
    # AND-ed like `city` and `near_city`, so it narrows whatever the service
    # ladder above produced and combines with `category`.
    #
    # Capped at _MAX_DELIVERY_CITIES and empty-stripped, exactly like the
    # MEH-1487 `delivery_cities` list: same shape of input, same hostile-caller
    # bound. Over the cap the router 422s rather than silently truncating.
    cities = filters.get("cities")
    if cities:
        clean = [c for c in cities if c and c.strip()][:_MAX_DELIVERY_CITIES]
        if clean:
            located = or_(*[_located_in_city_condition(c) for c in clean])
            q = q.filter(located)
            count_q = count_q.filter(located)

    near_city = (filters.get("near_city") or "").strip()
    if near_city:
        # MEH-2602: AND-ed like `city`, so it narrows whatever the service
        # ladder above produced (a delivery_city sent alongside still applies).
        near_cond = _near_city_condition(near_city)
        q = q.filter(near_cond)
        count_q = count_q.filter(near_cond)

    return q, count_q


def _token_search_filter(db: Session, token: str) -> ColumnElement[bool]:
    """MEH-1664 — the match condition for ONE search token.

    OR across the seven searchable sources (tagline added by MEH-2478); within each source, OR across the
    token's variants. The caller AND-s one of these per token.

    Every pattern comes from token_patterns (escape_like-escaped); the
    escape=LIKE_ESCAPE below is the other half of that contract (MEH-1176).
    """
    patterns = token_patterns(token)

    def _any(*columns: Any) -> ColumnElement[bool]:
        return or_(
            *[
                column.ilike(pattern, escape=LIKE_ESCAPE)
                for pattern in patterns
                for column in columns
            ]
        )

    has_category = (
        db.query(ProducerCategory)
        .join(Category, Category.id == ProducerCategory.category_id)
        .filter(
            ProducerCategory.producer_id == Producer.id,
            _any(Category.name),
        )
        .exists()
    )
    # MEH-1664: description joins name here. /search has always matched a
    # product on either column (search.py products sub-query); this path only
    # matched the name, so a producer whose catalog mentioned the term only in
    # a product description was reachable from /search but not /producers?q=.
    has_product = (
        db.query(Product)
        .filter(
            Product.producer_id == Producer.id,
            Product.on_public_page(),  # MEH-2312 drafts, MEH-3926 hidden
            _any(Product.name, Product.description),
        )
        .exists()
    )
    # MEH-1488: EXISTS on delivery_areas.city — same pattern as has_category /
    # has_product. Matches a producer that delivers to the searched city even
    # when its own Producer.city differs (the exact-match delivery_city filter
    # in _apply_scalar_filters is a separate, stricter path).
    has_delivery_city = (
        db.query(DeliveryArea)
        .filter(
            DeliveryArea.producer_id == Producer.id,
            _any(DeliveryArea.city),
        )
        .exists()
    )
    # MEH-2478: short_description (the card tagline) joins name/description —
    # a business is findable by the one line it chose to describe itself.
    return (
        _any(
            Producer.name,
            Producer.description,
            Producer.short_description,
            Producer.city,
        )
        | has_category
        | has_product
        | has_delivery_city
    )


def _apply_search_filter(
    db: Session,
    q: "Query[Any]",
    count_q: "Query[Any]",
    search_q: str | None,
    *,
    geo_search: bool,
) -> tuple["Query[Any]", "Query[Any]"]:
    """MEH-99 cross-field search: name · description · tagline (MEH-2478) · city · category names · product names + descriptions · delivery cities.

    Adds relevance ordering in non-geo mode (exact-match first, then
    prefix, then rating, then created_at) — geo mode keeps distance ASC.

    MEH-1488: the search also matches a business's delivery_areas.city, so
    `q=<city>` surfaces a producer that DELIVERS to that city even when its
    own Producer.city differs (the city the owner typed under "אזורי משלוח").

    MEH-1664: matching is per token, not one literal substring. Each token
    contributes its own OR-over-all-seven-sources condition and the tokens are
    AND-ed, so "גבינה עיזים" matches a product named "גבינת עיזים" in either
    word order while "גבינה חיפה" does NOT match a Tel-Aviv cheese business.
    The has_product EXISTS also covers Product.description now, so this path
    and /search agree on what a product match is.
    """
    if not (search_q and search_q.strip()):
        return q, count_q

    clean = search_q.strip()

    # MEH-4095: city / delivery / filler words are read as what they mean
    # (services/natural_search.py); plain words keep the per-token match.
    from app.services.natural_search import search_condition

    token_filter = search_condition(db, clean)
    if token_filter is not None:
        # Both queries, always — a filter on q that misses count_q reopens the
        # Postgres 500 / count-mismatch trap in _build_base_queries' docstring.
        q = q.filter(token_filter)
        count_q = count_q.filter(token_filter)

    if not geo_search:
        q = q.order_by(False).order_by(
            (func.lower(Producer.name) == clean.lower()).desc(),
            Producer.name.ilike(f"{escape_like(clean)}%", escape=LIKE_ESCAPE).desc(),
            Producer.avg_rating.desc(),
            Producer.created_at.desc(),
        )

    return q, count_q


def _log_search(db: Session, search_q: str | None, total_count: int) -> None:
    """MEH-99 — log every search (zero AND non-zero).

    Zero-result rows are used for discovery. (Non-zero rows fed
    /search/trending until MEH-3257 removed it.) MEH-267: ORM insert (not raw SQL) so id +
    searched_at come from Python-side model defaults — alembic baseline
    has no server_default on these columns.

    Side-effect only — exceptions are swallowed so a SearchQuery write
    failure can never break the listing response.
    """
    if not (search_q and search_q.strip()):
        return
    try:
        db.add(SearchQuery(query=search_q.strip()[:200], results_count=total_count))
        db.commit()
    except Exception:
        db.rollback()
        logger.warning("[producers] search_queries INSERT failed", exc_info=True)


def _finalize_results(
    q: "Query[Any]", db: Session, *, with_distance: bool, limit: int, offset: int
) -> list[Any]:
    """Paginate, geo-dedup, attach badges + favorites. Returns the row list.

    `with_distance` is True for every query that selects `(Producer,
    distance_km)` rather than a bare `Producer`: the geo path, and since
    MEH-1829 the non-geo `sort=distance` path, which has the same two-entity
    shape. Unlike geo mode the distance there CAN be NULL (a coordinate-less
    producer is sorted last, not filtered out), hence the None guard on the
    round(). (This parameter was `geo_search` before MEH-1829 — renamed
    because the branch is about the row shape, not about geo mode.)
    """
    if with_distance:
        # A multi-entity query combined with joinedload on a collection
        # relationship (categories) can emit duplicate rows — the legacy
        # Query identity-map dedupe only applies to single-entity queries.
        # De-dupe by producer id while preserving the distance-ASC order.
        seen: set[Any] = set()
        results: list[Any] = []
        # Slice at the SQL layer: offset first, then limit.
        for producer, distance_km in q.offset(offset).limit(limit).all():
            if producer.id in seen:
                continue
            seen.add(producer.id)
            # Attach computed distance so Pydantic's from_attributes picks
            # it up in ProducerListOut.
            producer.distance_km = (
                round(float(distance_km), 2) if distance_km is not None else None
            )
            attach_badge_fields(producer)
            results.append(producer)
        attach_favorites_counts(results, db)
        attach_page_badges(results, db)  # MEH-2716 · MEH-4159
        attach_rescue_today(results, db)  # MEH-3824
        attach_offer_flags(results, db)  # MEH-3824 map switches
        _attach_site_orders(results, db)  # MEH-4000
        return results

    rows = q.offset(offset).limit(limit).all()
    for p in rows:
        attach_badge_fields(p)
    attach_favorites_counts(rows, db)
    attach_page_badges(rows, db)  # MEH-2716 · MEH-4159
    attach_rescue_today(rows, db)  # MEH-3824
    attach_offer_flags(rows, db)  # MEH-3824 map switches
    _attach_site_orders(rows, db)  # MEH-4000
    return rows


def _attach_site_orders(producers: list[Any], db: Session) -> None:
    """MEH-4000: `takes_site_orders` on each card of the page. Imported here,
    not at the top: product_order_menu -> indexnow -> this module."""
    from app.services.product_order_menu import attach_takes_site_orders_list

    attach_takes_site_orders_list(producers, db)


def _distance_sort_origin(
    sort: str | None, lat: float | None, lng: float | None, *, geo_search: bool
) -> tuple[float, float] | None:
    """MEH-1829: the (lat, lng) origin for `sort=distance`, or None.

    A distance sort needs an origin but must NOT enter geo mode — geo mode
    filters `<= radius_km`, and a sort may never hide a row. lat/lng present
    WITHOUT radius_km is exactly that shape. The router already 422s a
    distance sort missing either coordinate; the guard here keeps a direct
    service call (tests) from ordering on a half-specified point.
    """
    if sort != "distance" or geo_search:
        return None
    if lat is None or lng is None:
        return None
    return (lat, lng)


def build_producers_query(db: Session, **filters: Any) -> tuple[list[Producer], int]:
    """Run the producers list query.

    Returns (results, total_count). Caller is responsible for setting
    the X-Total-Count response header — the service stays HTTP-agnostic.

    Expected keys in **filters: lat, lng, radius_km, require_physical,
    category, delivery_city, delivery_cities, delivery_day (MEH-1645 — one
    canonical Hebrew day; explicit-row matching only), delivery_days (MEH-2036 —
    OR-list of the same vocabulary; WINS over delivery_day when both are
    present), has_delivery, verified, kosher, city, near_city (MEH-2602),
    grass_fed, gluten_free, vegan, vegetarian, lactose_free, no_added_sugar,
    low_carb (MEH-1934), allergen_free (MEH-4360), sort, search_q, limit,
    offset, exclude, ids (MEH-4369), created_before (MEH-2109), log_search (MEH-4562).
    (MEH-1259: `organic` removed — the public ?organic filter is gone.)
    (MEH-1282: `require_physical` — geo-only opt-in for the has_physical_location
    filter; default False so delivery-only producers appear in geo results.)
    """
    lat = filters.get("lat")
    lng = filters.get("lng")
    radius_km = filters.get("radius_km")
    require_physical = filters.get("require_physical", False)
    sort = filters.get("sort")
    search_q = filters.get("search_q")
    limit = filters.get("limit", 100)
    offset = filters.get("offset", 0)
    exclude = filters.get("exclude")

    geo = (
        (lat, lng, radius_km)
        if (lat is not None and lng is not None and radius_km is not None)
        else None
    )
    geo_search = geo is not None
    sort_origin = _distance_sort_origin(sort, lat, lng, geo_search=geo_search)

    def _queries(text: str | None) -> tuple["Query[Any]", "Query[Any]"]:
        q, count_q = _build_base_queries(
            db,
            geo=geo,
            sort=sort,
            require_physical=require_physical,
            sort_origin=sort_origin,
            near_city=(filters.get("near_city") or "").strip() or None,
        )
        q, count_q = _apply_scalar_filters(q, count_q, **filters)
        # MEH-4000: «הזמנה במהמקור» — AND-ed, like verified.
        if filters.get("site_orders"):
            site_cond = site_orders_condition()
            q, count_q = q.filter(site_cond), count_q.filter(site_cond)
        # MEH-4074: «למתי?» — an open order slot that date, for the fulfilment
        # the rest of the request asked for (services/order_date_filter.py).
        if filters.get("order_date"):
            date_cond = order_date_condition(db, filters)
            q, count_q = q.filter(date_cond), count_q.filter(date_cond)
        # MEH-3824: the map's offer switches — a business with ANY asked kind
        # (OR within the group, AND with every other filter).
        offer_cond = offer_condition(db, [k for k in OFFER_KEYS if filters.get(k)])
        if offer_cond is not None:
            q, count_q = q.filter(offer_cond), count_q.filter(offer_cond)
        q, count_q = _apply_search_filter(db, q, count_q, text, geo_search=geo_search)

        q, count_q = apply_extra_filters(q, count_q, filters)  # MEH-4360, MEH-4369
        # MEH-102 — exclude a specific producer (used by similar-producers widget).
        if exclude is not None:
            q = q.filter(Producer.id != exclude)
            count_q = count_q.filter(Producer.id != exclude)
        # MEH-2109: the cursor's snapshot (services/list_changes.py).
        q, count_q = apply_time_window(q, count_q, filters)
        return q, count_q

    q, count_q = _queries(search_q)
    # MEH-23 — total BEFORE applying limit/offset so the frontend can render
    # "X מתוך Y" and numbered pagination.
    total_count = count_q.scalar() or 0
    # MEH-3415 — nothing for the query as typed: re-read it on the other
    # keyboard layout ("sca" -> "דבש") and try once, with every other filter
    # unchanged. Only on a miss, so a real word with results is never rewritten.
    # MEH-4095: dropping words is NOT done here (only routers/search.py).
    # MEH-4562: spelling is corrected after this, in search_service.search_result.
    if total_count == 0 and search_q:
        alternative = layout_alternative(search_q.strip())
        if alternative:
            alt_q, alt_count_q = _queries(alternative)
            alt_total = alt_count_q.scalar() or 0
            if alt_total:
                q, count_q, total_count = alt_q, alt_count_q, alt_total
    # Logged as typed; a spelling re-run passes log_search=False (MEH-4562).
    if filters.get("log_search", True):
        _log_search(db, search_q, total_count)
    results = _finalize_results(
        q,
        db,
        with_distance=geo_search or sort_origin is not None,
        limit=limit,
        offset=offset,
    )
    return results, total_count
