"""
Module:   utc_datetime
Purpose:  One column type for every instant the app stores: Python sees a
          timezone-aware UTC datetime, whatever the database column is.
Touches:  SQLAlchemy type layer only (no I/O of its own).
Does NOT: change the database. Until the MEH-4443 C3 migration, the columns
          that use it are still `timestamp without time zone` holding UTC;
          after it they are `timestamptz`. This type is what lets the code
          ship first and the columns follow a release later (code first,
          then schema, the order of GitLab's and Postgres wiki's advice).
History:  MEH-4443 step C3. Replaces the naive-UTC convention of MEH-2384
          (`utc_now()` used to strip the zone so it could be compared with
          naive columns).
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from sqlalchemy import DateTime
from sqlalchemy.engine import Dialect
from sqlalchemy.types import TypeDecorator


class UtcDateTime(TypeDecorator[datetime]):
    """An instant in UTC: aware in Python, naive UTC in a naive column.

    Bind: an aware value is converted to UTC; a naive value is taken as UTC
    (what every writer stored before C3). For a naive column the zone is then
    dropped, so the stored text is the same as before.
    Result: the value comes back aware, in UTC, from Postgres and SQLite
    alike (SQLite, the test database, has no zones at all).

    `timezone` follows the column: False for the columns not yet migrated,
    True once the C3 migration changes them, with no code change around it.
    """

    impl = DateTime
    cache_ok = True

    def __init__(self, timezone: bool = False, **kw: Any) -> None:
        super().__init__(timezone=timezone, **kw)
        # SQLAlchemy's cache key reads attributes named by __init__ parameters.
        self.timezone = timezone

    def process_bind_param(
        self, value: datetime | None, dialect: Dialect
    ) -> datetime | None:
        if value is None:
            return None
        if not isinstance(value, datetime):
            # A plain date or a string: leave it to the driver, as before.
            return value
        aware = as_utc(value)
        if self.timezone:
            return aware
        return aware.replace(tzinfo=None)

    def process_result_value(
        self, value: datetime | None, dialect: Dialect
    ) -> datetime | None:
        if value is None or not isinstance(value, datetime):
            return value
        return as_utc(value)


def as_utc(value: datetime) -> datetime:
    """The same instant, aware and in UTC. A naive value is taken as UTC."""
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)
