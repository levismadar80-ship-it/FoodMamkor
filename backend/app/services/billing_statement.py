# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3180 PR)
"""
Module:   billing_statement
Purpose:  What one business owes for one calendar month, by business terms §4: the
          commission, the subscription fee, and the free months. A pure
          calculation: the same input always gives the same statement.
Touches:  nothing — no database, no clock, no network.
Does NOT: charge, store or send anything (services/billing_month.py does).
          It is not told about disputes: the caller passes only the rows that
          stay.
Related:  app/pricing.py (every number) · app/services/billing_summary.py
          (Month) · docs/PRICING.md (the rules in words) · business terms §4
          (frontend/messages/he.json «terms_business.sections.pricing»).
History:  MEH-3180 (creation, 2026-12-23).

The rules, each held by tests/test_meh3180_monthly_statement.py:
  - The commission is only on the part of the month above the threshold: the
    first bookings of the month, up to that amount, carry none, and each one
    after them pays its own fee (Sapir, 25/12/2026). The threshold is judged
    by the whole Israel calendar month and by the business's list on the 1st.
  - A business's list is the newest one it was told about in writing
    (pricing.price_list_told), so a list it was not told about never applies.
  - A booking keeps the rates of the list it was recorded under.
  - No monthly cap.
  - Nothing is due for a day before `billed_from` (the end of the notice).
  - A booking counted on a day with no approved track is in no sum: not in the
    commission, not toward the threshold (§4 «nochoice»).
  - A launch joiner pays the subscriber's rates with no subscription fee for
    the first `launch_joiner_months` months in which it was charged.
  - A later joiner pays no commission in its first `trial_days` days.
  - A subscription's fee is due when a paid period begins; the reduced rates
    apply to bookings made while it runs. A yearly plan keeps the price and
    the rates it was bought at, the threshold included.
"""

from __future__ import annotations

from calendar import monthrange
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Literal

from app import pricing
from app.pricing import PriceList
from app.services.billing_summary import Month
from app.utils.clock import ISRAEL_TZ

YEARLY_MONTHS = 12


@dataclass(frozen=True)
class Booking:
    """One billable_events row, as the ledger stored it."""

    kind: str
    occurred_at: datetime
    quantity: int
    base_amount_agorot: int
    fee_agorot: int
    price_list_version: int
    status: str = "counted"

    def day(self) -> date:
        return self.occurred_at.astimezone(ISRAEL_TZ).date()


@dataclass(frozen=True)
class Subscription:
    """One paid subscription. `ends_before` is the first day it no longer
    covers; None = still running. A yearly plan covers one year, so a renewal
    is a new Subscription (it may have a new price)."""

    plan: Literal["monthly", "yearly"]
    starts_on: date
    ends_before: date | None = None
    # The list shown when it was bought. None = the one published that day.
    price_list_version: int | None = None

    def bought_at(self) -> PriceList:
        if self.price_list_version is None:
            return pricing.price_list_on(self.starts_on)
        return pricing.PRICE_LISTS[self.price_list_version]

    def end(self) -> date | None:
        if self.plan == "monthly":
            return self.ends_before
        full = add_months(self.starts_on, YEARLY_MONTHS)
        return min(full, self.ends_before) if self.ends_before else full

    def covers(self, day: date) -> bool:
        end = self.end()
        return self.starts_on <= day and (end is None or day < end)

    def fee_agorot(self, month: Month, told: Sequence[tuple[int, date]] = ()) -> int:
        """The fee of the paid period that begins in `month`, if one does. A
        yearly plan cancelled later was still paid for; see cancel_yearly()."""
        begins = _day_in(month, self.starts_on.day)
        if self.plan == "yearly":
            bought = begins == self.starts_on
            return self.bought_at().subscription_yearly_agorot if bought else 0
        if not self.covers(begins):
            return 0
        return pricing.price_list_told(told, begins).subscription_monthly_agorot


@dataclass(frozen=True)
class Account:
    joined_on: date
    # The first day that can be charged: the day after the notice period.
    # None = the business was never given notice, so nothing is due.
    billed_from: date | None = None
    # The first day after the launch period. None = the launch still runs.
    launch_over_from: date | None = None
    # Months charged at the launch joiner's rates BEFORE the month being
    # calculated. Recalculating an old month (a dispute) needs the count as it
    # was then, not today's.
    joiner_months_used: int = 0
    subscriptions: Sequence[Subscription] = ()
    # The price lists it was told about in writing, each with the first day it
    # applies (billing_track.lists_told).
    told: Sequence[tuple[int, date]] = ()

    # The days the owner approved a track for, as (first day, first day after;
    # None = still running). Empty = never approved, so nothing is due.
    approved: Sequence[tuple[date, date | None]] = ()

    def counts(self, day: date) -> bool:
        """Is a booking of this day in the month's sum?"""
        if self.billed_from is None or day < self.billed_from:
            return False
        return any(
            starts <= day and (ends is None or day < ends)
            for starts, ends in self.approved
        )

    def has_counted_day(self, month: Month) -> bool:
        first, after = month.start().date(), month.next().start().date()
        return any(
            starts < after and (ends is None or ends > max(first, starts))
            for starts, ends in self.approved
        )

    def price_list(self, month: Month) -> PriceList:
        """The list that sets the month's threshold: the one on the 1st."""
        first = month.start().date()
        for sub in self.subscriptions:
            if sub.plan == "yearly" and sub.covers(first):
                return sub.bought_at()
        return pricing.price_list_told(self.told, first)

    def is_launch_joiner(self) -> bool:
        return self.launch_over_from is None or self.joined_on < self.launch_over_from

    def has_joiner_rates(self) -> bool:
        months = pricing.price_list_on(self.joined_on).launch_joiner_months
        return self.is_launch_joiner() and self.joiner_months_used < months

    def in_trial(self, day: date) -> bool:
        if self.is_launch_joiner():
            return False
        days = pricing.price_list_on(self.joined_on).trial_days
        return day < self.joined_on + timedelta(days=days)


@dataclass(frozen=True)
class Statement:
    month: str
    # The business's list on the 1st: the threshold's owner.
    price_list_version: int
    bookings: int
    value_agorot: int
    threshold_agorot: int
    over_threshold: bool
    commission_agorot: int
    subscription_fee_agorot: int
    total_agorot: int
    # True = this month is one of the launch joiner's charged months; the
    # caller adds one to joiner_months_used. A month whose commission is under
    # min_charge_agorot is not one.
    uses_joiner_month: bool


def add_months(day: date, months: int) -> date:
    """The same day `months` later, or the last day of a shorter month."""
    index = day.year * 12 + day.month - 1 + months
    return _day_in(Month(index // 12, index % 12 + 1), day.day)


def _day_in(month: Month, day: int) -> date:
    last = monthrange(month.year, month.month)[1]
    return date(month.year, month.month, min(day, last))


def _refuse_double_payment(account: Account, month: Month) -> None:
    """Refuse an account that would charge twice, instead of guessing."""
    subs = sorted(account.subscriptions, key=lambda s: s.starts_on)
    for sub in subs:
        if account.billed_from is None or sub.starts_on < account.billed_from:
            raise ValueError("a subscription starts before the business is billed")
    # A yearly plan cancelled on its first day covers no day (its fee was paid
    # and cancel_yearly() refunds it), so it cannot overlap anything.
    subs = [s for s in subs if s.end() != s.starts_on]
    for earlier, later in zip(subs, subs[1:]):
        end = earlier.end()
        if end is None or later.starts_on < end:
            raise ValueError("two subscriptions overlap")
    if account.has_joiner_rates():
        first, after = month.start().date(), month.next().start().date()
        for sub in subs:
            end = sub.end()
            if sub.starts_on < after and (end is None or end > first):
                raise ValueError("a subscription overlaps the launch joiner's months")


def booking_commission(account: Account, booking: Booking) -> int:
    """One booking's whole commission, as if all of it were above the free amount."""
    day = booking.day()
    if not account.counts(day):
        return 0
    if account.in_trial(day):
        return 0
    rates: PriceList | None = None
    if account.has_joiner_rates():
        rates = pricing.PRICE_LISTS[booking.price_list_version]
    for sub in account.subscriptions:
        if sub.covers(day):
            rates = (
                sub.bought_at()
                if sub.plan == "yearly"
                else pricing.PRICE_LISTS[booking.price_list_version]
            )
    if rates is None:
        return booking.fee_agorot
    return pricing.subscriber_fee_agorot(
        booking.kind, booking.quantity, booking.base_amount_agorot, rates
    )


def counted_fees(
    month: Month, bookings: Sequence[Booking], account: Account
) -> list[tuple[Booking, int]]:
    """The month's counted bookings in the order they happened, each with what
    it pays: only its part above the free amount. Two bookings of the same
    moment keep the order the caller gave them."""
    rows = sorted(
        (
            b
            for b in bookings
            if b.status == "counted"
            and month.start() <= b.occurred_at < month.next().start()
            and account.counts(b.day())
        ),
        key=lambda b: b.occurred_at,
    )
    fees = pricing.fees_above_threshold(
        [
            (b.kind, b.quantity, b.base_amount_agorot, booking_commission(account, b))
            for b in rows
        ],
        account.price_list(month).threshold_paid_bookings_agorot,
    )
    return list(zip(rows, fees))


def monthly_statement(
    month: Month, bookings: Sequence[Booking], account: Account
) -> Statement:
    """What `account` owes for `month`. Rows of other months, voided rows and
    rows of days with no approved track are ignored, so a caller may pass more
    than the month."""
    _refuse_double_payment(account, month)
    pl = account.price_list(month)
    fees = counted_fees(month, bookings, account)
    rows = [b for b, _ in fees]
    value = sum(b.base_amount_agorot for b in rows)
    commission = sum(fee for _, fee in fees)
    subscription_fee = sum(
        s.fee_agorot(month, account.told) for s in account.subscriptions
    )
    return Statement(
        month=month.label(),
        price_list_version=pl.version,
        bookings=sum(b.quantity if b.kind == "rescue_bag" else 1 for b in rows),
        value_agorot=value,
        threshold_agorot=pl.threshold_paid_bookings_agorot,
        over_threshold=value >= pl.threshold_paid_bookings_agorot,
        commission_agorot=commission,
        subscription_fee_agorot=subscription_fee,
        total_agorot=commission + subscription_fee,
        # §4 «early»: a month too small to be collected uses none of them up.
        uses_joiner_month=commission >= pl.min_charge_agorot
        and account.has_joiner_rates(),
    )


def charge_due(months: Sequence[tuple[int, int]]) -> tuple[int, int]:
    """(to collect now, carried on) after the last of `months`, each one
    (total, the list's min_charge_agorot), oldest first. A month's charge under
    the minimum joins the next one until together they reach it (§4 «small»).
    What is carried when a business leaves is never collected.

    Pass the totals of the statements as they were sent, never recalculated ones:
    a changed past month would move what was already collected."""
    due = carried = 0
    for total, minimum in months:
        carried += total
        due = carried if carried >= minimum else 0
        carried -= due
    return due, carried


def monthly_end_after_cancel(starts_on: date, cancelled_on: date) -> date:
    """The `ends_before` of a monthly plan cancelled on a day: it runs to the
    end of the period already paid for. Cancelled before its first day, nothing
    was paid, so it never starts."""
    if cancelled_on < starts_on:
        return starts_on
    periods = 1
    while add_months(starts_on, periods) <= cancelled_on:
        periods += 1
    return add_months(starts_on, periods)


def cancel_yearly(
    starts_on: date, cancelled_on: date, paid_agorot: int
) -> tuple[date, int]:
    """(`ends_before`, refund) of a yearly plan cancelled on a day: the full
    months still ahead are refunded, and the month under way runs out."""
    used = 0
    while used < YEARLY_MONTHS and add_months(starts_on, used) < cancelled_on:
        used += 1
    left = YEARLY_MONTHS - used
    refund = (paid_agorot * left * 2 + YEARLY_MONTHS) // (YEARLY_MONTHS * 2)
    return add_months(starts_on, used), refund
