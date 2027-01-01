"""MEH-3180: on whose name a receipt is issued, where it is emailed, and the
dated consent to get it by email.

Each test is a way to email a receipt nobody agreed to, to lose the proof that
they did, or to ask for these details before anyone is charged.
"""

from datetime import date, datetime, timedelta, timezone

import pytest

from app import limits, pricing
from app.models.billing import BusinessBilling
from app.models.billing_accounts import (
    BillingNotice,
    BillingReceiptDetails,
    BillingStatement,
)
from app.services import billing_receipt_details
from conftest import auth_header, make_producer, make_user

NOW = datetime(2027, 3, 2, 10, tzinfo=timezone.utc)
URL = "/producers/me/billing/receipt-details"


@pytest.fixture
def clock(monkeypatch):
    def set_to(at):
        monkeypatch.setattr(billing_receipt_details, "utc_now", lambda: at)

    set_to(NOW)
    return set_to


@pytest.fixture
def owner(db):
    producer = make_producer(db, name="משק הדגן")
    user = make_user(db, role="producer", email="owner@farm.co.il")
    user.producer_id = producer.id
    db.commit()
    return user


@pytest.fixture
def charged(db, monkeypatch, clock, owner):
    """Notices are open and this business is past its notice."""
    monkeypatch.setattr(pricing, "BILLING_NOTICES_OPEN", True)
    monkeypatch.setattr("app.config.settings.resend_webhook_secret", "whsec_x")
    db.add(BusinessBilling(producer_id=owner.producer_id, state="active"))
    db.commit()


def payload(**changes):
    return {
        "payer_name": "נועה לוי",
        "email": "books@example.com",
        "consent": True,
        "consent_version": pricing.RECEIPT_CONSENT_VERSION,
        **changes,
    }


def save(client, owner, **changes):
    return client.post(URL, json=payload(**changes), headers=auth_header(owner))


def account(client, owner):
    answer = client.get("/producers/me/billing/account", headers=auth_header(owner))
    assert answer.status_code == 200
    return answer.json()


def rows(db, producer_id):
    db.expire_all()
    return (
        db.query(BillingReceiptDetails)
        .filter(BillingReceiptDetails.producer_id == producer_id)
        .order_by(BillingReceiptDetails.consented_at)
        .all()
    )


def test_nothing_is_asked_while_the_switch_is_off(client, db, owner):
    assert pricing.BILLING_NOTICES_OPEN is False
    db.add(BusinessBilling(producer_id=owner.producer_id, state="active"))
    db.commit()
    assert account(client, owner)["receipts_open"] is False
    refused = save(client, owner)
    assert refused.status_code == 409
    assert refused.json()["detail"]["code"] == "billing_receipt_details_closed"
    assert rows(db, owner.producer_id) == []


def test_nothing_is_asked_of_a_business_with_no_notice(client, db, owner, monkeypatch):
    monkeypatch.setattr(pricing, "BILLING_NOTICES_OPEN", True)
    monkeypatch.setattr("app.config.settings.resend_webhook_secret", "whsec_x")
    assert account(client, owner)["receipts_open"] is False
    assert save(client, owner).status_code == 409


def test_a_business_under_notice_can_fill_them_in(client, db, owner, monkeypatch):
    monkeypatch.setattr(pricing, "BILLING_NOTICES_OPEN", True)
    monkeypatch.setattr("app.config.settings.resend_webhook_secret", "whsec_x")
    today = datetime.now(timezone.utc)
    db.add(
        BillingNotice(
            producer_id=owner.producer_id,
            kind="start",
            sent_at=today,
            ends_on=today.date() + timedelta(days=60),
            price_list_version=2,
        )
    )
    db.commit()
    assert account(client, owner)["receipts_open"] is True
    assert save(client, owner).status_code == 200


def test_saving_records_who_agreed_when_and_to_which_words(client, db, owner, charged):
    assert account(client, owner)["receipt_details"] is None
    answer = save(client, owner, payer_name="  נועה לוי ")
    assert answer.status_code == 200
    expected = {
        "payer_name": "נועה לוי",
        "email": "books@example.com",
        "consented_on": "2027-03-02",
    }
    assert answer.json()["receipt_details"] == expected
    assert account(client, owner)["receipt_details"] == expected
    (row,) = rows(db, owner.producer_id)
    assert row.producer_ref == owner.producer_id
    assert row.consented_by_user_id == owner.id
    assert row.consent_version == pricing.RECEIPT_CONSENT_VERSION
    assert row.consented_at == NOW
    assert row.replaced_at is None


def test_a_change_keeps_the_earlier_consent(client, db, owner, charged, clock):
    save(client, owner)
    later = NOW + timedelta(days=3)
    clock(later)
    answer = save(client, owner, email="new@example.com")
    assert answer.json()["receipt_details"]["consented_on"] == "2027-03-05"
    first, second = rows(db, owner.producer_id)
    assert (first.email, first.replaced_at) == ("books@example.com", later)
    assert (second.email, second.replaced_at) == ("new@example.com", None)


def test_the_same_details_twice_are_one_row(client, db, owner, charged, clock):
    save(client, owner)
    clock(NOW + timedelta(days=1))
    assert save(client, owner).status_code == 200
    (row,) = rows(db, owner.producer_id)
    assert row.consented_at == NOW


def test_a_clock_that_went_back_does_not_break_a_change(
    client, db, owner, charged, clock
):
    save(client, owner)
    clock(NOW - timedelta(seconds=5))
    assert save(client, owner, email="new@example.com").status_code == 200


def test_the_words_agreed_to_are_the_ones_in_force(client, db, owner, charged):
    refused = save(client, owner, consent_version="2020-01-01")
    assert refused.status_code == 409
    assert refused.json()["detail"]["code"] == "billing_receipt_consent_changed"
    assert rows(db, owner.producer_id) == []


@pytest.mark.parametrize(
    "bad",
    [
        {"consent": False},
        {"payer_name": "  "},
        {"payer_name": "12345"},
        {"payer_name": "נועה\nלוי"},
        {"payer_name": "נועה\x00לוי"},
        {"payer_name": "א" * 201},
        {"email": "books"},
        {"email": ""},
        {"email": "a" * 250 + "@example.com"},
    ],
)
def test_what_cannot_be_saved(client, db, owner, charged, bad):
    assert save(client, owner, **bad).status_code == 422
    assert rows(db, owner.producer_id) == []


def test_only_the_owner_reaches_them(client, db, owner, charged):
    save(client, owner)
    other_shop = make_producer(db, name="מאפיית הכיכר")
    other = make_user(db, role="producer", email="other@farm.co.il")
    other.producer_id = other_shop.id
    db.commit()
    assert account(client, other)["receipt_details"] is None
    buyer = make_user(db, role="user", email="buyer@example.com")
    assert save(client, buyer).status_code == 403
    assert client.post(URL, json=payload()).status_code == 401


def test_changes_are_bounded(client, db, owner, charged, monkeypatch):
    monkeypatch.setitem(limits.CAPS, "receipt_details", 2)
    assert save(client, owner, email="a@example.com").status_code == 200
    assert save(client, owner, email="b@example.com").status_code == 200
    assert save(client, owner, email="c@example.com").status_code == 409
    assert account(client, owner)["receipt_details"]["email"] == "b@example.com"


def _statement(producer_id, total, sent=True):
    return BillingStatement(
        producer_id=producer_id,
        month=date(2027, 2, 1),
        status=("sent" if sent else "draft") if total else "nothing_due",
        price_list_version=2,
        bookings=0,
        value_agorot=0,
        threshold_agorot=0,
        commission_agorot=0,
        subscription_fee_agorot=total,
        total_agorot=total,
        uses_joiner_month=False,
        sent_at=NOW if total and sent else None,
        dispute_until=date(2027, 3, 16) if total and sent else None,
    )


@pytest.mark.parametrize("by", ["owner", "admin"])
@pytest.mark.parametrize(
    ("total", "told", "kept"), [(4900, True, 1), (4900, False, 0), (0, False, 0)]
)
def test_they_outlive_the_business_only_when_it_was_asked_to_pay(
    client, db, owner, charged, total, told, kept, by
):
    save(client, owner)
    producer_id = owner.producer_id
    db.add(_statement(producer_id, total, told))
    db.commit()
    if by == "owner":
        r = client.post(
            "/auth/me/delete",
            json={"password": "Zx7Yp9Mq2Lr4"},
            headers=auth_header(owner),
        )
    else:
        boss = make_user(db, role="admin", email="boss@mehamakor.co.il")
        r = client.delete(f"/admin/producers/{producer_id}", headers=auth_header(boss))
    assert r.status_code < 300, r.text
    db.expire_all()
    left = db.query(BillingReceiptDetails).all()
    assert len(left) == kept
    for row in left:
        assert (row.producer_id, row.producer_ref) == (None, producer_id)
        assert row.email == "books@example.com"
