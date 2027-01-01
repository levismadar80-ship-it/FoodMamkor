"""MEH-3180: the payment link of a bill, with a company that is not chosen yet.

The company here is a fake that answers services/billing_provider.py Provider.
Each test is a way to ask twice for one debt, to lose a payment that arrived,
or to take one that did not.
"""

from datetime import date

import pytest

from app import pricing
from app.services import billing_payments, billing_provider
from app.services.billing_payments import PaymentRefused
from app.services.billing_provider import Link, Paid, ProviderNotFit
from test_meh3180_monthly_summary import (  # noqa: F401 — fixtures
    billed,
    book,
    clock,
    mail,
    owner,
    run,
    switched_on,
)
from test_meh3180_running_account import (  # noqa: F401
    CLOSED_ON,
    bills,
    close_march,
    days,
    entries,
    open_bills,
    owes,
    pay,
)


class FakeCompany:
    name = "fake"
    ways = frozenset({"card", "bit", "applepay"})
    issues_receipts = True

    def __init__(self):
        self.opened, self.closed, self.told = [], [], None

    def open_link(self, request_id, amount, ways):
        self.offered = ways
        self.opened.append((request_id, amount))
        return Link(f"https://pay.example/{request_id}", f"L-{len(self.opened)}")

    def close_link(self, reference):
        self.closed.append(reference)

    def read_payment(self, body, headers):
        return self.told if headers.get("signature") == "good" else None


@pytest.fixture
def company(monkeypatch, open_bills):  # noqa: F811
    found = FakeCompany()
    monkeypatch.setattr(billing_provider, "PROVIDER", found)
    return found


@pytest.fixture
def bill(db, owner, open_bills, company):  # noqa: F811
    close_march(db, owner, open_bills)
    return billing_payments.open_request(db, owner.producer_id)


def tell(db, company, bill, amount, signature="good", reference="T-1", way="card"):
    company.told = Paid(bill.id, amount, CLOSED_ON, way, reference)
    return billing_provider.record_told(db, b"{}", {"signature": signature})


@pytest.mark.parametrize("bit_open, ways", [(False, {"card"}), (True, {"card", "bit"})])
def test_the_link_takes_bit_only_while_its_own_switch_is_on(
    db, bill, company, monkeypatch, bit_open, ways
):
    assert pricing.BIT_BY_LINK is False
    monkeypatch.setattr(pricing, "BIT_BY_LINK", bit_open)
    assert billing_provider.link_for(db, bill)
    assert company.offered == ways


def test_no_company_is_chosen_and_no_link_is_made(db, owner, open_bills):  # noqa: F811
    assert billing_provider.PROVIDER is None
    close_march(db, owner, open_bills)
    asked = billing_payments.open_request(db, owner.producer_id)
    assert billing_provider.link_for(db, asked) is None
    assert billing_provider.close_old_links(db) == 0
    assert billing_provider.record_told(db, b"{}", {}) is False


def test_while_payments_are_off_the_company_is_not_asked(
    db, bill, company, monkeypatch
):
    monkeypatch.setattr(pricing, "PAYMENT_REQUESTS_OPEN", False)
    assert billing_provider.link_for(db, bill) is None
    assert company.opened == []


def test_a_bill_has_one_link_however_often_it_is_asked_for(db, bill, company):
    first = billing_provider.link_for(db, bill)
    assert first == billing_provider.link_for(db, bill)
    assert company.opened == [(bill.id, 5000)]


@pytest.mark.parametrize(
    "lacks", [{"ways": frozenset({"card"})}, {"issues_receipts": False}]
)
def test_a_company_without_bit_or_without_receipts_is_refused(
    db, bill, company, monkeypatch, lacks
):
    for name, value in lacks.items():
        monkeypatch.setattr(company, name, value, raising=False)
    with pytest.raises(ProviderNotFit):
        billing_provider.link_for(db, bill)
    assert company.opened == []


def test_a_payment_of_the_whole_bill_pays_it_once(db, owner, bill, company):  # noqa: F811
    assert tell(db, company, bill, 5000) is True
    assert tell(db, company, bill, 5000) is False  # the company told twice
    db.commit()
    assert bills(db, owner) == [("paid", 5000)]
    assert entries(db, owner) == [("charge", 5000), ("payment", -5000)]


def test_a_payment_that_does_not_match_the_bill_does_not_mark_it_paid(
    db,
    owner,  # noqa: F811
    bill,
    company,
):
    tell(db, company, bill, 3000)
    db.commit()
    assert bills(db, owner) == [("cancelled", 5000), ("open", 2000)]


def test_an_unsigned_word_of_a_payment_writes_nothing(db, owner, bill, company):  # noqa: F811
    assert tell(db, company, bill, 5000, signature="bad") is False
    assert owes(db, owner) == 5000


def test_a_payment_for_a_bill_we_do_not_know_is_refused(db, bill, company):
    company.told = Paid(owner_id := bill.producer_ref, 5000, CLOSED_ON, "bit", "T-9")
    assert owner_id != bill.id
    with pytest.raises(PaymentRefused):
        billing_provider.record_told(db, b"{}", {"signature": "good"})


def test_a_payment_by_the_link_of_a_replaced_bill_still_counts(
    db,
    owner,  # noqa: F811
    bill,
    company,
):
    """The business opened the link, and meanwhile paid a part by transfer."""
    billing_provider.link_for(db, bill)
    pay(db, owner, 1000)
    assert billing_provider.close_old_links(db) == 1
    assert billing_provider.close_old_links(db) == 0
    assert company.closed == ["L-1"]
    assert tell(db, company, bill, 5000) is True
    db.commit()
    assert owes(db, owner) == -1000  # kept in its favour


def test_two_companies_or_the_admin_may_use_the_same_number(
    db,
    owner,  # noqa: F811
    bill,
    company,
):
    pay(db, owner, 1000, reference="7", way="card")
    assert tell(db, company, bill, 4000, reference="7") is True
    assert owes(db, owner) == 0


def test_a_day_that_did_not_come_yet_is_refused(db, bill, company):
    company.told = Paid(bill.id, 5000, date(2030, 1, 1), "card", "T-1")
    with pytest.raises(PaymentRefused):
        billing_provider.record_told(db, b"{}", {"signature": "good"})


def test_a_link_that_does_not_close_holds_no_other_and_is_tried_again(
    db,
    owner,  # noqa: F811
    bill,
    company,
    monkeypatch,
):
    billing_provider.link_for(db, bill)
    pay(db, owner, 1000)
    second = billing_payments.open_request(db, owner.producer_id)
    billing_provider.link_for(db, second)
    pay(db, owner, 1000, reference="2")

    def refuses_first(reference):
        if reference == "L-1":
            raise RuntimeError("the company did not answer")

    caught = []
    monkeypatch.setattr(company, "close_link", refuses_first)
    monkeypatch.setattr(
        billing_provider,
        "capture_background_exception",
        lambda e, **k: caught.append(e),
    )
    assert (billing_provider.close_old_links(db), len(caught)) == (1, 1)
    monkeypatch.setattr(company, "close_link", lambda reference: None)
    assert billing_provider.close_old_links(db) == 1


def test_the_daily_run_closes_the_link_of_a_replaced_bill(
    db,
    owner,  # noqa: F811
    bill,
    company,
):
    billing_provider.link_for(db, bill)
    pay(db, owner, 1000)
    run()
    assert company.closed == ["L-1"]
