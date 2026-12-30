"""MEH-3180 stage 2: what the billing tables refuse, whoever writes them.

Each rule is a promise of business terms §4 or a way to charge wrongly, held by the
database so that a job that runs twice, or a later writer, cannot break it.
"""

import uuid
from datetime import date, datetime, timezone

import pytest
from sqlalchemy.exc import IntegrityError

from app.models.billing import BillableEvent
from app.models.billing_accounts import (
    BillingAdjustment,
    BillingNotice,
    BillingStateChange,
    BillingStatement,
    BillingTrack,
)
from tests.conftest import make_producer

NOW = datetime(2027, 4, 1, 8, tzinfo=timezone.utc)


@pytest.fixture
def producer(db):
    return make_producer(db, name="משק בדיקה")


def statement(producer, **over):
    values = {
        "producer_id": producer.id,
        "month": date(2027, 3, 1),
        "price_list_version": 1,
        "bookings": 2,
        "value_agorot": 200000,
        "threshold_agorot": 100000,
        "commission_agorot": 10000,
        "subscription_fee_agorot": 0,
        "total_agorot": 10000,
    }
    return BillingStatement(**{**values, **over})


def track(producer, **over):
    values = {
        "producer_id": producer.id,
        "track": "monthly",
        "starts_on": date(2027, 3, 1),
        "price_list_version": 1,
        "chosen_by": "owner",
    }
    return BillingTrack(**{**values, **over})


def event(producer):
    return BillableEvent(
        producer_id=producer.id,
        kind="event_registration",
        source_id=uuid.uuid4(),
        occurred_at=NOW,
        base_amount_agorot=100000,
        fee_agorot=5000,
        price_list_version=1,
        item_date=date(2027, 3, 20),
    )


def save(db, *rows):
    db.add_all(rows)
    db.commit()


def refused(db, constraint, *rows):
    db.add_all(rows)
    with pytest.raises(IntegrityError) as err:
        db.commit()
    db.rollback()
    assert err.value.orig.diag.constraint_name == constraint


# ---------- statements ----------


def test_a_month_has_one_statement_however_often_the_job_runs(db, producer):
    save(db, statement(producer), statement(producer, month=date(2027, 4, 1)))
    refused(db, "uq_billing_statements_month", statement(producer))


@pytest.mark.parametrize(
    ("over", "constraint"),
    [
        ({"month": date(2027, 3, 2)}, "ck_billing_statements_first_day"),
        ({"total_agorot": 10001}, "ck_billing_statements_total"),
        (
            {"adjustment_agorot": -10001, "total_agorot": -1},
            "ck_billing_statements_amounts",
        ),
        ({"status": "nothing_due"}, "ck_billing_statements_amounts"),
        # Due before the business got its summary and its days to dispute.
        ({"status": "due"}, "ck_billing_statements_sent"),
        ({"status": "sent", "sent_at": NOW}, "ck_billing_statements_sent"),
        (
            {
                "status": "waiting",
                "sent_at": NOW,
                "dispute_until": date(2027, 4, 15),
            },
            "ck_billing_statements_status",
        ),
    ],
)
def test_a_wrong_statement_is_refused(db, producer, over, constraint):
    refused(db, constraint, statement(producer, **over))


def test_a_sent_statement_with_a_correction_is_kept(db, producer):
    save(
        db,
        statement(
            producer,
            status="due",
            sent_at=NOW,
            dispute_until=date(2027, 4, 15),
            adjustment_agorot=-5000,
            total_agorot=5000,
        ),
    )
    row = db.query(BillingStatement).one()
    assert (row.status, row.total_agorot, row.uses_joiner_month) == ("due", 5000, False)


# ---------- tracks ----------


def test_a_business_has_one_running_track(db, producer):
    save(
        db,
        track(producer, ends_before=date(2027, 4, 1)),
        track(producer, track="page_only", starts_on=date(2027, 4, 1)),
    )
    refused(db, "uq_billing_tracks_one_open", track(producer, track="yearly"))


def test_a_track_may_end_on_its_first_day_but_not_before(db, producer):
    save(db, track(producer, ends_before=date(2027, 3, 1)))
    refused(
        db,
        "ck_billing_tracks_dates",
        track(producer, ends_before=date(2027, 2, 28)),
    )


# ---------- notices ----------


def test_the_same_notice_is_recorded_once(db, producer):
    def notice(about):
        return BillingNotice(
            producer_id=producer.id,
            kind="price_change",
            about=about,
            price_list_version=1,
        )

    save(db, notice("2"), notice("3"))
    refused(db, "uq_billing_notices_once", notice("2"))


def test_a_sent_notice_says_when_it_ends(db, producer):
    refused(
        db,
        "ck_billing_notices_sent",
        BillingNotice(
            producer_id=producer.id, kind="start", sent_at=NOW, price_list_version=1
        ),
    )


# ---------- corrections ----------


def test_a_booking_is_disputed_once_and_only_lowers_the_charge(db, producer):
    month, booking = statement(producer), event(producer)
    save(db, month, booking)

    def dispute(**over):
        values = {
            "producer_id": producer.id,
            "statement_id": month.id,
            "kind": "dispute",
            "billable_event_id": booking.id,
            "amount_agorot": -5000,
            "reason": "ההזמנה לא התקיימה",
        }
        return BillingAdjustment(**{**values, **over})

    save(db, dispute())
    refused(db, "uq_billing_adjustments_event_kind_live", dispute())
    refused(db, "ck_billing_adjustments_dispute", dispute(billable_event_id=None))
    refused(db, "ck_billing_adjustments_dispute", dispute(amount_agorot=1))
    refused(
        db,
        "ck_billing_adjustments_dispute",
        dispute(kind="refund", billable_event_id=None, amount_agorot=1),
    )
    refused(db, "ck_billing_adjustments_answered", dispute(status="accepted"))
    refused(db, "ck_billing_adjustments_text", dispute(reason=""))


def test_a_state_change_changes_something(db, producer):
    refused(
        db,
        "ck_billing_state_changes_states",
        BillingStateChange(
            producer_id=producer.id,
            from_state="launch",
            to_state="launch",
            reason="none",
        ),
    )


def test_an_objection_to_the_whole_charge_needs_no_booking(db, producer):
    month = statement(producer)
    save(db, month)
    save(
        db,
        BillingAdjustment(
            producer_id=producer.id,
            statement_id=month.id,
            kind="objection",
            amount_agorot=-10000,
            reason="לא הסכמתי למנוי",
        ),
    )
    row = db.query(BillingAdjustment).one()
    assert (row.kind, row.status, row.billable_event_id) == ("objection", "open", None)


# ---------- the business moves to another page, or is deleted ----------


def test_a_month_billed_before_a_merge_is_not_billed_again(db, producer):
    """A draft merge moves the rows to the page that stays; `producer_ref`
    keeps the old id, so the rule has to hold on `producer_id`."""
    stays = make_producer(db, name="העמוד שנשאר")
    save(db, statement(producer), track(producer))
    for model in (BillingStatement, BillingTrack):
        db.query(model).update({"producer_id": stays.id})
    db.commit()
    refused(db, "uq_billing_statements_month", statement(stays))
    refused(db, "uq_billing_tracks_one_open", track(stays))


def test_every_record_outlives_the_business(db, producer):
    month, booking = statement(producer), event(producer)
    save(db, month, booking)
    rows = [
        month,
        track(producer),
        BillingNotice(producer_id=producer.id, kind="start", price_list_version=1),
        BillingStateChange(
            producer_id=producer.id,
            from_state="launch",
            to_state="notice",
            reason="notice_sent",
        ),
        BillingAdjustment(
            producer_id=producer.id,
            statement_id=month.id,
            kind="manual",
            reason="טעות בחישוב",
        ),
    ]
    save(db, *rows)
    ref = producer.id
    db.delete(producer)
    db.commit()
    for row in rows:
        db.refresh(row)
        assert (row.producer_id, row.producer_ref) == (None, ref), type(row).__name__
