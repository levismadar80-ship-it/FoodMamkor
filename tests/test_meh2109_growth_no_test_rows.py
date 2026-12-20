"""Refs MEH-2109 (20/12/2026): «צמיחה חודשית» leaves test rows out.

The chart on /admin/analytics (and the admin home's monthly series) counted
seeded test businesses and test users as growth. Behaviour only.
"""

from tests.conftest import auth_header, make_producer, make_user


def _this_month(rows):
    return rows[-1]


def test_test_businesses_and_users_are_not_growth(client, db):
    make_producer(db, name="מאפייה אמיתית")
    fake = make_producer(db, name="עסק לבדיקה")
    fake.is_test = True
    tester = make_user(db, email="tester@example.com")
    tester.is_test = True
    admin = make_user(db, role="admin")
    db.commit()
    analytics = client.get("/admin/analytics", headers=auth_header(admin)).json()
    month = _this_month(analytics["monthly"])
    assert month["producers"] == 1
    # The admin is a real user; the tester is not.
    assert month["users"] == 1
    dashboard = client.get("/admin/dashboard", headers=auth_header(admin)).json()
    assert _this_month(dashboard["monthly_producers"])["producers"] == 1
