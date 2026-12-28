"""
Module:   test_meh4609_traffic_sources
Purpose:  «מאיפה הגיעו אלייך» — GET /producers/me/analytics returns
          `traffic_sources`: unique page views by where they came from, for
          last_7d and last_30d, in a fixed order, rows at 0 left out.
Related:  backend/app/services/producer_insights.py `traffic_sources` ·
          backend/app/services/analytics.py `_ALLOWED_REFERRERS` ·
          frontend/lib/traffic-source.js (the browser side that sends the tags).
History:  MEH-4609 (creation).
"""

from __future__ import annotations

import itertools

from app.models.models import ProducerPageView
from app.services.analytics import _ALLOWED_REFERRERS
from app.services.producer_insights import SOURCE_KEYS, _source_key
from conftest import auth_header, israel_days_ago, make_producer, make_user

_seq = itertools.count()
URL = "/producers/me/analytics"

# The browser sends these (frontend/lib/traffic-source.js); a tag missing
# from the allowlist is stored as NULL and would read as «ישירות».
OUTSIDE_TAGS = (
    "google",
    "ai",
    "whatsapp",
    "instagram",
    "facebook",
    "qr",
    "email",
    "other-site",
)


def _business(db):
    producer = make_producer(db, status="approved")
    owner = make_user(db, role="producer")
    owner.producer_id = producer.id
    db.commit()
    return producer, owner


def _views(db, pid, n, days_ago, **row):
    """n views `days_ago` Israel days back; row: referrer, ip_hash."""
    for _ in range(n):
        db.add(
            ProducerPageView(
                producer_id=pid,
                viewer_ip_hash=row.get("ip_hash") or f"{next(_seq):064d}",
                referrer=row.get("referrer"),
                created_at=israel_days_ago(days_ago),
            )
        )
    db.commit()


def test_outside_tags_are_allowlisted():
    assert set(OUTSIDE_TAGS) <= _ALLOWED_REFERRERS


def test_every_allowlisted_tag_has_a_row():
    # A tag the card cannot place would vanish from it; every one lands in a
    # known row, and NULL is «ישירות».
    for tag in _ALLOWED_REFERRERS:
        assert _source_key(tag) in SOURCE_KEYS, tag
    assert _source_key(None) == "direct"
    assert _source_key("home") == "site_pages"
    assert _source_key("region-landing") == "site_pages"
    assert {_source_key(t) for t in ("whatsapp", "instagram", "facebook")} == {"social"}


def test_zero_views_gives_empty_lists(client, db):
    _producer, owner = _business(db)
    body = client.get(URL, headers=auth_header(owner)).json()
    assert body["traffic_sources"] == {"last_7d": [], "last_30d": []}


def test_one_view_gives_one_row(client, db):
    producer, owner = _business(db)
    _views(db, producer.id, 1, 1, referrer="google")
    body = client.get(URL, headers=auth_header(owner)).json()
    assert body["traffic_sources"]["last_7d"] == [{"key": "google", "count": 1}]
    assert body["traffic_sources"]["last_30d"] == [{"key": "google", "count": 1}]


def test_many_views_grouped_ordered_and_windowed(client, db):
    producer, owner = _business(db)
    pid = producer.id
    _views(db, pid, 3, 1, referrer="search")
    _views(db, pid, 2, 2, referrer="home")
    _views(db, pid, 1, 2, referrer="map")
    _views(db, pid, 2, 1, referrer="share")
    _views(db, pid, 1, 3, referrer="qr")
    _views(db, pid, 1, 1, referrer="instagram")
    _views(db, pid, 1, 1, referrer="whatsapp")
    _views(db, pid, 2, 1, referrer="ai")
    _views(db, pid, 4, 1)  # no tag: direct
    _views(db, pid, 5, 20, referrer="google")  # inside 30 days only
    _views(db, pid, 7, 40, referrer="google")  # outside both windows
    # another business's views never count here
    other, _ = _business(db)
    _views(db, other.id, 9, 1, referrer="google")

    body = client.get(URL, headers=auth_header(owner)).json()
    week = body["traffic_sources"]["last_7d"]
    month = body["traffic_sources"]["last_30d"]
    assert week == [
        {"key": "search", "count": 3},
        {"key": "site_pages", "count": 3},
        {"key": "share", "count": 2},
        {"key": "qr", "count": 1},
        {"key": "ai", "count": 2},
        {"key": "social", "count": 2},
        {"key": "direct", "count": 4},
    ]
    assert {"key": "google", "count": 5} in month
    assert [r["key"] for r in month] == [
        k for k in SOURCE_KEYS if k in {r["key"] for r in month}
    ]


def test_one_visitor_one_day_counts_once_per_source(client, db):
    # Same unit as profile_views: one visitor per Israel day, per source.
    producer, owner = _business(db)
    _views(db, producer.id, 3, 1, referrer="google", ip_hash="a" * 64)
    _views(db, producer.id, 1, 1, referrer="search", ip_hash="a" * 64)
    body = client.get(URL, headers=auth_header(owner)).json()
    assert body["traffic_sources"]["last_7d"] == [
        {"key": "search", "count": 1},
        {"key": "google", "count": 1},
    ]


def test_view_beacon_keeps_an_outside_tag(client, db):
    # The chokepoint stores the new tags instead of NULL.
    producer, _owner = _business(db)
    r = client.post(
        f"/producers/{producer.id}/view",
        json={"referrer": "ai"},
        headers={"User-Agent": "Mozilla/5.0 (iPhone) Safari/604.1"},
    )
    assert r.status_code in (200, 201, 204), r.text
    rows = (
        db.query(ProducerPageView)
        .filter(ProducerPageView.producer_id == producer.id)
        .all()
    )
    assert [row.referrer for row in rows] == ["ai"]
