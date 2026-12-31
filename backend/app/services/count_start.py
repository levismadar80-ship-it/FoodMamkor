# guard-ok: not yet in [tool.mypy].files: backend/pyproject.toml is edit-denied for agent sessions (MEH-442); `mypy --strict` passes on this file (30/12/2026). Add the line, then drop this one.
"""
Module:   count_start
Purpose:  The first day that views and clicks are counted from. Until 30/12/2026
          about 95% of the page views stored on the live site came from browsers
          driven by a program, our own tests among them, so Sapir chose a clean
          start: earlier rows stay in the database and no screen or email counts
          them.
Touches:  Readers add its condition to their queries. count_start_to_show()
          asks the three raw tables whether this business has earlier rows.
Does NOT: delete or change a row, or touch what the nightly roll-up writes
          (analytics_rollup.py): moving COUNT_SINCE back shows the old numbers.
          Orders, sign-ups, followers and reviews are not affected.
Related:  services/producer_insights.py (the windows), busy_times.py,
          page_payoffs.py, item_interest.py, search_terms.py,
          admin_dashboard.py, routers/producer_me_analytics.py, producer_me.py.
History:  MEH-4467 (creation, Sapir 30/12/2026 on a decision card).
"""

from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Any
from uuid import UUID

from sqlalchemy import ColumnElement
from sqlalchemy.orm import Session

from app.models import ContactClick, ProducerPageView, ProducerWhatsAppClick
from app.models.utc_datetime import as_utc
from app.utils.clock import israel_day_start, israel_today

# An Israel day. If the fix that stops counting our tests (PR 8553) goes live
# later than this, move it to that day.
COUNT_SINCE = date(2026, 12, 31)


def count_start() -> datetime:
    """Israel midnight of COUNT_SINCE, in UTC."""
    return israel_day_start(COUNT_SINCE)


def counted(time_col: Any) -> ColumnElement[bool]:
    """The row belongs to the clean count (an instant column)."""
    condition: ColumnElement[bool] = time_col >= count_start()
    return condition


def counted_day(day_col: Any) -> ColumnElement[bool]:
    """The same for an Israel-day column."""
    condition: ColumnElement[bool] = day_col >= COUNT_SINCE
    return condition


def count_start_to_show(db: Session, producer_id: UUID) -> date | None:
    """The day the owner's insights screen names, so that numbers that dropped
    at once are explained. None when nothing of hers is left out (a business
    that joined later, or was never opened before), and once the longest
    window the screen shows (30 days) holds clean days only."""
    if israel_today() - COUNT_SINCE >= timedelta(days=30):
        return None
    left_out = any(
        db.query(
            db.query(model.id)
            .filter(model.producer_id == producer_id, time_col < count_start())
            .exists()
        ).scalar()
        for model, time_col in (
            (ProducerPageView, ProducerPageView.created_at),
            (ProducerWhatsAppClick, ProducerWhatsAppClick.clicked_at),
            (ContactClick, ContactClick.clicked_at),
        )
    )
    return COUNT_SINCE if left_out else None


def comparable(start: datetime) -> bool:
    """The period that begins at `start` is wholly inside the clean count, so
    it may stand beside a later one («לעומת התקופה הקודמת»)."""
    return as_utc(start) >= count_start()
