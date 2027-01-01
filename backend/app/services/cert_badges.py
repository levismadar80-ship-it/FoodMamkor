"""
Module:   cert_badges
Purpose:  Which certificate badges (organic, olive oil), which supervising
          bodies («מי משגיח», kashrut_supervision.py) and which «בעונה» badge
          a business shows today, set on a page of producers in one query.
Touches:  kashrut_badge_requests (read only).
Does NOT: grant or approve a badge (backend/app/routers/admin_kashrut.py), or
          decide kashrut badges, which keep producers.kashrut_badges and the
          business's one expiry (kashrut_grant.py).
Related:  backend/app/services/trust_tier.py (CERT_BADGE_CODES) ·
          frontend/lib/badges.js (earnsBadge: cert_*, in_season).
History:  MEH-4159 (creation); MEH-4406 (produce by product names);
          MEH-4467 (kashrut_supervision, from the same query).
"""

from __future__ import annotations

from collections.abc import Iterable
from datetime import date
from typing import Any

from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.models import KashrutBadgeRequest
from app.models.models import Category, Producer
from app.services.kashrut_supervision import supervision_of
from app.services.produce_season import produce_in_season, produce_in_season_clause
from app.services.producer_queries import attach_rescue_saving
from app.services.trust_tier import CERT_BADGE_CODES, STANDALONE_CODES
from app.utils.clock import israel_today

# One badge per subject. A business holding both olive-oil documents shows the
# lab test, the stronger statement about this season's oil.
_SUBJECT_ORDER = ("organic-certified", "olive-oil-lab", "olive-oil-board")
SAME_SUBJECT = {"olive-oil-board": "olive-oil-lab"}

# MEH-4159: the season of a category, by its stable slug (categories.slug), in
# Israel months. Olive oil: the new harvest's oil, November to January. Honey:
# the summer harvest and Rosh Hashana, August and September.
SEASON_MONTHS: dict[str, frozenset[int]] = {
    "oil": frozenset({11, 12, 1}),
    "honey": frozenset({8, 9}),
}


def _shown_codes(codes: Iterable[str]) -> list[str]:
    held = set(codes)
    shown = []
    for code in _SUBJECT_ORDER:
        if code in held and SAME_SUBJECT.get(code) not in held:
            shown.append(code)
    return shown


def shown_certificates(db: Session, producer_id: Any) -> list[str]:
    """The certificate badges a business's own approved, unexpired documents
    earn it, by the rule of attach_cert_badges, whatever the business's status."""
    rows = db.query(KashrutBadgeRequest.badge_code).filter(
        KashrutBadgeRequest.producer_id == producer_id,
        KashrutBadgeRequest.status == "approved",
        KashrutBadgeRequest.badge_code.in_(sorted(CERT_BADGE_CODES)),
        KashrutBadgeRequest.expires_on >= israel_today(),
    )
    return _shown_codes(str(code) for (code,) in rows)


def attach_cert_badges(producers: list[Any], db: Session) -> list[Any]:
    """Set `cert_badges` (badge codes) and `kashrut_supervision` («מי משגיח»)
    on each producer. One query per page.

    A badge shows only for an approved request whose printed expiry is today
    or later, on an approved business row. A request with no expiry shows
    nothing: the admin must enter the date printed on the document.
    """
    for p in producers:
        p.cert_badges = []
        p.kashrut_supervision = None
    eligible = [
        p
        for p in producers
        if getattr(p, "status", None) == "approved"
        and getattr(p, "kind", "producer") == "producer"
    ]
    if not eligible:
        return producers
    today = israel_today()
    rows = (
        db.query(
            KashrutBadgeRequest.producer_id,
            KashrutBadgeRequest.badge_code,
            KashrutBadgeRequest.supervisor_name,
        )
        .filter(
            KashrutBadgeRequest.producer_id.in_([p.id for p in eligible]),
            KashrutBadgeRequest.status == "approved",
            KashrutBadgeRequest.badge_code.in_(sorted(STANDALONE_CODES)),
            KashrutBadgeRequest.expires_on.isnot(None),
            KashrutBadgeRequest.expires_on >= today,
        )
        .all()
    )
    held: dict[Any, set[str]] = {}
    bodies: dict[Any, list[tuple[str, str | None]]] = {}
    for producer_id, code, name in rows:
        if code in CERT_BADGE_CODES:
            held.setdefault(producer_id, set()).add(code)
        else:
            bodies.setdefault(producer_id, []).append((code, name))
    for p in eligible:
        p.cert_badges = _shown_codes(held.get(p.id, ()))
        p.kashrut_supervision = supervision_of(p, bodies.get(p.id, ()))
    return producers


def season_for(category_slugs: Iterable[str | None], today: date) -> str | None:
    """The slug of the first of the business's categories in season today."""
    for slug in category_slugs:
        if slug and today.month in SEASON_MONTHS.get(slug, frozenset()):
            return slug
    return None


def _mentions_olive(p: Any) -> bool:
    """The «שמנים» category holds every oil; its season and tooltip are olive
    oil's. Only a business whose own words name the olive gets it (MEH-4159)."""
    fields = ("name", "short_description", "description")
    return any("זית" in str(getattr(p, f, None) or "") for f in fields)


def attach_in_season(producers: list[Any], db: Session | None = None) -> list[Any]:
    """Set `in_season` to the category slug in season today, or None. With a
    session, a fruit or vegetable business with a product in season gets
    "fruit" or "veg", the crop's category (MEH-4406, produce_season.py)."""
    today = israel_today()
    produce = produce_in_season(db, producers, today.month) if db is not None else {}
    for p in producers:
        slugs = {
            getattr(c, "slug", None) for c in (getattr(p, "categories", None) or [])
        }
        if "oil" in slugs and not _mentions_olive(p):
            slugs.discard("oil")
        p.in_season = season_for(sorted(s for s in slugs if s), today)
        if p.in_season is None:
            p.in_season = produce.get(p.id)
    return producers


def in_season_now_clause(today: date | None = None) -> Any:
    """SQL condition for "in season now", the one meaning across the site
    (MEH-4406): an editor's mark that has not expired, OR a category whose
    calendar season (SEASON_MONTHS) is this month, OR a fruit or vegetable
    business with a product in season (produce_season.py). The «שמנים» category counts
    only with «זית» in the business's own words, as on the card badge.

    Never NULL, so its negation partitions the table (`?in_season=false`)."""
    day = today or israel_today()
    mark = Producer.in_season_until.is_not(None) & (Producer.in_season_until >= day)
    by_calendar = []
    for slug, months in SEASON_MONTHS.items():
        if day.month not in months:
            continue
        cond = Producer.categories.any(Category.slug == slug)
        if slug == "oil":
            words = (
                func.coalesce(Producer.name, "")
                + " "
                + func.coalesce(Producer.short_description, "")
                + " "
                + func.coalesce(Producer.description, "")
            )
            cond = cond & words.contains("זית")
        by_calendar.append(cond)
    produce = produce_in_season_clause(day.month)  # MEH-4406
    if produce is not None:
        by_calendar.append(produce)
    return or_(mark, *by_calendar) if by_calendar else mark


def attach_page_badges(producers: list[Any], db: Session) -> list[Any]:
    """The computed badges of a page of businesses: «מצילים מזון» (MEH-2716),
    the certificate badges, «מי משגיח» and «בעונה» (MEH-4159). One query each."""
    attach_rescue_saving(producers, db)
    attach_cert_badges(producers, db)
    return attach_in_season(producers, db)
