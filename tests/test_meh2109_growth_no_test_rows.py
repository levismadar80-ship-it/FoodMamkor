"""Refs MEH-2109 (20/12/2026): «צמיחה חודשית» leaves test rows out.

The chart on /admin/analytics (and the admin home's monthly series) counted
seeded test businesses and test users as growth. Behaviour only.
"""

from datetime import UTC, datetime

from app.services import admin_dashboard
from tests.conftest import auth_header, make_producer, make_user


def test_test_businesses_and_users_are_not_growth(client, db, monkeypatch):
    created_at = datetime(2026, 12, 1, tzinfo=UTC)
    monkeypatch.setattr(
        admin_dashboard, "utc_now", lambda: datetime(2026, 12, 20, tzinfo=UTC)
    )

    business = make_producer(db, name="מאפייה אמיתית")
    fake = make_producer(db, name="עסק לבדיקה")
    fake.is_test = True
    tester = make_user(db, email="tester@example.com")
    tester.is_test = True
    admin = make_user(db, role="admin")
    for row in (business, fake, tester, admin):
        row.created_at = created_at
    db.commit()

    headers = auth_header(admin)
    analytics = client.get("/admin/analytics", headers=headers)
    assert analytics.status_code == 200
    assert analytics.json()["monthly"][-1] == {
        "month": "2026-12",
        "producers": 1,
        "users": 1,
    }

    dashboard = client.get("/admin/dashboard", headers=headers)
    assert dashboard.status_code == 200
    assert dashboard.json()["monthly_producers"][-1] == {
        "month": "2026-12",
        "producers": 1,
    }
