"""
Module:   admin_dashboard
Purpose:  The numbers behind the admin home (`GET /admin/dashboard`) and the
          admin analytics page (`GET /admin/analytics`).
Touches:  read-only queries over producers, users, categories, favourites,
          producer_locations, producer_page_views, search_queries and the
          moderation queues.
Does NOT: check the caller is an admin — the router does (`require_admin`).
          Writes nothing.
Related:  backend/app/routers/admin_extra.py (the two handlers that call this)
History:  MEH-3538 (moved here unchanged from routers/admin_extra.py);
          MEH-4098 (search_misses); refs MEH-2109, 20/12/2026 (site_orders:
          were there real orders through the site); refs MEH-4896, 27/12/2026
          (product_discounts: how many businesses use a discount)
"""

from datetime import datetime, timedelta, timezone
from typing import Any, cast

from sqlalchemy import func, or_
from sqlalchemy.orm import Session, selectinload

from app.market import MARKET  # MEH-4444
from app.models.utc_datetime import market_wall_clock
from app.models import (
    ProductOrder,
    Category,
    Event,
    Experience,
    Favorite,
    Producer,
    ProducerLocation,
    ProducerPageView,
    Product,
    Report,
    SearchQuery,
    User,
)
from app.models.models import (
    CategoryRequest,
    GroupBuy,
    KashrutBadgeRequest,
    OutboundMessage,
    ProducerNameChangeRequest,
    ProducerRecipe,
)

from app.models.product_orders import NOT_A_SALE
from app.services import agent_usage, product_multi_buy, product_sale
from app.services.analytics import (
    count_by_town,
    israel_day_of,
    server_health,
    unique_views_count,
)
from app.services.producer_listing import (  # MEH-2459
    is_business,
    not_test_producer,
)
from app.services.whatsapp import undelivered_predicate
from app.services.count_start import counted  # MEH-4467
from app.utils.clock import ISRAEL_TZ, israel_today, utc_now


def primary_location_points(db: Session, *, limit: int | None = None) -> list[Any]:
    """(producer_id, name, lat, lng) for every approved business that has a
    primary `producer_locations` row with usable coordinates.

    MEH-1938 chunk 5a (Contract): the two admin map surfaces used to read
    `Producer.lat/lng`. Those columns are the Contract target — every other
    reader has moved to the location rows, the geo query and the submit gate
    lost their fallback to them in this same chunk, and chunk 5b drops them.
    Reading the PRIMARY row (not MIN over all rows) keeps the shape the admin
    pages already render: one point per business, at its main location.

    Inner join on purpose: a business with no primary row, or a primary row
    with a cleared pin (the admin path mirrors a clear onto the row rather
    than deleting it — producer_queries.upsert_primary_branch_location),
    has no point to plot and drops out. That is what a NULL column did
    before, plus one population the column never expressed: rows that exist
    but none flagged primary. By the STRICT ruling (02/09) that is a data
    defect to surface, not to paper over with "any row".

    # DO NOT fall back to Producer.lat/lng here — that is the read chunk 5a
    #        exists to remove, and chunk 5b's revision assumes zero readers.
    """
    q = (
        db.query(Producer.id, Producer.name, ProducerLocation.lat, ProducerLocation.lng)
        .join(ProducerLocation, ProducerLocation.producer_id == Producer.id)
        .filter(
            is_business(),  # MEH-2459
            ProducerLocation.is_primary.is_(True),
            ProducerLocation.lat.isnot(None),
            ProducerLocation.lng.isnot(None),
        )
    )
    if limit is not None:
        q = q.limit(limit)
    return cast(list[Any], q.all())


def last_six_months(now: datetime) -> list[tuple[datetime, datetime]]:
    """[(month_start, next_month_start)] for the last 6 months, oldest first.

    A month starts at 00:00 on day 1 (UTC). `now.replace(day=1)` alone kept the
    request's time of day, so whatever was created on day 1 before that hour
    counted in the month before — on day 1 itself, everything created that day.
    """
    # Step back one calendar month at a time: fixed 30-day steps skipped
    # February and doubled a neighbour whenever it was in the window.
    ref = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    starts = [ref]
    for _ in range(5):
        ref = (ref - timedelta(days=1)).replace(day=1)
        starts.append(ref)
    return [(s, (s + timedelta(days=32)).replace(day=1)) for s in reversed(starts)]


def counts_per_bucket(
    db: Session,
    id_col: Any,
    created_col: Any,
    buckets: list[tuple[datetime, datetime]],
    *filters: Any,
) -> list[int]:
    """One SELECT for every bucket: count(id) FILTER (WHERE start <= created < end).

    MEH-2553: was one count query per month (Sentry N+1 MEHAMAKOR-BACKEND-25/-1N).
    Same half-open boundaries as before, so the numbers cannot move.
    """
    q = db.query(
        *[
            func.count(id_col).filter(created_col >= start, created_col < end)
            for start, end in buckets
        ]
    )
    if filters:
        q = q.filter(*filters)
    return [int(n or 0) for n in q.one()]


def build_analytics(db: Session) -> dict[str, Any]:
    """Compact analytics for the admin dashboard (`GET /admin/analytics`)."""
    now = utc_now()

    # Time series: producers/users per month for last 6 months
    buckets = last_six_months(now)
    producer_counts = counts_per_bucket(
        db,
        Producer.id,
        Producer.created_at,
        buckets,
        Producer.kind == "producer",  # MEH-2465
        # Refs MEH-2109 (20/12): seeded test businesses and test users are
        # not growth. The analytics cards that list businesses already leave
        # them out (is_business()); the admin home's totals still count them.
        Producer.is_test.isnot(True),
    )
    user_counts = counts_per_bucket(
        db, User.id, User.created_at, buckets, User.is_test.isnot(True)
    )
    months = [
        {"month": ref.strftime("%Y-%m"), "producers": p, "users": u}
        for (ref, _), p, u in zip(buckets, producer_counts, user_counts)
    ]

    # Producers per category
    cat_rows = (
        db.query(Category.name, Category.emoji, func.count(Producer.id))
        .join(Category.producers)
        .filter(is_business())  # MEH-2459
        .group_by(Category.id, Category.name, Category.emoji)
        .order_by(func.count(Producer.id).desc())
        .all()
    )
    by_category = [
        {"name": name, "emoji": emoji, "count": int(count)}
        for name, emoji, count in cat_rows
    ]

    # Producers per city
    city_rows = (
        db.query(Producer.city, func.count(Producer.id))
        .filter(is_business(), Producer.city.isnot(None))  # MEH-2459
        .group_by(Producer.city)
        .order_by(func.count(Producer.id).desc())
        .limit(10)
        .all()
    )
    by_city = [{"city": city, "count": int(count)} for city, count in city_rows]

    # Most-favorited producers (proxy for "most viewed")
    top_rows = (
        db.query(Producer.id, Producer.name, func.count(Favorite.user_id).label("favs"))
        .outerjoin(Favorite, Favorite.producer_id == Producer.id)
        .filter(is_business())  # MEH-2459
        .group_by(Producer.id, Producer.name)
        .order_by(func.count(Favorite.user_id).desc())
        .limit(10)
        .all()
    )
    top_producers = [
        {"id": str(pid), "name": name, "favorites": int(favs)}
        for pid, name, favs in top_rows
    ]

    # Heat map points — one per approved business, at its PRIMARY location.
    # MEH-1938 chunk 5a: read from `producer_locations`, not the
    # `Producer.lat/lng` mirror — those columns are the Contract target and no
    # reader may depend on them. The primary row is the business's "where",
    # so the count stays one-per-business, which is what a heat map wants.
    points = primary_location_points(db)
    map_points = [
        {"id": str(pid), "name": name, "lat": lat, "lng": lng}
        for pid, name, lat, lng in points
    ]

    return {
        "monthly": months,
        "by_category": by_category,
        "by_city": by_city,
        "top_producers": top_producers,
        "map_points": map_points,
        "search_misses": search_misses(db, now),
        # Refs MEH-2109 (07/12): AI assistants calling the MCP servers.
        "agent_usage": agent_usage.summary(db),
        # Refs MEH-2109 (20/12): real orders customers sent through the site.
        "site_orders": site_orders(db, now),
        "product_discounts": product_discounts(db, now),
    }


# Refs MEH-2109 (20/12): «הזמנות דרך האתר». Sapir asked «האם היו הזמנות
# אמיתיות דרך האתר?» and no card answered it.
SITE_ORDERS_DAYS = 30
_HANDED = ("handed",)
_OPEN = ("pending", "confirmed", "change_proposed", "ready")


def site_orders(db: Session, now: datetime) -> dict[str, Any]:
    """Orders customers sent through the site in the last SITE_ORDERS_DAYS.

    Only `source == "site"` (an order the business typed in itself is not one
    the site brought), and never to a seeded test business. Split by where each order stands now: handed to
    the customer, still open, or not done (declined, cancelled, expired, no
    show). A business paused or hidden since still counts. `via_ai` counts the ones sent through an AI app (`via_app`).
    """
    rows = (
        db.query(ProductOrder.status, ProductOrder.producer_id, ProductOrder.via_app)
        .join(Producer, Producer.id == ProductOrder.producer_id)
        .filter(
            # Not is_business(): a business paused since still had a real
            # order (rule-5a review 20/12). Only test businesses are out.
            Producer.kind == "producer",
            not_test_producer(),
            ProductOrder.source == "site",
            ProductOrder.created_at >= now - timedelta(days=SITE_ORDERS_DAYS),
        )
        .all()
    )
    return {
        "days": SITE_ORDERS_DAYS,
        "total": len(rows),
        "businesses": len({pid for _, pid, _ in rows}),
        "handed": sum(1 for st, _, _ in rows if st in _HANDED),
        "open": sum(1 for st, _, _ in rows if st in _OPEN),
        "not_done": sum(1 for st, _, _ in rows if st in NOT_A_SALE),
        "via_ai": sum(1 for _, _, via in rows if via),
    }


def product_discounts(db: Session, now: datetime) -> dict[str, int]:
    """How many live businesses give a discount on a product right now.

    A discount counts only while the page shows it (product_sale and
    product_multi_buy decide, as they do for the buyer), so an ended sale or a
    set the regular price has overtaken is not counted. A business with two
    kinds is one business and is in both kinds.
    """
    products = (
        db.query(Product)
        .join(Producer, Producer.id == Product.producer_id)
        .options(selectinload(Product.variants))
        .filter(
            is_business(),
            Product.is_draft.is_(False),
            Product.hidden_by_admin_at.is_(None),
            or_(
                Product.sale_ends_at > now,
                Product.multi_buy_qty.isnot(None),
                Product.qty_discounts.isnot(None),
            ),
        )
        .all()
    )
    kinds: dict[str, set[Any]] = {
        "sale": {p.producer_id for p in products if product_sale.sale_running(p, now)},
        "set": {p.producer_id for p in products if product_multi_buy.deal_of(p, now)},
        "percent": {
            p.producer_id for p in products if product_multi_buy.public_steps(p, now)
        },
    }
    return {
        "live_businesses": _count_rows(db, Producer.id, is_business()),
        "businesses": len(set().union(*kinds.values())),
        **{kind: len(ids) for kind, ids in kinds.items()},
    }


# MEH-4098: how far back, and how many rows, «חיפושים שלא מצאו כלום» shows.
SEARCH_MISSES_DAYS = 30
SEARCH_MISSES_LIMIT = 20
SEARCH_MISSES_CITIES = 5


def search_misses(db: Session, now: datetime) -> list[dict[str, Any]]:
    """The searches that found no business, last SEARCH_MISSES_DAYS days.

    Grouped by the text folded to lower case and trimmed, most frequent first
    (Baymard / Algolia: the zero-result list is what tells a directory which
    businesses to recruit and which words its search does not know). Rows come
    from `search_queries`, written by `GET /producers?q=` only
    (producer_listing._log_search) — the hero dropdown fires per keystroke and
    is not logged. `cities`: the towns those searches were filtered by, most
    frequent first (MEH-4872); empty when none was chosen.
    """
    key = func.lower(func.trim(SearchQuery.query))
    missed = (
        SearchQuery.results_count == 0,
        SearchQuery.searched_at >= now - timedelta(days=SEARCH_MISSES_DAYS),
    )
    rows = (
        db.query(
            key.label("q"),
            func.count(SearchQuery.id).label("n"),
            func.max(SearchQuery.searched_at).label("last"),
        )
        .filter(*missed)
        .group_by(key)
        .order_by(
            func.count(SearchQuery.id).desc(), func.max(SearchQuery.searched_at).desc()
        )
        .limit(SEARCH_MISSES_LIMIT)
        .all()
    )
    cities: dict[str, list[dict[str, Any]]] = {q: [] for q, _, _ in rows}
    for q, city, n in (
        db.query(key, SearchQuery.city, func.count(SearchQuery.id))
        .filter(*missed, SearchQuery.city.isnot(None), key.in_(list(cities)))
        .group_by(key, SearchQuery.city)
        .order_by(func.count(SearchQuery.id).desc(), SearchQuery.city)
    ):
        cities[q].append({"city": city, "count": int(n)})
    return [
        {
            "query": q,
            "count": int(n),
            "last_at": last.isoformat() if last else None,
            "cities": cities[q][:SEARCH_MISSES_CITIES],
        }
        for q, n, last in rows
    ]


def _count_rows(db: Session, column: Any, *conditions: Any) -> int:
    return int(db.query(func.count(column)).filter(*conditions).scalar() or 0)


def _stats(db: Session, now: datetime) -> dict[str, int]:
    """The home page's numbers, and one count per moderation queue."""
    week_ago = now - timedelta(days=7)
    # feature/producer-analytics: pending moderation is the sum across
    # six queues (MEH-997 added recipes). Individual counts stay
    # available for the alert cards.
    pending_producers = _count_rows(db, Producer.id, Producer.status == "pending")
    # MEH-1266: count OPEN reports only (status != resolved|dismissed) so the
    # red dashboard alert + sidebar badge (pending_moderation_count) drop as
    # admins close reports, instead of the all-time inflation they had before.
    open_reports = _count_rows(db, Report.id, Report.status == "open")
    pending_experiences = _count_rows(
        db, Experience.id, Experience.status.in_(["pending", "changes_requested"])
    )
    pending_kashrut_requests = _count_rows(
        db, KashrutBadgeRequest.id, KashrutBadgeRequest.status == "pending"
    )
    # MEH-997: recipes were the one moderation queue missing from the
    # sidebar badge (admin_recipes.py shipped in MEH-589 with no UI and
    # no count). Mirrors the experiences pair: pending + awaiting-fix.
    pending_recipes = _count_rows(
        db,
        ProducerRecipe.id,
        ProducerRecipe.moderation_status.in_(["pending", "needs_revision"]),
    )
    # MEH-2359: per-queue counts for the admin home + sidebar — a queue entry
    # is shown only while its count is > 0, so each queue needs its own
    # number, not the aggregate below. `pending_experiences` /
    # `pending_recipes` above also count the OWNER's turn (changes_requested /
    # needs_revision) because the aggregate badge was "work in the queue";
    # the per-queue number must be the ADMIN's turn only, or a queue shows
    # "2 items pending approval" while nothing needs a decision. Same predicate
    # as the default «ממתינים» tab of each page (status == "pending").
    experiences_awaiting_review = _count_rows(
        db, Experience.id, Experience.status == "pending"
    )
    recipes_awaiting_review = _count_rows(
        db, ProducerRecipe.id, ProducerRecipe.moderation_status == "pending"
    )
    # Same predicates as the pages they link to (category_requests.py /
    # producer_name_requests.py list `pending`; admin_whatsapp.py lists the
    # undelivered 7-day window).
    pending_category_requests = _count_rows(
        db, CategoryRequest.id, CategoryRequest.status == "pending"
    )
    pending_name_change_requests = _count_rows(
        db, ProducerNameChangeRequest.id, ProducerNameChangeRequest.status == "pending"
    )
    # MEH-4271: businesses with a praise screenshot waiting — the same
    # predicate as services/testimonials.py queue("pending") (the page it links to).
    pending_testimonials = _count_rows(
        db, Producer.id, Producer.testimonial_images.contains([{"status": "pending"}])
    )
    # MEH-339: same predicate as GET /admin/videos/pending.
    pending_videos = _count_rows(db, Producer.id, Producer.video_pending_id.isnot(None))
    undelivered_whatsapp_7d = _count_rows(
        db, OutboundMessage.id, undelivered_predicate(OutboundMessage, now)
    )  # MEH-2122 Chunk E
    pending_moderation_count = int(
        pending_producers
        + open_reports
        + pending_experiences
        + pending_kashrut_requests
        + pending_recipes
    )

    return {
        # MEH-2465: «בתי עסק» counts businesses — organizers are not one.
        "total_producers": _count_rows(db, Producer.id, Producer.kind == "producer"),
        "approved_producers": _count_rows(db, Producer.id, is_business()),  # MEH-2459
        "pending_producers": pending_producers,
        "new_producers_this_week": _count_rows(
            db,
            Producer.id,
            Producer.created_at >= week_ago,
            Producer.kind == "producer",
        ),
        "total_users": _count_rows(db, User.id),
        "new_users_this_week": _count_rows(db, User.id, User.created_at >= week_ago),
        "open_reports": open_reports,
        # MEH-1267: real group-buys count replaces the hardcoded "›" placeholder
        # on the admin dashboard card.
        "total_group_buys": _count_rows(db, GroupBuy.id),
        "total_events": _count_rows(db, Event.id),
        "total_experiences": _count_rows(db, Experience.id),
        "pending_experiences": pending_experiences,
        "pending_kashrut_requests": pending_kashrut_requests,
        "pending_recipes": pending_recipes,
        "pending_category_requests": pending_category_requests,
        "pending_name_change_requests": pending_name_change_requests,
        "pending_testimonials": pending_testimonials,
        "pending_videos": pending_videos,
        "undelivered_whatsapp_7d": undelivered_whatsapp_7d,
        "experiences_awaiting_review": experiences_awaiting_review,
        "recipes_awaiting_review": recipes_awaiting_review,
        "pending_moderation_count": pending_moderation_count,
    }


def _dashboard_time(moment: Any) -> str | None:
    return moment.isoformat() if moment else None


def _pending_producers(db: Session) -> list[dict[str, Any]]:
    pending = (
        db.query(Producer)
        .filter(Producer.status == "pending")
        .order_by(Producer.created_at.desc())
        .limit(5)
        .all()
    )
    return [
        {
            "id": str(p.id),
            "name": p.name,
            "city": p.city,
            "created_at": _dashboard_time(p.created_at),
        }
        for p in pending
    ]


def _recent_activity(db: Session) -> list[dict[str, Any]]:
    recent = db.query(Producer).order_by(Producer.created_at.desc()).limit(5).all()
    return [
        {
            "type": "producer_added",
            "id": str(p.id),
            "name": p.name,
            "status": p.status,
            "created_at": _dashboard_time(p.created_at),
        }
        for p in recent
    ]


def _monthly_producers(db: Session, now: datetime) -> list[dict[str, Any]]:
    # Per-month for last 6 months
    buckets = last_six_months(now)
    producer_counts = counts_per_bucket(
        db,
        Producer.id,
        Producer.created_at,
        buckets,
        Producer.kind == "producer",  # MEH-2465
        Producer.is_test.isnot(True),  # refs MEH-2109 (20/12)
    )
    return [
        {"month": ref.strftime("%Y-%m"), "producers": n}
        for (ref, _), n in zip(buckets, producer_counts)
    ]


def _daily_active_users(db: Session) -> list[dict[str, Any]]:
    # Daily active users over last 30 days (zero-filled).
    # Source: users.last_active_at — updated by the tiny middleware in
    # main.py on every authenticated request. Pre-existing users who
    # haven't made a request since the column was added won't count
    # until they touch the API.
    # MEH-1894: same three-part Israel-day alignment as the producer-side
    # series (producer_me.py). last_active_at is a NAIVE UTC column
    # (models.py:504), so the bucket is labelled UTC and then converted to
    # Israel local before func.date() cuts the day — otherwise the boundary
    # sits at midnight UTC (02:00/03:00 Israel) and a 00:30 session counts as
    # yesterday. The cutoff is Israel midnight expressed back in naive UTC, so
    # the oldest bucket keeps its first 2-3 hours.
    today = israel_today()
    dau_cutoff = datetime.combine(
        today - timedelta(days=29), datetime.min.time(), tzinfo=ISRAEL_TZ
    ).astimezone(timezone.utc)
    israel_day = func.date(market_wall_clock(User.last_active_at, MARKET.time_zone))
    dau_rows = (
        db.query(
            israel_day.label("day"),
            func.count(func.distinct(User.id)).label("count"),
        )
        .filter(User.last_active_at.isnot(None), User.last_active_at >= dau_cutoff)
        .group_by(israel_day)
        .all()
    )
    by_day = {str(r.day): int(r.count) for r in dau_rows}
    daily_active_users = []
    for i in range(29, -1, -1):
        d = today - timedelta(days=i)
        daily_active_users.append(
            {"date": d.isoformat(), "count": by_day.get(d.isoformat(), 0)}
        )
    return daily_active_users


TOP_TOWNS = 10


def _top_cities(db: Session) -> list[dict[str, Any]]:
    # Top 10 cities across ALL producer page views (where city is set).
    # MEH-160: same unit as the per-producer dashboard — one visitor per
    # business per Israel calendar day — via the single dedupe expression in
    # services/analytics.py.
    #
    # `scope_col` is what makes that claim true, and it is not decoration.
    # This query spans EVERY producer, so without the producer in the dedupe
    # key one visitor who opened five Haifa businesses on one day would
    # collapse to a single Haifa view — "distinct people per city", a
    # different metric wearing the same label, and no longer the sum of the
    # per-producer figures. An earlier version of this comment claimed "the
    # same unit" while computing exactly that; caught in adversarial review.
    admin_city_views = unique_views_count(
        israel_day_of(ProducerPageView.created_at),
        scope_col=ProducerPageView.producer_id,
    )
    top_city_rows = (
        db.query(
            ProducerPageView.city,
            admin_city_views.label("count"),
        )
        .filter(ProducerPageView.city.isnot(None), counted(ProducerPageView.created_at))
        .group_by(ProducerPageView.city)
        .all()
    )
    # No SQL limit: two spellings of a town are one line only after the merge.
    return count_by_town(top_city_rows, TOP_TOWNS)


def build_dashboard(db: Session) -> dict[str, Any]:
    """Everything the admin home needs, in one payload (`GET /admin/dashboard`)."""
    now = utc_now()
    return {
        "stats": _stats(db, now),
        "pending_producers": _pending_producers(db),
        "recent_activity": _recent_activity(db),
        "monthly_producers": _monthly_producers(db, now),
        # MEH-1938 chunk 5a: primary-location rows, not Producer.lat/lng — see
        # primary_location_points. The 200 cap is the pre-existing one.
        "map_points": [
            {"id": str(pid), "name": name, "lat": lat, "lng": lng}
            for pid, name, lat, lng in primary_location_points(db, limit=200)
        ],
        "daily_active_users": _daily_active_users(db),
        "top_cities": _top_cities(db),
        "server_health": server_health(),
    }
