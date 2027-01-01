"""
Module:   billing_summary
Purpose:  Read the billable-events ledger: what one business got through the
          site in a month, and — for the admin — which businesses passed the
          results threshold and for how many months in a row.
Touches:  billable_events, producers, billing_notices (read only).
Does NOT: write, charge or notify. A month is an ISRAEL calendar month.
          Voided rows are never counted.
Related:  app/services/billing_ledger.py (the writer) · app/pricing.py ·
          app/routers/billing.py
History:  MEH-3181 (creation, 2026-11-14); MEH-3189 (year-to-date income
          against the exempt-dealer ceiling, 2026-11-21).
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import date, datetime
from typing import Any, NamedTuple
from uuid import UUID

from sqlalchemy.orm import Session, load_only

from app.models.billing import BILLABLE_KINDS, BillableEvent
from app import pricing
from app.models.models import Producer
from app.pricing import PriceList, subscriber_fee_agorot
from app.services import billing_track
from app.services.billing_refund import left_after_refund
from app.utils.clock import ISRAEL_TZ, israel_today

# billing_track.every_list_told()
ToldLists = Mapping[UUID, Sequence[tuple[int, date]]]

# How far back the admin view looks when it counts months in a row.
STREAK_LOOKBACK_MONTHS = 6
# The history the admin screen lists reads the same months as the streak; the
# screen and docs/DATA.md say "the month and the five before it".
HISTORY_MONTHS = STREAK_LOOKBACK_MONTHS
# Sapir is told «הגיע הזמן» when this many businesses were over the threshold
# two months in a row (her standing ask, 14/11/2026). A signal, not a switch.
START_BILLING_BUSINESSES = 10
START_BILLING_MONTHS = 2
# ...and when the month's expected commission reaches this much. A business at
# exactly the free amount is «over» and pays nothing, so ten of them can bring
# in 0. 300 shekels: decided 29/12/2026 on Sapir's word («מאשרת מה שהוא יחליט»).
# The provider's costs come off it once a provider is chosen. None = not asked.
START_BILLING_MIN_COMMISSION_AGOROT: int | None = 30_000

# The ledger starts in 2026; the upper bound only keeps datetime() in range.
MIN_YEAR = 2020
MAX_YEAR = 2100


@dataclass(frozen=True)
class Month:
    year: int
    month: int

    @classmethod
    def current(cls) -> "Month":
        today = israel_today()
        return cls(today.year, today.month)

    @classmethod
    def parse(cls, text: str) -> "Month":
        """`YYYY-MM` → Month. Raises ValueError on anything else."""
        year_text, _, month_text = text.partition("-")
        if len(year_text) != 4 or len(month_text) != 2:
            raise ValueError(text)
        if not (year_text.isascii() and month_text.isascii()):
            raise ValueError(text)  # int() would also take non-ASCII digits
        first = date(int(year_text), int(month_text), 1)  # validates the range
        # A far year passes date() and then overflows in next().start().
        if not MIN_YEAR <= first.year <= MAX_YEAR:
            raise ValueError(text)
        return cls(first.year, first.month)

    def previous(self) -> "Month":
        return (
            Month(self.year - 1, 12)
            if self.month == 1
            else Month(self.year, self.month - 1)
        )

    def next(self) -> "Month":
        return (
            Month(self.year + 1, 1)
            if self.month == 12
            else Month(self.year, self.month + 1)
        )

    def start(self) -> datetime:
        """The first instant of the month on the Israel clock."""
        return datetime(self.year, self.month, 1, tzinfo=ISRAEL_TZ)

    def price_list(self, told: Sequence[tuple[int, date]] = ()) -> PriceList:
        """The list the threshold is judged by: the one in force on the 1st, or
        the one a business was `told` of. A change mid-month waits a month. The
        subscription fee in summarize() is an estimate by the same list; what a
        subscriber owes is by the day its paid period begins, and a yearly plan
        keeps its own list (services/billing_statement.py)."""
        return pricing.price_list_told(told, self.start().date())

    def label(self) -> str:
        return f"{self.year:04d}-{self.month:02d}"


def _bookings(kind: str, quantity: int) -> int:
    """One rescue ORDER can hold several bags, and each collected bag is a
    booking; every other row is one booking whatever its quantity."""
    return quantity if kind == "rescue_bag" else 1


class MonthFacts(NamedTuple):
    """One business in one month."""

    bookings: int
    value_agorot: int
    # The plain commission, whoever the business is.
    commission_agorot: int
    # What it would really pay: a launch joiner pays the subscriber's rates.
    expected_agorot: int


_NOTHING = MonthFacts(0, 0, 0, 0)


def _in_month(month: Month) -> tuple[Any, Any, Any]:
    return (
        BillableEvent.status == "counted",
        BillableEvent.occurred_at >= month.start(),
        BillableEvent.occurred_at < month.next().start(),
    )


def summarize(db: Session, producer_id: UUID, month: Month) -> dict[str, Any]:
    """One business, one month: bookings, their value, and what it would cost."""
    rows = (
        db.query(
            BillableEvent.kind,
            BillableEvent.quantity,
            BillableEvent.base_amount_agorot,
            BillableEvent.fee_agorot,
            BillableEvent.price_list_version,
            BillableEvent.refunded_agorot,
        )
        .filter(BillableEvent.producer_id == producer_id, *_in_month(month))
        .order_by(BillableEvent.occurred_at, BillableEvent.id)
        .all()
    )
    pl = month.price_list(billing_track.lists_told(db, producer_id))
    per_kind = {kind: {"bookings": 0, "value_agorot": 0} for kind in BILLABLE_KINDS}
    plain: list[tuple[str, int, int, int]] = []
    reduced: list[tuple[str, int, int, int]] = []
    for row in rows:
        kind = row.kind
        quantity, base, fee = left_after_refund(row)
        # A booking keeps the rates of the list it was recorded under.
        row_list = pricing.PRICE_LISTS[row.price_list_version]
        bookings = _bookings(kind, quantity)
        per_kind[kind]["bookings"] += bookings
        per_kind[kind]["value_agorot"] += base
        less = subscriber_fee_agorot(kind, quantity, base, row_list)
        plain.append((kind, quantity, base, fee))
        reduced.append((kind, quantity, base, less))
    total = sum(v["bookings"] for v in per_kind.values())
    # The threshold is the month's PAID value, not a count: a free sign-up
    # has no amount and never moves a business over it.
    value = sum(v["value_agorot"] for v in per_kind.values())
    threshold = pl.threshold_paid_bookings_agorot
    plain_fee = sum(pricing.fees_above_threshold(plain, threshold))
    reduced_fee = sum(pricing.fees_above_threshold(reduced, threshold))
    return {
        "month": month.label(),
        "phase": pricing.BILLING_PHASE,
        "bookings": total,
        "value_agorot": value,
        "by_kind": [{"kind": kind, **per_kind[kind]} for kind in BILLABLE_KINDS],
        "threshold_agorot": threshold,
        "over_threshold": value >= threshold,
        "fee_without_subscription_agorot": plain_fee,
        "fee_with_subscription_agorot": pl.subscription_monthly_agorot + reduced_fee,
        "charged_agorot": 0,
        "price_list_version": pl.version,
    }


def _bookings_by_business(
    db: Session, month: Month, told: ToldLists
) -> dict[UUID, MonthFacts]:
    """producer_id → its month, real businesses only. Both commissions are on
    the part above the threshold that applied to that business."""
    joined_on: Any = (Producer.created_at, Producer.owner_joined_on)
    rows = (
        db.query(BillableEvent, Producer)
        .join(Producer, Producer.id == BillableEvent.producer_id)
        # REUSES: services/producer_listing.py:95 (not_test_producer) — written out
        # here because importing that module drags half the app into this
        # file's strict type check.
        .filter(Producer.is_test.is_(False), *_in_month(month))
        # Counted order: it decides which bookings are under the threshold.
        .order_by(BillableEvent.occurred_at, BillableEvent.id)
        .options(load_only(*joined_on))
    )
    plain: dict[UUID, list[tuple[str, int, int, int]]] = defaultdict(list)
    expected: dict[UUID, list[tuple[str, int, int, int]]] = defaultdict(list)
    ended = {
        pid for (pid,) in billing_track.joiner_rate_ended(db, month.start().date())
    }
    for event, producer in rows:
        quantity, base, fee = left_after_refund(event)
        booked = (event.kind, quantity, base)
        plain[producer.id].append((*booked, fee))
        if producer.id not in ended and billing_track.is_launch_joiner(producer):
            fee = subscriber_fee_agorot(
                *booked, pricing.PRICE_LISTS[event.price_list_version]
            )
        expected[producer.id].append((*booked, fee))
    return {
        pid: MonthFacts(
            sum(_bookings(kind, quantity) for kind, quantity, _, _ in paid),
            sum(value for _, _, value, _ in paid),
            sum(pricing.fees_above_threshold(paid, _threshold(told, pid, month))),
            sum(
                pricing.fees_above_threshold(
                    expected[pid], _threshold(told, pid, month)
                )
            ),
        )
        for pid, paid in plain.items()
    }


def start_ready(businesses: int, expected_agorot: int) -> bool:
    """Is it time to start charging? The one rule: the monthly email
    (billing_start_signal) and the admin screen both read its answer."""
    least = START_BILLING_MIN_COMMISSION_AGOROT
    return businesses >= START_BILLING_BUSINESSES and (
        least is None or expected_agorot >= least
    )


def overview(db: Session, month: Month) -> dict[str, Any]:
    """Every business with a counted booking in `month`, highest value first."""
    # The month and the ones before it, newest first. One read per month feeds
    # both the streak and the history (shadow billing).
    months: list[Month] = [month]
    while len(months) < HISTORY_MONTHS:
        months.append(months[-1].previous())
    # Each month is judged by the amount that applied to the business in it
    # (MEH-3180): a price change it was not told about does not count for it.
    told = billing_track.every_list_told(db)
    by_month = {m.label(): _bookings_by_business(db, m, told) for m in months}
    this_month = by_month[month.label()]

    # Months in a row at or over the threshold, ending with `month`.
    streak = {pid: 0 for pid in this_month}
    still_running = set(this_month)
    for cursor in months:
        counts = by_month[cursor.label()]
        still_running = {
            pid
            for pid in still_running
            if counts.get(pid, _NOTHING).value_agorot >= _threshold(told, pid, cursor)
        }
        if not still_running:
            break
        for pid in still_running:
            streak[pid] += 1

    history = [
        {
            "month": m.label(),
            "businesses": len(by_month[m.label()]),
            "businesses_over_threshold": sum(
                1
                for pid, facts in by_month[m.label()].items()
                if facts.value_agorot >= _threshold(told, pid, m)
            ),
            "value_agorot": sum(
                facts.value_agorot for facts in by_month[m.label()].values()
            ),
            # The same rule as a row's would_pay_agorot, summed over the month.
            "would_pay_total_agorot": _would_pay(by_month[m.label()]),
        }
        for m in months
    ]

    names: dict[UUID, str] = {}
    if this_month:
        found = db.query(Producer.id, Producer.name).filter(
            Producer.id.in_(list(this_month))
        )
        names = {pid: name for pid, name in found}
    rows: list[dict[str, Any]] = [
        {
            "producer_id": pid,
            "name": names.get(pid, ""),
            "bookings": facts.bookings,
            "value_agorot": facts.value_agorot,
            "over_threshold": facts.value_agorot >= _threshold(told, pid, month),
            "months_over_in_a_row": streak[pid],
            # What the month WOULD cost without a subscription: the commission
            # on the part above the threshold.
            "would_pay_agorot": facts.commission_agorot,
        }
        for pid, facts in this_month.items()
    ]
    rows.sort(key=lambda r: (-r["value_agorot"], r["name"]))
    over_two_months = sum(
        1 for r in rows if r["months_over_in_a_row"] >= START_BILLING_MONTHS
    )
    expected = sum(facts.expected_agorot for facts in this_month.values())
    return {
        "month": month.label(),
        "threshold_agorot": month.price_list().threshold_paid_bookings_agorot,
        "businesses_over_threshold": sum(1 for r in rows if r["over_threshold"]),
        "businesses_over_two_months": over_two_months,
        "start_billing_businesses": START_BILLING_BUSINESSES,
        "start_billing_months": START_BILLING_MONTHS,
        "start_billing_min_commission_agorot": START_BILLING_MIN_COMMISSION_AGOROT,
        "expected_commission_agorot": expected,
        "start_ready": start_ready(over_two_months, expected),
        "would_pay_total_agorot": sum(r["would_pay_agorot"] for r in rows),
        # "launch" = nothing is charged. The same word summarize() returns.
        "phase": pricing.BILLING_PHASE,
        # MEH-3180: may the admin send the written notice? Off = no button.
        "notices_open": pricing.BILLING_NOTICES_OPEN,
        "payments_open": pricing.payments_are_open(),
        "notice_days": pricing.price_list_on(israel_today()).notice_days,
        "year": year_to_date(db, month, told, known=by_month),
        "history": history,
        "rows": rows,
    }


def _threshold(told: ToldLists, producer_id: UUID, month: Month) -> int:
    """The month's threshold for one business."""
    return month.price_list(told.get(producer_id, ())).threshold_paid_bookings_agorot


def _would_pay(counts: dict[UUID, MonthFacts]) -> int:
    """A month's commission, all businesses together."""
    return sum(facts.commission_agorot for facts in counts.values())


def year_to_date(
    db: Session,
    month: Month,
    told: ToldLists | None = None,
    known: dict[str, dict[UUID, MonthFacts]] | None = None,
) -> dict[str, Any]:
    """MEH-3189: what the site brings in from January to `month`, against the
    exempt-dealer ceiling.

    The income is the commission the ledger computes (the same rule as
    `would_pay_total_agorot`). While BILLING_PHASE is "launch" nothing is
    charged, so this is what WOULD have been charged; the screen says so.
    Subscriptions are not counted: no subscription exists yet (MEH-3182).
    Sapir's other income is not here either; the ceiling counts all of it.
    """
    known = known or {}
    if told is None:
        told = billing_track.every_list_told(db)
    income = 0
    for number in range(1, month.month + 1):
        cursor = Month(month.year, number)
        # Months overview() already read are not read again.
        counts = known.get(cursor.label())
        if counts is None:
            counts = _bookings_by_business(db, cursor, told)
        income += _would_pay(counts)
    ceiling_year, ceiling = pricing.exempt_dealer_ceiling(month.year)
    percent = income * 100 // ceiling
    passed = [p for p in pricing.EXEMPT_DEALER_ALERT_PERCENTS if percent >= p]
    return {
        "year": month.year,
        "income_agorot": income,
        "ceiling_agorot": ceiling,
        "ceiling_year": ceiling_year,
        "percent": percent,
        # The highest warning level reached, 0 when none.
        "alert_percent": passed[-1] if passed else 0,
    }
