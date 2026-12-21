"""`utc_now()`: the one "now" for stored instants (MEH-2384, MEH-4443 C3).

MEH-2384 made it the naive-UTC replacement for `datetime.utcnow()`. MEH-4443
step C3 made it AWARE: every naive column now reads through `UtcDateTime`, so
the value a row hands back is aware too, and the two compare without raising.
These tests pin both halves: the helper is aware UTC, and a stored row's stamp
comes back aware and comparable with it.
"""

from datetime import datetime, timedelta, timezone

from app.utils.clock import utc_now
from conftest import make_user


def test_utc_now_is_aware_utc():
    value = utc_now()
    assert value.tzinfo is not None
    assert value.utcoffset() == timedelta(0)


def test_utc_now_is_utc_wall_clock_within_a_second():
    before = datetime.now(timezone.utc)
    value = utc_now()
    after = datetime.now(timezone.utc)
    assert before <= value <= after
    # Loose upper bound (review on #3652): the bracket above already pins the
    # value, so this line catches only a stalled helper, never a skew; 5 s
    # leaves room for a loaded CI runner (the 1 s bound was the flake risk the
    # #3644 review named).
    assert after - before < timedelta(seconds=5)


def test_utc_now_compares_with_another_utc_now_without_raising():
    deadline = utc_now() + timedelta(days=1)
    assert deadline > utc_now()


def test_model_default_created_at_comes_back_aware(db):
    # models.py `default=utc_now` on a naive `timestamp` column: the row is
    # written as naive UTC and read back through UtcDateTime as aware UTC,
    # the same instant, comparable with the helper (MEH-4443 C3).
    before = utc_now()
    user = make_user(db)
    db.expire(user)
    assert user.created_at.tzinfo is not None
    # make_user() does not backdate created_at, so the lower bound is strict.
    assert before <= user.created_at <= utc_now()
