"""
Module:   utc_datetime
Purpose:  One column type for every instant the app stores: Python sees a
          timezone-aware UTC datetime, whatever the database column is.
          Also `false_flag()`, the NOT NULL boolean that Producer and User
          repeat (here because models.py is at its 1,500-line cap), and the
          `CreatedAt` / `UpdatedAt` mixins for the older tables,
          `check_in()`, the text of a CHECK on a list of values, and
          `SiteLanguage`, the users.locale column (MEH-4467, the same cap).
Touches:  SQLAlchemy type layer only (no I/O of its own).
Does NOT: change the database. Revision 7c3e9a1d5b20 (MEH-4443 C3) made
          every column that uses it `timestamptz`; before it they were
          `timestamp without time zone` holding UTC. The code shipped first
          (#6633) and the columns followed a release later (code first, then
          schema, the order of GitLab's and Postgres wiki's advice).
History:  MEH-4443 step C3. Replaces the naive-UTC convention of MEH-2384
          (`utc_now()` used to strip the zone so it could be compared with
          naive columns).
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    String,
    cast,
    func,
    text,
)
from sqlalchemy.engine import Dialect
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import MappedColumn, mapped_column
from sqlalchemy.types import TypeDecorator

from app.utils.clock import utc_now


class UtcDateTime(TypeDecorator[datetime]):
    """An instant in UTC: aware in Python, naive UTC in a naive column.

    Bind: an aware value is converted to UTC; a naive value is taken as UTC
    (what every writer stored before C3). For a naive column the zone is then
    dropped, so the stored text is the same as before.
    Result: the value comes back aware, in UTC, from Postgres and SQLite
    alike (SQLite, the test database, has no zones at all).

    `timezone` follows the column. Since the C3 revision every column is
    `timestamptz`, so the default is True; `UtcDateTime(timezone=False)`
    still describes a naive UTC column if one is ever added.
    """

    impl = DateTime
    cache_ok = True

    def __init__(self, timezone: bool = True, **kw: Any) -> None:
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


def false_flag() -> MappedColumn[bool]:
    """A NOT NULL boolean that starts False, in Python and in the DB (MEH-4443 C2)."""
    return mapped_column(Boolean, nullable=False, default=False, server_default="false")


def cascade_fk(target: str) -> MappedColumn[uuid.UUID]:
    """A NOT NULL UUID pointing at `target` ("users.id"), deleted with that row.

    Every plain one of these links in the models uses it, so they do not each
    copy the same four lines (clone-ratchet, MEH-4467). A link with an index,
    a name or another ondelete still spells out its own mapped_column."""
    return mapped_column(
        UUID(as_uuid=True), ForeignKey(target, ondelete="CASCADE"), nullable=False
    )


class CreatedAt:
    """`created_at` for a table built before MEH-4460 without one.

    Nullable: a row older than the column has no answer, and NULL says so. A
    new table declares its own NOT NULL columns (tests/test_table_rules.py).
    `sort_order` puts the column last, where the revision added it.
    """

    created_at = mapped_column(
        UtcDateTime,
        nullable=True,
        default=utc_now,
        server_default=text("now()"),
        sort_order=1000,
    )


class UpdatedAt:
    """`updated_at`, as CreatedAt: NULL until the row next changes."""

    updated_at = mapped_column(
        UtcDateTime,
        nullable=True,
        default=utc_now,
        onupdate=utc_now,
        server_default=text("now()"),
        sort_order=1001,
    )


class SiteLanguage:
    """`users.locale`: the language of the site she last used while signed in,
    for the emails that come later (services/buyer_language.user_language).
    NULL reads as Hebrew. Written by PUT /users/me/locale only. The CHECK holds
    the shape and not the list (app/data/site_languages.py), so a new language
    needs no migration."""

    __table_args__ = (
        CheckConstraint("locale ~ '^[a-z]{2}$'", name="users_locale_check"),
    )

    locale = mapped_column(String(2), nullable=True)


def as_utc(value: datetime) -> datetime:
    """The same instant, aware and in UTC. A naive value is taken as UTC."""
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def market_wall_clock(col: Any, time_zone: str) -> Any:
    """SQL: the instant in `col` as wall-clock time in `time_zone` (naive).

    `timezone(zone, x)` means two different things in Postgres: on a
    `timestamptz` it converts the instant to that zone's wall clock; on a
    naive `timestamp` it reads the value AS that zone's wall clock. Casting
    to `timestamptz` first gives the same answer on both column types: an
    aware column is unchanged, and a naive one is read in the session time
    zone, which `app/database.py` and `alembic/env.py` pin to UTC. So the
    result is right before, during and after revision 7c3e9a1d5b20, and
    under a rollback of either the code or the migration.
    """
    return func.timezone(time_zone, cast(col, DateTime(timezone=True)))


def check_in(column: str, values: tuple[str, ...]) -> str:
    """`col IN ('a', 'b')` built from one Python tuple, so a model holds a
    single copy of the list. Each revision's literal CHECK is pinned against
    the tuple by that table's own migration test."""
    return "{} IN ({})".format(column, ", ".join(f"'{v}'" for v in values))
