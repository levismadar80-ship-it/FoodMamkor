"""
Module:   page_payoffs (service)
Purpose:  MEH-4617 — «מה עוד אפשר להוסיף לעמוד» on the insights page: what
          the business's page is missing among the things that help people
          who reach it (a gallery of 3+ photos, a photo on every product, a
          photo of the owner), and for each, what pages on the whole site
          with it get compared to pages without it: WhatsApp taps per 100
          page views, last 30 rolled-up days.
Does NOT: compare the business with similar businesses or rank it (Sapir
          dropped that comparison on 11/12: it sets owners against each
          other), name any other business, or read raw view rows (the
          anonymous daily roll-up is enough and is kept forever).
Related:  models/analytics.py::ProducerAnalyticsDaily · services/analytics_rollup
          (writes the roll-up through yesterday) · routers/producer_me_analytics
          (`page_payoffs`) · frontend components/producer/PagePayoffsCard.jsx ·
          ProfileCompletenessCard (the same three items, as setup steps).
History:  MEH-4617 (creation, 11/12/2026).

WHEN A NUMBER IS SHOWN
  Only when each side of the split (pages with the thing, pages without it)
  has at least MIN_BUSINESSES live businesses with MIN_VIEWS views or more in
  the window, and pages with it get clearly more taps (CLEAR_LIFT relative and
  CLEAR_GAP absolute). Otherwise the item is still listed, with no number: a
  small or noisy sample must not be dressed up as a promise.

# DO NOT add a per-business comparison or a rank here (dropped 11/12).
"""

from __future__ import annotations

import time
from collections.abc import Sequence
from datetime import date, timedelta
from typing import Any, TypedDict
from uuid import UUID

from sqlalchemy import Integer, Row, cast, func
from sqlalchemy.orm import Session

from app.models import Producer, ProducerAnalyticsDaily, Product
from app.services.producer_listing import is_business
from app.services.analytics import skip_insight
from app.services.count_start import counted_day  # MEH-4467
from app.utils.clock import israel_today

# In the order the card lists them.
PAYOFF_KEYS: tuple[str, ...] = ("gallery", "product_photos", "owner_photo")

GALLERY_MIN = 3  # «גלריה»: three photos or more
WINDOW_DAYS = 30
MIN_VIEWS = 30  # a business counts in the averages from this many views
MIN_BUSINESSES = 20  # per side of the split
CLEAR_LIFT = 1.25  # with ≥ 1.25 × without …
CLEAR_GAP = 0.3  # … and at least 0.3 more taps per 100 views
CACHE_SECONDS = 6 * 60 * 60


class Payoff(TypedDict):
    key: str
    with_per_100: float | None
    without_per_100: float | None
    # «תמונה לכל מוצר» only (products-without-photo reminder, 25/12/2026):
    # how many public products have no photo, out of how many. None elsewhere.
    missing_count: int | None
    total: int | None


class _Cache(TypedDict):
    at: float
    day: date | None
    rates: dict[str, tuple[float, float] | None] | None


_cache: _Cache = {"at": 0.0, "day": None, "rates": None}


def _features(
    images: list[str] | None,
    owner_photo_url: str | None,
    products: int,
    products_with_photo: int,
) -> dict[str, bool | None]:
    """Which of PAYOFF_KEYS a page has. None = does not apply (no products)."""
    return {
        "gallery": len([i for i in (images or []) if i]) >= GALLERY_MIN,
        "product_photos": (products_with_photo >= products) if products else None,
        "owner_photo": bool((owner_photo_url or "").strip()),
    }


def _product_counts(
    db: Session, producer_ids: list[UUID] | None = None
) -> dict[UUID, tuple[int, int]]:
    q = db.query(
        Product.producer_id,
        func.count(Product.id),
        func.sum(
            cast(
                func.coalesce(func.length(func.trim(Product.image_url)), 0) > 0, Integer
            )
        ),
    ).filter(Product.on_public_page())
    if producer_ids is not None:
        q = q.filter(Product.producer_id.in_(producer_ids))
    return {
        pid: (int(n or 0), int(w or 0))
        for pid, n, w in q.group_by(Product.producer_id).all()
    }


def product_photo_counts(db: Session, producer_id: UUID) -> tuple[int, int]:
    """(public products, of them with a photo) for one business. The same
    rule as the card and the site-wide averages; the weekly owner email reads
    it too (weekly_owner_summary), so the two never disagree."""
    return _product_counts(db, [producer_id]).get(producer_id, (0, 0))


def _rate(clicks: int, views: int) -> float:
    return round(clicks * 100.0 / views, 1) if views else 0.0


def _window_rows(db: Session, today: date) -> Sequence[Row[Any]]:
    """Views and WhatsApp taps of every business seen enough in the window."""
    end = today - timedelta(days=1)  # the roll-up never holds today
    start = end - timedelta(days=WINDOW_DAYS - 1)
    views = func.sum(ProducerAnalyticsDaily.views_unique)
    clicks = func.sum(ProducerAnalyticsDaily.whatsapp_clicks)
    return (
        db.query(
            Producer.id,
            Producer.images,
            Producer.owner_photo_url,
            views,
            clicks,
        )
        .join(ProducerAnalyticsDaily, ProducerAnalyticsDaily.producer_id == Producer.id)
        .filter(
            is_business(),
            ProducerAnalyticsDaily.day >= start,
            ProducerAnalyticsDaily.day <= end,
            counted_day(ProducerAnalyticsDaily.day),
        )
        .group_by(Producer.id, Producer.images, Producer.owner_photo_url)
        .having(views >= MIN_VIEWS)
        .all()
    )


def _sums_by_side(
    rows: Sequence[Row[Any]], counts: dict[Any, tuple[int, int]]
) -> dict[str, dict[bool, list[int]]]:
    # key -> side (True = has it) -> [businesses, views, clicks]
    sums: dict[str, dict[bool, list[int]]] = {
        k: {True: [0, 0, 0], False: [0, 0, 0]} for k in PAYOFF_KEYS
    }
    for pid, images, owner_photo, v, c in rows:
        n, w = counts.get(pid, (0, 0))
        for key, has in _features(images, owner_photo, n, w).items():
            if has is None:
                continue
            side = sums[key][bool(has)]
            side[0] += 1
            side[1] += int(v or 0)
            side[2] += int(c or 0)
    return sums


def _clear_difference(yes: list[int], no: list[int]) -> tuple[float, float] | None:
    """(rate with it, rate without it), or None when the sample or gap is small."""
    if yes[0] < MIN_BUSINESSES or no[0] < MIN_BUSINESSES:
        return None
    with_r, without_r = _rate(yes[2], yes[1]), _rate(no[2], no[1])
    clear = with_r >= without_r * CLEAR_LIFT and with_r - without_r >= CLEAR_GAP
    return (with_r, without_r) if clear and without_r > 0 else None


def site_rates(db: Session) -> dict[str, tuple[float, float] | None]:
    """Per key: (taps per 100 views with it, without it), or None when the
    sample is too small or the difference is not clear. Cached per process."""
    today = israel_today()
    now = time.monotonic()
    if (
        _cache["rates"] is not None
        and _cache["day"] == today
        and now - _cache["at"] < CACHE_SECONDS
    ):
        return _cache["rates"]

    rows = _window_rows(db, today)
    counts = _product_counts(db, [r[0] for r in rows]) if rows else {}

    sums = _sums_by_side(rows, counts)
    rates = {
        key: _clear_difference(sums[key][True], sums[key][False]) for key in PAYOFF_KEYS
    }

    _cache.update({"at": now, "day": today, "rates": rates})
    return rates


def page_payoffs(db: Session, producer_id: UUID) -> list[Payoff]:
    """What this business's page is missing, each with the site-wide numbers
    when they are clear. Empty list = nothing missing (the card hides)."""
    producer = db.get(Producer, producer_id)
    if producer is None:
        return []
    try:
        n, w = product_photo_counts(db, producer_id)
        images: list[str] | None = producer.images
        owner_photo: str | None = producer.owner_photo_url
        has = _features(images, owner_photo, n, w)
        missing = [k for k in PAYOFF_KEYS if has[k] is False]
        if not missing:
            return []
        rates = site_rates(db)
        out: list[Payoff] = []
        for key in missing:
            pair = rates.get(key)
            out.append(
                {
                    "key": key,
                    "with_per_100": pair[0] if pair else None,
                    "without_per_100": pair[1] if pair else None,
                    "missing_count": n - w if key == "product_photos" else None,
                    "total": n if key == "product_photos" else None,
                }
            )
        return out
    except Exception as exc:  # noqa: BLE001 — an insights extra never breaks the page
        skip_insight(db, exc, "page_payoffs")
        return []


# Kept for tests: a fresh process starts empty.
def _reset_cache() -> None:
    _cache.update({"at": 0.0, "day": None, "rates": None})


__all__ = [
    "PAYOFF_KEYS",
    "Payoff",
    "page_payoffs",
    "product_photo_counts",
    "site_rates",
]
