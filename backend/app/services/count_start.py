"""
Module:   count_start
Purpose:  The first day that views and clicks are counted from. Until 30/12/2026
          about 95% of the page views stored on the live site came from browsers
          driven by a program, our own tests among them, so Sapir chose a clean
          start: earlier rows stay in the database and no screen or email counts
          them.
Touches:  Nothing by itself; readers add its condition to their queries.
Does NOT: delete or change a row, or touch what the nightly roll-up writes
          (analytics_rollup.py): moving COUNT_SINCE back shows the old numbers.
          Orders, sign-ups, followers and reviews are not affected.
Related:  services/producer_insights.py (the windows), busy_times.py,
          page_payoffs.py, item_interest.py, search_terms.py,
          admin_dashboard.py, routers/producer_me_analytics.py, producer_me.py.
History:  MEH-4467 (creation, Sapir 30/12/2026 on a decision card).
"""

from __future__ import annotations

from datetime import date, datetime, timezone
from datetime import time as dtime
from typing import Any

from sqlalchemy import ColumnElement

from app.utils.clock import ISRAEL_TZ

# An Israel day. If the fix that stops counting our tests (PR 8553) goes live
# later than this, move it to that day.
COUNT_SINCE = date(2026, 12, 31)


def count_start() -> datetime:
    """Israel midnight of COUNT_SINCE, in UTC."""
    local = datetime.combine(COUNT_SINCE, dtime.min, tzinfo=ISRAEL_TZ)
    return local.astimezone(timezone.utc)


def counted(time_col: Any) -> ColumnElement[bool]:
    """The row belongs to the clean count (an instant column)."""
    condition: ColumnElement[bool] = time_col >= count_start()
    return condition


def counted_day(day_col: Any) -> ColumnElement[bool]:
    """The same for an Israel-day column."""
    condition: ColumnElement[bool] = day_col >= COUNT_SINCE
    return condition


def comparable(start: datetime) -> bool:
    """The period that begins at `start` is wholly inside the clean count, so
    it may stand beside a later one («לעומת התקופה הקודמת»)."""
    aware = start if start.tzinfo else start.replace(tzinfo=timezone.utc)
    return aware >= count_start()
