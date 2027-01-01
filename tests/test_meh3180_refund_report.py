"""MEH-3180: a business reports money it gave back (business terms §4 «refunded»).

The commission is then only on what was not given back. Each test is a way to
take off too much, too little, or twice.
"""

import pytest

from app import pricing
from app.models.billing import BillableEvent
from app.models.billing_accounts import BillingAdjustment
from app.models.email_outbox import EmailOutbox
from app.services import billing_month
from app.services.billing_refund import left_after_refund
from app.services.billing_summary import Month
from conftest import auth_header
from test_meh3180_monthly_summary import (  # noqa: F401 — fixtures
    VERSION,
    admin,
    answer,
    clock,
    code,
    mail,
    owner,
    report,
    sent,
    statement,
    switched_on,
)


def report_refund(client, owner, statement_id, event_id, agorot):  # noqa: F811
    return client.post(
        f"/producers/me/billing/statements/{statement_id}/reports",
        json={
            "event_id": str(event_id),
            "reason": "החזרנו ללקוח חלק מהסכום",
            "refunded_agorot": agorot,
        },
        headers=auth_header(owner),
    )


def accept(client, db, admin):  # noqa: F811
    waiting = db.query(BillingAdjustment).filter_by(status="open").one()
    return answer(client, admin, waiting.id, accept=True)


def test_an_accepted_refund_lowers_the_commission_by_its_own_part(
    client,
    db,
    admin,  # noqa: F811
    owner,  # noqa: F811
    sent,  # noqa: F811
):
    """1,500 ₪ in the month, 200 ₪ given back: 5% on 800 ₪ and not on 1,000 ₪."""
    row, rows = sent
    done = report_refund(client, owner, row.id, rows[0].id, 20000)
    assert done.status_code == 200, done.text
    [line] = [r for r in done.json()["rows"] if r["id"] == str(rows[0].id)]
    assert line["report"]["refunded_agorot"] == 20000
    assert statement(db, owner).total_agorot == 5000  # nothing moves before the answer
    listed = client.get(
        "/admin/billing/statements?month=2027-03", headers=auth_header(admin)
    ).json()
    assert listed["reports"][0]["refunded_agorot"] == 20000

    assert accept(client, db, admin).status_code == 204
    after = statement(db, owner)
    assert (after.adjustment_agorot, after.total_agorot) == (-1000, 4000)
    event = db.get(BillableEvent, rows[0].id)
    assert (event.status, event.base_amount_agorot) == ("counted", 80000)
    [email] = db.query(EmailOutbox).filter(EmailOutbox.kind == "billing_report_answer")
    assert "רק על הסכום שלא הוחזר" in email.body and "40 ₪" in email.body


def test_a_booking_given_back_whole_owes_nothing(client, db, admin, owner, sent):  # noqa: F811
    row, rows = sent
    report_refund(client, owner, row.id, rows[1].id, 40000)
    accept(client, db, admin)
    assert statement(db, owner).total_agorot == 3000  # 5% of 1,100 less 500


@pytest.mark.parametrize(
    ("agorot", "status", "why"),
    [
        (40001, 409, "billing_report_refund_amount"),
        (0, 422, None),
        (-1, 422, None),
    ],
)
def test_more_than_the_booking_or_nothing_is_refused(
    client,
    db,
    owner,  # noqa: F811
    sent,  # noqa: F811
    agorot,
    status,
    why,
):
    row, rows = sent
    refused = report_refund(client, owner, row.id, rows[1].id, agorot)
    assert refused.status_code == status
    assert why is None or code(refused) == why
    assert db.query(BillingAdjustment).count() == 0


def test_a_refused_refund_changes_nothing(client, db, admin, owner, sent):  # noqa: F811
    row, rows = sent
    report_refund(client, owner, row.id, rows[0].id, 20000)
    waiting = db.query(BillingAdjustment).one()
    answer(client, admin, waiting.id, accept=False)
    db.expire_all()
    assert db.get(BillableEvent, rows[0].id).refunded_agorot == 0
    assert statement(db, owner).total_agorot == 5000


def test_a_booking_is_reported_once_whichever_way(client, owner, sent):  # noqa: F811
    row, rows = sent
    report_refund(client, owner, row.id, rows[0].id, 20000)
    again = report(client, owner, row.id, rows[0].id)
    assert code(again) == "billing_report_already_sent"


def test_every_sum_of_the_month_reads_the_same_refund(
    client,
    db,
    admin,  # noqa: F811
    owner,  # noqa: F811
    sent,  # noqa: F811
):
    """The charge, the business's own list and the admin's money page."""
    row, rows = sent
    report_refund(client, owner, row.id, rows[0].id, 20000)
    accept(client, db, admin)
    db.expire_all()
    producer = owner.producer
    charged = billing_month.compute(db, producer, Month(2027, 3))
    assert (charged.value_agorot, charged.commission_agorot) == (130000, 4000)
    detail = client.get(
        f"/producers/me/billing/statements/{row.id}", headers=auth_header(owner)
    ).json()
    assert sum(r["commission_agorot"] for r in detail["rows"]) == 4000
    page = client.get(
        "/admin/billing/overview?month=2027-03", headers=auth_header(admin)
    ).json()
    [business] = [r for r in page["rows"] if r["producer_id"] == str(producer.id)]
    assert business["value_agorot"] == 130000


@pytest.mark.parametrize(
    ("refunded", "bags"), [(0, 3), (1, 3), (2000, 2), (2001, 2), (4001, 1), (6000, 0)]
)
def test_a_bag_given_back_whole_pays_no_fee_and_one_in_part_still_does(refunded, bags):
    """Three bags at 20 ₪: the fee is per bag, whatever its price."""
    prices = pricing.PRICE_LISTS[VERSION]
    left = left_after_refund(
        BillableEvent(
            kind="rescue_bag",
            quantity=3,
            base_amount_agorot=6000,
            fee_agorot=pricing.rescue_bag_fee_agorot(3, prices),
            price_list_version=VERSION,
            refunded_agorot=refunded,
        )
    )
    assert left == (bags, 6000 - refunded, pricing.rescue_bag_fee_agorot(bags, prices))


def test_a_refused_report_leaves_room_for_another_claim_and_not_for_the_same(
    client,
    db,
    admin,  # noqa: F811
    owner,  # noqa: F811
    sent,  # noqa: F811
):
    row, rows = sent
    assert report(client, owner, row.id, rows[0].id).status_code == 200
    first = db.query(BillingAdjustment).filter_by(status="open").one()
    assert answer(client, admin, first.id, accept=False).status_code == 204
    again = report(client, owner, row.id, rows[0].id)
    assert code(again) == "billing_report_already_sent"
    refund = report_refund(client, owner, row.id, rows[0].id, 20000)
    assert refund.status_code == 200, refund.text
    [line] = [r for r in refund.json()["rows"] if r["id"] == str(rows[0].id)]
    shown = line["report"]
    assert (shown["status"], shown["refunded_agorot"]) == ("open", 20000)
