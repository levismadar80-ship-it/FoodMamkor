"""
Module:   pricing
Purpose:  The server's copy of the price list (ADR-042) and the fee
          calculations billing needs. Money is in agorot, as ints.
Touches:  nothing — pure data and pure functions; reads the Israel clock to
          pick the list in force today.
Does NOT: charge anyone (nothing is billed in the launch phase), own the
          WORDS (frontend/messages) or the rules (ADR-042). The numbers here
          mirror `frontend/lib/pricing.js` and `docs/PRICING.md`;
          tests/test_meh3179_pricing_mirror.py fails when the three differ.
Related:  frontend/lib/pricing.js (the site's copy) · docs/PRICING.md ·
          app/services/billing_ledger.py · app/services/billing_statement.py.
History:  MEH-3179 (creation, 2026-11-14) · MEH-3180 (the list in force is
          chosen by its date; fractional percents; the notice switch,
          2026-12-23).
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from typing import Final

from app.utils.clock import israel_today

AGOROT_PER_SHEKEL: Final = 100


@dataclass(frozen=True)
class PriceList:
    version: int
    effective_from: str
    subscription_monthly_agorot: int
    subscription_yearly_agorot: int
    # A percent may have a fraction (4.5). int | float, never a string.
    paid_booking_percent: float
    rescue_bag_fee_agorot: int
    # A subscriber pays the subscription and these reduced rates (no monthly cap).
    subscriber_booking_percent: float
    subscriber_bag_fee_agorot: int
    # The first PAID bookings of a month, up to this amount, carry no commission.
    threshold_paid_bookings_agorot: int
    # A month's charge below this is not collected; it joins the next month's.
    min_charge_agorot: int
    notice_days: int
    # MEH-3197: months a launch-period joiner pays the subscriber's rates
    # without a subscription; days to report a wrong count; notice of a change.
    launch_joiner_months: int
    dispute_days: int
    price_change_notice_days: int
    # Days without commission for a business that joins after charging started.
    trial_days: int
    # The day the site first showed this list, when it is not `effective_from`.
    # The price page prints it («המחירון נכון ל-…»); no sum is computed from it.
    published_on: str | None = None


# CHANGING A PRICE (docs/PRICING.md «איך משנים מחיר»). DO NOT edit a version a
# business may already have agreed to: add the next version with its own
# `effective_from`, at least price_change_notice_days ahead (business terms §4
# «change»). From that day price_list_on() and the site (lib/pricing.js) use it.
# A business that already pays moves to it only after its own email
# (PRICE_CHANGES_TO_ANNOUNCE), and a booking counted before keeps its old rate.
PRICE_LISTS: Final[dict[int, PriceList]] = {
    1: PriceList(
        version=1,
        effective_from="2026-11-14",
        subscription_monthly_agorot=49 * AGOROT_PER_SHEKEL,
        subscription_yearly_agorot=490 * AGOROT_PER_SHEKEL,
        paid_booking_percent=5,
        rescue_bag_fee_agorot=2 * AGOROT_PER_SHEKEL,
        subscriber_booking_percent=2,
        subscriber_bag_fee_agorot=1 * AGOROT_PER_SHEKEL,
        threshold_paid_bookings_agorot=1000 * AGOROT_PER_SHEKEL,
        min_charge_agorot=20 * AGOROT_PER_SHEKEL,
        notice_days=60,
        launch_joiner_months=12,
        dispute_days=14,
        price_change_notice_days=60,
        trial_days=90,
    ),
    # Sapir 23/12/2026: a subscriber pays 3%, not 2%, every business alike.
    # business terms §4 «change» asks for price_change_notice_days of written notice. Nobody
    # is charged yet, and the notice before billing starts (notice_days, §4
    # «launch») names the prices of the list charged, so 3% is told in writing
    # before anyone pays it. It needs no line in PRICE_CHANGES_TO_ANNOUNCE.
    # Sapir 25/12/2026, before this list was released: the first 500 shekels of a
    # month carry no commission, not 1,000, and the site shows this list from the
    # release on, not from 1/1/2027. A list starts on the 1st of a month, so it
    # counts from 1/12 (nothing was charged in December), and `published_on` is the
    # day of the release that shows it. Release on another day: change it here and
    # run scripts/shared_constants.py (docs/RELEASE_CHECKLIST.md).
    2: PriceList(
        version=2,
        effective_from="2026-12-01",
        subscription_monthly_agorot=49 * AGOROT_PER_SHEKEL,
        subscription_yearly_agorot=490 * AGOROT_PER_SHEKEL,
        paid_booking_percent=5,
        rescue_bag_fee_agorot=2 * AGOROT_PER_SHEKEL,
        subscriber_booking_percent=3,
        subscriber_bag_fee_agorot=1 * AGOROT_PER_SHEKEL,
        threshold_paid_bookings_agorot=500 * AGOROT_PER_SHEKEL,
        min_charge_agorot=20 * AGOROT_PER_SHEKEL,
        notice_days=60,
        launch_joiner_months=12,
        dispute_days=14,
        price_change_notice_days=60,
        trial_days=90,
        published_on="2026-12-26",
    ),
}

# The versions whose written notice of a change (business terms §4 «change») may go out.
# The daily run emails every business that pays, or is about to, so a version
# is added here only after Sapir approved the numbers and read the email. Until
# a business was told, it stays on the prices it was told (price_list_told).
# A list that raises a price is never sent, so nobody ever pays it: before the
# first rise, build the approval that §4 «change» asks for.
PRICE_CHANGES_TO_ANNOUNCE: tuple[int, ...] = ()

# THE SWITCH (MEH-3180). "launch" = nothing is billed and every paid tool is
# open to every business, whatever its billing state. "billing" = a business
# whose state is `page_only` or `unpaid` cannot open NEW paid bookings
# (app/services/capabilities.py). It is a constant on purpose, not an
# environment variable: turning billing on is a reviewed change with Sapir's
# approval, never a setting someone flips in a console.
# Typed `str`, not Final: tests switch it on to prove the gate closes.
BILLING_PHASE: str = "launch"
BILLING_PHASES: Final = ("launch", "billing")
# The first Israel day anyone is charged for. Set in the change that moves the
# phase, to the day it goes live, and never moved later. A notice may run out before the
# phase moves, and until then the site says that nothing is charged; None =
# no day counts for anybody. tests/test_meh3180_charging_from.py.
CHARGING_FROM: date | None = None

# MEH-3180 stage 3: may the written notice of business terms §4 go out? It has to be
# sent notice_days BEFORE the phase moves, so it has its own switch, and like
# BILLING_PHASE it is a constant: opening it is Sapir's decision and a reviewed
# change. False = the admin's button answers 409 and no email leaves. It stays
# False while NOTICE_BLOCKERS, below, lists anything.
BILLING_NOTICES_OPEN: bool = False

# MEH-3180: may a business be asked to pay, and may the admin write down what it
# paid (services/billing_payments.py)? False = no bill is opened and the
# payment routes answer 409. The charges and credits of the running account
# (services/billing_account.py) are written whenever a month closes, which
# BILLING_NOTICES_OPEN holds.
PAYMENT_REQUESTS_OPEN: bool = False
# May a bill's payment link take Bit? The company must be able to
# (services/billing_provider.py), but Tax Authority circular 24/2004, 2.5.3 lets a
# receipt with a secured signature go by email for a card, a crossed cheque or a
# bank transfer only, and whether Bit is a transfer is an open question to them
# (29/12/2026). A Bit payment that arrived is written down by hand either way.
BIT_BY_LINK: bool = False
# A typing mistake, not a payment: far over any bill.
MAX_PAYMENT_AGOROT: Final = 100_000 * AGOROT_PER_SHEKEL
# The days a business has to pay, from the day its bill was sent (29/12/2026).
# Not dispute_days: those run before the bill, from the monthly summary. The
# sentence that names them to a business waits for Sapir.
BILL_DUE_DAYS: Final = 14
# Do new paid orders stop for a business that owes, UNPAID_SETTLE_DAYS after a
# reminder (services/billing_debt.py; decided 29/12/2026)? Off, and it stays
# off until business terms §4 «unpaid» says so: today they promise that a
# business that owes keeps getting order requests
# (tests/test_meh3180_debt_stop.py). A smaller debt than this never stops.
DEBT_STOPS_ORDERS: bool = False
DEBT_STOPS_FROM_AGOROT: Final = 20 * AGOROT_PER_SHEKEL

# MEH-3180: does «סיכום החודש» tell a business how many orders it accepted and
# then cancelled? Opens together with the charging (Sapir, 24/12/2026).
CANCELLATIONS_SHOWN: bool = False

# The wording a business ticks to get its receipts by email
# (dashboard.producer.billing.receipts.consent in frontend/messages). Kept on
# each consent (billing_receipt_details). Change it with the sentence, never
# alone: frontend/__tests__/ReceiptConsentVersion.test.js holds the two together.
RECEIPT_CONSENT_VERSION: Final = "2026-12-24"

# A confirmed order the business never marked is counted two days after a
# reminder (services/billing_unmarked_orders.py; Sapir, 24/12/2026). The price
# page and business terms §4 say so only while this is True. False while
# SWITCH_ON_BLOCKERS lists the reminder text.
UNMARKED_ORDERS_COUNT: bool = False

# May the customer say what happened with an order, and is she emailed when it
# is marked «לא הגיע» (services/product_order_buyer_answer.py; Sapir,
# 24/12/2026)? False = the page asks nothing, the route is 404, no email.
BUYER_REPORTS_OPEN: bool = False

# The first day after the launch period (Israel date). None = it still runs, so
# every business is a launch joiner (business terms §4 «early»). Set once, with the date the
# price page publishes price_change_notice_days ahead.
LAUNCH_OVER_FROM: date | None = None
# The day the price page began to show that date. The page shows it from this
# day until the launch is over (frontend/lib/pricing.js launchEnd). Both are set
# in the same change; tests/test_meh3180_launch_end.py holds the notice between
# them and that the page has a sentence to show.
LAUNCH_END_PUBLISHED_ON: date | None = None

# MEH-3180: known holes that cost nothing while nothing is charged and must be
# closed before the switch moves. A test keeps BILLING_PHASE at "launch" while
# this is not empty; remove a line only in the change that fixes it.
SWITCH_ON_BLOCKERS: Final[tuple[str, ...]] = (
    # MEH-4459: site copy and the chat prompt still promise «בתקופת ההשקה»
    # (free tools during the launch). Those sentences turn false the day the
    # phase moves, and nothing renders them by phase. Remove this line only in
    # the change that rewrites or gates every one of them;
    # tests/test_meh4459_launch_copy_blocker.py keeps it here while any remains.
    "launch-copy-still-promises-launch",
    # The operator named in the terms and on /privacy, the licensed dealer
    # behind the receipts and the payment provider's account must be the same
    # person, and an accountant has to confirm that arrangement first
    # (23/12/2026). Remove this line only once both hold.
    "operator-name-matches-dealer-and-provider",
    # The reminder about surprise bags and group buys the business never marked
    # (build_unmarked_email in services/billing_unmarked_orders.py) is a draft.
    # Remove this line only once Sapir approved its text.
    "owner-approves-the-unmarked-bags-and-groups-email",
    # MEH-3413: promises in business terms §4 (frontend/messages/he.json
    # «terms_business.sections.pricing») that no code keeps yet. Each one is a promise
    # the switch would break the day it moves; remove a line only in the
    # change that builds it. Classified in tests/test_meh3413_terms11_enforcement.py.
    # §4 «refunded»: a refund the business reported within dispute_days comes
    # off the booking's amount. The report takes the sum
    # (services/billing_report.py report_booking) and the commission follows it;
    # the business's own form has no field for it until Sapir words it.
    "terms11-refund-lowers-the-commission",
    # §4 «receipts»: a receipt after every payment, by email with consent and
    # by post without it. The details and the consent are kept
    # (services/billing_receipt_details.py); nothing issues a receipt yet. A
    # receipt that leaves by email is signed electronically, so it comes from
    # the receipts provider once one is chosen.
    "terms11-receipt-after-every-payment",
    # §4 «unpaid»: a reminder before the paid tools close. No reminder exists.
    "terms11-unpaid-reminder",
    # §4 «early»: the end of the launch period is published on the price page
    # price_change_notice_days ahead. The page shows LAUNCH_OVER_FROM from
    # LAUNCH_END_PUBLISHED_ON, but the sentence around the date
    # («pricing.page.early_ends» in frontend/messages) waits for Sapir's words,
    # and the date is hers to set. The line goes when both are there.
    "terms11-launch-end-published",
    # /privacy says an address is kept only until the email leaves, and that a
    # deleted account's details go at once (frontend/messages privacy). The
    # last summary of a page that was deleted keeps its address for up to 90
    # days (services/billing_closing.py ADDRESS_KEPT). The sentence is Sapir's.
    "privacy-names-the-last-summary-address",
    # MEH-4843: business terms §4 «unpaid» names the surprise bag among what
    # closes only since TERMS_VERSION 2026-12v10. A business that
    # accepted an earlier version was never told: the written notice before
    # billing has to say it, or the business accepts the current terms first.
    "terms-bag-closing-not-accepted",
    # Business terms §4 «nochoice», the price page (step3_body, sub_example,
    # early_body), the chat's price_section (services/chat_site_knowledge.py)
    # and the joiner_end email offer a choice of a subscription,
    # and none is sold while SUBSCRIPTION_BLOCKERS is not empty. Either the
    # sale opens or Sapir words them without it (29/12/2026).
    "texts-offer-a-subscription-that-is-not-sold",
    # The words of a bill and of its reminder (services/billing_bills.py
    # BILL_WORDS, REMINDER_WORDS). Until Sapir approves them no bill leaves, so
    # no day to pay runs. Remove this line only with both.
    "owner-approves-the-bill-and-reminder-emails",
    # The billing screen of a business says «עוד לא חויבתם» on a month that is
    # already on its bill (frontend/messages/he.json dashboard.billing status
    # `due`), and nothing there shows the bill or the balance. New words are
    # Sapir's.
    "owner-screen-says-not-charged-on-a-bill",
    # What a real charge can meet (a declined card, no answer, the same webhook
    # twice, a refund) has no test yet, and no run in the provider's sandbox.
    # tests/test_money_scenarios.py lists each one and keeps this line here
    # until all of them have a test.
    "charge-scenarios-tested-and-run-in-sandbox",
)

# MEH-3180: what is missing before a subscription can be SOLD. Charging starts
# with the commission alone (29/12/2026), so these do not hold BILLING_PHASE.
# While this lists anything, billing_track.offered_tracks() offers no
# subscription and choose_track() refuses one; every other track is the
# commission, which none of these lines touches. Remove a line only in the
# change that builds it.
SUBSCRIPTION_BLOCKERS: tuple[str, ...] = (
    # business terms §4 «cancel»: cancel any time; a yearly plan refunds the remaining full
    # months. services/billing_statement.py computes both; no subscription
    # flow exists.
    "terms11-cancel-and-refund",
    # A yearly plan whose year is over: nothing renews or closes its track, so
    # the month after it would be charged at the rate without a subscription,
    # which the business never approved (services/billing_statement.py).
    "yearly-plan-ends-or-renews",
    # The track a business chose starts the day after its notice, and a month
    # whose subscription starts before CHARGING_FROM is refused by the
    # calculation (services/billing_statement.py _refuse_double_payment). The
    # start has to follow the later of the two days.
    "subscription-starts-before-charging-does",
)

# What the first written notice still lacks. It leaves notice_days BEFORE the
# phase moves, so SWITCH_ON_BLOCKERS does not hold it back; a test keeps
# BILLING_NOTICES_OPEN False while this is not empty.
NOTICE_BLOCKERS: Final[tuple[str, ...]] = (
    # The words about approving the payment terms (services/billing_notice.py,
    # dashboard.producer.billing) were written on 24/12/2026 without Sapir
    # reading them. They are read before the first business gets them.
    "owner-reads-the-notice-emails-and-the-billing-page",
)


# MEH-3189: the exempt-dealer (עוסק פטור) turnover ceiling, in agorot, by the
# year it is in force. One row per year, never edited afterwards (MEH-3739):
# the 2027 row must not change what December 2026 is measured against.
# Source: the Tax Authority's VAT amounts table
# (gov.il/he/pages/vat-rate-amount-new; 2026 read 21/11 and 23/12/2026; 2027
# read 1/1/2027, page updated 31/12/2026). Every January add the new year's
# row, on or after 1 January, with the amount from that table.
# MEH-4406: nobody has to remember it. LEGACY(2028-01-31, MEH-4406): the
# 2028 row is added here; from 1/2/2028 scripts/checks/legacy-expiry-check.sh
# fails CI until it does, and the new date moves the marker a year on.
# The admin screen shows the year next to it, so a stale amount is visible.
# frontend/lib/pricing-calculator.js holds the newest row for the pricing
# calculator (MEH-3739); frontend/__tests__/PricingCeilingSync.test.js fails
# when they differ.
# A constant on purpose, not an env var (same reason as BILLING_PHASE).
EXEMPT_DEALER_CEILINGS_AGOROT: Final[dict[int, int]] = {
    2026: 12_283_300,
    2027: 12_449_300,
}
# The admin is warned at these shares of the ceiling, lowest first.
EXEMPT_DEALER_ALERT_PERCENTS: Final[tuple[int, ...]] = (70, 90)


def exempt_dealer_ceiling(year: int) -> tuple[int, int]:
    """The (year, agorot) row that applies to `year`.

    A year whose amount is not published yet gets the last one before it; the
    returned year lets the screen say so. A year before the table gets the first.
    """
    table = EXEMPT_DEALER_CEILINGS_AGOROT
    row = max((y for y in table if y <= year), default=min(table))
    return row, table[row]


def joined_in_launch(joined_on: date, launch_over_from: date | None) -> bool:
    """business terms §4 «early»: who gets the launch joiner's reduced rate.
    The one rule: the charge (services/billing_statement.py) and what the admin
    is told to expect (services/billing_summary.py) both ask here. None = the
    launch still runs."""
    return launch_over_from is None or joined_on < launch_over_from


def billing_is_on() -> bool:
    return BILLING_PHASE == "billing"


def payments_are_open() -> bool:
    """May a business be asked for money? Never before the phase moves, so
    every line of SWITCH_ON_BLOCKERS holds this too."""
    return PAYMENT_REQUESTS_OPEN and billing_is_on()


def price_list_on(day: date) -> PriceList:
    """The price list in force on an Israel calendar day: the newest one that
    has taken effect. A day before the first list gets the first list."""
    ordered = [PRICE_LISTS[v] for v in sorted(PRICE_LISTS)]
    in_force = [pl for pl in ordered if pl.effective_from <= day.isoformat()]
    return in_force[-1] if in_force else ordered[0]


def price_list_told(told: Sequence[tuple[int, date]], day: date) -> PriceList:
    """The list one business pays by on `day`. `told` holds a (version, first
    day it applies) pair for every written notice the business got: a list it
    was not told about does not apply to it (§4 «change»). Before the first of
    those days nothing is charged, and the published list is shown."""
    versions = [version for version, first in told if first <= day]
    return PRICE_LISTS[max(versions)] if versions else price_list_on(day)


def raises_a_price(old: PriceList, new: PriceList) -> bool:
    """Would any business pay more on `new`? §4 «change»: a rise applies only
    to a business that approved it, and nothing asks for that approval yet."""
    return (
        new.threshold_paid_bookings_agorot < old.threshold_paid_bookings_agorot
        or any(
            getattr(new, price) > getattr(old, price)
            for price in (
                "subscription_monthly_agorot",
                "subscription_yearly_agorot",
                "paid_booking_percent",
                "subscriber_booking_percent",
                "rescue_bag_fee_agorot",
                "subscriber_bag_fee_agorot",
            )
        )
    )


def current_price_list() -> PriceList:
    return price_list_on(israel_today())


def percent_of(base_agorot: int, percent: float) -> int:
    """`percent` of an amount, rounded half up to a whole agora. Decimal, so
    a fractional percent (4.5) never picks up a binary rounding error."""
    exact = Decimal(base_agorot) * Decimal(str(percent)) / 100
    return int(exact.quantize(Decimal(1), rounding=ROUND_HALF_UP))


def booking_fee_agorot(base_agorot: int, price_list: PriceList | None = None) -> int:
    """The commission on one paid booking, rounded half up to a whole agora."""
    pl = price_list or current_price_list()
    if base_agorot <= 0:
        return 0
    return percent_of(base_agorot, pl.paid_booking_percent)


def rescue_bag_fee_agorot(quantity: int, price_list: PriceList | None = None) -> int:
    """The fixed fee for `quantity` collected rescue bags."""
    pl = price_list or current_price_list()
    return max(quantity, 0) * pl.rescue_bag_fee_agorot


def subscriber_booking_fee_agorot(
    base_agorot: int, price_list: PriceList | None = None
) -> int:
    """The reduced commission a subscriber pays on one paid booking."""
    pl = price_list or current_price_list()
    if base_agorot <= 0:
        return 0
    return percent_of(base_agorot, pl.subscriber_booking_percent)


def subscriber_bag_fee_agorot(
    quantity: int, price_list: PriceList | None = None
) -> int:
    """The reduced fixed fee a subscriber pays for `quantity` collected bags."""
    pl = price_list or current_price_list()
    return max(quantity, 0) * pl.subscriber_bag_fee_agorot


def subscriber_fee_agorot(
    kind: str, quantity: int, base_agorot: int, price_list: PriceList
) -> int:
    """The reduced fee of one ledger row: per bag for a rescue bag, a percent
    for every other kind."""
    if kind == "rescue_bag":
        return subscriber_bag_fee_agorot(quantity, price_list)
    return subscriber_booking_fee_agorot(base_agorot, price_list)


def fees_above_threshold(
    rows: Sequence[tuple[str, int, int, int]], threshold_agorot: int
) -> list[int]:
    """What each booking of a month pays, given (kind, quantity, amount, fee) in
    the order they were counted: the first `threshold_agorot` of the month carry
    no commission and only what is above them does (Sapir, 25/12/2026).

    The booking that crosses the line pays on its part above it, half up to an
    agora. A bag's fee is fixed, so it is never split: a bag pays only if what
    was counted before it had already reached the threshold."""
    due, running = [], 0
    for kind, quantity, amount, fee in rows:
        if kind == "rescue_bag":
            bags = max(quantity, 1)
            paying = sum(
                running + amount * n // bags >= threshold_agorot for n in range(bags)
            )
            due.append(fee * paying // bags)
        elif amount > 0:
            above = min(max(running + amount - threshold_agorot, 0), amount)
            due.append((fee * above * 2 + amount) // (amount * 2))
        else:
            due.append(0)
        running += amount
    return due
