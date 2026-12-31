# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3180 PR)
"""
Module:   billing_provider
Purpose:  What the site needs from a payment company, whichever it will be: one
          link per bill, and word of a payment (MEH-3180). None is chosen.
Touches:  billing_payment_requests (the link) and, through
          services/billing_payments.py, the running account. The caller commits.
Does NOT: name a company, hold its keys, or keep a card or an account number.
          Does NOT send the link, or record a transfer: the admin writes that
          one by hand (app/routers/billing_payments.py).
Related:  app/services/billing_payments.py · docs/PRICING.md.
History:  MEH-3180 (creation, 2026-12-29).

Choosing a company is one class that answers Provider, and PROVIDER below. The
decision (29/12/2026) asks that its link take a card and Bit and that it issue
the receipt itself; link_for() refuses a company that does not.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import date
from typing import Any, Protocol
from uuid import UUID

from sqlalchemy.orm import Session

from app import pricing
from app.models.billing_payments import BillingPaymentRequest
from app.sentry import capture_background_exception
from app.services import billing_payments
from app.services.billing_payments import Payment

NEEDED_WAYS = frozenset({"card", "bit"})


class ProviderNotFit(Exception):
    """The company's link does not take what was decided, or gives no receipt."""


@dataclass(frozen=True)
class Link:
    url: str
    # The company's own id of the link.
    reference: str


@dataclass(frozen=True)
class Paid:
    """One payment, as the company told of it."""

    request_id: UUID
    amount: int
    paid_on: date
    way: str
    # The company's own id of the payment: told twice, it is one payment.
    reference: str


class Provider(Protocol):
    name: str
    ways: frozenset[str]
    issues_receipts: bool

    def open_link(self, request_id: UUID, amount: int, ways: frozenset[str]) -> Link:
        """A link that takes only `ways`. Asked again for the same bill, it
        answers with the same link."""

    def close_link(self, reference: str) -> None: ...

    def read_payment(self, body: bytes, headers: Mapping[str, str]) -> Paid | None:
        """None = not signed by the company, or not about money that arrived."""


PROVIDER: Provider | None = None


def _ways_on_offer() -> frozenset[str]:
    return NEEDED_WAYS if pricing.BIT_BY_LINK else NEEDED_WAYS - {"bit"}


def link_for(db: Session, request: Any) -> str | None:
    """The bill's one payment link, or None while no company is chosen."""
    if not pricing.payments_are_open() or PROVIDER is None:
        return None
    if not NEEDED_WAYS <= PROVIDER.ways or not PROVIDER.issues_receipts:
        raise ProviderNotFit(PROVIDER.name)
    db.refresh(request, with_for_update=True)
    if request.status != "open":
        return None
    if request.pay_url is None:
        link = PROVIDER.open_link(request.id, request.amount_agorot, _ways_on_offer())
        request.provider = PROVIDER.name
        request.provider_ref = link.reference
        request.pay_url = link.url
        db.flush()
    return str(request.pay_url)


def _old_link(db: Session, request_id: Any) -> Any:
    return (
        db.query(BillingPaymentRequest)
        .filter(
            BillingPaymentRequest.id == request_id,
            BillingPaymentRequest.pay_url.isnot(None),
        )
        .with_for_update(skip_locked=True)
        .populate_existing()
        .first()
    )


def close_old_links(db: Session) -> int:
    """The daily run: a bill that was replaced or paid takes no more money by
    its link. Money that arrives by it all the same is still written down
    (record_told). Commits once per link: one the company refuses to close is
    tried again tomorrow, and holds no other."""
    if PROVIDER is None:
        return 0
    old = db.query(BillingPaymentRequest.id).filter(
        BillingPaymentRequest.provider == PROVIDER.name,
        BillingPaymentRequest.status != "open",
        BillingPaymentRequest.pay_url.isnot(None),
    )
    closed = 0
    for (request_id,) in old.all():
        try:
            request = _old_link(db, request_id)
            if request is not None:
                PROVIDER.close_link(str(request.provider_ref))
                request.pay_url = None
                closed += 1
            db.commit()
        except Exception as exc:  # noqa: BLE001 — isolate one link
            db.rollback()
            capture_background_exception(exc, task="billing_provider.close_link")
    return closed


def record_told(db: Session, body: bytes, headers: Mapping[str, str]) -> bool:
    """The company told of a payment. True = a new one was written. The sum is
    the one that arrived: a bill it does not cover is not marked paid."""
    paid = PROVIDER.read_payment(body, headers) if PROVIDER else None
    if PROVIDER is None or paid is None:
        return False
    request: Any = db.get(BillingPaymentRequest, paid.request_id)
    if request is None:
        raise billing_payments.PaymentRefused("billing_payment_other_bill")
    _, new = billing_payments.record_payment(
        db,
        request.producer_ref,
        Payment(
            paid.amount,
            paid.paid_on,
            paid.way,
            paid.reference,
            request_id=request.id,
            provider=PROVIDER.name,
        ),
    )
    return new
