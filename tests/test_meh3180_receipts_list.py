"""MEH-3180: the receipts a business got from Mehamakor, on its billing page.

Each test is a way to show a receipt to the wrong business, lose one when the
business is deleted, or list the same document twice.
"""

from datetime import date, datetime, timezone

import pytest
from sqlalchemy.exc import IntegrityError

from app.models.billing_accounts import BillingReceipt, BillingStatement
from conftest import auth_header, make_producer, make_user

URL = "/producers/me/billing/receipts"


def make_owner(db, name, email):
    user = make_user(db, role="producer", email=email)
    user.producer_id = make_producer(db, name=name).id
    db.commit()
    return user


@pytest.fixture
def owner(db):
    return make_owner(db, "משק הדגן", "owner@farm.co.il")


def add(db, producer_id, number, issued_on, **changes):
    row = BillingReceipt(
        **{
            "producer_id": producer_id,
            "kind": "receipt",
            "number": number,
            "issued_on": issued_on,
            "amount_agorot": 4900,
            "provider": "test",
            "provider_document_id": f"doc-{number}",
            "document_url": f"https://receipts.example.com/{number}",
            **changes,
        }
    )
    db.add(row)
    db.commit()
    return row


def listed(client, user):
    answer = client.get(URL, headers=auth_header(user))
    assert answer.status_code == 200
    return answer.json()


def test_no_receipts_is_an_empty_list(client, owner):
    assert listed(client, owner) == []


def test_newest_first_with_the_month_it_is_about(client, db, owner):
    statement = BillingStatement(
        producer_id=owner.producer_id,
        month=date(2027, 1, 1),
        status="paid",
        price_list_version=2,
        bookings=3,
        value_agorot=250_000,
        threshold_agorot=50_000,
        commission_agorot=6_000,
        subscription_fee_agorot=0,
        total_agorot=6_000,
        sent_at=datetime(2027, 2, 2, tzinfo=timezone.utc),
        dispute_until=date(2027, 2, 9),
    )
    db.add(statement)
    db.commit()
    add(
        db,
        owner.producer_id,
        "1042",
        date(2027, 2, 10),
        amount_agorot=6_000,
        statement_id=statement.id,
    )
    add(db, owner.producer_id, "1043", date(2027, 2, 12), kind="refund")
    newest, oldest = listed(client, owner)
    assert (newest["number"], newest["kind"], newest["month"]) == (
        "1043",
        "refund",
        None,
    )
    assert (oldest["number"], oldest["month"], oldest["amount_agorot"]) == (
        "1042",
        "2027-01",
        6_000,
    )
    assert oldest["document_url"] == "https://receipts.example.com/1042"


def test_another_business_never_sees_them(client, db, owner):
    add(db, owner.producer_id, "1042", date(2027, 2, 10))
    other = make_owner(db, "מאפיית הכפר", "other@bakery.co.il")
    assert listed(client, other) == []


def test_only_a_signed_in_business_can_read(client, db):
    assert client.get(URL).status_code == 401
    buyer = make_user(db, email="buyer@example.com")
    assert client.get(URL, headers=auth_header(buyer)).status_code == 403


@pytest.mark.parametrize(
    "changes",
    [
        {"provider_document_id": "doc-1042"},
        {"amount_agorot": 0},
        {"kind": "invoice"},
        {"document_url": "http://receipts.example.com/1"},
        {"document_url": "javascript:alert(1)"},
    ],
)
def test_the_table_refuses(db, owner, changes):
    add(db, owner.producer_id, "1042", date(2027, 2, 10))
    with pytest.raises(IntegrityError):
        add(db, owner.producer_id, "1050", date(2027, 2, 11), **changes)
    db.rollback()


def test_the_row_outlives_the_business(db, owner):
    producer_id = owner.producer_id
    row_id = add(db, producer_id, "1042", date(2027, 2, 10)).id
    db.execute(
        BillingReceipt.__table__.metadata.tables["users"]
        .update()
        .where(BillingReceipt.__table__.metadata.tables["users"].c.id == owner.id)
        .values(producer_id=None)
    )
    producers = BillingReceipt.__table__.metadata.tables["producers"]
    db.execute(producers.delete().where(producers.c.id == producer_id))
    db.commit()
    db.expire_all()
    kept = db.get(BillingReceipt, row_id)
    assert kept.producer_id is None
    assert kept.producer_ref == producer_id
