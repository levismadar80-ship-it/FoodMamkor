"""
Module:    producer_me_analytics
Purpose:   The owner's own traffic numbers under /producers/me/analytics:
           views, WhatsApp clicks and favourites per window, measured on the
           Israel calendar day.
Does NOT:  Record events (routers/producers.py and services/analytics.py do)
           or serve admin-wide numbers (routers/admin_extra.py).
Split out of producer_me.py (MEH-3266); the code is moved verbatim.
"""

from datetime import datetime, timedelta, timezone
from typing import Any, cast
from uuid import UUID
from fastapi import APIRouter, Depends
from sqlalchemy import func
from sqlalchemy.orm import Session
from app.data.cities import canonical_city, town_key
from app.services.producer_queries import business_not_found
from app.auth import require_producer
from app.database import get_db
from app.utils.clock import ISRAEL_TZ, israel_today, utc_now
from app.models import (
    DeliveryWaitlistEntry,
    Favorite,
    Producer,
    ProducerPageView,
    ProducerWhatsAppClick,
    User,
)
import logging
from app.services.analytics import israel_day_of, unique_views_count
from app.services.search_terms import search_terms_summary  # MEH-4613
from app.services.agent_gaps import agent_gaps  # MEH-4616
from app.services.page_payoffs import page_payoffs  # MEH-4617
from app.services.busy_times import busy_times  # MEH-4621
from app.services.ai_visibility_runner import latest_summary  # AI-visibility test
from app.services.item_interest import item_interest  # MEH-4623
from app.services.producer_insights import (
    agent_appearances,
    group_buy_joins,
    metric_windows,
    new_followers_since,
    previous_windows,
    traffic_sources,
)

log = logging.getLogger(__name__)

router = APIRouter(prefix="/producers/me", tags=["producer-management"])


# ============================================================
# GET /producers/me/analytics — feature/producer-analytics
# ============================================================


# MEH-3079: WindowFilter / _count_in_window moved to
# app/services/producer_insights.py (count_in_window) so the weekly summary
# email counts the same numbers the dashboard shows.


def _views_by_day(db: Session, pid: UUID) -> list[dict[str, Any]]:
    # Views by day for the last 30 days, zero-filled.
    # MEH-1894: the whole window runs on the Israel calendar day. Three parts
    # move together, and they have to — fixing only one is what produces an
    # off-by-a-few-hours bucket.
    #   1. the anchor: israel_today(), not the server's UTC date.
    #   2. the bucket: created_at is a NAIVE UTC column (models.py:1461), so
    #      it is first labelled UTC and then converted to Israel local before
    #      func.date() cuts the day. Without this the day boundary falls at
    #      midnight UTC = 02:00/03:00 Israel, so a 00:30 view counts as
    #      yesterday. The double cast is required precisely BECAUSE the column
    #      is naive; a tz-aware column would need only the inner one.
    #   3. the cutoff: Israel midnight of the oldest day, expressed back in
    #      naive UTC to match the column. Leaving the old naive
    #      datetime.combine() here would silently drop the first 2-3 hours of
    #      the oldest bucket, since that bucket starts at 21:00/22:00 UTC the
    #      previous day.
    today = israel_today()
    window_start = datetime.combine(
        today - timedelta(days=29), datetime.min.time(), tzinfo=ISRAEL_TZ
    ).astimezone(timezone.utc)
    israel_day = israel_day_of(ProducerPageView.created_at)
    # MEH-160: the chart dedupes per DAY on the same column the windowed
    # counters use, so the series and the headline number cannot disagree.
    # Grouped by the day already, so the day-less shape of the helper applies.
    daily_rows = (
        db.query(
            israel_day.label("day"),
            # `israel_day` is already the GROUP BY key, so the day inside
            # the DISTINCT tuple is constant per group — the same count, and
            # no shorthand to get wrong (adversarial review, round 2).
            unique_views_count(israel_day).label("count"),
        )
        .filter(
            ProducerPageView.producer_id == pid,
            ProducerPageView.created_at >= window_start,
        )
        .group_by(israel_day)
        .all()
    )
    by_day = {str(row.day): int(row.count) for row in daily_rows}
    views_by_day = []
    for i in range(29, -1, -1):
        d = today - timedelta(days=i)
        views_by_day.append(
            {"date": d.isoformat(), "count": by_day.get(d.isoformat(), 0)}
        )
    return views_by_day


TOP_TOWNS = 5


def _count_by_town(rows: list[Any]) -> list[dict[str, Any]]:
    """The (city, count) rows as the busiest towns: every spelling of one town
    is one line, under its official name."""
    counts: dict[str, int] = {}
    names: dict[str, str] = {}
    for city, count in rows:
        key = town_key(city)
        if key:
            counts[key] = counts.get(key, 0) + int(count)
            names.setdefault(key, canonical_city(city) or city)
    busiest = sorted(counts, key=lambda k: (-counts[k], k))[:TOP_TOWNS]
    return [{"city": names[k], "count": counts[k]} for k in busiest]


def _top_viewer_cities(db: Session, pid: UUID) -> list[dict[str, Any]]:
    # Top cities (viewers who had a city attached — i.e. logged-in viewers).
    # MEH-160: same unit as profile_views — one visitor per city per day.
    # Grouped by city, not by day, so the day travels inside the DISTINCT.
    city_views = unique_views_count(israel_day_of(ProducerPageView.created_at))
    top_city_rows = (
        db.query(
            ProducerPageView.city,
            city_views.label("count"),
        )
        .filter(
            ProducerPageView.producer_id == pid,
            ProducerPageView.city.isnot(None),
        )
        .group_by(ProducerPageView.city)
        .all()
    )
    return _count_by_town(top_city_rows)


def _coverage_requests(db: Session, pid: UUID) -> list[dict[str, Any]]:
    # MEH-1676 ── coverage_requests: "לא מגיעים ל{עיר}?" clicks grouped by
    # the city they asked about, last 30 days, most-requested first. The city
    # has been captured since MEH-1677 (`producer_whatsapp_clicks.city`) and
    # no screen read it until now. `city IS NOT NULL` is the whole filter: an
    # ordinary WhatsApp click stores NULL there by construction (only
    # CoverageRequestCta sends a body), so NULL means "not a coverage click"
    # and the two kinds cannot be confused. Counted raw, like the WhatsApp KPI
    # on the route — the table carries no viewer hash — so one visitor tapping twice
    # is two requests; the dashboard copy says "פניות", not "אנשים".
    # The city is the visitor's typed text (outer whitespace stripped only), so
    # «Haifa» / «haifa» and a doubled inner space are one city: group on a
    # case- and whitespace-folded key and show one spelling of it.
    city_key = func.lower(
        func.regexp_replace(func.trim(ProducerWhatsAppClick.city), r"\s+", " ", "g")
    )
    coverage_rows = (
        db.query(
            func.min(ProducerWhatsAppClick.city).label("city"),
            func.count(ProducerWhatsAppClick.id).label("count"),
        )
        .filter(
            ProducerWhatsAppClick.producer_id == pid,
            ProducerWhatsAppClick.city.isnot(None),
            ProducerWhatsAppClick.clicked_at >= utc_now() - timedelta(days=30),
        )
        .group_by(city_key)
        .all()
    )
    return _count_by_town(coverage_rows)


def _pickup_hosts(db: Session, pid: UUID) -> list[dict[str, Any]]:
    # MEH-2673 ── pickup_hosts: waitlist visitors who ticked «אשמח לארח נקודת
    # מסירה ב{עיר}». Ticking is consent for THIS business to see the email —
    # the form says so under the box — so the filter is this producer's rows
    # only (`pid` is the caller's own business, require_producer on the route), and
    # a plain waitlist signup (wants_to_host False) never appears. Newest
    # CONFIRMATION first (not signup — a late click on an old signup is still
    # news); capped so a popular business gets a readable card, not a dump.
    host_rows = (
        db.query(DeliveryWaitlistEntry.email, DeliveryWaitlistEntry.city)
        .filter(
            DeliveryWaitlistEntry.producer_id == pid,
            DeliveryWaitlistEntry.wants_to_host.is_(True),
        )
        .order_by(
            DeliveryWaitlistEntry.host_confirmed_at.desc().nulls_last(),
            DeliveryWaitlistEntry.created_at.desc(),
        )
        .limit(50)
        .all()
    )
    return [{"email": row.email, "city": row.city} for row in host_rows]


def _weekly_trend(last_7d: int, prev_7d_views: int) -> str:
    # MEH-57 ── weekly_trend: compare last 7d views vs previous 7d (days 14→7).
    # MEH-160: the comparison arm has to use the SAME unit as `last_7d`, which
    # is deduped. Comparing deduped-now against raw-then reads "down" on
    # perfectly flat traffic — a permanent regression, not a rounding wobble:
    # any repeat visitor deflates only one side of the subtraction.
    # MEH-4036: the number is the «תובנות» comparison's own previous week,
    # [now-14d, now-7d) deduped — one owner, not a second query.
    if last_7d == 0 and prev_7d_views == 0:
        return "stable"
    if prev_7d_views == 0:
        return "up"
    if last_7d == 0:
        return "down"
    change = (last_7d - prev_7d_views) / prev_7d_views
    return "up" if change > 0.10 else "down" if change < -0.10 else "stable"


@router.get("/analytics", response_model=None)
def producer_analytics(
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Rich analytics for the producer dashboard.

    Returns:
      - profile_views / search_appearances / whatsapp_clicks as {last_7d, last_30d, total}
      - share_visits (MEH-3331): visits through a link the owner shared, same shape
      - group_buy_joins_30d: {people, units} joined to this business's group buys, 30 days
      - traffic_sources (MEH-4609): {last_7d, last_30d: [{key, count}]} unique
        views by where they came from (producer_insights.SOURCE_KEYS order)
      - agent_appearances (MEH-4610): {last_7d, last_30d: {shown, opened,
        assistants: [{name, shown, opened}]}} how often AI assistants showed
        the business in their search results and opened its card
      - search_terms (MEH-4613): {this_month, last_month: [{term, shown,
        clicked, contacted} | {term, rare: true}]} what site searches showed
        the business, and how many of those went on to open and contact it
      - agent_gaps (MEH-4616): [key] questions an AI assistant gets about the
        business that its card leaves empty (agent_gaps.GAP_KEYS order)
      - page_payoffs (MEH-4617): [{key, with_per_100, without_per_100,
        missing_count, total}] (the last two for product photos only) what
        the page is missing (gallery, product photos, owner photo) and the
        site-wide WhatsApp taps per 100 views with and without it, numbers
        null unless the sample is large and the difference clear
      - busy_times (MEH-4621): {days: [{weekday, views, contacts}] Sunday
        first, top_weekday, top_from_hour, top_to_hour} last 28 Israel days,
        Israel time; null under 50 views
      - ai_visibility (AI-visibility test): the newest finished test of how
        Gemini and Claude answer customer questions about the business, or
        None (ai_visibility_runner.latest_summary)
      - item_interest (MEH-4623): {products: [{id, name, clicks}], photos:
        [{url, clicks}]} the most-opened products and gallery photos on the
        business page, last 30 days, top 5 each
      - previous_windows (MEH-4036): {metric: {last_7d, last_30d}} for the four
        headline metrics — the same length immediately before each window
      - follower_count + new_followers_this_week
      - average_rating + total_reviews (from the producers.avg_rating aggregate)
      - views_by_day: 30-entry zero-filled daily series for the line chart
      - top_cities: top 5 cities the views come from (NULL excluded)
      - pickup_hosts: [{email, city}] waitlist visitors who offered to host a
        pickup point for THIS business (MEH-2673), newest first, max 50
    """
    producer = db.query(Producer).filter(Producer.id == user.producer_id).first()
    if not producer:
        raise business_not_found()

    pid = cast(UUID, producer.id)

    # MEH-3079: the four headline metrics × {last_7d, last_30d, total} come
    # from app/services/producer_insights.py — the same function the weekly
    # summary email reads, so the two can never disagree. The MEH-160 dedupe
    # and MEH-2283 roll-up rules are documented there.
    windows = metric_windows(db, pid)
    profile_views = windows["profile_views"]
    search_appearances = windows["search_appearances"]
    whatsapp_clicks = windows["whatsapp_clicks"]
    contact_clicks = windows["contact_clicks"]
    share_visits = windows["share_visits"]  # MEH-3331
    # MEH-4036: the period just before each window, for «לעומת … הקודמים».
    previous = previous_windows(db, pid)

    # Followers — MEH-1364 (decision A, MEH-1362): counted from `favorites`,
    # the canonical interest record, since MEH-1363 removed the follow button.
    # The follow endpoints went in MEH-2370 and the producer_followers table
    # was dropped in MEH-2392.
    # favorites has a composite PK (user_id, producer_id) and NO id column —
    # count on a key column (REUSES: :510 func.count(Favorite.producer_id)).
    follower_count = (
        db.query(func.count(Favorite.producer_id))
        .filter(Favorite.producer_id == pid)
        .scalar()
        or 0
    )
    new_followers_this_week = new_followers_since(
        db, pid, utc_now() - timedelta(days=7)
    )

    # Reviews — use the cached aggregate on the Producer row so we don't
    # re-scan producer_reviews on every dashboard hit.
    average_rating = float(producer.avg_rating or 0)
    total_reviews = int(producer.reviews_count or 0)

    # MEH-57 ── conversion_rate: contact actions / profile views × 100 (30d).
    #
    # MEH-2157: the numerator is EVERY logged contact action — the WhatsApp CTA
    # plus the non-WhatsApp contact clicks — not WhatsApp alone. A business
    # whose primary_contact_method is phone/email/website/external_order used to
    # read 0% forever, because the only table consulted was one it never writes
    # to. Industry anchor: Google Business Profile's headline number is likewise
    # the SUM of contact actions ("Interactions"), with the per-channel split
    # kept as a breakdown — which is why `whatsapp_clicks` and `contact_clicks`
    # are returned unchanged above and stay separate KPIs on the dashboard.
    #
    # The two tables CANNOT double-count one tap, and that is structural rather
    # than a convention anyone has to maintain: they are written by two distinct
    # endpoints (`producers.py:471` writes ProducerWhatsAppClick only,
    # `producers.py:507` writes ContactClick only), and
    # `_VALID_CONTACT_METHODS` (`producers.py:481`) has no "whatsapp" member, so
    # a WhatsApp tap has no path into the contact table at all.
    #
    # MEH-160 contract note, still in force and now covering both arms: the
    # denominator is unique daily viewers, while NEITHER click table is counted
    # per-viewer here — `producer_whatsapp_clicks` carries no viewer hash at all
    # (models.py:1722-1751 — only a nullable user_id), and although
    # `producer_contact_clicks` does have one (`ip_hash`, models.py:1779) it is
    # deliberately counted raw so both halves of the sum share one unit. The
    # ratio therefore CAN exceed 100 legitimately — one viewer acting twice in a
    # day — and widening the numerator makes that more likely, not less. The
    # display does not clamp it; clamping hid a wrong contract behind a screen
    # that looked fine. Alternative (Sapir's call, drafted on the MEH-160 card):
    # hash the viewer on both tables and restore a bounded percentage.
    contact_actions_30d = whatsapp_clicks["last_30d"] + contact_clicks["last_30d"]
    conversion_rate = (
        round(contact_actions_30d / profile_views["last_30d"] * 100, 1)
        if profile_views["last_30d"] > 0
        else 0.0
    )

    return {
        "profile_views": profile_views,
        "search_appearances": search_appearances,
        "whatsapp_clicks": whatsapp_clicks,
        "contact_clicks": contact_clicks,
        "share_visits": share_visits,
        # Joins to this business's group buys, last 30 days.
        "group_buy_joins_30d": group_buy_joins(db, pid),
        "previous_windows": previous,  # MEH-4036
        "traffic_sources": traffic_sources(db, pid),  # MEH-4609
        "agent_appearances": agent_appearances(db, pid),  # MEH-4610
        "search_terms": search_terms_summary(db, pid),  # MEH-4613
        "agent_gaps": agent_gaps(db, pid),  # MEH-4616
        "page_payoffs": page_payoffs(db, pid),  # MEH-4617
        "busy_times": busy_times(db, pid),  # MEH-4621
        # AI-visibility test: None for every business that was not tested.
        "ai_visibility": latest_summary(db, pid),
        "item_interest": item_interest(
            db, pid, cast(list[str] | None, producer.images)
        ),  # MEH-4623
        "follower_count": int(follower_count),
        "new_followers_this_week": int(new_followers_this_week),
        "average_rating": round(average_rating, 2),
        "total_reviews": total_reviews,
        "views_by_day": _views_by_day(db, pid),
        "top_cities": _top_viewer_cities(db, pid),
        "coverage_requests": _coverage_requests(db, pid),
        "pickup_hosts": _pickup_hosts(db, pid),
        # MEH-2529: `rank_in_city` (a per-request city ranking query) and
        # `profile_strength` (a second completeness score beside the
        # dashboard's own, MEH-1002) were computed here and read by no screen.
        "conversion_rate": conversion_rate,
        "weekly_trend": _weekly_trend(
            profile_views["last_7d"], previous["profile_views"]["last_7d"]
        ),
    }
