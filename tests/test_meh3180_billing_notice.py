"""MEH-3180 stage 3: the written notice, the choice, and the day it ends.

Each test is a promise of terms §11 («launch», «early», «nochoice») or a way
to tell a business the wrong thing about money.
"""

from datetime import date, datetime, timedelta, timezone
from uuid import uuid4

import pytest

from app import pricing
from app.models.billing import BillableEvent, BusinessBilling
from app.models.billing_accounts import (
    BillingNotice,
    BillingStateChange,
    BillingTrack,
)
from app.models.email_outbox import EmailOutbox
from app.services import billing_notice, billing_track
from conftest import auth_header, make_producer, make_user

# A Tuesday, noon in Israel.
SENT_AT = datetime(2027, 3, 2, 10, tzinfo=timezone.utc)
SENT_ON = date(2027, 3, 2)
LAST_DAY = date(2027, 5, 1)
FIRST_DAY = date(2027, 5, 2)
# The list in force on the first charged day: the one a notice names.
VERSION = pricing.price_list_on(FIRST_DAY).version


@pytest.fixture
def clock(monkeypatch):
    def set_to(day):
        at = datetime(day.year, day.month, day.day, 10, tzinfo=timezone.utc)
        monkeypatch.setattr(billing_notice, "utc_now", lambda: at)
        monkeypatch.setattr(billing_notice, "israel_today", lambda: day)
        monkeypatch.setattr(billing_track, "israel_today", lambda: day)

    set_to(SENT_ON)
    return set_to


@pytest.fixture
def mail(monkeypatch):
    """What the mail service was handed, and the answer it gives."""
    box = {"sent": [], "answer": "sent"}

    def fake(to, subject, body, **kwargs):
        box["sent"].append((to, subject, body))
        return box["answer"]

    monkeypatch.setattr(billing_notice, "send_email_result", fake)
    return box


@pytest.fixture
def notices_open(monkeypatch, clock, mail):
    monkeypatch.setattr(pricing, "BILLING_NOTICES_OPEN", True)


@pytest.fixture
def owner(db):
    producer = make_producer(db, name="משק הדגן")
    # Before list 2, whatever day the tests run on: it keeps list 1's rate.
    producer.created_at = datetime(2026, 11, 20, 10, tzinfo=timezone.utc)
    user = make_user(db, role="producer", email="owner@farm.co.il")
    user.producer_id = producer.id
    db.commit()
    return user


@pytest.fixture
def later_joiner(monkeypatch):
    """Everyone joined after the launch period: a track has to be chosen."""
    monkeypatch.setattr(pricing, "LAUNCH_OVER_FROM", date(2020, 1, 1))


@pytest.fixture
def admin(db):
    return make_user(db, role="admin", email="boss@mehamakor.co.il")


def send(client, admin, owner):
    return client.post(
        f"/admin/producers/{owner.producer_id}/billing/notice",
        headers=auth_header(admin),
    )


def choose(client, owner, track, version=VERSION):
    return client.post(
        "/producers/me/billing/track",
        json={"track": track, "price_list_version": version},
        headers=auth_header(owner),
    )


def account(client, owner):
    answer = client.get("/producers/me/billing/account", headers=auth_header(owner))
    assert answer.status_code == 200, answer.text
    return answer.json()


def state(db, owner):
    db.expire_all()
    row = db.get(BusinessBilling, owner.producer_id)
    return row.state if row else "launch"


def tracks(db):
    db.expire_all()
    return [
        (t.track, t.starts_on, t.ends_before, t.chosen_by)
        for t in db.query(BillingTrack).order_by(BillingTrack.starts_on)
    ]


def queued(db, kind):
    return [r.body for r in db.query(EmailOutbox).filter(EmailOutbox.kind == kind)]


# ---------- the switch ----------


def test_the_shipped_notice_switch_is_off():
    assert pricing.BILLING_NOTICES_OPEN is False
    assert pricing.LAUNCH_OVER_FROM is None


def test_while_the_switch_is_off_the_button_sends_nothing(
    client, db, admin, owner, clock, mail
):
    answer = send(client, admin, owner)
    assert answer.status_code == 409
    assert answer.json()["detail"]["code"] == "billing_notices_closed"
    assert mail["sent"] == []
    assert db.query(BillingNotice).count() == 0


def test_only_an_admin_sends_a_notice(client, db, owner, notices_open, mail):
    assert send(client, owner, owner).status_code == 403
    assert mail["sent"] == []


# ---------- the notice ----------


def test_the_notice_records_sixty_whole_days_after_the_day_it_left(
    client, db, admin, owner, notices_open, mail
):
    answer = send(client, admin, owner)
    assert answer.json() == {"sent_on": "2027-03-02", "ends_on": "2027-05-01"}
    assert LAST_DAY - SENT_ON == timedelta(days=60)
    row = db.query(BillingNotice).one()
    assert (row.kind, row.sent_at, row.ends_on) == ("start", SENT_AT, LAST_DAY)
    assert state(db, owner) == "notice"
    change = db.query(BillingStateChange).one()
    assert (change.from_state, change.to_state) == ("launch", "notice")
    [(to, subject, body)] = mail["sent"]
    assert to == "owner@farm.co.il"
    assert "02/05/2027" in subject
    assert "עד 01/05/2027, כולל, הכול בחינם" in body


def test_the_day_is_counted_on_the_israel_clock(
    client, admin, owner, notices_open, monkeypatch
):
    late = datetime(2027, 3, 2, 22, 30, tzinfo=timezone.utc)  # 00:30 on 3/3
    monkeypatch.setattr(billing_notice, "utc_now", lambda: late)
    assert send(client, admin, owner).json() == {
        "sent_on": "2027-03-03",
        "ends_on": "2027-05-02",
    }


def test_the_notice_goes_out_once(client, db, admin, owner, notices_open, mail):
    assert send(client, admin, owner).status_code == 200
    again = send(client, admin, owner)
    assert again.json()["detail"]["code"] == "billing_notice_already_sent"
    assert len(mail["sent"]) == 1
    assert db.query(BillingNotice).count() == 1


def test_a_second_click_during_the_send_does_not_send_again(
    client, db, admin, owner, notices_open, monkeypatch
):
    inner = []

    def slow(*args, **kwargs):
        inner.append(send(client, admin, owner).json()["detail"]["code"])
        return "sent"

    monkeypatch.setattr(billing_notice, "send_email_result", slow)
    assert send(client, admin, owner).status_code == 200
    assert inner == ["billing_notice_already_sent"]


def test_an_email_that_did_not_leave_is_not_a_notice(
    client, db, admin, owner, notices_open, mail
):
    mail["answer"] = "failed"
    assert send(client, admin, owner).status_code == 502
    assert db.query(BillingNotice).count() == 0
    assert state(db, owner) == "launch"
    mail["answer"] = "sent"
    assert send(client, admin, owner).status_code == 200


def test_a_claim_left_by_a_crash_can_be_sent_later(
    client, db, admin, owner, notices_open, mail
):
    db.add(
        BillingNotice(
            producer_id=owner.producer_id,
            kind="start",
            price_list_version=1,
            updated_at=SENT_AT - timedelta(minutes=6),
        )
    )
    db.commit()
    assert send(client, admin, owner).status_code == 200
    assert db.query(BillingNotice).one().ends_on == LAST_DAY


@pytest.mark.parametrize(
    ("change", "code"),
    [
        ({"email_verified": False}, "billing_notice_no_owner"),
        ({"is_blocked": True}, "billing_notice_no_owner"),
    ],
)
def test_a_business_nobody_can_read_mail_for_is_refused(
    client, db, admin, owner, notices_open, mail, change, code
):
    for key, value in change.items():
        setattr(owner, key, value)
    db.commit()
    assert send(client, admin, owner).json()["detail"]["code"] == code
    assert mail["sent"] == []


def test_a_business_that_is_not_live_is_refused(
    client, db, admin, owner, notices_open, mail
):
    db.get(type(owner.producer), owner.producer_id).status = "pending"
    db.commit()
    code = send(client, admin, owner).json()["detail"]["code"]
    assert code == "billing_notice_not_eligible"


def test_the_notice_names_the_prices_that_will_be_charged(
    client, db, admin, owner, notices_open, later_joiner, mail, monkeypatch
):
    """A list that takes effect before the first charged day is the one shown."""
    from dataclasses import replace

    coming = replace(
        pricing.PRICE_LISTS[1],
        version=2,
        effective_from=FIRST_DAY.isoformat(),
        paid_booking_percent=4.5,
        subscription_monthly_agorot=5550,
    )
    monkeypatch.setitem(pricing.PRICE_LISTS, 2, coming)
    send(client, admin, owner)
    [(_, _, body)] = mail["sent"]
    assert "4.5% על הזמנה בתשלום" in body
    assert "55.50 ₪ לחודש" in body
    assert db.query(BillingNotice).one().price_list_version == 2
    assert account(client, owner)["prices"]["version"] == 2


def test_a_business_that_joined_before_the_new_rate_is_told_the_rate_it_keeps(
    client, db, admin, owner, notices_open, later_joiner, mail
):
    """Charged by list 2 (3%), but it joined under list 1 and keeps its 2%."""
    send(client, admin, owner)
    [(_, _, body)] = mail["sent"]
    assert "ועמלה של 2% על הזמנה בתשלום" in body
    assert "3%" not in body
    prices = account(client, owner)["prices"]
    assert (prices["version"], prices["subscriber_booking_percent"]) == (2, 2)


def test_the_later_emails_name_the_rate_the_business_keeps(
    client, db, admin, owner, notices_open, later_joiner, mail, monkeypatch
):
    monkeypatch.setattr(billing_notice, "_reminder_is_due", lambda *a: True)
    send(client, admin, owner)
    assert choose(client, owner, "monthly").status_code == 200
    assert billing_notice.send_notice_reminders(db) == 1
    [confirmation] = queued(db, billing_notice.KIND_TRACK)
    [reminder] = queued(db, billing_notice.KIND_REMINDER)
    for body in (confirmation, reminder):
        assert "ועמלה של 2% על הזמנה בתשלום" in body
        assert "3%" not in body


def test_page_only_does_not_promise_orders_free_of_commission():
    """Product orders stay open on the page-only track and keep their
    commission (docs/PRICING.md), at the rate the statement would charge."""
    pl = pricing.PRICE_LISTS[1]
    words = billing_notice.track_words("page_only", pl, joiner=False)
    assert "להמשיך לקבל הזמנות מוצרים" in words
    assert words.endswith("יש עמלה: 5% על הזמנה בתשלום")
    assert billing_notice.track_words("page_only", pl, joiner=True).endswith(
        "יש עמלה: 2% על הזמנה בתשלום"
    )
    _, reminder = billing_notice.build_reminder_email(
        "א", LAST_DAY, None, pl, joiner=False
    )
    assert "תעברו למסלול «רק העמוד», עם עמלה של 5%" in reminder
    assert "לא הגיעו ל-1,000 ₪, אין עמלה" in reminder


# ---------- a launch joiner: nothing to choose ----------


def test_a_launch_joiner_goes_on_at_the_reduced_rate_without_choosing(
    client, db, admin, owner, notices_open, mail, clock
):
    send(client, admin, owner)
    [(_, _, body)] = mail["sent"]
    assert "2% על הזמנה בתשלום, בלי דמי מנוי, ב-12 החודשים הראשונים" in body
    assert "אין צורך לבחור או לעשות דבר" in body
    assert "אפשר גם להישאר רק עם העמוד" in body  # §11 «launch»
    assert "5%" not in body
    view = account(client, owner)
    assert view["must_choose"] is False
    assert view["offered"] == ["commission", "page_only"]

    clock(FIRST_DAY)
    assert billing_notice.end_due_notices(db) == 1
    assert state(db, owner) == "active"
    assert tracks(db) == [("commission", FIRST_DAY, None, "notice_ended")]


def test_a_launch_joiner_is_not_sold_a_subscription(
    client, db, admin, owner, notices_open
):
    send(client, admin, owner)
    answer = choose(client, owner, "monthly")
    assert answer.json()["detail"]["code"] == "billing_track_not_offered"
    assert tracks(db) == []


# ---------- everyone else: no answer means page only ----------


def test_no_answer_by_the_last_day_leaves_the_page_only(
    client, db, admin, owner, notices_open, later_joiner, mail, clock
):
    send(client, admin, owner)
    [(_, _, body)] = mail["sent"]
    assert "תעברו למסלול «רק העמוד», עם עמלה של 5%" in body
    assert "אין צורך לעשות דבר" not in body

    clock(LAST_DAY)  # the last day is still inside the notice
    assert billing_notice.end_due_notices(db) == 0
    assert state(db, owner) == "notice"

    clock(FIRST_DAY)
    assert billing_notice.end_due_notices(db) == 1
    assert state(db, owner) == "page_only"
    assert tracks(db) == [("page_only", FIRST_DAY, None, "notice_ended")]
    [told] = queued(db, billing_notice.KIND_TRACK)
    assert "לא בחרתם, ולכן" in told
    assert "אפשר לשנות עד" not in told


@pytest.mark.parametrize(
    ("track", "end"),
    [
        ("monthly", "active"),
        ("yearly", "active"),
        ("commission", "active"),
        ("page_only", "page_only"),
    ],
)
def test_a_choice_starts_the_day_after_the_notice(
    client, db, admin, owner, notices_open, later_joiner, clock, track, end
):
    send(client, admin, owner)
    clock(LAST_DAY)
    view = choose(client, owner, track).json()
    assert (view["track"], view["track_starts_on"]) == (track, "2027-05-02")
    assert state(db, owner) == "notice"  # nothing changes before the notice ends
    row = db.query(BillingTrack).one()
    assert (row.chosen_by_user_id, row.price_list_version) == (owner.id, VERSION)

    clock(FIRST_DAY)
    billing_notice.end_due_notices(db)
    assert state(db, owner) == end
    assert tracks(db) == [(track, FIRST_DAY, None, "owner")]


def test_changing_the_choice_keeps_one_row_and_confirms_each_change(
    client, db, admin, owner, notices_open, later_joiner
):
    send(client, admin, owner)
    for track in ("monthly", "monthly", "page_only"):
        assert choose(client, owner, track).status_code == 200
    assert tracks(db) == [("page_only", FIRST_DAY, None, "owner")]
    assert len(queued(db, billing_notice.KIND_TRACK)) == 2


def test_nothing_can_be_chosen_outside_a_notice(
    client, db, admin, owner, notices_open, later_joiner, clock
):
    before = choose(client, owner, "commission")
    assert before.json()["detail"]["code"] == "billing_no_open_notice"
    send(client, admin, owner)
    clock(FIRST_DAY)  # the daily run has not passed yet
    after = choose(client, owner, "commission")
    assert after.json()["detail"]["code"] == "billing_no_open_notice"
    assert tracks(db) == []


def test_a_choice_on_other_prices_is_refused(
    client, db, admin, owner, notices_open, later_joiner
):
    send(client, admin, owner)
    answer = choose(client, owner, "commission", version=VERSION + 1)
    assert answer.json()["detail"]["code"] == "billing_prices_changed"
    assert tracks(db) == []


def test_an_owner_without_a_verified_email_cannot_choose(
    client, db, admin, owner, notices_open
):
    send(client, admin, owner)
    owner.email_verified = False
    db.commit()
    assert choose(client, owner, "commission").status_code == 403


# ---------- the daily run ----------


def test_the_end_is_applied_once_and_a_later_state_is_left_alone(
    client, db, admin, owner, notices_open, clock
):
    send(client, admin, owner)
    clock(FIRST_DAY)
    billing_notice.end_due_notices(db)
    db.get(BusinessBilling, owner.producer_id).state = "unpaid"
    db.commit()
    assert billing_notice.end_due_notices(db) == 0
    assert state(db, owner) == "unpaid"
    assert len(queued(db, billing_notice.KIND_TRACK)) == 1


def test_a_run_missed_for_days_still_starts_the_track_on_its_day(
    client, db, admin, owner, notices_open, clock
):
    send(client, admin, owner)
    clock(FIRST_DAY + timedelta(days=9))
    billing_notice.end_due_notices(db)
    assert tracks(db)[0][1] == FIRST_DAY


# 1/5/2027 is a Saturday. 14 days before is Saturday 17/4, so Sunday 18/4 sends.
@pytest.mark.parametrize(
    ("day", "count"),
    [
        (date(2027, 4, 16), 0),
        (date(2027, 4, 18), 1),
        (date(2027, 4, 20), 1),  # the runs of the 18th and 19th never happened
        (date(2027, 4, 27), 0),
    ],
)
def test_the_reminder_goes_out_fourteen_days_before_or_right_after_shabbat(
    client, db, admin, owner, notices_open, later_joiner, clock, day, count
):
    send(client, admin, owner)
    clock(day)
    assert billing_notice.send_notice_reminders(db) == count


def test_the_reminder_says_what_happens_without_an_answer_or_what_was_chosen(
    client, db, admin, owner, notices_open, later_joiner
):
    pl = pricing.PRICE_LISTS[1]
    silent = billing_notice.build_reminder_email("א", LAST_DAY, None, pl, joiner=False)
    assert "עוד לא בחרתם" in silent[1]
    chosen = billing_notice.build_reminder_email(
        "א", LAST_DAY, "yearly", pl, joiner=False
    )
    assert "490 ₪ לשנה" in chosen[1]
    joiner = billing_notice.build_reminder_email("א", LAST_DAY, None, pl, joiner=True)
    assert "אין צורך לבחור" in joiner[1]


def test_two_runs_on_one_day_remind_once(
    client, db, admin, owner, notices_open, clock, monkeypatch
):
    send(client, admin, owner)
    monkeypatch.setattr(billing_notice, "_reminder_is_due", lambda *a: True)
    # The outbox stamps the real clock, so «today» is the real day here.
    from app.utils.clock import israel_today

    monkeypatch.setattr(billing_notice, "israel_today", israel_today)
    assert billing_notice.send_notice_reminders(db) == 1
    assert billing_notice.send_notice_reminders(db) == 0


def test_a_reminder_that_went_out_is_not_repeated_the_next_day(
    client, db, admin, owner, notices_open, later_joiner, clock
):
    send(client, admin, owner)
    clock(date(2027, 4, 18))
    assert billing_notice.send_notice_reminders(db) == 1
    row = db.query(EmailOutbox).filter(EmailOutbox.kind == "billing_notice_reminder")
    row.one().created_at = datetime(2027, 4, 18, 6, 10, tzinfo=timezone.utc)
    db.commit()
    clock(date(2027, 4, 19))
    assert billing_notice.send_notice_reminders(db) == 0


@pytest.mark.parametrize("joined_later", [True, False])
def test_between_midnight_and_the_daily_run_the_owner_reads_the_track_that_applies(
    client, admin, owner, notices_open, clock, monkeypatch, joined_later
):
    if joined_later:
        monkeypatch.setattr(pricing, "LAUNCH_OVER_FROM", date(2020, 1, 1))
    send(client, admin, owner)
    clock(FIRST_DAY)
    view = account(client, owner)
    assert view["choose_until"] is None
    assert view["track"] == ("page_only" if joined_later else "commission")
    assert view["track_starts_on"] == FIRST_DAY.isoformat()
    assert view["reduced_rate"] is not joined_later


def test_only_the_newest_notice_is_applied(
    client, db, admin, owner, notices_open, clock
):
    """A second notice puts the business back in `notice`; the first one, long
    ended, must not end it."""
    send(client, admin, owner)
    clock(FIRST_DAY)
    billing_notice.end_due_notices(db)
    later = FIRST_DAY + timedelta(days=60)
    db.add(
        BillingNotice(
            producer_id=owner.producer_id,
            producer_ref=owner.producer_id,
            kind="joiner_end",
            about="",
            price_list_version=1,
            sent_at=datetime(2027, 5, 2, tzinfo=timezone.utc),
            ends_on=later,
        )
    )
    db.get(BusinessBilling, owner.producer_id).state = "notice"
    db.commit()
    assert billing_notice.end_due_notices(db) == 0
    clock(later + timedelta(days=1))
    assert billing_notice.end_due_notices(db) == 1
    assert state(db, owner) == "page_only"


def test_the_bag_fee_is_named_while_bags_are_on(monkeypatch):
    pl = pricing.PRICE_LISTS[1]
    monkeypatch.setattr("app.routers.rescue.rescue_bags_enabled", lambda: True)
    words = billing_notice.track_words("commission", pl, joiner=False)
    assert "ו-2 ₪ על סל הפתעה שנאסף" in words
    assert "סל הפתעה חדש" in billing_notice.track_words("page_only", pl, joiner=False)
    monkeypatch.setattr("app.routers.rescue.rescue_bags_enabled", lambda: False)
    assert "סל" not in billing_notice.track_words("page_only", pl, joiner=False)


def test_a_business_that_left_the_notice_is_not_reminded(
    client, db, admin, owner, notices_open, clock
):
    send(client, admin, owner)
    db.get(BusinessBilling, owner.producer_id).state = "page_only"
    db.commit()
    clock(date(2027, 4, 18))
    assert billing_notice.send_notice_reminders(db) == 0


def test_the_account_of_a_business_with_no_notice_is_empty(client, owner):
    view = account(client, owner)
    assert view["state"] == "launch"
    assert view["offered"] == []
    assert view["choose_until"] is None and view["track"] is None


# ---------- what the owner and the admin see ----------


def attention(client, owner):
    answer = client.get("/producers/me/dashboard", headers=auth_header(owner))
    assert answer.status_code == 200, answer.text
    return answer.json()["attention"]["billing_notice"]


def test_the_dashboard_says_a_choice_waits_until_it_is_made(
    client, admin, owner, notices_open, later_joiner, clock
):
    assert attention(client, owner) is None
    send(client, admin, owner)
    assert attention(client, owner) == {"choose_until": "2027-05-01", "waiting": True}
    choose(client, owner, "monthly")
    assert attention(client, owner)["waiting"] is False
    clock(FIRST_DAY)
    assert attention(client, owner) is None


def test_the_dashboard_asks_nothing_of_a_launch_joiner(
    client, admin, owner, notices_open
):
    send(client, admin, owner)
    assert attention(client, owner)["waiting"] is False


def test_the_reduced_rate_is_shown_for_as_long_as_it_applies(
    client, db, admin, owner, notices_open, clock
):
    send(client, admin, owner)
    assert account(client, owner)["reduced_rate"] is True
    clock(FIRST_DAY)
    billing_notice.end_due_notices(db)
    view = account(client, owner)
    assert (view["track"], view["reduced_rate"]) == ("commission", True)

    ends = date(2028, 5, 1)
    db.add(
        BillingNotice(
            producer_id=owner.producer_id,
            producer_ref=owner.producer_id,
            kind="joiner_end",
            about="",
            price_list_version=1,
            sent_at=datetime(2028, 3, 2, 10, tzinfo=timezone.utc),
            ends_on=ends,
        )
    )
    db.commit()
    clock(ends)  # the notice still runs: the regular prices are on offer
    assert account(client, owner)["reduced_rate"] is False
    clock(ends + timedelta(days=1))
    assert account(client, owner)["reduced_rate"] is False


def test_a_later_joiner_is_not_shown_the_reduced_rate(
    client, admin, owner, notices_open, later_joiner
):
    assert account(client, owner)["reduced_rate"] is False
    send(client, admin, owner)
    assert account(client, owner)["reduced_rate"] is False


def test_the_admin_sees_who_was_notified(client, db, admin, owner, notices_open):
    now = datetime.now(timezone.utc)
    for producer in (owner.producer, make_producer(db, name="מאפייה")):
        db.add(
            BillableEvent(
                producer_id=producer.id,
                producer_ref=producer.id,
                kind="group_buy_order",
                source_id=uuid4(),
                occurred_at=now,
                quantity=1,
                base_amount_agorot=1000,
                fee_agorot=50,
                price_list_version=1,
                status="counted",
            )
        )
    db.commit()
    send(client, admin, owner)
    seen = client.get("/admin/billing/overview", headers=auth_header(admin)).json()
    assert seen["notices_open"] is True
    rows = {r["name"]: (r["billing_state"], r["notice_ends_on"]) for r in seen["rows"]}
    assert rows == {"משק הדגן": ("notice", "2027-05-01"), "מאפייה": ("launch", None)}
