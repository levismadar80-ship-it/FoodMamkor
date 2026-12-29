"""
Module:   billing (schemas)
Purpose:  Request and response shapes of the billing routes.
Touches:  nothing.
Does NOT: say who booked. The one personal detail is the business's own
          receipt name and address, shown to that business only.
Related:  app/routers/billing.py · app/services/billing_summary.py
History:  MEH-3181 (creation, 2026-11-14) · MEH-3180 (track, statement, receipts).
"""

from __future__ import annotations

from datetime import date, datetime
from uuid import UUID

from typing import Literal

from pydantic import BaseModel, EmailStr, Field, StrictBool, field_validator

from app import pricing
from app.schemas.schemas import (
    EMAIL_MAX_LENGTH,
    _min_letters_validator,  # noqa: PLC2701 — MEH-555
)


BillingStateName = Literal["launch", "notice", "active", "page_only", "unpaid"]


class BillingKindOut(BaseModel):
    kind: str
    bookings: int
    value_agorot: int


class BillingSummaryOut(BaseModel):
    month: str  # "YYYY-MM", an Israel calendar month
    phase: Literal["launch", "billing"]  # "launch" = nothing is charged
    bookings: int
    value_agorot: int
    by_kind: list[BillingKindOut]
    # Paid bookings (agorot) of a month that carry no commission.
    threshold_agorot: int
    over_threshold: bool
    # What each route WOULD cost under the price list. Nothing is charged.
    fee_without_subscription_agorot: int
    fee_with_subscription_agorot: int
    charged_agorot: int
    price_list_version: int
    # MEH-3980: handed product orders of the month that have no ledger row
    # (handed before MEH-4320) and their value. Orders handed since then are
    # in the ledger and already counted in the fields above.
    product_orders: int = 0
    product_orders_value_agorot: int = 0


class BillingOverviewRowOut(BaseModel):
    producer_id: UUID
    name: str
    bookings: int
    value_agorot: int
    over_threshold: bool
    months_over_in_a_row: int
    # Plain commission the month would cost, on the part above the threshold.
    would_pay_agorot: int


class BillingNoticeRowOut(BaseModel):
    """MEH-3180: one live business and its written notice of business terms §4."""

    producer_id: UUID
    name: str
    billing_state: BillingStateName
    # The last day of the first notice; None = not sent.
    notice_ends_on: date | None
    # The newest notice did not reach the owner's mailbox.
    undelivered: bool
    # No owner with a verified email: nobody to send it to.
    no_owner: bool


class BillingNoticesOut(BaseModel):
    rows: list[BillingNoticeRowOut]


class BillingHistoryMonthOut(BaseModel):
    """One past month as it would have been billed (shadow billing)."""

    month: str
    businesses: int
    businesses_over_threshold: int
    value_agorot: int
    would_pay_total_agorot: int


class BillingYearOut(BaseModel):
    """MEH-3189: income from January to the month, against the exempt-dealer ceiling."""

    year: int
    income_agorot: int
    ceiling_agorot: int
    # The year the ceiling amount was set for; differs from `year` when stale.
    ceiling_year: int
    percent: int
    alert_percent: int  # 0, or the highest warning level reached


class BillingOverviewOut(BaseModel):
    month: str
    threshold_agorot: int
    businesses_over_threshold: int
    businesses_over_two_months: int
    # How many businesses, that many months in a row, is the signal to start billing.
    start_billing_businesses: int
    # ...and how many months in a row each of them has to reach the amount.
    start_billing_months: int
    # ...and what the month's commission has to reach. None = not asked.
    start_billing_min_commission_agorot: int | None
    # The month's commission at the rate each business would really pay.
    expected_commission_agorot: int
    # The rule's answer: is it time to start charging?
    start_ready: bool
    would_pay_total_agorot: int
    phase: Literal["launch", "billing"]  # "launch" = nothing is charged
    # MEH-3180: False = the notice button is not offered.
    notices_open: bool = False
    # MEH-3180: may the admin write down what a business paid?
    payments_open: bool = False
    # How long after the email the commission starts (business terms §4).
    notice_days: int
    year: BillingYearOut
    # The month and the five before it, newest first.
    history: list[BillingHistoryMonthOut]
    rows: list[BillingOverviewRowOut]


class BillingSignalRowOut(BaseModel):
    """What there is to look at about one business. Counts, never a customer;
    none of them proves anything by itself."""

    producer_id: UUID
    name: str
    accepted_orders: int
    cancelled_orders: int
    # Cancelled ones the business entered again itself, for the same phone.
    reentered_orders: int
    # Orders whose delivery fee is higher than the goods.
    high_delivery_fee: int
    no_shows: int
    contested_no_shows: int
    not_received: int
    paid_more: int
    received_though_cancelled: int
    # Events and workshops cancelled or deleted before their date, and their sign-ups.
    called_off_items: int
    called_off_sign_ups: int
    # The names of businesses with the same phone or email that also sell.
    shares_contact_with: list[str]


class BillingSignalsOut(BaseModel):
    days: int  # how far back it looks
    rows: list[BillingSignalRowOut]


# ---------- MEH-3180 stage 3: the notice and the track ----------

# «page_only» is still allowed by the database and offered by nothing
# (services/billing_track.py OFFERED_TRACKS).
BillingTrackName = Literal["monthly", "yearly", "commission"]


class BillingPricesOut(BaseModel):
    """The price list the business will be charged by."""

    version: int
    subscription_monthly_agorot: int
    subscription_yearly_agorot: int
    paid_booking_percent: float
    subscriber_booking_percent: float
    rescue_bag_fee_agorot: int
    subscriber_bag_fee_agorot: int
    threshold_paid_bookings_agorot: int
    launch_joiner_months: int


class BillingReceiptDetailsOut(BaseModel):
    payer_name: str
    email: str
    consented_on: date


class BillingReceiptDetailsIn(BaseModel):
    # One line, as it will be printed on a receipt.
    payer_name: str = Field(max_length=200, pattern=r"^[^\x00-\x1f\x7f]*$")
    email: EmailStr = Field(max_length=EMAIL_MAX_LENGTH)
    consent: Literal[True]
    # The wording on the screen when the box was ticked.
    consent_version: str = Field(max_length=20)

    _letters = field_validator("payer_name")(_min_letters_validator)


class BillingAccountOut(BaseModel):
    state: BillingStateName
    # The last day of a notice that runs; None otherwise.
    choose_until: date | None
    # The first day without paid orders: a notice ended and nothing was
    # approved (business terms §4 «nochoice»). None otherwise.
    stopped_since: date | None
    # That notice was the end of the launch joiner's reduced months.
    reduced_ended: bool
    # What can be approved now, during a notice or after it. One entry for a
    # launch joiner, who picks no track (§4 «early»). Empty = nothing to do.
    offered: list[BillingTrackName]
    # The track for the day after the notice is approved already.
    approved: bool
    # The commission is the launch joiner's (prices.subscriber_booking_percent).
    reduced_rate: bool
    # The track that runs, or the one approved to start on `track_starts_on`.
    track: BillingTrackName | None
    track_starts_on: date | None
    prices: BillingPricesOut
    # Whether the business is asked where its receipts go (MEH-3180).
    receipts_open: bool
    receipt_details: BillingReceiptDetailsOut | None


class BillingTrackIn(BaseModel):
    track: BillingTrackName
    # The price list on the screen when the button was pressed.
    price_list_version: int
    # The tick on the updated terms. Without it nothing is saved or charged.
    terms_accepted: StrictBool

    @field_validator("terms_accepted")
    @classmethod
    def _accepted(cls, value: bool) -> bool:
        if value is not True:
            raise ValueError(
                "כדי להמשיך צריך לסמן שאתם מאשרים את תנאי השימוש המעודכנים."
            )
        return value


class BillingNoticeOut(BaseModel):
    sent_on: date
    ends_on: date


# ---------- MEH-3180 stage 4: the monthly summary and a reported booking ----------

BillingStatementStatusName = Literal[
    "draft", "sent", "due", "paid", "unpaid", "nothing_due"
]


class BillingStatementOut(BaseModel):
    id: UUID
    month: str  # "YYYY-MM"
    status: BillingStatementStatusName
    bookings: int
    value_agorot: int
    threshold_agorot: int
    commission_agorot: int
    subscription_fee_agorot: int
    # What was taken off after the summary was sent; never above 0.
    adjustment_agorot: int
    total_agorot: int
    # The last day to report a booking; None before the email left.
    report_until: date | None
    can_report: bool
    # Reports still waiting for the admin's answer.
    open_reports: int


class BillingReceiptOut(BaseModel):
    """A document on a payment to Mehamakor, or on money returned."""

    id: UUID
    kind: Literal["receipt", "refund"]
    number: str
    issued_on: date
    amount_agorot: int
    month: str | None  # "YYYY-MM"; None = not about one month
    document_url: str


# A NUL byte would pass here and fail at the database write.
_NO_NUL = r"^[^\x00]*$"


class BillingReportOut(BaseModel):
    status: Literal["open", "accepted", "rejected"]
    reason: str
    # What the business says it gave back; null = the booking did not happen.
    refunded_agorot: int | None
    answer: str | None


class BillingStatementRowOut(BaseModel):
    """One counted booking: its item and date, never who booked."""

    id: UUID
    kind: str
    name: str | None
    counted_at: datetime
    quantity: int
    value_agorot: int
    commission_agorot: int
    # Cancelled, or taken off after a report, once the summary was out.
    cancelled: bool
    report: BillingReportOut | None


class BillingStatementDetailOut(BillingStatementOut):
    rows: list[BillingStatementRowOut]


class BillingReportIn(BaseModel):
    event_id: UUID
    # Given back to the customer, all of it or a part. Left out = the booking
    # did not take place.
    refunded_agorot: int | None = Field(default=None, gt=0)
    reason: str = Field(max_length=1000, pattern=_NO_NUL)

    _letters = field_validator("reason")(_min_letters_validator)


class AdminBillingStatementOut(BillingStatementOut):
    business: str


class AdminBillingReportOut(BaseModel):
    id: UUID
    business: str
    month: str
    kind: str
    name: str | None
    counted_at: datetime
    value_agorot: int
    refunded_agorot: int | None
    reason: str
    reported_on: date


class AdminBillingStatementsOut(BaseModel):
    month: str
    statements: list[AdminBillingStatementOut]
    # Of every month, oldest first.
    reports: list[AdminBillingReportOut]


class AdminBillingAnswerIn(BaseModel):
    accept: bool
    answer: str = Field(max_length=1000, pattern=_NO_NUL)

    _letters = field_validator("answer")(_min_letters_validator)


class AdminBillingLowerIn(BaseModel):
    amount_agorot: int = Field(gt=0)
    reason: str = Field(max_length=1000, pattern=_NO_NUL)
    # The total on the screen when the button was pressed.
    seen_total_agorot: int

    _letters = field_validator("reason")(_min_letters_validator)


# ---------- MEH-3180: the running account ----------


class AdminPaymentOut(BaseModel):
    id: UUID
    # What arrived, as a positive sum.
    amount_agorot: int
    paid_on: date
    way: str
    reference: str
    # Written by mistake and taken back.
    reversed: bool


class AdminAccountOut(BaseModel):
    """One business that was charged, also after its page was deleted."""

    producer_ref: UUID
    business: str
    # Negative = money in the business's favour.
    balance_agorot: int
    # The open bill; null = none is open, or it was not sent yet.
    due_on: date | None
    payments: list[AdminPaymentOut]


class AdminPaymentIn(BaseModel):
    amount_agorot: int = Field(gt=0, le=pricing.MAX_PAYMENT_AGOROT)
    paid_on: date
    way: Literal["card", "bit", "transfer", "other"]
    # The payment's own number, so that writing it twice is one payment.
    reference: str = Field(min_length=1, max_length=60, pattern=_NO_NUL)

    @field_validator("reference")
    @classmethod
    def _trimmed(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("חסר מספר אסמכתא")
        return value.strip()
