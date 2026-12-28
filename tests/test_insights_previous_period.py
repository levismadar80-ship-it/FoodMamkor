"""
MEH-4036 — «תובנות»: every windowed number next to the period before it.

GET /producers/me/analytics gains `previous_windows`: for each of the four
headline metrics, the count over the same length immediately before the
current window — [now-14d, now-7d) for `last_7d`, [now-60d, now-30d) for
`last_30d`. `total` has no previous period. The current objects
(`profile_views` etc.) are unchanged, so the weekly email's parity test still
holds them exactly.

Seeds sit a day or more inside every window edge (1, 10, 20, 40 and 70 days
ago, from israel_days_ago), so the DST hour cannot move a row across an edge.
"""

from __future__ import annotations

import itertools

from app.models.models import ContactClick, ProducerPageView, ProducerWhatsAppClick
from conftest import auth_header, israel_days_ago, make_producer, make_user

_seq = itertools.count()
URL = "/producers/me/analytics"


def _business(db):
    producer = make_producer(db, status="approved")
    owner = make_user(db, role="producer")
    owner.producer_id = producer.id
    db.commit()
    return producer, owner


def _views(db, pid, n, days_ago, *, referrer=None, ip_hash=None):
    for _ in range(n):
        db.add(
            ProducerPageView(
                producer_id=pid,
                viewer_ip_hash=ip_hash or f"{next(_seq):064d}",
                referrer=referrer,
                created_at=israel_days_ago(days_ago),
            )
        )
    db.commit()


def _whatsapp(db, pid, n, days_ago):
    for _ in range(n):
        db.add(ProducerWhatsAppClick(producer_id=pid, clicked_at=israel_days_ago(days_ago)))
    db.commit()


def _contact(db, pid, n, days_ago):
    for _ in range(n):
        db.add(ContactClick(producer_id=pid, method="phone", clicked_at=israel_days_ago(days_ago)))
    db.commit()


def test_previous_windows_count_the_period_just_before(client, db):
    producer, owner = _business(db)
    _views(db, producer.id, 2, 1)  # current 7d and 30d
    _views(db, producer.id, 3, 10)  # previous 7d; current 30d
    _views(db, producer.id, 4, 40)  # previous 30d
    _views(db, producer.id, 5, 70)  # before both previous windows
    _whatsapp(db, producer.id, 1, 10)
    _whatsapp(db, producer.id, 2, 40)
    _contact(db, producer.id, 1, 40)
    _views(db, producer.id, 1, 10, referrer="search")

    body = client.get(URL, headers=auth_header(owner)).json()
    prev = body["previous_windows"]
    assert prev["profile_views"] == {"last_7d": 4, "last_30d": 4}
    assert prev["whatsapp_clicks"] == {"last_7d": 1, "last_30d": 2}
    assert prev["contact_clicks"] == {"last_7d": 0, "last_30d": 1}
    assert prev["search_appearances"] == {"last_7d": 1, "last_30d": 0}
    # The current objects keep their shape (the weekly email reads them).
    assert body["profile_views"] == {"last_7d": 2, "last_30d": 6, "total": 15}


def test_previous_views_dedupe_one_visitor_per_day_like_the_current(client, db):
    producer, owner = _business(db)
    _views(db, producer.id, 3, 10, ip_hash="a" * 64)
    body = client.get(URL, headers=auth_header(owner)).json()
    assert body["previous_windows"]["profile_views"]["last_7d"] == 1


def test_a_new_business_gets_zero_previous_windows(client, db):
    _, owner = _business(db)
    prev = client.get(URL, headers=auth_header(owner)).json()["previous_windows"]
    assert set(prev) == {"profile_views", "search_appearances", "whatsapp_clicks", "contact_clicks"}
    assert all(v == {"last_7d": 0, "last_30d": 0} for v in prev.values())


def test_another_business_rows_are_not_counted(client, db):
    _, owner = _business(db)
    other, _ = _business(db)
    _views(db, other.id, 3, 10)
    prev = client.get(URL, headers=auth_header(owner)).json()["previous_windows"]
    assert prev["profile_views"]["last_7d"] == 0


def test_weekly_trend_reads_the_same_previous_week(client, db):
    """weekly_trend's previous week is previous_windows' (one owner): flat
    deduped traffic is «stable», and a week that doubles is «up»."""
    producer, owner = _business(db)
    # 5 visitors this week, 5 the week before — each refreshing 3 times on one
    # day, which the dedupe must collapse on both sides.
    for days_ago in (2, 10):
        for v in range(5):
            _views(db, producer.id, 3, days_ago, ip_hash=f"{days_ago:02d}{v:062d}")
    body = client.get(URL, headers=auth_header(owner)).json()
    assert body["previous_windows"]["profile_views"]["last_7d"] == 5
    assert body["profile_views"]["last_7d"] == 5
    assert body["weekly_trend"] == "stable"

    _views(db, producer.id, 5, 3)
    body = client.get(URL, headers=auth_header(owner)).json()
    assert body["weekly_trend"] == "up"
