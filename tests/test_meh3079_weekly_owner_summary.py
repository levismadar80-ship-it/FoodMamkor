"""
MEH-3079 — weekly summary email for business owners.

Covers:
  - services/producer_insights.py: the 7-day numbers the email sends are the
    numbers GET /producers/me/analytics returns (and those are unchanged by
    the extraction — pinned against seeded counts, not against the service);
  - services/weekly_owner_summary.py: who gets the email (skips zero views,
    opted out, recently sent, not live, test rows, no verified owner), that a
    send stamps weekly_summary_sent_at, and what the email says;
  - POST /weekly-summary/unsubscribe: a valid token sets the opt-out, a token
    of another scope (the newsletter's) or a garbage token is refused;
  - app/startup.py: the job is registered only when the flag is on.

Every timestamp is seeded from the Israel clock (israel_days_ago), per
.claude/rules/testing.md.
"""

from __future__ import annotations

import itertools
import uuid
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo
from urllib.parse import parse_qs, urlparse

import pytest
from sqlalchemy import text
from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.date import DateTrigger

from app import startup
from app.models.models import (
    ContactClick,
    Favorite,
    Producer,
    ProducerPageView,
    ProducerWhatsAppClick,
    Product,
)
from app.services.unsubscribe_links import create_unsubscribe_token as newsletter_token
from app.services import weekly_owner_summary as wos
from app.services.producer_insights import weekly_numbers
from conftest import auth_header, israel_days_ago, make_producer, make_user
from app.api_errors import detail_text

_seq = itertools.count()


# ---------------------------------------------------------------------------
# seed helpers
# ---------------------------------------------------------------------------


def _business(db, *, name="מאפיית הבדיקה", email_verified=True, status="approved"):
    producer = make_producer(db, name=name, status=status)
    owner = make_user(db, role="producer", email_verified=email_verified)
    owner.producer_id = producer.id
    db.commit()
    return producer, owner


def _views(db, producer_id, n, *, days_ago=1, ip_hash=None):
    """n page views; distinct visitors unless `ip_hash` pins one visitor."""
    for _ in range(n):
        db.add(
            ProducerPageView(
                producer_id=producer_id,
                viewer_ip_hash=ip_hash or f"{next(_seq):064d}",
                created_at=israel_days_ago(days_ago),
            )
        )
    db.commit()


def _whatsapp(db, producer_id, n, *, days_ago=1):
    for _ in range(n):
        db.add(
            ProducerWhatsAppClick(
                producer_id=producer_id, clicked_at=israel_days_ago(days_ago)
            )
        )
    db.commit()


def _contact(db, producer_id, n, *, days_ago=1):
    for _ in range(n):
        db.add(
            ContactClick(
                producer_id=producer_id,
                method="phone",
                clicked_at=israel_days_ago(days_ago),
            )
        )
    db.commit()


def _favorite(db, producer_id, *, days_ago=1):
    fan = make_user(db)
    db.add(
        Favorite(
            user_id=fan.id,
            producer_id=producer_id,
            created_at=israel_days_ago(days_ago),
        )
    )
    db.commit()


@pytest.fixture(autouse=True)
def pauses(monkeypatch):
    """Record the throttle and pin ordinary cases off Shabbat/festivals."""
    calls: list[float] = []
    monkeypatch.setattr(wos, "_sleep", calls.append, raising=False)
    monkeypatch.setattr(wos.prefs, "rest_day_today", lambda day=None: False)
    return calls


@pytest.fixture
def sent(monkeypatch):
    """Capture every send_email call the service makes."""
    calls: list[dict] = []

    def fake_send(  # noqa: PLR0913 — mirrors send_email
        to, subject, body, html=None, reply_to=None, test_cause=False, headers=None,
        kind=None,
    ):
        calls.append(
            {"to": to, "subject": subject, "body": body, "html": html,
             "test_cause": test_cause, "headers": headers, "kind": kind}
        )

    monkeypatch.setattr(wos, "send_email", fake_send)
    return calls


# ---------------------------------------------------------------------------
# Shared numbers — the email and the dashboard read one computation
# ---------------------------------------------------------------------------


class TestSharedNumbers:
    def test_analytics_endpoint_numbers_after_extraction(self, client, db):
        """Pinned against the seed, so the extraction cannot move them."""
        producer, owner = _business(db)
        _views(db, producer.id, 3, days_ago=1)
        # MEH-160 dedupe: one visitor refreshing 3x on one day counts once.
        _views(db, producer.id, 3, days_ago=2, ip_hash="f" * 64)
        _views(db, producer.id, 1, days_ago=20)  # outside 7d, inside 30d
        _whatsapp(db, producer.id, 2, days_ago=2)
        _whatsapp(db, producer.id, 1, days_ago=10)
        _contact(db, producer.id, 1, days_ago=3)
        _favorite(db, producer.id, days_ago=1)
        _favorite(db, producer.id, days_ago=12)

        r = client.get("/producers/me/analytics", headers=auth_header(owner))
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["profile_views"] == {"last_7d": 4, "last_30d": 5, "total": 5}
        assert body["whatsapp_clicks"] == {"last_7d": 2, "last_30d": 3, "total": 3}
        assert body["contact_clicks"] == {"last_7d": 1, "last_30d": 1, "total": 1}
        assert body["search_appearances"] == {"last_7d": 0, "last_30d": 0, "total": 0}
        assert body["follower_count"] == 2
        assert body["new_followers_this_week"] == 1

    def test_weekly_numbers_equal_the_dashboard_last_7d(self, client, db):
        producer, owner = _business(db)
        _views(db, producer.id, 5, days_ago=1)
        _views(db, producer.id, 2, days_ago=15)
        _whatsapp(db, producer.id, 3, days_ago=2)
        _contact(db, producer.id, 2, days_ago=4)
        _favorite(db, producer.id, days_ago=2)

        body = client.get("/producers/me/analytics", headers=auth_header(owner)).json()
        assert weekly_numbers(db, producer.id) == {
            "profile_views": body["profile_views"]["last_7d"],
            "whatsapp_clicks": body["whatsapp_clicks"]["last_7d"],
            "contact_clicks": body["contact_clicks"]["last_7d"],
            "new_followers": body["new_followers_this_week"],
        }
        assert body["profile_views"]["last_7d"] == 5  # the seed, not 0 == 0


# ---------------------------------------------------------------------------
# Who gets the email
# ---------------------------------------------------------------------------


class TestWhoGetsIt:
    def test_sends_and_stamps_sent_at(self, db, sent):
        producer, owner = _business(db)
        _views(db, producer.id, wos.MIN_VIEWS)
        counters = wos.send_weekly_summaries(db)
        assert counters["sent"] == 1
        assert [c["to"] for c in sent] == [owner.email]
        db.refresh(producer)
        assert producer.weekly_summary_sent_at is not None

    def test_skips_a_festival_sunday(self, db, sent, monkeypatch):
        """Notifications audit 10/12: a Sunday that is a festival waits."""
        producer, _ = _business(db)
        _views(db, producer.id, wos.MIN_VIEWS)
        monkeypatch.setattr(wos.prefs, "rest_day_today", lambda day=None: True)
        assert wos.send_weekly_summaries(db)["sent"] == 0
        db.refresh(producer)
        assert producer.weekly_summary_sent_at is None

    def test_skips_zero_views(self, db, sent):
        producer, _ = _business(db)
        _whatsapp(db, producer.id, 3)  # clicks but no views → still a zero email
        _views(db, producer.id, 2, days_ago=20)  # views, but not this week
        counters = wos.send_weekly_summaries(db)
        assert sent == []
        assert counters["zero_views"] == 1
        db.refresh(producer)
        assert producer.weekly_summary_sent_at is None  # looked at again next week

    def test_skips_opted_out(self, db, sent):
        producer, _ = _business(db)
        _views(db, producer.id, wos.MIN_VIEWS)
        producer.weekly_summary_opt_out = True
        db.commit()
        wos.send_weekly_summaries(db)
        assert sent == []

    def test_skips_recently_sent(self, db, sent):
        producer, _ = _business(db)
        _views(db, producer.id, wos.MIN_VIEWS)
        producer.weekly_summary_sent_at = israel_days_ago(3)
        db.commit()
        wos.send_weekly_summaries(db)
        assert sent == []

    def test_sends_again_a_week_later(self, db, sent):
        producer, _ = _business(db)
        _views(db, producer.id, wos.MIN_VIEWS)
        producer.weekly_summary_sent_at = israel_days_ago(7)
        db.commit()
        wos.send_weekly_summaries(db)
        assert len(sent) == 1

    def test_second_run_same_day_sends_nothing(self, db, sent):
        producer, _ = _business(db)
        _views(db, producer.id, wos.MIN_VIEWS)
        wos.send_weekly_summaries(db)
        wos.send_weekly_summaries(db)
        assert len(sent) == 1

    def test_skips_a_business_that_is_not_live(self, db, sent):
        producer, _ = _business(db, status="pending")
        _views(db, producer.id, wos.MIN_VIEWS)
        wos.send_weekly_summaries(db)
        assert sent == []

    def test_skips_a_test_business(self, db, sent):
        producer, _ = _business(db)
        _views(db, producer.id, wos.MIN_VIEWS)
        producer.is_test = True
        db.commit()
        wos.send_weekly_summaries(db)
        assert sent == []

    def test_skips_an_owner_without_a_verified_email(self, db, sent):
        producer, _ = _business(db, email_verified=False)
        _views(db, producer.id, wos.MIN_VIEWS)
        counters = wos.send_weekly_summaries(db)
        assert sent == []
        assert counters["no_owner"] == 1

    def test_one_live_one_zero_sends_exactly_one(self, db, sent):
        live, owner = _business(db, name="עם צפיות")
        _views(db, live.id, wos.MIN_VIEWS)
        _business(db, name="בלי צפיות")
        counters = wos.send_weekly_summaries(db)
        assert [c["to"] for c in sent] == [owner.email]
        assert counters["scanned"] == 2


class TestMinimumViews:
    """MEH-3476: a near-empty week sends only when it also had a lead."""

    def test_one_below_the_minimum_with_no_click_is_skipped_and_not_stamped(self, db, sent):
        producer, _ = _business(db)
        _views(db, producer.id, wos.MIN_VIEWS - 1)
        _favorite(db, producer.id)  # a save is not a lead
        counters = wos.send_weekly_summaries(db)
        assert sent == []
        assert counters["below_threshold"] == 1
        assert counters["zero_views"] == 0
        db.refresh(producer)
        assert producer.weekly_summary_sent_at is None  # looked at again next week

    def test_exactly_the_minimum_sends(self, db, sent):
        producer, _ = _business(db)
        _views(db, producer.id, wos.MIN_VIEWS)
        assert wos.send_weekly_summaries(db)["sent"] == 1

    def test_one_view_and_a_whatsapp_click_sends(self, db, sent):
        producer, _ = _business(db)
        _views(db, producer.id, 1)
        _whatsapp(db, producer.id, 1)
        assert wos.send_weekly_summaries(db)["sent"] == 1

    def test_one_view_and_a_contact_click_sends(self, db, sent):
        producer, _ = _business(db)
        _views(db, producer.id, 1)
        _contact(db, producer.id, 1)
        assert wos.send_weekly_summaries(db)["sent"] == 1

    def test_the_minimum_is_five(self):
        assert wos.MIN_VIEWS == 5


# ---------------------------------------------------------------------------
# What the email says
# ---------------------------------------------------------------------------


class TestEmailContent:
    def test_subject_body_and_links(self, db, sent):
        producer, _ = _business(db, name="מאפיית הבדיקה")
        _views(db, producer.id, 7)
        _whatsapp(db, producer.id, 2)
        _favorite(db, producer.id)
        wos.send_weekly_summaries(db)
        (mail,) = sent
        assert mail["subject"] == "השבוע היו 7 צפיות בחנות שלכם"
        # the green heading in the body says the same thing as the subject
        assert "השבוע היו 7 צפיות בחנות שלכם" in mail["html"]
        assert "מאפיית הבדיקה" in mail["body"]
        assert "צפיות בחנות שלכם: 7" in mail["body"]
        assert "קליקים בוואטסאפ: 2" in mail["body"]
        assert "שמירות במועדפים: 1" in mail["body"]
        # zero rows are left out, never shown as 0
        assert "קליקים על טלפון" not in mail["body"]
        assert "/producer/dashboard/insights" in mail["body"]
        assert 'dir="rtl"' in mail["html"]
        # the unsubscribe link carries a token for THIS business
        link = next(w for w in mail["body"].split() if "/unsubscribe/weekly?" in w)
        token = parse_qs(urlparse(link).query)["token"][0]
        assert wos.decode_unsubscribe_token(token) == producer.id

    def test_subject_singular(self):
        assert wos.subject_for(1) == "השבוע הייתה צפייה אחת בחנות שלכם"


class TestProductsWithoutPhoto:
    """25/12/2026 (MEH-4823): one line on products with no photo, only
    when there are some, inside the email that is sent anyway."""

    def test_line_and_link_when_some_products_have_no_photo(self, db, sent):
        producer, _ = _business(db)
        _views(db, producer.id, 7)
        db.add(Product(producer_id=producer.id, name="לחם", image_url="https://res.cloudinary.com/x/p.jpg"))
        for name in ("עוגה", "פיתה", "חלה"):
            db.add(Product(producer_id=producer.id, name=name))
        db.commit()
        wos.send_weekly_summaries(db)
        (mail,) = sent
        line = "ל-3 מתוך 4 המוצרים בחנות שלכם עוד אין תמונה."
        assert line in mail["body"] and line in mail["html"]
        assert "להוספת תמונות למוצרים: " in mail["body"]
        assert "/producer/dashboard/edit#product-photos" in mail["html"]

    def test_no_line_when_every_product_has_a_photo(self, db, sent):
        producer, _ = _business(db)
        _views(db, producer.id, 7)
        db.add(Product(producer_id=producer.id, name="לחם", image_url="https://res.cloudinary.com/x/p.jpg"))
        db.commit()
        wos.send_weekly_summaries(db)
        (mail,) = sent
        assert "אין תמונה" not in mail["body"]
        assert "product-photos" not in mail["html"]

    def test_a_failed_count_still_sends_the_email_without_the_line(self, db, sent, monkeypatch):
        producer, _ = _business(db)
        _views(db, producer.id, 7)

        def boom(*_):
            raise RuntimeError("statement timeout")

        monkeypatch.setattr(wos, "product_photo_counts", boom)
        assert wos.send_weekly_summaries(db)["sent"] == 1
        (mail,) = sent
        assert "אין תמונה" not in mail["body"]

    def test_the_line_alone_never_sends_an_email(self, db, sent):
        producer, _ = _business(db)
        db.add(Product(producer_id=producer.id, name="עוגה"))
        db.commit()
        wos.send_weekly_summaries(db)
        assert sent == []

    @pytest.mark.parametrize(
        ("missing", "total", "line"),
        [
            (0, 5, None),
            (0, 0, None),
            (1, 1, "למוצר שבחנות שלכם עוד אין תמונה."),
            (2, 2, "לשני המוצרים בחנות שלכם עוד אין תמונה."),
            (9, 9, "לאף אחד מ-9 המוצרים בחנות שלכם עוד אין תמונה."),
            (1, 20, "למוצר אחד מתוך 20 בחנות שלכם עוד אין תמונה."),
            (2, 20, "לשני מוצרים מתוך 20 בחנות שלכם עוד אין תמונה."),
            (9, 20, "ל-9 מתוך 20 המוצרים בחנות שלכם עוד אין תמונה."),
        ],
    )
    def test_photo_line_counts(self, missing, total, line):
        assert wos.photo_line(missing, total) == line


# ---------------------------------------------------------------------------
# Unsubscribe
# ---------------------------------------------------------------------------


class TestUnsubscribe:
    def test_valid_token_sets_opt_out(self, client, db):
        producer, _ = _business(db)
        token = wos.create_unsubscribe_token(producer.id)
        r = client.post("/weekly-summary/unsubscribe", json={"token": token})
        assert r.status_code == 200, r.text
        assert detail_text(r.json()["detail"]) == "הסיכום השבועי לא יישלח עוד."
        db.refresh(producer)
        assert producer.weekly_summary_opt_out is True

    def test_newsletter_scope_token_is_rejected(self, client, db):
        producer, _ = _business(db)
        # Same key, same algorithm, a real signed token — only the scope differs.
        wrong = newsletter_token(str(producer.id))
        r = client.post("/weekly-summary/unsubscribe", json={"token": wrong})
        assert r.status_code == 400
        assert detail_text(r.json()["detail"]) == "הקישור אינו תקין או שפג תוקפו."
        db.refresh(producer)
        assert producer.weekly_summary_opt_out is False

    def test_weekly_token_does_not_unsubscribe_the_newsletter(self, client, db):
        producer, _ = _business(db)
        token = wos.create_unsubscribe_token(producer.id)
        r = client.post("/newsletter/unsubscribe", json={"token": token})
        assert r.status_code == 400

    def test_garbage_token_is_rejected(self, client):
        r = client.post("/weekly-summary/unsubscribe", json={"token": "not-a-jwt"})
        assert r.status_code == 400

    def test_unknown_business_is_a_calm_200(self, client):
        token = wos.create_unsubscribe_token(uuid.uuid4())
        r = client.post("/weekly-summary/unsubscribe", json={"token": token})
        assert r.status_code == 200


# ---------------------------------------------------------------------------
# Scheduler gate
# ---------------------------------------------------------------------------


class TestJobRegistration:
    def test_flag_defaults_off(self):
        assert wos.summary_enabled() is False

    def test_not_registered_when_flag_off(self):
        scheduler = BackgroundScheduler(timezone="UTC")
        assert startup._register_weekly_owner_summary(scheduler) is False
        assert scheduler.get_job(wos.JOB_ID) is None

    def test_registered_sunday_0800_israel_when_flag_on(self, monkeypatch):
        monkeypatch.setattr(wos, "summary_enabled", lambda: True)
        scheduler = BackgroundScheduler(timezone="UTC")
        assert startup._register_weekly_owner_summary(scheduler) is True
        job = scheduler.get_job(wos.JOB_ID)
        assert job is not None
        fields = {f.name: str(f) for f in job.trigger.fields}
        assert fields["day_of_week"] == "sun"
        assert fields["hour"] == "8"
        assert fields["minute"] == "0"
        assert str(job.trigger.timezone) == "Asia/Jerusalem"
        assert job.max_instances == 1
        assert job.coalesce is True
        assert job.misfire_grace_time >= 6 * 3600


# ---------------------------------------------------------------------------
# Restart over the fire time — the one-off catch-up run
# ---------------------------------------------------------------------------

IL = ZoneInfo("Asia/Jerusalem")
# Sunday 15/11/2026 08:00 Israel (winter, UTC+2) and Sunday 25/10/2026 08:00,
# six hours after that morning's DST switch (02:00 → 01:00).
SUNDAY_FIRE = datetime(2026, 11, 15, 8, 0, tzinfo=IL)
DST_SUNDAY_FIRE = datetime(2026, 10, 25, 8, 0, tzinfo=IL)


def _catchup(scheduler):
    return scheduler.get_job(wos.CATCHUP_JOB_ID)


class TestRestartCatchUp:
    @pytest.mark.parametrize("fire", [SUNDAY_FIRE, DST_SUNDAY_FIRE], ids=["winter", "dst-day"])
    def test_boot_11h59_after_the_fire_adds_a_one_off_run(self, monkeypatch, fire):
        monkeypatch.setattr(wos, "summary_enabled", lambda: True)
        scheduler = BackgroundScheduler(timezone="UTC")
        now = (fire + timedelta(hours=11, minutes=59)).astimezone(timezone.utc)
        assert startup._register_weekly_owner_summary(scheduler, now=now) is True
        job = _catchup(scheduler)
        assert job is not None
        assert isinstance(job.trigger, DateTrigger)
        assert job.trigger.run_date == now + timedelta(minutes=1)
        # it counts the window the missed cron would have counted, not a later one
        assert job.kwargs == {"now": fire}
        # the weekly cron is still there alongside it
        assert scheduler.get_job(wos.JOB_ID) is not None

    def test_boot_12h01_after_the_fire_adds_nothing(self, monkeypatch):
        monkeypatch.setattr(wos, "summary_enabled", lambda: True)
        scheduler = BackgroundScheduler(timezone="UTC")
        now = (SUNDAY_FIRE + timedelta(hours=12, minutes=1)).astimezone(timezone.utc)
        startup._register_weekly_owner_summary(scheduler, now=now)
        assert _catchup(scheduler) is None

    def test_boot_one_minute_before_the_fire_adds_nothing(self, monkeypatch):
        """07:59 Sunday: the last fire was a week ago; the cron covers today."""
        monkeypatch.setattr(wos, "summary_enabled", lambda: True)
        scheduler = BackgroundScheduler(timezone="UTC")
        now = (SUNDAY_FIRE - timedelta(minutes=1)).astimezone(timezone.utc)
        startup._register_weekly_owner_summary(scheduler, now=now)
        assert _catchup(scheduler) is None

    def test_no_catch_up_when_the_flag_is_off(self):
        scheduler = BackgroundScheduler(timezone="UTC")
        now = (SUNDAY_FIRE + timedelta(hours=1)).astimezone(timezone.utc)
        assert startup._register_weekly_owner_summary(scheduler, now=now) is False
        assert _catchup(scheduler) is None

    def test_last_fire_is_the_israel_wall_clock_sunday_0800(self):
        now = (SUNDAY_FIRE + timedelta(days=3)).astimezone(timezone.utc)
        assert wos.last_scheduled_fire(now) == SUNDAY_FIRE


# ---------------------------------------------------------------------------
# Overlapping runs, failures, throttle, frozen clock
# ---------------------------------------------------------------------------


class TestSendLoopSafety:
    def test_a_row_claimed_by_another_run_is_not_sent(self, db, sent, monkeypatch):
        """Rolling deploy: run A picked its candidates, then run B stamped the
        row. A must not send — the claim re-checks sent_at in the UPDATE."""
        producer, _ = _business(db)
        _views(db, producer.id, wos.MIN_VIEWS)
        now = datetime.now(timezone.utc)
        stale = wos._candidates(db, now)
        assert [p.id for p in stale] == [producer.id]
        assert wos._claim(db, producer.id, now) is True  # "run B"
        monkeypatch.setattr(wos, "_candidates", lambda _db, _now: stale)
        counters = wos.send_weekly_summaries(db, now=now)
        assert sent == []
        assert counters["already_claimed"] == 1

    def test_claim_is_single_winner(self, db):
        producer, _ = _business(db)
        now = datetime.now(timezone.utc)
        assert wos._claim(db, producer.id, now) is True
        assert wos._claim(db, producer.id, now) is False

    def test_an_exception_before_hand_off_restores_the_claim_and_the_next_still_sends(
        self, db, sent, monkeypatch
    ):
        """A failure between the claim and send_email (building the email)
        puts the stamp back and does not stop the run. A delivery failure
        INSIDE send_email is not this path: send_email is fail-open and
        returns None (MEH-1613), so that claim stands."""
        a, owner_a = _business(db, name="נכשל")
        b, owner_b = _business(db, name="עובר")
        _views(db, a.id, wos.MIN_VIEWS)
        _views(db, b.id, wos.MIN_VIEWS)
        real = wos.build_email

        def flaky(m):
            if m.business_name == "נכשל":
                raise RuntimeError("boom")
            return real(m)

        monkeypatch.setattr(wos, "build_email", flaky)
        counters = wos.send_weekly_summaries(db)
        assert [c["to"] for c in sent] == [owner_b.email]
        assert counters["failed"] == 1
        assert counters["sent"] == 1
        db.refresh(a)
        db.refresh(b)
        assert a.weekly_summary_sent_at is None  # claim undone: retried next run
        assert b.weekly_summary_sent_at is not None

    def test_a_business_deleted_mid_run_does_not_stop_the_run(self, db, sent, monkeypatch):
        """The first claim commits, which expires every ORM row the session
        holds. A candidate deleted after that must not raise outside the
        per-business try and end the run for everyone after it."""
        made = [_business(db, name=f"עסק {i}") for i in range(3)]
        for p, _ in made:
            _views(db, p.id, wos.MIN_VIEWS)
        first, gone, last = sorted(made, key=lambda pair: str(pair[0].id))
        gone_id = gone[0].id
        real_claim = wos._claim

        def claim_then_delete(session, pid, now):
            won = real_claim(session, pid, now)
            if pid == first[0].id:
                session.execute(
                    text("DELETE FROM producer_page_views WHERE producer_id = :p"),
                    {"p": gone_id},
                )
                session.execute(
                    text("UPDATE users SET producer_id = NULL WHERE producer_id = :p"),
                    {"p": gone_id},
                )
                session.execute(text("DELETE FROM producers WHERE id = :p"), {"p": gone_id})
                session.commit()
            return won

        monkeypatch.setattr(wos, "_claim", claim_then_delete)
        wos.send_weekly_summaries(db)
        assert [c["to"] for c in sent] == [first[1].email, last[1].email]

    def test_throttle_comes_before_the_claim(self, db, sent, monkeypatch):
        """A process killed during the pause must not leave a claimed row."""
        events: list[str] = []
        real_claim = wos._claim
        monkeypatch.setattr(wos, "_sleep", lambda _s: events.append("sleep"))
        monkeypatch.setattr(
            wos,
            "_claim",
            lambda *a: events.append("claim") or real_claim(*a),
        )
        for i in range(3):
            p, _ = _business(db, name=f"עסק {i}")
            _views(db, p.id, wos.MIN_VIEWS)
        wos.send_weekly_summaries(db)
        assert events == ["claim", "sleep", "claim", "sleep", "claim"]

    def test_throttle_between_sends(self, db, sent, pauses):
        for i in range(3):
            p, _ = _business(db, name=f"עסק {i}")
            _views(db, p.id, wos.MIN_VIEWS)
        wos.send_weekly_summaries(db)
        assert len(sent) == 3
        assert pauses == [wos.SEND_INTERVAL_SECONDS] * 2
        # 0.6 s ≈ 1.7/s: under Resend's 2/s with room for the app's other mail.
        assert 0.6 <= wos.SEND_INTERVAL_SECONDS <= 1.0

    def test_send_counts_against_the_run_clock(self, db, sent):
        """A run at a frozen `now` counts THAT week, not the wall clock's."""
        producer, _ = _business(db)
        seeded = datetime(2026, 3, 1, 12, 0)  # naive UTC, like the column
        for i in range(wos.MIN_VIEWS):  # MEH-3476: enough views to send
            db.add(ProducerPageView(producer_id=producer.id, viewer_ip_hash=f"{i:064d}",
                                    created_at=seeded))
        db.commit()
        wos.send_weekly_summaries(db, now=(seeded + timedelta(days=1)).replace(tzinfo=timezone.utc))
        assert [c["subject"] for c in sent] == [wos.subject_for(wos.MIN_VIEWS)]


class TestWindowEdge:
    def test_weekly_numbers_at_the_frozen_window_edge(self, db):
        producer, _ = _business(db)
        t = datetime(2026, 3, 1, 12, 0)  # naive UTC, like the columns
        db.add(ProducerPageView(producer_id=producer.id, viewer_ip_hash="b" * 64,
                                created_at=t))
        db.add(ProducerWhatsAppClick(producer_id=producer.id, clicked_at=t))
        db.add(ContactClick(producer_id=producer.id, method="phone", clicked_at=t))
        fan = make_user(db)
        db.add(Favorite(user_id=fan.id, producer_id=producer.id, created_at=t))
        db.commit()
        inside = weekly_numbers(db, producer.id, now=t + timedelta(days=7))
        assert inside == {"profile_views": 1, "whatsapp_clicks": 1,
                          "contact_clicks": 1, "new_followers": 1}
        outside = weekly_numbers(db, producer.id, now=t + timedelta(days=7, seconds=1))
        assert outside == {"profile_views": 0, "whatsapp_clicks": 0,
                           "contact_clicks": 0, "new_followers": 0}


def test_sent_at_window_is_six_days():
    assert wos.RESEND_AFTER == timedelta(days=6)
    assert Producer.weekly_summary_opt_out.property.columns[0].nullable is False
