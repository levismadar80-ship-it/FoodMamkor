"""
Module:   test_meh4553_admin_liquidity
Purpose:  `GET /admin/analytics/liquidity` — per live business, views and
          contacts this week vs the week before, owner flag, fewest contacts
          first; admin only.
Related:  backend/app/services/admin_liquidity.py · backend/app/services/producer_insights.py
History:  MEH-4553 (creation).
"""

from datetime import timedelta

from app.models import ContactClick, ProducerPageView, ProducerWhatsAppClick
from app.services.producer_insights import metric_count
from app.utils.clock import utc_now
from test_meh2541_admin_producers_query_count import _count_selects
from tests.conftest import auth_header, make_producer, make_user

URL = "/admin/analytics/liquidity"


def _get(client, db):
    resp = client.get(URL, headers=auth_header(make_user(db, role="admin")))
    assert resp.status_code == 200, resp.text
    return resp.json()


def test_non_admin_is_refused(client, db):
    resp = client.get(URL, headers=auth_header(make_user(db)))
    assert resp.status_code == 403


def test_zero_businesses_gives_empty_rows(client, db):
    body = _get(client, db)
    assert body["rows"] == []
    assert body["totals"]["businesses"] == 0


def test_counts_windows_owner_and_order(client, db):
    now = utc_now()
    busy = make_producer(db, name="עסק עם פניות")
    make_producer(db, name="עסק שקט")
    make_producer(db, name="ממתין", status="pending")  # not live: no row
    # busy: 2 views this week from two visitors, 1 last week; 1 WhatsApp + 1
    # phone click this week, 1 WhatsApp click last week.
    db.add_all(
        [
            ProducerPageView(
                producer_id=busy.id,
                viewer_ip_hash="a" * 64,
                created_at=now - timedelta(days=1),
            ),
            ProducerPageView(
                producer_id=busy.id,
                viewer_ip_hash="b" * 64,
                created_at=now - timedelta(days=2),
            ),
            ProducerPageView(
                producer_id=busy.id,
                viewer_ip_hash="c" * 64,
                created_at=now - timedelta(days=9),
            ),
            ProducerWhatsAppClick(
                producer_id=busy.id, clicked_at=now - timedelta(days=1)
            ),
            ProducerWhatsAppClick(
                producer_id=busy.id, clicked_at=now - timedelta(days=10)
            ),
            ContactClick(
                producer_id=busy.id, method="phone", clicked_at=now - timedelta(days=3)
            ),
        ]
    )
    owner = make_user(db)
    owner.producer_id = busy.id
    db.commit()

    body = _get(client, db)
    names = [r["name"] for r in body["rows"]]
    assert names == ["עסק שקט", "עסק עם פניות"], (
        "fewest contacts first; pending left out"
    )
    row = body["rows"][1]
    assert (row["views"], row["views_prev"]) == (2, 1)
    assert (row["contacts"], row["contacts_prev"]) == (2, 1)
    assert row["has_owner"] is True
    assert body["rows"][0]["has_owner"] is False
    # Same number the owner's dashboard shows for the same window.
    assert row["views"] == metric_count(db, busy.id, "profile_views", 7)
    assert body["totals"] == {
        "businesses": 2,
        "views": 2,
        "contacts": 2,
        "contacts_prev": 1,
        "no_contacts": 1,
        "no_owner": 1,
    }


def test_the_number_of_queries_does_not_grow_with_the_businesses(client, db):
    """MEH-4467: it was six counts per business."""
    admin = auth_header(make_user(db, role="admin"))

    def selects():
        client.get(
            URL, headers=admin
        )  # the first request after a commit re-reads the user
        with _count_selects() as seen:
            assert client.get(URL, headers=admin).status_code == 200
        return len(seen)

    make_producer(db, name="עסק אחד")
    one = selects()
    for n in range(3):
        make_producer(db, name=f"עסק נוסף {n}")
    assert selects() == one
