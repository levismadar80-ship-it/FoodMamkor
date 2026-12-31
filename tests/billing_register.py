"""
Module:   billing_register (data, no tests)
Purpose:  One list of everything that can happen to what a business owes us,
          what follows, who hears of it and what the message says.
          test_billing_register.py checks it against the code: the lists of
          things that can happen are read from the app, every cell is played
          and every message is read as it is sent, never from a «yes» here.
Why:      Sapir 29/12/2026, after the same list for orders found what separate
          checks had missed. Here it found two: a payment taken back stopped
          the orders the same minute, and a bill and its reminder left in one
          morning.
How to add: a new route, job step, email kind, status or caller of the ledger
          fails the test until it has a row here. Something missing is a
          Gap(why): the test fails again once it is closed, so the list cannot
          go stale.
What it cannot do: name a thing that happens outside the code and that nobody
          thought of. STRIPE is the outside list it was compared with.
Related:  _billing_steps.py (how each state and event is played) ·
          test_billing_sequences.py (the same events in a random order) ·
          docs/STATE_MACHINES.md
History:  MEH-3180 (creation)
"""

from dataclasses import dataclass


@dataclass(frozen=True)
class No:
    """Not needed, and why."""

    why: str


@dataclass(frozen=True)
class Gap:
    """Needed and missing. `words`: what the message will have once it is
    there; empty where nothing is written yet."""

    why: str
    words: str = ""


Answer = str | No | Gap
WORDS_WAIT = Gap("the words of the bill and its reminder wait for Sapir")

# ---------- one month's bill: every state with every event ----------

# March is a sign-up of 900 ₪ and an order of 600 ₪, so 50 ₪. A cell is what
# there is after the next morning's run: the summary and its sum, what is owed
# (less than nothing = we owe), the open bill, and after «=>» the emails that
# left. An event that is not written changes nothing: the same as «nothing».
CELLS: dict[str, dict[str, str]] = {
    "not_told": {
        "nothing": "sent 50 | owes 0 => month",
        "signup_cancelled": "sent 5 | owes 0 => month",
        "order_did_not_happen": "sent 20 | owes 0 => month",
        "business_reports": "refused billing_statement_not_found",
        "business_reports_a_refund": "refused billing_statement_not_found",
        "admin_lowers": "refused billing_statement_closed",
        "business_objects": "refused billing_objection_no_bill",
        "pays_all": "refused billing_payment_nothing_charged",
        "pays_a_part": "refused billing_payment_nothing_charged",
        "page_deleted": "sent 50 | owes 0 => page_hidden + last_month",
    },
    "told": {
        "nothing": "sent 50 | owes 0",
        "time_runs_out": "due 50 | owes 50 | bill 50 pay by 30.04 => bill",
        "business_reports": "sent 50, held | owes 0",
        "business_reports_a_refund": "sent 50, held | owes 0",
        "admin_lowers": "sent 40 | owes 0",
        "business_objects": "refused billing_objection_no_bill",
        "pays_all": "refused billing_payment_nothing_charged",
        "pays_a_part": "refused billing_payment_nothing_charged",
        "summary_came_back": "draft 50 | owes 0",
        "page_deleted": "sent 50 | owes 0 => page_hidden",
    },
    "reported": {
        "nothing": "sent 50, held | owes 0",
        "admin_accepts_the_report": "sent 20 | owes 0 => report_answer",
        "admin_rejects_the_report": "sent 50 | owes 0 => report_answer",
        "admin_lowers": "sent 40, held | owes 0",
        "business_objects": "refused billing_objection_no_bill",
        "pays_all": "refused billing_payment_nothing_charged",
        "pays_a_part": "refused billing_payment_nothing_charged",
        "page_deleted": "sent 20 | owes 0 => page_hidden",
    },
    "charged": {
        "nothing": "due 50 | owes 50 | bill 50 pay by 30.04 => bill",
        "time_runs_out": "due 50 | owes 50 | bill 50 pay by 16.05 => bill",
        "signup_cancelled": "due 50 | owes 5",
        "business_reports": "refused billing_report_closed",
        "business_reports_a_refund": "refused billing_report_closed",
        "admin_lowers": "due 40 | owes 40 | bill 40 pay by 30.04 => bill",
        "business_objects": "due 50, held | owes 50 | bill 50 pay by 30.04 => bill",
        "pays_all": "due 50 | owes 0",
        "pays_a_part": "due 50 | owes 40 | bill 40 pay by 30.04 => bill",
        "page_deleted": "due 50 | owes 50 | bill 50 not sent => page_hidden",
    },
    "billed": {
        "nothing": "due 50 | owes 50 | bill 50 pay by 30.04",
        "time_runs_out": "due 50 | owes 50 | bill 50 pay by 30.04, reminded 02.05 => bill_reminder",
        "signup_cancelled": "due 50 | owes 5",
        "business_reports": "refused billing_report_closed",
        "business_reports_a_refund": "refused billing_report_closed",
        "admin_lowers": "due 40 | owes 40 | bill 40 pay by 30.04 => bill",
        "business_objects": "due 50, held | owes 50 | bill 50 pay by 30.04",
        "pays_all": "due 50 | owes 0",
        "pays_a_part": "due 50 | owes 40 | bill 40 pay by 30.04 => bill",
        "bill_came_back": "due 50 | owes 50 | bill 50 not sent",
        "page_deleted": "due 50 | owes 50 | bill 50 pay by 30.04 => page_hidden",
    },
    "part_paid": {
        "nothing": "due 50 | owes 40 | bill 40 pay by 30.04",
        "time_runs_out": "due 50 | owes 40 | bill 40 pay by 30.04, reminded 02.05 => bill_reminder",
        "signup_cancelled": "due 50 | owes -5",
        "business_reports": "refused billing_report_closed",
        "business_reports_a_refund": "refused billing_report_closed",
        "admin_lowers": "due 40 | owes 30 | bill 30 pay by 30.04 => bill",
        "business_objects": "due 50, held | owes 40 | bill 40 pay by 30.04",
        "pays_all": "due 50 | owes 0",
        "pays_a_part": "due 50 | owes 30 | bill 30 pay by 30.04 => bill",
        "payment_taken_back": "due 50 | owes 50 | bill 50 pay by 30.04 => bill",
        "bill_came_back": "due 50 | owes 40 | bill 40 not sent",
        "page_deleted": "due 50 | owes 40 | bill 40 pay by 30.04 => page_hidden",
    },
    "reminded": {
        "nothing": "due 50 | owes 50 | bill 50 pay by 30.04, reminded 02.05",
        "time_runs_out": "due 50 | owes 50 | bill 50 pay by 30.04, reminded 02.05 | ORDERS STOPPED",
        "signup_cancelled": "due 50 | owes 5",
        "business_reports": "refused billing_report_closed",
        "business_reports_a_refund": "refused billing_report_closed",
        "admin_lowers": "due 40 | owes 40 | bill 40 pay by 30.04, reminded 02.05 => bill",
        "business_objects": "due 50, held | owes 50 | bill 50 pay by 30.04, reminded 02.05",
        "pays_all": "due 50 | owes 0",
        "pays_a_part": "due 50 | owes 40 | bill 40 pay by 30.04, reminded 02.05 => bill",
        "bill_came_back": "due 50 | owes 50 | bill 50 not sent",
        "reminder_came_back": "due 50 | owes 50 | bill 50 pay by 30.04",
        "page_deleted": "due 50 | owes 50 | bill 50 pay by 30.04, reminded 02.05 => page_hidden",
    },
    "stopped": {
        "nothing": "due 50 | owes 50 | bill 50 pay by 30.04, reminded 02.05 | ORDERS STOPPED",
        "signup_cancelled": "due 50 | owes 5",
        "business_reports": "refused billing_report_closed",
        "business_reports_a_refund": "refused billing_report_closed",
        "admin_lowers": "due 40 | owes 40 | bill 40 pay by 30.04, reminded 02.05 | ORDERS STOPPED => bill",
        "business_objects": "refused billing_objection_late",
        "pays_all": "due 50 | owes 0",
        "pays_a_part": "due 50 | owes 40 | bill 40 pay by 30.04, reminded 02.05 | ORDERS STOPPED => bill",
        "bill_came_back": "due 50 | owes 50 | bill 50 not sent",
        "reminder_came_back": "due 50 | owes 50 | bill 50 pay by 30.04",
        "page_deleted": "due 50 | owes 50 | bill 50 pay by 30.04, reminded 02.05 => page_hidden",
    },
    "objected": {
        "nothing": "due 50, held | owes 50 | bill 50 pay by 30.04, reminded 02.05",
        "signup_cancelled": "due 50, held | owes 5",
        "business_reports": "refused billing_report_closed",
        "business_reports_a_refund": "refused billing_report_closed",
        "admin_lowers": "due 40, held | owes 40 | bill 40 pay by 30.04, reminded 02.05 => bill",
        "business_objects": "refused billing_objection_once",
        "objection_accepted": "due 20 | owes 20 | bill 20 pay by 30.04, reminded 02.05 => bill",
        "objection_rejected": "due 50 | owes 50 | bill 50 pay by 30.04, reminded 02.05",
        "pays_all": "due 50, held | owes 0",
        "pays_a_part": "due 50, held | owes 40 | bill 40 pay by 30.04, reminded 02.05 => bill",
        "bill_came_back": "due 50, held | owes 50 | bill 50 not sent",
        "reminder_came_back": "due 50, held | owes 50 | bill 50 pay by 30.04",
        "page_deleted": "due 50, held | owes 50 | bill 50 pay by 30.04, reminded 02.05 => page_hidden",
    },
    "paid": {
        "nothing": "due 50 | owes 0",
        "signup_cancelled": "due 50 | owes -45",
        "business_reports": "refused billing_report_closed",
        "business_reports_a_refund": "refused billing_report_closed",
        "admin_lowers": "due 40 | owes -10",
        "business_objects": "due 50, held | owes 0",
        "pays_all": "due 50 | owes -1",
        "pays_a_part": "due 50 | owes -10",
        "payment_taken_back": "due 50 | owes 50 | bill 50 pay by 30.04 => bill",
        "page_deleted": "due 50 | owes 0 => page_hidden",
    },
    "paid_late": {
        "nothing": "due 50 | owes 0",
        "signup_cancelled": "due 50 | owes -45",
        "business_reports": "refused billing_report_closed",
        "business_reports_a_refund": "refused billing_report_closed",
        "admin_lowers": "due 40 | owes -10",
        "business_objects": "refused billing_objection_late",
        "pays_all": "due 50 | owes -1",
        "pays_a_part": "due 50 | owes -10",
        "payment_taken_back": "due 50 | owes 50 | bill 50 pay by 31.05 => bill",
        "page_deleted": "due 50 | owes 0 => page_hidden",
    },
    "lowered_to_nothing": {
        "nothing": "nothing_due 0 | owes 0",
        "business_reports": "refused billing_report_closed",
        "business_reports_a_refund": "refused billing_report_closed",
        "admin_lowers": "refused billing_statement_closed",
        "business_objects": "refused billing_objection_no_bill",
        "pays_all": "refused billing_payment_nothing_charged",
        "pays_a_part": "refused billing_payment_nothing_charged",
        "page_deleted": "nothing_due 0 | owes 0 => page_hidden",
    },
}
# Nothing there for the event to happen to: no payment to take back, no report
# to answer.
CANNOT: dict[str, tuple[str, ...]] = {
    "not_told": (
        "admin_accepts_the_report",
        "admin_rejects_the_report",
        "objection_accepted",
        "objection_rejected",
        "payment_taken_back",
        "summary_came_back",
        "bill_came_back",
        "reminder_came_back",
    ),
    "told": (
        "admin_accepts_the_report",
        "admin_rejects_the_report",
        "objection_accepted",
        "objection_rejected",
        "payment_taken_back",
        "bill_came_back",
        "reminder_came_back",
    ),
    "reported": (
        "objection_accepted",
        "objection_rejected",
        "payment_taken_back",
        "bill_came_back",
        "reminder_came_back",
    ),
    "charged": (
        "admin_accepts_the_report",
        "admin_rejects_the_report",
        "objection_accepted",
        "objection_rejected",
        "payment_taken_back",
        "bill_came_back",
        "reminder_came_back",
    ),
    "billed": (
        "admin_accepts_the_report",
        "admin_rejects_the_report",
        "objection_accepted",
        "objection_rejected",
        "payment_taken_back",
        "reminder_came_back",
    ),
    "part_paid": (
        "admin_accepts_the_report",
        "admin_rejects_the_report",
        "objection_accepted",
        "objection_rejected",
        "reminder_came_back",
    ),
    "reminded": (
        "admin_accepts_the_report",
        "admin_rejects_the_report",
        "objection_accepted",
        "objection_rejected",
        "payment_taken_back",
    ),
    "stopped": (
        "admin_accepts_the_report",
        "admin_rejects_the_report",
        "objection_accepted",
        "objection_rejected",
        "payment_taken_back",
    ),
    "objected": (
        "admin_accepts_the_report",
        "admin_rejects_the_report",
        "payment_taken_back",
    ),
    "paid": (
        "admin_accepts_the_report",
        "admin_rejects_the_report",
        "objection_accepted",
        "objection_rejected",
        "reminder_came_back",
    ),
    "paid_late": (
        "admin_accepts_the_report",
        "admin_rejects_the_report",
        "objection_accepted",
        "objection_rejected",
    ),
    "lowered_to_nothing": (
        "admin_accepts_the_report",
        "admin_rejects_the_report",
        "objection_accepted",
        "objection_rejected",
        "payment_taken_back",
        "bill_came_back",
        "reminder_came_back",
    ),
}

# Statuses the database accepts and nothing writes (docs/STATE_MACHINES.md
# «What does not exist»): paying is kept on the bill and the account.
NOT_WRITTEN = ("paid", "unpaid")

# ---------- what is changed by hand, on a clock, or from outside billing ----------

# Every route of billing that writes. The event that plays it, or why not.
ROUTES: dict[str, str | No] = {
    "POST /producers/me/billing/statements/{statement_id}/reports": "business_reports",
    "POST /admin/billing/reports/{report_id}/answer": "admin_accepts_the_report",
    "POST /admin/billing/statements/{statement_id}/lower": "admin_lowers",
    "POST /admin/billing/accounts/{producer_ref}/payments": "pays_all",
    "POST /admin/billing/payments/{payment_id}/reverse": "payment_taken_back",
    "POST /producers/me/billing/track": No(
        "before the first month: test_meh3180_billing_notice.py"
    ),
    "POST /admin/producers/{producer_id}/billing/notice": No(
        "before the first month: test_meh3180_billing_notice.py"
    ),
    "POST /producers/me/billing/receipt-details": No(
        "a name and a number for the receipt; moves no money"
    ),
}

# Every step of the two daily jobs, in the order they run.
MONTH_JOB: dict[str, str] = {
    "follow_up_unmarked_orders": "asks about orders nobody marked, then counts them",
    "take_back_undelivered": "a summary, bill or reminder that came back starts no days",
    "write_statements": "one draft for every month that ended",
    "send_summaries": "the summary leaves, and the days to report begin",
    "send_last_summaries": "the same for a page that was deleted",
    "close_summaries": "the days to report are over: the month is charged",
    "credit_cancelled": "what was cancelled after the close is given back",
    "open_requests": "one open bill for all that is owed",
    "close_old_links": "a replaced bill cannot be paid by its old link",
    "send_bills": "the bill leaves, and the days to pay begin",
    "send_reminders": "one reminder, and 14 days later new paid orders stop",
}
NOTICE_JOB: dict[str, str] = {
    "keep_undelivered": "a notice that came back starts no days",
    "end_due_notices": "the notice ended: the track starts, or paid orders stop",
    "send_notice_reminders": "one reminder, 14 days before the notice ends",
    "send_joiner_end_notices": "the reduced rate ends: a new notice",
    "send_price_change_notices": "a new price list: 60 days ahead",
}

# What the rest of the site tells billing. Read from the imports.
_COUNTS = "a booking is counted"
_TAKES_OFF = "a booking comes off, before the close or as a credit after it"
_ENDS = "a page or an account is deleted"
_OWNER = "the page gets an owner, or loses one"
FROM_OUTSIDE: dict[str, str] = {
    "billing_ledger.record_event_registration": _COUNTS,
    "billing_ledger.record_experience_registration": _COUNTS,
    "billing_ledger.record_group_buy_fulfilled": _COUNTS,
    "billing_ledger.record_product_order_handed": _COUNTS,
    "billing_ledger.count_bag_and_commit": _COUNTS,
    "billing_ledger.void": _TAKES_OFF,
    "billing_ledger.void_item_registrations": _TAKES_OFF,
    "billing_ledger.take_back": _TAKES_OFF,
    "billing_ledger.take_back_group_buy": _TAKES_OFF,
    "billing_ledger.item_edited": "an event moves to another day or hour",
    "billing_ledger.kind_of": "a question, writes nothing",
    "billing_ledger.occasion_started": "a question, writes nothing",
    "billing_closing.hold_for_delete": _ENDS,
    "billing_closing.close_account": _ENDS,
    "billing_closing.last_summary_left": "the mail queue sent the last summary",
    "billing_closing.forget_addresses": "the address kept for it is deleted",
    "billing_report.forget_words": _ENDS,
    "billing_receipt_details.forget_unused": _ENDS,
    "billing_receipt_details.forget_old": "the years to keep them are over",
    "billing_notice_reach.keep_undelivered": "Resend says an email came back",
    "billing_track.owner_linked": _OWNER,
    "billing_track.owner_unlinked": _OWNER,
    "billing_track.joined_on": "a question, writes nothing",
    "billing_track.open_notice": "a question, writes nothing",
    "billing_track.chosen_for": "a question, writes nothing",
    "billing_track.stopped_since": "a question, writes nothing",
    "billing_account.was_billed": "a question, writes nothing",
    "billing_debt.debt_stopped": "a question: may this business get paid orders",
    "billing_summary.summarize": "a question, writes nothing",
    "billing_notice.register_billing_notice": "starts the 09:10 job",
    "billing_month.register_billing_month": "starts the 09:20 job",
    "billing_start_signal.send_billing_start_signal": "tells the admin it is time to start",
}

# Written and tested, and nothing in the app calls them yet.
NO_CALLER: dict[str, Gap] = {
    "billing_objection.object_to_bill": Gap(
        "no route and no screen to object to a bill"
    ),
    "billing_objection.answer_objection": Gap("no route and no screen to answer it"),
    "billing_provider.record_told": Gap("no payment company is chosen yet"),
    "billing_statement.cancel_yearly": Gap("no subscription is sold yet"),
    "billing_statement.monthly_end_after_cancel": Gap("no subscription is sold yet"),
}

# ---------- the emails ----------

# What the reader of any email about money may need to know.
QUESTIONS = (
    "why",  # what happened, or why
    "money",  # how much, or that nothing is charged now
    "next",  # what to do now, or that there is nothing to do
    "until",  # by when, or from when
    "details",  # where the rest is
)
PAGE = "/producer/dashboard/billing"
_NOTICE = {
    "why": "תנאי השימוש התעדכנו",
    "money": "לא נחייב אתכם בלי אישור",
    "details": PAGE,
}

# (kind, where the text is): a letter of fixtures/billing_letters.txt, which
# test_meh4467_charged_letters.py holds word for word, or a cell (state, event).
LETTERS: dict[tuple[str, str | tuple[str, str]], dict[str, Answer]] = {
    ("billing_notice", "notice, joiner=True"): {
        **_NOTICE, "next": "צריך רק לאשר את תנאי התשלום", "until": "עד 31.05.2027",
    },
    ("billing_notice", "notice, joiner=False"): {
        **_NOTICE, "next": "בוחרים מסלול", "until": "עד 31.05.2027",
    },
    ("billing_notice", "the reduced rate ends"): {
        "why": "12 החודשים הסתיימו", "money": "לא תחויבו", "next": "צריך לבחור איך להמשיך",
        "until": "עד 31.05.2027", "details": PAGE,
    },
    ("billing_notice", "price change, own=False"): {
        "why": "משתנים המחירים", "money": "תשלמו את העמלה הקודמת", "next": "אין צורך לעשות דבר",
        "until": "עד 30.06.2028", "details": PAGE,
    },
    ("billing_notice_reminder", "reminder, chosen=None joiner=True reduced_ends=False"): {
        "why": "מתחילה עמלה", "money": "לא נחייב אתכם בלי אישור", "next": "צריך רק לאשר את תנאי התשלום",
        "until": "עד 31.05.2027", "details": PAGE,
    },
    ("billing_notice_reminder", "reminder, chosen=None joiner=False reduced_ends=False"): {
        "why": "מתחילה עמלה", "money": "לא נחייב אתכם בלי אישור", "next": "לבחירה ולאישור",
        "until": "עד 31.05.2027", "details": PAGE,
    },
    ("billing_track", "approval, track=commission joiner=False until=2027-05-31"): {
        "why": "רשמנו את האישור שלכם", "money": "עמלה של 5%", "next": "אפשר לשנות עד",
        "until": "מ-01.06.2027", "details": PAGE,
    },
    ("billing_stopped", "stopped, reduced_ended=False"): {
        "why": "לא קיבלנו מכם אישור", "money": "לא חייבנו אתכם", "next": "אפשר לאשר את תנאי התשלום",
        "until": "בכל זמן", "details": PAGE,
    },
    ("billing_unmarked_orders", "unmarked, all three"): {
        "why": "עוד לא עדכנתם", "money": "ייכלל בחישוב העמלה", "next": "איך מעדכנים",
        "until": "עד 14.04.2027 בשעה 09:20", "details": "/producer/dashboard/orders",
    },
    ("billing_month", ("not_told", "nothing")): {
        "why": "זה הסיכום של מרץ 2027", "money": "סך הכול לתשלום: 50 ₪", "next": "אין צורך לעשות דבר עכשיו",
        "until": "עד 15.04.2027, כולל", "details": PAGE,
    },
    ("billing_last_month", ("not_told", "page_deleted")): {
        "why": "זה הסיכום של מרץ 2027", "money": "סך הכול לתשלום: 50 ₪", "next": "אין צורך לעשות דבר עכשיו",
        "until": "עד 15.04.2027, כולל",
        "details": Gap(
            "it says a booking may be reported, and with the page gone there is no "
            "screen to report on; an answer to the email reaches us, and it does not say so"
        ),
    },
    ("billing_report_answer", ("reported", "admin_accepts_the_report")): {
        "why": "והורדנו את ההזמנה", "money": "סך הכול לתשלום על מרץ 2027: 20 ₪",
        "next": No("nothing to do until the bill"), "until": No("nothing runs out"), "details": PAGE,
    },
    ("billing_report_answer", ("reported", "admin_rejects_the_report")): {
        "why": "וההזמנה נשארת בסכום", "money": "סך הכול לתשלום על מרץ 2027: 50 ₪",
        "next": No("nothing to do until the bill"), "until": No("nothing runs out"), "details": PAGE,
    },
    # billing_bills.BillFacts carries the business, the sum and the link only.
    ("billing_bill", ("charged", "nothing")): {
        "why": WORDS_WAIT, "money": WORDS_WAIT, "next": WORDS_WAIT, "details": WORDS_WAIT,
        "until": Gap("the builder is not given the last day to pay"),
    },
    ("billing_bill_reminder", ("billed", "time_runs_out")): {
        "why": WORDS_WAIT, "money": WORDS_WAIT, "next": WORDS_WAIT, "details": WORDS_WAIT,
        "until": Gap("the builder is not given the day on which orders stop"),
    },
}  # fmt: skip

# The four questions of every kind: does it leave, does it stay when it should
# not leave, is it on time, does it stop. The test that holds the answer.
_N, _U = "test_meh3180_billing_notice", "test_meh3180_unmarked_orders"
_S, _M = "test_meh3180_monthly_summary", "test_meh3180_billing_mail"
_C, _D = "test_meh3180_closing", "test_meh3180_debt_stop"
TIMING: dict[str, tuple[Answer, Answer, Answer, Answer]] = {
    "billing_notice": (
        f"{_N}::test_the_notice_records_sixty_whole_days_after_the_day_it_left",
        f"{_N}::test_while_the_switch_is_off_the_button_sends_nothing",
        f"{_N}::test_the_day_is_counted_on_the_israel_clock",
        f"{_N}::test_the_notice_goes_out_once",
    ),
    "billing_notice_reminder": (
        f"{_N}::test_the_reminder_goes_out_fourteen_days_before_or_right_after_shabbat",
        f"{_N}::test_a_business_that_left_the_notice_is_not_reminded",
        f"{_N}::test_the_reminder_goes_out_fourteen_days_before_or_right_after_shabbat",
        f"{_N}::test_a_reminder_that_went_out_is_not_repeated_the_next_day",
    ),
    "billing_track": (
        f"{_N}::test_changing_the_choice_keeps_one_row_and_confirms_each_change",
        f"{_N}::test_a_track_without_the_tick_is_refused",
        No("queued with the approval itself"),
        f"{_N}::test_changing_the_choice_keeps_one_row_and_confirms_each_change",
    ),
    "billing_stopped": (
        f"{_N}::test_no_answer_by_the_last_day_is_not_charged",
        f"{_N}::test_an_approval_given_while_the_daily_run_works_is_not_undone",
        f"{_N}::test_paid_orders_stop_at_midnight_not_at_the_daily_run",
        f"{_N}::test_the_end_is_applied_once_and_a_later_state_is_left_alone",
    ),
    "billing_unmarked_orders": (
        f"{_U}::test_reminded_first_and_counted_two_days_later",
        f"{_U}::test_orders_that_are_none_of_this",
        f"{_U}::test_the_two_days_start_when_the_email_left",
        f"{_U}::test_reminded_first_and_counted_two_days_later",
    ),
    "billing_month": (
        f"{_S}::test_the_summary_is_emailed_before_anything_is_due",
        f"{_S}::test_a_month_under_the_threshold_is_closed_with_no_email",
        f"{_S}::test_missed_months_are_all_written_and_the_running_one_is_not",
        f"{_S}::test_running_again_sends_nothing_more",
    ),
    "billing_last_month": (
        f"{_C}::test_leaving_in_the_middle_of_a_month_sums_up_every_open_month",
        f"{_C}::test_a_business_that_leaves_under_the_smallest_charge_is_sent_nothing",
        f"{_C}::test_the_last_summary_waits_in_the_queue_and_its_days_begin_when_it_leaves",
        "test_meh3180_left_open::test_a_last_summary_that_never_arrives_is_given_up_on_and_never_charged",
    ),
    "billing_report_answer": (
        f"{_S}::test_an_accepted_report_takes_the_booking_off",
        f"{_S}::test_only_an_admin_answers_or_lowers",
        Gap("nobody reminds the admin: an unanswered report holds the month for ever"),
        f"{_S}::test_a_report_is_answered_once",
    ),
    "billing_bill": (
        f"{_M}::test_a_bill_leaves_once_and_its_days_start_then",
        f"{_M}::test_with_no_approved_words_no_bill_leaves",
        f"{_M}::test_a_bill_that_came_back_starts_no_days",
        f"{_M}::test_a_bill_leaves_once_and_its_days_start_then",
    ),
    "billing_bill_reminder": (
        f"{_D}::test_a_reminder_is_due_only_after_the_last_day_to_pay",
        f"{_D}::test_an_open_objection_holds_the_stop_and_the_reminder",
        f"{_D}::test_a_reminder_never_leaves_with_the_bill_of_the_same_debt",
        f"{_D}::test_a_reminder_never_leaves_with_the_bill_of_a_later_month",
        f"{_D}::test_a_part_payment_does_not_bring_a_second_reminder",
    ),
}

# Something changed for the business and no email left: the cell that shows it.
# A message that is added changes the cell, and the row comes off.
SILENT: dict[tuple[str, str], No | Gap] = {
    ("billed", "pays_all"): Gap("we do not say that a payment arrived"),
    ("stopped", "pays_all"): Gap("we do not say that paid orders are open again"),
    ("reminded", "time_runs_out"): Gap("we do not say that new paid orders stopped"),
    ("told", "admin_lowers"): Gap("we do not say that we lowered the sum"),
    ("paid", "signup_cancelled"): Gap("we do not say that money is owed back"),
    ("objected", "objection_rejected"): Gap("the answer to an objection is not sent"),
    ("charged", "signup_cancelled"): No("under the smallest charge, so it waits"),
    ("told", "business_reports"): No("the screen says it was received"),
}

# Who is waited for, and what happens when nobody answers.
WAITING: dict[str, tuple[str, str | Gap]] = {
    "a summary was sent": ("business", "charged when the days to report end"),
    "a bill was sent": (
        "business",
        "a reminder, and 14 days later new paid orders stop",
    ),
    "a booking was reported": ("admin", TIMING["billing_report_answer"][2]),  # type: ignore[dict-item]
    "an objection was sent": (
        "admin",
        Gap("the admin is not told of it, and the debt waits for ever"),
    ),
    "a credit is owed": (
        "admin",
        Gap("it waits for the next bills; no way to pay it back"),
    ),
}

# Things that happen around a month and are not one of its events. A second
# reader, who had not seen this list, named 43 events: 38 were on it. The other
# five are here, two more that came out of its remarks, and one that the random
# sequences found (29/12/2026).
AROUND: dict[str, str | Gap] = {
    "the page is marked as a test": f"{_S}::test_a_business_flagged_as_a_test_after_its_summary_owes_nothing_more",
    "a draft is merged into the page": "test_meh3180_admin_payments::test_the_whole_account_moves_with_a_merged_page",
    "the page is taken off the site": Gap(
        "billing never asks if the page is on the site: summary, bill and reminder go on"
    ),
    "Shabbat or a festival": f"{_S}::test_nothing_goes_out_on_shabbat",
    "a bill comes back after its reminder left": Gap(
        "a second reminder of the same debt leaves. Mail servers give up in five days, so it is late by ten"
    ),
    "the page gets another owner": Gap(
        "the new owner gets the debt, the reminder and the summaries of the one before"
    ),
    "a test page is deleted after its summary left": Gap(
        "it is charged, as a page that was never a test. No bill leaves for it"
    ),
    "the server stops in the middle of a send": Gap(
        "stopped after Resend took an email and before we wrote it down, it leaves again"
    ),
}

# Compared with what a billing company tells its users about: Stripe's list of
# events (docs.stripe.com/api/events/types, read through a web search 29/12).
STRIPE: dict[str, str | No | Gap] = {
    "invoice.created": "billing_month",
    "invoice.finalized": "billing_bill",
    "invoice.sent": "billing_bill",
    "invoice.updated": "billing_bill",
    "invoice.will_be_due": Gap("no word before the last day to pay, only after it"),
    "invoice.overdue": "billing_bill_reminder",
    "invoice.paid": Gap("we do not say that a payment arrived"),
    "invoice.payment_failed": Gap("no payment company is chosen yet"),
    "invoice.voided": No("a bill whose sum moved is replaced by a new one"),
    "invoice.marked_uncollectible": Gap("no way to give up on a debt"),
    "credit_note.created": Gap("we do not say that money is owed back"),
    "charge.refunded": Gap("no way to pay a credit back"),
    "charge.dispute.created": No("the admin takes the payment back by hand"),
    "customer.subscription.updated": "billing_track",
    "customer.subscription.trial_will_end": "billing_notice",
}
