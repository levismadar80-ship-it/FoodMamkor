"""MEH-3180 stage 4: the monthly summary, a reported booking, and the close.

Business terms §4 «dispute»: a summary before every charge, dispute_days to report a
booking that did not take place, and no charge for it until it is checked.
Each test is that promise, or a way to charge a business wrongly.
"""

from datetime import date, datetime, timedelta, timezone
from uuid import uuid4

import pytest

from app import pricing
from app.models.billing import BillableEvent, BusinessBilling
from app.models.billing_accounts import (
    BillingAdjustment,
    BillingNotice,
    BillingStatement,
    BillingTrack,
)
from app.models.email_outbox import EmailOutbox
from app.models.models import Producer
from app.services import billing_month, billing_report
from conftest import auth_header, make_producer, make_user

BILLED_FROM = date(2027, 3, 1)
SENT_ON = date(2027, 4, 1)  # a Thursday
LAST_DAY = date(2027, 4, 15)
VERSION = pricing.price_list_on(BILLED_FROM).version
SHEKEL = 100


@pytest.fixture
def clock(monkeypatch):
    def set_to(day):
        at = datetime(day.year, day.month, day.day, 8, tzinfo=timezone.utc)
        for module in (billing_month, billing_report):
            monkeypatch.setattr(module, "utc_now", lambda: at)
            monkeypatch.setattr(module, "israel_today", lambda: day)

    set_to(SENT_ON)
    return set_to


@pytest.fixture
def mail(monkeypatch):
    box = {"sent": [], "answer": "sent"}

    def fake(to, subject, body, **kwargs):
        box["sent"].append((to, subject, body))
        return box["answer"]

    monkeypatch.setattr(billing_month, "send_email_result", fake)
    return box


@pytest.fixture
def switched_on(monkeypatch, clock, mail):
    """The notices are open and everyone pays the full rate (5%)."""
    monkeypatch.setattr(pricing, "BILLING_NOTICES_OPEN", True)
    monkeypatch.setattr("app.config.settings.resend_webhook_secret", "whsec_x")
    monkeypatch.setattr(pricing, "LAUNCH_OVER_FROM", date(2020, 1, 1))
    monkeypatch.setattr(pricing, "CHARGING_FROM", date(2020, 1, 1))


def approve(db, producer_id, track, starts_on, ends_before=None):
    """The owner approved `track` from a day; what ran before it ends there."""
    db.query(BillingTrack).filter_by(
        producer_id=producer_id, starts_on=starts_on
    ).delete()
    db.query(BillingTrack).filter_by(producer_id=producer_id, ends_before=None).update(
        {"ends_before": starts_on}
    )
    db.add(
        BillingTrack(
            producer_id=producer_id,
            track=track,
            starts_on=starts_on,
            ends_before=ends_before,
            price_list_version=VERSION,
            chosen_by="owner",
        )
    )
    db.commit()


def billed(db, name="משק הדגן", email="owner@farm.co.il", state="active"):
    producer = make_producer(db, name=name)
    producer.created_at = datetime(2026, 6, 1, tzinfo=timezone.utc)
    user = make_user(db, role="producer", email=email)
    user.producer_id = producer.id
    db.add(BusinessBilling(producer_id=producer.id, state=state))
    db.add(
        BillingNotice(
            producer_id=producer.id,
            kind="start",
            price_list_version=VERSION,
            sent_at=datetime(2026, 12, 30, tzinfo=timezone.utc),
            ends_on=BILLED_FROM - timedelta(days=1),
        )
    )
    db.commit()
    if state in ("active", "unpaid"):
        approve(db, producer.id, "commission", BILLED_FROM)
    return user


@pytest.fixture
def owner(db):
    return billed(db)


@pytest.fixture
def admin(db):
    return make_user(db, role="admin", email="boss@mehamakor.co.il")


def book(db, owner, shekels, day=date(2027, 3, 10), status="counted", hour=9):
    base = shekels * SHEKEL
    row = BillableEvent(
        producer_id=owner.producer_id,
        producer_ref=owner.producer_id,
        kind="product_order",
        source_id=uuid4(),
        occurred_at=datetime(day.year, day.month, day.day, hour, tzinfo=timezone.utc),
        quantity=1,
        base_amount_agorot=base,
        fee_agorot=base * 5 // 100,
        price_list_version=VERSION,
        status=status,
        voided_at=datetime(2027, 3, 12, tzinfo=timezone.utc)
        if status == "voided"
        else None,
    )
    db.add(row)
    db.commit()
    return row


def run():
    billing_month.run_billing_month_job()


def statement(db, owner, month=BILLED_FROM):
    db.expire_all()
    return (
        db.query(BillingStatement)
        .filter_by(producer_id=owner.producer_id, month=month)
        .one_or_none()
    )


def report(client, owner, statement_id, event_id, reason="אף אחד לא הגיע לאסוף"):
    return client.post(
        f"/producers/me/billing/statements/{statement_id}/reports",
        json={"event_id": str(event_id), "reason": reason},
        headers=auth_header(owner),
    )


def answer(client, admin, report_id, accept, text="דיברנו עם הלקוח ובדקנו"):
    return client.post(
        f"/admin/billing/reports/{report_id}/answer",
        json={"accept": accept, "answer": text},
        headers=auth_header(admin),
    )


def code(response):
    return response.json()["detail"]["code"]


@pytest.fixture
def sent(db, owner, switched_on):
    """March: three bookings, 1,500 ₪, 50 ₪ on what is above 500 ₪, told on 1/4."""
    rows = [book(db, owner, s, hour=h) for h, s in ((8, 800), (9, 400), (10, 300))]
    run()
    return statement(db, owner), rows


# ---------- writing and sending ----------


def test_while_the_switch_is_off_nothing_is_written(db, owner, clock, mail):
    book(db, owner, 2000)
    run()
    assert statement(db, owner) is None
    assert mail["sent"] == []


def test_the_summary_is_emailed_before_anything_is_due(db, sent, mail):
    row, _ = sent
    assert (row.status, row.bookings, row.value_agorot) == ("sent", 3, 150000)
    assert (row.commission_agorot, row.total_agorot) == (5000, 5000)
    assert row.dispute_until == LAST_DAY
    assert (LAST_DAY - SENT_ON).days == pricing.price_list_on(SENT_ON).dispute_days
    [(to, subject, body)] = mail["sent"]
    assert to == "owner@farm.co.il"
    assert "מרץ 2027" in subject and "50 ₪" in subject
    assert "עוד לא חויבתם" in body
    assert "15.04.2027, כולל" in body
    assert "הסיכום הזה הוא לא קבלה. קבלה תישלח אחרי התשלום." in body


def test_running_again_sends_nothing_more(db, sent, mail):
    run()
    assert len(mail["sent"]) == 1
    assert db.query(BillingStatement).count() == 1


def test_a_month_under_the_threshold_is_closed_with_no_email(
    db, owner, switched_on, mail
):
    book(db, owner, 499)
    run()
    row = statement(db, owner)
    assert (row.status, row.total_agorot, row.sent_at) == ("nothing_due", 0, None)
    assert mail["sent"] == []


def test_a_summary_that_did_not_leave_starts_no_clock_and_is_tried_again(
    db, owner, switched_on, mail, clock
):
    book(db, owner, 2000)
    mail["answer"] = "failed"
    run()
    row = statement(db, owner)
    assert (row.status, row.sent_at, row.dispute_until) == ("draft", None, None)
    mail["answer"] = "sent"
    clock(date(2027, 4, 4))
    run()
    row = statement(db, owner)
    assert (row.status, row.dispute_until) == ("sent", date(2027, 4, 18))


def test_a_draft_counts_again_before_it_is_told(db, owner, switched_on, mail):
    kept, dropped = book(db, owner, 2000), book(db, owner, 1000)
    mail["answer"] = "failed"
    run()
    dropped.status, dropped.voided_at = "voided", datetime.now(timezone.utc)
    db.commit()
    mail["answer"] = "sent"
    run()
    assert kept.fee_agorot == 10000
    assert statement(db, owner).total_agorot == 7500  # 5% of 1,500 ₪


def test_with_no_verified_owner_nothing_becomes_due(db, owner, switched_on, clock):
    owner.email_verified = False
    db.commit()
    book(db, owner, 2000)
    run()
    clock(date(2027, 6, 1))
    run()
    assert statement(db, owner).status == "draft"


@pytest.mark.parametrize("state", ["launch", "notice", "page_only"])
def test_a_business_that_is_not_billed_gets_no_summary(db, switched_on, mail, state):
    owner = billed(db, state=state)
    book(db, owner, 2000)
    run()
    assert db.query(BillingStatement).count() == 0


def test_a_test_business_never_gets_a_summary(db, owner, switched_on, mail):
    db.get(Producer, owner.producer_id).is_test = True
    db.commit()
    book(db, owner, 2000)
    run()
    assert db.query(BillingStatement).count() == 0
    assert mail["sent"] == []


def test_days_with_no_approved_track_are_in_no_sum(client, db, owner, switched_on):
    """§4 «nochoice»: approved until 10/3 and again from 20/3. What was counted
    in between carries no commission, and does not help reach the threshold."""
    approve(db, owner.producer_id, "commission", BILLED_FROM, date(2027, 3, 10))
    approve(db, owner.producer_id, "commission", date(2027, 3, 20))
    book(db, owner, 700, date(2027, 3, 9))
    between = book(db, owner, 5000, date(2027, 3, 10))
    book(db, owner, 400, date(2027, 3, 20))
    run()
    row = statement(db, owner)
    assert (row.bookings, row.value_agorot) == (2, 1100 * SHEKEL)
    assert row.commission_agorot == 3000  # 5% of the 600 ₪ above 500 ₪
    detail = client.get(
        f"/producers/me/billing/statements/{row.id}", headers=auth_header(owner)
    ).json()
    assert [r["value_agorot"] for r in detail["rows"]] == [70000, 40000]
    refused = report(client, owner, row.id, between.id)
    assert code(refused) == "billing_report_no_booking"


def test_an_unapproved_booking_does_not_take_a_month_over_the_threshold(
    db, owner, switched_on, mail
):
    approve(db, owner.producer_id, "commission", BILLED_FROM, date(2027, 3, 10))
    book(db, owner, 499, date(2027, 3, 9))
    book(db, owner, 5000, date(2027, 3, 11))
    run()
    assert statement(db, owner).status == "nothing_due"
    assert mail["sent"] == []


def test_a_business_that_stopped_gets_the_summary_of_its_approved_days_only(
    db, owner, switched_on, clock
):
    """Its track ended on 1/4 with no approval: March is summed up, April not."""
    approve(db, owner.producer_id, "commission", BILLED_FROM, date(2027, 4, 1))
    db.get(BusinessBilling, owner.producer_id).state = "page_only"
    db.commit()
    book(db, owner, 2000)
    book(db, owner, 3000, date(2027, 4, 10))
    clock(date(2027, 5, 3))
    run()
    months = [m for (m,) in db.query(BillingStatement.month)]
    assert months == [BILLED_FROM]
    assert statement(db, owner).total_agorot == 7500


def test_missed_months_are_all_written_and_the_running_one_is_not(
    db, owner, switched_on, clock
):
    book(db, owner, 2000, date(2027, 3, 10))
    book(db, owner, 3000, date(2027, 4, 10))
    book(db, owner, 4000, date(2027, 5, 2))
    clock(date(2027, 5, 3))
    run()
    months = [m for (m,) in db.query(BillingStatement.month).order_by("month")]
    assert months == [date(2027, 3, 1), date(2027, 4, 1)]


def test_nothing_goes_out_on_shabbat(db, owner, switched_on, clock, mail):
    book(db, owner, 2000)
    clock(date(2027, 4, 3))
    run()
    assert mail["sent"] == []


def test_one_business_that_fails_does_not_stop_the_next(db, owner, switched_on, mail):
    # Two subscriptions that overlap are refused, not guessed.
    db.query(BillingTrack).delete()
    for plan, start in (("yearly", date(2027, 3, 1)), ("monthly", date(2027, 3, 5))):
        db.add(
            BillingTrack(
                producer_id=owner.producer_id,
                track=plan,
                starts_on=start,
                ends_before=date(2028, 1, 1) if plan == "yearly" else None,
                price_list_version=VERSION,
                chosen_by="owner",
            )
        )
    db.commit()
    other = billed(db, name="המאפייה", email="bakery@farm.co.il")
    book(db, owner, 2000)
    book(db, other, 2000)
    run()
    assert statement(db, owner) is None
    assert statement(db, other).status == "sent"


def test_a_subscription_month_is_charged_the_fee_and_the_lower_rate(
    db, owner, switched_on, mail
):
    approve(db, owner.producer_id, "monthly", BILLED_FROM)
    book(db, owner, 2000)
    run()
    row = statement(db, owner)
    assert (row.commission_agorot, row.subscription_fee_agorot) == (4500, 4900)
    assert "דמי מנוי: 49 ₪" in mail["sent"][0][2]


def test_a_fee_with_no_booking_offers_no_report(db, owner, switched_on, mail):
    approve(db, owner.producer_id, "monthly", BILLED_FROM)
    run()
    [(_, _, body)] = mail["sent"]
    assert "סך הכול לתשלום: 49 ₪" in body
    assert "לדווח" not in body


# ---------- the launch joiner's reduced months ----------


def test_the_reduced_rate_does_not_end_without_a_notice(
    db, owner, switched_on, monkeypatch
):
    monkeypatch.setattr(pricing, "LAUNCH_OVER_FROM", None)
    for index in range(12):
        db.add(
            BillingStatement(
                producer_id=owner.producer_id,
                month=date(2026, index + 1, 1),
                price_list_version=1,
                bookings=1,
                value_agorot=200000,
                threshold_agorot=100000,
                commission_agorot=6000,
                subscription_fee_agorot=0,
                total_agorot=6000,
                uses_joiner_month=True,
                status="paid",
                sent_at=datetime(2027, 1, 1, tzinfo=timezone.utc),
                dispute_until=date(2027, 1, 15),
            )
        )
    book(db, owner, 2000)
    run()
    assert statement(db, owner).commission_agorot == 4500  # 3%
    db.add(
        BillingNotice(
            producer_id=owner.producer_id,
            kind="joiner_end",
            price_list_version=VERSION,
            sent_at=datetime(2027, 1, 20, tzinfo=timezone.utc),
            ends_on=date(2027, 3, 31),
        )
    )
    db.commit()
    producer = db.get(Producer, owner.producer_id)
    book(db, owner, 2000, date(2027, 4, 10))
    april = billing_month.compute(db, producer, billing_month.Month(2027, 4))
    assert april.commission_agorot == 7500  # 5%
    # Reduced months lowered to nothing afterwards do not bring the rate
    # back: that would refuse the subscription chosen in the notice, and no
    # summary would be written again.
    db.query(BillingStatement).filter(
        BillingStatement.month >= date(2026, 12, 1)
    ).update({"uses_joiner_month": False})
    approve(db, owner.producer_id, "monthly", date(2027, 4, 1))
    april = billing_month.compute(db, producer, billing_month.Month(2027, 4))
    assert (april.commission_agorot, april.subscription_fee_agorot) == (4500, 4900)


# ---------- what the owner sees ----------


def test_the_owner_sees_the_bookings_and_nothing_personal(client, owner, sent):
    row, rows = sent
    [listed] = client.get(
        "/producers/me/billing/statements", headers=auth_header(owner)
    ).json()
    assert (listed["month"], listed["total_agorot"]) == ("2027-03", 5000)
    detail = client.get(
        f"/producers/me/billing/statements/{row.id}", headers=auth_header(owner)
    ).json()
    # The first 500 ₪ of the month are free, so the first booking pays on 300 ₪.
    assert {r["value_agorot"]: r["commission_agorot"] for r in detail["rows"]} == {
        80000: 1500,
        40000: 2000,
        30000: 1500,
    }
    assert set(detail["rows"][0]) == {
        "id",
        "kind",
        "name",
        "counted_at",
        "quantity",
        "value_agorot",
        "commission_agorot",
        "cancelled",
        "report",
    }
    assert len(detail["rows"]) == len(rows)


def test_a_booking_cancelled_before_the_summary_is_not_in_it(
    client, db, owner, switched_on
):
    book(db, owner, 2000)
    book(db, owner, 500, status="voided")
    run()
    detail = client.get(
        f"/producers/me/billing/statements/{statement(db, owner).id}",
        headers=auth_header(owner),
    ).json()
    assert [r["value_agorot"] for r in detail["rows"]] == [200000]


def test_a_draft_is_not_shown_to_the_owner(client, db, owner, switched_on, mail):
    book(db, owner, 2000)
    mail["answer"] = "failed"
    run()
    row = statement(db, owner)
    headers = auth_header(owner)
    assert client.get("/producers/me/billing/statements", headers=headers).json() == []
    url = f"/producers/me/billing/statements/{row.id}"
    assert client.get(url, headers=headers).status_code == 404


def test_another_business_cannot_read_or_report(client, db, sent):
    row, rows = sent
    other = billed(db, name="שכן", email="other@farm.co.il")
    url = f"/producers/me/billing/statements/{row.id}"
    assert client.get(url, headers=auth_header(other)).status_code == 404
    assert report(client, other, row.id, rows[0].id).status_code == 404
    assert db.query(BillingAdjustment).count() == 0


# ---------- reporting ----------


def test_a_reported_booking_holds_the_charge_until_it_is_answered(
    client, db, admin, owner, sent, clock
):
    row, rows = sent
    clock(LAST_DAY)  # the last day counts
    response = report(client, owner, row.id, rows[0].id)
    assert response.status_code == 200, response.text
    assert response.json()["open_reports"] == 1
    clock(date(2027, 5, 2))
    run()
    assert statement(db, owner).status == "sent"
    [waiting] = client.get(
        "/admin/billing/statements?month=2027-03", headers=auth_header(admin)
    ).json()["reports"]
    assert answer(client, admin, waiting["id"], accept=False).status_code == 204
    run()
    row = statement(db, owner)
    assert (row.status, row.total_agorot) == ("due", 5000)


def test_the_day_after_the_last_day_is_too_late(client, db, owner, sent, clock):
    row, rows = sent
    clock(LAST_DAY + timedelta(days=1))
    assert code(report(client, owner, row.id, rows[0].id)) == "billing_report_closed"


def test_a_booking_is_reported_once(client, owner, sent):
    row, rows = sent
    assert report(client, owner, row.id, rows[0].id).status_code == 200
    again = report(client, owner, row.id, rows[0].id)
    assert code(again) == "billing_report_already_sent"


def test_only_a_booking_of_that_summary_can_be_reported(client, db, owner, sent):
    row, _ = sent
    later = book(db, owner, 100, date(2027, 4, 1))
    other = billed(db, name="שכן", email="other@farm.co.il")
    theirs = book(db, other, 100)
    for event in (later, theirs):
        refused = report(client, owner, row.id, event.id)
        assert code(refused) == "billing_report_no_booking"


def test_a_report_needs_words(client, owner, sent):
    row, rows = sent
    assert report(client, owner, row.id, rows[0].id, reason=" .. ").status_code == 422


def test_words_with_a_nul_byte_are_refused(client, owner, sent):
    summary, rows = sent
    r = report(client, owner, summary.id, rows[2].id, reason="אף אחד לא הגיע\x00")
    assert r.status_code == 422, r.text
    assert "reason" in r.text


@pytest.mark.parametrize("by", ["owner", "admin"])
def test_deleting_the_business_keeps_the_record_without_the_words(
    client, db, admin, owner, sent, by
):
    summary, rows = sent
    report(client, owner, summary.id, rows[2].id, reason="דנה 050-0000000 לא באה")
    row = db.query(BillingAdjustment).one()
    assert answer(client, admin, row.id, True, "דיברנו עם דנה").status_code == 204
    db.refresh(row)
    amount, producer_id = row.amount_agorot, owner.producer_id
    if by == "owner":
        r = client.post(
            "/auth/me/delete",
            json={"password": "Zx7Yp9Mq2Lr4"},
            headers=auth_header(owner),
        )
    else:
        r = client.delete(f"/admin/producers/{producer_id}", headers=auth_header(admin))
    assert r.status_code < 300, r.text
    db.expire_all()
    kept = db.query(BillingAdjustment).one()
    assert (kept.producer_ref, kept.amount_agorot) == (producer_id, amount)
    assert kept.reason == kept.answer == billing_report.WORDS_DELETED


def test_the_admin_hears_about_a_report(client, db, owner, sent, monkeypatch):
    from app.config import settings

    monkeypatch.setattr(settings, "admin_email", "boss@mehamakor.co.il")
    row, rows = sent
    report(client, owner, row.id, rows[0].id)
    [line] = db.query(EmailOutbox).filter(EmailOutbox.kind == "admin_digest")
    assert "משק הדגן" in line.body


# ---------- the answer ----------


def test_an_accepted_report_takes_the_booking_off(client, db, admin, owner, sent):
    row, rows = sent
    report(client, owner, row.id, rows[2].id)  # 300 ₪: the month stays over
    waiting = db.query(BillingAdjustment).one()
    assert answer(client, admin, waiting.id, accept=True).status_code == 204
    row = statement(db, owner)
    assert (row.adjustment_agorot, row.total_agorot) == (-1500, 3500)
    assert db.get(BillableEvent, rows[2].id).status == "voided"
    [email] = db.query(EmailOutbox).filter(EmailOutbox.kind == "billing_report_answer")
    assert "הורדנו את ההזמנה מהסכום לתשלום" in email.body and "35 ₪" in email.body


def test_a_report_that_brings_the_month_under_the_threshold_clears_it(
    client, db, admin, owner, sent, clock
):
    row, rows = sent
    for booking in rows[:2]:  # 1,200 ₪ off, 300 ₪ left
        report(client, owner, row.id, booking.id)
    for waiting in db.query(BillingAdjustment).all():
        answer(client, admin, waiting.id, accept=True)
    assert statement(db, owner).total_agorot == 0
    # The bookings that stayed owe nothing either, and cannot be reported.
    detail = client.get(
        f"/producers/me/billing/statements/{row.id}", headers=auth_header(owner)
    ).json()
    assert [r["commission_agorot"] for r in detail["rows"]] == [0]
    assert detail["can_report"] is False
    clock(LAST_DAY + timedelta(days=3))
    run()
    assert statement(db, owner).status == "nothing_due"


def test_a_report_is_answered_once(client, db, admin, owner, sent):
    row, rows = sent
    report(client, owner, row.id, rows[2].id)
    waiting = db.query(BillingAdjustment).one().id
    answer(client, admin, waiting, accept=True)
    again = answer(client, admin, waiting, accept=True)
    assert code(again) == "billing_report_already_answered"
    assert statement(db, owner).total_agorot == 3500


def test_only_an_admin_answers_or_lowers(client, db, owner, sent):
    row, rows = sent
    report(client, owner, row.id, rows[2].id)
    waiting = db.query(BillingAdjustment).one().id
    assert answer(client, owner, waiting, accept=True).status_code == 403
    assert lower(client, owner, row.id, 500, 5000).status_code == 403
    page = client.get("/admin/billing/statements", headers=auth_header(owner))
    assert page.status_code == 403


# ---------- lowering, and the close ----------


def lower(client, who, statement_id, amount, seen):
    return client.post(
        f"/admin/billing/statements/{statement_id}/lower",
        json={
            "amount_agorot": amount,
            "reason": "טעות שלנו בחישוב",
            "seen_total_agorot": seen,
        },
        headers=auth_header(who),
    )


def test_the_admin_can_only_lower_and_a_second_press_does_nothing(
    client, db, admin, owner, sent
):
    row, _ = sent
    assert lower(client, admin, row.id, -500, 5000).status_code == 422
    assert code(lower(client, admin, row.id, 5100, 5000)) == "billing_lower_too_much"
    assert lower(client, admin, row.id, 500, 5000).status_code == 204
    assert code(lower(client, admin, row.id, 500, 5000)) == "billing_statement_changed"
    assert statement(db, owner).total_agorot == 4500


def test_a_closed_summary_can_still_be_lowered_before_it_is_paid(
    client, db, admin, owner, sent, clock
):
    row, _ = sent
    clock(LAST_DAY + timedelta(days=3))
    run()
    assert statement(db, owner).status == "due"
    assert lower(client, admin, row.id, 500, 5000).status_code == 204
    assert (statement(db, owner).status, statement(db, owner).total_agorot) == (
        "due",
        4500,
    )
    assert lower(client, admin, row.id, 4500, 4500).status_code == 204
    assert statement(db, owner).status == "nothing_due"
    assert code(lower(client, admin, row.id, 1, 0)) == "billing_statement_closed"


def test_a_business_flagged_as_a_test_after_its_summary_owes_nothing_more(
    db, owner, sent, clock
):
    db.get(Producer, owner.producer_id).is_test = True
    db.commit()
    clock(LAST_DAY + timedelta(days=3))
    run()
    assert statement(db, owner).status == "sent"


def test_a_run_that_crashes_is_not_reported_as_done(switched_on, monkeypatch):
    def broken(db):
        raise RuntimeError("no database")

    monkeypatch.setattr(billing_month, "write_statements", broken)
    with pytest.raises(RuntimeError):
        run()


def test_a_booking_cancelled_after_the_summary_is_not_charged(
    client, db, admin, owner, sent, clock
):
    row, rows = sent
    report(client, owner, row.id, rows[2].id)
    answer(client, admin, db.query(BillingAdjustment).one().id, accept=True)
    rows[0].status, rows[0].voided_at = "voided", datetime.now(timezone.utc)
    db.commit()
    # 400 ₪ are left: under the threshold, so nothing is due.
    clock(LAST_DAY + timedelta(days=3))
    run()
    row = statement(db, owner)
    assert (row.status, row.total_agorot) == ("nothing_due", 0)


def test_a_reported_booking_is_not_taken_off_twice_at_the_close(
    client, db, admin, owner, switched_on, clock
):
    rows = [book(db, owner, s) for s in (3000, 400, 300)]
    run()
    report(client, owner, statement(db, owner).id, rows[2].id)
    answer(client, admin, db.query(BillingAdjustment).one().id, accept=True)
    rows[1].status, rows[1].voided_at = "voided", datetime.now(timezone.utc)
    db.commit()
    clock(LAST_DAY + timedelta(days=3))
    run()
    assert statement(db, owner).total_agorot == 12500  # 5% of 2,500 ₪


def test_closing_never_raises_what_the_business_was_told(db, owner, sent, clock):
    book(db, owner, 5000)
    clock(LAST_DAY + timedelta(days=3))
    run()
    row = statement(db, owner)
    assert (row.status, row.total_agorot) == ("due", 5000)


def test_a_paid_summary_does_not_change(client, db, admin, owner, sent, clock):
    row, rows = sent
    clock(LAST_DAY + timedelta(days=3))
    run()
    statement(db, owner).status = "paid"
    db.commit()
    refused = lower(client, admin, row.id, 500, 5000)
    assert code(refused) == "billing_statement_closed"


def test_the_last_day_itself_does_not_close(db, owner, sent, clock):
    clock(LAST_DAY)
    run()
    assert statement(db, owner).status == "sent"


# ---------- the day the charging begins ----------


def test_nothing_is_counted_before_the_charging_began_for_everyone(
    db, owner, switched_on, mail, monkeypatch
):
    """The notice ran out on 28/2 and the owner approved, but the phase did not
    move: the site still says that nothing is charged."""
    monkeypatch.setattr(pricing, "CHARGING_FROM", None)
    book(db, owner, 1500)
    run()
    assert (statement(db, owner), mail["sent"]) == (None, [])


def test_the_first_month_counts_from_the_day_the_charging_began(
    db, owner, switched_on, monkeypatch
):
    monkeypatch.setattr(pricing, "CHARGING_FROM", date(2027, 3, 15))
    book(db, owner, 1500, day=date(2027, 3, 14))
    book(db, owner, 1500, day=date(2027, 3, 15))
    run()
    assert statement(db, owner).total_agorot == 5000


def test_the_phase_and_its_first_day_move_together():
    assert (pricing.CHARGING_FROM is not None) == pricing.billing_is_on()
