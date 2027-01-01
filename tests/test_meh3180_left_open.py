"""MEH-3180: the holes left after the six: a page with an account is not
merged away, a deleted page's last summary that came back is sent again, receipt
details go when their years are over, and one rule says who is a launch joiner.
"""

from datetime import date, datetime, timedelta, timezone

import pytest

from app import pricing
from app.models.billing import BillableEvent
from app.models.billing_accounts import (
    BillingLastLetter,
    BillingNotice,
    BillingReceipt,
    BillingReceiptDetails,
    BillingStatement,
)
from app.models.billing_payments import BillingAccountEntry
from app.models.email_events import EmailEvent
from app.models.models import Producer
from app.services import (
    billing_account,
    billing_closing,
    billing_mail,
    billing_month,
    billing_receipt_details,
    billing_summary,
    retention_purge,
)
from app.services.billing_summary import Month
from conftest import auth_header
from test_meh3180_closing import (  # noqa: F401 — fixtures
    delete_page,
    leave,
    mid_april,
    rows_of,
)
from test_meh3180_monthly_summary import (  # noqa: F401 — fixtures
    BILLED_FROM,
    admin,
    approve,
    billed,
    book,
    clock,
    mail,
    owner,
    run,
    switched_on,
)
from test_meh3180_running_account import days  # noqa: F401

# ---------- two owned pages become one ----------


def owed(db, ref):
    """The summaries with something to pay; the running month has nothing."""
    return [row for row in rows_of(db, ref) if row[2]]


def merge(client, admin, keep, other):  # noqa: F811
    return client.post(
        f"/admin/producers/{keep}/merge-owned",
        json={"other_producer_id": str(other)},
        headers=auth_header(admin),
    )


@pytest.fixture
def two_pages(db, owner, mid_april):  # noqa: F811
    """`owner`'s page is the one that would go; the other one stays."""
    stays = billed(db, name="משק הדגן ירושלים", email="stays@farm.co.il")
    ids = owner.producer_id, stays.producer_id
    db.query(Producer).filter(Producer.id.in_(ids)).update(
        {"phone": "0527654321"}, synchronize_session=False
    )
    # Only a page that is not public now is merged away.
    db.get(Producer, owner.producer_id).status = "pending"
    db.commit()
    return stays


@pytest.mark.parametrize("had", ["counted", "voided", "entry", "monthly"])
def test_a_page_with_an_account_is_not_merged_away(
    client,
    db,
    admin,  # noqa: F811
    owner,  # noqa: F811
    two_pages,
    had,
):
    """Its owner would be unlinked first, and nobody told what it owes."""
    if had == "monthly":
        approve(db, owner.producer_id, "monthly", date(2027, 3, 1))
    elif had == "entry":
        db.add(
            BillingAccountEntry(
                producer_id=owner.producer_id,
                producer_ref=owner.producer_id,
                kind="credit",
                source="by-hand",
                amount_agorot=-100,
                happened_on=date(2027, 3, 1),
            )
        )
    else:
        book(db, owner, 1500, day=date(2027, 3, 10))
        db.query(BillableEvent).update({"status": had})
    db.commit()
    refused = merge(client, admin, two_pages.producer_id, owner.producer_id)
    assert refused.status_code == 409, refused.text
    assert refused.json()["detail"]["code"] == "merge_other_was_live"
    assert db.get(Producer, owner.producer_id) is not None


def test_a_page_with_no_account_is_still_merged(
    client,
    db,
    admin,  # noqa: F811
    owner,  # noqa: F811
    two_pages,
):
    gone, stays = owner.producer_id, two_pages.producer_id
    book(db, two_pages, 1500, day=date(2027, 3, 10))  # the page that stays may
    done = merge(client, admin, stays, gone)
    assert done.status_code == 200, done.text
    run()
    assert owed(db, stays) == [(BILLED_FROM, "sent", 5000)]


# ---------- a deleted page's last summary that came back ----------


@pytest.fixture
def last(client, db, admin, owner, mid_april, mail, monkeypatch):  # noqa: F811
    """A page that was deleted, and its last summary on its way."""
    sent = []

    def again(to, subject, body, **kwargs):
        sent.append((to, body))
        return mail["answer"]

    monkeypatch.setattr(billing_closing, "send_email_result", again)
    ref = owner.producer_id
    book(db, owner, 1500, day=date(2027, 3, 10))
    delete_page(client, admin, ref)
    return ref, sent


def came_back(db, on):
    """The mail service reports the newest summary as not arrived."""
    [row] = db.query(BillingStatement).filter(BillingStatement.total_agorot > 0)
    row.resend_email_id = f"last-{row.bounces}"
    at = datetime(on.year, on.month, on.day, 9, tzinfo=timezone.utc)
    db.add(
        EmailEvent(
            resend_email_id=row.resend_email_id,
            svix_id=f"svix-{row.bounces}",
            event_type="email.bounced",
            created_at=at,
        )
    )
    db.commit()


@pytest.fixture
def on_day(mid_april, monkeypatch):  # noqa: F811
    def set_to(day):
        mid_april(day)
        at = datetime(day.year, day.month, day.day, 10, tzinfo=timezone.utc)
        monkeypatch.setattr(billing_mail, "utc_now", lambda: at)
        monkeypatch.setattr(billing_mail, "israel_today", lambda: day)

    return set_to


def test_a_last_summary_that_came_back_is_sent_again_and_its_days_start_over(
    db, last, on_day
):
    ref, sent = last
    came_back(db, date(2027, 4, 11))
    on_day(date(2027, 4, 13))
    run()
    assert owed(db, ref) == [(BILLED_FROM, "draft", 5000)]
    assert sent == []  # a week first, like any other
    on_day(date(2027, 4, 19))
    run()
    assert [to for to, _ in sent] == ["owner@farm.co.il"]
    assert "שלום משק הדגן" in sent[0][1]
    assert "/producer/dashboard" not in sent[0][1]
    on_day(date(2027, 4, 27))
    run()  # the old last day passed, the new one did not
    assert owed(db, ref) == [(BILLED_FROM, "sent", 5000)]
    on_day(date(2027, 5, 5))
    run()
    assert owed(db, ref) == [(BILLED_FROM, "due", 5000)]
    assert len(sent) == 1


def nightly(db, now):
    """The clean-up as the server runs it."""
    return retention_purge.run_purge(db, now=now, today=now.date())


def test_a_last_summary_that_never_arrives_is_given_up_on_and_never_charged(
    db, last, on_day, caplog
):
    ref, sent = last
    details(db, None, (2027, 4, 10), ref=ref)
    for day in (date(2027, 4, 11), date(2027, 4, 19), date(2027, 5, 4)):
        came_back(db, day)
        on_day(day + timedelta(days=1))
        run()
        on_day(day + timedelta(days=15))
        run()
    assert len(sent) == 2  # and the first one: three tries
    with caplog.at_level("ERROR"):
        nightly(db, datetime(2027, 5, 21, tzinfo=timezone.utc))
        nightly(db, datetime(2027, 5, 22, tzinfo=timezone.utc))
    assert db.query(BillingLastLetter).count() == 0
    # Said once, with the sum; and with no payment to come, no details either.
    assert [r.message for r in caplog.records if "gave up" in r.message] == [
        f"[BILLING-LAST] gave up on {db.query(BillingStatement.id).filter_by(producer_ref=ref, total_agorot=5000).scalar()}: 5000 agorot are never charged"
    ]
    assert db.query(BillingReceiptDetails).count() == 0
    on_day(date(2027, 9, 1))
    run()
    assert len(sent) == 2
    assert owed(db, ref) == [(BILLED_FROM, "draft", 5000)]
    assert billing_account.balance(db, ref) == 0


def test_a_summary_sent_before_the_delete_that_comes_back_is_sent_again(
    client,
    db,
    admin,  # noqa: F811
    owner,  # noqa: F811
    on_day,
    monkeypatch,
):
    sent = []
    monkeypatch.setattr(
        billing_closing,
        "send_email_result",
        lambda to, *a, **k: sent.append(to) or "sent",
    )
    ref = owner.producer_id
    book(db, owner, 1500, day=date(2027, 3, 10))
    run()
    assert owed(db, ref) == [(BILLED_FROM, "sent", 5000)]
    delete_page(client, admin, ref)
    came_back(db, date(2027, 4, 11))
    on_day(date(2027, 4, 19))
    run()
    assert sent == ["owner@farm.co.il"]
    on_day(date(2027, 5, 5))
    run()
    assert billing_account.balance(db, ref) == 5000


def test_the_tries_are_counted_from_the_day_the_page_went(
    client,
    db,
    admin,  # noqa: F811
    owner,  # noqa: F811
    mid_april,  # noqa: F811
):
    """The address that came back three times before is still tried again."""
    book(db, owner, 1500, day=date(2027, 3, 10))
    billing_month.write_statements(db)
    db.query(BillingStatement).update({"bounces": 3})
    db.commit()
    delete_page(client, admin, owner.producer_id)
    [kept] = db.query(BillingLastLetter)
    nightly(db, kept.created_at + timedelta(days=1))
    assert db.query(BillingLastLetter).count() == 1


def test_a_last_summary_the_queue_still_holds_is_not_sent_twice(
    client,
    db,
    admin,  # noqa: F811
    owner,  # noqa: F811
    mid_april,  # noqa: F811
    monkeypatch,
):
    sent = []
    monkeypatch.setattr(
        billing_closing, "send_email_result", lambda *a, **k: sent.append(a) or "sent"
    )
    book(db, owner, 1500, day=date(2027, 3, 10))
    client.delete(f"/admin/producers/{owner.producer_id}", headers=auth_header(admin))
    assert billing_closing.send_last_summaries(db) == 0
    assert sent == []


def test_a_last_summary_the_queue_gave_up_on_is_tried_again(
    client,
    db,
    admin,  # noqa: F811
    owner,  # noqa: F811
    mid_april,  # noqa: F811
    mail,  # noqa: F811
    monkeypatch,
):
    monkeypatch.setattr(billing_closing, "send_email_result", lambda *a, **k: "sent")
    ref = owner.producer_id
    book(db, owner, 1500, day=date(2027, 3, 10))
    mail["answer"] = "skipped"
    delete_page(client, admin, ref)
    assert owed(db, ref) == [(BILLED_FROM, "draft", 5000)]
    assert billing_closing.send_last_summaries(db) == 1
    assert owed(db, ref) == [(BILLED_FROM, "sent", 5000)]


@pytest.mark.parametrize(
    ("status", "days_old", "left"),
    [("sent", 1, 1), ("draft", 89, 1), ("draft", 91, 0), ("due", 1, 0)],
)
def test_the_address_is_kept_only_while_the_summary_may_be_sent(
    db, last, status, days_old, left
):
    [letter] = db.query(BillingLastLetter)
    row = db.query(BillingStatement).filter_by(id=letter.statement_id)
    row.update({"status": status})
    db.commit()
    now = letter.created_at + timedelta(days=days_old)
    billing_closing.forget_addresses(db, now)
    assert db.query(BillingLastLetter).count() == left


# ---------- receipt details, when their years are over ----------


def details(db, producer_id, closed, *, ref=None, email="books@example.com"):
    row = BillingReceiptDetails(
        producer_id=producer_id,
        producer_ref=ref or producer_id,
        payer_name="דנה לוי",
        email=email,
        consent_version=pricing.RECEIPT_CONSENT_VERSION,
        consented_at=datetime(2027, 1, 5, tzinfo=timezone.utc),
        replaced_at=closed and datetime(*closed, 12, tzinfo=timezone.utc),
    )
    db.add(row)
    db.commit()
    return row


@pytest.fixture
def charging(monkeypatch):
    monkeypatch.setattr(pricing, "BILLING_PHASE", "billing")


@pytest.mark.parametrize(
    ("today", "left"), [(date(2034, 12, 31), 1), (date(2035, 1, 1), 0)]
)
def test_replaced_details_go_the_day_after_seven_full_tax_years(
    db,
    owner,  # noqa: F811
    charging,
    today,
    left,
):
    details(db, owner.producer_id, (2027, 6, 1))
    details(db, owner.producer_id, None, email="new@example.com")
    billing_receipt_details.forget_old(db, today)
    kept = [row.email for row in db.query(BillingReceiptDetails)]
    assert "new@example.com" in kept  # in force: never
    assert ("books@example.com" in kept) == bool(left)


def test_nothing_is_deleted_while_nothing_is_charged(db, owner):  # noqa: F811
    details(db, owner.producer_id, (2027, 6, 1))
    assert billing_receipt_details.forget_old(db, date(2060, 1, 1)) == 0
    assert db.query(BillingReceiptDetails).count() == 1


def test_a_return_that_was_filed_late_keeps_them_longer(
    db,
    owner,  # noqa: F811
    charging,
    monkeypatch,
):
    monkeypatch.setattr(
        billing_receipt_details, "LATE_RETURNS", {2027: date(2029, 12, 20)}
    )
    details(db, owner.producer_id, (2027, 6, 1))
    assert billing_receipt_details.forget_old(db, date(2035, 12, 20)) == 0
    assert billing_receipt_details.forget_old(db, date(2036, 1, 2)) == 1


def test_a_document_after_the_page_was_deleted_starts_the_years_again(
    db,
    owner,  # noqa: F811
    charging,
):
    ref = owner.producer_id
    details(db, None, (2027, 12, 30), ref=ref)
    db.add(
        BillingReceipt(
            producer_id=None,
            producer_ref=ref,
            kind="receipt",
            number="1",
            issued_on=date(2028, 1, 4),
            amount_agorot=5000,
            provider="x",
            provider_document_id="1",
            document_url="https://example.com/1",
        )
    )
    db.commit()
    assert billing_receipt_details.forget_old(db, date(2035, 6, 1)) == 0
    assert billing_receipt_details.forget_old(db, date(2036, 1, 1)) == 1


def test_deleting_a_page_that_was_charged_closes_its_details(
    client,
    db,
    admin,  # noqa: F811
    owner,  # noqa: F811
    mid_april,  # noqa: F811
):
    """Without a closing day the years would never start, nor end."""
    ref = owner.producer_id
    details(db, ref, None)
    book(db, owner, 1500, day=date(2027, 3, 10))
    run()
    delete_page(client, admin, ref)
    db.expire_all()
    [row] = db.query(BillingReceiptDetails).all()
    assert (row.producer_ref, row.replaced_at is not None) == (ref, True)


def test_details_stay_while_the_last_summary_is_on_its_way(
    client,
    db,
    admin,  # noqa: F811
    owner,  # noqa: F811
    mid_april,  # noqa: F811
):
    """Nothing was sent before the delete, and the business is charged after."""
    ref = owner.producer_id
    details(db, ref, None)
    book(db, owner, 1500, day=date(2027, 3, 10))
    delete_page(client, admin, ref)
    mid_april(date(2027, 5, 3))
    run()
    assert billing_account.balance(db, ref) == 5000
    [row] = db.query(BillingReceiptDetails).populate_existing()
    assert (row.producer_ref, row.replaced_at is not None) == (ref, True)


def test_the_nightly_run_deletes_what_its_years_are_over(db, owner, charging):  # noqa: F811
    details(db, owner.producer_id, (2027, 6, 1))
    done = nightly(db, datetime(2035, 1, 2, tzinfo=timezone.utc))
    assert done.receipt_details_deleted == 1


# ---------- the launch joiner's rate ----------


@pytest.mark.parametrize(
    ("over_from", "ended", "rate"),
    [
        (None, None, "reduced"),
        (date(2027, 1, 1), None, "reduced"),
        (date(2020, 1, 1), None, "full"),
        (None, date(2027, 2, 28), "full"),
        (None, date(2027, 3, 1), "reduced"),
    ],
)
def test_the_admin_is_told_to_expect_what_the_statement_charges(  # noqa: PLR0913
    db,
    owner,  # noqa: F811
    switched_on,  # noqa: F811
    monkeypatch,
    over_from,
    ended,
    rate,
):
    """The two compute it apart: a rate that moves in one must move in both.
    `ended` = the last day of the notice that ends the joiner's months."""
    monkeypatch.setattr(pricing, "LAUNCH_OVER_FROM", over_from)
    if ended:
        db.add(
            BillingNotice(
                producer_id=owner.producer_id,
                producer_ref=owner.producer_id,
                kind="joiner_end",
                sent_at=datetime(2027, 1, 1, tzinfo=timezone.utc),
                price_list_version=1,
                ends_on=ended,
            )
        )
    book(db, owner, 1500, day=date(2027, 3, 10))
    book(db, owner, 333, day=date(2027, 3, 12))
    march = Month(2027, 3)
    expected = billing_summary.overview(db, march)["expected_commission_agorot"]
    producer = db.get(Producer, owner.producer_id)
    charged = billing_month.compute(db, producer, march).commission_agorot
    full = 6665
    assert expected == charged > 0
    assert (charged == full) == (rate == "full")
