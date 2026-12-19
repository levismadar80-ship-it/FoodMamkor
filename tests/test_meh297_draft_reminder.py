"""MEH-297 (14/12/2026): the morning digest reminds the admin of a ready page
nobody took, 30 days after its newest preview link. Nothing is deleted.

Driven through the real digest (admin_digest.send_morning_digest) with only
Resend replaced. The clock is frozen at 08:00 Israel, the digest's hour.
"""

from __future__ import annotations

import secrets
from datetime import datetime, timedelta
from unittest.mock import patch

import pytest

from app.config import settings
from app.models import Producer
from app.models.share_links import ShareLink
from app.services import admin_digest, draft_reminder

ADMIN = "admin@mehamakor.co.il"
SITE = "https://mehamakor.co.il"
# 14/12/2026 06:00 UTC = 08:00 Israel (winter, UTC+2). 30 Israel days
# before it is 14/11/2026.
NOW = datetime(2026, 12, 14, 6, 0)
DUE = datetime(2026, 11, 14, 10, 0)  # 12:00 Israel on 14/11


@pytest.fixture(autouse=True)
def _admin(monkeypatch):
    monkeypatch.setattr(settings, "admin_email", ADMIN)
    monkeypatch.setattr(settings, "frontend_url", SITE)


@pytest.fixture
def mail():
    with patch("app.services.email.send_email_result", return_value="sent") as send:
        yield send


def _draft(db, name="מאפיית הדגמה", *links: datetime) -> Producer:
    from conftest import make_producer

    p = make_producer(db, name=name, status="draft")
    for at in links:
        db.add(
            ShareLink(
                code_hash=secrets.token_hex(32),
                scope="draft_preview",
                producer_id=p.id,
                expires_at=at + timedelta(days=14),
                created_at=at,
            )
        )
    db.commit()
    return p


def _body(mail) -> str:
    return mail.call_args.args[2]


def test_a_draft_whose_link_is_30_days_old_is_one_check_line(db, mail):
    p = _draft(db, "מאפיית הדגמה", DUE)
    assert admin_digest.send_morning_digest(db, now=NOW) == 1
    body = _body(mail)
    assert (
        "כדאי לבדוק\n- עמודים מוכנים שעוד אין להם בעלים, וקישור התצוגה האחרון" in body
    )
    assert f"מאפיית הדגמה {SITE}/admin/producers/{p.id}/edit" in body
    # nothing deleted
    db.expire_all()
    assert db.get(Producer, p.id).status == "draft"


def test_the_day_is_the_israel_day(db):
    # 13/11 22:30 UTC is already 14/11 00:30 in Israel: due today.
    _draft(db, "א", datetime(2026, 11, 13, 22, 30))
    # 13/11 21:30 UTC is 13/11 23:30 in Israel: was due yesterday.
    _draft(db, "ב", datetime(2026, 11, 13, 21, 30))
    assert [p.name for p in draft_reminder.due_drafts(db, now=NOW)] == ["א"]


@pytest.mark.parametrize("days", [29, 31, 60])
def test_any_other_age_is_not_reminded(db, days):
    _draft(db, "א", DUE + timedelta(days=30 - days))
    assert draft_reminder.due_drafts(db, now=NOW) == []


def test_only_the_newest_link_counts(db):
    # Sent at 30 days, sent again at 5 days: the business got a fresh link.
    _draft(db, "א", DUE, NOW - timedelta(days=5))
    assert draft_reminder.due_drafts(db, now=NOW) == []


def test_a_claimed_or_published_or_test_draft_is_not_reminded(db):
    from conftest import make_user

    claimed = _draft(db, "נתבע", DUE)
    owner = make_user(db, email="o@example.com", role="producer")
    owner.producer_id = claimed.id
    published = _draft(db, "פורסם", DUE)
    published.status = "approved"
    test = _draft(db, "בדיקה", DUE)
    test.is_test = True
    db.commit()
    assert draft_reminder.due_drafts(db, now=NOW) == []


def test_a_draft_never_given_a_link_is_not_reminded(db):
    _draft(db, "א")
    assert draft_reminder.due_drafts(db, now=NOW) == []


def test_many_due_drafts_are_one_line(db, mail):
    _draft(db, "א", DUE)
    _draft(db, "ב", DUE)
    assert admin_digest.send_morning_digest(db, now=NOW) == 1
    assert _body(mail).count("עמודים מוכנים") == 1


def test_nothing_due_sends_nothing(db, mail):
    _draft(db, "א", DUE + timedelta(days=1))
    assert admin_digest.send_morning_digest(db, now=NOW) == 0
    mail.assert_not_called()


def test_a_typed_name_cannot_add_a_line(db, mail):
    _draft(db, "משק\n- מזויף https://evil.example", DUE)
    admin_digest.send_morning_digest(db, now=NOW)
    assert "\n- מזויף" not in _body(mail)
