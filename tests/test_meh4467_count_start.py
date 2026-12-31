"""
Module:   test_meh4467_count_start
Purpose:  Views and clicks are counted from one day on (count_start.py): every
          reader leaves the earlier rows out, and the rows themselves stay.
Touches:  The test DB, and GET /producers/me/analytics.
Does NOT: test who is counted (test_analytics_unit.py) or the windows
          themselves (test_meh2283_analytics_rollup.py).
Related:  backend/app/services/count_start.py.
History:  MEH-4467 (creation).
"""

from __future__ import annotations

import re
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import pytest

from app.models import (
    ContactClick,
    ProducerAnalyticsDaily,
    ProducerItemClickDaily,
    ProducerPageView,
    ProducerSearchTermMonthly,
    ProducerWhatsAppClick,
    Product,
)
from app.services import count_start
from app.services.admin_dashboard import build_dashboard
from app.services.admin_liquidity import build_liquidity
from app.services.billing_summary import Month
from app.services.busy_times import busy_times
from app.services.freshness_month_numbers import month_numbers
from app.services.item_interest import item_interest
from app.services.onboarding_day30_numbers import day30_numbers
from app.services.producer_insights import previous_windows, weekly_numbers
from app.utils.clock import israel_today, utc_now
from tests.conftest import auth_header, make_producer, make_user

APP = Path(__file__).resolve().parent.parent / "backend" / "app"


@pytest.fixture
def shop(db, monkeypatch):
    """Counted from two days ago; 3 of everything before that, 1 after."""
    today = israel_today()
    monkeypatch.setattr(count_start, "COUNT_SINCE", today - timedelta(days=2))
    producer = make_producer(db, name="מאפייה")
    challah = Product(producer_id=producer.id, name="חלה")
    db.add(challah)
    db.flush()
    now = utc_now()
    for days, how_many in ((4, 3), (1, 1)):
        at = now - timedelta(days=days)
        for n in range(how_many):
            db.add(
                ProducerPageView(
                    producer_id=producer.id,
                    viewer_ip_hash=f"{days}-{n}",
                    city="חיפה",
                    referrer="search",
                    created_at=at,
                )
            )
            db.add(
                ProducerWhatsAppClick(
                    producer_id=producer.id, clicked_at=at, city="עכו"
                )
            )
            db.add(ContactClick(producer_id=producer.id, clicked_at=at, method="phone"))
        db.add(
            ProducerItemClickDaily(
                producer_id=producer.id,
                kind="product",
                item=str(challah.id),
                day=today - timedelta(days=days),
                clicks=how_many,
            )
        )
    db.commit()
    return producer


def _analytics(client, db, producer):
    owner = make_user(db, role="producer")
    owner.producer_id = producer.id
    db.commit()
    answer = client.get("/producers/me/analytics", headers=auth_header(owner))
    assert answer.status_code == 200, answer.text
    return answer.json()


def test_the_dashboard_counts_only_from_the_clean_day(client, db, shop):
    data = _analytics(client, db, shop)
    one = {"last_7d": 1, "last_30d": 1, "total": 1}
    for metric in (
        "profile_views",
        "search_appearances",
        "whatsapp_clicks",
        "contact_clicks",
    ):
        assert data[metric] == one, metric
    assert data["previous_windows"]["profile_views"] == {}
    assert data["weekly_trend"] == "stable"
    assert sum(day["count"] for day in data["views_by_day"]) == 1
    assert data["top_cities"] == [{"city": "חיפה", "count": 1}]
    assert data["coverage_requests"] == [{"city": "עכו", "count": 1}]


def test_the_screen_names_the_day_for_thirty_days(client, db, shop, monkeypatch):
    old = utc_now() - timedelta(days=40)
    db.add(ContactClick(producer_id=shop.id, clicked_at=old, method="phone"))
    db.commit()
    today = israel_today()
    for days, shown in ((29, True), (30, False)):
        since = today - timedelta(days=days)
        monkeypatch.setattr(count_start, "COUNT_SINCE", since)
        data = _analytics(client, db, shop)
        assert data["counted_since"] == (since.isoformat() if shown else None)


@pytest.mark.parametrize("model", [None, "view", "whatsapp", "contact"])
def test_a_business_with_nothing_left_out_is_told_nothing(db, monkeypatch, model):
    today = israel_today()
    monkeypatch.setattr(count_start, "COUNT_SINCE", today - timedelta(days=5))
    joined_later = make_producer(db, name="עסק חדש")
    pid, now = joined_later.id, utc_now()
    db.add(ProducerPageView(producer_id=pid, viewer_ip_hash="new", created_at=now))
    before = now - timedelta(days=8)
    if model == "view":
        db.add(ProducerPageView(producer_id=pid, created_at=before))
    elif model == "whatsapp":
        db.add(ProducerWhatsAppClick(producer_id=pid, clicked_at=before))
    elif model == "contact":
        db.add(ContactClick(producer_id=pid, clicked_at=before, method="phone"))
    db.commit()
    shown = count_start.count_start_to_show(db, pid)
    assert shown == (count_start.COUNT_SINCE if model else None)


def test_opened_products_count_from_the_clean_day(db, shop):
    assert [p["clicks"] for p in item_interest(db, shop.id, [])["products"]] == [1]


def test_the_rolled_up_total_leaves_the_early_days_out(client, db, shop):
    today = israel_today()
    for days, n in ((4, 3), (1, 1)):
        db.add(
            ProducerAnalyticsDaily(
                producer_id=shop.id,
                day=today - timedelta(days=days),
                views_unique=n,
                views_search_unique=n,
                whatsapp_clicks=n,
            )
        )
    db.commit()
    data = _analytics(client, db, shop)
    assert data["profile_views"]["total"] == 1
    assert data["whatsapp_clicks"]["total"] == 1


def test_an_email_waits_for_a_whole_period(db, shop, monkeypatch):
    clicks = ("profile_views", "whatsapp_clicks", "contact_clicks")
    today = israel_today()
    month = Month(today.year, today.month)
    first = today.replace(day=1)
    in_month = sum(n for d, n in ((4, 3), (1, 1)) if today - timedelta(d) >= first)
    for since, numbers, expected in (
        (7, lambda: weekly_numbers(db, shop.id), 4),
        (30, lambda: day30_numbers(db, shop.id), 4),
        (
            (today - first).days,
            lambda: month_numbers(db, shop.id, month),
            in_month,
        ),
    ):
        monkeypatch.setattr(
            count_start, "COUNT_SINCE", today - timedelta(days=since - 1)
        )
        assert [numbers()[c] for c in clicks] == [0, 0, 0], since
        monkeypatch.setattr(count_start, "COUNT_SINCE", today - timedelta(days=since))
        assert [numbers()[c] for c in clicks] == [expected] * 3, since


def test_the_admin_screens_count_from_the_clean_day(db, shop):
    totals = build_liquidity(db)["totals"]
    assert (totals["views"], totals["contacts"]) == (1, 2)
    assert build_dashboard(db)["top_cities"] == [{"city": "חיפה", "count": 1}]


def test_a_period_only_partly_counted_is_not_compared(db, shop, monkeypatch):
    now = utc_now()
    db.add(
        ProducerPageView(
            producer_id=shop.id,
            viewer_ip_hash="old",
            created_at=now - timedelta(days=10),
        )
    )
    db.commit()
    today = israel_today()
    monkeypatch.setattr(count_start, "COUNT_SINCE", today - timedelta(days=11))
    assert previous_windows(db, shop.id, now)["profile_views"] == {}
    monkeypatch.setattr(count_start, "COUNT_SINCE", today - timedelta(days=20))
    assert previous_windows(db, shop.id, now)["profile_views"]["last_7d"] == 1


def test_busy_times_wait_for_four_whole_weeks(db, shop, monkeypatch):
    now = utc_now()
    db.add_all(
        ProducerPageView(
            producer_id=shop.id,
            viewer_ip_hash=f"busy-{n}",
            created_at=now - timedelta(days=1),
        )
        for n in range(60)
    )
    db.commit()
    assert busy_times(db, shop.id) is None
    monkeypatch.setattr(count_start, "COUNT_SINCE", israel_today() - timedelta(days=28))
    assert busy_times(db, shop.id) is not None


def test_a_search_month_that_began_earlier_is_hidden(client, db, shop, monkeypatch):
    month = israel_today().replace(day=1)
    db.add(
        ProducerSearchTermMonthly(
            producer_id=shop.id, month=month, term="לחם", shown=50
        )
    )
    db.commit()
    from app.services.search_terms import search_terms_summary

    monkeypatch.setattr(count_start, "COUNT_SINCE", month + timedelta(days=1))
    assert search_terms_summary(db, shop.id)["this_month"] == []
    monkeypatch.setattr(count_start, "COUNT_SINCE", month)
    assert [t["term"] for t in search_terms_summary(db, shop.id)["this_month"]] == [
        "לחם"
    ]


def test_nothing_is_deleted(db, shop):
    assert db.query(ProducerPageView).count() == 4
    assert db.query(ProducerWhatsAppClick).count() == 4


def test_the_day_starts_at_midnight_in_israel(monkeypatch):
    monkeypatch.setattr(count_start, "COUNT_SINCE", date(2026, 12, 31))
    assert count_start.count_start() == datetime(2026, 12, 30, 22, tzinfo=timezone.utc)


# Not a number that anyone is shown.
NOT_A_READER = {
    "services/count_start.py": "the clean day itself; asks if anything is before it",
    "services/analytics.py": "writes the rows",
    "services/retention_purge.py": "deletes old rows",
    "services/draft_merge_policy.py": "moves a draft's rows",
    "routers/reviews.py": "asks whether this customer ever made contact",
    "routers/auth.py": "names the tables in a comment",
}


def test_every_file_that_reads_these_tables_starts_on_the_clean_day():
    tables = re.compile(
        r"\b(ProducerPageView|ProducerWhatsAppClick|ContactClick"
        r"|ProducerAnalyticsDaily|ProducerItemClickDaily|ProducerSearchTermMonthly)\b"
    )
    readers = {
        path.relative_to(APP).as_posix()
        for folder in ("services", "routers")
        for path in (APP / folder).rglob("*.py")
        if tables.search(path.read_text(encoding="utf-8"))
    }
    missing = {
        name
        for name in readers - NOT_A_READER.keys()
        if "count_start import" not in (APP / name).read_text(encoding="utf-8")
    }
    assert missing == set()
