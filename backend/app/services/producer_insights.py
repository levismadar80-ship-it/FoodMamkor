"""
Module:   producer_insights
Purpose:  The counting rules behind the business dashboard's numbers — page
          views, search appearances, WhatsApp clicks, other contact clicks and
          new followers — in ONE place, so the «תובנות» screen and the weekly
          summary email (MEH-3079) cannot say two different numbers for the
          same week.
Touches:  reads producer_page_views, producer_whatsapp_clicks,
          producer_contact_clicks, producer_analytics_daily, favorites.
          No writes.
Does NOT: build the rest of GET /producers/me/analytics (views_by_day,
          top_cities, conversion_rate, weekly_trend stay in
          routers/producer_me_analytics.py), or send anything (weekly_owner_summary.py).
Related:  backend/app/routers/producer_me_analytics.py `producer_analytics` (caller) ·
          backend/app/services/weekly_owner_summary.py (caller) ·
          backend/app/services/analytics.py (unique_views_count) ·
          backend/app/services/analytics_rollup.py (rollup_snapshot).
History:  MEH-3079 (extracted from producer_me.py, no behaviour change —
          WindowFilter / _count_in_window moved here verbatim); then an
          optional `now` threaded through weekly_numbers → metric_count →
          WindowFilter.now, defaulting to utc_now() (dashboard unchanged);
          MEH-4036 previous_windows (the period just before each window);
          MEH-4609 traffic_sources (where the visits came from).
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any, TypedDict
from uuid import UUID

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models import (
    ContactClick,
    Favorite,
    ProducerAgentDaily,
    ProducerAnalyticsDaily,
    ProducerPageView,
    ProducerWhatsAppClick,
)
from app.models.events import GroupBuy, GroupBuyCommit
from app.services.analytics import israel_day_of, unique_views_count
from app.services.analytics_rollup import rollup_snapshot
from app.services.count_start import comparable, counted  # MEH-4467
from app.utils.clock import israel_today, utc_now

# The three windows the dashboard shows for every metric.
WINDOWS: tuple[tuple[str, int | None], ...] = (
    ("last_7d", 7),
    ("last_30d", 30),
    ("total", None),
)


@dataclass
class WindowFilter:
    """MEH-447: collapse the 2 optional kwargs of count_in_window into a
    single value object so the helper stays under PLR0913's 5-arg cap.
    `extra_filter` is a SQLAlchemy ColumnElement — typed as Any to avoid
    Pydantic-arbitrary-type friction on an internal-only helper."""

    days: int | None = None
    extra_filter: Any = None
    # MEH-160: when set, count DISTINCT (israel-day, value) pairs instead of
    # rows — one count per visitor per 24h Israel calendar day (Sapir's 09/08
    # ruling: the 24h window is the analytics norm). Rows where the column IS
    # NULL are still counted individually — they cannot be deduped against
    # anything, and dropping them (which COUNT(DISTINCT) does silently) would
    # trade over-counting for under-counting.
    distinct_col: Any = None
    # MEH-2079 chunk B2 (MEH-2283): the `producer_analytics_daily` column that
    # holds this metric's per-day roll-up. Only the `total` arm (days=None)
    # reads it — the `days=N` arms stay raw-only (Sapir's ruling 06/09), which
    # is safe exactly as long as chunk C's retention window is ≥ 30 days.
    rollup_col: Any = None
    # MEH-3079: the clock the `days=N` window is measured back from (naive
    # UTC). None = `utc_now()` — the dashboard never sets it; the weekly job
    # passes its run time. A field, not a 6th parameter, for PLR0913.
    now: datetime | None = None


def _counter(model: Any, time_col: Any, distinct_col: Any) -> Any:
    """What one metric counts: visitors per Israel day (MEH-160), or rows."""
    if distinct_col is None:
        return func.count(model.id)
    return unique_views_count(
        israel_day_of(time_col), hash_col=distinct_col, row_id_col=model.id
    )


def count_in_window(
    db: Session,
    model: Any,
    time_col: Any,
    producer_id: UUID,
    window: WindowFilter = WindowFilter(),
) -> int:
    """Count rows for the given model, optionally windowed to last N days.

    MEH-160: with ``window.distinct_col`` set, counts DISTINCT
    (israel-day, value) pairs PLUS the NULL rows one-by-one — a visitor counts
    once per 24h Israel calendar day (ruling 09/08), and a hit with no hash
    counts individually. `producer_page_views` writes `viewer_ip_hash` on every
    row and nothing ever read it, so one visitor refreshing N times counted as
    N profile views — the inflation the ticket describes, reachable without
    any spoofed user-agent. hash_ip's salt is settings.secret_key — stable per
    deploy, not time-rotating — so the day grain comes from created_at, not
    from the hash itself (a secret rotation resets uniques; acceptable, rare).

    MEH-2283: with ``window.rollup_col`` set AND no day window, the aggregate
    owns every Israel day up to the watermark and the raw table is read
    only ABOVE it — `Σ aggregate.col + deduped raw WHERE israel_day > watermark`.
    The raw side never reads a day the aggregate has, so once chunk C purges
    those raw rows the number does not move. Same day grain as the job (the
    Israel day — see analytics_rollup.py's header for why not UTC), so the
    two halves partition the rows exactly and the sum equals the raw-only
    count to the row (asserted before, after, and after-purge in
    tests/test_meh2283_analytics_rollup.py).

    ``window.now`` (naive UTC, like the columns) anchors the `days=N` window;
    unset it is `utc_now()`, which is what the dashboard always gets.
    """
    counter = _counter(model, time_col, window.distinct_col)
    q = db.query(counter).filter(model.producer_id == producer_id, counted(time_col))
    rolled_up = 0
    if window.days is not None:
        cutoff = (window.now or utc_now()) - timedelta(days=window.days)
        q = q.filter(time_col >= cutoff)
    elif window.rollup_col is not None:
        # One statement for both halves — a roll-up committing between a
        # separate watermark read and the sum double-counts the rolled day
        # for the request that straddles it (see rollup_snapshot's docstring).
        watermark, rolled_up = rollup_snapshot(db, producer_id, window.rollup_col)
        if watermark is not None:
            q = q.filter(israel_day_of(time_col) > watermark)
    if window.extra_filter is not None:
        q = q.filter(window.extra_filter)
    return int(q.scalar() or 0) + int(rolled_up)


def _metric_specs() -> dict[str, tuple[Any, Any, dict[str, Any]]]:
    """metric name → (model, time column, WindowFilter kwargs).

    MEH-160: page views dedupe per (israel-day, viewer_ip_hash) — one count
    per visitor per 24h day (ruling 09/08). The windowed counters therefore
    equal the SUM of their days' unique counts, so the headline numbers and
    the views_by_day chart agree by construction.
    MEH-2283: `rollup_col` names the aggregate column the `total` arm reads
    through (see WindowFilter). contact_clicks has no aggregate column and
    stays raw on every arm.
    """
    return {
        "profile_views": (
            ProducerPageView,
            ProducerPageView.created_at,
            {
                "distinct_col": ProducerPageView.viewer_ip_hash,
                "rollup_col": ProducerAnalyticsDaily.views_unique,
            },
        ),
        "search_appearances": (
            ProducerPageView,
            ProducerPageView.created_at,
            {
                "extra_filter": (ProducerPageView.referrer == "search"),
                "distinct_col": ProducerPageView.viewer_ip_hash,
                "rollup_col": ProducerAnalyticsDaily.views_search_unique,
            },
        ),
        # MEH-3331: visits through a link the owner shared (?from=share).
        # No roll-up column: `total` is raw-only and shrinks once raw views
        # are purged (MEH-2283 chunk C) — documented in docs/DATA.md. The
        # dashboard reads only last_30d.
        "share_visits": (
            ProducerPageView,
            ProducerPageView.created_at,
            {
                "extra_filter": (ProducerPageView.referrer == "share"),
                "distinct_col": ProducerPageView.viewer_ip_hash,
            },
        ),
        "whatsapp_clicks": (
            ProducerWhatsAppClick,
            ProducerWhatsAppClick.clicked_at,
            {"rollup_col": ProducerAnalyticsDaily.whatsapp_clicks},
        ),
        "contact_clicks": (ContactClick, ContactClick.clicked_at, {}),
    }


def metric_count(
    db: Session,
    producer_id: UUID,
    metric: str,
    days: int | None,
    now: datetime | None = None,
) -> int:
    """One metric over one window — the cell the dashboard shows."""
    model, time_col, kwargs = _metric_specs()[metric]
    return count_in_window(
        db, model, time_col, producer_id, WindowFilter(days=days, now=now, **kwargs)
    )


def metric_count_between(
    db: Session, producer_id: UUID, metric: str, span: tuple[datetime, datetime]
) -> int:
    """One metric over [start, end) — naive UTC, the columns' shape. Raw rows
    only (no roll-up arm), so `start` must be inside the 90-day raw retention
    (analytics_rollup.RAW_RETENTION_DAYS); the monthly owner email reads last
    month and the month before it, at most 69 days back (MEH-3194, MEH-4404).

    0 when the clean count began inside the period (MEH-4467): one counted day
    of a month is not the month's number, and the next period would read as
    growth."""
    if not comparable(span[0]):
        return 0
    model, time_col, kwargs = _metric_specs()[metric]
    kwargs = {k: v for k, v in kwargs.items() if k != "rollup_col"}
    start, end = span
    in_span = (time_col >= start) & (time_col < end)
    extra = kwargs.pop("extra_filter", None)
    if extra is not None:
        in_span = in_span & extra
    return count_in_window(
        db, model, time_col, producer_id, WindowFilter(extra_filter=in_span, **kwargs)
    )


def metric_counts_by_business(
    db: Session, metric: str, start: datetime, end: datetime | None = None
) -> dict[UUID, int]:
    """One metric for every business at once: metric_count from `start` on, or
    metric_count_between for [start, end). A business with none has no key.
    MEH-4467: the admin's table asked six counts per business."""
    if end is not None and not comparable(start):
        return {}
    model, time_col, kwargs = _metric_specs()[metric]
    counter = _counter(model, time_col, kwargs.get("distinct_col"))
    q = db.query(model.producer_id, counter).filter(
        counted(time_col), time_col >= start
    )
    if end is not None:
        q = q.filter(time_col < end)
    if kwargs.get("extra_filter") is not None:
        q = q.filter(kwargs["extra_filter"])
    return {pid: int(n or 0) for pid, n in q.group_by(model.producer_id).all()}


def whole_window_count(
    db: Session, producer_id: UUID, metric: str, days: int, now: datetime
) -> int:
    """metric_count for an email, which says «השבוע» about the whole window:
    0 until the clean count covers all of it (MEH-4467). The emails leave a
    zero out, and the weekly one is not sent without views."""
    if not comparable(now - timedelta(days=days)):
        return 0
    return metric_count(db, producer_id, metric, days, now)


def metric_windows(db: Session, producer_id: UUID) -> dict[str, dict[str, int]]:
    """Every metric × {last_7d, last_30d, total} — the analytics endpoint's
    four headline objects, keyed by their response names."""
    return {
        metric: {
            label: metric_count(db, producer_id, metric, days)
            for label, days in WINDOWS
        }
        for metric in _metric_specs()
    }


# MEH-4036: the four metrics the «תובנות» cards show next to their previous
# period. share_visits has its own line (30 days only) and no comparison.
COMPARED_METRICS: tuple[str, ...] = (
    "profile_views",
    "search_appearances",
    "whatsapp_clicks",
    "contact_clicks",
)


def previous_windows(
    db: Session, producer_id: UUID, now: datetime | None = None
) -> dict[str, dict[str, int]]:
    """MEH-4036: each compared metric over the same length immediately before
    its current window — [now-2N, now-N) for last_7d (N=7) and last_30d
    (N=30). Rolling, exactly like the current `days=N` arm it is compared
    with (count_in_window measures `now - N days`), so the two windows touch
    and never overlap. `total` has no previous period.

    DO NOT read the roll-up here: metric_count_between is raw-only, and 60
    days back is inside the 90-day raw retention (RAW_RETENTION_DAYS)."""
    anchor = now or utc_now()
    out: dict[str, dict[str, int]] = {}
    for metric in COMPARED_METRICS:
        out[metric] = {}
        for label, days in WINDOWS:
            if days is None:
                continue
            span = (anchor - timedelta(days=2 * days), anchor - timedelta(days=days))
            # MEH-4467: no key rather than 0, which the card would print as
            # «0 in the period before»; without it the line is not drawn.
            if not comparable(span[0]):
                continue
            out[metric][label] = metric_count_between(db, producer_id, metric, span)
    return out


def new_followers_since(db: Session, producer_id: UUID, since: datetime) -> int:
    """Followers — MEH-1364 (decision A, MEH-1362): counted from `favorites`,
    the canonical interest record. favorites has a composite PK
    (user_id, producer_id) and NO id column — count on a key column."""
    n: Any = (
        db.query(func.count(Favorite.producer_id))
        .filter(
            Favorite.producer_id == producer_id,
            Favorite.created_at >= since,
        )
        .scalar()
    )
    return int(n or 0)


def group_buy_joins(
    db: Session, producer_id: UUID, days: int = 30, now: datetime | None = None
) -> dict[str, int]:
    """Joins to this business's group buys in the last `days` days: how many
    sign-ups (people) and how many units they took. A join someone left is
    deleted (routers/group_buys.py `leave`), so it is not counted. The
    «תובנות» line reads it; nothing else does yet."""
    cutoff = (now or utc_now()) - timedelta(days=days)
    people, units = (
        db.query(
            func.count(GroupBuyCommit.id),
            func.coalesce(func.sum(GroupBuyCommit.quantity), 0),
        )
        .join(GroupBuy, GroupBuy.id == GroupBuyCommit.group_buy_id)
        .filter(
            GroupBuy.producer_id == producer_id, GroupBuyCommit.created_at >= cutoff
        )
        .one()
    )
    return {"people": int(people or 0), "units": int(units or 0)}


class WeeklyNumbers(TypedDict):
    profile_views: int
    whatsapp_clicks: int
    contact_clicks: int
    new_followers: int


def weekly_numbers(
    db: Session, producer_id: UUID, now: datetime | None = None
) -> WeeklyNumbers:
    """The last-7-days column of the dashboard, for the weekly email.

    Same counts the analytics endpoint makes for `last_7d` and
    `new_followers_this_week` — not a copy of their queries; the views and
    clicks wait for a whole week of the clean count (whole_window_count).
    `now` is naive UTC (the columns' shape) and defaults to `utc_now()`, the
    dashboard's clock; the weekly job passes its run time so one run counts
    one window.
    """
    now = now or utc_now()
    return {
        "profile_views": whole_window_count(db, producer_id, "profile_views", 7, now),
        "whatsapp_clicks": whole_window_count(
            db, producer_id, "whatsapp_clicks", 7, now
        ),
        "contact_clicks": whole_window_count(db, producer_id, "contact_clicks", 7, now),
        "new_followers": new_followers_since(db, producer_id, now - timedelta(days=7)),
    }


# ============================================================
# MEH-4609 — «מאיפה הגיעו אלייך»: views by where they came from
# ============================================================

# A stored `producer_page_views.referrer` tag → the row the card shows.
# Only the tags that are NOT the site's own pages are listed: every other
# allowlisted tag (home, map, category, the landings… — analytics.py
# `_ALLOWED_REFERRERS`) is a page of the site and falls into `site_pages`,
# so a new card tag needs no edit here. NULL is `direct` (typed, bookmarked,
# an app that sends no referrer, or a page of the site that adds no `?from=`).
_SOURCE_OF_TAG: dict[str, str] = {
    "search": "search",
    "share": "share",
    "qr": "qr",
    "google": "google",
    "ai": "ai",
    "whatsapp": "social",
    "instagram": "social",
    "facebook": "social",
    "email": "email",
    "cart-reminder": "email",  # Refs MEH-4069
    "other-site": "other_site",
}
# The order the card lists them in: what the site brought, what the owner
# brought, what came from outside.
SOURCE_KEYS: tuple[str, ...] = (
    "search",
    "site_pages",
    "share",
    "qr",
    "google",
    "ai",
    "social",
    "email",
    "other_site",
    "direct",
)


def _source_key(tag: str | None) -> str:
    if tag is None:
        return "direct"
    return _SOURCE_OF_TAG.get(tag, "site_pages")


def traffic_sources(
    db: Session, producer_id: UUID, now: datetime | None = None
) -> dict[str, list[dict[str, Any]]]:
    """MEH-4609: unique page views by source, for last_7d and last_30d.

    Each row is one visitor per Israel day PER SOURCE (unique_views_count,
    grouped by the stored tag), so a visitor who came twice in a day, once
    from Google and once from the site's search, counts in both rows; the
    rows can therefore add up to a little more than `profile_views`. The card
    shows the rows and no total, so the two never stand side by side.

    Raw rows only: no `total` arm, because the roll-up keeps no referrer and
    raw views are purged after 90 days (RAW_RETENTION_DAYS). Rows at 0 are
    left out; the order is SOURCE_KEYS."""
    anchor = now or utc_now()
    out: dict[str, list[dict[str, Any]]] = {}
    for label, days in WINDOWS:
        if days is None:
            continue
        rows = (
            db.query(
                ProducerPageView.referrer,
                unique_views_count(israel_day_of(ProducerPageView.created_at)).label(
                    "count"
                ),
            )
            .filter(
                ProducerPageView.producer_id == producer_id,
                ProducerPageView.created_at >= anchor - timedelta(days=days),
                counted(ProducerPageView.created_at),
            )
            .group_by(ProducerPageView.referrer)
            .all()
        )
        by_key: dict[str, int] = {}
        for tag, count in rows:
            key = _source_key(tag)
            by_key[key] = by_key.get(key, 0) + int(count or 0)
        out[label] = [
            {"key": key, "count": by_key[key]} for key in SOURCE_KEYS if by_key.get(key)
        ]
    return out


def agent_appearances(
    db: Session, producer_id: UUID, today: date | None = None
) -> dict[str, dict[str, Any]]:
    """MEH-4610: how often AI assistants showed this business in the MCP search
    results (`shown`) and opened its card (`opened`), for last_7d and
    last_30d, in total and by assistant family, most shown first.

    Israel days, today included (the counts reach the table within a minute,
    services/agent_usage.py). No `total` arm: the card shows 7 or 30 days and
    the counting started with MEH-4610, so «הכל» would only repeat 30 days."""
    end = today or israel_today()
    out: dict[str, dict[str, Any]] = {}
    for label, days in WINDOWS:
        if days is None:
            continue
        rows = (
            db.query(
                ProducerAgentDaily.family,
                ProducerAgentDaily.kind,
                func.sum(ProducerAgentDaily.calls),
            )
            .filter(
                ProducerAgentDaily.producer_id == producer_id,
                ProducerAgentDaily.day > end - timedelta(days=days),
            )
            .group_by(ProducerAgentDaily.family, ProducerAgentDaily.kind)
            .all()
        )
        by_family: dict[str, dict[str, int]] = {}
        for family, kind, calls in rows:
            if kind not in ("shown", "opened"):
                continue
            entry = by_family.setdefault(family, {"shown": 0, "opened": 0})
            entry[kind] += int(calls or 0)
        assistants: list[dict[str, Any]] = [
            {"name": name, "shown": counts["shown"], "opened": counts["opened"]}
            for name, counts in sorted(
                by_family.items(),
                key=lambda item: (-item[1]["shown"], -item[1]["opened"], item[0]),
            )
        ]
        out[label] = {
            "shown": sum(row["shown"] for row in assistants),
            "opened": sum(row["opened"] for row in assistants),
            "assistants": assistants,
        }
    return out
