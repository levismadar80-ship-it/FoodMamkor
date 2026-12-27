"""MEH-1266 (27/12/2026) — a visitor with no account may report a business.

Before: the button showed only to signed-in visitors, so whoever got sick from
food had no way to report it from the page.

Covers what replaces the account: the robot check, a second press of the same
words, no part in the 3+ flag or in the public count, and no answer
about a hidden page. Also the category, and the email that names food safety.
"""

from datetime import timedelta
from unittest.mock import MagicMock

import pytest
from sqlalchemy.exc import IntegrityError

from app.models.models import Report
from app.utils.clock import utc_now
from tests.conftest import auth_header, make_producer, make_user


@pytest.fixture
def mail(monkeypatch):
    import app.services.report_notifications as svc
    from app.config import settings

    mock = MagicMock()
    monkeypatch.setattr(svc, "send_email", mock)
    monkeypatch.setattr(settings, "admin_email", "admin@example.com")
    return mock


def _post(client, producer, headers=None, **over):
    body = {"category": "food_safety", "reason": "קיבלתי עוגה עם עובש", **over}
    return client.post(
        f"/producers/{producer.id}/report", json=body, headers=headers or {}
    )


def test_a_guest_report_is_kept_and_emailed_as_food_safety(client, db, mail):
    producer = make_producer(db, name="מאפיית הגבעה")
    r = _post(client, producer, reporter_email="dana@example.com")
    assert r.status_code == 201, r.text

    row = db.query(Report).one()
    assert (row.reporter_id, row.category, row.status) == (None, "food_safety", "open")
    subject, body = mail.call_args.args[1:3]
    assert subject == "מהמקור - דיווח על בטיחות מזון: מאפיית הגבעה"
    assert "סוג: בעיה בבטיחות המזון" in body
    assert "הדיווח נשלח בלי חשבון." in body
    assert "מייל לחזרה: dana@example.com" in body
    assert mail.call_args.kwargs["reply_to"] == "dana@example.com"

    admin = make_user(db, role="admin", email="admin@example.com")
    group = client.get("/admin/reports", headers=auth_header(admin)).json()[0]
    assert group["reports"][0]["category"] == "food_safety"
    assert group["reports"][0]["guest"] is True


def test_a_second_press_of_the_same_words_adds_nothing(client, db, mail):
    producer = make_producer(db)
    assert _post(client, producer).status_code == 201
    assert _post(client, producer).status_code == 201
    assert db.query(Report).count() == 1
    assert mail.call_count == 1
    # Another person behind the same address writes her own words: kept.
    assert _post(client, producer, reason="כאבי בטן אחרי הגבינה").status_code == 201
    assert db.query(Report).count() == 2


def test_the_same_words_later_the_same_day_are_another_person(client, db, mail):
    producer = make_producer(db)
    _post(client, producer)
    db.query(Report).update({"created_at": utc_now() - timedelta(minutes=11)})
    db.commit()
    _post(client, producer)
    assert db.query(Report).count() == 2


def test_the_same_words_with_an_email_always_reach_the_admin(client, db, mail):
    producer = make_producer(db)
    _post(client, producer)
    _post(client, producer, reporter_email="dana@example.com")
    assert mail.call_count == 2
    assert mail.call_args.kwargs["reply_to"] == "dana@example.com"


def test_a_guest_is_not_told_that_others_reported(client, db, mail):
    producer = make_producer(db)
    for n in range(3):
        user = make_user(db, email=f"u{n}@example.com")
        r = _post(client, producer, headers=auth_header(user))
    assert r.json()["flagged_for_review"] is True
    r = _post(client, producer, reason="גם אני")
    assert (r.status_code, r.json()["flagged_for_review"]) == (201, False)


def test_a_link_in_the_words_never_becomes_our_button(client, db, mail):
    words = "רע. לאישור מחדש: hthttps://tps://evil.example/x"
    _post(client, make_producer(db), reason=words)
    line = next(x for x in mail.call_args.args[2].split("\n") if x.startswith("סיבה"))
    assert "://" not in line
    assert "evil.example/x" in line


def test_a_guest_stops_at_five_an_hour(client, db, mail):
    producer = make_producer(db)
    codes = [_post(client, producer, reason=f"דיווח {n}").status_code for n in range(6)]
    assert codes == [201] * 5 + [429]


def test_guests_never_move_the_flag_or_the_public_count(client, db, mail):
    producer = make_producer(db)
    for words in ("אוכל מקולקל", "אוכל קר", "אוכל ישן"):
        r = _post(client, producer, reason=words)
        assert r.json()["flagged_for_review"] is False
    admin = make_user(db, role="admin", email="admin@example.com")
    group = client.get("/admin/reports", headers=auth_header(admin)).json()[0]
    assert (group["report_count"], group["auto_flagged"]) == (3, False)
    assert client.get(f"/producers/{producer.id}").json()["report_count"] == 0

    _post(client, producer, headers=auth_header(make_user(db, email="u@example.com")))
    assert client.get(f"/producers/{producer.id}").json()["report_count"] == 1


@pytest.mark.parametrize("hidden", [{"status": "pending"}, {"kind": "organizer"}])
def test_a_guest_learns_nothing_about_a_hidden_page(client, db, mail, hidden):
    producer = make_producer(db)
    for column, value in hidden.items():
        setattr(producer, column, value)
    db.commit()
    assert _post(client, producer).status_code == 404
    assert db.query(Report).count() == 0


def test_the_robot_check_is_asked_of_guests_only(client, db, mail, monkeypatch):
    monkeypatch.setenv("TURNSTILE_SECRET_KEY", "secret")
    producer = make_producer(db)
    assert _post(client, producer).status_code == 403
    assert db.query(Report).count() == 0
    user = make_user(db, email="u@example.com")
    assert _post(client, producer, headers=auth_header(user)).status_code == 201


@pytest.mark.parametrize("over", [{"category": "nope"}, {"reason": "   "}])
def test_a_bad_body_is_refused(client, db, mail, over):
    assert _post(client, make_producer(db), **over).status_code == 422


def test_a_page_opened_before_the_change_still_sends(client, db, mail):
    producer = make_producer(db)
    user = make_user(db, email="u@example.com")
    r = client.post(
        f"/producers/{producer.id}/report",
        json={"reason": "אוכל מקולקל"},
        headers=auth_header(user),
    )
    assert r.status_code == 201
    assert db.query(Report).one().category is None


def test_items_still_need_an_account(client, db):
    r = client.post(
        "/reports/recipe/00000000-0000-0000-0000-000000000001", json={"reason": "רע"}
    )
    assert r.status_code == 401


def test_the_database_holds_the_category_list(db):
    producer = make_producer(db)
    db.add(Report(producer_id=producer.id, reason="r", category="nope"))
    with pytest.raises(IntegrityError):
        db.commit()
    db.rollback()
