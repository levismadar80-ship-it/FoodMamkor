"""
Notifications audit 10/12/2026 — every non-transactional email to a business
can be stopped by category, waits out Shabbat and festivals, and is at most
one a day; the kashrut WhatsApp is at most once a week.

Covers services/owner_email_prefs.py, routers/owner_email_unsubscribe.py and
the senders that consult them (onboarding_followup, pending_nudge,
reviews._queue_new_review_mail, admin_kashrut).
"""

from __future__ import annotations

import uuid
from datetime import date, datetime, timedelta, timezone

import pytest

from app.models.models import Producer, User
from app.routers import admin_kashrut as kashrut_module
from app.services import onboarding_followup, owner_email_prefs as prefs, pending_nudge
from app.services.hebrew_calendar import is_rest_day
from app.services.weekly_owner_summary import create_unsubscribe_token as weekly_token
from app.utils.clock import utc_now
from conftest import auth_header, make_producer, make_user

SATURDAY = date(2026, 12, 19)
TUESDAY = date(2026, 12, 15)
# Pesach 5787 first day (15 Nisan) falls on Thursday 22/04/2027.
FESTIVAL_WEEKDAY = date(2027, 4, 22)


def _owner_business(db, *, days_old: int = 3, status: str = "approved"):
    backdated = datetime.now(timezone.utc) - timedelta(days=days_old, hours=1)
    producer = Producer(
        name="חוות הניסוי",
        description="Test producer",
        city="תל אביב",
        lat=32.0853,
        lng=34.7818,
        status=status,
        created_at=backdated,
    )
    db.add(producer)
    db.flush()
    db.add(
        User(
            email=f"{uuid.uuid4().hex[:8]}@example.com",
            name="ספיר ניסוי",
            password_hash="$2b$12$placeholder",
            role="producer",
            producer_id=producer.id,
            is_producer=True,
            email_verified=True,
        )
    )
    db.commit()
    db.refresh(producer)
    return producer


@pytest.fixture
def sent(monkeypatch):
    log: list[dict] = []

    def fake_send_email(
        to, subject, body, html=None, test_cause=False, kind=None, headers=None
    ):
        log.append(
            {
                "to": to,
                "subject": subject,
                "body": body,
                "headers": headers,
                "kind": kind,
            }
        )

    monkeypatch.setattr(onboarding_followup, "send_email", fake_send_email)
    monkeypatch.setattr(pending_nudge, "send_email", fake_send_email)
    return log


# --- the calendar the gate reads -------------------------------------------


def test_the_pinned_dates_are_what_the_tests_assume():
    """Control for every rest-day test below: if the calendar disagreed, a
    green «sends nothing on Saturday» would mean nothing."""
    assert is_rest_day(SATURDAY)
    assert is_rest_day(FESTIVAL_WEEKDAY)
    assert FESTIVAL_WEEKDAY.weekday() == 3  # a Thursday, not Shabbat
    assert not is_rest_day(TUESDAY)


# --- tokens and the unsubscribe endpoint -----------------------------------


def test_token_round_trips_producer_and_category():
    pid = uuid.uuid4()
    assert prefs.decode_token(prefs.create_token(pid, prefs.TIPS)) == (pid, prefs.TIPS)


def test_a_weekly_summary_token_is_not_an_owner_email_token():
    assert prefs.decode_token(weekly_token(uuid.uuid4())) is None
    assert prefs.decode_token("not-a-token") is None


@pytest.mark.parametrize("kind", [prefs.TIPS, prefs.INFO, prefs.CUSTOMER_ACTIVITY])
def test_the_link_stops_its_own_category_only(client, db, kind):
    producer = make_producer(db)
    token = prefs.create_token(producer.id, kind)

    resp = client.post("/owner-emails/unsubscribe", json={"token": token})

    assert resp.status_code == 200, resp.text
    assert resp.json()["kind"] == kind
    db.refresh(producer)
    assert producer.email_opt_outs == [kind]
    assert producer.weekly_summary_opt_out is False
    # Idempotent: a second click changes nothing and still answers 200.
    assert (
        client.post("/owner-emails/unsubscribe", json={"token": token}).status_code
        == 200
    )
    db.refresh(producer)
    assert producer.email_opt_outs == [kind]


def test_two_categories_stack(client, db):
    producer = make_producer(db)
    for kind in (prefs.INFO, prefs.TIPS):
        client.post(
            "/owner-emails/unsubscribe",
            json={"token": prefs.create_token(producer.id, kind)},
        )
    db.refresh(producer)
    assert producer.email_opt_outs == sorted([prefs.INFO, prefs.TIPS])


def test_a_bad_token_is_400_and_changes_nothing(client, db):
    producer = make_producer(db)
    resp = client.post(
        "/owner-emails/unsubscribe", json={"token": weekly_token(producer.id)}
    )
    assert resp.status_code == 400
    db.refresh(producer)
    assert producer.email_opt_outs == []
    assert producer.weekly_summary_opt_out is False


def test_one_click_post_stops_and_get_only_redirects(client, db):
    producer = make_producer(db)
    token = prefs.create_token(producer.id, prefs.TIPS)

    got = client.get(
        prefs.ONE_CLICK_PATH, params={"token": token}, follow_redirects=False
    )
    assert got.status_code == 303
    assert prefs.UNSUBSCRIBE_PATH in got.headers["location"]
    db.refresh(producer)
    assert producer.email_opt_outs == []  # a GET (a link scanner) changes nothing

    posted = client.post(prefs.ONE_CLICK_PATH, params={"token": token})
    assert posted.status_code == 200
    db.refresh(producer)
    assert producer.email_opt_outs == [prefs.TIPS]


# --- the senders ------------------------------------------------------------


def test_a_tip_carries_its_stop_link_and_one_click_header(db, sent):
    producer = _owner_business(db)
    assert onboarding_followup.send_due_followups(db)[2] == 1
    (mail,) = sent
    assert prefs.STOP_LINE[prefs.TIPS] in mail["body"]
    assert prefs.UNSUBSCRIBE_PATH in mail["body"]
    assert mail["headers"]["List-Unsubscribe-Post"] == "List-Unsubscribe=One-Click"
    url = mail["headers"]["List-Unsubscribe"].strip("<>")
    token = url.split("token=", 1)[1]
    assert prefs.decode_token(token) == (producer.id, prefs.TIPS)


def test_stopped_tips_send_nothing_and_stamp_nothing(db, sent):
    producer = _owner_business(db)
    producer.email_opt_outs = [prefs.TIPS]
    db.commit()

    assert onboarding_followup.send_due_followups(db) == {2: 0, 3: 0, 4: 0, 5: 0}
    assert sent == []
    db.refresh(producer)
    assert producer.email_followup_2_sent_at is None


def test_another_category_stopped_does_not_stop_tips(db, sent):
    """Control for the test above: the skip is by category, not «any opt-out»."""
    producer = _owner_business(db)
    producer.email_opt_outs = [prefs.INFO]
    db.commit()
    assert onboarding_followup.send_due_followups(db)[2] == 1


@pytest.mark.parametrize("today", [SATURDAY, FESTIVAL_WEEKDAY])
def test_no_tip_or_reminder_on_shabbat_or_a_festival(db, sent, monkeypatch, today):
    _owner_business(db)
    draft = _owner_business(db, status="draft")
    monkeypatch.setattr(prefs, "israel_today", lambda: today)

    assert onboarding_followup.send_due_followups(db) == {2: 0, 3: 0, 4: 0, 5: 0}
    assert pending_nudge.send_pending_nudges(db)["sent"] == 0
    assert sent == []
    db.refresh(draft)
    assert draft.email_pending_nudge_sent_at is None  # waits, not skipped

    # The next weekday both go out.
    monkeypatch.setattr(prefs, "israel_today", lambda: TUESDAY)
    assert onboarding_followup.send_due_followups(db)[2] == 1
    assert pending_nudge.send_pending_nudges(db)["sent"] == 1


def test_one_reminder_a_day_across_categories(db, sent):
    producer = _owner_business(db)
    producer.weekly_summary_sent_at = datetime.now(timezone.utc) - timedelta(hours=2)
    db.commit()

    assert onboarding_followup.send_due_followups(db)[2] == 0
    assert sent == []

    producer.weekly_summary_sent_at = datetime.now(timezone.utc) - timedelta(hours=21)
    db.commit()
    assert onboarding_followup.send_due_followups(db)[2] == 1


def test_a_reminder_carries_the_tips_stop_link(db, sent):
    draft = _owner_business(db, status="draft")
    assert pending_nudge.send_pending_nudges(db)["sent"] == 1
    (mail,) = sent
    assert prefs.STOP_LINE[prefs.TIPS] in mail["body"]
    token = mail["headers"]["List-Unsubscribe"].strip("<>").split("token=", 1)[1]
    assert prefs.decode_token(token) == (draft.id, prefs.TIPS)


def test_stopped_reminders_skip_the_draft_nudge(db, sent):
    draft = _owner_business(db, status="draft")
    draft.email_opt_outs = [prefs.TIPS]
    db.commit()
    assert pending_nudge.send_pending_nudges(db)["sent"] == 0
    assert sent == []


def test_new_review_mail_respects_customer_activity(db, monkeypatch):
    from app.routers import reviews

    queued: list = []

    class _Tasks:
        def add_task(self, fn, *args, **kwargs):
            queued.append(kwargs)

    producer = make_producer(db)
    owner = make_user(db, role="producer")
    owner.producer_id = producer.id
    db.commit()

    reviews._queue_new_review_mail(db, _Tasks(), producer.id, 5, True)
    assert len(queued) == 1
    assert queued[0]["producer_id"] == producer.id

    producer.email_opt_outs = [prefs.CUSTOMER_ACTIVITY]
    db.commit()
    reviews._queue_new_review_mail(db, _Tasks(), producer.id, 5, True)
    assert len(queued) == 1


def test_kashrut_reminder_goes_once_a_week(client, db, monkeypatch):
    calls: list = []
    monkeypatch.setattr(
        kashrut_module,
        "send_template",
        lambda to, template, test_cause=False: calls.append(to) or True,
    )
    producer = make_producer(db, status="approved")
    producer.phone = "0501234567"
    producer.kashrut_badges = ["rabbanut"]
    producer.kashrut_expires_at = utc_now() + timedelta(days=5)
    db.commit()
    admin = make_user(db, role="admin")

    for _ in range(2):
        resp = client.post(
            "/admin/kashrut/expiry-reminders",
            params={"dry_run": "false"},
            headers=auth_header(admin),
        )
        assert resp.status_code == 200, resp.text
    assert len(calls) == 1

    producer.kashrut_reminder_sent_at = utc_now() - timedelta(days=8)
    db.commit()
    client.post(
        "/admin/kashrut/expiry-reminders",
        params={"dry_run": "false"},
        headers=auth_header(admin),
    )
    assert len(calls) == 2


def test_tips_wait_44_hours_between_steps(db, sent):
    """A business past every window (approved after a month in review) gets
    step 3 two days after step 2, not the next day. 22 h is past the daily
    cap, so only the step gap can hold it; 48 h minus a minute is «two days
    later» at the daily tick and must go."""
    producer = _owner_business(db, days_old=30)
    producer.email_followup_2_sent_at = datetime.now(timezone.utc) - timedelta(hours=22)
    db.commit()
    assert onboarding_followup.send_due_followups(db) == {2: 0, 3: 0, 4: 0, 5: 0}

    producer.email_followup_2_sent_at = datetime.now(timezone.utc) - timedelta(
        hours=48, minutes=-1
    )
    db.commit()
    assert onboarding_followup.send_due_followups(db) == {2: 0, 3: 1, 4: 0, 5: 0}


def test_every_catalog_kind_is_a_real_category_with_a_stop_line():
    assert set(prefs.CATALOG.values()) == set(prefs.KINDS)
    assert set(prefs.STOP_LINE) == set(prefs.KINDS)


def test_the_new_review_mail_carries_its_stop_link(monkeypatch):
    from app.services import content_notifications

    log: list[dict] = []
    monkeypatch.setattr(
        content_notifications,
        "send_email",
        lambda to, subject, body, **kw: log.append({"body": body, **kw}),
    )
    producer_id = uuid.uuid4()
    content_notifications.notify_owner_new_review(
        "owner@example.com", "חוות הניסוי", 5, "/he/test", producer_id=producer_id
    )
    (mail,) = log
    assert prefs.STOP_LINE[prefs.CUSTOMER_ACTIVITY] in mail["body"]
    token = mail["headers"]["List-Unsubscribe"].strip("<>").split("token=", 1)[1]
    assert prefs.decode_token(token) == (producer_id, prefs.CUSTOMER_ACTIVITY)
