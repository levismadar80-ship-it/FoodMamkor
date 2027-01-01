"""MEH-3180 stage 5: a price change, told in writing before it applies.

Business terms §4 «change»: a new price list applies only price_change_notice_days
after written notice, and a yearly plan keeps the price it was bought at.
Each test is that promise, or a way to charge a business a price it was never
told about.
"""

from dataclasses import replace
from datetime import date, datetime, timedelta, timezone
from uuid import uuid4

import pytest

from app import pricing
from app.models.billing import BillableEvent, BusinessBilling
from app.models.billing_accounts import BillingNotice, BillingTrack
from app.routers import billing as billing_router
from app.services import (
    billing_ledger,
    billing_month,
    billing_notice,
    billing_price_change,
    billing_summary,
    billing_track,
)
from app.services.billing_summary import Month
from conftest import auth_header, make_producer, make_user

BASE = pricing.PRICE_LISTS[2]
NEW = replace(
    BASE,
    version=3,
    effective_from="2028-07-01",
    subscription_monthly_agorot=3900,
    subscription_yearly_agorot=39000,
    paid_booking_percent=4,
    subscriber_booking_percent=2,
    threshold_paid_bookings_agorot=150000,
)
BILLED_FROM = date(2027, 5, 1)
TODAY = date(2028, 4, 4)  # a Tuesday
STARTS = date(2028, 7, 1)
SHEKEL = 100


@pytest.fixture
def clock(monkeypatch):
    def set_to(day):
        at = datetime(day.year, day.month, day.day, 8, tzinfo=timezone.utc)
        monkeypatch.setattr(billing_price_change, "utc_now", lambda: at)
        monkeypatch.setattr(billing_notice, "utc_now", lambda: at)
        monkeypatch.setattr(billing_ledger, "utc_now", lambda: at)
        for module in (billing_notice, billing_track, billing_ledger, billing_router):
            monkeypatch.setattr(module, "israel_today", lambda: day)

    set_to(TODAY)
    return set_to


@pytest.fixture
def mail(monkeypatch):
    box = {"sent": [], "answer": "sent"}

    def fake(to, subject, body, **kwargs):
        box["sent"].append((to, subject, body))
        return box["answer"]

    monkeypatch.setattr(billing_notice, "send_email_result", fake)
    return box


@pytest.fixture
def announced(monkeypatch, clock, mail):
    """List 3 exists, is approved, and the notices are open."""
    monkeypatch.setitem(pricing.PRICE_LISTS, 3, NEW)
    monkeypatch.setattr(pricing, "PRICE_CHANGES_TO_ANNOUNCE", (3,))
    monkeypatch.setattr(pricing, "BILLING_NOTICES_OPEN", True)
    monkeypatch.setattr("app.config.settings.resend_webhook_secret", "whsec_x")
    monkeypatch.setattr(pricing, "CHARGING_FROM", date(2020, 1, 1))
    monkeypatch.setattr(pricing, "LAUNCH_OVER_FROM", date(2020, 1, 1))


def charged(  # noqa: PLR0913 — one business that pays
    db,
    name="משק הדגן",
    email="owner@farm.co.il",
    state="active",
    track="commission",
    starts_on=BILLED_FROM,
):
    producer = make_producer(db, name=name)
    producer.created_at = datetime(2026, 6, 1, tzinfo=timezone.utc)
    user = make_user(db, role="producer", email=email)
    user.producer_id = producer.id
    db.add(BusinessBilling(producer_id=producer.id, state=state))
    db.add(
        BillingNotice(
            producer_id=producer.id,
            kind="start",
            price_list_version=2,
            sent_at=datetime(2027, 3, 1, tzinfo=timezone.utc),
            ends_on=BILLED_FROM - timedelta(days=1),
        )
    )
    if track:
        db.add(
            BillingTrack(
                producer_id=producer.id,
                track=track,
                starts_on=starts_on,
                price_list_version=2,
                chosen_by="owner",
                chosen_at=datetime(2027, 3, 2, tzinfo=timezone.utc),
            )
        )
    db.commit()
    return user


@pytest.fixture
def owner(db):
    return charged(db)


def tell(db):
    return billing_price_change.send_price_change_notices(db)


def notice(db, owner):
    db.expire_all()
    return (
        db.query(BillingNotice)
        .filter_by(producer_id=owner.producer_id, kind="price_change")
        .one_or_none()
    )


def book(db, owner, shekels, day):
    """A counted booking, written by the ledger itself."""
    source = uuid4()
    billing_ledger._record(
        db,
        billing_ledger._Booking(
            producer_id=owner.producer_id,
            kind="product_order",
            source_id=source,
            quantity=1,
            base_amount_agorot=shekels * SHEKEL,
        ),
    )
    db.commit()
    return db.query(BillableEvent).filter_by(source_id=source).one()


def owes(db, owner, month):
    from app.models.models import Producer

    db.expire_all()
    return billing_month.compute(db, db.get(Producer, owner.producer_id), month)


# ---------- the switches ----------


def test_nothing_is_announced_as_shipped():
    assert pricing.PRICE_CHANGES_TO_ANNOUNCE == ()


@pytest.mark.parametrize(
    ("name", "value"),
    [("PRICE_CHANGES_TO_ANNOUNCE", ()), ("BILLING_NOTICES_OPEN", False)],
)
def test_no_email_leaves_before_both_approvals(  # noqa: PLR0913 — fixtures
    db, owner, announced, mail, monkeypatch, name, value
):
    monkeypatch.setattr(pricing, name, value)
    assert tell(db) == 0
    assert mail["sent"] == []


# ---------- a rise needs an approval that is not built ----------


@pytest.mark.parametrize(
    "dearer",
    [
        {"subscription_monthly_agorot": 5900},
        {"subscription_yearly_agorot": 59000},
        {"paid_booking_percent": 5.5},
        {"subscriber_booking_percent": 4},
        {"rescue_bag_fee_agorot": 300},
        {"subscriber_bag_fee_agorot": 200},
        {"threshold_paid_bookings_agorot": 40000},
    ],
)
def test_a_list_that_raises_a_price_is_never_sent(  # noqa: PLR0913 — fixtures
    db, owner, announced, mail, clock, monkeypatch, dearer
):
    """Business terms §4: a rise applies only to a business that approved it. Not
    told, the business goes on paying what it knows, whatever else got cheaper."""
    monkeypatch.setitem(pricing.PRICE_LISTS, 3, replace(NEW, **dearer))
    assert tell(db) == 0
    assert mail["sent"] == []
    clock(STARTS)
    assert book(db, owner, 1000, STARTS).fee_agorot == 5000


# ---------- the email ----------


def test_the_email_says_what_changes_and_when(db, owner, announced, mail):
    assert tell(db) == 1
    [(to, subject, body)] = mail["sent"]
    assert to == "owner@farm.co.il"
    assert "01.07.2028" in subject
    assert "עד 30.06.2028, כולל, נשארים המחירים של היום" in body
    for line in (
        "עמלה בלי מנוי: 4% במקום 5%",
        "עמלה עם מנוי: 2% במקום 3%",
        "מנוי חודשי: 39 ₪ במקום 49 ₪",
        "מנוי שנתי: 390 ₪ במקום 490 ₪",
        "1,500 ₪ במקום 500 ₪",
    ):
        assert line in body
    assert "עד כמה ימים מהסיכום" not in body  # it did not change
    assert "אתם בלי מנוי. העמלה שלכם תהיה 4% במקום 5%." in body


def test_the_email_goes_out_once(db, owner, announced, mail):
    assert [tell(db), tell(db)] == [1, 0]
    assert len(mail["sent"]) == 1
    row = notice(db, owner)
    assert (row.about, row.price_list_version) == ("3", 3)


def test_the_new_prices_apply_sixty_whole_days_after_the_email(
    db, owner, announced, clock
):
    late = date(2028, 5, 15)  # the list's own date is only 47 days away
    clock(late)
    tell(db)
    first = billing_track.first_day(notice(db, owner))
    assert first == date(2028, 8, 1)
    assert first - late > timedelta(days=60)


@pytest.mark.parametrize(
    ("sent", "starts"),
    [
        (date(2028, 5, 1), date(2028, 7, 1)),  # 60 whole days, then 1/7
        (date(2028, 5, 2), date(2028, 8, 1)),
        (date(2028, 10, 20), date(2029, 1, 1)),
    ],
)
def test_the_first_day_is_a_first_of_the_month(sent, starts):
    assert billing_price_change.first_day_of(NEW, sent) == starts


def test_an_email_that_did_not_leave_is_tried_again(db, owner, announced, mail):
    mail["answer"] = "failed"
    assert tell(db) == 0
    assert notice(db, owner) is None
    mail["answer"] = "sent"
    assert tell(db) == 1


def test_one_business_that_fails_does_not_stop_the_others(
    db, owner, announced, mail, monkeypatch
):
    charged(db, name="מחלבה", email="dairy@farm.co.il")
    real = billing_price_change._own_words

    def broken(db_, producer, *rest):
        if producer.name == "משק הדגן":
            raise RuntimeError("boom")
        return real(db_, producer, *rest)

    monkeypatch.setattr(billing_price_change, "_own_words", broken)
    assert tell(db) == 1
    assert [to for to, _, _ in mail["sent"]] == ["dairy@farm.co.il"]


def test_a_business_that_was_never_told_about_billing_is_not_told_now(
    db, announced, mail
):
    producer = make_producer(db, name="חדשה")
    user = make_user(db, role="producer", email="new@farm.co.il")
    user.producer_id = producer.id
    db.commit()
    assert tell(db) == 0
    assert mail["sent"] == []


def test_a_list_named_in_the_first_notice_is_not_told_again(db, owner, announced, mail):
    db.query(BillingNotice).update({"price_list_version": 3})
    db.commit()
    assert tell(db) == 0
    assert mail["sent"] == []


def test_a_list_that_changes_nothing_a_business_pays_sends_nothing(
    db, owner, announced, mail, monkeypatch
):
    same = replace(BASE, version=3, effective_from="2028-07-01", trial_days=30)
    monkeypatch.setitem(pricing.PRICE_LISTS, 3, same)
    assert tell(db) == 0
    assert mail["sent"] == []


def test_a_list_already_replaced_is_skipped(db, owner, announced, mail, monkeypatch):
    newer = replace(NEW, version=4, effective_from="2028-10-01", paid_booking_percent=3)
    monkeypatch.setitem(pricing.PRICE_LISTS, 4, newer)
    monkeypatch.setattr(pricing, "PRICE_CHANGES_TO_ANNOUNCE", (3, 4))
    monkeypatch.setattr(
        billing_price_change,
        "utc_now",
        lambda: datetime(2028, 10, 3, 8, tzinfo=timezone.utc),
    )
    assert tell(db) == 1
    assert "עמלה בלי מנוי: 3% במקום 5%" in mail["sent"][0][2]


@pytest.mark.parametrize(
    ("track", "words"),
    [
        ("monthly", "העמלה שלכם תהיה 2% במקום 3%. דמי המנוי יהיו 39 ₪ לחודש"),
        ("yearly", "עד 30.04.2029, כולל, לא משתנה דבר"),
    ],
)
def test_a_subscriber_reads_what_applies_to_its_plan(db, announced, mail, track, words):
    charged(db, track=track, starts_on=date(2028, 5, 1))
    tell(db)
    assert words in mail["sent"][0][2]


def test_a_launch_joiner_reads_that_the_reduced_rate_is_its_rate(
    db, owner, announced, mail, monkeypatch
):
    monkeypatch.setattr(pricing, "LAUNCH_OVER_FROM", None)
    tell(db)
    assert "העמלה שלכם תהיה 2% במקום 3%. דמי מנוי עדיין לא תשלמו" in mail["sent"][0][2]


def test_the_daily_run_sends_it(db, owner, announced, mail):
    billing_notice.run_billing_notice_job()
    assert notice(db, owner) is not None


# ---------- who pays by which list ----------


def test_a_booking_is_counted_by_the_list_the_business_was_told(
    db, owner, announced, clock
):
    tell(db)
    clock(STARTS - timedelta(days=1))
    before = book(db, owner, 1000, STARTS)
    clock(STARTS)
    after = book(db, owner, 1000, STARTS)
    assert (before.price_list_version, before.fee_agorot) == (2, 5000)
    assert (after.price_list_version, after.fee_agorot) == (3, 4000)


def test_a_business_that_was_not_told_keeps_its_prices(  # noqa: PLR0913 — fixtures
    client, db, owner, announced, clock, mail
):
    mail["answer"] = "failed"
    tell(db)
    clock(date(2028, 7, 10))
    row = book(db, owner, 1200, STARTS)
    assert (row.price_list_version, row.fee_agorot) == (2, 6000)
    # The new threshold (1,500 ₪) would have made this month free; 5% of the
    # 700 ₪ above today's 500 ₪ is 35 ₪.
    july = owes(db, owner, Month(2028, 7))
    assert (july.price_list_version, july.commission_agorot) == (2, 3500)
    seen = client.get("/producers/me/billing/account", headers=auth_header(owner))
    assert seen.json()["prices"]["paid_booking_percent"] == 5


def test_the_owner_sees_the_new_prices_from_their_first_day(
    client, db, owner, announced, clock
):
    tell(db)
    for day, percent in ((STARTS - timedelta(days=1), 5), (STARTS, 4)):
        clock(day)
        seen = client.get("/producers/me/billing/account", headers=auth_header(owner))
        assert seen.json()["prices"]["paid_booking_percent"] == percent


def test_a_monthly_plan_pays_the_new_fee_from_its_next_period(db, announced):
    monthly = charged(db, track="monthly", starts_on=date(2028, 1, 1))
    tell(db)
    assert owes(db, monthly, Month(2028, 6)).subscription_fee_agorot == 4900
    assert owes(db, monthly, Month(2028, 7)).subscription_fee_agorot == 3900


def test_a_yearly_plan_keeps_the_prices_it_was_bought_at(db, announced, clock):
    yearly = charged(db, track="yearly", starts_on=date(2028, 5, 1))
    tell(db)
    clock(date(2028, 7, 10))
    book(db, yearly, 1200, STARTS)
    july = owes(db, yearly, Month(2028, 7))
    # 3% above the old 500 ₪, not 2% above 1,500 ₪.
    assert (july.threshold_agorot, july.commission_agorot) == (50000, 2100)


def test_a_yearly_plan_is_charged_the_price_it_was_shown(db, announced):
    """Chosen on list 2, begun after list 3 was told: the price stays."""
    yearly = charged(db, track="yearly", starts_on=date(2028, 8, 1))
    tell(db)
    assert owes(db, yearly, Month(2028, 8)).subscription_fee_agorot == 49000


# ---------- found by the review: each was wrong before its fix ----------


def test_a_list_that_changes_nothing_does_not_hold_back_the_next_one(
    db, owner, announced, mail, monkeypatch
):
    same = replace(BASE, version=3, effective_from="2028-07-01", trial_days=30)
    cheaper = replace(NEW, version=4, effective_from="2028-10-01")
    monkeypatch.setitem(pricing.PRICE_LISTS, 3, same)
    monkeypatch.setitem(pricing.PRICE_LISTS, 4, cheaper)
    monkeypatch.setattr(pricing, "PRICE_CHANGES_TO_ANNOUNCE", (3, 4))
    assert tell(db) == 1
    assert "ב-01.10.2028" in mail["sent"][0][1]


def test_the_end_of_the_gift_does_not_stand_in_for_a_price_change(
    db, owner, announced, mail, clock, monkeypatch
):
    monkeypatch.setattr(pricing, "LAUNCH_OVER_FROM", None)
    monkeypatch.setattr(billing_notice, "_months_are_over", lambda *a: True)
    clock(date(2028, 5, 10))  # the reduced rate ends on 31/7, list 3 starts 1/7
    assert billing_notice.send_joiner_end_notices(db) == 1
    body = mail["sent"][0][2]
    assert "קיבלתם במתנה עמלה מופחתת של 3%" in body
    assert "4%" not in body and "2%" not in body
    assert tell(db) == 1  # the price change is still told, in its own email
    assert notice(db, owner).price_list_version == 3


def test_after_the_paid_year_the_screen_shows_the_prices_that_apply(
    client, db, announced, clock
):
    yearly = charged(db, track="yearly", starts_on=date(2028, 5, 1))
    tell(db)
    for day, percent in ((date(2029, 4, 30), 5), (date(2029, 5, 1), 4)):
        clock(day)
        seen = client.get("/producers/me/billing/account", headers=auth_header(yearly))
        assert seen.json()["prices"]["paid_booking_percent"] == percent


def test_the_month_is_judged_by_the_threshold_the_business_was_told(
    db, owner, announced, clock
):
    """1,200 ₪: over the old threshold, under the new one."""
    told = charged(db, name="מחלבה", email="dairy@farm.co.il")
    tell(db)
    db.query(BillingNotice).filter_by(
        producer_id=owner.producer_id, kind="price_change"
    ).delete()
    db.commit()
    clock(date(2028, 7, 10))
    for user in (owner, told):
        book(db, user, 1200, STARTS)
    july = Month(2028, 7)
    seen = {r["name"]: r for r in billing_summary.overview(db, july)["rows"]}
    assert seen["משק הדגן"]["over_threshold"] is True
    assert seen["מחלבה"]["over_threshold"] is False
    for user, over in ((owner, True), (told, False)):
        one = billing_summary.summarize(db, user.producer_id, july)
        assert one["over_threshold"] is over


def test_the_summary_email_gives_the_report_days_of_the_list_that_applies(
    db, owner, announced, clock, mail, monkeypatch
):
    """The new list gives 7 days to report; a business not told keeps 14."""
    monkeypatch.setitem(pricing.PRICE_LISTS, 3, replace(NEW, dispute_days=7))
    clock(date(2028, 7, 10))
    book(db, owner, 2000, STARTS)
    sent_at = datetime(2028, 8, 3, 8, tzinfo=timezone.utc)
    monkeypatch.setattr(billing_month, "utc_now", lambda: sent_at)
    monkeypatch.setattr(
        billing_month,
        "send_email_result",
        lambda to, subject, body, **kw: mail["sent"].append(body) or "sent",
    )
    from app.models.billing_accounts import BillingStatement

    row = BillingStatement(
        producer_id=owner.producer_id,
        producer_ref=owner.producer_id,
        month=STARTS,
        status="draft",
        price_list_version=2,
        bookings=0,
        value_agorot=0,
        threshold_agorot=0,
        commission_agorot=0,
        subscription_fee_agorot=0,
        total_agorot=0,
    )
    db.add(row)
    db.commit()
    assert billing_month._send_statement(db, row.id) is True
    assert row.dispute_until == date(2028, 8, 17)


def test_the_sixty_days_count_from_the_israeli_day(db, owner, announced, monkeypatch):
    """23:30 UTC on 1/5 is already 2/5 in Israel, one day too late for 1/7."""
    night = datetime(2028, 5, 1, 23, 30, tzinfo=timezone.utc)
    monkeypatch.setattr(billing_price_change, "utc_now", lambda: night)
    tell(db)
    assert billing_track.first_day(notice(db, owner)) == date(2028, 8, 1)


@pytest.mark.parametrize("chosen", [None, "yearly"])
def test_a_business_that_can_still_choose_is_not_told_its_plan(
    db, announced, mail, chosen
):
    ends = date(2028, 5, 31)
    user = charged(db, state="notice", track=chosen, starts_on=ends + timedelta(days=1))
    db.query(BillingNotice).filter_by(producer_id=user.producer_id).update(
        {"ends_on": ends}
    )
    db.commit()
    assert tell(db) == 1
    assert "אצלכם:" not in mail["sent"][0][2]
