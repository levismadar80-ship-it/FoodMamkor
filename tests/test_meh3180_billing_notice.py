"""MEH-3180 stage 3: the written notice, the choice, and the day it ends.

Each test is a promise of business terms §4 («launch», «early», «nochoice») or a way
to tell a business the wrong thing about money.
"""

from datetime import date, datetime, timedelta, timezone

import pytest

from app.config import settings
from app import pricing
from app.models.billing import BusinessBilling
from app.models.billing_accounts import (
    BillingNotice,
    BillingStatement,
    BillingStateChange,
    BillingTrack,
)
from app.models.email_outbox import EmailOutbox
from app.models.models import Producer
from app.services import billing_month, billing_notice, billing_track, capabilities
from app.services.billing_summary import Month
from conftest import auth_header, make_producer, make_user

# A Tuesday, noon in Israel.
SENT_AT = datetime(2027, 3, 2, 10, tzinfo=timezone.utc)
SENT_ON = date(2027, 3, 2)
LAST_DAY = date(2027, 5, 1)
FIRST_DAY = date(2027, 5, 2)
# The list in force on the first charged day: the one a notice names.
VERSION = pricing.price_list_on(FIRST_DAY).version


@pytest.fixture(autouse=True)
def subscriptions_on_sale(monkeypatch):
    """This file is about the choice between tracks. The days before a
    subscription can be sold: tests/test_meh3180_subscription_blockers.py."""
    monkeypatch.setattr(pricing, "SUBSCRIPTION_BLOCKERS", ())


@pytest.fixture
def clock(monkeypatch):
    def set_to(day):
        at = datetime(day.year, day.month, day.day, 10, tzinfo=timezone.utc)
        monkeypatch.setattr(billing_notice, "utc_now", lambda: at)
        monkeypatch.setattr(billing_notice, "israel_today", lambda: day)
        monkeypatch.setattr(billing_track, "israel_today", lambda: day)
        monkeypatch.setattr(capabilities, "israel_today", lambda: day)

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
    monkeypatch.setattr("app.config.settings.resend_webhook_secret", "whsec_x")


@pytest.fixture
def owner(db):
    producer = make_producer(db, name="משק הדגן")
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


def choose(client, owner, track, version=VERSION, accepted=True):
    return client.post(
        "/producers/me/billing/track",
        json={
            "track": track,
            "price_list_version": version,
            "terms_accepted": accepted,
        },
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
    assert "02.05.2027" in subject
    assert "עד 01.05.2027, כולל, הכול בחינם" in body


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


def test_notice_and_reminder_say_what_the_commission_is_on():
    """The shop is free and only what customers buy carries a commission: Sapir
    read «free» next to a commission and could not tell what it was on."""
    pl = pricing.PRICE_LISTS[1]
    _, reminder = billing_notice.build_reminder_email(
        "א", LAST_DAY, None, pl, joiner=False
    )
    assert "לא נחייב אתכם בלי אישור" in reminder
    assert "ייעצרו עד שתאשרו" in reminder
    assert "- מנוי חודשי: 49 ₪ לחודש" in reminder  # the options, not only the ask
    # No track picked: the plain rate, and only on the part above the amount.
    assert "על 1,000 ₪ הראשונים בכל חודש אין עמלה" in reminder
    assert "כשהעמלה 5%: על הזמנות ב-3,000 ₪ משלמים 100 ₪." in reminder
    free = "החנות שלכם נשארת בחינם. העמלה היא רק על"
    assert free in reminder
    for joiner in (True, False):
        _, notice = billing_notice.build_notice_email("א", LAST_DAY, pl, joiner=joiner)
        assert free in notice


@pytest.mark.parametrize(
    ("track", "joiner", "example"),
    [
        ("monthly", False, "כשהעמלה 3%: על הזמנות ב-1,500 ₪ משלמים 30 ₪."),
        ("yearly", False, "כשהעמלה 3%: על הזמנות ב-1,500 ₪ משלמים 30 ₪."),
        ("commission", True, "כשהעמלה 3%: על הזמנות ב-1,500 ₪ משלמים 30 ₪."),
        ("commission", False, "כשהעמלה 5%: על הזמנות ב-1,500 ₪ משלמים 50 ₪."),
    ],
)
def test_the_example_is_at_the_rate_the_business_pays(track, joiner, example):
    _, text = billing_notice.build_track_email(
        "א",
        track,
        LAST_DAY,
        pricing.PRICE_LISTS[2],
        joiner=joiner,
        approved_on=LAST_DAY,
        change_until=None,
    )
    assert "על 500 ₪ הראשונים" in text
    assert example in text


def test_the_dropped_page_only_track_is_offered_to_nobody(
    client, db, admin, owner, notices_open, later_joiner
):
    """It cost the same as going on without a subscription and allowed less
    (Sapir 24.12.2026). The database still knows the word; no route takes it."""
    send(client, admin, owner)
    assert account(client, owner)["offered"] == ["monthly", "yearly", "commission"]
    assert choose(client, owner, "page_only").status_code == 422
    assert tracks(db) == []


# ---------- a launch joiner: no track to pick, the terms to approve ----------


def test_a_launch_joiner_is_charged_only_after_it_approved_the_terms(
    client, db, admin, owner, notices_open, mail, clock
):
    send(client, admin, owner)
    [(_, _, body)] = mail["sent"]
    assert "עמלה מופחתת בלי דמי מנוי: 3% על הזמנה בתשלום במקום 5%, ב-12 החודשים" in body
    assert "צריך רק לאשר את תנאי התשלום עד 01.05.2027" in body
    assert "אין צורך לעשות דבר" not in body
    assert body.count("5%") == 1
    view = account(client, owner)
    assert (view["offered"], view["approved"]) == (["commission"], False)

    assert choose(client, owner, "commission").json()["approved"] is True
    [told] = queued(db, billing_notice.KIND_TRACK)
    assert "אפשר לשנות עד" not in told  # there is nothing else to pick
    clock(FIRST_DAY)
    assert billing_notice.end_due_notices(db) == 1
    assert state(db, owner) == "active"
    assert tracks(db) == [("commission", FIRST_DAY, None, "owner")]


def test_a_launch_joiner_is_not_sold_a_subscription(
    client, db, admin, owner, notices_open
):
    send(client, admin, owner)
    answer = choose(client, owner, "monthly")
    assert answer.json()["detail"]["code"] == "billing_track_not_offered"
    assert tracks(db) == []


# ---------- no approval: no charge, and no new paid orders (Sapir 24/12) ----------


@pytest.mark.parametrize("joined_later", [True, False])
def test_no_answer_by_the_last_day_is_not_charged(
    client, db, admin, owner, notices_open, mail, clock, monkeypatch, joined_later
):
    if joined_later:
        monkeypatch.setattr(pricing, "LAUNCH_OVER_FROM", date(2020, 1, 1))
    send(client, admin, owner)
    [(_, _, body)] = mail["sent"]
    assert "לא נחייב אתכם בלי אישור" in body
    assert "תמשיכו בלי מנוי" not in body

    clock(LAST_DAY)  # the last day is still inside the notice
    assert billing_notice.end_due_notices(db) == 0
    assert state(db, owner) == "notice"

    clock(FIRST_DAY)
    assert billing_notice.end_due_notices(db) == 1
    assert state(db, owner) == "page_only"
    assert tracks(db) == []
    monkeypatch.setattr(pricing, "BILLING_PHASE", "billing")
    assert capabilities.orders_stopped(db, owner.producer_id)
    [told] = queued(db, billing_notice.KIND_STOPPED)
    assert "לא חייבנו אתכם" in told
    assert queued(db, billing_notice.KIND_TRACK) == []


@pytest.mark.parametrize("accepted", [False, None, "yes", 1])
def test_a_track_without_the_tick_is_refused(
    client, db, admin, owner, notices_open, later_joiner, accepted
):
    send(client, admin, owner)
    answer = choose(client, owner, "commission", accepted=accepted)
    assert answer.status_code == 422
    assert tracks(db) == []


def test_the_approval_is_kept_with_its_day_and_the_version_of_the_terms(
    client, db, admin, owner, notices_open, later_joiner
):
    from app.constants import TERMS_VERSION

    send(client, admin, owner)
    choose(client, owner, "commission")
    row = db.query(BillingTrack).one()
    assert (row.chosen_by, row.chosen_by_user_id) == ("owner", owner.id)
    assert row.chosen_at is not None
    db.refresh(owner)
    assert owner.terms_version == TERMS_VERSION
    # guard-ok: the clock is frozen at SENT_AT, midday, where both days agree
    assert owner.terms_accepted_at.date() == SENT_ON


@pytest.mark.parametrize("daily_run_passed", [True, False])
def test_a_late_approval_starts_the_same_day_and_opens_orders(
    client, db, admin, owner, notices_open, later_joiner, clock, monkeypatch,
    daily_run_passed,
):  # fmt: skip
    monkeypatch.setattr(pricing, "BILLING_PHASE", "billing")
    send(client, admin, owner)
    late = FIRST_DAY + timedelta(days=20)
    clock(late)
    if daily_run_passed:
        billing_notice.end_due_notices(db)
    view = account(client, owner)
    assert view["stopped_since"] == FIRST_DAY.isoformat()
    assert view["offered"] == ["monthly", "yearly", "commission"]
    assert view["choose_until"] is None and view["track"] is None

    after = choose(client, owner, "monthly").json()
    assert (after["state"], after["stopped_since"]) == ("active", None)
    assert tracks(db) == [("monthly", late, None, "owner")]
    assert not capabilities.orders_stopped(db, owner.producer_id)
    [told] = queued(db, billing_notice.KIND_TRACK)
    assert f"המסלול שלכם מ-{late:%d.%m.%Y}" in told
    assert "אפשר לשנות עד" not in told
    # The daily run finds nothing left to end.
    assert billing_notice.end_due_notices(db) == 0
    assert len(queued(db, billing_notice.KIND_STOPPED)) == int(daily_run_passed)


@pytest.mark.parametrize("approved", [True, False])
def test_paid_orders_stop_at_midnight_not_at_the_daily_run(
    client, db, admin, owner, notices_open, clock, monkeypatch, approved
):
    """The run waits for the morning, or for the end of Shabbat."""
    monkeypatch.setattr(pricing, "BILLING_PHASE", "billing")
    send(client, admin, owner)
    if approved:
        choose(client, owner, "commission")

    def stopped():
        listed = db.execute(capabilities.stopped_businesses()).scalars().all()
        assert (listed == [owner.producer_id]) is capabilities.orders_stopped(
            db, owner.producer_id
        )
        return bool(listed)

    clock(LAST_DAY)
    assert not stopped()
    clock(FIRST_DAY)
    assert state(db, owner) == "notice"
    assert stopped() is not approved


def test_an_approval_given_while_the_daily_run_works_is_not_undone(
    client, db, admin, owner, notices_open, clock, monkeypatch
):
    send(client, admin, owner)
    clock(FIRST_DAY + timedelta(days=1))
    read_before = billing_notice._in_notice(db, ended=True)
    assert len(read_before) == 1
    choose(client, owner, "commission")
    monkeypatch.setattr(billing_notice, "_in_notice", lambda db, ended: read_before)
    billing_notice.end_due_notices(db)
    assert tracks(db) == [("commission", FIRST_DAY + timedelta(days=1), None, "owner")]
    assert state(db, owner) == "active"
    assert queued(db, billing_notice.KIND_STOPPED) == []


def test_a_launch_joiner_who_approves_late_still_gets_the_reduced_rate(
    client, db, admin, owner, notices_open, clock
):
    send(client, admin, owner)
    clock(FIRST_DAY + timedelta(days=3))
    billing_notice.end_due_notices(db)
    view = account(client, owner)
    assert (view["offered"], view["reduced_rate"]) == (["commission"], True)
    assert choose(client, owner, "commission").json()["reduced_rate"] is True


@pytest.mark.parametrize("approves_before_the_run", [False, True])
def test_the_end_of_the_reduced_months_without_an_answer_closes_the_track(
    client, db, admin, owner, notices_open, clock, monkeypatch, approves_before_the_run
):
    """It must not slide from 3% to 5% by silence."""
    send(client, admin, owner)
    choose(client, owner, "commission")
    clock(FIRST_DAY)
    billing_notice.end_due_notices(db)
    ends = date(2028, 5, 1)
    notice = BillingNotice(
        producer_id=owner.producer_id,
        producer_ref=owner.producer_id,
        kind="joiner_end",
        about="",
        price_list_version=1,
        sent_at=datetime(2028, 3, 2, 10, tzinfo=timezone.utc),
        ends_on=ends,
    )
    db.add(notice)
    db.commit()
    first = ends + timedelta(days=1)
    clock(first)
    monkeypatch.setattr(pricing, "BILLING_PHASE", "billing")
    # Before the daily run: stopped already, and an approval leaves the days
    # without one out of the old track.
    assert capabilities.orders_stopped(db, owner.producer_id)
    assert account(client, owner)["stopped_since"] == first.isoformat()
    if approves_before_the_run:
        late = first + timedelta(days=2)
        clock(late)
        assert choose(client, owner, "monthly").status_code == 200
        assert tracks(db) == [
            ("commission", FIRST_DAY, first, "owner"),
            ("monthly", late, None, "owner"),
        ]
        assert billing_track.end_notice(db, notice, owner.producer) is True
        assert not capabilities.orders_stopped(db, owner.producer_id)
        return
    assert billing_track.end_notice(db, notice, owner.producer) is False
    db.commit()
    assert state(db, owner) == "page_only"
    assert tracks(db) == [("commission", FIRST_DAY, first, "owner")]
    assert billing_track.approved_on(db, owner.producer_id, ends)
    assert not billing_track.approved_on(db, owner.producer_id, first)
    view = account(client, owner)
    assert (view["reduced_ended"], view["reduced_rate"]) == (True, False)
    assert view["offered"] == ["monthly", "yearly", "commission"]


def test_the_stopped_email_does_not_say_never_charged_after_the_reduced_months():
    _, never = billing_notice.build_stopped_email("א", FIRST_DAY, reduced_ended=False)
    assert "לא חייבנו אתכם" in never and "בלי עמלה" in never
    _, before = billing_notice.build_stopped_email("א", FIRST_DAY, reduced_ended=True)
    assert "לא קיבלנו מכם אישור" not in before
    assert "לא חייבנו אתכם" not in before and "בלי עמלה" not in before
    assert "עד 01.05.2027 עוד חלה העמלה המופחתת" in before
    assert "על הזמנות מ-02.05.2027 ואילך לא תחויבו" in before


@pytest.mark.parametrize("track", ["monthly", "yearly", "commission"])
def test_a_choice_starts_the_day_after_the_notice(
    client, db, admin, owner, notices_open, later_joiner, clock, track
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
    assert state(db, owner) == "active"
    assert tracks(db) == [(track, FIRST_DAY, None, "owner")]


def test_changing_the_choice_keeps_one_row_and_confirms_each_change(
    client, db, admin, owner, notices_open, later_joiner
):
    send(client, admin, owner)
    for track in ("monthly", "monthly", "commission"):
        assert choose(client, owner, track).status_code == 200
    assert tracks(db) == [("commission", FIRST_DAY, None, "owner")]
    assert len(queued(db, billing_notice.KIND_TRACK)) == 2


def test_an_approved_track_cannot_be_switched_outside_a_notice(
    client, db, admin, owner, notices_open, later_joiner, clock
):
    before = choose(client, owner, "commission")
    assert before.json()["detail"]["code"] == "billing_no_open_notice"
    send(client, admin, owner)
    choose(client, owner, "commission")
    clock(FIRST_DAY)  # the daily run has not passed yet
    after = choose(client, owner, "monthly")
    assert after.json()["detail"]["code"] == "billing_no_open_notice"
    assert tracks(db) == [("commission", FIRST_DAY, None, "owner")]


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
    assert len(queued(db, billing_notice.KIND_STOPPED)) == 1


def test_a_run_missed_for_days_still_starts_the_track_on_its_day(
    client, db, admin, owner, notices_open, clock
):
    send(client, admin, owner)
    choose(client, owner, "commission")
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
    assert "לשנות את הבחירה" in chosen[0]
    assert "עוד לא בחרתם" not in chosen[1]
    joiner = billing_notice.build_reminder_email("א", LAST_DAY, None, pl, joiner=True)
    assert "צריך רק לאשר את תנאי התשלום עד 01.05.2027" in joiner[1]
    done = billing_notice.build_reminder_email(
        "א", LAST_DAY, "commission", pl, joiner=True
    )
    assert "זה המסלול שאישרתם" in done[1]
    assert "לא נחייב אתכם בלי אישור" not in done[1]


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


def test_a_reminder_that_cannot_be_built_is_reported_and_stops_nothing(
    client, db, admin, owner, notices_open, later_joiner, clock, monkeypatch
):
    send(client, admin, owner)
    clock(date(2027, 4, 18))
    fault, reported = ValueError("a row nobody expected"), []

    def breaks(*_):
        raise fault

    monkeypatch.setattr(billing_notice, "_queue_reminder", breaks)
    monkeypatch.setattr(
        billing_notice,
        "capture_background_exception",
        lambda exc, task: reported.append((exc, task)),
    )
    assert billing_notice.send_notice_reminders(db) == 0
    assert reported == [(fault, "billing_notice.reminder")]


def test_between_midnight_and_the_daily_run_the_owner_reads_the_track_it_approved(
    client, admin, owner, notices_open, clock
):
    send(client, admin, owner)
    choose(client, owner, "commission")
    clock(FIRST_DAY)
    view = account(client, owner)
    assert view["choose_until"] is None and view["stopped_since"] is None
    assert view["track"] == "commission"
    assert view["track_starts_on"] == FIRST_DAY.isoformat()
    assert view["reduced_rate"] is True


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
    monkeypatch.setattr(settings, "rescue_bags_enabled", True, raising=False)
    words = billing_notice.track_words("commission", pl, joiner=False)
    assert "ו-2 ₪ על סל הפתעה שנאסף" in words
    _, body = billing_notice.build_notice_email("א", LAST_DAY, pl, joiner=False)
    assert "קבוצות רכישה, סלי הפתעה והרשמות" in body
    monkeypatch.setattr(settings, "rescue_bags_enabled", False, raising=False)
    _, body = billing_notice.build_notice_email("א", LAST_DAY, pl, joiner=False)
    assert "סלי הפתעה" not in body and "סל הפתעה" not in body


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


@pytest.mark.parametrize("joined_later", [True, False])
def test_the_dashboard_says_an_approval_waits_until_it_is_given(
    client, admin, owner, notices_open, clock, monkeypatch, joined_later
):
    if joined_later:
        monkeypatch.setattr(pricing, "LAUNCH_OVER_FROM", date(2020, 1, 1))
    assert attention(client, owner) is None
    send(client, admin, owner)
    assert attention(client, owner) == {
        "choose_until": "2027-05-01",
        "waiting": True,
        "stopped": False,
    }
    choose(client, owner, "commission")
    assert attention(client, owner)["waiting"] is False
    clock(FIRST_DAY)
    assert attention(client, owner) is None


def test_the_dashboard_says_paid_orders_stopped_until_the_approval(
    client, admin, owner, notices_open, later_joiner, clock
):
    send(client, admin, owner)
    clock(FIRST_DAY)
    assert attention(client, owner) == {
        "choose_until": None,
        "waiting": True,
        "stopped": True,
    }
    choose(client, owner, "commission")
    assert attention(client, owner) is None


def test_the_reduced_rate_is_shown_for_as_long_as_it_applies(
    client, db, admin, owner, notices_open, clock
):
    send(client, admin, owner)
    assert account(client, owner)["reduced_rate"] is True
    choose(client, owner, "commission")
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


# ---------- the end of the launch joiner's reduced months (§4 «early») ----------

JOINER_ENDS = date(2028, 5, 31)  # 60 days after 15/3 is 14/5; the month is finished


def charged_months(db, owner, count, last="paid"):
    """`count` reduced months were charged; the newest one has status `last`."""
    for index in range(count):
        month = date(2027 + (index + 2) // 12, (index + 2) % 12 + 1, 1)
        db.add(
            BillingStatement(
                producer_id=owner.producer_id,
                month=month,
                price_list_version=VERSION,
                bookings=1,
                value_agorot=100000,
                threshold_agorot=100000,
                subscription_fee_agorot=0,
                commission_agorot=3000,
                total_agorot=3000,
                uses_joiner_month=True,
                status=last if index == count - 1 else "paid",
                sent_at=datetime(2028, 1, 1, tzinfo=timezone.utc),
                dispute_until=date(2028, 1, 15),
            )
        )
    db.commit()


@pytest.fixture
def joiner(client, db, admin, owner, notices_open, clock, mail):
    """A launch joiner that is charged at the reduced rate, on 15/3/2028."""
    send(client, admin, owner)
    assert choose(client, owner, "commission").status_code == 200
    clock(FIRST_DAY)
    billing_notice.end_due_notices(db)
    mail["sent"].clear()
    clock(date(2028, 3, 15))
    return owner


def test_the_joiner_is_told_once_when_its_months_were_all_charged(db, joiner, mail):
    charged_months(db, joiner, 12)
    assert billing_notice.send_joiner_end_notices(db) == 1
    assert billing_notice.send_joiner_end_notices(db) == 0
    [(to, subject, body)] = mail["sent"]
    assert to == "owner@farm.co.il"
    assert "31.05.2028" in subject
    assert "מ-01.06.2028" in body and "12 חודשים" in body
    for track in ("מנוי חודשי", "מנוי שנתי", "בלי מנוי"):
        assert track in body
    # It goes on being charged: the notice does not change its state.
    assert state(db, joiner) == "active"


def test_the_reduced_months_of_another_business_are_not_counted(db, joiner, mail):
    other = make_user(db, email="other-joiner@farm.co.il", role="producer")
    other.producer_id = make_producer(db, name="עסק אחר").id
    db.commit()
    charged_months(db, other, 12)
    charged_months(db, joiner, 3)
    month = Month(2028, 3)
    producer = db.get(Producer, joiner.producer_id)
    assert billing_month._joiner_months_used(db, producer, month) == 3
    assert billing_notice.send_joiner_end_notices(db) == 0


@pytest.mark.parametrize(("count", "last"), [(11, "paid"), (12, "sent"), (12, "draft")])
def test_no_notice_before_the_twelfth_month_is_final(db, joiner, mail, count, last):
    charged_months(db, joiner, count, last)
    assert billing_notice.send_joiner_end_notices(db) == 0
    assert mail["sent"] == []


def test_no_notice_while_the_switch_is_off(db, joiner, mail, monkeypatch):
    charged_months(db, joiner, 12)
    monkeypatch.setattr(pricing, "BILLING_NOTICES_OPEN", False)
    assert billing_notice.send_joiner_end_notices(db) == 0


def test_a_notice_that_did_not_leave_is_tried_again(db, joiner, mail):
    charged_months(db, joiner, 12)
    mail["answer"] = "failed"
    assert billing_notice.send_joiner_end_notices(db) == 0
    assert db.query(BillingNotice).filter_by(kind="joiner_end").count() == 0
    mail["answer"] = "sent"
    assert billing_notice.send_joiner_end_notices(db) == 1


def test_with_no_choice_the_joiner_is_not_charged_after_the_reduced_months(
    client, db, joiner, clock
):
    charged_months(db, joiner, 12)
    billing_notice.send_joiner_end_notices(db)
    view = account(client, joiner)
    assert view["offered"] == ["monthly", "yearly", "commission"]
    assert view["choose_until"] == "2028-05-31"
    clock(JOINER_ENDS)
    assert billing_notice.end_due_notices(db) == 0
    clock(date(2028, 6, 1))
    assert billing_notice.end_due_notices(db) == 1
    assert billing_notice.end_due_notices(db) == 0
    assert tracks(db)[-1] == ("commission", FIRST_DAY, date(2028, 6, 1), "owner")
    assert state(db, joiner) == "page_only"
    [body] = queued(db, billing_notice.KIND_STOPPED)
    assert "עוד לא בחרתם איך להמשיך אחרי סוף ההנחה" in body


def test_the_joiners_choice_starts_when_the_reduced_rate_ends(
    client, db, joiner, clock
):
    charged_months(db, joiner, 12)
    billing_notice.send_joiner_end_notices(db)
    assert choose(client, joiner, "monthly").status_code == 200
    clock(date(2028, 6, 1))
    assert billing_notice.end_due_notices(db) == 0
    assert [t[:3] for t in tracks(db)] == [
        ("commission", FIRST_DAY, date(2028, 6, 1)),
        ("monthly", date(2028, 6, 1), None),
    ]


def test_the_dashboard_asks_the_joiner_to_choose_and_then_says_nothing(
    client, db, joiner
):
    charged_months(db, joiner, 12)
    billing_notice.send_joiner_end_notices(db)
    assert attention(client, joiner) == {
        "choose_until": "2028-05-31",
        "waiting": True,
        "stopped": False,
    }
    choose(client, joiner, "yearly")
    assert attention(client, joiner) is None


def test_a_business_that_owes_does_not_become_paid_up(db, joiner, clock):
    charged_months(db, joiner, 12)
    billing_notice.send_joiner_end_notices(db)
    db.get(BusinessBilling, joiner.producer_id).state = "unpaid"
    db.commit()
    clock(date(2028, 6, 1))
    assert billing_notice.end_due_notices(db) == 1
    assert state(db, joiner) == "unpaid"
    assert tracks(db)[-1][2] == date(2028, 6, 1)
    # It stays `unpaid`, so the next day must not end it, and write, again.
    clock(date(2028, 6, 2))
    assert billing_notice.end_due_notices(db) == 0


def test_a_business_that_owes_and_did_not_approve_stops_and_can_approve(
    client, db, joiner, clock, monkeypatch
):
    """The email says orders stopped and that approving opens them again."""
    charged_months(db, joiner, 12)
    billing_notice.send_joiner_end_notices(db)
    db.get(BusinessBilling, joiner.producer_id).state = "unpaid"
    db.commit()
    clock(date(2028, 6, 1))
    billing_notice.end_due_notices(db)
    monkeypatch.setattr(pricing, "BILLING_PHASE", "billing")
    assert capabilities.orders_stopped(db, joiner.producer_id) is True
    assert choose(client, joiner, "commission").status_code == 200
    assert capabilities.orders_stopped(db, joiner.producer_id) is False
    assert state(db, joiner) == "unpaid"  # approving does not pay the debt


def test_the_joiners_reminder_says_the_rate_ends_and_not_that_it_begins(
    db, joiner, clock
):
    charged_months(db, joiner, 12)
    billing_notice.send_joiner_end_notices(db)
    clock(date(2028, 5, 17))
    assert billing_notice.send_notice_reminders(db) == 1
    body = queued(db, billing_notice.KIND_REMINDER)[-1]
    assert "העמלה המופחתת שלכם נגמרת ב-31.05.2028" in body
    assert "מתחילה עמלה" not in body
    # «No commission until then» is for a business that was never charged.
    assert "בלי עמלה" not in body
    # The last day of the reduced rate is said once (Sapir, 26/12/2026).
    assert "עוד חלה העמלה המופחתת" not in body
