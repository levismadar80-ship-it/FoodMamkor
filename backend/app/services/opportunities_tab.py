"""
Module:   opportunities_tab
Purpose:  Whether the phone's bottom bar has its «הזדמנויות» tab. The tab joins
          by itself the first time enough businesses have something open at once
          (an event, an experience, a group buy or a surprise bag), and from
          then on it stays, also on a day with nothing open: a bar that gains
          and loses tabs is what Sapir asked to avoid (28/12/2026).
Touches:  admin_settings, one row, written once (commits).
Does NOT: define what is public: each kind starts from the query its own public
          list uses, as services/offer_search.py does. The row is not a key of
          DEFAULT_SETTINGS, so PUT /admin/settings cannot turn the tab off.
Related:  routers/marketing.py GET /opportunities-tab;
          frontend/components/BottomNav.jsx.
"""

from __future__ import annotations

from typing import Any
from uuid import UUID

from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Query, Session

from app.models.models import AdminSetting, Producer
from app.services.offer_supply import (
    group_buy_tab_query,
    listed_experiences_query,
    public_event_feed_query,
)
from app.services.rescue_reads import (
    public_offers_query,
    rescue_bags_enabled,
    rescue_cities,
)
from app.utils.clock import israel_today, utc_now

SETTING_KEY = "opportunities_tab_since"
# One or two open offers would leave most visitors on a page with almost nothing.
BUSINESSES_NEEDED = 3


def _businesses_with_an_offer(db: Session) -> set[UUID]:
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
    if db.get(AdminSetting, SETTING_KEY) is not None:
        return True
    if len(_businesses_with_an_offer(db)) < BUSINESSES_NEEDED:
        return False
    # Two first reads at once: the second finds the row and leaves it.
    db.execute(
        insert(AdminSetting)
        .values(key=SETTING_KEY, value=utc_now().isoformat())
        .on_conflict_do_nothing()
    )
    db.commit()
    return True
