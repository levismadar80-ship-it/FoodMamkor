"""
Module:   admin_liquidity
Purpose:  MEH-4553 — one admin table of how much demand reaches each live
          business: page views and contacts (WhatsApp + other channels) in
          the last 7 days next to the 7 days before, and whether the business
          has an owner account that sees its own numbers.
Touches:  reads producers, users, and (through producer_insights) the page-view
          and click tables. No writes.
Does NOT: count anything itself. Every number comes from
          producer_insights.metric_count / metric_count_between, the same
          functions the owner's «תובנות» screen and the weekly summary email
          use, so the admin and the owner never see two numbers for one week.
Related:  backend/app/services/producer_insights.py ·
          backend/app/routers/admin_extra.py `get_liquidity` ·
          frontend/components/admin/AdminLiquidity.jsx.
"""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any

from sqlalchemy.orm import Session

from app.models import Producer, User
from app.services.producer_insights import metric_count, metric_count_between
from app.services.producer_listing import is_business
from app.utils.clock import utc_now

WINDOW_DAYS = 7
CONTACT_METRICS: tuple[str, ...] = ("whatsapp_clicks", "contact_clicks")


def _business_counts(db: Session, pid: Any, now: datetime) -> dict[str, int]:
    """This week and the week before, for views and contacts."""
    prev_span = (
        now - timedelta(days=2 * WINDOW_DAYS),
        now - timedelta(days=WINDOW_DAYS),
    )
    return {
        "views": metric_count(db, pid, "profile_views", WINDOW_DAYS, now),
        "views_prev": metric_count_between(db, pid, "profile_views", prev_span),
        "contacts": sum(
            metric_count(db, pid, m, WINDOW_DAYS, now) for m in CONTACT_METRICS
        ),
        "contacts_prev": sum(
            metric_count_between(db, pid, m, prev_span) for m in CONTACT_METRICS
        ),
    }


def build_liquidity(db: Session, now: datetime | None = None) -> dict[str, Any]:
    """Rows sorted by fewest contacts first, then fewest views; plus totals.

    `now` is naive UTC (the columns' shape); tests pass it to pin the window.
    """
    now = now or utc_now()
    businesses = (
        db.query(Producer.id, Producer.name, Producer.slug, Producer.city)
        .filter(is_business())
        .all()
    )
    owned = {
        pid
        for (pid,) in db.query(User.producer_id)
        .filter(User.producer_id.isnot(None), User.is_blocked.isnot(True))
        .distinct()
        .all()
    }
    rows = []
    for pid, name, slug, city in businesses:
        rows.append(
            {
                "id": str(pid),
                "name": name,
                "slug": slug,
                "city": city or "",
                "has_owner": pid in owned,
                **_business_counts(db, pid, now),
            }
        )
    rows.sort(key=lambda r: (r["contacts"], r["views"], r["name"] or ""))
    return {
        "window_days": WINDOW_DAYS,
        "rows": rows,
        "totals": {
            "businesses": len(rows),
            "views": sum(r["views"] for r in rows),
            "contacts": sum(r["contacts"] for r in rows),
            "contacts_prev": sum(r["contacts_prev"] for r in rows),
            "no_contacts": sum(1 for r in rows if r["contacts"] == 0),
            "no_owner": sum(1 for r in rows if not r["has_owner"]),
        },
    }
