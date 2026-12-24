"""MEH-4443 C3: `UtcDateTime`, the one column type for stored instants.

The code moved to aware datetimes before the columns move to timestamptz.
These tests pin what makes that safe: a naive `timestamp` column still stores
the same naive UTC text as before, whatever zone Python hands it, and reads
back aware UTC.
"""

from datetime import date, datetime, timedelta, timezone
from uuid import UUID
from zoneinfo import ZoneInfo

from sqlalchemy import DateTime, bindparam, select, text
from sqlalchemy.dialects import postgresql

from app.models.utc_datetime import UtcDateTime, as_utc
from app.services.product_order_repeat import week_key
from conftest import make_user

DIALECT = postgresql.dialect()
ISRAEL = ZoneInfo("Asia/Jerusalem")


def test_bind_converts_an_israel_time_to_naive_utc_for_a_naive_column():
    # 10:00 in Israel on a winter day is 08:00 UTC.
    value = datetime(2026, 12, 15, 10, 0, tzinfo=ISRAEL)
    stored = UtcDateTime(timezone=False).process_bind_param(value, DIALECT)
    assert stored == datetime(2026, 12, 15, 8, 0)
    assert stored.tzinfo is None


def test_bind_takes_a_naive_value_as_utc_unchanged():
    value = datetime(2026, 7, 1, 21, 30)
    assert UtcDateTime(timezone=False).process_bind_param(value, DIALECT) == value


def test_bind_keeps_the_zone_for_a_timezone_column():
    value = datetime(2026, 7, 1, 0, 30, tzinfo=ISRAEL)  # summer: UTC+3
    stored = UtcDateTime(timezone=True).process_bind_param(value, DIALECT)
    assert stored == datetime(2026, 6, 30, 21, 30, tzinfo=timezone.utc)
    assert stored.utcoffset() == timedelta(0)


def test_bind_leaves_none_and_a_plain_date_alone():
    assert UtcDateTime().process_bind_param(None, DIALECT) is None
    assert UtcDateTime().process_bind_param(date(2026, 1, 1), DIALECT) == date(
        2026, 1, 1
    )


def test_timezone_modes_have_distinct_compiled_cache_keys_without_changing_ddl():
    naive = UtcDateTime(timezone=False)
    aware = UtcDateTime(timezone=True)
    naive_stmt = select(bindparam("stamp", type_=naive))
    aware_stmt = select(bindparam("stamp", type_=aware))

    assert naive_stmt._generate_cache_key() != aware_stmt._generate_cache_key()
    assert naive.compile(dialect=DIALECT) == DateTime().compile(dialect=DIALECT)
    assert aware.compile(dialect=DIALECT) == DateTime(timezone=True).compile(
        dialect=DIALECT
    )


def test_result_is_aware_utc_from_a_naive_value():
    got = UtcDateTime().process_result_value(datetime(2026, 3, 27, 23, 0), DIALECT)
    assert got == datetime(2026, 3, 27, 23, 0, tzinfo=timezone.utc)


def test_result_from_an_aware_value_is_moved_to_utc():
    got = UtcDateTime().process_result_value(
        datetime(2026, 1, 10, 2, 0, tzinfo=ISRAEL), DIALECT
    )
    assert got.utcoffset() == timedelta(0)
    # Winter: Israel is UTC+2, so 02:00 there is 00:00 UTC.
    assert got == datetime(2026, 1, 10, 0, 0, tzinfo=timezone.utc)


def test_as_utc_takes_naive_as_utc():
    assert as_utc(datetime(2026, 1, 1)) == datetime(2026, 1, 1, tzinfo=timezone.utc)


def test_a_row_written_with_an_israel_time_stores_utc_text_and_reads_back_aware(db):
    user = make_user(db)
    israel = datetime(2026, 12, 15, 19, 30, tzinfo=ISRAEL)
    user.created_at = israel
    db.commit()
    stored = db.execute(
        text("SELECT created_at FROM users WHERE id = :id"), {"id": user.id}
    ).scalar_one()
    # The column is still `timestamp without time zone`: the raw value is the
    # naive UTC wall clock, exactly what every writer stored before C3.
    assert stored.replace(tzinfo=None) == datetime(2026, 12, 15, 17, 30)
    db.expire(user)
    assert user.created_at == israel
    assert user.created_at.utcoffset() == timedelta(0)


def test_repeat_week_key_keeps_the_pre_c3_persisted_key():
    repeat_id = UUID("47f6b018-da12-44f5-a011-12b2daf7fb85")
    legacy_key = UUID("0a22f604-d501-5d41-8994-87755151d34e")
    naive_utc = datetime(2026, 12, 15, 8, 0)
    aware_utc = naive_utc.replace(tzinfo=timezone.utc)
    israel = datetime(2026, 12, 15, 10, 0, tzinfo=ISRAEL)

    assert week_key(repeat_id, naive_utc) == legacy_key
    assert week_key(repeat_id, aware_utc) == legacy_key
    assert week_key(repeat_id, israel) == legacy_key
    assert week_key(repeat_id, aware_utc + timedelta(days=7)) != legacy_key
