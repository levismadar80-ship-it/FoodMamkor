# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3180 PR)
"""
Module:   billing_refund
Purpose:  What is left of a counted booking after the business gave the customer
          money back: the commission is only on that part (business terms §4
          «refunded», MEH-3180).
Touches:  nothing: reads the fields of one ledger row.
Does NOT: take or answer the business's report (services/billing_report.py).
Related:  services/billing_month.py booking_of · services/billing_summary.py.
History:  MEH-3180 (creation, 2026-12-29).

The ledger row keeps the booking as it was counted; `refunded_agorot` stands
next to it. Everything that adds rows up reads them through left_after_refund().
"""

from __future__ import annotations

from typing import Any, NamedTuple

from app import pricing


class Left(NamedTuple):
    quantity: int
    base_amount_agorot: int
    fee_agorot: int


def left_after_refund(row: Any) -> Left:
    """The row's quantity, amount and plain fee, less what was given back."""
    refunded = row.refunded_agorot
    if not refunded:
        return Left(row.quantity, row.base_amount_agorot, row.fee_agorot)
    prices = pricing.PRICE_LISTS[row.price_list_version]
    base = row.base_amount_agorot - refunded
    if row.kind != "rescue_bag":
        return Left(row.quantity, base, pricing.booking_fee_agorot(base, prices))
    # A bag has a fixed fee: a bag given back whole pays none, and one given
    # back in part is still a bag. Rounded up without a float.
    bags = -(-row.quantity * base // row.base_amount_agorot)
    return Left(bags, base, pricing.rescue_bag_fee_agorot(bags, prices))
