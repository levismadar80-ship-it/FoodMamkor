"""
Module:   test_meh4621_busy_times
Purpose:  «מתי מחפשים אתכם»: GET /producers/me/analytics returns `busy_times`,
          views and contacts per day of the week and the busiest 3-hour
          stretch in Israel time over the last 30 days; null under 20 views.
Related:  backend/app/services/busy_times.py.
History:  MEH-4621 (creation).
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from app.models import ContactClick, ProducerPageView, ProducerWhatsAppClick
from app.services.busy_times import best_span, busy_times
from app.utils.clock import ISRAEL_TZ, israel_today
from tests.conftest import auth_header, make_producer, make_user

URL = "/producers/me/analytics"


def _utc_naive(local: datetime) -> datetime:
    return local.replace(tzinfo=ISRAEL_TZ).astimezone(timezone.utc).replace(tzinfo=None)


def _last(weekday_sun0: int, hour: int) -> datetime:
    """The most recent past Israel date with that weekday (0 = Sunday), at hour."""
    d = israel_today() - timedelta(days=1)
    while (d.weekday() + 1) % 7 != weekday_sun0:
        d -= timedelta(days=1)
    return _utc_naive(datetime(d.year, d.month, d.day, hour, 15))


def _view(db, producer, at, who):
    db.add(ProducerPageView(producer_id=producer.id, created_at=at, viewer_ip_hash=f"h{who}"))


def test_best_span_stays_in_the_day_and_takes_the_earliest_tie():
    assert best_span({}) == 0
    assert best_span({19: 5, 20: 5, 21: 5}) == 19
    assert best_span({23: 9, 0: 9}) in range(0, 22)
    assert best_span({8: 2, 9: 2, 10: 2, 15: 2, 16: 2, 17: 2}) == 8


def test_under_twenty_views_is_null(client, db):
    producer = make_producer(db, name="מאפייה שקטה")
    owner = make_user(db, role="producer")
    owner.producer_id = producer.id
    for i in range(19):
        _view(db, producer, _last(2, 10), i)
    db.commit()
    res = client.get(URL, headers=auth_header(owner))
    assert res.status_code == 200
    assert res.json()["busy_times"] is None


def test_days_hours_and_contacts_in_israel_time(db):
    producer = make_producer(db, name="מחלבה")
    # Friday (5) 08:15–10:15 Israel: 15 visitors; Tuesday (2) 20:15: 6 visitors.
    for i in range(15):
        _view(db, producer, _last(5, 8 + i % 3), i)
    for i in range(6):
        _view(db, producer, _last(2, 20), 100 + i)
    # The same visitor twice on the same day counts once.
    _view(db, producer, _last(2, 21), 100)
    # Older than 30 days: left out.
    _view(db, producer, _utc_naive(datetime.now(ISRAEL_TZ).replace(tzinfo=None) - timedelta(days=40)), 999)
    db.add(ProducerWhatsAppClick(producer_id=producer.id, clicked_at=_last(5, 9)))
    db.add(ContactClick(producer_id=producer.id, method="phone", clicked_at=_last(5, 9)))
    db.add(ContactClick(producer_id=producer.id, method="phone", clicked_at=_last(2, 20)))
    db.commit()

    out = busy_times(db, producer.id)
    assert out is not None
    by_day = {d["weekday"]: d for d in out["days"]}
    assert [d["weekday"] for d in out["days"]] == list(range(7))
    assert by_day[5] == {"weekday": 5, "views": 15, "contacts": 2}
    assert by_day[2] == {"weekday": 2, "views": 6, "contacts": 1}
    assert by_day[0]["views"] == 0
    assert out["top_weekday"] == 5
    assert (out["top_from_hour"], out["top_to_hour"]) == (8, 11)


def test_other_business_is_not_counted(db):
    mine = make_producer(db, name="שלי")
    other = make_producer(db, name="אחר")
    for i in range(30):
        _view(db, other, _last(1, 12), i)
    db.commit()
    assert busy_times(db, mine.id) is None
