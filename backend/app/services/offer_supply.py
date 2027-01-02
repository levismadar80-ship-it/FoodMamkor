"""
Module:   offer_supply
Purpose:  Which businesses have something on today besides their products: a
          surprise bag today, an open group buy, an upcoming event, a listed
          experience (MEH-3824). Feeds the map's four «סינון» switches (the
          ?rescue_today / ?group_buy / ?event / ?experience filters) and the
          per-business flags the switches are gated on.
          Also the ONE query of what the public may see of each kind, which the
          public lists, the detail pages, the search, the chat and the AI
          connector all start from:
            - group buys: public_group_buys_query, group_buy_tab_query,
              is_group_buy_public
            - experiences: visible_experiences_query (a page by link),
              listed_experiences_query (the list)
            - events: public_event_feed_query
            - recipes: public_recipes_query; published_recipe() for a business
              the caller has already resolved
            - bags: rescue_today_query (shared with attach_rescue_today); the
              bag list itself is rescue_reads.public_offers_query
          tests/test_meh3824_offer_filters.py pins each flag against the
          public list it mirrors.
          `attach_bulk_offers` (MEH-4698, Topaz 16/12): a business's quantity price from
          an open group buy, for the card, so a restaurant sees it in the
          listing and not only on the group's page.
          `opportunities_tab_shown`: has the bottom bar's «הזדמנויות» tab joined
          (routers/marketing.py GET /opportunities-tab, BottomNav.jsx).
Touches:  admin_settings, one row, written once (opportunities_tab_shown
          commits); everything else here only reads.
Related:  services/producer_listing.py (applies the filter, OR across kinds);
          services/producer_queries.py attach_rescue_today;
          frontend/lib/filter-taxonomy.js (the four map axes, gate "count").
History:  MEH-4467 (the public queries, from routers/events.py, experiences.py
          and group_buys.py; five services and four routers read them there)
"""

from __future__ import annotations

from typing import Any
from uuid import UUID

from sqlalchemy import ColumnElement, false, or_
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Query, Session, joinedload

from app.models import (
    Event,
    Experience,
    Producer,
    ProducerLocation,
    ProducerRecipe,
    RescueOffer,
    User,
)
from app.models.events import GroupBuy
from app.models.models import AdminSetting
from app import pricing
from app.services import capabilities
from app.services.listing_delivery_filters import _city_matches
from app.utils.clock import israel_today, utc_now
from app.constants import GROUP_BUY_LIVE_STATUSES

# The axis keys, in the order the filter sheet shows them.
OFFER_KEYS = ("rescue_today", "group_buy", "event", "experience")


def rescue_today_query(db: Session) -> Query[Any] | None:
    """Today's reservable bags with their business id, or None while the pilot
    is off or names no town. The bag list's own filters (rescue_reads), limited
    to today in Israel time."""
    # Call-time imports: rescue_reads imports producer_listing, which imports
    # producer_queries, which imports this module's caller.
    from app.services.producer_queries import _rescue_pilot_on
    from app.services.rescue_reads import (
        RESERVE_CLOSES_BEFORE_END,
        pilot_town_clause,
        public_business_clauses,
        rescue_cities,
    )

    if not _rescue_pilot_on():
        return None
    pilot = rescue_cities()
    if not pilot:
        return None
    return (
        db.query(RescueOffer, ProducerLocation.producer_id)
        .join(ProducerLocation, RescueOffer.producer_location_id == ProducerLocation.id)
        .join(Producer, ProducerLocation.producer_id == Producer.id)
        .filter(
            pilot_town_clause(ProducerLocation.city, pilot),  # MEH-4160
            RescueOffer.date == israel_today(),
            RescueOffer.status == "active",
            RescueOffer.qty_left > 0,
            RescueOffer.pickup_end > utc_now() + RESERVE_CLOSES_BEFORE_END,
            *public_business_clauses(),
        )
    )


def public_event_feed_query(db: Session) -> Query[Event]:
    """The rows GET /events lists for a stranger with no filter: active, an
    approved non-test business, today (Israel) onward (MEH-3824).

    `/events/upcoming` and the map's «אירועים» switch (`offer_condition`
    below) build on this one. `list_events` keeps its
    own, because an admin or an owner viewing their own page bypasses the
    business gate there; tests/test_meh3824_offer_filters.py pins that the
    two agree.
    """
    # Call-time: producer_listing imports this module.
    from app.services.producer_listing import not_test_producer

    return (
        db.query(Event)
        .join(Producer, Event.producer_id == Producer.id)
        .filter(
            Event.is_active.is_(True),
            Producer.status == "approved",
            not_test_producer(),
            Event.event_date >= israel_today(),
        )
    )


def visible_experiences_query(db: Session) -> Query[Experience]:
    """The ONE definition of "this experience is public". Both public read
    paths build on it — the listing below and the detail route's stranger
    branch.

    Two conditions, and the second is what MEH-1749 added:

    1. ``Experience.status == "approved"`` — admin moderation passed.
    2. **The host's business is approved.** LOCK (אישור ידני לכל בית עסק):
       content reaches the public only from an approved business. Experiences
       were the only surface without this — events (``events.py:167``),
       recipes (``producer_recipes.py:335-345``) were already gated; group
       buys gained the same gate later (``public_group_buys_query``,
       MEH-2484 — before it, only creation required an approved business).

    The walk is two hops because an Experience is keyed on a **User**, not a
    Producer: ``Experience.host_user_id`` (``models.py:1051``) →
    ``User.producer`` (``models.py:451``) → ``Producer.status``. Both joins are
    INNER, so a host with no business at all (``producer_id IS NULL``) is
    excluded by the join itself rather than by a second condition.

    DO NOT re-express this predicate inline in a route — MEH-1740 is the
    precedent: the click route grew its own copy of the BOLA gate, the copy
    drifted, and the surface leaked. One definition, two callers.

    Deliberately NOT included here, because both are route-specific and
    predate this gate:
      * ``event_date >= today`` — the listing hides past experiences (a
        recurring one stays listed, MEH-3250); the detail route still serves
        them by direct link.
      * ``is_active`` — MEH-1419 drops host-cancelled ones from the feed only.
    """
    # Call-time: producer_listing imports this module.
    from app.services.producer_listing import is_business

    return (
        db.query(Experience)
        .options(joinedload(Experience.host).joinedload(User.producer))
        .join(User, Experience.host_user_id == User.id)
        .join(Producer, User.producer_id == Producer.id)
        .filter(
            Experience.status == "approved",
            is_business(),  # MEH-2459
        )
    )


def listed_experiences_query(db: Session) -> Query[Experience]:
    """``visible_experiences_query`` plus the two filters that define the public
    FEED specifically, as opposed to a directly-linked detail page.

    MEH-1918 extracted this. The two filters below used to sit inline in
    ``list_experiences``, which was fine while the listing was their only
    caller; the nav-visibility count is a second caller, and a count that
    disagrees with the list it advertises is worse than no count at all — the
    nav would promise a page that renders empty.

    Same reasoning, one level down, as the ``DO NOT re-express this predicate
    inline`` note on ``visible_experiences_query`` above (MEH-1740): one
    definition, two callers.
    """
    return visible_experiences_query(db).filter(
        # MEH-1883: Israel calendar day — same reasoning as events.py. A UTC
        # "today" drops an experience from the public feed at 21:00 the
        # evening before it happens.
        # MEH-3219 B12: a recurring experience's event_date is its FIRST
        # occasion, so it stays listed after it — the same rule the host cap
        # below (create) already applies.
        (Experience.event_date >= israel_today()) | Experience.is_recurring.is_(True),
        # MEH-1419: a host-cancelled experience drops from the public feed
        # (mirrors events.py:73). It stays visible on GET /experiences/mine.
        Experience.is_active.is_(True),
    )


def published_recipe() -> tuple[ColumnElement[bool], ...]:
    """The two conditions a recipe itself must meet to be public. A caller
    that resolved the live business already (the pages under its address)
    adds only these; everyone else starts from public_recipes_query."""
    return (
        ProducerRecipe.published.is_(True),
        ProducerRecipe.moderation_status == "approved",
    )


def public_recipes_query(db: Session) -> Query[ProducerRecipe]:
    """The ONE definition of "this recipe is public": published, approved, and
    of a live business (MEH-4467: it was written in five places)."""
    # Call-time: producer_listing imports this module.
    from app.services.producer_listing import is_business

    return (
        db.query(ProducerRecipe)
        .join(Producer, ProducerRecipe.producer_id == Producer.id)
        .filter(is_business(), *published_recipe())
    )


def public_group_buys_query(db: Session) -> Query[GroupBuy]:
    """The ONE definition of "this group buy is public" (MEH-2484).

    LOCK (בתי עסק מאושרים בלבד): a group buy reaches the public only while its
    business is a live business — ``producer_listing.is_business()``, i.e.
    approved and ``kind='producer'``. Creation already required a verified
    business, but a business rejected or suspended AFTER opening a group buy
    left it in the public list, on its page, and (since MEH-2478) in the
    sitemap with a ``seller.url`` that 404s.

    Three callers: the public list, the detail route's stranger branch and the
    join. DO NOT re-express the predicate inline in a route — same reasoning as
    ``visible_experiences_query`` (MEH-1749 / MEH-1740): a second
    copy drifts and the surface leaks.
    """
    # Call-time: producer_listing imports this module.
    from app.services.producer_listing import is_business

    return (
        db.query(GroupBuy)
        .join(Producer, GroupBuy.producer_id == Producer.id)
        .filter(is_business())
    )


def is_group_buy_public(db: Session, group_buy_id: UUID) -> bool:
    return (
        public_group_buys_query(db).filter(GroupBuy.id == group_buy_id).first()
        is not None
    )


def _taking_orders(q: Query[GroupBuy]) -> Query[GroupBuy]:
    """Without the groups of a business that takes no new paid order (MEH-3180):
    joining one is refused, so no list or card may invite to it."""
    if not pricing.billing_is_on():
        return q
    return q.filter(GroupBuy.producer_id.notin_(capabilities.stopped_businesses()))


def group_buy_tab_query(db: Session, status: str, city: str | None) -> Query[GroupBuy]:
    """The rows one public status tab lists — shared by the list and the
    counts, so a tab's count and its list can never disagree (MEH-3128)."""
    q = public_group_buys_query(db).filter(GroupBuy.status == status)  # MEH-2484
    if status == "open":
        # MEH-2540: an open group buy past its deadline stays open until the
        # daily expiry job closes it (MEH-3287, services/group_buy_expiry.py),
        # so between the deadline and that run the «פתוחות» tab would list it
        # next to a join button the commit route refuses. The list only — its
        # page still resolves for a shared link and says the deadline passed.
        q = q.filter(GroupBuy.deadline >= utc_now())
        # MEH-4467: the tab says «פתוחות להצטרפות», so a group whose business
        # stopped joins is not in it. Its page and its members' own list read
        # other queries and keep it.
        q = q.filter(GroupBuy.joins_closed_at.is_(None))
        q = _taking_orders(q)
    if city:
        q = q.filter(_city_matches(GroupBuy.city, city))
    return q


def _producer_ids(db: Session, key: str) -> Query[Any] | None:
    """A one-column query of business ids that have `key` on, or None when
    the kind is off entirely (bags outside the pilot)."""
    if key == "rescue_today":
        q = rescue_today_query(db)
        return None if q is None else q.with_entities(ProducerLocation.producer_id)
    if key == "group_buy":
        return group_buy_tab_query(db, "open", None).with_entities(GroupBuy.producer_id)
    if key == "event":
        return public_event_feed_query(db).with_entities(Event.producer_id)
    if key == "experience":
        return listed_experiences_query(db).with_entities(User.producer_id)
    raise ValueError(f"unknown offer key {key!r}")


def offer_condition(db: Session, keys: list[str]) -> ColumnElement[bool] | None:
    """The listing filter: a business with ANY of the asked kinds (OR, like
    the service group). None when no key is asked. A kind that is off
    entirely contributes nothing, so asking only for it matches no business
    rather than every business."""
    asked = [k for k in OFFER_KEYS if k in keys]
    if not asked:
        return None
    parts = []
    for key in asked:
        ids = _producer_ids(db, key)
        if ids is not None:
            parts.append(Producer.id.in_(ids.subquery().select()))
    if not parts:
        return false()
    return or_(*parts) if len(parts) > 1 else parts[0]


def attach_offer_flags(producers: list[Any], db: Session) -> list[Any]:
    """Batch-set `has_open_group_buy`, `has_upcoming_event` and
    `has_listed_experience` on one page of businesses: one query per kind for
    the page. The bag has its own field (`rescue_today`, attach_rescue_today),
    because the card shows its window and price."""
    if not producers:
        return producers
    fields = {
        "group_buy": "has_open_group_buy",
        "event": "has_upcoming_event",
        "experience": "has_listed_experience",
    }
    ids = [p.id for p in producers]
    found: dict[str, set[Any]] = {}
    for key, field in fields.items():
        q = _producer_ids(db, key)
        rows = [] if q is None else q.filter(Producer.id.in_(ids)).distinct().all()
        found[field] = {r[0] for r in rows}
    for p in producers:
        for field, have in found.items():
            setattr(p, field, p.id in have)
    attach_bulk_offers(producers, db)  # MEH-4698: the card's quantity price
    return producers


def attach_bulk_offers(producers: list[Any], db: Session) -> list[Any]:
    """MEH-4698: set `bulk_offer` on one page of businesses (Topaz 16/12, like
    Shopify B2B's «מ-10 יחידות, X ליחידה» beside the product): the quantity
    price of one of the business's group buys that still takes joins, or None.

    Only a price a buyer can still get, by the group page's own gate
    (GroupBuyDetailClient `joinable`, GroupBuyBulkOffer): public, open or
    funded (a funded group keeps taking joins, MEH-3289), deadline ahead,
    joining not closed, not full of people, room left for the minimum
    (`units_left`, MEH-3592), the cap allows it (`reachable_bulk`) and the
    price is below what a unit costs now (tiers / frozen price). With several,
    the one whose deadline comes first. Two queries for the page."""
    from sqlalchemy.orm import selectinload

    from app.services import group_buy_capacity as capacity
    from app.services import group_buy_pricing as prices

    for p in producers:
        p.bulk_offer = None
    if not producers:
        return producers
    rows = (
        _taking_orders(public_group_buys_query(db))
        .filter(
            GroupBuy.producer_id.in_([p.id for p in producers]),
            GroupBuy.status.in_(GROUP_BUY_LIVE_STATUSES),
            GroupBuy.deadline >= utc_now(),
            GroupBuy.bulk_min_units.isnot(None),
            GroupBuy.joins_closed_at.is_(None),
        )
        .options(selectinload(GroupBuy.commits))
        .order_by(GroupBuy.deadline.asc(), GroupBuy.id.asc())
        .all()
    )
    offers: dict[Any, dict[str, Any]] = {}
    for gb in rows:
        if gb.producer_id in offers:
            continue
        bulk = prices.reachable_bulk(gb)
        if bulk is None:
            continue
        joined_units = sum(c.quantity or 0 for c in gb.commits)
        if capacity.is_full(gb, len(gb.commits), joined_units):
            continue
        left = capacity.units_left(gb, joined_units)
        if left is not None and left < bulk[0]:
            continue
        now = prices.group_buy_unit_price(gb, prices.committed_units(gb.commits))
        if bulk[1] >= now:
            continue
        offers[gb.producer_id] = {
            "group_buy_id": gb.id,
            "product_name": gb.product_name,
            "unit": gb.unit,
            "min_units": bulk[0],
            "price_per_unit": bulk[1],
        }
    for p in producers:
        p.bulk_offer = offers.get(p.id)
    return producers


# The «הזדמנויות» tab of the phone's bottom bar joins by itself the first time
# enough businesses have something open at once, and from then on it stays, also
# on a day with nothing open: a bar that gains and loses tabs is what Sapir asked
# to avoid (28/12/2026). The row below is written once and is not a key of
# DEFAULT_SETTINGS, so PUT /admin/settings cannot turn the tab off.
OPPORTUNITIES_TAB_KEY = "opportunities_tab_since"
# One or two open offers would leave most visitors on a page with almost nothing.
OPPORTUNITIES_TAB_BUSINESSES = 3


def _businesses_with_an_offer(db: Session) -> set[UUID]:
    # At call time, for the reason given in rescue_today_query.
    from app.services.rescue_reads import (
        public_offers_query,
        rescue_bags_enabled,
        rescue_cities,
    )

    reads: list[Query[Any]] = [
        public_event_feed_query(db),
        listed_experiences_query(db),
        group_buy_tab_query(db, "open", None),
    ]
    if rescue_bags_enabled():
        bags = public_offers_query(db, today=israel_today(), pilot=rescue_cities())
        if bags is not None:
            reads.append(bags)
    # Every one of these queries joins the business that offers it.
    return {
        producer_id
        for read in reads
        for (producer_id,) in read.with_entities(Producer.id).distinct()
    }


def opportunities_tab_shown(db: Session) -> bool:
    """Has the tab joined the bar? The read that first finds enough businesses
    records it, so no job and no person has to."""
    if db.get(AdminSetting, OPPORTUNITIES_TAB_KEY) is not None:
        return True
    if len(_businesses_with_an_offer(db)) < OPPORTUNITIES_TAB_BUSINESSES:
        return False
    # Two first reads at once: the second finds the row and leaves it.
    db.execute(
        insert(AdminSetting)
        .values(key=OPPORTUNITIES_TAB_KEY, value=utc_now().isoformat())
        .on_conflict_do_nothing()
    )
    db.commit()
    return True
