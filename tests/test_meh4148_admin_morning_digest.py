"""MEH-4148: the admin's morning digest — one email instead of one per event.

Copy approved word for word by Sapir, 02/12/2026. The digest is driven with
the real notifiers and the real email_outbox rows; only Resend is replaced.
"""

from __future__ import annotations

from datetime import datetime, timedelta
from unittest.mock import patch

import pytest

from app.config import settings
from app.models.email_outbox import EmailOutbox
from app.services import admin_digest, email_outbox
from app.services import auth_notifications as an
from app.services import draft_merge_emails, experience_notifications
from app.services.approved_edit_moderation import notify_admin_content_edit
from app.utils.clock import utc_now

ADMIN = "admin@mehamakor.co.il"


@pytest.fixture(autouse=True)
def _admin(monkeypatch):
    monkeypatch.setattr(settings, "admin_email", ADMIN)
    monkeypatch.setattr(settings, "frontend_url", "https://mehamakor.co.il")


@pytest.fixture
def mail():
    with patch("app.services.email.send_email_result", return_value="sent") as send:
        yield send


def _digest_rows(db):
    db.expire_all()
    return (
        db.query(EmailOutbox)
        .filter(EmailOutbox.kind == admin_digest.DIGEST_KIND)
        .order_by(EmailOutbox.created_at)
        .all()
    )


# ── copy ──────────────────────────────────────────────────────────────


def test_one_line_singular_subject_and_exact_body():
    subject, body = admin_digest.build_email(
        {admin_digest.APPROVE: ["מתכון חדש: עוגת גזר"], admin_digest.CHECK: []}
    )
    assert subject == "מהמקור - סיכום הבוקר: עדכון אחד"
    assert body == (
        "אלה העדכונים מ-24 השעות האחרונות שלא צריכים טיפול מיידי.\n\n"
        "ממתינים לאישור שלך\n"
        "- מתכון חדש: עוגת גזר\n\n"
        "לכל העדכונים: https://mehamakor.co.il/admin"
    )


def test_many_lines_plural_subject_both_sections_in_order():
    subject, body = admin_digest.build_email(
        {
            admin_digest.APPROVE: ["חוויה חדשה: סדנת לחם", "בקשת קטגוריה: דבש"],
            admin_digest.CHECK: ["ייתכן שיש כבר עמוד למשק הזית"],
        }
    )
    assert subject == "מהמקור - סיכום הבוקר: 3 עדכונים"
    assert body.index(
        "ממתינים לאישור שלך\n- חוויה חדשה: סדנת לחם\n- בקשת קטגוריה: דבש"
    ) < body.index("כדאי לבדוק\n- ייתכן שיש כבר עמוד למשק הזית")


def test_check_only_has_no_approve_heading():
    _, body = admin_digest.build_email(
        {admin_digest.APPROVE: [], admin_digest.CHECK: ["ייתכן שיש כבר עמוד לא"]}
    )
    assert "ממתינים לאישור שלך" not in body
    assert "כדאי לבדוק" in body


# ── the notifiers write digest lines, not emails ──────────────────────


@pytest.mark.parametrize(
    ("call", "section", "line"),
    [
        (
            lambda: an.notify_admin_new_recipe("משק", "עוגת גזר"),
            "approve",
            "מתכון חדש: עוגת גזר",
        ),
        (
            lambda: an.notify_admin_new_category_request("דבש", "משק"),
            "approve",
            "בקשת קטגוריה: דבש",
        ),
        (
            lambda: an.notify_admin_new_business_suggestion(
                "מאפיית רון", "חיפה", "דנה"
            ),
            "approve",
            "המלצת קהילה: מאפיית רון",
        ),
        (
            lambda: notify_admin_content_edit("משק הזית", ["description"], False),
            "approve",
            "משק הזית עדכן תוכן",
        ),
        (
            lambda: experience_notifications.notify_admin_new_submission(
                "סדנת לחם", "רות", "חיפה", "APPROVED"
            ),
            "approve",
            "סדנה או חוויה חדשה: סדנת לחם",
        ),
        (
            lambda: draft_merge_emails.notify_admin_draft_twin(
                "משק א", "משק ב", ["phone"]
            ),
            "check",
            "ייתכן שיש טיוטה מוכנה למשק א",
        ),
    ],
)
def test_notifier_writes_a_digest_line_and_sends_nothing(db, call, section, line):
    with patch("app.services.email._deliver") as deliver:
        call()
    deliver.assert_not_called()
    rows = _digest_rows(db)
    assert [(r.subject, r.body) for r in rows] == [(section, line)]


def test_draft_claimed_sends_and_queues_nothing(db):
    with patch("app.services.email._deliver") as deliver:
        an.notify_admin_draft_claimed("משק", "רות", "r@example.com", "חיפה")
    deliver.assert_not_called()
    assert _digest_rows(db) == []


def test_invite_accepted_held_page_is_a_check_line(db):
    an.notify_admin_owner_invite_accepted("משק", "o@example.com", False, missing=["תמונה"])
    an.notify_admin_owner_invite_accepted("משק אחר", "o@example.com", True)
    rows = _digest_rows(db)
    assert len(rows) == 1
    assert rows[0].subject == "check"
    assert (
        "משק אישרה את הדף וקיבלה גישה, אבל הדף לא עלה לאוויר. חסר: תמונה"
        in rows[0].body
    )


def test_dispatcher_never_sends_a_digest_line(db):
    admin_digest.defer(admin_digest.APPROVE, "מתכון חדש: א")
    with patch("app.services.email.send_email_result") as send:
        handled = email_outbox.dispatch_due(db, now=datetime(9999, 12, 31, 23, 59))
    assert handled == 0
    send.assert_not_called()


# ── the morning send ──────────────────────────────────────────────────


def test_nothing_collected_sends_nothing(db, mail):
    assert admin_digest.send_morning_digest(db) == 0
    mail.assert_not_called()


def test_digest_sends_once_and_closes_its_rows(db, mail):
    admin_digest.defer(admin_digest.APPROVE, "מתכון חדש: א")
    admin_digest.defer(admin_digest.CHECK, "ייתכן שיש כבר עמוד לב")
    assert admin_digest.send_morning_digest(db) == 2
    mail.assert_called_once()
    to, subject, body = mail.call_args.args[:3]
    assert to == ADMIN
    assert subject == "מהמקור - סיכום הבוקר: 2 עדכונים"
    assert "- מתכון חדש: א" in body and "- ייתכן שיש כבר עמוד לב" in body
    rows = _digest_rows(db)
    assert [r.outcome for r in rows] == ["sent", "sent"]
    assert all(r.body is None and r.to_email is None for r in rows)
    # Tomorrow: nothing new, nothing sent.
    mail.reset_mock()
    assert admin_digest.send_morning_digest(db) == 0
    mail.assert_not_called()


def test_failed_send_keeps_the_lines_for_tomorrow(db):
    admin_digest.defer(admin_digest.APPROVE, "מתכון חדש: א")
    with patch("app.services.email.send_email_result", return_value="failed"):
        assert admin_digest.send_morning_digest(db) == 0
    assert [r.outcome for r in _digest_rows(db)] == ["pending"]


def test_overdue_businesses_are_a_check_line(db, mail):
    from conftest import make_producer

    p = make_producer(db, name="משק הזית", city="נתניה", status="pending")
    p.submitted_for_review_at = utc_now() - timedelta(days=10)
    db.commit()
    assert admin_digest.send_morning_digest(db) == 1
    body = mail.call_args.args[2]
    assert (
        "כדאי לבדוק\n- בתי עסק שמחכים לאישור יותר מיומיים: משק הזית (נתניה), " in body
    )
    assert "ימי עסקים\n\nלכל העדכונים: https://mehamakor.co.il/admin" in body


# ── review fixes (rule 5a) ────────────────────────────────────────────


@pytest.mark.parametrize(
    "call",
    [
        lambda: an.notify_admin_new_recipe("משק", "א", test_cause=True),
        lambda: an.notify_admin_new_category_request("א", "משק", test_cause=True),
        lambda: notify_admin_content_edit("משק", ["description"], False, True),
        lambda: experience_notifications.notify_admin_new_submission(
            "א", "רות", None, "APPROVED", test_cause=True
        ),
        lambda: draft_merge_emails.notify_admin_draft_twin(
            "א", "ב", ["phone"], test_cause=True
        ),
        lambda: draft_merge_emails.notify_admin_identity_matches(
            "א", [], "signup", test_cause=True
        ),
        lambda: an.notify_admin_owner_invite_accepted(
            "א", "o@example.com", False, missing=["תמונה"], test_cause=True
        ),
    ],
    ids=[
        "recipe",
        "category",
        "content_edit",
        "experience",
        "draft_twin",
        "identity",
        "invite_held",
    ],
)
def test_a_test_caused_notice_writes_no_digest_line(db, call):
    call()
    assert _digest_rows(db) == []


def test_typed_names_cannot_add_a_line(db, mail):
    from conftest import make_producer

    experience_notifications.notify_admin_new_submission(
        "סדנה\nhttps://evil.example", "רות", None, "APPROVED"
    )
    p = make_producer(db, name="משק\n- מזויף", city="עיר\nשורה", status="pending")
    p.submitted_for_review_at = utc_now() - timedelta(days=10)
    db.commit()
    admin_digest.send_morning_digest(db)
    body = mail.call_args.args[2]
    assert "- סדנה או חוויה חדשה: סדנה https://evil.example\n" in body
    assert "\n- מזויף" not in body and "\nשורה" not in body


def test_a_second_process_holding_the_lock_sends_nothing(db, mail):
    from sqlalchemy import text

    from app.database import SessionLocal

    admin_digest.defer(admin_digest.APPROVE, "מתכון חדש: א")
    other = SessionLocal()
    try:
        other.execute(
            text("SELECT pg_advisory_lock(:k)"), {"k": admin_digest._LOCK_KEY}
        )
        assert admin_digest.send_morning_digest(db) == 0
        mail.assert_not_called()
    finally:
        other.execute(
            text("SELECT pg_advisory_unlock(:k)"), {"k": admin_digest._LOCK_KEY}
        )
        other.close()
    assert admin_digest.send_morning_digest(db) == 1
    mail.assert_called_once()
