"""MEH-3180: the admin writes down what a business paid, from /admin/billing."""

import pytest

from app import pricing
from app.models.billing_payments import BillingAccountEntry, BillingPaymentRequest
from conftest import auth_header, make_producer
from app.services import draft_merge_policy
from test_meh3180_monthly_summary import (  # noqa: F401 — fixtures
    admin,
    billed,
    book,
    clock,
    code,
    mail,
    owner,
    switched_on,
)
from test_meh3180_running_account import (  # noqa: F401
    bills,
    close_march,
    days,
    open_bills,
    owes,
    pay,
)

PAID = {
    "amount_agorot": 5000,
    "paid_on": "2027-04-16",
    "way": "transfer",
    "reference": " 8841 ",
}


def write(client, who, ref, **over):
    return client.post(
        f"/admin/billing/accounts/{ref}/payments",
        json={**PAID, **over},
        headers=auth_header(who),
    )


def accounts(client, who):
    return client.get("/admin/billing/accounts", headers=auth_header(who))


@pytest.fixture
def charged(db, owner, open_bills):  # noqa: F811
    close_march(db, owner, open_bills)
    return owner.producer_id


def test_a_payment_is_written_listed_and_taken_back(client, db, admin, owner, charged):  # noqa: F811
    assert write(client, admin, charged).status_code == 204
    twice = write(client, admin, charged)
    assert (twice.status_code, code(twice)) == (409, "billing_payment_already_written")
    [account] = accounts(client, admin).json()
    [payment] = account["payments"]
    assert (account["business"], account["balance_agorot"]) == ("משק הדגן", 0)
    assert payment | {"id": None} == {
        "id": None,
        "amount_agorot": 5000,
        "paid_on": "2027-04-16",
        "way": "transfer",
        "reference": "8841",
        "reversed": False,
    }
    back = client.post(
        f"/admin/billing/payments/{payment['id']}/reverse", headers=auth_header(admin)
    )
    assert back.status_code == 204
    [account] = accounts(client, admin).json()
    assert account["balance_agorot"] == 5000
    assert account["payments"][0]["reversed"] is True


def test_only_an_admin_sees_or_writes(client, owner, charged):  # noqa: F811
    assert accounts(client, owner).status_code == 403
    assert write(client, owner, charged).status_code == 403
    assert owner.role == "producer"


@pytest.mark.parametrize(
    ("over", "status", "why"),
    [
        ({"paid_on": "2027-04-17"}, 409, "billing_payment_future"),
        ({"amount_agorot": 0}, 422, None),
        ({"amount_agorot": pricing.MAX_PAYMENT_AGOROT + 1}, 422, None),
        ({"way": "cash"}, 422, None),
        ({"reference": "  "}, 422, None),
    ],
)
def test_what_is_refused(client, db, admin, owner, charged, over, status, why):  # noqa: F811
    refused = write(client, admin, charged, **over)
    assert refused.status_code == status, refused.text
    assert why is None or code(refused) == why
    assert owes(db, owner) == 5000


def test_a_business_never_charged_and_an_unknown_payment(client, db, admin, charged):  # noqa: F811
    other = make_producer(db, name="מאפיית הכפר")
    assert code(write(client, admin, other.id)) == "billing_payment_nothing_charged"
    missing = client.post(
        f"/admin/billing/payments/{other.id}/reverse", headers=auth_header(admin)
    )
    assert missing.status_code == 404


def test_the_shipped_switch_refuses_every_write(client, db, admin, owner):  # noqa: F811
    assert code(write(client, admin, owner.producer_id)) == "billing_payments_closed"
    assert accounts(client, admin).json() == []


def test_the_whole_account_moves_with_a_merged_page(db, owner, charged):  # noqa: F811
    """Both the link and the kept copy of the id. With one of them the debt
    would stand under two businesses, and a payment would close neither."""
    pay(db, owner, 2000)
    kept = make_producer(db, name="משק הדגן החדש")
    for model in (BillingPaymentRequest, BillingAccountEntry):
        draft_merge_policy._repoint(db, model.__table__.c.producer_id, charged, kept.id)
    db.commit()
    moved = type("Kept", (), {"producer_id": kept.id})
    assert (owes(db, moved), owes(db, owner)) == (3000, 0)
    assert bills(db, moved)[-1] == ("open", 3000)
