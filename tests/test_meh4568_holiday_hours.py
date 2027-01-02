"""MEH-4568: the pre-holiday hours reminder.

Dates are pinned to Pesach 5787: 15 Nisan = Thursday 22/04/2027, 21 Nisan =
Wednesday 28/04/2027. The question opens on Monday 12/04 (ten days before).
"""

from __future__ import annotations

import base64
import json
import re

from datetime import date, datetime, timedelta, timezone
from urllib.parse import parse_qs, urlparse
from uuid import UUID

import pytest
from conftest import auth_header, make_producer, make_user
from sqlalchemy import text

from app.models import HolidayHoursReminder, ProductOrder, User
from app.schemas.schemas import _special_hours_validator
from app.services import hebrew_calendar
from app.services import holiday_hours as hh
from app.utils.clock import israel_day_start

PESACH = date(2027, 4, 22)
SHVII = date(2027, 4, 28)
OPENS = date(2027, 4, 12)  # Monday
NOW = datetime(2027, 4, 12, 8, 0, tzinfo=timezone.utc)  # 11:00 in Israel
WEEK = {
    day: [{"open": "09:00", "close": "17:00"}]
    for day in ("sunday", "monday", "tuesday", "wednesday", "thursday")
}


def _business(db, *, order_window=WEEK, owner=True, name="מאפיית החג"):
    producer = make_producer(db, name=name)
    producer.order_window = order_window
    if owner:
        user = make_user(db, role="producer", email_verified=True)
        user.producer_id = producer.id
    db.commit()
    db.refresh(producer)
    return producer


@pytest.fixture
def sent(monkeypatch):
    calls = []

    def fake_send(to, subject, body, **kwargs):
        calls.append({"to": to, "subject": subject, "body": body, **kwargs})

    monkeypatch.setattr(hh, "send_email", fake_send)
    return calls


@pytest.fixture
def on_opening_day(monkeypatch):
    monkeypatch.setattr(hh, "israel_today", lambda: OPENS)


def _link(body: str, choice: str) -> tuple[str, str]:
    """The link's choice, and a fresh token for the same business: the email
    was sent at NOW (2027), and a token issued in the future is refused."""
    line = next(x for x in body.splitlines() if f"choice={choice}" in x)
    query = parse_qs(urlparse(line.strip()).query)
    payload = query["token"][0].split(".")[1]
    claims = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
    assert claims["scope"] == "holiday_hours"
    # MEH-3256: the email names the account it went to; the fresh token keeps it.
    owner_id = UUID(claims["owner_id"])
    return (
        hh.create_holiday_token(UUID(claims["producer_id"]), owner_id=owner_id),
        query["choice"][0],
    )


class TestCalendar:
    @pytest.mark.parametrize("year", [2026, 2027, 2028, 2029, 2030])
    def test_seasons_cover_exactly_the_festival_days(self, year):
        days = {
            h.day
            for s in hh.seasons_around(date(year, 6, 1))
            for h in s.days
            if h.day.year == year
        }
        assert days == set(hebrew_calendar.festival_days(year))

    def test_the_question_opens_ten_days_before_and_closes_after_the_last_day(self):
        assert hh.current_season(OPENS - timedelta(days=1)) is None
        season = hh.current_season(OPENS)
        assert season is not None and season.key == "5787-pesach"
        assert [h.day for h in season.days] == [PESACH, SHVII]
        assert hh.current_season(SHVII).key == "5787-pesach"
        assert hh.current_season(SHVII + timedelta(days=1)) is None

    def test_tishrei_is_one_season(self):
        season = hh.current_season(date(2027, 9, 25))
        assert season.name == "tishrei"
        assert [h.name for h in season.days] == [
            "rosh_hashana",
            "rosh_hashana",
            "yom_kippur",
            "sukkot",
            "simchat_torah",
        ]


class TestMissingDays:
    def test_both_days_when_open_on_both_weekdays(self, db):
        p = _business(db)
        season = hh.current_season(OPENS)
        assert [h.day for h in hh.missing_days(p, season, OPENS)] == [PESACH, SHVII]

    def test_a_weekday_it_is_closed_anyway_is_not_asked(self, db):
        week = {k: v for k, v in WEEK.items() if k != "wednesday"}
        p = _business(db, order_window=week)
        season = hh.current_season(OPENS)
        assert [h.day for h in hh.missing_days(p, season, OPENS)] == [PESACH]

    def test_a_set_date_is_not_asked(self, db):
        p = _business(db)
        p.special_hours = {PESACH.isoformat(): {"ranges": []}}
        season = hh.current_season(OPENS)
        assert [h.day for h in hh.missing_days(p, season, OPENS)] == [SHVII]

    def test_vacation_covers_a_day(self, db):
        p = _business(db)
        p.availability_state = "on_vacation"
        p.vacation_until = date(2027, 4, 25)
        season = hh.current_season(OPENS)
        assert [h.day for h in hh.missing_days(p, season, OPENS)] == [SHVII]

    def test_a_passed_day_is_not_asked(self, db):
        p = _business(db)
        season = hh.current_season(PESACH + timedelta(days=1))
        assert [
            h.day for h in hh.missing_days(p, season, PESACH + timedelta(days=1))
        ] == [SHVII]


class TestApplyChoice:
    def test_as_usual_copies_the_weekday_and_marks_it(self, db):
        p = _business(db)
        assert len(hh.apply_choice(db, p, "as_usual", today=OPENS)) == 2
        assert p.special_hours[PESACH.isoformat()] == {
            "ranges": [{"open": "09:00", "close": "17:00"}],
            "as_usual": True,
        }

    def test_closed_writes_the_closed_marker_and_keeps_set_dates(self, db):
        p = _business(db)
        own = {"ranges": [{"open": "08:00", "close": "12:00"}], "note": "ערב חג"}
        p.special_hours = {PESACH.isoformat(): own}
        db.commit()
        assert len(hh.apply_choice(db, p, "closed", today=OPENS)) == 1
        assert p.special_hours[PESACH.isoformat()] == own
        assert p.special_hours[SHVII.isoformat()] == {"ranges": []}
        assert hh.apply_choice(db, p, "closed", today=OPENS) == []

    def test_nothing_is_written_outside_a_season(self, db):
        p = _business(db)
        with pytest.raises(hh.SeasonClosed):
            hh.apply_choice(db, p, "as_usual", today=OPENS - timedelta(days=1))
        assert p.special_hours is None

    def test_the_validator_keeps_only_a_literal_true(self):
        out = _special_hours_validator(
            {
                "2099-01-01": {"ranges": [], "as_usual": True},
                "2099-01-02": {"ranges": [], "as_usual": "yes"},
            }
        )
        assert out["2099-01-01"] == {"ranges": [], "as_usual": True}
        assert out["2099-01-02"] == {"ranges": []}


class TestSend:
    def test_one_email_per_season(self, db, sent):
        _business(db)
        assert hh.send_holiday_hours_emails(db, now=NOW)["sent"] == 1
        assert (
            hh.send_holiday_hours_emails(db, now=NOW + timedelta(days=1))["sent"] == 0
        )
        email = sent[0]
        assert email["subject"] == "פסח: מה שעות הפעילות שלכם בחג?"
        assert "יום חמישי, 22 באפריל: פסח" in email["body"]
        assert "יום רביעי, 28 באפריל: שביעי של פסח" in email["body"]
        assert email["kind"] == "holiday_hours"

    def test_the_email_carries_the_reminders_stop_line_and_one_click_header(
        self, db, sent
    ):
        _business(db)
        assert hh.send_holiday_hours_emails(db, now=NOW)["sent"] == 1
        email = sent[0]
        assert "להפסקת התזכורות לפני חג" in email["body"]
        assert (
            email["body"]
            .rstrip()
            .splitlines()[-1]
            .startswith("להפסקת התזכורות לעדכון פרטי העסק: ")
        )
        assert "kind=info_reminders" in email["body"]
        assert email["headers"]["List-Unsubscribe-Post"] == (
            "List-Unsubscribe=One-Click"
        )

    def test_stopped_info_reminders_send_nothing_and_claim_nothing(self, db, sent):
        p = _business(db)
        p.email_opt_outs = ["info_reminders"]
        db.commit()
        out = hh.send_holiday_hours_emails(db, now=NOW)
        assert out["sent"] == 0 and out["waiting"] == 1
        assert sent == []
        assert db.get(HolidayHoursReminder, p.id) is None

    def test_another_reminder_today_waits_for_a_later_day(self, db, sent):
        p = _business(db)
        p.freshness_email_sent_at = NOW - timedelta(hours=2)
        db.commit()
        assert hh.send_holiday_hours_emails(db, now=NOW)["waiting"] == 1
        assert sent == []
        assert (
            hh.send_holiday_hours_emails(db, now=NOW + timedelta(days=1))["sent"] == 1
        )

    def test_no_email_on_friday_or_after_the_first_week(self, db, sent):
        _business(db)
        friday = datetime(2027, 4, 16, 8, 0, tzinfo=timezone.utc)
        assert hh.send_holiday_hours_emails(db, now=friday)["sent"] == 0
        late = datetime(2027, 4, 19, 8, 0, tzinfo=timezone.utc)
        assert hh.send_holiday_hours_emails(db, now=late)["sent"] == 0
        assert sent == []

    def test_skips_weekly_opt_out_no_owner_and_nothing_missing(self, db, sent):
        opted = _business(db, name="ביטלו")
        opted.weekly_summary_opt_out = True
        _business(db, owner=False, name="בלי בעלים")
        done = _business(db, name="עדכנו")
        done.special_hours = {
            PESACH.isoformat(): {"ranges": []},
            SHVII.isoformat(): {"ranges": []},
        }
        _business(db, order_window=None, name="בלי שעות")
        db.commit()
        counts = hh.send_holiday_hours_emails(db, now=NOW)
        assert counts["sent"] == 0
        assert counts["no_owner"] == 1 and counts["nothing_missing"] == 1
        assert db.query(HolidayHoursReminder).count() == 0

    def test_the_next_season_asks_again(self, db, sent):
        # Shavuot 5787 is a Friday.
        _business(
            db, order_window=WEEK | {"friday": [{"open": "08:00", "close": "13:00"}]}
        )
        hh.send_holiday_hours_emails(db, now=NOW)
        shavuot = datetime(2027, 6, 1, 8, 0, tzinfo=timezone.utc)  # Tuesday
        assert hh.send_holiday_hours_emails(db, now=shavuot)["sent"] == 1
        assert sent[1]["subject"] == "שבועות: מה שעות הפעילות שלכם בחג?"


class TestLinks:
    def test_as_usual_link_fills_the_days(self, client, db, sent, on_opening_day):
        p = _business(db)
        hh.send_holiday_hours_emails(db, now=NOW)
        token, choice = _link(sent[0]["body"], "as_usual")
        res = client.post(
            "/holiday-hours/confirm", json={"token": token, "choice": choice}
        )
        assert res.status_code == 200
        assert res.json()["written"] == 2
        db.refresh(p)
        assert p.special_hours[SHVII.isoformat()]["as_usual"] is True

    def _order(self, db, producer, start, status="confirmed"):
        db.add(
            ProductOrder(
                producer_id=producer.id,
                customer_name="דנה לוי",
                customer_phone="+972501234567",
                fulfilment="pickup",
                slot_start=start,
                slot_end=start + timedelta(hours=1),
                estimated_total_agorot=8600,
                status=status,
            )
        )
        db.commit()

    def _close(self, client, db, sent):
        hh.send_holiday_hours_emails(db, now=NOW)
        token, choice = _link(sent[0]["body"], "closed")
        res = client.post(
            "/holiday-hours/confirm", json={"token": token, "choice": choice}
        )
        assert res.status_code == 200, res.text
        assert res.json()["written"] == 2
        return res.json()["orders"]

    def test_closed_link_counts_the_accepted_orders_of_those_days(
        self, client, db, sent, on_opening_day
    ):
        """MEH-4467: an owner who answers from the email may be signed out, and
        heard nothing of the orders already accepted on the days just closed."""
        p, other = _business(db), _business(db, name="אחר", owner=False)
        first = israel_day_start(SHVII)
        self._order(db, p, first)  # 00:00 in Israel, the day before in UTC
        self._order(db, p, first + timedelta(hours=23, minutes=30), "ready")
        self._order(db, p, first - timedelta(minutes=1))
        self._order(db, p, first + timedelta(days=1))
        self._order(db, p, first + timedelta(hours=9), "pending")
        self._order(db, p, first + timedelta(hours=9), "cancelled")
        self._order(db, other, first + timedelta(hours=9))
        assert self._close(client, db, sent) == 2

    def test_closed_link_with_no_orders_counts_zero(
        self, client, db, sent, on_opening_day
    ):
        _business(db)
        assert self._close(client, db, sent) == 0

    def test_a_failed_count_says_so_and_keeps_the_hours(
        self, client, db, sent, on_opening_day, monkeypatch
    ):
        p = _business(db)
        monkeypatch.setattr(hh, "israel_day_start", lambda _d: text("1/0"))
        assert self._close(client, db, sent) is None
        db.refresh(p)
        assert p.special_hours[SHVII.isoformat()] == {"ranges": []}

    def test_stop_link_turns_the_reminder_off(self, client, db, sent):
        # Shavuot 5787 is a Friday: open on Fridays, so only the off switch
        # can keep the next email away.
        p = _business(
            db, order_window=WEEK | {"friday": [{"open": "08:00", "close": "13:00"}]}
        )
        hh.send_holiday_hours_emails(db, now=NOW)
        token, choice = _link(sent[0]["body"], "stop")
        assert (
            client.post(
                "/holiday-hours/confirm", json={"token": token, "choice": choice}
            ).status_code
            == 200
        )
        db.refresh(p)
        assert p.special_hours is None
        row = db.get(HolidayHoursReminder, p.id)
        db.refresh(row)
        assert row.opted_out_at is not None
        shavuot = datetime(2027, 6, 1, 8, 0, tzinfo=timezone.utc)
        counts = hh.send_holiday_hours_emails(db, now=shavuot)
        assert counts["sent"] == 0 and counts["scanned"] == 0

    @pytest.mark.parametrize("next_owner", [False, True])
    def test_a_link_dies_when_the_business_leaves_her(
        self, client, db, sent, on_opening_day, next_owner
    ):
        # MEH-3256: detached by the admin, or handed to the next owner.
        p = _business(db)
        hh.send_holiday_hours_emails(db, now=NOW)
        token, choice = _link(sent[0]["body"], "closed")
        her = db.query(User).filter(User.producer_id == p.id).one()
        her.producer_id = None
        if next_owner:
            make_user(db, role="producer", email_verified=True).producer_id = p.id
        db.commit()
        res = client.post(
            "/holiday-hours/confirm", json={"token": token, "choice": choice}
        )
        assert res.status_code == 404
        assert res.json()["detail"]["code"] == "holiday_hours_dead_link"
        db.refresh(p)
        assert p.special_hours is None

    def test_dead_links_share_one_body(self, client, db):
        p = _business(db)
        expired = hh.create_holiday_token(
            p.id, now=datetime.now(timezone.utc) - timedelta(days=31)
        )
        for token in ("nope", expired):
            res = client.post(
                "/holiday-hours/confirm", json={"token": token, "choice": "closed"}
            )
            assert res.status_code == 404
            assert res.json()["detail"]["code"] == "holiday_hours_dead_link"


class TestDashboard:
    def test_owner_sees_and_answers_the_question(self, client, db, on_opening_day):
        p = _business(db)
        user = db.query(User).filter(User.producer_id == p.id).one()
        headers = auth_header(user)
        res = client.get("/producers/me/holiday-hours", headers=headers)
        assert res.status_code == 200
        assert res.json() == {
            "season": "pesach",
            "days": [
                {"date": PESACH.isoformat(), "holiday": "pesach"},
                {"date": SHVII.isoformat(), "holiday": "shvii_pesach"},
            ],
        }
        res = client.post(
            "/producers/me/holiday-hours", json={"choice": "closed"}, headers=headers
        )
        assert res.status_code == 200 and res.json()["written"] == 2
        assert client.get("/producers/me/holiday-hours", headers=headers).json() is None

    def test_without_sign_in_both_routes_answer_401(self, client):
        assert client.get("/producers/me/holiday-hours").status_code == 401
        res = client.post("/producers/me/holiday-hours", json={"choice": "closed"})
        assert res.status_code == 401


FRIDAYS = WEEK | {"friday": [{"open": "08:00", "close": "13:00"}]}


class TestReview:
    """The rule-5a review's cases (MEH-4568)."""

    def test_tishrei_one_email_lists_only_the_unset_days(self, db, sent):
        p = _business(db, order_window=FRIDAYS)
        # 5788: RH Sat 02/10 + Sun 03/10, YK Mon 11/10, Sukkot Sat 16/10,
        # Simchat Torah Sat 23/10. Saturdays are closed anyway.
        p.special_hours = {"2027-10-11": {"ranges": []}}
        db.commit()
        tishrei = datetime(2027, 9, 22, 7, 0, tzinfo=timezone.utc)  # Wednesday
        assert hh.send_holiday_hours_emails(db, now=tishrei)["sent"] == 1
        email = sent[0]
        assert (
            email["subject"] == "ראש השנה, יום כיפור וסוכות: מה שעות הפעילות שלכם בחג?"
        )
        assert "יום ראשון, 3 באוקטובר: ראש השנה" in email["body"]
        assert "יום כיפור" not in email["body"].split("פתוחים כרגיל:")[0]

    def test_the_off_switch_is_honoured_by_the_claim_itself(self, db):
        p = _business(db)
        hh.stop_holiday_reminders(db, p.id)
        assert hh._claim_season(db, p.id, "5787-pesach", NOW) is False

    def test_another_scope_is_a_dead_link(self, client, db):
        from app.services.page_freshness import create_confirm_token

        p = _business(db)
        res = client.post(
            "/holiday-hours/confirm",
            json={"token": create_confirm_token(p.id), "choice": "closed"},
        )
        assert res.status_code == 404

    def test_a_business_no_longer_live_is_a_dead_link(self, client, db, on_opening_day):
        p = _business(db)
        p.status = "inactive"
        db.commit()
        res = client.post(
            "/holiday-hours/confirm",
            json={"token": hh.create_holiday_token(p.id), "choice": "closed"},
        )
        assert res.status_code == 404
        db.refresh(p)
        assert p.special_hours is None

    def test_a_link_mailed_to_a_former_owner_is_dead(
        self, client, db, sent, on_opening_day
    ):
        p = _business(db)
        hh.send_holiday_hours_emails(db, now=NOW)
        former = hh.verified_owner(db, p.id)
        line = next(x for x in sent[0]["body"].splitlines() if "choice=closed" in x)
        mailed = parse_qs(urlparse(line.strip()).query)["token"][0]
        claims = json.loads(base64.urlsafe_b64decode(mailed.split(".")[1] + "=="))
        assert claims["owner_id"] == str(former.id)
        token = hh.create_holiday_token(p.id, owner_id=former.id)
        former.producer_id = None
        new_owner = make_user(db, role="producer", email_verified=True)
        new_owner.producer_id = p.id
        db.commit()
        body = {"token": token, "choice": "closed"}
        assert client.post("/holiday-hours/confirm", json=body).status_code == 404
        db.refresh(p)
        assert p.special_hours is None
        body["token"] = hh.create_holiday_token(p.id, owner_id=new_owner.id)
        assert client.post("/holiday-hours/confirm", json=body).status_code == 200

    def test_outside_a_season_the_link_is_dead(self, client, db, monkeypatch):
        monkeypatch.setattr(hh, "israel_today", lambda: OPENS - timedelta(days=1))
        p = _business(db)
        res = client.post(
            "/holiday-hours/confirm",
            json={"token": hh.create_holiday_token(p.id), "choice": "as_usual"},
        )
        assert res.status_code == 404
        assert res.json()["detail"]["code"] == "holiday_hours_dead_link"

    def test_a_second_answer_writes_nothing(self, client, db, on_opening_day):
        p = _business(db)
        token = hh.create_holiday_token(p.id)
        first = client.post(
            "/holiday-hours/confirm", json={"token": token, "choice": "closed"}
        )
        again = client.post(
            "/holiday-hours/confirm", json={"token": token, "choice": "as_usual"}
        )
        assert first.json()["written"] == 2 and again.json()["written"] == 0
        db.refresh(p)
        assert p.special_hours[PESACH.isoformat()] == {"ranges": []}

    def test_over_the_date_cap_is_a_409_not_a_500(self, client, db, on_opening_day):
        p = _business(db)
        start = date(2027, 5, 1)
        p.special_hours = {
            (start + timedelta(days=i)).isoformat(): {"ranges": []} for i in range(59)
        }
        db.commit()
        res = client.post(
            "/holiday-hours/confirm",
            json={"token": hh.create_holiday_token(p.id), "choice": "closed"},
        )
        assert res.status_code == 409
        assert res.json()["detail"]["code"] == "holiday_hours_cannot_save"

    def test_as_usual_follows_a_change_of_the_weekly_hours(self, db):
        p = _business(db)
        hh.apply_choice(db, p, "as_usual", today=OPENS)
        p.order_window = WEEK | {"thursday": [{"open": "10:00", "close": "14:00"}]}
        hh.refresh_as_usual(p)
        assert p.special_hours[PESACH.isoformat()] == {
            "ranges": [{"open": "10:00", "close": "14:00"}],
            "as_usual": True,
        }

    def test_owner_save_refreshes_as_usual(self, client, db, on_opening_day):
        p = _business(db)
        hh.apply_choice(db, p, "as_usual", today=OPENS)
        user = db.query(User).filter(User.producer_id == p.id).one()
        week = WEEK | {"wednesday": [{"open": "11:00", "close": "15:00"}]}
        res = client.put(
            "/producers/me", json={"order_window": week}, headers=auth_header(user)
        )
        assert res.status_code == 200, res.text
        db.refresh(p)
        assert p.special_hours[SHVII.isoformat()]["ranges"] == [
            {"open": "11:00", "close": "15:00"}
        ]

    def test_an_organizer_has_no_question(self, client, db, on_opening_day):
        p = _business(db)
        p.kind = "organizer"
        db.commit()
        user = db.query(User).filter(User.producer_id == p.id).one()
        res = client.get("/producers/me/holiday-hours", headers=auth_header(user))
        assert res.status_code == 404


def test_the_email_asks_about_the_days_the_dashboard_asks_about(
    client, db, sent, on_opening_day
):
    """One festival day is already set as closed; neither place asks about it."""
    p = _business(db)
    p.special_hours = {SHVII.isoformat(): []}
    db.commit()
    user = db.query(User).filter(User.producer_id == p.id).one()
    page = client.get("/producers/me/holiday-hours", headers=auth_header(user))
    assert page.status_code == 200, page.text
    asked = [date.fromisoformat(d["date"]) for d in page.json()["days"]]
    assert asked == [PESACH]
    assert hh.send_holiday_hours_emails(db, now=NOW)["sent"] == 1
    body = re.sub(r"https?://\S+", "", sent[0]["body"])
    assert [int(n) for n in re.findall(r", (\d+) ב?אפריל:", body)] == [
        d.day for d in asked
    ]
    assert not re.search(r"\d{1,2}:\d\d", body)
